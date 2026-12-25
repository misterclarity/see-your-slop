// A painting: the sound it was made with, and for every eighth of a second of it where the painter was looking.
//
//   slices   what was heard, as sound.js reads it. The flat drawing of a painting is drawn from these.
//   eyes     for each slice the direction of the eye, [yaw, pitch] in half degrees (see aim in brush.js). If the painter
//            did not stand at the start, their place follows: [yaw, pitch, x, y, z] (see standOf). It is the same for a whole stroke.
//   looks    for each slice the look its stroke was painted in, a number in SOLIDS (solid.js). A stroke has the look of its first slice.
//
// A stroke is a phrase: it ends where there is no sound for six slices, or where the brush was lifted, by hand or because
// the painter walked. Long silences are not kept: a rest between two strokes is at least six slices, so that they stay
// two, and at most a second and a half.

import { BitsIn, BitsOut, MAX_SLICES, PHRASE_GAP, levelsOf, marked, packSlice, phrasesOf, unpackSlice, withConsonants, withoutTaps } from "./sound.js";
import { ROAM, STEPS, standOf, wander } from "./brush.js";
import { LONGEST } from "./tape.js";

/** The longest rest that is kept, in slices. */
export const REST = 12;
/** A link holds two minutes of sound and short rests, and the stage shows so much of a painting at a time. */
export const MOST = MAX_SLICES;
/** A painting holds ten minutes: a whole song. */
export { LONGEST };

export const blank = () => ({ slices: [], eyes: [], looks: [] });
const quiet = () => ({ kind: "quiet" });
const seenFrom = ([yaw, pitch], stand) => (stand.some((v) => v !== 0) ? [yaw, pitch, ...stand] : [yaw, pitch]);
const numbered = (p) => { p.slices = p.slices.map((s, index) => (s.index === index ? s : { ...s, index })); return p; };

/** One painting after another: `b` starts new strokes, a rest after the last one of `a`. */
export function join(a, b) {
  const p = blank(), add = ({ slices, eyes, looks }) => { p.slices.push(...slices); p.eyes.push(...eyes); p.looks.push(...looks); };
  add(a);
  if (!b.slices.length) return p;
  let still = 0;
  while (still < p.slices.length && p.slices[p.slices.length - 1 - still].kind === "quiet") still++;
  if (p.slices.length > still) for (; still < PHRASE_GAP; still++) { p.slices.push(quiet()); p.eyes.push(b.eyes[0]); p.looks.push(b.looks[0]); }
  add(b);
  return numbered(p);
}

/** The painting without its last stroke. */
export function takeBack(p) {
  const strokes = phrasesOf(p.slices), last = strokes[strokes.length - 2];
  const to = last ? last.to : 0;
  return { slices: p.slices.slice(0, to), eyes: p.eyes.slice(0, to), looks: p.looks.slice(0, to) };
}

/** The painting with every stroke in one look. */
export const inLook = (p, look) => ({ slices: p.slices, eyes: p.eyes, looks: p.looks.map(() => look) });

/**
 * One go at painting, from start to stop: what is heard goes in slice by slice, with where the eye was, whether the
 * brush was down, and whether a finger came down on the glass.
 *   byEar   the sound comes from the microphone. A finger that taps the glass to start, to stop, to press the brush
 *           down or to move is heard too, and is left out; a consonant is taken as part of its note. A sound file has
 *           been through this when it was read.
 */
export class Go {
  constructor({ byEar = true } = {}) { this.byEar = byEar; this.runs = []; this.up = 0; this.done = false; }
  add(slice, eye, { down = true, look = 0, touched = false } = {}) {
    if (!down) { this.up++; return; }
    let run = this.runs[this.runs.length - 1];
    if (!run || this.up) { run = { rest: this.up, slices: [], eyes: [], looks: [], touches: [] }; this.runs.push(run); this.up = 0; }
    if (touched) run.touches.push(run.slices.length);
    run.slices.push(slice); run.eyes.push(eye); run.looks.push(look);
  }
  stop() { this.done = true; }
  /** What has been painted so far. While it goes on, a noise in the last slice is held back: the next slice says whether it is the start of a note. */
  painted() {
    const p = blank(), put = (s, eye, look) => { p.slices.push(s); p.eyes.push(eye); p.looks.push(look); };
    this.runs.forEach((run, n) => {
      const open = !this.done && !this.up && n === this.runs.length - 1;
      let list = run.slices;
      if (this.byEar) list = withConsonants(withoutTaps(list, { start: true, end: !open, at: run.touches }));
      let count = list.length;
      if (this.byEar && open && count && run.slices[count - 1].kind === "noise") count--;
      let from = 0;
      while (from < count && list[from].kind === "quiet") from++;                    // silence before the first sound of a run is not kept
      if (from === count) return;
      if (p.slices.length) {                                                          // the brush was up in between: a rest, long enough to part the strokes
        let still = 0;
        while (p.slices[p.slices.length - 1 - still].kind === "quiet") still++;
        for (let rest = Math.max(PHRASE_GAP, Math.min(REST, run.rest + from + still)); still < rest; still++) put(quiet(), run.eyes[from], run.looks[from]);
      }
      for (let k = from, still = 0; k < count; k++) {
        still = list[k].kind === "quiet" ? still + 1 : 0;
        if (still <= REST) put(list[k], run.eyes[k], run.looks[k]);
      }
    });
    if (this.done) while (p.slices.length && p.slices[p.slices.length - 1].kind === "quiet") { p.slices.pop(); p.eyes.pop(); p.looks.pop(); }
    // a stroke has one look, the one it was begun in, and one place, where the painter stood then
    for (const { from, to } of phrasesOf(p.slices)) for (let k = from, stand = standOf(p.eyes[from]); k < to; k++) { p.looks[k] = p.looks[from]; p.eyes[k] = seenFrom(p.eyes[k], stand); }
    return numbered(p);
  }
}

/** The painting cut to what fits in one, or, with `most`, to so many slices. */
export function trimmed(p, most = LONGEST) {
  if (p.slices.length <= most) return p;
  let to = most;
  while (to > 0 && p.slices[to - 1].kind === "quiet") to--;
  return { slices: p.slices.slice(0, to), eyes: p.eyes.slice(0, to), looks: p.looks.slice(0, to) };
}

/**
 * A sound that nobody has painted, as a painting: it is laid around the painter, from the first thing that is heard to the last,
 * in one look. `song`: it is a recording, whose end dies away, and so a rest belongs to it. `way`: where the eye would have been (wander in brush.js).
 */
export function laidAround(slices, { look = 0, song = false, way = wander } = {}) {
  const from = slices.findIndex((s) => s.kind !== "quiet");
  if (from < 0) return blank();
  let to = slices.length;
  while (slices[to - 1].kind === "quiet") to--;
  if (song) to = Math.min(slices.length, to + REST);
  const heard = slices.slice(from, to).map((s, index) => ({ ...s, index }));
  return trimmed({ slices: heard, eyes: way(heard), looks: heard.map(() => look) });
}

// ------------------------------------------------------------- a painting as a link
// Bits, six to a letter:
//   4 the version: 1, or 2 if there is something to say about the whole painting · in version 2: 3 for that. 1: no black
//     thread between the sounds; 2: not all of it was painted from the start; 4: it is seen by night. Version 3 has three
//     more. 1: it is seen in the disco; 2: the slices have the marks of music; 4 is kept for later. Version 4 is the same, for
//     one that is longer than a link can be: what this browser keeps
//   1 whether there is a chord in it · 10 how many slices, or 13 in version 4
//   then each slice as in the link of a flat drawing (packSlice in sound.js), and
//     at the start of a stroke      2 its look, then, if the painter walked, 1 if it is painted from the same place as the
//                                   stroke before, or 0 and three times 9 for the place; 10 yaw, 9 pitch
//     at each slice after that      0, 5 and 5 how far the eye has moved, if that is less than eight degrees each way
//                                   1, 10 yaw, 9 pitch, if it is more
//     a silence inside a stroke     one of these for each of its slices: the ribbon runs on through it
//     a rest between strokes        none

/** Pack a painting into a string for a link. `thread`: whether it is shown with the black thread between its sounds; `night` and `disco`: whether it is seen so. `whole`: all of it, to be kept, and not only what fits in a link. */
export function packPainting(painting, { thread = true, night = false, disco = false, whole = false } = {}) {
  const { slices, eyes, looks } = trimmed(painting, whole ? LONGEST : MOST), levels = levelsOf(slices), out = new BitsOut(), chords = slices.some((s) => s.also && s.also.length), marks = marked(slices), long = slices.length > MOST;
  const walked = phrasesOf(slices).some(({ from }) => standOf(eyes[from]).some((v) => v !== 0)), more = (thread ? 0 : 1) + (walked ? 2 : 0) + (night ? 4 : 0);
  let eye = null, stand = [0, 0, 0];
  const place = (k) => { const here = standOf(eyes[k]), same = here.every((v, q) => v === stand[q]); out.add(same ? 1 : 0, 1); if (!same) for (const v of here) out.add(v + ROAM + 1, 9); stand = here; };
  const at = (k) => {
    const [yaw, pitch] = eyes[k], dy = eye && ((yaw - eye[0] + STEPS * 1.5) % STEPS) - STEPS / 2, dp = eye && pitch - eye[1];
    if (eye && dy >= -16 && dy < 16 && dp >= -16 && dp < 16) { out.add(0, 1); out.add(dy + 16, 5); out.add(dp + 16, 5); }
    else { if (eye) out.add(1, 1); out.add(yaw, 10); out.add(pitch + 180, 9); }
    eye = [yaw, pitch];
  };
  if (disco || marks || long) { out.add(long ? 4 : 3, 4); out.add(more, 3); out.add((disco ? 1 : 0) + (marks ? 2 : 0), 3); } else if (more) { out.add(2, 4); out.add(more, 3); } else out.add(1, 4);
  out.add(chords ? 1 : 0, 1); out.add(slices.length, long ? 13 : 10);
  for (let k = 0; k < slices.length; k++) {
    if (slices[k].kind !== "quiet") {
      packSlice(out, slices[k], levels[k], chords, marks);
      if (slices[k].opens) eye = null;                   // a stroke begins, though nothing rested before it
      if (!eye) { out.add(looks[k], 2); if (walked) place(k); }
      at(k);
      continue;
    }
    let n = 1;
    while (n < 64 && k + n < slices.length && slices[k + n].kind === "quiet") n++;
    out.add(0, 2); out.add(n - 1, 6);
    if (n >= PHRASE_GAP) eye = null; else if (eye) for (let i = 0; i < n; i++) at(k + i);
    k += n - 1;
  }
  return out.letters();
}

/** Unpack what packPainting made: { slices, eyes, looks, thread, night, disco }, or null if the string is not one. */
export function unpackPainting(text) {
  if (typeof text !== "string" || !text || text.length > 60000) return null;
  const from = new BitsIn(text);
  if (from.bad) return null;
  const version = from.take(4), more = version > 1 ? from.take(3) : 0, still = version > 2 ? from.take(3) : 0;
  if (version < 1 || version > 4 || still > 3) return null;
  const chords = from.take(1) === 1, marks = !!(still & 2), count = from.take(version === 4 ? 13 : 10), p = blank();
  if (count > (version === 4 ? LONGEST : MOST)) return null;
  let eye = null, look = 0, stand = [0, 0, 0], wrong = false;
  const at = () => {
    if (eye && !from.take(1)) { const dy = from.take(5) - 16, dp = from.take(5) - 16; eye = [(eye[0] + dy + STEPS) % STEPS, eye[1] + dp]; }
    else eye = [from.take(10), from.take(9) - 180];
    if (eye[0] >= STEPS || eye[1] > 180 || eye[1] < -180) wrong = true;
    p.eyes.push(seenFrom(eye, stand)); p.looks.push(look);
  };
  const place = () => { if (from.take(1)) return; stand = [0, 0, 0].map(() => from.take(9) - ROAM - 1); if (stand.some((v) => v < -ROAM)) wrong = true; };
  while (p.slices.length < count && !from.short && !wrong) {
    const next = unpackSlice(from, p.slices.length, chords, marks);
    if (next === null) return null;
    if (typeof next !== "number") { p.slices.push(next); if (next.opens) eye = null; if (!eye) { look = from.take(2); if (look > 2) return null; if (more & 2) place(); } at(); continue; }
    const n = Math.min(next, count - p.slices.length), inside = eye && n < PHRASE_GAP;
    if (!inside) eye = null;
    for (let i = 0; i < n; i++) { p.slices.push({ kind: "quiet", index: p.slices.length }); if (inside) at(); else { p.eyes.push([0, 0]); p.looks.push(0); } }
  }
  return from.short || wrong ? null : { ...p, thread: !(more & 1), night: !!(more & 4), disco: !!(still & 1) };
}
