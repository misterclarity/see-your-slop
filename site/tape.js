// A recording that was opened as a file. The page keeps it as the browser decoded it, so that Play plays the file itself and
// not the notes that were read from it. No DOM and no Web Audio in here.
//
// Each slice that was read from a recording says where on it it was heard: `tape` is the recording, and `cue` the number of
// its eighth of a second there. Wherever a slice goes, these go along: into a drawing that begins at the first sound, a
// painting for which the brush was up now and then, or one that was made with two files. So what is to be played is found
// from the slices alone. Those that follow each other on the tape are one piece of it, and are played as they were
// recorded. A slice that the microphone heard has no tape, and is played from its note (synth in sound.js).

import { PLAY_RATE, SLICE, synth } from "./sound.js";

/** Samples a second on a tape. An eighth of a second is a whole number of them. */
export const TAPE_RATE = PLAY_RATE;
/** A tape holds ten minutes, in slices. */
export const LONGEST = 4800;
const PER = TAPE_RATE * SLICE;                // samples in a slice
const EDGE = Math.round(TAPE_RATE * 0.004), TAIL = TAPE_RATE * 1.5;      // so many samples fade in and out where two pieces meet; and at the end, if the file goes on after it
const none = () => {};

/**
 * A recording:
 *   name       what the file is called
 *   channels   1 or 2, and `samples` theirs in turn, 16 bits each. The last slice is filled up with silence
 *   count      how many slices it has
 *   cut        whether the file goes on after that
 *   beats      where its beats fall, in seconds from the start, once it was read as music (music.js); [] if it has no steady beat
 *   voice      whether it was read as one voice, and not as music
 */
export class Tape {
  constructor({ name = "", channels = 1, samples, cut = false }) { this.name = name; this.channels = channels; this.samples = samples; this.count = samples.length / channels / PER; this.cut = cut; this.beats = []; this.voice = false; }
  get seconds() { return this.count * SLICE; }
  /** So many samples from one place on, all channels as one, a number from -1 to 1 each. */
  mono(from, many, out = new Float32Array(many)) {
    const { channels, samples } = this, by = 1 / 32768 / channels;
    for (let i = 0, j = from * channels; i < many; i++) { let v = 0; for (let c = 0; c < channels; c++) v += samples[j++] || 0; out[i] = v * by; }
    return out;
  }
}

/**
 * Put what the browser decoded (an AudioBuffer of TAPE_RATE samples a second) on a tape, `most` slices of it at the most.
 * `rest` is waited for now and then, so that the page stays awake.
 */
export async function tapeOf(audio, { name = "", most = LONGEST, rest = none } = {}) {
  const long = Math.min(audio.length, most * PER), count = Math.ceil(long / PER), many = audio.numberOfChannels, channels = many > 1 ? 2 : 1, from = Array.from({ length: many }, (_, c) => audio.getChannelData(c)), samples = new Int16Array(count * PER * channels);
  // What was packed as loud as it goes comes out a little louder than that. It is then turned down as a whole, and not cut off.
  let top = 1;
  for (const list of from) for (let i = 0; i < long; i++) { const v = Math.abs(list[i]); if (v > top) top = v; }
  await rest();
  // Of more than two channels, as in films: the front left and right, and what is in the middle and at the back on both sides.
  const share = many <= 2 ? null : from.map((_, c) => (c === 0 ? [1, 0] : c === 1 ? [0, 1] : many >= 5 && c === 3 ? [0, 0] : c === 2 ? [0.7, 0.7] : c % 2 ? [0, 0.7] : [0.7, 0])), whole = share ? Math.max(...[0, 1].map((side) => share.reduce((sum, s) => sum + s[side], 0))) : 1, by = 32768 / Math.min(top, 4) / whole;      // what was 16 bits in the file is the same again here
  for (let at = 0; at < long; at += TAPE_RATE * 4) {
    const to = Math.min(long, at + TAPE_RATE * 4);
    if (!share) from.forEach((list, c) => { for (let i = at, j = at * channels + c; i < to; i++, j += channels) { const v = list[i] * by; samples[j] = v >= 32767 ? 32767 : v < 0 ? v - 0.5 : v + 0.5; } });
    else for (let i = at; i < to; i++) for (let side = 0; side < 2; side++) { let v = 0; for (let c = 0; c < many; c++) v += from[c][i] * share[c][side]; samples[i * 2 + side] = Math.max(-32768, Math.min(32767, v * by)); }
    await rest();
  }
  return new Tape({ name, channels, samples, cut: audio.length > long });
}

/** All of a tape as one channel with half as many samples a second, for readMusic (music.js). Before every second sample goes, what only they could tell is taken out. */
export async function halved(tape, { rest = none } = {}) {
  const many = tape.count * PER / 2, out = new Float32Array(many), REACH = 8, by = Array.from({ length: REACH }, (_, k) => { const x = Math.PI * (k + 0.5); return Math.sin(x) / x * (0.5 + 0.5 * Math.cos(Math.PI * (k + 0.5) / REACH)); });
  const unit = 1 / (1 + 2 * by.reduce((a, b) => a + b, 0)), STEP = TAPE_RATE, PAD = REACH * 2, some = new Float32Array(STEP * 2 + PAD * 2);
  for (let at = 0; at < many; at += STEP) {
    const n = Math.min(STEP, many - at);
    tape.mono(at * 2 - PAD, n * 2 + PAD * 2, some);
    for (let i = 0; i < n; i++) { const j = i * 2 + PAD; let v = some[j]; for (let k = 0; k < REACH; k++) v += by[k] * (some[j - 1 - 2 * k] + some[j + 1 + 2 * k]); out[at + i] = v * unit; }
    await rest();
  }
  return out;
}

// ------------------------------------------------------------- what is played
/** Whether any of these slices are from a recording. */
export const recorded = (slices) => slices.some((s) => s.tape);

// The slices `from` to `to` as pieces: { tape, at, from, n }, n slices of a tape from its slice `at` on, or, without a tape, those from slice `from` on, which have only their notes.
function piecesOf(slices, from, to) {
  const out = [];
  for (let k = from; k < to; k++) {
    const { tape = null, cue = 0 } = slices[k], last = out[out.length - 1];
    if (last && last.tape === tape && (!tape || last.at + last.n === cue)) last.n++; else out.push({ tape, at: cue, from: k, n: 1 });
  }
  return out;
}
// These as samples, 16 bits, `channels` in turn: a list of arrays. What lies on a tape is not copied, but for its edges.
function layOut(slices, from, to, channels) {
  const pieces = piecesOf(slices, from, to), out = [];
  pieces.forEach(({ tape, at, from: k, n }, i) => {
    const many = n * PER * channels;
    if (!tape) {
      if (slices.slice(k, k + n).every((s) => s.kind === "quiet")) { out.push(new Int16Array(many)); return; }
      const sung = synth(slices, { from: k, to: k + n }), some = new Int16Array(many);
      for (let j = 0; j < sung.length; j++) for (let c = 0; c < channels; c++) some[j * channels + c] = sung[j] * 32767;
      out.push(some);
      return;
    }
    let some = tape.samples.subarray(at * PER * tape.channels, (at + n) * PER * tape.channels);
    if (tape.channels < channels) { const both = new Int16Array(many); for (let j = 0; j < some.length; j++) both[j * 2] = both[j * 2 + 1] = some[j]; some = both; }
    // It begins and ends softly where it does not begin or end by itself, so that nothing clicks.
    const rises = at > 0 ? EDGE : 0, falls = at + n < tape.count ? EDGE : tape.cut ? Math.min(TAIL, n * PER / 2) : 0;
    const eased = (part, way) => { const copy = part.slice(), long = copy.length / channels; for (let j = 0; j < long; j++) { const by = (way > 0 ? j : long - 1 - j) / long; for (let c = 0; c < channels; c++) copy[j * channels + c] *= by; } return copy; };
    if (rises) out.push(eased(some.subarray(0, rises * channels), 1));
    out.push(some.subarray(rises * channels, some.length - falls * channels));
    if (falls) out.push(eased(some.subarray(some.length - falls * channels), -1));
  });
  return out;
}
const channelsOf = (slices, from, to) => { for (let k = from; k < to; k++) if (slices[k].tape && slices[k].tape.channels > 1) return 2; return 1; };

/**
 * What was recorded of the slices `from` to `to`, as a sound file: { file, seconds }, a WAV. Null if none of them is from a
 * recording. With `round`, so many slices are played `times` over, each round that long, with silence where there is
 * nothing more. It is put together at once, and so can be played in the tap that asked for it.
 */
export function recordingOf(slices, { from = 0, to = slices.length, round = to - from, times = 1 } = {}) {
  if (!recorded(slices.slice(from, to))) return null;
  const channels = channelsOf(slices, from, to), whole = Math.round(round * PER), parts = layOut(slices, from, to, channels);
  let left = whole * channels;
  const one = parts.flatMap((part) => { const some = part.length > left ? part.subarray(0, left) : part; left -= some.length; return some.length ? [some] : []; });
  if (left > 0) one.push(new Int16Array(left));
  const bytes = whole * times * channels * 2, head = new DataView(new ArrayBuffer(44)), text = (at, word) => { for (let i = 0; i < word.length; i++) head.setUint8(at + i, word.charCodeAt(i)); };
  text(0, "RIFF"); head.setUint32(4, 36 + bytes, true); text(8, "WAVEfmt "); head.setUint32(16, 16, true); head.setUint16(20, 1, true); head.setUint16(22, channels, true);
  head.setUint32(24, TAPE_RATE, true); head.setUint32(28, TAPE_RATE * channels * 2, true); head.setUint16(32, channels * 2, true); head.setUint16(34, 16, true); text(36, "data"); head.setUint32(40, bytes, true);
  return { file: new Blob([head.buffer, ...Array.from({ length: times }, () => one).flat()], { type: "audio/wav" }), seconds: whole * times / TAPE_RATE };
}

/** The same as samples, for a film: [left, right], or one channel if there is only one. Null if none of the slices is from a recording. */
export function recordedIn(slices, { from = 0, to = slices.length } = {}) {
  if (!recorded(slices.slice(from, to))) return null;
  const channels = channelsOf(slices, from, to), out = Array.from({ length: channels }, () => new Float32Array((to - from) * PER));
  let at = 0;
  for (const part of layOut(slices, from, to, channels)) { for (let j = 0; j < part.length; j++) out[j % channels][at + Math.floor(j / channels)] = part[j] / 32768; at += part.length / channels; }
  return out;
}

/** Where on its tape what is heard so many slices from the start lies, in seconds: { tape, at }, or null in a rest and where it is played from its notes. */
export function placeOn(slices, heard) {
  const one = slices[Math.floor(heard)];
  return one && one.tape ? { tape: one.tape, at: (one.cue + heard % 1) * SLICE } : null;
}
