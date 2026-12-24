// The example: a small painting that is there before anyone has made a sound, so that there is something to see and to
// play. It is written down as a tune, with the way the painter looked while each stroke was sung.

import { eyeOf } from "./brush.js";
import { SOLIDS } from "./solid.js";

// The strokes. `notes`: which note (69 is A4), for how many eighths of a second, how bright it is (0 dark to 2 bright),
// how much louder than the others, in decibels, and the notes that sound with it. `gaze`: where the painter looks, from
// the start of the stroke (0) to its end (1), in degrees to the right and up.
const STROKES = [
  { look: "ornaments", gaze: (u) => [-58 + 112 * u, 2 + 13 * Math.sin(u * 6.3)],
    notes: [[69, 4, 2, 3], [72, 2], [74, 2, 0], [76, 6, 2, 4], [74, 2], [72, 4, 2], [69, 2], [67, 2, 0], [69, 8, 2, 5, 72, 76]] },
  { look: "stitches", gaze: (u) => [-34 + 66 * u, 26 + 7 * Math.sin(u * 5)],
    notes: [[76, 2], [79, 2, 2, 2], [81, 4, 2, 5], [79, 2], [76, 2], [74, 6, 2], [72, 2, 0], [74, 4], [76, 8, 2, 5, 79]] },
  { look: "ribbon", gaze: (u) => [32 - 70 * u, -22 - 5 * Math.sin(u * 4)],
    notes: [[57, 4, 0, 5], [64, 4, 2], [69, 2], [72, 2, 2], [71, 4, 2], [69, 4, 1, 4], [67, 2], [64, 2, 0], [69, 12, 2, 6, 72]] },
];
const REST = 8;                               // slices of silence between two strokes: two beats

/** The example as a painting: { slices, eyes, looks }, as painting.js describes one. */
export function example() {
  const p = { slices: [], eyes: [], looks: [] }, put = (slice, eye, look) => { p.slices.push({ ...slice, index: p.slices.length }); p.eyes.push(eye); p.looks.push(look); };
  for (const { look, gaze, notes } of STROKES) {
    const from = p.slices.length, long = notes.reduce((sum, [, n]) => sum + n, 0);
    if (from) for (let k = 0; k < REST; k++) put({ kind: "quiet" }, [0, 0], 0);
    const start = p.slices.length;
    for (const [note, n, bright = 1, louder = 0, ...also] of notes) for (let k = 0; k < n; k++) {
      const [yaw, pitch] = gaze((p.slices.length - start) / long).map((d) => d * Math.PI / 180);
      put({ kind: "note", note, hz: 440 * 2 ** ((note - 69) / 12), db: louder - 15 - k * 1.3, bright, ...(also.length ? { also } : {}) }, eyeOf([Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)]), SOLIDS.indexOf(look));      // each note fades as it is held, like a plucked one
    }
  }
  return p;
}
