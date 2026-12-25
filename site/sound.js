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
//   no note in it         a black middle: a sign for a rumble, a noise, a hiss or a snap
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
// What a sound with no note is called: one slice long it is a tap of some kind, and if it goes on it is a rumble, a breath or a hiss.
export const SHORT_NOISE = ["A thump", "A clap or a tap", "A snap or a click"];
export const HELD_NOISE = ["A low rumble", "A noise, such as a breath", "A hiss"];
/** The sign of a snap or a click, a high sound that is over after one slice: four corners that have sprung open, with a star of paper between them. */
export const SNAP = ["##.##", "#...#", ".....", "#...#", "##.##"];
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

const NAMED = new Map(Array.from({ length: 12 }, (_, name) => [String(noteColours(name).slice(0, 2)), name]));
/** The note that has these colours, by its name: 0 for C to 11 for B. The third colour says nothing more. */
export const noteOf = (colours) => NAMED.get(`${colours[0]},${colours[1]}`);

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
// A slice from a recording of music (music.js) can have marks as well: `again`, the same note is struck once more here;
// `opens`, a new phrase begins, though there was no pause; `beat`, a beat falls here.
// A slice gets a tile when sound fills at least half of it, so a sound of four eighths has four
// tiles wherever it falls. A shorter sound, such as a clap, gets one tile: in the slice that holds
// it, or, if it lies across two, in the second.
const CLEAR = 0.15;          // YIN: a dip this low counts as a match
const VOICED = 0.22;         // a window whose best dip is no lower than this has no note
const DARK = 700, BRIGHT = 1500;       // brightness in Hz: below the first a sound is dark (oo, a hum), above the second bright (ee, a whistle)
const BLOCK = 96;            // the sounding part of a window is found in blocks of this many samples: about 4 thousandths of a second
const TONAL = 0.6;           // a slice is searched for a chord only if this much of it lies in a few peaks of its spectrum

// ---- more than one note at a time ------------------------------------------------------------------
// YIN finds the one period of a sound. Two or three notes together have no period of their own, or a
// long one that belongs to none of them, so the notes of a chord are looked for another way: in the
// spectrum of a whole slice, where each note stands as a row of peaks, at its own frequency and at
// twice, three times, four times that.
const PEAK = 0.04;           // a peak counts if it is at least this much of the strongest
const NEAR = 0.04;           // a peak belongs to a note if it lies within this share of where the note or one of its overtones should be: two thirds of a semitone
const SECOND = 0.22;         // a further note counts if it is at least this strong, against the first
const CLEAN = 0.35;          // a peak is clean if, a little to either side of it, the spectrum is at most this much of it

/** The spectrum of real samples: magnitudes of the first half of a transform whose length is a power of two. */
export function spectrum(samples, length) {
  const re = new Float64Array(length), im = new Float64Array(length), n = Math.min(samples.length, length);
  for (let i = 0; i < n; i++) re[i] = samples[i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / (n - 1)));       // faded in and out, so that a peak stays narrow
  for (let i = 1, j = 0; i < length; i++) {                // put the samples in the order the transform needs
    let bit = length >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { const t = re[i]; re[i] = re[j]; re[j] = t; }
  }
  for (let size = 2; size <= length; size <<= 1) {
    const half = size >> 1, turn = -2 * Math.PI / size;
    for (let k = 0; k < half; k++) {
      const wr = Math.cos(turn * k), wi = Math.sin(turn * k);
      for (let i = k; i < length; i += size) {
        const j = i + half, xr = re[j] * wr - im[j] * wi, xi = re[j] * wi + im[j] * wr;
        re[j] = re[i] - xr; im[j] = im[i] - xi; re[i] += xr; im[i] += xi;
      }
    }
  }
  const out = new Float64Array(length >> 1);
  for (let i = 0; i < out.length; i++) out[i] = Math.hypot(re[i], im[i]);
  return out;
}

/**
 * The notes that sound together in a piece of sound, strongest first: [{ hz, note, strength, own }], and how much
 * of the sound they account for, as `clear` on the list (0 to 1: near 1 for notes, low for noise).
 * `strength` is that of the note's own lowest peak, and `own` says whether an overtone of its own was found.
 * A note an octave, or an octave and a fifth, above another is not told apart from that note's overtones, and is not listed.
 */
export function notesIn(samples, rate) {
  const length = samples.length > 4096 ? 8192 : 4096, mags = spectrum(samples, length), hzOf = (bin) => bin * rate / length;
  const top = Math.floor(Math.min(6000, rate * 0.45) * length / rate), low = Math.ceil(55 * length / rate);
  let most = 0, all = 0;
  for (let k = low; k < top; k++) { most = Math.max(most, mags[k]); all += mags[k] * mags[k]; }
  const found = Object.assign([], { clear: 0 });
  if (!(most > 0)) return found;
  // A steady tone makes a peak of a known width, with nothing left a little way to either side of it. A noise, even
  // one that lies in a narrow band, makes a crowd of peaks with as much between them as on them. Only clean peaks count.
  const peaks = [], aside = Math.max(2, Math.round(2 * length / Math.min(samples.length, length)));
  for (let k = Math.max(low + 1, aside); k < top - aside; k++) {
    const a = mags[k - 1], b = mags[k], c = mags[k + 1];
    if (b < PEAK * most || b < a || b <= c || Math.max(mags[k - aside], mags[k + aside]) > CLEAN * b) continue;
    const bend = a - 2 * b + c, off = bend < 0 ? 0.5 * (a - c) / bend : 0;                 // the top of the peak lies between two bins
    peaks.push({ hz: hzOf(k + off), mag: b - 0.25 * (a - c) * off, used: false });
  }
  const near = (hz) => { let best = null; for (const p of peaks) if (!p.used && Math.abs(p.hz - hz) <= NEAR * hz && (!best || p.mag > best.mag)) best = p; return best; };
  const lowest = 440 * 2 ** ((LOW_NOTE - 69.5) / 12), highest = 440 * 2 ** ((HIGH_NOTE - 68.5) / 12);
  // How much of the sound lies in its sixteen strongest peaks: nearly all of a note or a chord, little of a noise.
  const strong = peaks.slice().sort((a, b) => b.mag - a.mag).slice(0, 16), counted = new Uint8Array(mags.length);
  let held = 0;
  for (const p of strong) { const k = Math.round(p.hz * length / rate); for (let j = k - 2; j <= k + 2; j++) if (j >= low && j < top && !counted[j]) { counted[j] = 1; held += mags[j] * mags[j]; } }
  found.clear = all > 0 ? held / all : 0;
  let first = 0;
  while (found.length < 3) {
    // the note that gathers most: its own peak and those of its overtones, the higher ones counting for less
    let best = null;
    for (const p of peaks) {
      if (p.used || p.hz < lowest || p.hz > highest) continue;
      let sum = p.mag, own = false;
      for (let h = 2; h <= 8; h++) { const q = near(p.hz * h); if (q) { sum += q.mag * 0.85 ** (h - 1); if (h <= 4) own = true; } }
      if (!best || sum > best.sum) best = { peak: p, sum, own };
    }
    if (!best) break;
    if (!found.length) first = best.sum;
    else if (best.sum < SECOND * first || best.peak.mag < SECOND * found[0].strength) break;
    // a note that is an overtone of one already found, or the other way round, is not a note of its own
    const kin = found.some((f) => [2, 3, 4].some((m) => Math.abs(best.peak.hz / f.hz / m - 1) < NEAR || Math.abs(f.hz / best.peak.hz / m - 1) < NEAR));
    const hz = best.peak.hz;
    for (let h = 1; h <= 16; h++) for (const p of peaks) if (!p.used && Math.abs(p.hz - hz * h) <= NEAR * hz * h) p.used = true;
    if (kin) continue;
    found.push({ hz, note: Math.max(LOW_NOTE, Math.min(HIGH_NOTE, Math.round(69 + 12 * Math.log2(hz / 440)))), strength: best.peak.mag, own: best.own });
  }
  return found;
}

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
    this.heard = 0;                          // samples taken so far
    this.tapes = new Map();                  // the samples of each slice not yet closed, for the search for chords: { data, n }
    this.held = null;                        // the last slice, kept back until the next one says whether its extra notes go on
    this.mainBefore = null;                  // the note of the slice before, and the extra notes that were heard in it
    this.alsoBefore = [];
  }

  /** Take more samples (a Float32Array, one channel). Returns the slices that are now complete. */
  push(samples) {
    const all = new Float32Array(this.kept.length + samples.length);
    all.set(this.kept);
    for (let i = 0, k = this.kept.length; i < samples.length; i++, k++) {       // remove a standing offset and the deepest rumble
      const x = samples[i]; this.after = x - this.before + 0.995 * this.after; this.before = x; all[k] = this.after;
      const slice = Math.floor(this.heard / this.sliceLength), place = Math.floor((this.heard - slice * this.sliceLength) / this.step);
      let tape = this.tapes.get(slice);
      if (!tape) this.tapes.set(slice, tape = { data: new Float32Array(Math.ceil(this.sliceLength / this.step)), n: 0 });
      tape.data[place] += this.after / this.step; tape.n = place + 1; this.heard++;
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
      while (number > this.slice) { this.pass(this.close(), out); this.slice++; }
      this.frames.push(this.window(all, at));
    }
    this.kept = all.slice(at); this.start += at;
    return out;
  }

  /** The sound has ended: the slice that was being gathered, if it holds anything. */
  finish() {
    const out = [];
    if (this.frames.length) this.pass(this.close(), out);
    this.slice++;
    this.pass(null, out);
    return out;
  }

  /**
   * A slice is kept back until the one after it is known. An extra note counts only if it is heard in two slices
   * running: where a voice moves from one note to the next, both are in the same slice for a moment, and that is no chord.
   */
  pass(slice, out) {
    const held = this.held;
    if (held) {
      if (held.heard) {
        const after = (slice && slice.heard) || [], also = held.heard.filter((n) => this.alsoBefore.includes(n) || after.includes(n));
        this.alsoBefore = held.heard;
        delete held.heard;
        if (also.length) held.also = also;
      } else this.alsoBefore = [];
      out.push(held);
    }
    this.held = slice;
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
    const slice = this.closed();
    this.mainBefore = slice.kind === "note" ? slice.note : null;       // a silence or a noise ends what led before
    return slice;
  }

  closed() {
    const frames = this.frames; this.frames = [];
    const index = this.count++, quiet = { kind: "quiet", index };
    const tape = this.tapes.get(index);
    this.tapes.delete(index);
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
    const noteOf = (f) => Math.max(LOW_NOTE, Math.min(HIGH_NOTE, Math.round(69 + 12 * Math.log2(f / 440))));
    // More than one note? The spectrum of the whole slice is asked.
    let more = [];
    if (tape && tape.n > this.n / 2) {
      const found = notesIn(tape.data.subarray(0, tape.n), this.rate / this.step);
      if (found.length > 1 && found.clear >= TONAL) {
        // The note that YIN heard stands if it is one of them. If it is none of them, it is no note that sounds: the long
        // period that the notes of a chord share, or a pitch between two of them. And a chord with no period at all
        // was taken for a noise. Then the note of the slice before goes on if it is among them, and otherwise the lowest leads.
        const mine = kind === "note" ? noteOf(hz) : null, same = found.find((f) => f.note === mine && Math.abs(Math.log2(f.hz / hz)) < 1 / 24);
        const lead = same || found.find((f) => f.note === this.mainBefore) || found.slice().sort((a, b) => a.note - b.note)[0];
        if (!same) {
          if (kind !== "note") { const tilts = heard.map((f) => f.tilt).sort((a, b) => a - b), tilt = tilts[tilts.length >> 1] || 0; bright = tilt < DARK ? 0 : tilt < BRIGHT ? 1 : 2; }
          kind = "note"; hz = lead.hz;
        }
        // a peak a semitone from the leading note is more likely that note wavering than another note
        more = found.filter((f) => f !== lead && Math.abs(f.note - noteOf(hz)) > 1).map((f) => f.note).slice(0, 2).sort((a, b) => a - b);
      }
    }
    if (kind === "note") return { kind, index, note: noteOf(hz), hz, db, bright, heard: more };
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
/** The slices as phrases: [{ from, to }], cut where the sound stops for PHRASE_GAP slices or more, and where a slice says that it opens one. */
export function phrasesOf(slices) {
  const out = [];
  let from = -1, last = -1;
  slices.forEach((s, i) => {
    if (s.kind === "quiet") return;
    if (from < 0 || i - last > PHRASE_GAP || s.opens) { if (from >= 0) out.push({ from, to: last + 1 }); from = i; }
    last = i;
  });
  if (from >= 0) out.push({ from, to: last + 1 });
  return out;
}

/** The loudness that counts as loud in these slices, in decibels: nine tenths of the slices with sound in them stay under it. */
export function loudOf(slices) {
  const all = slices.filter((s) => s.kind !== "quiet").map((s) => s.db).sort((a, b) => a - b);
  return all.length ? all[Math.floor((all.length - 1) * 0.9)] : 0;                // one bang among ten slices does not make the rest quiet
}

/**
 * How loud each slice is, 0 to 3 for quiet, soft, strong, loud, and -1 for silence. It is judged
 * against the sound itself: the level that nine tenths of its slices stay under is "loud", and the
 * steps below it are 3, 8 and 14 decibels. So a faint microphone and a strong one give the same picture.
 */
export function levelsOf(slices) {
  const top = loudOf(slices);
  return slices.map((s) => (s.kind === "quiet" ? -1 : s.db >= top - 3 ? 3 : s.db >= top - 8 ? 2 : s.db >= top - 14 ? 1 : 0));
}

/** One phrase as what happens in it: [{ kind, at, n, note | sign }]. A note that is held, a noise that goes on and a silence are each one. What is struck again is another. */
export function eventsOf(slices, { from, to }) {
  const out = [];
  for (let i = from; i < to; i++) {
    const s = slices[i], last = out[out.length - 1];
    const same = last && !s.again && last.kind === s.kind && (s.kind === "quiet" || (s.kind === "note" ? last.note === s.note && last.also === String(s.also || "") : last.sign === s.sign));
    if (same) last.n++; else out.push({ kind: s.kind, at: i, n: 1, note: s.note, sign: s.sign, also: String(s.also || "") });
  }
  return out;
}

/**
 * The medallion of one sound, 9 by 9 cells of ink:
 *   the middle, 5 by 5: which note. It is the tile of the note's letter, in the note's three colours
 *     from the outside in. For a noise it is the black picture of its sign; `once` says that it is over after this
 *     slice, which makes a hiss a snap.
 *   the ring around it: how loud. Nothing, four marks, a dotted ring, a whole ring.
 *   the points outside the ring: how bright. None, four, eight. A noise has none.
 */
export function medallion(s, level, once = false) {
  const isNote = s.kind === "note", inks = isNote ? noteColours(s.note) : [1, 1, 1];
  const core = isNote ? letterRows(noteLetter(s.note)) : once && s.sign === 2 ? SNAP : SIGNS[NOISE_SIGNS[s.sign]];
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
export const BEADS = [["...", ".#.", "..."], [".#.", "###", ".#."], ["###", "#.#", "###"], ["###", "###", "###"]];

// ------------------------------------------------------------- the beat
/**
 * A steady beat in the slices, or null: { period, bpm, steady, beats }.
 *   period  slices from one beat to the next (it need not be a whole number)
 *   bpm     beats a minute
 *   steady  0 to 1: how closely the sounds keep to the grid the beat was found from
 *   beats   the number of every slice that a beat falls in, from the first sound to the last
 * The beat is found from where sounds start, which is known to an eighth of a second:
 *   1. The grid. For every period from a quarter second to a second and a half, each start is a hand on a clock that
 *      goes round once a period. If the starts keep time the hands point the same way; `steady` is how long the arrow
 *      of all hands together is. The grid is the longest period that does nearly as well as the best. Starts that do
 *      not keep time give a short arrow for every period, and then there is no beat: speech has none.
 *   2. The beat. A grid faster than 150 a minute is the notes between the beats, so the beat is every second, third or
 *      fourth line of it: whichever brings it between 75 and 150 a minute and has the longer sounds starting on it.
 */
export function beatOf(slices) {
  const known = slices.flatMap((s, k) => (s.beat ? [k] : []));             // music was read for its beat when it was read (music.js)
  if (known.length >= 6) {
    const gaps = known.slice(1).map((k, i) => k - known[i]), usual = gaps.slice().sort((a, b) => a - b)[gaps.length >> 1], held = gaps.filter((gap) => Math.abs(gap - usual) <= 1), period = held.reduce((a, b) => a + b, 0) / held.length;
    return { period: +period.toFixed(3), bpm: Math.round(60 / (period * SLICE)), steady: 1, beats: known };
  }
  const starts = [];
  for (const phrase of phrasesOf(slices)) for (const e of eventsOf(slices, phrase)) if (e.kind !== "quiet") starts.push({ at: e.at, n: Math.min(e.n, 8) });
  const count = starts.length;
  if (count < 6) return null;
  const arrow = (period, weighted) => {
    let x = 0, y = 0, all = 0;
    for (const s of starts) { const turn = 2 * Math.PI * s.at / period, w = weighted ? s.n : 1; x += w * Math.cos(turn); y += w * Math.sin(turn); all += w; }
    return { length: Math.hypot(x, y) / all, phase: ((Math.atan2(y, x) / (2 * Math.PI) * period) % period + period) % period };
  };
  const tried = [];
  for (let period = 2; period <= 12.001; period += 0.02) tried.push({ period, ...arrow(period) });
  const best = Math.max(...tried.map((t) => t.length));
  // Few starts can line up by chance: the arrow has to be long for how few they are.
  if (best < 0.8 || count * best * best < 7) return null;
  let grid = null;
  tried.forEach((t, i) => { if (t.length >= 0.92 * best && t.length >= (tried[i - 1]?.length ?? 0) && t.length >= (tried[i + 1]?.length ?? 0)) grid = t; });
  // from the grid to the beat
  const onBeat = (period, phase) => starts.reduce((sum, s) => { const off = (((s.at - phase) % period) + period) % period; return sum + (Math.min(off, period - off) <= 0.5 ? s.n : 0); }, 0);
  let chosen = { period: grid.period, phase: grid.phase, held: -1 };
  if (grid.period < 3.2) {
    for (let k = 2; k <= 4; k++) {
      const period = grid.period * k;
      if (period < 3.2 || period > 6.4) continue;
      // of two that do as well, the one the first sound starts on
      for (let j = 0; j < k; j++) { const phase = grid.phase + j * grid.period, off = (((starts[0].at - phase) % period) + period) % period, held = onBeat(period, phase) + (Math.min(off, period - off) <= 0.5 ? 0.01 : 0); if (held > chosen.held) chosen = { period, phase, held }; }
    }
  }
  const first = starts[0].at, last = slices.reduce((end, s, i) => (s.kind === "quiet" ? end : i), 0), beats = [];
  let t = chosen.phase;
  while (t > first - 0.5) t -= chosen.period;
  for (t += chosen.period; t <= last + 0.5; t += chosen.period) { const at = Math.round(t); if (at >= 0 && at < slices.length && beats[beats.length - 1] !== at) beats.push(at); }
  return { period: +chosen.period.toFixed(2), bpm: Math.round(60 / (chosen.period * SLICE)), steady: +best.toFixed(2), beats };
}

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
export const TEETH = [[1, 0], [1, 2, 1, 0], [1, 2, 3, 2, 1, 0]];

/**
 * The looks of a flat sound drawing. "line": the sounds in a row on paper, the tune as a line below. "woven": the same
 * sounds on a filled ground, the tune as the shape of the paper around them. "ribbon": the ribbon of the 3D painting, laid flat.
 */
export const LOOKS = ["line", "woven", "ribbon"];
// The ground of the woven look and of the ribbon: a trellis in the second colour of the phrase on its main colour, with a dot of the third in each opening.
const TRELLIS = 6;
export const ground = (u, v, key) => {
  const a = (((u + v) % TRELLIS) + TRELLIS) % TRELLIS, b = (((u - v) % TRELLIS) + TRELLIS) % TRELLIS;
  return a === 0 || b === 0 ? key[1] : a === TRELLIS / 2 && b === TRELLIS / 2 ? key[2] : key[0];
};

/**
 * The ribbon: a woven band with the sounds on paper between black edges, a trellis ground beside it and teeth along both
 * sides. The louder a sound, the wider the paper around it, and the ribbon with it. The paper has a line in the second
 * colour of the note just inside its edge. This is one stretch of it, spread out: for each stitch along it a column of
 * RIBBON_ROWS cells, from the far side up. The flat drawing puts them on the page as they are; in 3D (solid.js) each is a
 * piece of cloth, some with a block that stands out.
 *   pieces   what lies on it, in order: { kind, x, w }, x being the stitch it starts at. "star" opens the ribbon. "medal",
 *            "bead" and "chord" have their event `e`, slice `s`, `level` and `inks`, a chord its `notes`; "quiet" is a silence. `beat`: a beat falls there
 *   n        how many stitches long it is
 *   key      the three colours of its star, ground and teeth
 *   from, to   the stitches asked for
 *   end      false while it is still growing: its end is left as wide as it is
 *   cut      [start, end]: where the ribbon does not end but is cut at the edge of a page, and goes on in the next line.
 *            false: it ends there. true: it is cut. "paper": the paper goes on. "held": the last sound does too
 * Returns { ink, high, slot, from }: the ink of each cell, column by column (RIBBON_NONE where there is no ribbon), how far
 * it stands out in 3D, in stitches, and which symbol of its slice it belongs to: see SLOT, and 0 for the cloth.
 */
export function ribbon(pieces, n, key, { from = 0, to = n, end = true, cut = [false, false] } = {}) {
  const lo = Math.max(0, from - AROUND), hi = Math.min(n, to + AROUND), many = hi - lo;
  const ink = new Uint8Array((to - from) * RIBBON_ROWS).fill(RIBBON_NONE), high = new Float32Array((to - from) * RIBBON_ROWS), slot = new Uint8Array((to - from) * RIBBON_ROWS), reach = new Int8Array(many).fill(-9), tint = new Uint8Array(many);
  const set = (u, v, i, h, s = 0) => { if (u >= from && u < to && v >= -RIBBON_HALF && v <= RIBBON_HALF) { const c = (u - from) * RIBBON_ROWS + v + RIBBON_HALF; ink[c] = i; high[c] = h; slot[c] = s; } };
  const near = pieces.map((p, i) => [p, i]).filter(([p, i]) => p.x < hi + 2 && (pieces[i + 1] ? pieces[i + 1].x : p.x + p.w) > lo - 2);
  const on = [typeof cut[0] === "string", typeof cut[1] === "string"], held = [cut[0] === "held", cut[1] === "held"], final = pieces.length - 1;
  // the paper: how many rows of it lie beyond the nine of the patterns. The louder, the more.
  for (const [p, i] of near) {
    if (p.kind === "quiet") continue;
    const next = pieces[i + 1], goes = p.kind !== "star" && next && next.e, sung = p.e && p.e.kind === "note";
    const far = p.kind === "star" ? 1 : sung ? p.level + 1 : 0;
    for (let u = Math.max(lo, on[0] && i === 0 ? 0 : p.x - 1); u <= Math.min(hi - 1, on[1] && i === final ? n - 1 : goes ? next.x - 2 : p.x + p.w); u++) { reach[u - lo] = far; tint[u - lo] = sung ? p.inks[1] : 0; }
  }
  // its edge moves one row for each stitch along, and starts two rows out at either end of a run of sounds
  const edge = (beside) => Math.max(1, beside < 0 ? 1 : beside) + 1;
  for (let u = 1; u < many; u++) if (reach[u] >= 0) reach[u] = Math.min(reach[u], edge(reach[u - 1]));
  for (let u = many - 2; u >= 0; u--) if (reach[u] >= 0) reach[u] = Math.min(reach[u], edge(reach[u + 1]));
  // how wide the cloth is: the paper, its edge and three rows of ground, changing no faster than the paper does
  const wide = Int8Array.from(reach, (r) => 4 + Math.max(r, 0) + 1 + SIDE);
  for (let u = 1; u < many; u++) wide[u] = Math.min(wide[u], wide[u - 1] + 1);
  for (let u = many - 2; u >= 0; u--) wide[u] = Math.min(wide[u], wide[u + 1] + 1);
  const paper = (u, v) => u >= lo && u < hi && reach[u - lo] >= 0 && Math.abs(v) <= 4 + reach[u - lo];
  for (let u = from; u < to; u++) {
    const tip = Math.min(cut[0] ? AROUND : u, end && !cut[1] ? n - 1 - u : AROUND), w = Math.min(wide[u - lo], 3 + 2 * tip), tooth = tip < 4 ? 0 : TEETH[2][u % 6], r = reach[u - lo];       // blunt points at both ends
    for (let v = -w - tooth; v <= w + tooth; v++) {
      const a = Math.abs(v);
      if (a > w) { set(u, v, key[1], 0.5); continue; }
      if (paper(u, v)) { const line = tint[u - lo] && r > 1 && a === 4 + r; set(u, v, line ? tint[u - lo] : 0, line ? 0.5 : 0); continue; }
      let beside = false;
      for (let dy = -1; dy <= 1 && !beside; dy++) for (let dx = -1; dx <= 1; dx++) if (paper(u + dx, v + dy)) { beside = true; break; }
      if (beside) set(u, v, 1, 0.7);
      else { const i = ground(u, v, key); set(u, v, i, i === key[0] ? 0 : 0.35); }
    }
  }
  // what lies on it
  const stamp = (rows, x, v0, h, s) => rows.forEach((row, y) => { for (let dx = 0; dx < row.length; dx++) if (row[dx]) set(x + dx, v0 - y, row[dx], typeof h === "function" ? h(dx, y) : h, s); });
  const string = (a, b, i) => { for (let u = a; u < b; u++) set(u, 0, i, 0.9); };
  for (const [p, i] of near) {
    if (p.beat) for (let dx = -1; dx <= 1; dx++) { const u = p.x + (p.w >> 1) + dx; if (u >= lo && u < hi) set(u, -(4 + Math.max(reach[u - lo], 0) + 3), 0, 0.9); }
    if (p.kind === "quiet") continue;
    if (p.kind === "star") { stamp(starTile(key), p.x, 4, 1.4, SLOT.star); continue; }
    const up = STAND[p.level];
    if (p.kind === "medal") stamp(medallion(p.s, p.level, p.e.n === 1), p.x, 4, (x, y) => RELIEF[Math.max(Math.abs(x - 4), Math.abs(y - 4))] * 0.8 * up, SLOT.medal);
    else if (p.kind === "chord") p.notes.forEach((note, m) => stamp(noteTile(note), p.x, p.notes.length === 1 ? 2 : m ? -1 : 5, 1.4 * up, SLOT.chord + m));
    else stamp(beadTile(p.level, p.inks[0]), p.x, 1 + liftOf(p), 1.5 * up, SLOT.bead);
    const before = pieces[i - 1];                    // the string, from the piece before it of the same sound
    if (p.kind !== "medal" && before && before.e === p.e) string(before.x + before.w, p.x, p.inks[0]);
    if (p.kind === "chord" && p.notes.length > 1) string(p.x, p.x + p.w, p.inks[0]);
    if (held[0] && i === 0) string(0, p.x, p.inks[0]);
    if (held[1] && i === final) string(p.x + p.w, n, p.inks[0]);
  }
  return { ink, high, slot, from };
}
const SIDE = 3;                                      // rows of ground between the edge of the paper and the teeth
/** The ribbon never reaches further than this many rows from its middle; so many rows it has; and the ink of a cell where there is none. */
export const RIBBON_HALF = 4 + 4 + 1 + SIDE + 3, RIBBON_ROWS = 2 * RIBBON_HALF + 1, RIBBON_NONE = 255;
const AROUND = 16;                                   // what a stretch of the ribbon looks like depends on no more than this many stitches on either side of it
/** In 3D: how far blocks stand out, for a quiet, soft, strong and loud sound, and the blocks of a medallion from its middle outwards, in stitches. */
export const STAND = [0.6, 0.8, 1, 1.35], RELIEF = [3, 2.5, 1.9, 1.3, 0.8];
/** The star that opens a phrase or a stroke, 9 by 9; and the tile of a note, the middle of its medallion. */
export const starTile = (key) => { const g = glyphGrid("fn", key); return Array.from({ length: 9 }, (_, y) => g.cells.subarray((y + 1) * g.w + 1, (y + 1) * g.w + 10)); };
export const noteTile = (note) => { const m = medallion({ kind: "note", note, bright: 0 }, 0); return Array.from({ length: 5 }, (_, y) => m[y + 2].slice(2, 7)); };
export const beadTile = (level, ink) => BEADS[level].map((r) => [...r].map((c) => (c === "#" ? ink : 0)));
/** The symbols there can be in one slice, by number: the star that opens a stroke, a medallion or a bead, and up to two more notes of a chord. */
export const SLOT = { star: 1, medal: 2, bead: 2, chord: 3 }, SLOTS = 4;
/** How much higher a bead sits: a row when its note is a little sharp, a row lower when it is a little flat. */
export const liftOf = (p) => { const off = p.e.kind === "note" ? 12 * Math.log2(p.s.hz / 440) + 69 - p.e.note : 0; return off > 0.2 ? 1 : off < -0.2 ? -1 : 0; };

// The pieces of a phrase in the order they are heard: the star that opens it, `open` empty cells, then a medallion and its beads for each sound.
function piecesOf(events, open) {
  const pieces = [{ kind: "star", w: 9, gap: open }];
  for (const e of events) for (let k = 0; k < e.n; k++) {
    pieces.push(e.kind === "quiet" ? { kind: "quiet", w: 3, gap: 1, at: e.at + k } : { kind: k ? "bead" : "medal", w: k ? 3 : 9, gap: 1, e, k, at: e.at + k });
    if (!k && e.kind === "note" && e.also) pieces.push({ kind: "chord", w: 5, gap: 1, e, k: 0, at: e.at, notes: e.also.split(",").map(Number).sort((a, b) => b - a) });       // the other notes of a chord, the highest first
  }
  return pieces;
}
// The pieces set in lines between two columns: one that does not fit starts the next line. A medallion takes the other notes of its chord with it.
function linesOf(pieces, left, right) {
  const lines = [[]];
  let x = left;
  for (const [i, p] of pieces.entries()) {
    const chord = pieces[i + 1] && pieces[i + 1].kind === "chord" ? p.gap + pieces[i + 1].w : 0;
    if (x + p.w + chord > right && x > left) { lines.push([]); x = left; }
    p.x = x; x += p.w + p.gap; lines[lines.length - 1].push(p);
  }
  return lines;
}
// The lines moved to where they are wanted between the two columns. Silence at either end of a line is not counted, as a space is not in a line of words.
function alignLines(lines, align, left, right) {
  if (align !== "left") lines.forEach((ps, n) => {
    const a = ps.findIndex((p) => p.kind !== "quiet"), b = ps.findLastIndex((p) => p.kind !== "quiet");
    if (a < 0) return;
    const from = ps[a].x, room = right - left - (ps[b].x + ps[b].w - from);
    if (align !== "justify") { const by = left + (align === "right" ? room : room >> 1) - from; for (const p of ps) p.x += by; return; }
    if (n === lines.length - 1) return;                   // the last line of a phrase stays as it is
    // The line is stretched where one sound ends and the next begins, so beads stay with their medallion.
    // A line with no such place, the middle of one long sound, is left as it is, like a line of one word.
    const cuts = ps.flatMap((p, i) => (i > a && i <= b && p.kind === "medal" ? [i] : []));
    let by = left - from;
    ps.forEach((p, i) => { const q = cuts.indexOf(i); if (q >= 0 && room > 0) by += Math.floor((q + 1) * room / cuts.length) - Math.floor(q * room / cuts.length); p.x += by; });
  });
  return lines;
}

/**
 * Draw slices on a page `width` cells wide, in one of the LOOKS and laid out as the rest says (see
 * LAYOUT). Returns a pattern like buildPattern's: { w, h, cells, boxes, stats }. Each medallion and
 * bead has a box whose `at` is the number of its slice; each phrase has a box for its star and one,
 * with `band` set, for its frame, both with a negative `at` and the slices it runs `from` and `to`.
 *
 *   a frame      one phrase. Its rail has bigger teeth the more different notes the phrase holds, and
 *                its star is in the colours of the note heard most in it.
 *   a medallion  a sound as it starts: which note, how loud, how bright (see medallion)
 *   small tiles  right after a medallion: the other notes of a chord, one or two, each the tile of its note in its
 *                own colours. One sits on the string, two above and below it.
 *   beads        the same sound going on, one for each eighth of a second, on a string from its medallion.
 *                They sit above or below the string when the note is sung a little sharp or flat.
 *   an empty place  silence, as wide as a bead for each eighth of a second
 *   a dash below    a beat falls here, if the sounds keep a steady beat (see beatOf)
 *   the tune     "line": a line below that rises and falls with the notes of the phrase.
 *                "woven": the sounds lie on paper with a black edge, on a ground in the colours of the
 *                phrase. The paper is the tune, mirrored above and below: narrow around the highest
 *                note of the phrase, wide around the lowest, and tight around a sound with no note.
 *                Inside the edge runs a line in the second colour of the note. The edge moves one row
 *                for each column, so a change of note is a stepped slope and each run of sounds ends
 *                in a blunt point.
 *
 * "ribbon" has no frames: see drawRibbon.
 */
export function drawSound(slices, { width = 80, look = "line", teeth = LAYOUT.teeth, align = LAYOUT.align, spacing = LAYOUT.spacing, between = LAYOUT.between, margin = LAYOUT.margin } = {}) {
  if (look === "ribbon") return drawRibbon(slices, { width, align, spacing, between, margin });
  const woven = look === "woven", around = teeth === "around";
  // A line of the woven look reaches REACH rows above and below its medallions: the paper at its widest (an empty row, the steps of the tune, the coloured line), its edge, a row of ground.
  const BAND = 9, TUNE = 5, BODY = BAND + 1 + TUNE, REACH = TUNE + 3, LINE = Math.round((woven ? REACH + BAND + REACH : BODY + 2) * spacing);
  const rows = [], boxes = [], levels = levelsOf(slices), phrases = phrasesOf(slices), beat = beatOf(slices), onBeat = new Set(beat ? beat.beats : []);
  const put = (x, y, ink) => { while (rows.length <= y) rows.push(new Uint8Array(width)); if (x >= 0 && x < width) rows[y][x] = ink; };
  const set = (x, y, ink) => { if (ink) put(x, y, ink); else while (rows.length <= y) rows.push(new Uint8Array(width)); };
  const stamp = (grid, gx, gy, w, h, off = 0) => { for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) set(gx + dx, gy + dy, grid[dy + off][dx + off]); };
  let y = 1, end = 0, notes = 0, noises = 0, chords = 0, lowest = Infinity, highest = -Infinity;
  phrases.forEach((phrase, number) => {
    const events = eventsOf(slices, phrase), sung = events.filter((e) => e.kind === "note");
    const low = Math.min(...sung.map((e) => e.note)), high = Math.max(...sung.map((e) => e.note));
    const stepOf = (note) => (high > low ? Math.round((high - note) / (high - low) * (TUNE - 1)) : (TUNE - 1) >> 1);      // where a note lies in the phrase: 0 the highest, 4 the lowest
    // the note heard most gives the phrase its colours
    const heard = new Map();
    for (const e of sung) heard.set(e.note % 12, (heard.get(e.note % 12) || 0) + e.n);
    const most = [...heard].sort((a, b) => b[1] - a[1])[0];           // of two heard as much, the one heard first
    const key = most ? noteColours(most[0]) : [1, 1, 1], variety = new Set(sung.map((e) => e.note)).size;
    const depth = TEETH[variety <= 2 ? 0 : variety <= 7 ? 1 : 2], deep = depth.length / 2;      // deep: how many rows the teeth take
    // What is in a frame keeps clear of the frame, of teeth down its sides and of the margin asked for.
    // "line": as if every rail had the biggest teeth, so that all phrases start in the same column.
    // "woven": the ground starts at the frame, or at a line inside the rail when the teeth run all round; the paper needs two cells and a cell of ground.
    const edge = woven ? (around ? 5 + deep : 2) + 3 : around ? 3 + TEETH[2].length / 2 + 1 : 4;
    const pad = Math.max(0, Math.min(margin, (width - 2 * edge - 13) >> 1)), INSET = edge + pad, right = width - INSET;
    const top = y, seaTop = top + 1 + 1 + deep + 2, seaLeft = around ? 5 + deep : 2, seaRight = width - 1 - seaLeft;      // woven: where the ground starts, under a line that closes the rail
    const first = woven ? seaTop + pad + REACH : top + 1 + 1 + deep + 1 + pad;        // the top of the medallions of the first line

    // 1 to 3. the pieces, the lines they are set in, and the alignment of those. In the woven look there has to be room for the edge between the star's paper and the next.
    const lines = alignLines(linesOf(piecesOf(events, woven ? 3 : 1), INSET, right), align, INSET, right);
    const last = first + (lines.length - 1) * LINE, seaBottom = last + BAND + REACH - 1 + pad;
    const bottom = woven ? seaBottom + 1 + (around ? deep + 3 : 0) : last + BODY + pad + (around ? deep + 1 : 0) + 1;
    // 4. woven: the ground, then the paper under each run of sounds
    if (woven) {
      for (let gy = seaTop; gy <= seaBottom; gy++) for (let gx = seaLeft; gx <= seaRight; gx++) put(gx, gy, ground(gx - (width >> 1), gy - seaTop, key));
      lines.forEach((ps, line) => {
        // How many rows of paper lie above and below the medallions in each column (NONE: no paper there),
        // and the ink of the line that runs just inside its edge.
        const ly = first + line * LINE, NONE = -9, reach = new Int8Array(width).fill(NONE), tint = new Uint8Array(width);
        ps.forEach((p, i) => {
          if (p.kind === "quiet") return;
          const next = ps[i + 1], on = p.kind !== "star" && next && next.e;             // the paper runs on to the next sound; the star has paper of its own
          const isNote = p.kind !== "star" && p.e.kind === "note", far = p.kind === "star" ? 1 : isNote ? stepOf(p.e.note) + 2 : 0;
          for (let px = p.x - 1; px <= (on ? next.x - 2 : p.x + p.w); px++) if (px >= 0 && px < width) { reach[px] = far; tint[px] = isNote ? noteColours(p.e.note)[1] : 0; }
        });
        // The edge moves one row for each column. It starts two rows out at either end and beside a sound with no note,
        // so that over the ten columns of a medallion it always gets as far as its note asks.
        const from = (beside) => Math.max(1, beside === NONE ? 1 : beside) + 1;
        for (let px = 1; px < width; px++) if (reach[px] !== NONE) reach[px] = Math.min(reach[px], from(reach[px - 1]));
        for (let px = width - 2; px >= 0; px--) if (reach[px] !== NONE) reach[px] = Math.min(reach[px], from(reach[px + 1]));
        const paper = (px, py) => px >= 0 && px < width && reach[px] !== NONE && py >= ly - reach[px] && py < ly + BAND + reach[px];
        for (let py = ly - REACH; py < ly + BAND + REACH; py++) for (let px = seaLeft; px <= seaRight; px++) {
          if (paper(px, py)) { put(px, py, tint[px] && reach[px] > 1 && (py === ly - reach[px] || py === ly + BAND - 1 + reach[px]) ? tint[px] : 0); continue; }
          let beside = false;
          for (let dy = -1; dy <= 1 && !beside; dy++) for (let dx = -1; dx <= 1; dx++) if (paper(px + dx, py + dy)) { beside = true; break; }
          if (beside) put(px, py, 1);
        }
      });
    }
    // 5. draw the pieces
    lines.forEach((ps, line) => {
      const ly = first + line * LINE, ty = ly + BAND + 1;
      let before = null;                                     // the last piece of the tune, to join the next one to
      ps.forEach((p, i) => {
        // the beat: a dash under whatever is sounding, or not sounding, when a beat falls. Black under the line of the tune; on the ground of the woven look, the colour of paper.
        if (onBeat.has(p.at) && p.kind !== "chord") for (let dx = -1; dx <= 1; dx++) { if (woven) put(p.x + (p.w >> 1) + dx, ly + BAND + REACH - 1, 0); else set(p.x + (p.w >> 1) + dx, ly + BODY, 1); }
        if (p.kind === "star") {
          const star = glyphGrid("fn", key), rowsOfStar = Array.from({ length: 11 }, (_, r) => star.cells.subarray(r * 11, r * 11 + 11));
          stamp(rowsOfStar, p.x, ly, BAND, BAND, 1);
          boxes.push({ at: -1 - number, glyph: "phrase", from: phrase.from, to: phrase.to, x: p.x, y: ly, w: BAND, h: BAND });
          return;
        }
        if (p.kind === "quiet") { before = null; return; }
        const at = p.e.at + p.k, s = slices[at], isNote = p.e.kind === "note", inks = isNote ? noteColours(p.e.note) : [1, 1, 1];
        if (p.kind === "medal") {
          stamp(medallion(s, levels[at], p.e.n === 1), p.x, ly, BAND, BAND);
          boxes.push({ at, glyph: "sound", x: p.x, y: ly, w: BAND, h: BAND });
          if (isNote) { notes++; lowest = Math.min(lowest, p.e.note); highest = Math.max(highest, p.e.note); } else noises++;
        } else if (p.kind === "chord") {
          // The other notes that sound with this one: for each the middle of a medallion, the tile of the note in its own colours.
          // One sits on the string; two sit above and below it, the higher note above.
          p.notes.forEach((note, n) => {
            const tile = medallion({ kind: "note", note, bright: 0 }, 0), top = p.notes.length === 1 ? ly + 2 : ly - 1 + n * 6;
            for (let dy = 0; dy < 5; dy++) for (let dx = 0; dx < 5; dx++) set(p.x + dx, top + dy, tile[dy + 2][dx + 2]);
          });
          boxes.push({ at, glyph: "chord", x: p.x, y: ly - 1, w: 5, h: 11 });
          chords++; lowest = Math.min(lowest, ...p.notes); highest = Math.max(highest, ...p.notes);
          if (p.notes.length > 1) for (let sx = p.x; sx < p.x + p.w; sx++) set(sx, ly + 4, inks[0]);
        } else {
          // a little sharp sits a row higher, a little flat a row lower
          const off = isNote ? 12 * Math.log2(s.hz / 440) + 69 - p.e.note : 0, lift = off > 0.2 ? -1 : off < -0.2 ? 1 : 0;
          BEADS[levels[at]].forEach((r, dy) => { for (let dx = 0; dx < 3; dx++) if (r[dx] === "#") set(p.x + dx, ly + 3 + lift + dy, inks[0]); });
          boxes.push({ at, glyph: "sound", x: p.x, y: ly + 2, w: 3, h: 5 });
        }
        // the string: what follows a medallion hangs on it, so a held sound and the notes of a chord are seen as one thing
        const held = ps[i - 1];
        if (p.kind !== "medal" && held && held.e === p.e) for (let sx = held.x + held.w; sx < p.x; sx++) set(sx, ly + 4, inks[0]);
        if (!isNote || woven) { before = null; return; }
        // the line of the tune under a note. It runs on to the next piece when the tune goes on there.
        const next = ps[i + 1], on = next && next.e && next.e.kind === "note", reach = on ? next.x - p.x : p.w, step = stepOf(p.e.note);
        for (let dx = 0; dx < reach; dx++) set(p.x + dx, ty + step, inks[1]);
        if (before && before.end === p.x && before.step !== step) for (let r = Math.min(before.step, step); r <= Math.max(before.step, step); r++) set(p.x, ty + r, inks[1]);
        before = { end: p.x + reach, step };
      });
    });
    // the frame of the phrase, and its rail: under the top, or along all four sides
    const across = width - 4, down = bottom - top - 1;
    // Along all four sides the teeth are counted from both ends of a side, so the four corners come out alike.
    const tooth = (i, n) => depth[(around ? Math.min(i, n - 1 - i) : i) % depth.length];
    for (let i = 0; i < across; i++) for (let r = 1; r <= tooth(i, across); r++) { set(2 + i, top + 1 + r, key[1]); if (around) set(2 + i, bottom - 1 - r, key[1]); }
    if (around) for (let j = 0; j < down; j++) for (let r = 1; r <= tooth(j, down); r++) { set(2 + r, top + 1 + j, key[1]); set(width - 3 - r, top + 1 + j, key[1]); }
    for (let i = 0; i < across; i++) { set(2 + i, top + 1, key[0]); if (around) set(2 + i, bottom - 1, key[0]); }
    if (around) for (let j = 0; j < down; j++) { set(2, top + 1 + j, key[0]); set(width - 3, top + 1 + j, key[0]); }
    if (woven) {                                             // a line closes the rail off from the ground
      for (let gx = seaLeft - 1; gx <= seaRight + 1; gx++) { set(gx, seaTop - 1, 1); if (around) set(gx, seaBottom + 1, 1); }
      if (around) for (let gy = seaTop - 1; gy <= seaBottom + 1; gy++) { set(seaLeft - 1, gy, 1); set(seaRight + 1, gy, 1); }
    }
    for (let fx = 1; fx < width - 1; fx++) { set(fx, top, 1); set(fx, bottom, 1); }
    for (let r = top; r <= bottom; r++) { set(1, r, 1); set(width - 2, r, 1); }
    boxes.push({ at: -1 - number, glyph: "phrase", band: true, from: phrase.from, to: phrase.to, x: 1, y: top, w: width - 2, h: bottom - top + 1 });
    end = bottom + 2;
    y = bottom + 1 + between;
  });
  const h = Math.max(end, 12), cells = new Uint8Array(width * h);
  rows.forEach((line, r) => { if (r < h) cells.set(line, r * width); });
  return { w: width, h, cells, boxes, levels, beat, stats: { slices: slices.length, phrases: phrases.length, notes, noises, chords, lowest, highest } };
}

/**
 * The ribbon look: each phrase is a ribbon as in the 3D painting (see ribbon), without a frame. It starts with a point and
 * the star, and ends in a point. Where it does not fit it runs to the edge of the page and goes on from the other edge in
 * the next line, and so do its paper and the string of a sound that is held. As in 3D its colours are those of the first
 * note in it, and the paper is as wide as the sound is loud. It has teeth of its own along both sides. A line is as high
 * as the widest place of its phrase, and one row.
 */
function drawRibbon(slices, { width, align, spacing, between, margin }) {
  const POINT = 4, rows = [], boxes = [], levels = levelsOf(slices), phrases = phrasesOf(slices), beat = beatOf(slices), onBeat = new Set(beat ? beat.beats : []);
  const put = (x, y, ink) => { while (rows.length <= y) rows.push(new Uint8Array(width)); if (x >= 0 && x < width) rows[y][x] = ink; };
  // an empty cell at either side of the page, then the point, and to the right the cell after the last piece
  const pad = Math.max(0, Math.min(margin, (width - 11 - 14) >> 1)), left = 1 + pad + POINT, right = width - 1 - pad - POINT - 1;
  let y = 1, notes = 0, noises = 0, chords = 0, lowest = Infinity, highest = -Infinity;
  phrases.forEach((phrase, number) => {
    const events = eventsOf(slices, phrase), sung = events.find((e) => e.kind === "note"), key = sung ? noteColours(sung.note) : [1, 1, 1];
    const lines = alignLines(linesOf(piecesOf(events, 3), left, right), align, left, right);
    // How the ribbon goes on from one line to the next: a sound that is held, paper from one sound to another, or ground.
    const over = (a, b) => (!a.e || !b.e ? true : a.e === b.e ? "held" : "paper");
    const bands = lines.map((ps, n) => {
      const before = lines[n - 1], after = lines[n + 1], end = ps[ps.length - 1], x0 = before ? 1 + pad : ps[0].x - POINT, x1 = after ? width - 1 - pad : end.x + end.w + 1 + POINT;
      const on = ps.map((p) => ({ ...p, x: p.x - x0, beat: onBeat.has(p.at) && p.kind !== "chord", ...(p.e ? { s: slices[p.at], level: levels[p.at], inks: p.e.kind === "note" ? noteColours(p.e.note) : [1, 1, 1] } : {}) }));
      return { x0, long: x1 - x0, ink: ribbon(on, x1 - x0, key, { cut: [before ? over(before[before.length - 1], ps[0]) : false, after ? over(end, after[0]) : false] }).ink };
    });
    let half = 0;
    for (const { ink } of bands) ink.forEach((i, c) => { if (i !== RIBBON_NONE) half = Math.max(half, Math.abs(c % RIBBON_ROWS - RIBBON_HALF)); });
    const top = y, LINE = Math.round((2 * half + 2) * spacing);
    bands.forEach(({ x0, long, ink }, n) => {
      const middle = top + half + n * LINE;
      for (let u = 0; u < long; u++) for (let v = -half; v <= half; v++) { const i = ink[u * RIBBON_ROWS + v + RIBBON_HALF]; if (i !== RIBBON_NONE) put(x0 + u, middle - v, i); }
      for (const p of lines[n]) {
        if (p.kind === "star") boxes.push({ at: -1 - number, glyph: "phrase", from: phrase.from, to: phrase.to, x: p.x, y: middle - 4, w: 9, h: 9 });
        else if (p.kind === "bead") boxes.push({ at: p.at, glyph: "sound", x: p.x, y: middle - 2, w: 3, h: 5 });
        else if (p.kind === "chord") { boxes.push({ at: p.at, glyph: "chord", x: p.x, y: middle - 5, w: 5, h: 11 }); chords++; lowest = Math.min(lowest, ...p.notes); highest = Math.max(highest, ...p.notes); }
        else if (p.kind === "medal") {
          boxes.push({ at: p.at, glyph: "sound", x: p.x, y: middle - 4, w: 9, h: 9 });
          if (p.e.kind === "note") { notes++; lowest = Math.min(lowest, p.e.note); highest = Math.max(highest, p.e.note); } else noises++;
        }
      }
    });
    const bottom = top + 2 * half + (lines.length - 1) * LINE;
    boxes.push({ at: -1 - number, glyph: "phrase", band: true, from: phrase.from, to: phrase.to, x: 1, y: top, w: width - 2, h: bottom - top + 1 });
    y = bottom + 1 + between;
  });
  const h = Math.max(rows.length + 1, 12), cells = new Uint8Array(width * h);
  rows.forEach((line, r) => cells.set(line, r * width));
  return { w: width, h, cells, boxes, levels, beat, stats: { slices: slices.length, phrases: phrases.length, notes, noises, chords, lowest, highest } };
}

/** The slices around `at` that are one sound, [from, to): a note that is held until it is struck again, or a noise of one kind that goes on. */
export function soundAround(slices, at) {
  const s = slices[at], same = (o) => o && o.kind === s.kind && (s.kind === "note" ? o.note === s.note && String(o.also || "") === String(s.also || "") : s.kind === "noise" ? o.sign === s.sign : true);
  let from = at, to = at + 1;
  const joins = (k) => !slices[k].again && !slices[k].opens;                // whether slice k goes on with what was there before it
  while (from > 0 && joins(from) && same(slices[from - 1])) from--;
  while (to < slices.length && joins(to) && same(slices[to])) to++;
  return [from, to];
}

/**
 * What is drawn for slice `at`, in words: [what, more]. `levels` is the loudness of every slice, from levelsOf.
 * A sound that is held has a medallion where it starts and a bead for each further eighth of a second: the words
 * say which of these was asked about, so that the two are known for parts of one sound.
 */
export function sayAt(slices, at, levels) {
  const s = slices[at], [from, to] = soundAround(slices, at), n = to - from;
  const seconds = (v, places) => { const text = String(+v.toFixed(places)); return `${text} ${text === "1" ? "second" : "seconds"}`; };
  const at0 = s.index * SLICE, when = at0 < 60 ? `${seconds(at0, 1)} in` : `${Math.floor(at0 / 60)}:${String(Math.floor(at0 % 60)).padStart(2, "0")} minutes in`;
  if (s.kind === "quiet") return ["Silence", `${when}.`];
  const part = n === 1 ? "" : `, held ${seconds(n * SLICE, 2)}: ${at === from ? "its start" : `bead ${at - from} of ${n - 1}`}`;
  if (s.kind === "noise") return [(n === 1 ? SHORT_NOISE : HELD_NOISE)[s.sign] + part, `${n === 1 ? "A short sound" : "A sound"} with no note in it, ${LEVEL_WORDS[levels[at]]}. ${when}.`];
  // a bead shows how loud that moment was, and whether the note was sung a little sharp or flat; brightness is drawn on the medallion only
  const off = 12 * Math.log2(s.hz / 440) + 69 - s.note, tuned = off > 0.2 ? "a little sharp, " : off < -0.2 ? "a little flat, " : "";
  const all = [s.note, ...(s.also || [])].sort((a, b) => a - b).map(noteName), named = all.length > 1 ? `The notes ${all.slice(0, -1).join(", ")} and ${all.at(-1)} together` : `The note ${all[0]}`;
  const first = `${all.length > 1 ? `The medallion is ${noteName(s.note)}, about` : "About"} ${Math.round(s.hz)} Hz, ${LEVEL_WORDS[levels[at]]}, ${BRIGHT_WORDS[s.bright]}. ${when}.`;
  return [`${named}${part}`, at === from ? first : `About ${Math.round(s.hz)} Hz, ${tuned}${LEVEL_WORDS[levels[at]]}. ${when}.`];
}

/**
 * A recording from the microphone without the taps that started and stopped it. A sound with no note, at most a
 * quarter of a second long, becomes silence if it begins in the first quarter second (`start`) or ends in the last
 * (`end`). The last slice of a recording is seldom a whole one, so the end is taken as the last three slices.
 *
 * `at` lists the slices in which a finger is known to have come down on the glass. Such a sound in one of them is the
 * finger, wherever it is. Beside a note it is taken as more of that note, which went on under it.
 */
export function withoutTaps(slices, { start = true, end = true, at = [] } = {}) {
  const out = slices.slice(), tap = 2;
  const drop = (i, known = false) => {
    if (i < 0 || i >= out.length || out[i].kind !== "noise") return;
    let from = i, to = i + 1;
    while (from > 0 && out[from - 1].kind === "noise") from--;
    while (to < out.length && out[to].kind === "noise") to++;
    if (to - from > tap) return;
    const note = known && [out[from - 1], out[to]].find((s) => s && s.kind === "note");
    for (let k = from; k < to; k++) out[k] = { ...(note || { kind: "quiet" }), index: out[k].index };
  };
  for (const i of at) drop(i, true);
  if (start) for (let i = 0; i < tap; i++) drop(i);
  if (end) for (let i = out.length - tap - 1; i < out.length; i++) drop(i);
  return out;
}

/** A short noise beside a note stays a noise only if it is at least this many decibels louder than the note. */
export const OVER = 6;

/**
 * A line that is sung or spoken has consonants and breaths in it: an s, a sh, a t, a quick breath in. They have no
 * note, and one that fills most of an eighth of a second is read as a noise, in the middle of the tune. Here such a
 * noise is taken as the edge of the note it belongs to: the start of the note after it or, where none follows, the
 * end of the note before it. That holds for a noise one slice long that touches a note with no silence between and
 * is not clearly louder than the notes it touches. A clap or a tap that stands well over the voice stays a noise, and
 * so does any noise that lasts longer or stands alone.
 */
export function withConsonants(slices) {
  return slices.map((s, i) => {
    if (s.kind !== "noise") return s;
    const before = slices[i - 1], after = slices[i + 1];
    if ((before && before.kind === "noise") || (after && after.kind === "noise")) return s;       // a longer noise is a sound of its own
    const notes = [after, before].filter((o) => o && o.kind === "note");
    if (!notes.length || s.db >= Math.max(...notes.map((o) => o.db)) + OVER) return s;
    const { note, hz, db, bright, also } = notes[0];
    return { kind: "note", index: s.index, note, hz, db, bright, ...(also ? { also: also.slice() } : {}) };
  });
}

// ------------------------------------------------------------- playing back
/** Samples a second of the sound that synth makes. An eighth of a second is a whole number of them, and it is the rate most loudspeakers run at, so the browser need not stretch it. */
export const PLAY_RATE = 48000;
// How fast the overtones of a dark, a middle and a bright note fall away: the k-th has 1 / k to this power of the strength of the note itself.
const FALL = [3, 2, 1.4], OVERTONES = 8;
// A loud sound, how far below it the quietest is played, and how much softer a sound with no note is played than a note as loud: both in decibels.
const LOUD = 0.25, QUIETEST = -24, NOISE_DB = -9;
// A voice moves from one note to the next in about this many seconds.
const GLIDE = 0.05;
// Noise by its sign: where a rumble, a noise and a hiss cross zero, in Hz. The reader tells them apart by this.
const NOISE_HZ = [400, 3000, 7500];

/**
 * The slices `from` to `to` as sound again: one channel of samples, `rate` a second, an eighth of a second for each slice.
 *   chords    The other notes of a chord sound with the first, a little softer and plainer, and the whole is as loud as one note.
 *   notes     Sounds that follow each other with no silence between are sung in one breath: the pitch is the pitch that was
 *             heard, sliding from slice to slice inside a note, so a wavering note wavers, and moving quickly from one note to
 *             the next. A brighter sound has stronger overtones.
 *   loudness  As it was heard, measured against the whole of `slices` as levelsOf does, so a faint recording plays as loud as
 *             a strong one.
 *   noise     A sound with no note is noise of its kind, played softer than a note: a single one dies away like a tap or a
 *             clap, one that goes on is held.
 * Read back by SoundReader, the sound gives the same notes, noises and silences.
 */
export function synth(slices, { from = 0, to = slices.length, rate = PLAY_RATE } = {}) {
  const per = Math.round(SLICE * rate), out = new Float32Array(Math.max(0, to - from) * per), top = loudOf(slices);
  const strength = slices.map((s) => (s.kind === "quiet" ? 0 : LOUD * 10 ** (Math.max(QUIETEST, Math.min(3, s.db - top)) / 20)));      // of each slice
  const ease = (t) => t * t * (3 - 2 * t), limit = (v) => Math.max(0, Math.min(1, v));
  // the ends of a run of sound: a short rise and a longer fall, so nothing clicks
  const edges = (i, length, rise, fall) => ease(limit(i / (rise * rate))) * ease(limit((length - i) / (fall * rate)));
  let seed = 1;

  // a run of notes with no silence between: one voice
  const sing = (a, b) => {
    const n = b - a, length = n * per, start = (a - from) * per;
    let high = 0;
    for (let k = a; k < b; k++) high = Math.max(high, slices[k].hz);
    const count = Math.max(1, Math.min(OVERTONES, Math.floor(0.4 * rate / high)));        // none that the sample rate cannot carry
    const tones = FALL.map((fall) => { const list = Array.from({ length: count }, (_, k) => (k + 1) ** -fall), unit = Math.sqrt(list.reduce((sum, v) => sum + v * v, 0) / 2); return list.map((v) => v / unit); });
    const move = SLICE / GLIDE, turns = new Map(), CHORD = 0.7;          // each other note of a chord is this strong, against the first
    let phase = 0;
    for (let i = 0; i < length; i++) {
      // between the middles of two slices: `t` is how far along
      const pos = i / per - 0.5, k = Math.max(0, Math.min(n - 1, Math.floor(pos))), l = Math.min(n - 1, k + 1), one = slices[a + k], two = slices[a + l], t = limit(pos - k);
      const u = one.note === two.note ? t : ease(limit((t - 0.5) * move + 0.5));       // inside a note the pitch slides as it was sung; to another note it moves quickly, where the two meet
      phase += 2 * Math.PI * (one.hz + (two.hz - one.hz) * u) / rate;
      if (phase > 2 * Math.PI) phase -= 2 * Math.PI;
      // the note and its overtones: sin(k x) from the two before it
      const first = Math.sin(phase), twice = 2 * Math.cos(phase), mine = tones[one.bright], next = tones[two.bright];
      let before = 0, now = first, v = 0;
      for (let h = 0; h < count; h++) { v += (mine[h] + (next[h] - mine[h]) * t) * now; const after = twice * now - before; before = now; now = after; }
      // the other notes of a chord: plainer voices, fading in and out where the chord changes
      let extra = 0;
      if (one.also || two.also) for (const note of new Set([...(one.also || []), ...(two.also || [])])) {
        const share = ((one.also || []).includes(note) ? 1 - t : 0) + ((two.also || []).includes(note) ? t : 0);
        const turn = ((turns.get(note) || 0) + 2 * Math.PI * 440 * 2 ** ((note - 69) / 12) / rate) % (2 * Math.PI);
        turns.set(note, turn);
        v += CHORD * share * (Math.sin(turn) + 0.4 * Math.sin(2 * turn) + 0.2 * Math.sin(3 * turn)) / 0.775;
        extra += CHORD * CHORD * share;
      }
      out[start + i] = Math.max(-1, Math.min(1, (strength[a + k] + (strength[a + l] - strength[a + k]) * t) * edges(i, length, 0.015, 0.04) * v / Math.sqrt(1 + extra)));
    }
  };
  // a noise of one kind: it dies away if it is one slice long, and is held if it goes on
  const hiss = (a, b) => {
    const n = b - a, length = n * per, start = (a - from) * per, sign = slices[a].sign, keep = Math.cos(2 * Math.PI * NOISE_HZ[sign] / rate), slow = Math.cos(2 * Math.PI * 600 / rate);
    const raw = new Float32Array(length);
    let one = 0, two = 0, sum = 0;
    for (let i = 0; i < length; i++) {
      seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
      one = keep * one + (seed / 0x40000000 - 1);                 // noise that crosses zero about as often as its kind does
      two = (sign === 0 ? keep : slow) * two + one;               // a rumble is smoothed once more; a hiss has what lies low taken out
      const v = sign === 0 ? two : sign === 2 ? one - two * (1 - slow) : one;
      raw[i] = v; sum += v * v;
    }
    const unit = Math.sqrt(sum / length) || 1, soft = 10 ** (NOISE_DB / 20);
    for (let i = 0; i < length; i++) {
      const pos = i / per - 0.5, k = Math.max(0, Math.min(n - 1, Math.floor(pos))), l = Math.min(n - 1, k + 1), t = limit(pos - k);
      const shape = n === 1 ? 2.5 * ease(limit(i / (0.004 * rate))) * Math.exp(-i / (0.035 * rate)) * ease(limit((length - i) / (0.02 * rate))) : edges(i, length, 0.01, 0.04);
      out[start + i] = Math.max(-1, Math.min(1, soft * (strength[a + k] + (strength[a + l] - strength[a + k]) * t) * shape * raw[i] / unit));
    }
  };
  for (let a = Math.max(0, from); a < to;) {
    const s = slices[a];
    let b = a + 1;
    if (s.kind === "note") { while (b < to && slices[b].kind === "note") b++; sing(a, b); }
    else if (s.kind === "noise") { while (b < to && slices[b].kind === "noise" && slices[b].sign === s.sign) b++; hiss(a, b); }
    a = b;
  }
  return out;
}

/**
 * How long one round is when a sound is played over and over, in slices: up to the bar line that follows its last sound,
 * so that it comes in again in time. A bar is four beats of `period` slices. At least `breath` slices of silence lie
 * between two rounds.
 */
export function roundOf(slices, period, breath = 0) {
  let to = slices.length;
  while (to > 0 && slices[to - 1].kind === "quiet") to--;
  const bar = 4 * period;
  return Math.max(1, Math.ceil((to + breath) / bar - 1e-6)) * bar;
}
/** The same samples so many times, each round `long` samples after the one before. */
export function rounds(samples, long, many) {
  const out = new Float32Array(long * many), one = samples.length > long ? samples.subarray(0, long) : samples;
  for (let n = 0; n < many; n++) out.set(one, n * long);
  return out;
}

/** Samples as a sound file: 16-bit WAV, one channel. Returns an ArrayBuffer. A sound file is played by the browser's own player. */
export function wavOf(samples, rate = PLAY_RATE) {
  const all = new Uint8Array(44 + samples.length * 2), data = new DataView(all.buffer);
  all.set(wavHead(samples.length * 2, rate));
  for (let i = 0; i < samples.length; i++) data.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), true);
  return all.buffer;
}
/** The 44 bytes that stand in front of so many bytes of samples, 16 bits each, `channels` in turn. */
export function wavHead(bytes, rate = PLAY_RATE, channels = 1) {
  const head = new DataView(new ArrayBuffer(44)), text = (at, word) => { for (let i = 0; i < word.length; i++) head.setUint8(at + i, word.charCodeAt(i)); };
  text(0, "RIFF"); head.setUint32(4, 36 + bytes, true); text(8, "WAVEfmt "); head.setUint32(16, 16, true); head.setUint16(20, 1, true); head.setUint16(22, channels, true);
  head.setUint32(24, rate, true); head.setUint32(28, rate * channels * 2, true); head.setUint16(32, channels * 2, true); head.setUint16(34, 16, true); text(36, "data"); head.setUint32(40, bytes, true);
  return new Uint8Array(head.buffer);
}

// ------------------------------------------------------------- a drawing as a link
// A drawing packed into letters that can stand in a link: what was read from the sound, and how it is laid out.
// There is no sound in it. Bits, six to a letter:
//   4 the version (1, or 2 if there is a chord; 3 and 4 the same for the ribbon look; 5 to 8 the same four again, with marks) · where it is not a ribbon: 1 the look · 1 teeth · 2 alignment · 2 line spacing · 2 space between phrases · 2 margins · 10 how many slices
//   then each slice:  1, 6 the note, 2 how loud, 2 how bright, 7 how sharp or flat in hundredths of a semitone,
//                     and where there are chords: 2 how many other notes sound with it, 6 for each of them
//                     0 1, 2 the kind of noise, 2 how loud
//                     and where there are marks, after each of these: 0, or 1 and 1 for each mark: struck again, a phrase opens, a beat
//                     0 0, 6 one less than how many slices of silence follow each other
const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
// Loudness as it is unpacked: a level stands for these decibels, which levelsOf reads as the same level again.
const LEVEL_DB = [-17, -11, -5, 0];

/** Numbers written one after the other as bits, and then as letters, six bits to a letter. */
export class BitsOut {
  constructor() { this.bits = []; }
  add(value, n) { for (let k = n - 1; k >= 0; k--) this.bits.push((value >> k) & 1); }
  letters() {
    const bits = this.bits.slice();
    while (bits.length % 6) bits.push(0);
    let out = "";
    for (let i = 0; i < bits.length; i += 6) out += LETTERS[bits.slice(i, i + 6).reduce((v, b) => v * 2 + b, 0)];
    return out;
  }
}
/** The same numbers read back. `bad` is set if there is a character that is not one of the letters, `short` once more is asked for than there is. */
export class BitsIn {
  constructor(text) {
    this.bits = []; this.at = 0; this.short = false; this.bad = false;
    for (const letter of text) { const v = LETTERS.indexOf(letter); if (v < 0) { this.bad = true; return; } for (let k = 5; k >= 0; k--) this.bits.push((v >> k) & 1); }
  }
  take(n) { let v = 0; for (let k = 0; k < n; k++) { if (this.at >= this.bits.length) this.short = true; v = v * 2 + (this.bits[this.at++] || 0); } return v; }
}
/** Whether music.js has marked any of these slices. */
export const marked = (slices) => slices.some((s) => s.again || s.opens || s.beat);
/** One slice with sound in it, written as above. `chords`: with room for the other notes of a chord; `marks`: and for the marks of music. */
export function packSlice(out, s, level, chords, marks = false) {
  const mark = () => { if (!marks) return; const any = s.again || s.opens || s.beat ? 1 : 0; out.add(any, 1); if (any) for (const one of [s.again, s.opens, s.beat]) out.add(one ? 1 : 0, 1); };
  if (s.kind === "noise") { out.add(1, 2); out.add(s.sign, 2); out.add(level, 2); mark(); return; }
  // A bead is drawn higher or lower when the note is more than a fifth of a semitone off, so the rounding never crosses that line.
  const off = 12 * Math.log2(s.hz / 440) + 69 - s.note, sign = off < 0 ? -1 : 1, cents = Math.round(Math.abs(off) * 100);
  out.add(1, 1); out.add(Math.max(0, Math.min(62, s.note - LOW_NOTE)), 6); out.add(level, 2); out.add(s.bright, 2);
  out.add(64 + sign * (Math.abs(off) > 0.2 ? Math.max(21, Math.min(63, cents)) : Math.min(19, cents)), 7);
  if (chords) { const also = (s.also || []).slice(0, 2); out.add(also.length, 2); for (const note of also) out.add(Math.max(0, Math.min(62, note - LOW_NOTE)), 6); }
  mark();
}
/** The next slice, or how many slices of silence follow: a slice, a number, or null if what is there is neither. */
export function unpackSlice(from, index, chords, marks = false) {
  const mark = (s) => { if (marks && from.take(1)) for (const name of ["again", "opens", "beat"]) if (from.take(1)) s[name] = true; return s; };
  if (from.take(1)) {
    const note = LOW_NOTE + from.take(6), level = from.take(2), bright = from.take(2), cents = from.take(7) - 64;
    if (note > HIGH_NOTE || bright > 2) return null;
    const also = [];
    if (chords) for (let n = from.take(2); n > 0; n--) also.push(LOW_NOTE + from.take(6));
    if (also.length > 2 || also.some((other) => other > HIGH_NOTE)) return null;
    return mark({ kind: "note", index, note, hz: 440 * 2 ** ((note + cents / 100 - 69) / 12), db: LEVEL_DB[level], bright, ...(also.length ? { also } : {}) });
  }
  if (from.take(1)) { const sign = from.take(2), level = from.take(2); return sign > 2 ? null : mark({ kind: "noise", index, sign, db: LEVEL_DB[level] }); }
  return from.take(6) + 1;
}

/** Pack slices and their look and layout (as drawSound takes them) into a string for a link. */
export function packSound(slices, { look = "line", teeth = LAYOUT.teeth, align = LAYOUT.align, spacing = LAYOUT.spacing, between = LAYOUT.between, margin = LAYOUT.margin } = {}) {
  const list = slices.slice(0, MAX_SLICES), levels = levelsOf(list), out = new BitsOut();
  const place = (values, value) => Math.max(0, values.indexOf(value));
  const chords = list.some((s) => s.also && s.also.length), marks = marked(list), band = look === "ribbon";      // the first two looks have one bit between them: a third has versions of its own, and links made before it stay as they are
  out.add((marks ? 4 : 0) + (band ? 3 : 1) + (chords ? 1 : 0), 4); if (!band) out.add(place(LOOKS, look), 1); out.add(place(LAYOUTS.teeth, teeth), 1); out.add(place(LAYOUTS.align, align), 2);
  out.add(place(LAYOUTS.spacing, spacing), 2); out.add(place(LAYOUTS.between, between), 2); out.add(place(LAYOUTS.margin, margin), 2); out.add(list.length, 10);
  for (let i = 0; i < list.length; i++) {
    if (list[i].kind !== "quiet") { packSlice(out, list[i], levels[i], chords, marks); continue; }
    let n = 1;
    while (n < 64 && i + 1 < list.length && list[i + 1].kind === "quiet") { n++; i++; }
    out.add(0, 2); out.add(n - 1, 6);
  }
  return out.letters();
}

/** Unpack what packSound made: { slices, look, teeth, align, spacing, between, margin }, or null if the string is not one. */
export function unpackSound(text) {
  if (typeof text !== "string" || !text || text.length > 6 * MAX_SLICES + 9) return null;      // a slice takes six letters at the most: a chord of three notes, with all that can be marked on it
  const from = new BitsIn(text);
  if (from.bad) return null;
  const given = from.take(4), marks = given > 4, version = marks ? given - 4 : given;
  if (version < 1 || version > 4) return null;
  const chords = version % 2 === 0, look = version > 2 ? "ribbon" : LOOKS[from.take(1)], teeth = LAYOUTS.teeth[from.take(1)], align = LAYOUTS.align[from.take(2)], spacing = LAYOUTS.spacing[from.take(2)], between = LAYOUTS.between[from.take(2)], margin = LAYOUTS.margin[from.take(2)];
  const count = from.take(10), slices = [];
  if (spacing === undefined || between === undefined || margin === undefined || count > MAX_SLICES) return null;
  while (slices.length < count && !from.short) {
    const next = unpackSlice(from, slices.length, chords, marks);
    if (next === null) return null;
    if (typeof next !== "number") slices.push(next);
    else for (let n = next; n > 0 && slices.length < count; n--) slices.push({ kind: "quiet", index: slices.length });
  }
  return from.short ? null : { slices, look, teeth, align, spacing, between, margin };
}
