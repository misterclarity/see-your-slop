// Sound drawn with the alphabet of the patterns.
// No DOM and no Web Audio: SoundReader takes samples and gives slices; drawSound takes
// slices and gives a pattern like the ones drawn from code.
import { ALPHABET, letterRows } from "./pattern.js";
import { SIGNS } from "./inside.js";

// ------------------------------------------------------------- the mapping
export const SLICE = 0.125;                 // seconds of sound in one tile
export const LOW_NOTE = 36;                 // C2, 65 Hz: the tile of "a". Each semitone up takes the next tile of the alphabet.
export const HIGH_NOTE = LOW_NOTE + ALPHABET.length - 1;      // D7, 2349 Hz: the tile of "_"
export const PHRASE_GAP = 6;                // silent slices that end a phrase: three quarters of a second
export const LEVEL_INKS = [4, 3, 5, 2];     // quiet, soft, strong, loud: green, yellow, orange, red
export const LEVEL_WORDS = ["quiet", "soft", "strong", "loud"];
export const NOISE_SIGNS = ["=", "*", "#"]; // sound with no note in it: a low rumble, a middle noise, a hiss
export const NOISE_WORDS = ["A low rumble", "A noise", "A hiss"];
export const MAX_SLICES = 960;              // two minutes

const NAMES = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
/** The name of a note by its MIDI number: 69 is A4, 60 is C4. */
export const noteName = (midi) => NAMES[((midi % 12) + 12) % 12] + (Math.floor(midi / 12) - 1);
/** The letter whose tile a note has. */
export const noteLetter = (midi) => ALPHABET[Math.max(LOW_NOTE, Math.min(HIGH_NOTE, midi)) - LOW_NOTE];

// ------------------------------------------------------------- listening
// The sound is looked at in windows of about 46 thousandths of a second, each a quarter of a window
// after the last. For each window:
//   how loud it is (the root of the mean square, in decibels below full scale);
//   whether it repeats, and how fast: the YIN method (de Cheveigné and Kawahara, 2002) finds the
//   shortest shift at which the window matches itself. That shift is one period of the note;
//   how often it crosses zero, which tells a rumble from a hiss when there is no note.
// A sound that starts or stops inside a window fills only part of it. The note is then looked for
// in the part that sounds; and if that part is too short to tell, and runs to the window's edge,
// the window says nothing, because the window beside it holds more of the same sound.
// The windows of each eighth of a second are then put together into one slice:
//   { kind: "note", note, hz, level } | { kind: "noise", sign, level } | { kind: "quiet" }
// A slice gets a tile when sound fills at least half of it, so a sound of four eighths has four
// tiles wherever it falls. A shorter sound, such as a clap, gets one tile: in the slice that holds
// it, or, if it lies across two, in the second.
const CLEAR = 0.15;          // YIN: a dip this low counts as a match
const VOICED = 0.22;         // a window whose best dip is no lower than this has no note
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
    this.peak = -24;                         // the loudest so far; loudness is judged against it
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

  /** One window: { db, hz, clear, cross, unsure }. */
  window(x, at) {
    const { size, step, n, low, dips, tauMin } = this;
    let sum = 0, cross = 0;
    for (let i = 0; i < size; i++) { const v = x[at + i]; sum += v * v; if (i && (v >= 0) !== (x[at + i - 1] >= 0)) cross++; }
    const db = 10 * Math.log10(sum / size + 1e-12);
    if (db < -72) return { db, hz: 0, clear: 1, cross: cross / size, unsure: false };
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
    if (tauMax <= tauMin + 1) return { db, hz: 0, clear: 1, cross: cross / size, unsure: atEdge };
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
    return { db, hz: this.rate / step / exact, clear, cross: cross / size, unsure: clear >= VOICED && atEdge && length < n * 0.75 };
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
    let kind = null, hz = 0, sign = 0;
    if (heard.length) {
      const sung = heard.filter((f) => f.clear < VOICED).map((f) => f.hz).sort((a, b) => a - b);
      if (sung.length * 2 >= heard.length) { kind = "note"; hz = sung[sung.length >> 1]; } else {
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
      if (filled > 0 && runsOut && kind) this.owed = { kind, hz, sign };       // it goes on: the next slice may owe it a tile
      return quiet;
    }
    if (!kind) { if (!carried) return quiet; ({ kind, hz, sign } = owed); }
    const db = heard.length ? 10 * Math.log10(heard.reduce((sum, f) => sum + 10 ** (f.db / 10), 0) / heard.length) : Math.max(...mine);
    this.peak = Math.max(db, this.peak - 0.05);
    const under = this.peak - db, level = under <= 6 ? 3 : under <= 12 ? 2 : under <= 20 ? 1 : 0;
    if (kind === "note") return { kind, index, note: Math.max(LOW_NOTE, Math.min(HIGH_NOTE, Math.round(69 + 12 * Math.log2(hz / 440)))), hz, level };
    return { kind, index, sign, level };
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
 * Draw slices on a page `width` cells wide. Returns a pattern like buildPattern's:
 * { w, h, cells, boxes, stats }, with one box for every tile, its `at` the number of its slice,
 * and one for every phrase, with `band` set, a negative `at`, and the slices it runs `from` and `to`.
 *
 *   a note    the tile of its letter, in the colour of its loudness, over a solid black line
 *             that runs on while the same note is held
 *   a noise   a black sign over a dotted line in the colour of its loudness
 *   silence   an empty place; a longer silence ends the frame
 *   a frame   one phrase, read left to right, then down
 */
export function drawSound(slices, { width = 80 } = {}) {
  const INSET = 4, PITCH = 6, ROW = 9;                  // tiles start 4 cells in; a tile and its gap; a row of tiles and its lines
  const perRow = Math.max(1, Math.floor((width - 2 * INSET + 1) / PITCH));
  const rows = [], boxes = [];
  const set = (x, y, ink) => { while (rows.length <= y) rows.push(new Uint8Array(width)); if (x >= 0 && x < width) rows[y][x] = ink; };
  const phrases = phrasesOf(slices);
  let y = 1, notes = 0, noises = 0, lowest = Infinity, highest = -Infinity;
  phrases.forEach(({ from, to }, number) => {
    const count = to - from, lines = Math.ceil(count / perRow), top = y, bottom = y + 2 + lines * ROW;
    for (let x = 1; x < width - 1; x++) { set(x, top, 1); set(x, bottom, 1); }          // the frame of the phrase
    for (let r = top; r <= bottom; r++) { set(1, r, 1); set(width - 2, r, 1); }
    for (let k = 0; k < count; k++) {
      const s = slices[from + k], next = k + 1 < count && (k + 1) % perRow ? slices[from + k + 1] : null;
      const x = INSET + (k % perRow) * PITCH, ty = top + 3 + Math.floor(k / perRow) * ROW, lineY = ty + 6;
      if (s.kind === "quiet") continue;
      const isNote = s.kind === "note", ink = LEVEL_INKS[s.level];
      const tile = isNote ? letterRows(noteLetter(s.note)) : SIGNS[NOISE_SIGNS[s.sign]];
      tile.forEach((line, dy) => { for (let dx = 0; dx < 5; dx++) if (line[dx] !== ".") set(x + dx, ty + dy, isNote ? ink : 1); });
      // the line under it runs on to the next tile while the same sound goes on
      const on = next && next.kind === s.kind && (isNote ? next.note === s.note : true);
      for (let dx = 0; dx < (on ? PITCH : 5); dx++) if (isNote) set(x + dx, lineY, 1); else if ((x + dx) % 2 === 0) set(x + dx, lineY, ink);
      boxes.push({ at: from + k, glyph: "sound", x, y: ty, w: 5, h: 5 });
      if (isNote) { notes++; lowest = Math.min(lowest, s.note); highest = Math.max(highest, s.note); } else noises++;
    }
    boxes.push({ at: -1 - number, glyph: "phrase", band: true, from, to, x: 1, y: top, w: width - 2, h: bottom - top + 1 });
    y = bottom + 3;
  });
  const h = Math.max(y - 1, 12), cells = new Uint8Array(width * h);
  rows.forEach((line, r) => { if (r < h) cells.set(line, r * width); });
  return { w: width, h, cells, boxes, stats: { slices: slices.length, phrases: phrases.length, notes, noises, lowest, highest } };
}

/** What one slice is, in words: [what, more]. */
export function saySlice(s) {
  const when = `${(s.index * SLICE).toFixed(1).replace(/\.0$/, "")} seconds in`;
  if (s.kind === "note") return [`The note ${noteName(s.note)}`, `About ${Math.round(s.hz)} Hz, ${LEVEL_WORDS[s.level]}. Its tile is the one of the letter ${noteLetter(s.note)}. ${when}.`];
  if (s.kind === "noise") return ["Sound with no note in it", `${NOISE_WORDS[s.sign]}, ${LEVEL_WORDS[s.level]}. ${when}.`];
  return ["Silence", `${when}.`];
}
