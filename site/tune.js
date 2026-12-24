// A program as music: which notes it has, and when. No sound is made here; that is band.js.
//
// The colours of a name are the colours of a note, in code as in sound (noteColours in sound.js). So every program has a
// tune, and it is read like the pattern:
//
//   which note      the colours of the motif. The same name is the same note wherever it stands; what has no name is an E
//   how high        an octave higher for each block it lies in, as it lies nearer to the eye in 3D
//   how loud        how much there is in the statement, as it stands out further in 3D
//   which voice     the motif: a square is struck wood, a ring a bell, a diamond, a spiral or a T-mark a plucked string. A
//                   tooth and an X close something: they ring twice as long, with the octave below
//   a star          a function begins, with a bar: a gong, and a tick for each parameter
//   a loop          comes round twice, each time from a beat on. A loop in a loop does so too; a long one is played once
//   what is there more than once   is doubled an octave lower, so that it is heard when it comes again
//   a comment       a breath
//   an import       a short high bell, twice as quick as the rest
//   the beat        a drum. Every block adds a layer to it: the deeper the code, the busier
//
// Under it lie chords, which are not in the code. They are chosen to go with its notes (harmonyOf).
// Time is counted in slices, as in sound.js: four to a beat, two beats to a bar. That is 120 beats a minute.

import { SLICE, noteOf } from "./sound.js";
import { treeOf } from "./strand.js";

export const BEAT = 4, BAR = 8;
/** So many slices of a program are played at the most: five minutes. */
export const LONGEST = 300 / SLICE;
const ROUND = 24;                             // a loop with more signs in it than this is played once
const VOICES = { assign: "wood", reassign: "wood", number: "wood", text: "wood", jump: "wood", call: "bell", expr: "bell", branch: "string", branch2: "string", loop: "string", guard: "string", ret: "close", ret0: "close", raise: "close" };
const TICKS = [[], [2], [2, 3], [1, 2, 3]];   // where the ticks of a star fall, for so many parameters
const LOW = 60, TOP = 2;                      // the octave from middle C, for what lies in no block; and so many octaves higher at the most

/**
 * The music of a program, from its strands (strandsOf in pattern.js). `signs`: only so many signs of it, as many as hang in
 * the air in 3D. They are numbered as hang in strand.js numbers them. `from`: begin with this strand; the signs before it
 * keep their numbers and are not played. Returns:
 *   notes    in the order they are played: { t, n, k, at, of, kind, voice, note, level, depth, low }. t and n: when, and how
 *            long, in slices. k: the number of the sign; `at` its place in the text; `of` its strand. kind: "note", "tick" or
 *            "breath". note: 60 is middle C. level: how loud, 0 to 3. low: doubled an octave lower
 *   places   for each sign, when it is played the first time
 *   parts    { from, to, of, root }: from when to when each strand lasts, and the note of its ground, 0 for C to 11 for B
 *   long     how long it all is, a whole number of bars
 *   cut      whether the end of the program is left out, because it would last longer than LONGEST
 */
export function tuneOf(strands, { signs = Infinity, from: begin = 0 } = {}) {
  const notes = [], places = [], parts = [], up = (t, step) => Math.ceil(t / step) * step;
  let count = 0, t = 0, cut = false;
  const number = () => (count < signs ? count++ : -1);
  const play = (p, one) => { notes.push({ k: p.k, at: p.at, level: p.level, depth: 0, low: false, ...one }); places[p.k] ??= one.t; };
  const many = (part) => (part.kind === "block" ? part.parts.reduce((sum, p) => sum + many(p), 0) : 1);
  function walk(list, depth, of) {
    let quick = false;
    for (const [i, p] of list.entries()) {
      if (p.kind === "block") {
        if (!p.loop) { walk(p.parts, depth + 1, of); continue; }
        // From the sign of a loop on it goes round and round; each round begins on a beat, so that it is heard as one.
        for (let round = many(p) <= ROUND ? 2 : 1; round > 0; round--) { t = up(t, BEAT); walk(p.parts, depth + 1, of); }
        t = up(t, BEAT);
        continue;
      }
      if (t >= LONGEST) { cut = true; return; }
      const note = LOW + 12 * Math.min(TOP, depth) + noteOf(p.cw), more = { of, depth };
      if (quick && p.kind !== "sprig") t = up(t, 2);
      quick = p.kind === "sprig";
      if (quick) { play(p, { ...more, t, n: 1, kind: "note", voice: "sprig", note: note + 12 }); t += 1; continue; }
      if (p.glyph === "comment" || p.glyph === "doc") { play(p, { ...more, t, n: 2, kind: "breath" }); t += 2; continue; }
      const voice = VOICES[p.glyph] || "bell", n = voice === "close" ? 4 : 2;
      play(p, { ...more, t, n, kind: "note", voice, note, low: !!p.twice || voice === "close" }); t += n;
    }
  }
  for (const [of, s] of strands.entries()) {
    if (count >= signs) break;
    if (t >= LONGEST) { cut = true; break; }
    const star = s.fn ? { k: number(), at: s.at, level: 3 } : null, tree = treeOf(s.items, number).parts;
    if (of < begin) continue;
    if (t) t = up(t + 1, s.fn ? BAR : BEAT);              // loose code comes in on a beat, a function on a bar
    const from = t;
    if (star) {
      const note = LOW - 12 + noteOf(s.cw);
      play(star, { t, n: BEAT, of, kind: "note", voice: "star", note });
      for (const later of TICKS[Math.min(3, s.params)]) play(star, { t: t + later, n: 1, of, kind: "tick", voice: "wood", note: note + 24, level: 0 });
      t += BEAT;
    }
    walk(tree, 0, of);
    if (t > from) parts.push({ from, to: t, of, root: noteOf(s.cls ? s.cls.cw : s.cw) });
  }
  return { notes, places, parts, long: t && up(t + 2, BAR), cut };
}

// ------------------------------------------------------------- the chords under it
// The tones of a chord above its root, in semitones, and how much less gladly it is taken than a plain one.
const CHORDS = [[[0, 4, 7], 0], [[0, 3, 7], 0], [[0, 3, 7, 10], 0.1], [[0, 4, 7, 11], 0.15], [[0, 4, 7, 9], 0.2], [[0, 2, 7], 0.2], [[0, 5, 7], 0.2], [[0, 4, 7, 10], 0.25], [[0, 3, 7, 9], 0.35], [[0, 3, 6, 10], 0.5], [[0, 4, 8], 0.7]];
// How well a root follows another, by how many semitones up it is: best the same, a fourth or a fifth, then a third or a step.
const MOVES = [0.5, 0, 0.2, 0.25, 0.2, 0.4, 0, 0.35, 0.2, 0.25, 0.2, 0];
/**
 * A chord for each bar: [{ t, n, root, tones }], tones being the names of its notes, the root first. It is the one that has
 * most of what is played in that bar in it, with a leaning to the note of the ground, and to what follows well on the last.
 */
export function harmonyOf({ notes, parts, long }) {
  const out = [];
  let next = 0, part = 0, last = null;
  for (let t = 0; t < long; t += BAR) {
    const there = new Float64Array(12);
    while (part < parts.length - 1 && parts[part + 1].from < t + BAR) part++;
    there[parts[part].root] += 0.6;
    for (; next < notes.length && notes[next].t < t + BAR; next++) { const one = notes[next]; if (one.kind === "note") there[one.note % 12] += (0.6 + 0.2 * one.level) * (one.t % BEAT ? 0.8 : 1.1) * (one.voice === "star" ? 2 : one.n > 2 ? 1.4 : 1); }
    let best = null;
    for (let root = 0; root < 12; root++) for (const [above, cost] of CHORDS) {
      const tones = above.map((v) => (root + v) % 12);
      let fit = -cost + (last ? MOVES[(root - last.root + 12) % 12] + 0.15 * tones.filter((v) => last.tones.includes(v)).length : 0);
      for (let v = 0; v < 12; v++) if (there[v]) fit += there[v] * (tones.includes(v) ? 1 : tones.includes((v + 11) % 12) ? -0.9 : -0.25);      // a semitone above one of its tones a note rubs against it
      if (!best || fit > best.fit) best = { fit, root, tones };
    }
    last = best;
    out.push({ t, n: BAR, root: best.root, tones: best.tones });
  }
  return out;
}
