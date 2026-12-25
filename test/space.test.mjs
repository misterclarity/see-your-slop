// Painting in 3D: the path follows the eye and never moves once it is laid, the three patterns say what the reading
// guide says, a painting comes back from its link as it was, and the 3D files are what other programs expect.
// The stage itself (A-Frame) is checked in a browser: test/browser/stage_walkthrough.py.
// Run from the repository root.
import { ALPHABET } from '../site/pattern.js';
import { SLOTS, SNAP, beatOf, drawSound, levelsOf, noteColours, noteTile, PHRASE_GAP, MAX_SLICES, roundOf } from '../site/sound.js';
import { EYE, FARTHEST, NEAR, Path, ROAM, STEPS, STITCH, aim, climb, distanceOf, eyeOf, pathOf, roomOf, standOf, strokesOf, wander } from '../site/brush.js';
import { SOLIDS, TOGETHER, partsOf, symbolsOf } from '../site/solid.js';
import { NIGHT, lightOf } from '../site/night.js';
import { beamsOf, evenly, shareFor, shareOut, timeOf } from '../site/disco.js';
import { Go, LONGEST, MOST, REST, blank, inLook, join, laidAround, packPainting, takeBack, trimmed, unpackPainting } from '../site/painting.js';
import { glbOf, sizeOf, stlOf, zipOf } from '../site/model.js';
import { ABOUT, NAME, example, tapeOfExample } from '../site/example.js';
import { cuesOf, onTapes, taped } from '../site/tape.js';

const OLD_LINK = 'GBlXYAAAtKswBWIApGx0CcfhQlgVuryHXEgEA4m';
let fails = 0;
const check = (ok, what, got) => { if (!ok) { fails++; console.log('FAIL', what, got === undefined ? '' : `\n   got ${JSON.stringify(got)}`); } };
let seed = 11;
const random = () => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const pick = (n) => Math.floor(random() * n);

// ---- made-up sounds and ways to look
const hzOf = (midi) => 440 * 2 ** ((midi - 69) / 12);
const note = (n = 60, more = {}) => ({ kind: 'note', note: n, hz: hzOf(n), db: -20, bright: 1, ...more }), noise = (sign = 1, db = -20) => ({ kind: 'noise', sign, db }), quiet = () => ({ kind: 'quiet' });
const made = (list) => list.map((s, index) => ({ ...s, index })), times = (n, f) => Array.from({ length: n }, (_, k) => f(k));
function tune(n, { rests = 0.12, chords = 0, noises = 0 } = {}) {
  const out = [];
  let at = 57;
  while (out.length < n) {
    at = Math.max(48, Math.min(72, at + Math.round((random() - 0.5) * 9)));
    const one = random() < noises ? () => noise(pick(3), -30 + random() * 24) : ((n0, also) => () => note(n0, { db: -30 + random() * 24, hz: hzOf(n0 + (random() - 0.5) * 0.8), bright: pick(3), ...(also ? { also } : {}) }))(at, random() < chords ? [at + 4, at + 7] : null);
    for (let k = 1 + pick(5); k > 0; k--) out.push(one());
    if (random() < rests) out.push(quiet());
  }
  return made(out.slice(0, n));
}
const deg = 180 / Math.PI, facing = (yaw, pitch) => eyeOf([Math.sin(yaw / deg) * Math.cos(pitch / deg), Math.sin(pitch / deg), -Math.cos(yaw / deg) * Math.cos(pitch / deg)]);
const GAZES = {          // [yaw, pitch] in degrees after t seconds
  'turning steadily': (t) => [20 * t - 40, 8 * Math.sin(t * 0.9)], 'turning slowly': (t) => [8 * t - 16, 3 * Math.sin(t * 0.7)], still: (t) => [0.4 * Math.sin(t * 7), 0.4 * Math.cos(t * 5)],
  'turning fast': (t) => [60 * Math.sin(t), 15 * Math.sin(t * 2)], 'a jump': (t) => [t < 1.5 ? -30 : Math.min(30, -30 + (t - 1.5) * 200), 0], nodding: (t) => [10 * t - 20, 25 * Math.sin(t * 1.6)],
};
const eyesOf = (slices, gaze) => slices.map((_, k) => facing(...gaze(k / 8 + 1 / 16)));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const angle = (a, b) => Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]))) * deg;

// ---- where the eye is
{
  let wrong = 0;
  for (let yaw = 0; yaw < STEPS; yaw += 7) for (let pitch = -178; pitch <= 178; pitch += 4) { const [y, p] = eyeOf(aim([yaw, pitch])); if (y !== yaw || p !== pitch) wrong++; }
  check(wrong === 0, 'a direction kept in half degrees comes back as it was', wrong);
  check(same(eyeOf([0, 0, -1]), [0, 0]) && same(eyeOf([1, 0, 0]), [180, 0]) && same(eyeOf([-1, 0, 0]), [540, 0]) && eyeOf([0, 1, 0])[1] === 180 && eyeOf([0, -1, 0])[1] === -180, 'ahead is -z, yaw grows to the right and pitch upwards');
  check(distanceOf(60) === 5 && distanceOf(61) < 5 && distanceOf(59) > 5 && distanceOf(98) === NEAR && distanceOf(36) === FARTHEST, 'a higher note is laid nearer, within limits', [distanceOf(98), distanceOf(36)]);
}

// ---- the path
for (const [name, gaze] of Object.entries(GAZES)) {
  const slices = tune(200), eyes = eyesOf(slices, gaze), path = pathOf(slices, eyes), need = roomOf(slices);
  let short = 9, long = 0, sharp = 0, near = 99, far = 0;
  for (let i = 0; i <= path.n; i++) {
    const p = (k, of = path.at) => [of[k * 3], of[k * 3 + 1], of[k * 3 + 2]], r = Math.hypot(...p(i).map((v, q) => v - EYE[q]));
    near = Math.min(near, r); far = Math.max(far, r);
    if (i === path.n) break;
    const step = Math.hypot(...p(i + 1).map((v, q) => v - p(i)[q])) / STITCH;
    short = Math.min(short, step); long = Math.max(long, step);
    if (i) sharp = Math.max(sharp, angle(p(i, path.way), p(i - 1, path.way)));
  }
  check(short > 0.55 && long < 1.7, `path, ${name}: every stitch is about a stitch long`, [short, long]);
  check(sharp < 4.4, `path, ${name}: it never turns sharply`, sharp);
  check(near > NEAR - 0.35 && far < FARTHEST + 0.35, `path, ${name}: nothing comes too near or lies too far away`, [near, far]);
  check(path.first.every((f, k) => f === (k ? path.first[k - 1] + path.room[k - 1] : path.first[0])) && path.room.every((r, k) => r >= need[k]) && path.first[199] + path.room[199] <= path.n, `path, ${name}: each slice has the room its pattern needs, one after another`);
  const away = slices.map((_, k) => { const i = (path.first[k] + path.lead[k] + 4) * 3, v = [0, 1, 2].map((q) => path.at[i + q] - EYE[q]), l = Math.hypot(...v); return angle(v.map((x) => x / l), aim(eyes[k])); }).sort((a, b) => a - b);
  check(away[100] < (/steadily|fast/.test(name) ? 5 : 20) && away[199] < (/steadily|fast/.test(name) ? 12 : 55), `path, ${name}: a sound lies where the eye was, or in the rosette around it`, [away[100], away[199]]);
  // grown slice by slice it is the same path to the last bit
  const grown = new Path(0);
  let moved = 0;
  for (let k = 1; k <= 200; k++) {
    const before = k > 3 ? grown.at.slice(0, path.first[k - 1] * 3) : null;
    grown.lay(slices.slice(0, k), eyes.slice(0, k), { closed: k === 200 });
    if (before) for (let i = 0; i < before.length; i++) if (before[i] !== grown.at[i]) moved++;
  }
  check(moved === 0, `path, ${name}: what is laid does not move when more is painted`, moved);
  check(grown.n === path.n && ['at', 'along', 'across', 'out'].every((part) => { for (let i = 0; i < (path.n + 1) * 3; i++) if (grown[part][i] !== path[part][i]) return false; return true; }), `path, ${name}: painted slice by slice or laid at once, it is the same path`);
}
{
  const a = pathOf(tune(20), times(20, () => [0, 0]), 0), slices = tune(60), eyes = eyesOf(slices, GAZES['turning steadily']), first = pathOf(slices, eyes, 0), second = pathOf(slices, eyes, 1);
  const r = (p) => Math.hypot(p.at[0] - EYE[0], p.at[1] - EYE[1], p.at[2] - EYE[2]);
  check(a.n > 0 && Math.abs(r(first) - r(second) - STITCH) < 1e-9, 'path: a stroke over another lies a stitch nearer');
  check(pathOf(made([note()]), [[0, 0]]).n > 0 && pathOf(made([noise()]), [[100, -40]]).n > 0 && pathOf(made([note(), note()]), [[0, 180], [0, -180]]).n > 0, 'path: a single sound, a noise alone, and straight up to straight down all have a path');
}

// ---- strokes, and a sound nobody painted
{
  const slices = made([...times(4, () => note(60)), ...times(3, quiet), ...times(2, () => note(62)), ...times(PHRASE_GAP, quiet), ...times(5, () => note(64))]), looks = slices.map((_, k) => (k < 9 ? 0 : 2));
  const strokes = strokesOf({ slices, eyes: slices.map((_, k) => [k, 0]), looks });
  check(same(strokes.map((s) => [s.from, s.to, s.nth, s.look, s.slices.length, s.eyes.length]), [[0, 9, 0, 0, 9, 9], [15, 20, 1, 2, 5, 5]]), 'a pause of six slices ends a stroke, a shorter one does not, and each has its own look', strokes.map((s) => [s.from, s.to, s.nth, s.look]));
  const long = tune(960, { rests: 0.3 }), eyes = wander(long), dirs = eyes.map(aim), steps = dirs.slice(1).map((d, k) => angle(d, dirs[k]));
  const inside = strokesOf({ slices: long, eyes, looks: [] }).flatMap((s) => steps.slice(s.from, s.to - 1));
  check(eyes.length === 960 && eyes.every(([y, p]) => y >= 0 && y < STEPS && Math.abs(p) < 130) && Math.max(...inside) < 15, 'a sound nobody painted is laid in a gentle wave, without a jump', Math.max(...inside));
  // two minutes of it do not run into themselves: places a second apart keep their distance
  const p = pathOf(tune(960, { rests: 0 }), wander(tune(960, { rests: 0 })));
  check(p.n > 4000, 'two minutes of sound have a path', p.n);
}

// ---- the three patterns
const paint = (slices, gaze = GAZES['turning steadily'], look = 0) => ({ slices, eyes: eyesOf(slices, gaze), looks: slices.map(() => look) });
const parts = (p, how = {}) => { const levels = levelsOf(p.slices); return strokesOf(p).flatMap((s) => partsOf(s, levels, how)); };
// every edge of a closed solid is used once each way. Corners are told apart by where they are, or by their number.
function edges({ at, faces }, byPlace) {
  const id = new Map(), name = (c) => { if (!byPlace) return c; const k = `${at[c * 3]},${at[c * 3 + 1]},${at[c * 3 + 2]}`; if (!id.has(k)) id.set(k, id.size); return id.get(k); }, count = new Map();
  for (let t = 0; t < faces.length; t += 3) for (let e = 0; e < 3; e++) { const a = name(faces[t + e]), b = name(faces[t + (e + 1) % 3]), k = a < b ? a * 4e6 + b : b * 4e6 + a; count.set(k, (count.get(k) || 0) + (a < b ? 1 : -1)); }
  let open = 0;
  for (const n of count.values()) if (n) open++;
  return open;
}
const volume = ({ at, faces }, from = 0, to = faces.length) => { let v = 0; for (let t = from; t < to; t += 3) { const [a, b, c] = [0, 1, 2].map((e) => faces[t + e] * 3), p = (k) => [at[k] - at[faces[from] * 3], at[k + 1] - at[faces[from] * 3 + 1], at[k + 2] - at[faces[from] * 3 + 2]], [x, y, z] = [p(a), p(b), p(c)]; v += (x[0] * (y[1] * z[2] - y[2] * z[1]) + x[1] * (y[2] * z[0] - y[0] * z[2]) + x[2] * (y[0] * z[1] - y[1] * z[0])) / 6; } return v; };
SOLIDS.forEach((name, look) => {
  for (const [way, gaze] of Object.entries(GAZES)) {
    const p = paint(tune(45, { chords: 0.3, noises: 0.2, rests: 0.3 }), gaze, look), list = parts(p, { beats: new Set([0, 4, 8, 12]) }), shapes = list.map((one) => one.build());
    check(list.length === strokesOf(p).reduce((n, s) => n + Math.ceil(s.slices.length / TOGETHER), 0), `${name}, ${way}: a part for each second`);
    let bad = 0, open = 0, inside = 0;
    list.forEach((one, k) => {
      const { at, ink, seam, faces, marks } = shapes[k], many = ink.length;
      if (at.some((v) => !Number.isFinite(v)) || at.length !== many * 3 || seam.length !== many || faces.some((i) => i >= many) || ink.some((i) => (i & 7) > 5 || i > 127) || marks.length !== one.to - one.from || marks.some((m, i) => m < (marks[i - 1] || 0)) || marks[marks.length - 1] * 3 !== faces.length) bad++;
      const blocks = [];                                   // the blocks alone, without the cloth
      for (let t = 0; t < faces.length; t += 3) if (!seam[faces[t]]) blocks.push(faces[t], faces[t + 1], faces[t + 2]);
      open += edges({ at, faces: blocks });
      for (let t = 0; t < blocks.length; t += 36) if (volume({ at, faces: blocks }, t, t + 36) <= 0) inside++;
    });
    check(bad === 0, `${name}, ${way}: the shapes are whole`, bad);
    check(open === 0 && inside === 0, `${name}, ${way}: every block is closed and seen from outside`, [open, inside]);
    const casts = list.map((one) => one.cast());
    check(edges({ at: Float32Array.from(casts.flatMap((c) => [...c.at])), faces: Uint32Array.from(casts.flatMap((c, k) => { const before = casts.slice(0, k).reduce((n, o) => n + o.ink.length, 0); return [...c.faces].map((i) => i + before); })) }, true) === 0, `${name}, ${way}: cast for a printer, it is closed all round`);
  }
  // grown while it is painted, it is what it would have been at once; and only what is near the end is built again
  const p = paint(tune(64, { chords: 0.2 }), GAZES.nodding, look), all = parts(p), seen = new Map();
  let built = 0;
  for (let k = 1; k <= 64; k++) {
    const some = { slices: p.slices.slice(0, k), eyes: p.eyes.slice(0, k), looks: p.looks }, levels = levelsOf(p.slices).slice(0, k), strokes = strokesOf(some);
    for (const one of strokes.flatMap((s) => partsOf(s, levels, { closed: k === 64 }))) { const id = `${one.nth} ${one.from}`; if (seen.get(id)?.key !== one.key) { seen.set(id, { key: one.key, shape: one.build() }); built++; } }
  }
  check(all.every((one) => { const got = seen.get(`${one.nth} ${one.from}`), now = one.build(); return got && got.key === one.key && same([...got.shape.at], [...now.at]) && same([...got.shape.ink], [...now.ink]) && same([...got.shape.faces], [...now.faces]); }), `${name}: painted slice by slice it has the same shapes as laid at once`);
  check(built < 64 * 3.2, `${name}: a new slice builds only what is near it again`, built);
  // a part is known by its key: what changes how it looks changes the key, and only of the parts nearby
  const other = { ...p, slices: p.slices.map((s, k) => (k === 20 && s.kind === 'note' ? { ...s, bright: (s.bright + 1) % 3 } : s)) }, keys = all.map((one) => one.key), now = parts(other).map((one) => one.key), changed = keys.flatMap((k, i) => (k !== now[i] ? [i] : []));
  check(p.slices[20].kind !== 'note' || (changed.length >= 1 && changed.length <= 3 && changed.includes(2)), `${name}: one brighter slice changes the parts around it and no others`, changed);
});
{
  // what the guide says of an ornament, counted in blocks
  const one = (s, level) => { const p = { slices: made([s]), eyes: [[0, 0]], looks: [2] }, shape = partsOf(strokesOf(p)[0], [level])[0].build(); return shape; };
  const count = (s, level) => { const { faces, ink } = one(s, level), tally = new Array(6).fill(0); for (let t = 0; t < faces.length; t += 36) tally[ink[faces[t]] & 7]++; return tally; }, sum = (a) => a.reduce((x, y) => x + y, 0);
  const plain = sum(count(note(57, { bright: 0 }), 0));
  check(same([1, 2, 3].map((level) => sum(count(note(57, { bright: 0 }), level)) - plain), [12, 32, 68]), 'ornament: the cage is a block in the middle of each edge, every other block, or whole', [1, 2, 3].map((level) => sum(count(note(57, { bright: 0 }), level)) - plain));
  check(same([1, 2].map((bright) => sum(count(note(57, { bright }), 0)) - plain), [6, 14]), 'ornament: six points for a sound in between, fourteen for a bright one', [1, 2].map((bright) => sum(count(note(57, { bright }), 0)) - plain));
  const [first, second] = noteColours(57), ring = count(note(57, { bright: 0 }), 3).map((n, i) => n - count(note(57, { bright: 0 }), 0)[i]), points = count(note(57, { bright: 2 }), 0).map((n, i) => n - count(note(57, { bright: 0 }), 0)[i]);
  check(ring[second] === 68 && points[first] === 14, 'ornament: the cage and the points have the colours of the note', [ring, points, first, second]);
  const held = [0, 1, 2, 3].map((level) => { const p = { slices: made([note(57), note(57)]), eyes: [[0, 0], [0, 0]], looks: [2, 2] }, s = partsOf(strokesOf(p)[0], [0, level])[0].build(), string = 0; const bead = (s.marks[1] - s.marks[0]) / 12 - string; return bead; });
  check(held[1] - held[0] === 6 && held[2] - held[0] === 19 && held[3] - held[0] === 25, 'ornament: a held note is one block, a cross, a cage and a cube as it gets louder', held);
  // the cube is hollow: on its faces there are as many blocks as the tile asks for, and none within. A printer gets one with a middle.
  const around = (shape, note0) => {          // how far each block is from the middle of the ornament, in its stitches
    const path = pathOf(made([note0]), [[0, 0]]), x = path.first[0] + path.lead[0] + 4.5, i = Math.floor(x) * 3, c = [0, 1, 2].map((q) => path.at[i + q] * (1 - x % 1) + path.at[i + 3 + q] * (x % 1)), out = [];
    for (let k = 0; k < shape.at.length; k += 24) { const m = [0, 1, 2].map((q) => { let sum = 0; for (let j = 0; j < 8; j++) sum += shape.at[k + j * 3 + q]; return sum / 8 - c[q]; }); out.push(Math.hypot(...m) / (0.8 * STITCH)); }
    return out;
  };
  let filled = 0, off = 0, solid = 0;
  for (let n = 36; n <= 96; n++) {
    const it = note(n, { bright: 0 }), far = around(one(it, 0), it), tile = noteTile(n), ink = (a, b) => tile[2 + b][2 + a] > 0, sides = [-1, 0, 1];
    let want = 0;
    for (const a of sides) for (const b of sides) want += 6 * ink(a, b);                               // within a face
    for (const a of sides) for (const s of [-2, 2]) want += 3 * (ink(a, s) + ink(s, a));               // on an edge, which two faces share
    for (const a of [-2, 2]) for (const b of [-2, 2]) want += 2 * ink(a, b);                           // on a corner, which three do
    filled += far.filter((d) => d < 1.9).length; off += far.filter((d) => d >= 1.9 && d < 3.6).length !== want;
    solid += around(partsOf(strokesOf({ slices: made([it]), eyes: [[0, 0]], looks: [2] })[0], [0])[0].cast(), it).filter((d) => d < 1.9).length >= 27;
  }
  check(filled === 0 && off === 0, 'ornament: the cube is hollow, and has a block for each stitch of the tile on each of its faces', [filled, off]);
  check(solid === 61, 'ornament: in the file for a printer it has a solid middle', solid);
  // louder blocks stand out further, and louder paper is wider
  const far = (look, level) => { const p = { slices: made(times(6, () => note(57))), eyes: times(6, (k) => [k * 8, 0]), looks: times(6, () => look) }, { at } = partsOf(strokesOf(p)[0], times(6, () => level))[0].build(); let near = 99; for (let i = 0; i < at.length; i += 3) near = Math.min(near, Math.hypot(at[i], at[i + 1] - 1.6, at[i + 2])); return near; };
  check([0, 1].every((look) => far(look, 0) > far(look, 1) && far(look, 1) > far(look, 2) && far(look, 2) > far(look, 3)), 'ribbon and stitches: the louder, the further the blocks stand out');
  const wide = (level) => { const p = { slices: made(times(24, () => note(57))), eyes: times(24, (k) => [k * 8, 0]), looks: times(24, () => 0) }; return partsOf(strokesOf(p)[0], times(24, () => level))[1].build().seam.reduce((n, one) => n + (one === 1), 0); };
  // a snap has its own sign in every pattern. What starts like one and goes on is built again as a hiss
  const high = { kind: 'noise', sign: 2, db: -20 }, begun = (many, look) => partsOf(strokesOf({ slices: made(times(many, () => high)), eyes: times(many, (k) => [k * 6, 0]), looks: times(many, () => look) })[0], times(many, () => 2), { closed: false })[0], sign = (part) => part.build().crowd.find((one) => one.kind === 'medal').rows.slice(2, 7).map((r) => Array.from(r).slice(2, 7).map((ink) => (ink ? '#' : '.')).join(''));
  for (const look of [0, 1, 2]) check(String(sign(begun(1, look))) === String(SNAP) && String(sign(begun(2, look))) !== String(SNAP) && begun(1, look).key !== begun(2, look).key, `${SOLIDS[look]}: a snap has its own sign, until it goes on`, sign(begun(1, look)));
  check(wide(0) < wide(1) && wide(1) < wide(2) && wide(2) < wide(3), 'ribbon: the louder, the wider it opens', times(4, wide));
}

// ---- the ribbon on a flat page is the one in the air, and the black thread can be left out
{
  let off = 0, tried = 0;
  for (let n = 0; n < 40; n++) {
    const slices = tune(1 + pick(9), { chords: 0.3, noises: 0.2, rests: 0 }), flat = drawSound(slices, { width: 200, look: 'ribbon' }), tally = (list) => { const t = new Array(6).fill(0); for (const i of list) t[i]++; return t.slice(1).join(); };
    // held still, the ribbon in the air has just the room its patterns need, as on the page: then it has the same stitches in the same inks
    const inks = partsOf(strokesOf({ slices, eyes: slices.map(() => [0, 0]), looks: slices.map(() => 0) })[0], levelsOf(slices)).flatMap((one) => { const s = one.build(); return [...s.ink].filter((_, c) => s.seam[c] === 1).map((i) => i & 7); });
    tried++; if (tally(inks) !== tally(flat.cells)) off++;
  }
  check(tried === 40 && off === 0, 'ribbon: laid flat it has the same stitches in the same inks as in the air', off);
  const slices = made([...times(3, () => note(57)), ...times(2, () => note(60)), ...times(2, quiet), ...times(3, () => noise(1)), ...times(2, () => note(64))]), levels = levelsOf(slices), stroke = (look) => strokesOf({ slices, eyes: slices.map((_, k) => [k * 9, 0]), looks: slices.map(() => look) })[0];
  const sum = (parts, what) => parts.reduce((n, one) => n + one[what]().faces.length / 36, 0), black = (parts) => parts.reduce((n, one) => { const s = one.build(); for (let t = 0; t < s.faces.length; t += 36) n += (s.ink[s.faces[t]] & 7) === 1; return n; }, 0);
  for (const look of [1, 2]) {
    const withIt = partsOf(stroke(look), levels), without = partsOf(stroke(look), levels, { thread: false }), path = pathOf(slices, slices.map((_, k) => [k * 9, 0]));
    // Where it runs: from the star to the first sound, from sound to sound, and through the silence. The first of a noise has no string to it, the rest of it has.
    const gaps = sum(withIt, 'build') - sum(without, 'build');
    check(gaps > 8 && black(withIt) - black(without) === gaps, `${SOLIDS[look]}: without the thread, only blocks of black thread are gone`, [gaps, black(withIt) - black(without)]);
    check(withIt.every((one, i) => one.key !== without[i].key) && path.n > 0, `${SOLIDS[look]}: the stage is told that the parts have changed`);
    check(same(withIt.map((one) => one.cast().faces.length), without.map((one) => one.cast().faces.length)), `${SOLIDS[look]}: in the file for a printer it stays, and holds the pieces together`);
    check(sum(partsOf(strokesOf({ slices: made(times(6, () => note(57))), eyes: times(6, (k) => [k * 9, 0]), looks: times(6, () => look) })[0], times(6, () => 2), { thread: false }), 'build') > 0 && black(partsOf(strokesOf({ slices: made(times(6, () => noise(1))), eyes: times(6, (k) => [k * 9, 0]), looks: times(6, () => look) })[0], times(6, () => 2), { thread: false })) > 5 * 9, `${SOLIDS[look]}: the string of a held sound stays`);
    // the string of a held note: as many blocks with the thread as without, between its beads
    const held = made(times(4, () => note(57))), p = { slices: held, eyes: times(4, (k) => [k * 9, 0]), looks: times(4, () => look) }, colour = (how) => { const s = partsOf(strokesOf(p)[0], times(4, () => 0), how)[0].build(); let n = 0; for (let t = s.marks[0] * 3; t < s.faces.length; t += 36) n += (s.ink[s.faces[t]] & 7) === noteColours(57)[0]; return n; };
    check(colour({}) === colour({ thread: false }) && colour({}) > 6, `${SOLIDS[look]}: the coloured string along the beads of a held note is the same`, [colour({}), colour({ thread: false })]);
  }
  check(partsOf(stroke(0), levels).every((one, i) => one.key === partsOf(stroke(0), levels, { thread: false })[i].key), 'ribbon: it has no thread, so nothing is built again');
}

// ---- what can be pointed at
{
  const slices = made([note(60, { bright: 2 }), note(60), note(64), quiet(), note(67, { also: [71, 74], bright: 0 }), note(67, { also: [71, 74] }), noise(1), noise(1), note(50, { also: [55] })]), levels = levelsOf(slices);
  const stroke = (look, away = []) => strokesOf({ slices, eyes: slices.map((_, k) => [k * 14, 0, ...away]), looks: slices.map(() => look) })[0], told = symbolsOf(stroke(1), levels).map((s) => `${s.kind} ${s.slice}`);
  check(same(told, ['star 0', 'medal 0', 'bead 1', 'medal 2', 'medal 4', 'chord 4', 'bead 5', 'medal 6', 'bead 7', 'medal 8', 'chord 8']), 'symbols: the star, and the medallion, the chord and the beads of each sound, but no silence', told);
  // every block of a symbol lies within its reach, and it is no larger than it has to be
  let out = 0, loose = 0, tried = 0;
  for (let n = 0; n < 30; n++) for (const look of [1, 2]) {
    const p = paint(tune(14, { chords: 0.3, noises: 0.2, rests: 0 }), GAZES['turning fast'], look), lv = levelsOf(p.slices), s = strokesOf(p)[0], all = symbolsOf(s, lv);
    for (const part of partsOf(s, lv, { thread: false })) {
      const { at, faces, marks } = part.build();
      let t = 0;
      marks.forEach((end, i) => {
        const mine = all.filter((o) => o.slice === part.from + i), reach = mine.map(() => 0);
        for (; t < end; t++) {                           // each corner belongs to the symbol of its slice that it is nearer to, for its size
          const c = faces[t * 3] * 3, far = mine.map((o) => Math.hypot(at[c] - o.at[0], at[c + 1] - o.at[1], at[c + 2] - o.at[2]) / o.size), one = far.indexOf(Math.min(...far));
          reach[one] = Math.max(reach[one], far[one]);
        }
        mine.forEach((o, j) => { if (o.kind === 'bead') return; tried++; if (reach[j] > 1.02) out++; if (reach[j] < 0.55) loose++; });      // a bead is on a string that is longer
      });
    }
  }
  check(tried > 200 && out < 3 && loose === 0, 'symbols: each is as large as it says, and where it says', [tried, out, loose]);
  const here = symbolsOf(stroke(2), levels), there = symbolsOf(stroke(2, [-40, 7, 255]), levels);
  check(here.every((o, i) => o.at.every((v, q) => Math.abs(v + [-40, 7, 255][q] * STITCH - there[i].at[q]) < 1e-9)), 'symbols: of a stroke painted from elsewhere they lie there too');
}

// ---- the disco: each symbol knows its own blocks, its middle and its stitches, and gives light by them
{
  const len = (v) => Math.hypot(...v), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], crowds = [[], [], []];
  let strange = 0, lost = 0, off = 0, sunk = 0, miscounted = 0, misnamed = 0, tried = 0;
  for (let n = 0; n < 24; n++) for (const look of [0, 1, 2]) {
    const p = paint(tune(30, { chords: 0.3, noises: 0.2, rests: 0.2 }), GAZES[['turning steadily', 'turning fast', 'nodding', 'still'][n % 4]], look), lv = levelsOf(p.slices);
    for (const part of strokesOf(p).flatMap((s) => partsOf(s, lv))) {
      const { at, ink, seam, slot, faces, marks, crowd } = part.build(), mine = new Map(crowd.map((o) => [`${o.slice} ${o.slot}`, { o, corners: [] }]));
      crowds[look].push(...crowd);
      for (const o of crowd) { const s = p.slices[o.slice], first = p.slices.slice(part.key ? strokesOf(p).find((one) => o.slice >= one.from && o.slice < one.to).from : 0).find((one) => one.kind === 'note'); if (o.name !== (o.kind === 'star' ? (first ? first.note % 12 : 12) : s.kind !== 'note' ? 12 : o.kind === 'chord' ? s.also.find((v) => String(noteTile(v)) === String(o.rows)) % 12 : s.note % 12)) misnamed++; }
      if (slot.length !== ink.length || mine.size !== crowd.length || slot.some((s) => s > SLOTS) || crowd.some((o) => o.slice < part.from || o.slice >= part.to || o.slot < 1)) strange++;
      let t = 0;
      const seen = new Set();
      marks.forEach((end, i) => { for (; t < end * 3; t++) { const c = faces[t]; if (seen.has(c) || !slot[c] || seam[c]) continue; seen.add(c); const one = mine.get(`${part.from + i} ${slot[c]}`); if (one) one.corners.push(c); else strange++; } });
      for (const { o, corners } of mine.values()) {
        tried++;
        const away = corners.map((c) => [0, 1, 2].map((q) => at[c * 3 + q] - o.at[q])), high = away.map((v) => dot(v, o.axis)), stitches = o.rows.reduce((sum, row) => sum + [...row].filter(Boolean).length, 0);
        if (!corners.length || Math.abs(len(o.axis) - 1) > 1e-6) lost++;
        // from its middle it reaches as far as it says, to the corners of a square or a cube, and a little further where the cloth spreads in a bend; and a flat one stands on what it turns on
        const side = Math.max(...away.map((v, k) => len(v.map((x, q) => x - (look < 2 ? o.axis[q] * high[k] : 0)))));
        if (side > o.size * [2.1, 1.41, 1.73][look]) off++;
        if (look === 1 && Math.abs(Math.min(...high)) > 1e-5) sunk++;
        if (look === 1 && corners.length !== stitches * 8) miscounted++;
        if (look === 0 && corners.length > stitches * 8) miscounted++;
      }
    }
  }
  check(tried > 2000 && strange === 0 && lost === 0 && off === 0 && sunk === 0 && miscounted === 0, 'disco: the blocks of each symbol are marked as its own, and it says where its middle is and how many stitches it has', { tried, strange, lost, off, sunk, miscounted });
  check(misnamed === 0, 'live music: each symbol knows which of the twelve notes it is, and a star that of its stroke', misnamed);
  const kinds = crowds.map((all) => [...new Set(all.map((o) => `${o.kind} ${o.slot}`))].sort());
  check(kinds.every((k) => same(k, ['bead 2', 'chord 3', 'chord 4', 'medal 2', 'star 1'])), 'disco: stars, medallions, beads and both notes of a chord take part in every pattern', kinds);

  // as many beams of a colour as its share of the stitches
  let unfair = 0, aside = 0, down = 0;
  for (const all of crowds) for (const o of all.slice(0, 400)) {
    const count = [0, 0, 0, 0, 0, 0]; for (const row of o.rows) for (const i of row) if (i) count[i]++;
    const there = count.filter(Boolean).length;
    for (const many of [1, 3, 8]) {                      // none of a colour that it has not, one at least of each that it has, and no beam that would do another colour more justice
      const got = shareOut(o.rows, many), had = count.map((_, i) => got.filter((g) => g === i).length);
      if (got.length !== many || had.some((h, i) => (h && !count[i]) || (many >= there && count[i] && !h) || (h > 1 && had.some((other, j) => j !== i && other && count[j] / other > count[i] / (h - 1) + 1e-9)))) unfair++;
    }
    const beams = beamsOf(o), sum = [0, 1, 2].map((q) => beams.reduce((s, b) => s + b.way[q], 0) / beams.length);
    if (beams.some((b) => Math.abs(len(b.way) - 1) > 1e-6 || !count[b.ink] || !(b.far > 0.2 && b.far < 4))) aside++;
    if (o.round ? beams.length > 3 && len(sum) > 0.45 : beams.some((b) => dot(b.way, o.axis) < 0.1)) down++;
  }
  check(unfair === 0 && aside === 0 && down === 0, 'disco: a symbol gives light in its own colours, by how many stitches it has of each; a flat one away from the cloth, a solid all round', { unfair, aside, down });
  const loud = (level) => beamsOf({ ...crowds[1].find((o) => o.kind === 'medal'), level });
  check([1, 2, 3].every((l) => loud(l).length >= loud(l - 1).length && loud(l)[0].far > loud(l - 1)[0].far), 'disco: the louder the sound, the more beams, and the further they reach');
  const most = times(2900, (k) => ({ ...crowds[2][k % crowds[2].length] })), some = shareFor(most.slice(0, 900), 2400);
  check(shareFor(crowds[0].slice(0, 100), 2400) === 1 && some < 1 && most.slice(0, 900).reduce((n, o) => n + beamsOf(o, some).length, 0) <= 2400 && beamsOf(most[0], 0).length === 1 && evenly(most, 2400).length === 2400 && new Set(evenly(most, 2400)).size === 2400 && most.indexOf(evenly(most, 480)[479]) > 2880 && evenly(most.slice(0, 9), 480).length === 9, 'disco: where there are too many symbols for all the light, it is shared among them', [some]);

  // the time it keeps: no faster than twice a second, whatever beat was found
  const kept = times(600, (k) => 2 + k * 0.02).map((period) => [period, timeOf(period)]);
  check(timeOf(null) === 4.5 && kept.every(([p, t]) => t >= 4 && (t === p || p < 4) && Number.isInteger(Math.log2(t / p))), 'disco: it never pulses more than twice a second, and keeps to the beat or to every second one', kept.find(([p, t]) => t < 4));
  const quick = beatOf(made(times(24, (i) => times([3, 3, 4][i % 3], (k) => (k === [3, 3, 4][i % 3] - 1 ? quiet() : note(57 + [0, 3, 7, 12, 10, 7, 5, 3][i % 8])))).flat()));
  check(quick && quick.bpm > 130 && timeOf(quick.period) > 6, 'disco: a quick song is danced at half its speed', quick);
}

// ---- the inks at night: they can be told apart, they stand out from the sky, and paper stays dark
{
  const lab = (rgb) => { const [r, g, b] = lightOf(rgb), f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116), x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.9505), y = f(0.2126 * r + 0.7152 * g + 0.0722 * b), z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.089); return [116 * y - 16, 500 * (x - y), 200 * (y - z)]; };
  const inks = NIGHT.map(lab), apart = [];
  for (let a = 1; a < 6; a++) for (let b = a + 1; b < 6; b++) apart.push(Math.hypot(...inks[a].map((v, q) => v - inks[b][q])));
  check(NIGHT.length === 6 && Math.min(...apart) > 35 && inks.slice(1).every(([l]) => l > 50) && inks[0][0] < 15, 'night: the inks can be told apart, are bright, and paper is dark', [apart.map(Math.round), inks.map(([l]) => Math.round(l))]);
}

// ---- a stroke painted from elsewhere
{
  const away = [-40, 7, ROAM], slices = tune(20, { chords: 0.3, noises: 0.2, rests: 0 }), eyes = eyesOf(slices, GAZES['turning steadily']);
  let off = 0, alike = 0;
  for (const look of [0, 1, 2]) {
    const looks = slices.map(() => look), here = parts({ slices, eyes, looks }), there = parts({ slices, eyes: eyes.map((e) => [...e, ...away]), looks });
    here.forEach((one, i) => {
      if (one.key === there[i].key) alike++;
      for (const what of ['build', 'cast']) { const a = one[what](), b = there[i][what](); if (a.at.some((v, n) => Math.abs(v + away[n % 3] * STITCH - b.at[n]) > 1e-5) || !same([...a.ink], [...b.ink]) || !same([...a.faces], [...b.faces])) off++; }
    });
  }
  check(off === 0 && alike === 0, 'painted from elsewhere: a stroke has the same shape, set down around the place where the painter stood', [off, alike]);
  check(same(standOf([3, 4]), [0, 0, 0]) && same(standOf([3, 4, 5, -6, 7]), [5, -6, 7]) && same(standOf(undefined), [0, 0, 0]), 'painted from elsewhere: without a place it is the start');
}

// ---- painting
{
  const eye = (k) => [(k * 3) % STEPS, 0], told = (p) => p.slices.map((s) => (s.kind === 'note' ? s.note : s.kind === 'noise' ? 'x' : '.')).join(' ');
  const go = (list, { byEar = true, stop = true } = {}) => { const g = new Go({ byEar }); list.forEach(([s, down = true, look = 0], k) => g.add(s, eye(k), { down, look })); if (stop) g.stop(); return g.painted(); };
  const many = (n, s, ...how) => times(n, () => [typeof s === 'function' ? s() : s, ...how]);
  const a = go([...many(9, quiet), ...many(3, note(60)), ...many(30, quiet), ...many(2, note(62)), ...many(9, quiet)]);
  check(told(a) === `60 60 60 ${times(REST, () => '.').join(' ')} 62 62` && same(a.eyes[0], eye(9)) && same(a.eyes[a.eyes.length - 1], eye(43)), 'painting: silence before and after is not kept, and a long rest is made shorter', told(a));
  const b = go([...many(3, note(60)), ...many(4, quiet), ...many(2, note(62))]);
  check(told(b) === '60 60 60 . . . . 62 62' && strokesOf(b).length === 1, 'painting: a short silence stays inside its stroke', told(b));
  const c = go([[noise(0)], [quiet()], ...many(4, note(60)), [quiet()], [noise(1)]]), d = go([[noise(0)], [quiet()], ...many(4, note(60)), [quiet()], [noise(1)]], { byEar: false });
  check(told(c) === '60 60 60 60' && told(d) === 'x . 60 60 60 60 . x', 'painting by ear: the taps on Start and Stop are left out; a file has none', [told(c), told(d)]);
  const e = go([...many(3, note(60), false), ...many(4, note(62), true), ...many(2, note(64), false), ...many(3, note(65), true)]);
  check(told(e) === '62 62 62 62 . . . . . . 65 65 65' && same(strokesOf(e).map((s) => [s.from, s.to]), [[0, 4], [10, 13]]) && same(e.eyes[0], eye(3)) && same(e.eyes[10], eye(9)), 'painting by pressing: only what sounds while the brush is down is laid, and lifting it ends the stroke', told(e));
  const f = go([...many(3, note(60), true, 1), ...many(3, note(62), true, 2), ...many(8, quiet, true, 2), ...many(2, note(64), true, 2)]);
  check(same(f.looks.filter((_, k) => f.slices[k].kind !== 'quiet'), [1, 1, 1, 1, 1, 1, 2, 2]), 'painting: a stroke keeps the pattern it was begun in', f.looks);
  const open = go([...many(3, note(60)), [noise(1)]], { stop: false }), then = go([...many(3, note(60)), [noise(1)], [note(62)]], { stop: false });
  check(told(open) === '60 60 60' && told(then) === '60 60 60 62 62', 'painting by ear: a noise waits for the next slice, which says whether it is the start of a note', [told(open), told(then)]);
  // walking: the brush is up meanwhile, and what is painted next is painted from the new place
  const walk = new Go({ byEar: true }), place = [0, 0, -40];
  for (let k = 0; k < 14; k++) walk.add(note(k < 9 ? 60 : 64), k < 5 ? [k, 0] : k < 9 ? [k, 0, 0, 0, -k] : [k, 0, 0, 0, -40 - (k > 11)], { down: k < 5 || k > 8 });
  walk.stop(); const w = walk.painted(), [near, far] = strokesOf(w);
  check(strokesOf(w).length === 2 && same(near.stand, [0, 0, 0]) && same(near.eyes, times(5, (k) => [k, 0])) && same(far.stand, place) && same(far.eyes, times(5, (k) => [k + 9, 0, ...place])), 'painting: whoever walks lifts the brush, and the next stroke is painted from one place, the one it was begun at', strokesOf(w).map((s) => [s.stand, s.eyes]));
  // a finger that comes down on the glass is heard. The page knows when it did.
  const touch = (list, at, byEar = true) => { const g = new Go({ byEar }); list.forEach((s, k) => g.add(s, eye(k), { touched: at.includes(k) })); g.stop(); return told(g.painted()); }, long = [...times(4, () => note(60)), ...times(3, quiet), noise(1), ...times(5, quiet), note(62), note(62)];
  check(touch(long, [7]) === `60 60 60 60 ${times(9, () => '.').join(' ')} 62 62` && touch(long, []).includes('x') && touch(long, [12]).includes('x') && touch(long, [7], false).includes('x'), 'painting by ear: a finger that comes down on the glass is left out, wherever it is; another noise is not', [touch(long, [7]), touch(long, [])]);
  check(touch([note(60), note(60), noise(1, 0), ...times(4, () => note(60))], [2]) === '60 60 60 60 60 60 60' && touch([note(60), note(60), noise(1, 0), ...times(4, () => note(60))], []) === '60 60 x 60 60 60 60' && touch([note(60), ...times(4, () => noise(1)), note(60)], [1]) === '60 x x x x 60', 'painting by ear: a finger that comes down while a note is held does not break the note, and a longer noise is no finger');
  check(go([]).slices.length === 0 && go(many(20, quiet)).slices.length === 0 && go(many(6, note(60), false)).slices.length === 0, 'painting: nothing heard, or nothing pressed, is nothing painted');
  // one after another, and back
  const both = join(b, e), three = join(both, c);
  check(strokesOf(both).length === 3 && strokesOf(three).length === 4 && three.slices.every((s, k) => s.index === k) && three.eyes.length === three.slices.length && three.looks.length === three.slices.length, 'painting: what is painted next starts strokes of its own');
  check(told(takeBack(three)) === told(both) && told(takeBack(takeBack(three))) === told(join(b, takeBack(e))) && takeBack(takeBack(takeBack(takeBack(three)))).slices.length === 0 && takeBack(blank()).slices.length === 0, 'painting: undo takes back one stroke at a time, down to nothing');
  check(join(blank(), b).slices.length === b.slices.length && told(join(b, blank())) === told(b), 'painting: joining nothing changes nothing');
  check(new Set(inLook(three, 2).looks).size === 1 && three.looks.includes(0), 'painting: all strokes in one pattern, and the painting before it is left as it was');
  const much = (most) => paint(made([...times(most - 3, () => note()), ...times(9, quiet), ...times(9, () => note())])), full = trimmed(much(LONGEST)), some = trimmed(much(MOST), MOST);
  check(LONGEST === 5 * MOST && full.slices.length === LONGEST - 3 && full.eyes.length === LONGEST - 3, 'painting: at most ten minutes, cut at the end of a stroke', full.slices.length);
  check(MOST === MAX_SLICES && some.slices.length === MOST - 3 && trimmed(much(MOST)).slices.length === MOST + 15, 'painting: or, for a link, at most two', some.slices.length);
}

// ---- a song: it has parts that begin without a rest, and can be longer than there is room for in one place
{
  const song = (n, part = 64) => made(times(n, (k) => note(57 + (k >> 2) * 5 % 12, { ...(k % part === 0 && k ? { opens: true } : {}), ...(k % 4 === 0 && k % part ? { again: true } : {}), ...(k % 4 === 0 ? { beat: true } : {}) })));
  const long = song(1920), eyes = wander(long), strokes = strokesOf({ slices: long, eyes, looks: long.map(() => 0) }), stands = [...new Set(strokes.map((s) => String(s.stand)))], places = stands.map((s) => s.split(',').map(Number));
  check(strokes.length === 30 && strokes.every((s, n) => s.from === n * 64 && !s.on), 'song: each part is a stroke of its own', strokes.length);
  check(places.length > 2 && same(places[0], [0, 0, 0]) && places.every((p) => p.every((v) => Math.abs(v) <= ROAM)) && places.slice(1).every((p, i) => Math.hypot(...p.map((v, q) => v - places[i][q])) === ROAM), 'song: when it is full all round, it goes on around the place next to that', places);
  const laps = places.map((_, i) => strokes.filter((s) => String(s.stand) === stands[i]).reduce((sum, s) => sum + pathOf(s.slices, s.eyes, s.nth).n, 0) * STITCH / (2 * Math.PI * 5));
  check(laps.slice(0, -1).every((n) => n > 4 && n < 7), 'song: that is after some five times round', laps);
  check(strokes.every((s) => s.eyes.every((e) => same(standOf(e), s.stand))) && same(wander(song(300)).map(standOf).filter((p) => p.some(Boolean)), []), 'song: each stroke is seen from one place, and a short one has only one');
  // laid out, two strokes in one place do not cover each other: their middles lie at least a ribbon's half width apart, but for one that goes round above
  const spots = strokes.slice(0, 8).map((s) => { const p = pathOf(s.slices, s.eyes, s.nth); return times(Math.floor(p.n / 12), (k) => [p.at[k * 36], p.at[k * 36 + 1], p.at[k * 36 + 2]].map((v, q) => v - EYE[q])); });
  let close = 0, all = 0;
  spots.forEach((a, i) => spots.slice(i + 1).forEach((b) => a.forEach((p) => { all++; if (b.some((q) => angle(p.map((v) => v / Math.hypot(...p)), q.map((v) => v / Math.hypot(...q))) < 5)) close++; })));
  check(close / all < 0.03, 'song: its parts hang beside each other', close / all);

  // painted with: where a part begins without a rest, its star lies where the eye is, and not on the end of the part before it
  const gaze = (k) => facing(k * 1.6 - 60, 6 * Math.sin(k / 9)), live = { slices: song(128), eyes: times(128, gaze), looks: times(128, () => 0) }, [, two] = strokesOf(live), end = pathOf(live.slices.slice(0, 64), live.eyes.slice(0, 64), 0), laid = pathOf(two.slices, two.eyes, 1, { on: two.on }), back = pathOf(two.slices, two.eyes, 1);
  const way = (p, i) => [p.at[i * 3] - EYE[0], p.at[i * 3 + 1] - EYE[1], p.at[i * 3 + 2] - EYE[2]].map((v, _, a) => v / Math.hypot(...a)), begins = angle(way(laid, 0), aim(gaze(64)));
  check(two.on === true && begins < 6 && angle(way(back, 0), aim(gaze(64))) > 10 && angle(way(laid, 8), way(end, end.n - 4)) > 2, 'song: painted without a rest, the star of the next part lies where the eye is', [two.on, begins, angle(way(back, 0), aim(gaze(64)))]);
  const apart = strokesOf({ ...live, eyes: live.eyes.map((e, k) => (k < 64 ? e : [...e, 10, 0, 0])) })[1].on, jump = strokesOf({ ...live, eyes: live.eyes.map((e, k) => (k < 64 ? e : facing(k * 1.6 + 30, 0))) })[1].on, rest = strokesOf({ ...live, slices: made(live.slices.map((s, k) => (k > 55 && k < 64 ? quiet() : s))) })[1].on;
  check(!apart && !jump && !rest, 'song: but one that is painted elsewhere, or after a rest, sets out as ever', [apart, jump, rest]);
  const again = pathOf(two.slices, two.eyes, 1, { on: true }).lay(two.slices, two.eyes, { on: false });
  check(again.n === back.n && back.at.slice(0, back.n * 3).every((v, i) => v === again.at[i]), 'song: a path that is laid again after a rest is laid anew');
  const keyed = partsOf(two, levelsOf(live.slices), {}), plain = partsOf({ ...two, on: false }, levelsOf(live.slices), {});
  check(keyed.length === plain.length && keyed.every((p, i) => p.key !== plain[i].key), 'song: a part that is laid otherwise is another shape');
  // struck again: a note that is the same as before is a medallion of its own
  check(symbolsOf(two, levelsOf(live.slices)).filter((o) => o.kind === 'medal').length === 16, 'song: a note that is struck again is a symbol again', symbolsOf(two, levelsOf(live.slices)).map((o) => o.kind[0]).join(''));

  // kept, and as a link
  const marks = (p) => p.slices.map((s) => (s.again ? 'a' : '') + (s.opens ? 'o' : '') + (s.beat ? 'b' : '') || '.').join(' '), p = { slices: long, eyes, looks: long.map((_, k) => (k < 640 ? 0 : 2)) };
  const link = unpackPainting(packPainting(p)), kept = unpackPainting(packPainting(p, { whole: true, night: true, disco: true, thread: false }));
  check(link && !link.disco && !link.night && link.slices.length === MOST && marks(link) === marks({ slices: long.slice(0, MOST) }) && strokesOf(link).length === 15, 'link: a song keeps its parts, its beat and what is struck again, for two minutes', link && [link.slices.length, strokesOf(link).length]);
  check(kept && kept.slices.length === 1920 && marks(kept) === marks(p) && same(strokesOf(kept).map((s) => [s.from, s.to, s.look, s.stand]), strokes.map((s) => [s.from, s.to, s.from < 640 ? 0 : 2, s.stand])) && same(kept.eyes, eyes) && kept.night && kept.disco && !kept.thread, 'kept: all of a long one, as it is', kept && kept.slices.length);
  const ten = packPainting({ slices: song(LONGEST), eyes: wander(song(LONGEST)), looks: times(LONGEST, () => 1) }, { whole: true });
  check(ten.length < 60000 && unpackPainting(ten).slices.length === LONGEST && unpackPainting(ten.slice(0, ten.length >> 1)) === null, 'kept: ten minutes fit', ten.length);
  check(takeBack(p).slices.length === 29 * 64 && takeBack(takeBack(p)).slices.length === 28 * 64, 'song: undo takes back one part at a time');
}

// ---- a painting as a link
{
  const seenOf = (p) => { const levels = levelsOf(p.slices); return p.slices.map((s, k) => (s.kind === 'quiet' ? '.' : s.kind === 'noise' ? `x${s.sign}${levels[k]}` : `${s.note}${levels[k]}${s.bright}${(s.also || []).join('+')}`)).join(' '); };
  const eyesSeen = (p) => strokesOf(p).map((s) => s.eyes), looksSeen = (p) => strokesOf(p).map((s) => s.look);
  let wrong = 0, most = 0, walked = 0;
  for (let n = 0; n < 150; n++) {
    const list = [];
    for (let k = 1 + pick(4); k > 0; k--) list.push(...tune(1 + pick(60), { chords: n % 3 ? 0 : 0.3, noises: 0.15, rests: 0.3 }), ...times(PHRASE_GAP + pick(7), quiet));
    while (list.length && list[list.length - 1].kind === 'quiet') list.pop();
    const slices = made(list), gaze = Object.values(GAZES)[n % 6], p = { slices, eyes: slices.map((_, k) => (n % 5 ? facing(...gaze(k / 8)) : [pick(STEPS), pick(361) - 180])), looks: slices.map(() => 0) };
    for (const s of strokesOf(p)) { const look = pick(3), place = n % 4 && pick(3) ? times(3, () => pick(2 * ROAM + 1) - ROAM) : [0, 0, 0]; for (let k = s.from; k < s.to; k++) { p.looks[k] = look; if (place.some((v) => v)) p.eyes[k] = [...p.eyes[k], ...place]; } }
    walked += strokesOf(p).some((s) => s.stand.some((v) => v));
    const text = packPainting(p), back = unpackPainting(text);
    if (!back || !/^[\w-]+$/.test(text) || seenOf(back) !== seenOf(p) || !same(eyesSeen(back), eyesSeen(p)) || !same(looksSeen(back), looksSeen(p)) || packPainting(back) !== text) wrong++;
    most = Math.max(most, text.length / slices.length);
  }
  check(wrong === 0 && walked > 80 && walked < 120, 'link: the notes, where each was laid and from where, and the pattern of each stroke come back as they were', [wrong, walked]);
  const full = paint(tune(960, { chords: 0.3, noises: 0.1 }), GAZES['turning fast']), letters = packPainting(full).length;
  check(letters < 7000 && unpackPainting(packPainting(full)).slices.length === 960, 'link: two minutes fit into a link', letters);
  // the same shapes on the other side
  const p = paint(tune(40, { chords: 0.2 })), there = unpackPainting(packPainting(p));
  check(same(parts(p).map((one) => one.key), parts(there).map((one) => one.key)), 'link: the painting has the same shapes where it is opened');
  // a link made on 22 December 2026 opens for good
  const old = { slices: made([note(57), note(57, { db: -26 }), quiet(), note(60, { also: [64, 67], bright: 2 }), ...times(6, quiet), noise(2), note(64, { db: -32, bright: 0 })]), eyes: [[0, 0], [5, 1], [9, 2], [40, -30], ...times(6, () => [0, 0]), [700, 90], [3, 95]], looks: [0, 0, 0, 0, ...times(6, () => 0), 2, 2] };
  const kept = unpackPainting(OLD_LINK);
  check(packPainting(old) === OLD_LINK && kept && seenOf(kept) === seenOf(old) && same(eyesSeen(kept), eyesSeen(old)) && same(looksSeen(kept), [0, 2]), 'link: one made earlier still opens', packPainting(old));
  // without the black thread: the link says so, and one that has it is written as before
  const bare = packPainting(old, { thread: false }), opened2 = unpackPainting(bare);
  check(kept.thread === true && opened2 && opened2.thread === false && seenOf(opened2) === seenOf(old) && same(eyesSeen(opened2), eyesSeen(old)) && packPainting(opened2, { thread: opened2.thread }) === bare && bare.length <= OLD_LINK.length + 1, 'link: a painting without the thread opens without it', bare);
  // painted from two places, without the thread or with it
  const apart = { ...old, eyes: old.eyes.map((e, k) => (k < 10 ? e : [...e, 12, 0, -255])) }, both = [true, false].map((thread) => unpackPainting(packPainting(apart, { thread })));
  check(both.every((p, i) => p && p.thread === !i && same(eyesSeen(p), eyesSeen(apart)) && same(strokesOf(p).map((s) => s.stand), [[0, 0, 0], [12, 0, -255]])) && packPainting(apart).length <= OLD_LINK.length + 7, 'link: a painting made from two places opens as one, with the thread or without', packPainting(apart));
  // seen by night, with and without the rest
  const nights = [[{ night: true }, old], [{ night: true, thread: false }, apart], [{}, apart], [{}, old]].map(([how, p]) => [how, unpackPainting(packPainting(p, how))]);
  check(nights.every(([how, p]) => p && p.night === !!how.night && p.thread === (how.thread !== false)) && kept.night === false && packPainting(old, { night: true }).length <= OLD_LINK.length + 1, 'link: a painting that is seen by night opens by night, and one made earlier by day', nights.map(([, p]) => p && [p.night, p.thread]));
  // seen in the disco, in the room and by night
  const discos = [[{ disco: true }, old], [{ disco: true, night: true }, old], [{ disco: true, night: true, thread: false }, apart], [{ night: true }, apart]].map(([how, p]) => [how, p, unpackPainting(packPainting(p, how))]);
  check(discos.every(([how, p, got]) => got && got.disco === !!how.disco && got.night === !!how.night && got.thread === (how.thread !== false) && seenOf(got) === seenOf(p) && same(eyesSeen(got), eyesSeen(p))) && kept.disco === false && packPainting(old, { disco: true }).length <= OLD_LINK.length + 1, 'link: a painting that is seen in the disco opens there, and one made earlier does not', discos.map(([, , got]) => got && [got.disco, got.night, got.thread]));
  check(['U', 'MQ', 'MU', 'MY'].every((head) => unpackPainting(head + OLD_LINK.slice(head.length)) === null), 'link: one that asks for what is not known yet opens nothing');
  // what is not a painting
  let opened = 0, threw = 0;
  const good = packPainting(p);
  for (const text of ['', 'E', 'EA', '!!!', good.slice(0, good.length >> 1), good + '*', 'A'.repeat(61000), null, undefined, 7]) { try { if (unpackPainting(text)) opened++; } catch { threw++; } }
  check(opened === 0 && threw === 0, 'link: one that is cut short or is none opens nothing, and breaks nothing', [opened, threw]);
  for (let n = 0; n < 3000; n++) { const text = (n % 3 ? 'E' : ['IA', 'IQ', 'JA', 'JQ', 'KA', 'KQ', 'LA', 'LQ', 'ME', 'Mk', 'NE', 'OE', 'Pk', 'MI', 'NM', 'QA', 'QI', 'TM'][pick(18)]) + times(pick(60), () => ALPHABET[pick(62)] || 'a').join(''); try { const got = unpackPainting(text); if (got) { const list = parts(got); if (list.some((one) => one.build().at.some((v) => !Number.isFinite(v)))) threw++; } } catch { threw++; } }
  check(threw === 0, 'link: whatever letters it holds, it opens as a painting that can be drawn, or not at all', threw);
}

// ---- 3D files
{
  const p = paint(made([...tune(30, { chords: 0.3, noises: 0.2 }), ...times(6, quiet), ...tune(12)])), shapes = parts(p).map((one) => one.build()), [across, high, deep] = sizeOf(shapes), bytes = glbOf(shapes), v = new DataView(bytes.buffer);
  const long = v.getUint32(12, true), json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + long))), start = 28 + long;
  check(v.getUint32(0, true) === 0x46546c67 && v.getUint32(4, true) === 2 && v.getUint32(8, true) === bytes.length && v.getUint32(16, true) === 0x4e4f534a && v.getUint32(24 + long, true) === 0x004e4942 && v.getUint32(20 + long, true) === json.buffers[0].byteLength && start + json.buffers[0].byteLength === bytes.length && long % 4 === 0, 'glb: the file is put together as glTF 2.0 says');
  let triangles = 0, wrong = 0;
  const box = [[9, 9, 9], [-9, -9, -9]];
  for (const { attributes, indices, material } of json.meshes[0].primitives) {
    const a = json.accessors[attributes.POSITION], i = json.accessors[indices], at = start + json.bufferViews[a.bufferView].byteOffset, then = start + json.bufferViews[i.bufferView].byteOffset, low = [9, 9, 9], top = [-9, -9, -9];
    triangles += i.count / 3;
    for (let k = 0; k < a.count; k++) for (let q = 0; q < 3; q++) { const x = v.getFloat32(at + k * 12 + q * 4, true); low[q] = Math.min(low[q], x); top[q] = Math.max(top[q], x); }
    for (let k = 0; k < i.count; k++) if (v.getUint32(then + k * 4, true) >= a.count) wrong++;
    if (!same(low, a.min) || !same(top, a.max) || !json.materials[material]) wrong++;
    for (let q = 0; q < 3; q++) { box[0][q] = Math.min(box[0][q], low[q]); box[1][q] = Math.max(box[1][q], top[q]); }
  }
  check(wrong === 0 && triangles === shapes.reduce((n, s) => n + s.faces.length / 3, 0), 'glb: every triangle is in it, with its corners and its bounds', [wrong, triangles]);
  check(Math.abs(box[0][1]) < 1e-6 && Math.abs(box[0][0] + box[1][0]) < 1e-5 && Math.abs(box[0][2] + box[1][2]) < 1e-5 && Math.abs(box[1][1] - high) < 1e-5 && Math.abs(box[1][0] - box[0][0] - across) < 1e-5 && Math.abs(box[1][2] - box[0][2] - deep) < 1e-5, 'glb: it stands on the ground, in the middle, as large as it was painted', box);
  check(json.materials.length === new Set(shapes.flatMap((s) => [...s.ink].map((i) => i & 7))).size && json.materials.every((m) => m.pbrMetallicRoughness.baseColorFactor.every((c) => c >= 0 && c <= 1)), 'glb: a material for each ink', json.materials.map((m) => m.name));
  const casts = parts(p).map((one) => one.cast()), stl = stlOf(casts), w = new DataView(stl.buffer), many = casts.reduce((n, s) => n + s.faces.length / 3, 0);
  let low = 1e9, top = -1e9, turned = 0;
  for (let t = 0; t < many; t++) { const n = [0, 4, 8].map((o) => w.getFloat32(84 + t * 50 + o, true)); if (Math.abs(Math.hypot(...n) - 1) > 1e-4) turned++; for (let c = 0; c < 3; c++) { const z = w.getFloat32(84 + t * 50 + 12 + c * 12 + 8, true); low = Math.min(low, z); top = Math.max(top, z); } }
  check(w.getUint32(80, true) === many && stl.length === 84 + many * 50 && !new TextDecoder().decode(stl.subarray(0, 5)).startsWith('solid') && turned === 0, 'stl: as many triangles as it says, each with a direction', [many, turned]);
  check(Math.abs(low) < 1e-3 && Math.abs(top - sizeOf(casts)[1] / STITCH) < 1e-2, 'stl: it stands upright on the plate, a millimetre for each stitch', [low, top]);
  // the zip: read back the way an unzipper does, from its end
  const data = new TextEncoder().encode('123456789'), zip = zipOf('a painting.glb', data), z = new DataView(zip.buffer), end = zip.length - 22, central = z.getUint32(end + 16, true), at = z.getUint32(central + 42, true), body = at + 30 + z.getUint16(at + 26, true) + z.getUint16(at + 28, true);
  check(z.getUint32(end, true) === 0x06054b50 && z.getUint16(end + 10, true) === 1 && z.getUint32(central, true) === 0x02014b50 && central + z.getUint32(end + 12, true) === end && z.getUint32(at, true) === 0x04034b50 && z.getUint32(central + 16, true) === 0xcbf43926 && z.getUint32(at + 14, true) === 0xcbf43926 && z.getUint16(central + 10, true) === 0
    && new TextDecoder().decode(zip.subarray(central + 46, central + 46 + z.getUint16(central + 28, true))) === 'a painting.glb' && new TextDecoder().decode(zip.subarray(body, body + z.getUint32(central + 24, true))) === '123456789', 'zip: the file inside comes back as it was');
}

// ---- a sound that nobody has painted
{
  const heard = tune(30, { rests: 0 }), some = made([quiet(), quiet(), ...heard, ...times(20, quiet)]), sung = laidAround(some, { look: 1 }), song = laidAround(some, { song: true }), full = tune(LONGEST + 40);
  check(sung.slices.length === 30 && sung.slices.every((s, k) => s.index === k && s.note === heard[k].note) && sung.looks.every((n) => n === 1) && sung.eyes.join() === wander(sung.slices).join(), 'laid around: from the first thing that is heard to the last, in one look', sung.slices.length);
  check(song.slices.length === 30 + REST && song.slices.at(-1).kind === 'quiet' && laidAround(some.slice(0, 33), { song: true }).slices.length === 31, 'laid around: a rest belongs to a recording, if there is one', song.slices.length);
  check(laidAround(made(times(5, quiet))).slices.length === 0 && laidAround([]).slices.length === 0 && laidAround(full, { song: true }).slices.length === LONGEST, 'laid around: silence is nothing, and there is an end to it');
}
{ // the way upwards
  const p = laidAround(tune(400, { rests: 0.05, chords: 0.5 }), { way: climb }), on = p.slices.map((s, k) => k).filter((k) => p.slices[k].kind !== 'quiet'), up = on.map((k) => p.eyes[k][1] / 2), turned = on.slice(1).map((k, i) => { const d = p.eyes[k][0] - p.eyes[on[i]][0]; return (d + STEPS) % STEPS / 2; });
  check(up[0] > -38.6 && up[0] < -36 && up.at(-1) < 72 && up.at(-1) > 60 && up.every((v, i) => !i || v >= up[i - 1] - 0.5) && turned.every((d) => d < 60) && p.eyes.every((e) => e.length === 2), 'upwards: it rises from its first note to its last, and goes to the right all the time, around one place', [up[0], up.at(-1), Math.max(...turned)]);
  let round = 0; const heights = [0]; turned.forEach((d, i) => { round += d; if (Math.floor(round / 360) >= heights.length) heights.push(Math.sin(up[i + 1] / deg)); }); heights[0] = Math.sin(up[0] / deg);
  const rises = heights.slice(1).map((h, i) => Math.asin(h) * deg - Math.asin(heights[i]) * deg);
  check(rises.length >= 3 && Math.max(...rises) - Math.min(...rises) < 1.2, 'upwards: each round lies as much above the one before', rises);
}
{ // the example: a song in five strokes, in all three patterns, on a beat that the disco finds, and a painting like any other
  const { painting: p, slices } = example(), strokes = strokesOf(p), beat = beatOf(p.slices), back = unpackPainting(packPainting(p, { night: true, disco: true })), levels = levelsOf(p.slices), { tape } = slices[0];
  check(strokes.map((s) => SOLIDS[s.look]).join() === 'ornaments,stitches,ribbon,stitches,ornaments' && strokes.map((s) => s.from).join() === '0,80,160,240,320' && p.eyes.length === p.slices.length && p.looks.length === p.slices.length && p.slices.every((s, k) => s.index === k), 'example: five strokes, a new one every eight bars, in all three patterns', strokes.map((s) => [s.look, s.from]));
  check(beat && beat.bpm === 96 && beat.period === 5 && beat.steady > 0.95 && roundOf(p.slices, 5) % 5 === 0 && tape.beats.length === 75 && tape.beats.every((t, k) => Math.abs(t - 0.151 - k * 0.625) < 0.04) && tape.beats.every((t) => slices[Math.floor(t / 0.125)].beat), 'example: it keeps time, 96 beats a minute, on its tape and in its slices', [beat, tape.beats.length]);
  // the four notes that go through all of it, in the first four bars: a bar is ten slices
  const bars = times(4, (b) => p.slices.slice(b * 10, b * 10 + 10).map((s) => s.note % 12));
  check(bars.every((bar) => [0, 1, 2].every((k) => bar[k] === 3) && bar[3] === 2 && bar[4] === 2 && bar[5] === 3 && [7, 8, 9].every((k) => bar[k] === 0)), 'example: its four notes stand in the same places in every bar', bars);
  check(new Set(p.slices.filter((s) => s.kind === 'note').flatMap((s) => noteColours(s.note))).size === 4 && [1, 2, 3].every((n) => levels.includes(n)) && p.slices.some((s) => s.also) && p.slices.every((s) => s.kind !== 'noise'), 'example: all four colours are in it, several degrees of loudness, and chords');
  check(back && back.night && back.disco && back.eyes.every((e, k) => p.slices[k].kind === 'quiet' || e.join() === p.eyes[k].join()) && strokesOf(back).map((s) => s.look).join() === '2,1,0,1,2' && !taped(back.slices), 'example: it goes into a link like any painting');
  // it lies on a tape that is not there yet, and is found again by its number
  check(slices.every((s, k) => s.tape === tape && s.cue === k) && p.slices[0].cue === 1 && tape.asleep && tape.count === slices.length && tape.name === NAME && tape.url.endsWith('/site/shchedryk.mp3') && ABOUT.includes(NAME) && !tape.voice, 'example: all of it is on one tape, which is fetched when it is played', [tape.count, tape.url]);
  const kept = JSON.parse(JSON.stringify(cuesOf(p.slices.slice(80, 100)))), again = onTapes(unpackPainting(packPainting({ slices: p.slices.slice(80, 100), eyes: p.eyes.slice(80, 100), looks: p.looks.slice(80, 100) })).slices, kept.songs.map((one) => tapeOfExample(one.id)), kept.cues);
  check(tapeOfExample('another') === null && again.every((s, k) => s.tape === tape && s.cue === 81 + k) && example().slices === slices && await tape.told === slices, 'example: what was painted with it finds its tape again', kept);
}

console.log(fails ? `space: ${fails} FAILED` : 'space: all passed');
process.exit(fails ? 1 : 0);
