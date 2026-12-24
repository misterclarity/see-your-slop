// The band: plays the score of a program (tune.js). It gives samples and touches no loudspeaker, so a tune is made in one
// go, is heard on an iPad that is set to silent (see playSound in audio.js), and can be checked without a browser.
//
//   struck     the voices of the tune: a note of each is a handful of tones that ring and die away
//   pad        the chords under it, soft and held
//   bass, drums   the beat, busier for every block the code is in
//   room       a little echo, so that all of it seems to sound in one place

import { SLICE } from "./sound.js";
import { BAR, BEAT, harmonyOf } from "./tune.js";

/** Samples a second. There is nothing in it above 11,000 Hz, so half the usual rate will do, for half the work. */
export const BAND_RATE = 24000;
const PER = SLICE * BAND_RATE, TURN = 2 * Math.PI, TOP_HZ = 11000;
const hzOf = (note) => 440 * 2 ** ((note - 69) / 12);
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

// ------------------------------------------------------------- the voices of the tune
// Each has its tones: how many times as high as the note, how strong, and in how many seconds it falls to about a third, for the A above middle C. Lower notes ring longer.
const row = (many, fall, ring, sooner) => Array.from({ length: many }, (_, k) => [k + 1, (k + 1) ** -fall, ring / (k + 1) ** sooner]);
const VOICES = {
  wood: { tones: [[1, 1, 0.26], [3.93, 0.24, 0.08], [9.2, 0.07, 0.03]], loud: 1, knock: 0.35 },
  bell: { tones: [[1, 1, 0.7], [2, 0.26, 0.45], [3.01, 0.14, 0.26], [5.43, 0.07, 0.1]], loud: 0.85 },
  string: { tones: row(7, 1.25, 0.5, 0.7), loud: 0.9 },
  close: { tones: row(7, 1.15, 0.95, 0.6), loud: 0.95 },
  star: { tones: [[1, 1, 1.3], [2, 0.5, 1.05], [2.99, 0.28, 0.7], [4.07, 0.16, 0.45], [5.4, 0.09, 0.25]], loud: 0.55 },
  sprig: { tones: [[1, 1, 0.24], [2, 0.18, 0.14], [3.01, 0.08, 0.08]], loud: 0.6 },
};
const STRONG = [0.4, 0.56, 0.75, 1];           // for a quiet, a soft, a strong and a loud note
let seed = 1;
const noise = () => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return seed / 0x40000000 - 1; };

// One note of a voice, from the stroke to where it can no longer be heard, as loud as any other note of its voice seems.
function struck(voice, note) {
  const { tones, loud, knock = 0 } = VOICES[voice], hz = hzOf(note), longer = (440 / hz) ** 0.45, last = Math.max(...tones.map((one) => one[2])) * longer;
  const out = new Float32Array(Math.round(Math.min(3, last * 5.5) * BAND_RATE)), fade = Math.min(out.length, 0.02 * BAND_RATE);
  for (const [times, strong, ring] of tones) {
    const turn = TURN * hz * times / BAND_RATE;
    if (hz * times > TOP_HZ) continue;
    const fall = Math.exp(-1 / (ring * longer * BAND_RATE)), a = 2 * Math.cos(turn) * fall, b = -fall * fall;      // a tone that dies away, each sample from the two before it
    let before = 0, now = strong * Math.sin(turn) * fall;
    for (let i = 1; i < out.length; i++) { out[i] += now; const next = a * now + b * before; before = now; now = next; }
  }
  if (knock) for (let i = 0, soft = 0; i < 0.012 * BAND_RATE; i++) { soft += (noise() - soft) * 0.4; out[i] += soft * knock * Math.exp(-i / (0.0025 * BAND_RATE)); }
  let sum = 0;
  const heard = Math.min(out.length, 0.12 * BAND_RATE);
  for (let i = 0; i < heard; i++) sum += out[i] * out[i];
  const gain = loud * clamp((440 / hz) ** 0.4, 0.45, 1.5) / (Math.sqrt(sum / heard) || 1);      // high notes seem louder
  for (let i = 0; i < out.length; i++) out[i] *= gain * Math.min(1, (out.length - i) / fade);
  return out;
}

// ------------------------------------------------------------- what is under it
// One turn of a held tone with overtones, to be read over and over at any speed.
const TABLE = 2048;
const waveOf = (fall, many) => { const w = new Float32Array(TABLE + 1); let sum = 0; for (let k = 1; k <= many; k++) for (let i = 0; i <= TABLE; i++) w[i] += Math.sin(TURN * k * i / TABLE) * k ** -fall; for (const v of w) sum += v * v; const unit = Math.sqrt(TABLE / sum); return w.map((v) => v * unit); };
const SOFT = waveOf(2, 5), DEEP = waveOf(1.15, 7);

/** Where the notes of each chord lie: close together, and each as near as can be to one of the chord before. As notes, for every bar. */
export function voicedBy(chords) {
  let last = [55, 60, 64];
  return chords.map(({ tones }) => {
    const mine = tones.map((tone) => { let best = null; for (let note = 50; note < 70; note++) if (note % 12 === tone) { const far = Math.min(...last.map((one) => Math.abs(one - note))) + Math.abs(note - 60) * 0.12; if (best === null || far < best[1]) best = [note, far]; } return best[0]; }).sort((a, b) => a - b);
    last = mine;
    return mine;
  });
}
// The chords, held. A note that is in two chords running is held over from one to the next.
function pad(out, chords) {
  const lying = voicedBy(chords), held = new Map();
  lying.forEach((notes, i) => { for (const note of notes) { const list = held.get(note) || []; held.set(note, list); const last = list[list.length - 1]; if (last && last[1] === i) last[1] = i + 1; else list.push([i, i + 1]); } });
  for (const [note, list] of held) for (const [from, to] of list) {
    const a = from * BAR * PER, b = to * BAR * PER, rise = 0.22 * BAND_RATE, fall = 0.35 * BAND_RATE, end = Math.min(out.length, b + fall), loud = 0.021 / Math.sqrt(lying[from].length / 3);
    for (const beside of [0.9975, 1.0025]) {           // two of each, a little apart, so that they shimmer
      const step = hzOf(note) * beside * TABLE / BAND_RATE;
      let at = (a * step) % TABLE;
      for (let i = a; i < end; i++) {
        const k = at | 0, v = SOFT[k] + (SOFT[k + 1] - SOFT[k]) * (at - k), env = Math.min(1, (i - a) / rise, (b + fall - i) / fall);
        out[i] += v * loud * env; at += step; if (at >= TABLE) at -= TABLE;
      }
    }
  }
}
function bassNote(out, at, note, long, loud) {
  const step = hzOf(note) * TABLE / BAND_RATE, end = Math.min(out.length, at + long + 0.03 * BAND_RATE), ring = 0.42 * BAND_RATE;
  for (let i = at, p = 0; i < end; i++) {
    const k = p | 0, env = Math.min(1, (i - at) / (0.006 * BAND_RATE), Math.max(0, end - i) / (0.03 * BAND_RATE)) * Math.exp(-(i - at) / ring);
    out[i] += (DEEP[k] + (DEEP[k + 1] - DEEP[k]) * (p - k)) * loud * env; p += step; if (p >= TABLE) p -= TABLE;
  }
}
const DRUMS = {
  // a tone that falls fast, with a tap at the start of it
  kick() { const out = new Float32Array(0.24 * BAND_RATE); for (let i = 0, p = 0; i < out.length; i++) { const t = i / BAND_RATE; p += TURN * (50 + 130 * Math.exp(-t / 0.022)) / BAND_RATE; out[i] = (Math.sin(p) * Math.exp(-t / 0.085) + 0.18 * noise() * Math.exp(-t / 0.003)) * Math.min(1, (out.length - i) / 200); } return out; },
  // short noises: around 1,800 Hz, and only what lies high
  tap() { const out = new Float32Array(0.16 * BAND_RATE), turn = 2 * Math.cos(TURN * 1800 / BAND_RATE), r = 0.93; for (let i = 0, a = 0, b = 0; i < out.length; i++) { const v = turn * r * a - r * r * b + noise() * 0.2; b = a; a = v; out[i] = v * Math.exp(-i / (0.03 * BAND_RATE)); } return out; },
  hat() { const out = new Float32Array(0.07 * BAND_RATE); for (let i = 0, a = 0, b = 0; i < out.length; i++) { const v = noise(), high = v - a; a = v; out[i] = (high - b) * 0.45 * Math.exp(-i / (0.014 * BAND_RATE)); b = high; } return out; },
  // a breath: it swells and goes
  breath() { const long = 0.3 * BAND_RATE, out = new Float32Array(long); for (let i = 0, a = 0, b = 0; i < long; i++) { a += (noise() - a) * 0.45; b += (a - b) * 0.12; const s = i / long; out[i] = (a - b) * Math.sin(Math.PI * s ** 0.6) ** 2; } return out; },
};

// ------------------------------------------------------------- the room
// Four echoes that go round at different lengths, each a little duller every time, and two that blur them.
function room(sound, wet) {
  const loops = [607, 647, 695, 739].map((n) => ({ line: new Float32Array(n), at: 0, dull: 0 })), blurs = [303, 241].map((n) => ({ line: new Float32Array(n), at: 0 }));
  for (let i = 0; i < sound.length; i++) {
    const x = sound[i];
    let v = 0;
    for (const one of loops) { const y = one.line[one.at]; one.dull = y * 0.62 + one.dull * 0.38; one.line[one.at] = x + one.dull * 0.8; if (++one.at === one.line.length) one.at = 0; v += y; }
    v *= 0.25;
    for (const one of blurs) { const y = one.line[one.at], w = v + y * 0.5; one.line[one.at] = w; if (++one.at === one.line.length) one.at = 0; v = y - w * 0.5; }
    sound[i] = x + v * wet;
  }
}

// ------------------------------------------------------------- all of it
/**
 * The tune as sound: one channel, BAND_RATE samples a second. `from`: the slice it begins with, the start of a bar.
 * `alone`: only the tune, without what is under it.
 */
export function soundOf(tune, { from = 0, alone = false } = {}) {
  const long = Math.max(0, tune.long - from) * PER, over = new Float32Array(long), under = alone ? over : new Float32Array(long), kept = new Map(), once = (name, make) => { if (!kept.has(name)) kept.set(name, make()); return kept.get(name); };
  const put = (out, wave, t, loud) => { const at = (t - from) * PER, n = Math.min(wave.length, out.length - at); if (at >= 0) for (let i = 0; i < n; i++) out[at + i] += wave[i] * loud; };
  seed = 1;
  for (const { t, kind, voice, note, level, low } of tune.notes) {
    if (t < from) continue;
    if (kind === "breath") { if (!alone) put(over, once("breath", DRUMS.breath), t, 0.16 + 0.05 * level); continue; }
    const loud = (kind === "tick" ? 0.35 : STRONG[level]) * 0.2;
    put(over, once(`${voice} ${note}`, () => struck(voice, note)), t, loud);
    if (low && !alone) put(over, once(`string ${note - 12}`, () => struck("string", note - 12)), t, loud * 0.6);
  }
  if (!alone) {
    const chords = harmonyOf(tune).slice(from / BAR), deep = new Uint8Array(tune.long);      // how many blocks deep the code is that is played in each slice
    for (const { t, n, depth } of tune.notes) for (let k = t; k < t + n; k++) deep[k] = depth;
    pad(over, chords);
    for (let t = from; t < tune.long; t++) {
      const d = deep[t], beat = t % BAR, root = 36 + chords[Math.floor((t - from) / BAR)].root, at = (t - from) * PER;
      if (beat === 0 || (d >= 2 && beat === BEAT)) put(under, once("kick", DRUMS.kick), t, beat ? 0.3 : 0.36);
      if (d >= 1 && beat === BEAT) put(under, once("tap", DRUMS.tap), t, 0.13);
      if (d >= 2 && t % BEAT === 2) put(under, once("hat", DRUMS.hat), t, 0.24);
      if (d >= 3 && t % 2) put(under, once("hat", DRUMS.hat), t, 0.11);
      if (d >= 2) { if (t % 2 === 0) bassNote(under, at, root + (t % BEAT ? 12 : 0), 1.6 * PER, 0.095); }      // up and down an octave
      else if (beat === 0) bassNote(under, at, root, (d ? 3 : 6) * PER, 0.11);
      else if (d && beat === 6) bassNote(under, at, root, 2 * PER, 0.085);
    }
  }
  room(over, 0.3);
  for (let i = 0; i < long; i++) { const v = under === over ? over[i] : over[i] + under[i], a = Math.abs(v); over[i] = a < 0.6 ? v : Math.sign(v) * (0.6 + 0.36 * Math.tanh((a - 0.6) / 0.36)); }      // nothing is cut off; what is very loud is pressed down
  const end = Math.min(long, 0.4 * BAND_RATE);
  for (let i = 0; i < end; i++) over[long - 1 - i] *= i / end;
  return over;
}
