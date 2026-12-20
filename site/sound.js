// Sound drawn with the alphabet of the patterns.
// No DOM and no Web Audio: SoundReader takes samples and gives slices; drawSound takes
// slices and gives a pattern like the ones drawn from code.
//
// What of the sound goes where in the picture:
//   which note            the shape in the middle of a medallion: the letter tile of that note
//   the name of the note  its colours, the same in every octave
//   how loud              the ring around the middle, and the size of the beads
//   how bright            the points outside the ring
//   how long              one bead for each further eighth of a second
//   a little sharp, flat  beads that sit higher or lower
//   the tune              the line under the medallions
//   no note in it         a black middle: a sign for a rumble, a noise or a hiss
//   a pause               the frame ends; each frame is one phrase, opened by a star
import { ALPHABET, letterRows, glyphGrid } from "./pattern.js";
import { SIGNS } from "./inside.js";

// ------------------------------------------------------------- the mapping
export const SLICE = 0.125;                 // seconds of sound in one slice
export const LOW_NOTE = 36;                 // C2, 65 Hz: the tile of "a". Each semitone up takes the next tile of the alphabet.
export const HIGH_NOTE = LOW_NOTE + ALPHABET.length - 1;      // D7, 2349 Hz: the tile of "_"
export const PHRASE_GAP = 6;                // silent slices that end a phrase: three quarters of a second
export const LEVEL_WORDS = ["quiet", "soft", "strong", "loud"];
export const BRIGHT_WORDS = ["a dark sound", "a middle sound", "a bright sound"];
export const NOISE_SIGNS = ["=", "*", "#"]; // sound with no note in it: a low rumble, a middle noise, a hiss
export const NOISE_WORDS = ["A low rumble", "A noise", "A hiss"];
export const MAX_SLICES = 960;              // two minutes

const NAMES = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
/** The name of a note by its MIDI number: 69 is A4, 60 is C4. */
export const noteName = (midi) => NAMES[((midi % 12) + 12) % 12] + (Math.floor(midi / 12) - 1);
/** The letter whose tile a note has. */
export const noteLetter = (midi) => ALPHABET[Math.max(LOW_NOTE, Math.min(HIGH_NOTE, midi)) - LOW_NOTE];
/**
 * The colours of a note: [main, second, third], inks of the patterns. They go by the name of the
 * note, so every A has the same colours whatever its octave, as a name in code has the same colours
 * wherever it appears. The twelve names have twelve different pairs of main and second colour.
 */
const NOTE_INKS = [2, 5, 3, 4];             // red, orange, yellow, green
export function noteColours(midi) {
  const name = ((midi % 12) + 12) % 12, main = NOTE_INKS[name % 4], second = NOTE_INKS[(name % 4 + 1 + Math.floor(name / 4)) % 4];
  return [main, second, NOTE_INKS.find((ink) => ink !== main && ink !== second)];
}

// ------------------------------------------------------------- listening
// The sound is looked at in windows of about 46 thousandths of a second, each a quarter of a window
// after the last. For each window:
//   how loud it is (the root of the mean square, in decibels below full scale);
//   whether it repeats, and how fast: the YIN method (de Cheveigné and Kawahara, 2002) finds the
//   shortest shift at which the window matches itself. That shift is one period of the note;
//   how often it crosses zero, which tells a rumble from a hiss when there is no note;
//   how bright it is: the frequency around which its energy lies, counting high parts more.
// A sound that starts or stops inside a window fills only part of it. The note is then looked for
// in the part that sounds; and if that part is too short to tell, and runs to the window's edge,
// the window says nothing, because the window beside it holds more of the same sound.
// The windows of each eighth of a second are then put together into one slice:
//   { kind: "note", note, hz, db, bright } | { kind: "noise", sign, db } | { kind: "quiet" }
// db is how loud it is, in decibels below full scale; bright is 0, 1 or 2 for dark, middle, bright.
// A slice gets a tile when sound fills at least half of it, so a sound of four eighths has four
// tiles wherever it falls. A shorter sound, such as a clap, gets one tile: in the slice that holds
// it, or, if it lies across two, in the second.
const CLEAR = 0.15;          // YIN: a dip this low counts as a match
const VOICED = 0.22;         // a window whose best dip is no lower than this has no note
const DARK = 700, BRIGHT = 1500;       // brightness in Hz: below the first a sound is dark (oo, a hum), above the second bright (ee, a whistle)
const BLOCK = 96;            // the sounding part of a window is found in blocks of this many samples: about 4 thousandths of a second

export class SoundReader {
  constructor(sampleRate) {
    this.rate = sampleRate;
    this.size = 1 << Math.round(Math.log2(sampleRate * 0.046));      // 2048 samples at 44.1 and 48 kHz
    this.hop = this.size >> 2;                                       // each window starts a quarter of a window after the last
    this.sliceLength = Math.round(sampleRate * SLICE);
    this.step = sampleRate >= 32000 ? 2 : 1;                         // the search for the period runs on every second sample
    const lowRate = sampleRate / this.step;
    this.n = Math.floor(this.size / this.step);
    this.tauMin = Math.max(2, Math.floor(lowRate / 2500));
    this.tauMax = Math.min(this.n >> 1, Math.ceil(lowRate / 62));
    this.low = new Float32Array(this.n);
    this.dips = new Float32Array(this.tauMax + 2);
    this.kept = new Float32Array(0);         // samples not yet in a whole window
    this.start = 0;                          // where `kept` begins, in samples since the start
    this.frames = [];                        // the windows of the slice being gathered
    this.slice = 0;                          // its number
    this.count = 0;                          // slices given so far
    this.before = 0; this.after = 0;         // state of the filter that removes a standing offset
    this.blockLength = Math.round(sampleRate * 0.004);   // how much of a slice is filled with sound is counted in blocks of this length
    this.blockSum = 0; this.blockFill = 0; this.blockStart = 0;
    this.blocks = [];                        // [slice, decibels] of the blocks not yet used
    this.owed = null;                        // a sound that ran out of the last slice without a tile: what kind it was
    this.ended = false;                      // whether the last slice ended in sound
    this.floor = null;                       // the level of the room when nothing is sounding
  }

  /** Take more samples (a Float32Array, one channel). Returns the slices that are now complete. */
  push(samples) {
    const all = new Float32Array(this.kept.length + samples.length);
    all.set(this.kept);
    for (let i = 0, k = this.kept.length; i < samples.length; i++, k++) {       // remove a standing offset and the deepest rumble
      const x = samples[i]; this.after = x - this.before + 0.995 * this.after; this.before = x; all[k] = this.after;
      this.blockSum += this.after * this.after;
      if (++this.blockFill === this.blockLength) {
        this.blocks.push([Math.floor((this.blockStart + this.blockLength / 2) / this.sliceLength), 10 * Math.log10(this.blockSum / this.blockLength + 1e-12)]);
        this.blockStart += this.blockLength; this.blockSum = 0; this.blockFill = 0;
      }
    }
    const out = [];
    let at = 0;
    for (; at + this.size <= all.length; at += this.hop) {
      const centre = this.start + at + (this.size >> 1), number = Math.floor(centre / this.sliceLength);
      while (number > this.slice) { out.push(this.close()); this.slice++; }
      this.frames.push(this.window(all, at));
    }
    this.kept = all.slice(at); this.start += at;
    return out;
  }

  /** The sound has ended: the slice that was being gathered, if it holds anything. */
  finish() {
    const out = this.frames.length ? [this.close()] : [];
    this.slice++;
    return out;
  }

  /** One window: { db, hz, clear, cross, tilt, unsure }. */
  window(x, at) {
    const { size, step, n, low, dips, tauMin } = this;
    let sum = 0, cross = 0;
    for (let i = 0; i < size; i++) { const v = x[at + i]; sum += v * v; if (i && (v >= 0) !== (x[at + i - 1] >= 0)) cross++; }
    const db = 10 * Math.log10(sum / size + 1e-12);
    if (db < -72) return { db, hz: 0, clear: 1, cross: cross / size, tilt: 0, unsure: false };
    for (let i = 0; i < n; i++) low[i] = step === 2 ? (x[at + 2 * i] + x[at + 2 * i + 1]) / 2 : x[at + i];
    // the part that sounds: from the first to the last block that is within 10 decibels of the loudest block
    const blocks = Math.floor(n / BLOCK);
    let loudest = 0;
    const power = (b) => { let e = 0; const end = b === blocks - 1 ? n : (b + 1) * BLOCK; for (let i = b * BLOCK; i < end; i++) e += low[i] * low[i]; return e / (end - b * BLOCK); };
    for (let b = 0; b < blocks; b++) loudest = Math.max(loudest, power(b));
    let first = 0, last = blocks - 1;
    while (first < last && power(first) < loudest * 0.1) first++;
    while (last > first && power(last) < loudest * 0.1) last--;
    const from = first * BLOCK, length = (last === blocks - 1 ? n : (last + 1) * BLOCK) - from;
    const atEdge = first === 0 || last === blocks - 1, tauMax = Math.min(this.tauMax, length >> 1);
    // Brightness: how alike each sample is to the next one. A low, smooth sound changes little from
    // sample to sample; a bright one changes much. As a frequency, it is that of a plain tone that
    // would change as much.
    let same = 0, next = 0;
    for (let j = from; j < from + length - 1; j++) { same += low[j] * low[j]; next += low[j] * low[j + 1]; }
    const tilt = same > 0 ? this.rate / step / (2 * Math.PI) * Math.acos(Math.max(-1, Math.min(1, next / same))) : 0;
    if (tauMax <= tauMin + 1) return { db, hz: 0, clear: 1, cross: cross / size, tilt, unsure: atEdge };
    // YIN: the difference between the part and itself shifted by tau, made relative to its running mean
    const span = length - tauMax;
    let running = 0;
    dips[0] = 1;
    for (let tau = 1; tau <= tauMax; tau++) {
      let d = 0;
      for (let j = from; j < from + span; j++) { const v = low[j] - low[j + tau]; d += v * v; }
      running += d;
      dips[tau] = running > 0 ? d * tau / running : 1;
    }
    let tau = tauMin;
    for (; tau <= tauMax; tau++) if (dips[tau] < CLEAR) { while (tau < tauMax && dips[tau + 1] < dips[tau]) tau++; break; }
    if (tau > tauMax) { tau = tauMin; for (let t = tauMin + 1; t <= tauMax; t++) if (dips[t] < dips[tau]) tau = t; }
    const clear = dips[tau];
    let exact = tau;
    if (tau > 1 && tau < tauMax) {              // the bottom of the dip usually lies between two shifts
      const a = dips[tau - 1], b = dips[tau], c = dips[tau + 1], bend = a - 2 * b + c;
      if (bend > 0) exact = tau + (a - c) / (2 * bend);
    }
    // A short part with no match found may be the edge of a low note: too little of it to tell.
    return { db, hz: this.rate / step / exact, clear, cross: cross / size, tilt, unsure: clear >= VOICED && atEdge && length < n * 0.75 };
  }

  /** Put the windows of one slice together. */
  close() {
    const frames = this.frames; this.frames = [];
    const index = this.count++, quiet = { kind: "quiet", index };
    const mine = [];
    while (this.blocks.length && this.blocks[0][0] <= index) mine.push(this.blocks.shift()[1]);
    if (!frames.length) { this.owed = null; this.ended = false; return quiet; }
    const lowest = Math.min(...frames.map((f) => f.db));
    // The room: its level drops at once when it gets quieter, and creeps up, 4 decibels in ten seconds, while it stays louder.
    this.floor = this.floor === null ? Math.min(lowest, -55) : Math.max(-75, Math.min(this.floor + 0.05, lowest));
    const gate = Math.max(-60, Math.min(-30, this.floor + 10));
    // How much of the slice is filled with sound, and whether the sound runs in from before or out at the end.
    // (The first blocks of the next slice have been heard by now: a window reaches that far.)
    const sounding = mine.map((db) => db > gate), filled = sounding.filter(Boolean).length;
    const runsIn = sounding[0] === true && this.ended, goesOn = this.blocks.length > 0 && this.blocks[0][1] > gate;
    const runsOut = sounding[sounding.length - 1] === true && goesOn;
    this.ended = sounding[sounding.length - 1] === true;
    // What it is: a note if at least half of the windows that can tell have one. Where none can tell, all are asked.
    const loud = frames.filter((f) => f.db > gate), sure = loud.filter((f) => !f.unsure), heard = sure.length ? sure : loud;
    let kind = null, hz = 0, sign = 0, bright = 0;
    if (heard.length) {
      const voiced = heard.filter((f) => f.clear < VOICED), sung = voiced.map((f) => f.hz).sort((a, b) => a - b);
      if (sung.length * 2 >= heard.length) {
        kind = "note"; hz = sung[sung.length >> 1];
        const tilt = voiced.map((f) => f.tilt).sort((a, b) => a - b)[voiced.length >> 1];
        bright = tilt < DARK ? 0 : tilt < BRIGHT ? 1 : 2;
      } else {
        const tone = heard.reduce((sum, f) => sum + f.cross, 0) / heard.length * this.rate / 2;       // roughly where the noise lies, in Hz
        kind = "noise"; sign = tone < 1500 ? 0 : tone < 5000 ? 1 : 2;
      }
    }
    const owed = this.owed;
    this.owed = null;
    const half = filled * 2 >= sounding.length && filled > 0;
    const short = filled > 0 && !runsIn && !runsOut;             // a short sound, whole inside this slice
    const carried = filled > 0 && runsIn && owed;                // the rest of a short sound that began in the last slice
    if (!(half || short || carried)) {
      if (filled > 0 && runsOut && kind) this.owed = { kind, hz, sign, bright };       // it goes on: the next slice may owe it a tile
      return quiet;
    }
    if (!kind) { if (!carried) return quiet; ({ kind, hz, sign, bright } = owed); }
    const db = heard.length ? 10 * Math.log10(heard.reduce((sum, f) => sum + 10 ** (f.db / 10), 0) / heard.length) : Math.max(...mine);
    if (kind === "note") return { kind, index, note: Math.max(LOW_NOTE, Math.min(HIGH_NOTE, Math.round(69 + 12 * Math.log2(hz / 440)))), hz, db, bright };
    return { kind, index, sign, db };
  }
}

/** All the slices of a whole recording. */
export function readSound(samples, sampleRate, limit = MAX_SLICES) {
  const reader = new SoundReader(sampleRate), out = [];
  for (let at = 0; at < samples.length && out.length < limit; at += 16384) out.push(...reader.push(samples.subarray(at, at + 16384)));
  out.push(...reader.finish());
  return out.slice(0, limit);
}

// ------------------------------------------------------------- drawing
/** The slices as phrases: [{ from, to }], cut where the sound stops for PHRASE_GAP slices or more. */
export function phrasesOf(slices) {
  const out = [];
  let from = -1, last = -1;
  slices.forEach((s, i) => {
    if (s.kind === "quiet") return;
    if (from < 0 || i - last > PHRASE_GAP) { if (from >= 0) out.push({ from, to: last + 1 }); from = i; }
    last = i;
  });
  if (from >= 0) out.push({ from, to: last + 1 });
  return out;
}

/**
 * How loud each slice is, 0 to 3 for quiet, soft, strong, loud, and -1 for silence. It is judged
 * against the sound itself: the level that nine tenths of its slices stay under is "loud", and the
 * steps below it are 3, 8 and 14 decibels. So a faint microphone and a strong one give the same picture.
 */
export function levelsOf(slices) {
  const all = slices.filter((s) => s.kind !== "quiet").map((s) => s.db).sort((a, b) => a - b);
  const top = all.length ? all[Math.floor((all.length - 1) * 0.9)] : 0;          // one bang among ten slices does not make the rest quiet
  return slices.map((s) => (s.kind === "quiet" ? -1 : s.db >= top - 3 ? 3 : s.db >= top - 8 ? 2 : s.db >= top - 14 ? 1 : 0));
}

/** One phrase as what happens in it: [{ kind, at, n, note | sign }]. A note that is held, a noise that goes on and a silence are each one. */
export function eventsOf(slices, { from, to }) {
  const out = [];
  for (let i = from; i < to; i++) {
    const s = slices[i], last = out[out.length - 1];
    const same = last && last.kind === s.kind && (s.kind === "quiet" || (s.kind === "note" ? last.note === s.note : last.sign === s.sign));
    if (same) last.n++; else out.push({ kind: s.kind, at: i, n: 1, note: s.note, sign: s.sign });
  }
  return out;
}

/**
 * The medallion of one sound, 9 by 9 cells of ink:
 *   the middle, 5 by 5: which note. It is the tile of the note's letter, in the note's three colours
 *     from the outside in. For a noise it is the black picture of its sign.
 *   the ring around it: how loud. Nothing, four marks, a dotted ring, a whole ring.
 *   the points outside the ring: how bright. None, four, eight. A noise has none.
 */
export function medallion(s, level) {
  const isNote = s.kind === "note", inks = isNote ? noteColours(s.note) : [1, 1, 1];
  const core = isNote ? letterRows(noteLetter(s.note)) : SIGNS[NOISE_SIGNS[s.sign]];
  const out = Array.from({ length: 9 }, () => new Uint8Array(9));
  for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) {
    const d = Math.max(Math.abs(x), Math.abs(y));
    let ink = 0;
    if (d <= 2) { if (core[y + 2][x + 2] !== ".") ink = inks[2 - d]; }
    else if (d === 3) { if (level >= 3 || (level === 2 && (x + y) % 2 !== 0) || (level === 1 && (x === 0 || y === 0))) ink = inks[1]; }
    else if (isNote && ((s.bright >= 1 && (x === 0 || y === 0)) || (s.bright >= 2 && Math.abs(x) === Math.abs(y)))) ink = inks[0];
    out[y + 4][x + 4] = ink;
  }
  return out;
}
// A bead stands for each further eighth of a second of the same sound. Its size is the loudness of that moment.
const BEADS = [["...", ".#.", "..."], [".#.", "###", ".#."], ["###", "#.#", "###"], ["###", "###", "###"]];

// ------------------------------------------------------------- layout
/**
 * How a drawing is laid out. These are the values a drawing has when nothing is asked for.
 *   teeth    "top": the toothed rail runs under the top of each frame. "around": along all four sides.
 *   align    "left", "centre", "right" or "justify": where the lines of a phrase sit between its margins
 *   spacing  the height of a line: 1, 1.5 or 2 times the usual
 *   between  empty rows between one phrase and the next
 *   margin   more empty cells between a frame and what is in it, on all four sides
 * Only "justify" changes what can be read: it stretches the spaces, so an empty place no longer measures silence.
 */
export const LAYOUT = { teeth: "top", align: "left", spacing: 1, between: 2, margin: 0 };
/** The values the page offers for each. */
export const LAYOUTS = { teeth: ["top", "around"], align: ["left", "centre", "right", "justify"], spacing: [1, 1.5, 2], between: [2, 6, 12], margin: [0, 3, 6] };
// The teeth of a rail: how deep the tooth is at each place along it, over and over. More different notes in a phrase, bigger teeth.
const TEETH = [[1, 0], [1, 2, 1, 0], [1, 2, 3, 2, 1, 0]];

/**
 * Draw slices on a page `width` cells wide, laid out as `layout` says (see LAYOUT). Returns a pattern
 * like buildPattern's: { w, h, cells, boxes, stats }. Each medallion and bead has a box whose `at` is
 * the number of its slice; each phrase has a box for its star and one, with `band` set, for its frame,
 * both with a negative `at` and the slices it runs `from` and `to`.
 *
 *   a frame      one phrase. Its rail has bigger teeth the more different notes the phrase holds, and
 *                its star is in the colours of the note heard most in it.
 *   a medallion  a sound as it starts: which note, how loud, how bright (see medallion)
 *   beads        the same sound going on, one for each eighth of a second; they sit higher or lower
 *                when the note is sung a little sharp or flat, so a wavering note makes a wavy string
 *   an empty place  silence, as wide as a bead for each eighth of a second
 *   the line below  the tune: it rises and falls with the notes of the phrase
 */
export function drawSound(slices, { width = 80, teeth = LAYOUT.teeth, align = LAYOUT.align, spacing = LAYOUT.spacing, between = LAYOUT.between, margin = LAYOUT.margin } = {}) {
  const BAND = 9, TUNE = 5, BODY = BAND + 1 + TUNE, LINE = Math.round((BODY + 2) * spacing), around = teeth === "around";
  // What is in a frame keeps clear of the frame, of teeth down its sides (as if every rail had the
  // biggest, so that all phrases start in the same column) and of the margin asked for.
  const edge = around ? 3 + TEETH[2].length / 2 + 1 : 4, pad = Math.max(0, Math.min(margin, (width - 2 * edge - 13) >> 1));
  const INSET = edge + pad, right = width - INSET;
  const rows = [], boxes = [], levels = levelsOf(slices), phrases = phrasesOf(slices);
  const set = (x, y, ink) => { while (rows.length <= y) rows.push(new Uint8Array(width)); if (ink && x >= 0 && x < width) rows[y][x] = ink; };
  const stamp = (grid, gx, gy, w, h, off = 0) => { for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) set(gx + dx, gy + dy, grid[dy + off][dx + off]); };
  let y = 1, end = 0, notes = 0, noises = 0, lowest = Infinity, highest = -Infinity;
  phrases.forEach((phrase, number) => {
    const events = eventsOf(slices, phrase), sung = events.filter((e) => e.kind === "note");
    const low = Math.min(...sung.map((e) => e.note)), high = Math.max(...sung.map((e) => e.note));
    // the note heard most gives the phrase its colours
    const heard = new Map();
    for (const e of sung) heard.set(e.note % 12, (heard.get(e.note % 12) || 0) + e.n);
    const most = [...heard].sort((a, b) => b[1] - a[1])[0];           // of two heard as much, the one heard first
    const key = most ? noteColours(most[0]) : [1, 1, 1], variety = new Set(sung.map((e) => e.note)).size;
    const depth = TEETH[variety <= 2 ? 0 : variety <= 7 ? 1 : 2], deep = depth.length / 2;      // deep: how many rows the teeth take
    const top = y, first = top + 1 + 1 + deep + 1 + pad;        // the frame, the rail and its teeth, an empty row, the margin

    // 1. the pieces, in the order they are heard: the star that opens the phrase, then a medallion and its beads for each sound
    const pieces = [{ kind: "star", w: BAND }];
    for (const e of events) for (let k = 0; k < e.n; k++) pieces.push(e.kind === "quiet" ? { kind: "quiet", w: 3 } : { kind: k ? "bead" : "medal", w: k ? 3 : BAND, e, k });
    // 2. the lines: a piece that does not fit starts the next one
    const lines = [[]];
    let x = INSET;
    for (const p of pieces) {
      if (x + p.w > right && x > INSET) { lines.push([]); x = INSET; }
      p.x = x; x += p.w + 1; lines[lines.length - 1].push(p);
    }
    // 3. alignment. Silence at either end of a line is not counted, as a space is not in a line of words.
    if (align !== "left") lines.forEach((ps, n) => {
      const a = ps.findIndex((p) => p.kind !== "quiet"), b = ps.findLastIndex((p) => p.kind !== "quiet");
      if (a < 0) return;
      const from = ps[a].x, room = right - INSET - (ps[b].x + ps[b].w - from);
      if (align !== "justify") { const by = INSET + (align === "right" ? room : room >> 1) - from; for (const p of ps) p.x += by; return; }
      if (n === lines.length - 1) return;                   // the last line of a phrase stays as it is
      // The line is stretched where one sound ends and the next begins, so beads stay with their medallion.
      // A line with no such place, the middle of one long sound, is left as it is, like a line of one word.
      const cuts = ps.flatMap((p, i) => (i > a && i <= b && p.kind === "medal" ? [i] : []));
      let by = INSET - from;
      ps.forEach((p, i) => { const q = cuts.indexOf(i); if (q >= 0 && room > 0) by += Math.floor((q + 1) * room / cuts.length) - Math.floor(q * room / cuts.length); p.x += by; });
    });
    // 4. draw them
    lines.forEach((ps, line) => {
      const ly = first + line * LINE, ty = ly + BAND + 1;
      let before = null;                                     // the last piece of the tune, to join the next one to
      ps.forEach((p, i) => {
        if (p.kind === "star") {
          const star = glyphGrid("fn", key), rowsOfStar = Array.from({ length: 11 }, (_, r) => star.cells.subarray(r * 11, r * 11 + 11));
          stamp(rowsOfStar, p.x, ly, BAND, BAND, 1);
          boxes.push({ at: -1 - number, glyph: "phrase", from: phrase.from, to: phrase.to, x: p.x, y: ly, w: BAND, h: BAND });
          return;
        }
        if (p.kind === "quiet") { before = null; return; }
        const at = p.e.at + p.k, s = slices[at], isNote = p.e.kind === "note", inks = isNote ? noteColours(p.e.note) : [1, 1, 1];
        if (p.kind === "medal") {
          stamp(medallion(s, levels[at]), p.x, ly, BAND, BAND);
          boxes.push({ at, glyph: "sound", x: p.x, y: ly, w: BAND, h: BAND });
          if (isNote) { notes++; lowest = Math.min(lowest, p.e.note); highest = Math.max(highest, p.e.note); } else noises++;
        } else {
          // a little sharp sits a row higher, a little flat a row lower
          const off = isNote ? 12 * Math.log2(s.hz / 440) + 69 - p.e.note : 0, lift = off > 0.2 ? -1 : off < -0.2 ? 1 : 0;
          BEADS[levels[at]].forEach((r, dy) => { for (let dx = 0; dx < 3; dx++) if (r[dx] === "#") set(p.x + dx, ly + 3 + lift + dy, inks[0]); });
          boxes.push({ at, glyph: "sound", x: p.x, y: ly + 2, w: 3, h: 5 });
        }
        if (!isNote) { before = null; return; }
        // the line of the tune under a note. It runs on to the next piece when the tune goes on there.
        const next = ps[i + 1], on = next && next.e && next.e.kind === "note", reach = on ? next.x - p.x : p.w;
        const step = high > low ? Math.round((high - p.e.note) / (high - low) * (TUNE - 1)) : (TUNE - 1) >> 1;
        for (let dx = 0; dx < reach; dx++) set(p.x + dx, ty + step, inks[1]);
        if (before && before.end === p.x && before.step !== step) for (let r = Math.min(before.step, step); r <= Math.max(before.step, step); r++) set(p.x, ty + r, inks[1]);
        before = { end: p.x + reach, step };
      });
    });
    // the frame of the phrase, and its rail: under the top, or along all four sides
    const bottom = first + (lines.length - 1) * LINE + BODY + pad + (around ? deep + 1 : 0) + 1;
    const across = width - 4, down = bottom - top - 1;
    // Along all four sides the teeth are counted from both ends of a side, so the four corners come out alike.
    const tooth = (i, n) => depth[(around ? Math.min(i, n - 1 - i) : i) % depth.length];
    for (let i = 0; i < across; i++) for (let r = 1; r <= tooth(i, across); r++) { set(2 + i, top + 1 + r, key[1]); if (around) set(2 + i, bottom - 1 - r, key[1]); }
    if (around) for (let j = 0; j < down; j++) for (let r = 1; r <= tooth(j, down); r++) { set(2 + r, top + 1 + j, key[1]); set(width - 3 - r, top + 1 + j, key[1]); }
    for (let i = 0; i < across; i++) { set(2 + i, top + 1, key[0]); if (around) set(2 + i, bottom - 1, key[0]); }
    if (around) for (let j = 0; j < down; j++) { set(2, top + 1 + j, key[0]); set(width - 3, top + 1 + j, key[0]); }
    for (let fx = 1; fx < width - 1; fx++) { set(fx, top, 1); set(fx, bottom, 1); }
    for (let r = top; r <= bottom; r++) { set(1, r, 1); set(width - 2, r, 1); }
    boxes.push({ at: -1 - number, glyph: "phrase", band: true, from: phrase.from, to: phrase.to, x: 1, y: top, w: width - 2, h: bottom - top + 1 });
    end = bottom + 2;
    y = bottom + 1 + between;
  });
  const h = Math.max(end, 12), cells = new Uint8Array(width * h);
  rows.forEach((line, r) => { if (r < h) cells.set(line, r * width); });
  return { w: width, h, cells, boxes, levels, stats: { slices: slices.length, phrases: phrases.length, notes, noises, lowest, highest } };
}

/** What one slice is, in words: [what, more]. `level` is its loudness, from levelsOf. */
export function saySlice(s, level) {
  const when = `${(s.index * SLICE).toFixed(1).replace(/\.0$/, "")} seconds in`;
  if (s.kind === "note") return [`The note ${noteName(s.note)}`, `About ${Math.round(s.hz)} Hz, ${LEVEL_WORDS[level]}, ${BRIGHT_WORDS[s.bright]}. ${when}.`];
  if (s.kind === "noise") return ["Sound with no note in it", `${NOISE_WORDS[s.sign]}, ${LEVEL_WORDS[level]}. ${when}.`];
  return ["Silence", `${when}.`];
}
