// The brush of the 3D painting: where a sound lands in space.
//
// The painter stands in the middle and looks around. While a sound goes on, each eighth of a second of it is laid
// where they are looking, at a distance that depends on the note. This file works out the path: a line of stitches
// through space, with a place on it for every slice of the sound. solid.js then puts the patterns on it.
//
// The path cannot simply be the line that was looked along. A pattern needs room (a medallion is nine stitches
// wide, a bead three), and an eye may move faster than that or hardly at all. So the brush follows the eye like a
// hand that draws a ribbon:
//
//   turning quickly   the ribbon is stretched: more plain cloth, or string, between the patterns
//   turning slowly    it ruffles: the room that is missing sideways is found in waves towards and away from the painter
//   holding still     it winds round the place that is looked at, a rosette; each round lies a little nearer
//
// Everything here depends only on the slices and on where the eye was at each of them, a slice at a time and never
// on what comes later. So a stroke does not move once it is laid, and a link that holds the two draws it again.
//
// The painter can walk through the space, but not while the brush is down: a stroke is painted from one place. So its
// path is worked out as if that place were the start, and the whole stroke is then set down where the painter stood.

import { eventsOf, phrasesOf } from "./sound.js";

export const STITCH = 0.05;                   // one stitch, in metres
export const FAR = 5;                         // middle C is laid this far from the eye, in metres
export const NEAR = 2.6, FARTHEST = 6.6;      // nothing is laid nearer or further than this
export const EYE = [0, 1.6, 0];               // where the painter's eye is, in metres; the floor is at 0
export const STEPS = 720;                     // the eye's direction is kept in half degrees
export const ROAM = 255;                      // how far the painter can go from the start each way, in stitches: nearly 13 metres

const ROUND = 17;                             // a rosette: how many stitches from its middle to the line the patterns lie on
const PETALS = 5;                             // ruffles in one round of a rosette
const WAVE = 2 * Math.PI * ROUND / PETALS;    // so this is the length of a ruffle along the way, in stitches
const STEEP = 1.9;                            // the steepest a ruffle gets, stitches in depth for one along the way
const TIGHT = 1 / 14;                         // the sharpest turn of the path, in radians a stitch
const LONGEST = 64;                           // the most stitches laid in one slice, however fast the eye goes
const RISE = 0.45;                            // how fast the path gets nearer or further when the note changes, stitches for one along the way
const LAYER = 6;                              // each round of a rosette lies this many stitches nearer than the last, for ROUNDS rounds;
const ROUNDS = 4;                             // the next ones go round the outside
export const LEAD = 4;                        // plain stitches before the star that opens a stroke, and after its last pattern

/** How much room a slice needs on the path, in stitches: a medallion, the small tiles of a chord, a bead or a silence, each with a stitch of space. */
export const ROOM = { star: 12, medal: 10, chord: 6, bead: 4, quiet: 4 };

const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const mix = (a, p, b, q) => [a[0] * p + b[0] * q, a[1] * p + b[1] * q, a[2] * p + b[2] * q];
const unit = (a, or = [1, 0, 0]) => { const l = Math.hypot(a[0], a[1], a[2]); return l > 1e-9 ? [a[0] / l, a[1] / l, a[2] / l] : or; };
const between = (a, b) => { const c = cross(a, b); return Math.atan2(Math.hypot(c[0], c[1], c[2]), dot(a, b)); };      // the angle

// ------------------------------------------------------------- where the eye is
/** A direction as kept with each slice, [yaw, pitch] in half degrees, as a line of length one from the eye. Yaw 0 is straight ahead (-z), and grows to the right. */
export function aim([yaw, pitch]) {
  const y = yaw * Math.PI / 360, p = pitch * Math.PI / 360;
  return [Math.sin(y) * Math.cos(p), Math.sin(p), -Math.cos(y) * Math.cos(p)];
}
/** The other way round: a direction in half degrees, yaw from 0 to 719 and pitch from -180 (straight down) to 180 (straight up). */
export function eyeOf(d) {
  const [x, y, z] = unit(d, [0, 0, -1]);
  const yaw = Math.round(Math.atan2(x, -z) * 360 / Math.PI), pitch = Math.round(Math.asin(clamp(y, -1, 1)) * 360 / Math.PI);
  return [((yaw % STEPS) + STEPS) % STEPS, pitch];
}

/** Where the painter stood, from what is kept with a slice, [yaw, pitch] or [yaw, pitch, x, y, z]: so many stitches to the right of the start, above it, and behind it. */
export const standOf = (eye) => (eye && eye.length > 2 ? eye.slice(2) : [0, 0, 0]);

/** How far away a note is laid, in metres: a stitch nearer for each semitone up. */
export const distanceOf = (note) => clamp(FAR - (note - 60) * STITCH * 1.5, NEAR, FARTHEST);

// ------------------------------------------------------------- the path
/**
 * The path of one stroke. `nth` is the number of the stroke in the painting: each lies a stitch nearer than the one
 * before, so that two that cross do not lie in one plane. lay() puts the slices of the stroke on it, and may be
 * called again when the stroke has grown: only what is new is worked out. Then it has
 *
 *   n        how many stitches long it is
 *   at       the n + 1 places between stitches, [x, y, z, ...] in metres
 *   way      the way it goes at each, level with the sphere around the eye: ruffles are not in it
 *   along, across, out
 *            three directions at each: along the ribbon, across it, and out of it towards the eye. In a turn it is
 *            tilted, so that the outside of the turn comes nearer.
 *   first    for each slice, the stitch it starts at
 *   room     for each slice, how many stitches it was given
 *   lead     for each slice, how many of those lie before its pattern
 *   sums     for each slice, a number that stands for all that the path up to its end depends on
 */
export class Path {
  constructor(nth = 0) { this.nth = nth; this.layer = (nth % 12) * STITCH; this.grow(256); this.clear(); }
  clear() { this.n = -1; this.first = []; this.room = []; this.lead = []; this.sums = []; this.states = []; this.set = null; this.closed = false; }
  grow(places) { for (const [name, each] of [["at", 3], ["way", 3], ["along", 3], ["across", 3], ["out", 3], ["bank", 1]]) { const a = new Float64Array(places * each); if (this[name]) a.set(this[name]); this[name] = a; } }

  /** Lay a stroke. `closed`: it is finished, and a little plain cloth follows its last pattern. `on`: it goes on from the one before with no rest between them (see strokesOf). */
  lay(slices, eyes, { closed = true, on = false } = {}) {
    const many = slices.length, need = roomOf(slices), sung = slices.find((s) => s.kind === "note"), sums = [];
    let sum = on ? 1166136261 : 2166136261;
    for (let k = 0; k < many; k++) { for (const v of [need[k], slices[k].kind === "note" ? slices[k].note : -1, eyes[k][0], eyes[k][1]]) sum = Math.imul(sum ^ v, 16777619); sums.push(sum); }
    // How a stroke sets out depends on its first two slices and on the first note in it. After that nothing depends on what comes later.
    const set = [sums[Math.min(1, many - 1)], many > 1, sung ? sung.note : 60].join();
    let same = 0;
    if (set === this.set) while (same < many && this.sums[same] === sums[same]) same++;
    if (same === many && this.sums.length === many && closed === this.closed) return this;
    const aims = eyes.map(aim), keep = same >= 2;
    let s, from;
    if (keep) { s = { ...this.states[same - 1] }; from = s.n; } else { same = 0; this.clear(); s = this.begin(aims, need, sung ? sung.note : 60, on); from = 0; }
    this.first.length = this.room.length = this.lead.length = this.states.length = same;
    this.sums = sums; this.set = set; this.closed = closed;
    for (let k = same; k < many; k++) { this.slice(s, k, slices[k], aims, need); this.states.push({ ...s }); }
    if (closed) for (let c = 0; c < LEAD; c++) this.stitch(s, 0, 0);
    this.n = s.n;
    this.frames(Math.max(0, from - 1));
    return this;
  }

  // Set out: the way the eye is going. If the eye is still, start beside the place looked at, so that the path can wind round it.
  begin(aims, need, note, on) {
    const s = { n: 0, d: aims[0], h: null, note, base: distanceOf(note) - this.layer, r: 0, ruffle: 0, phase: 0, wound: 0, inner: 0, bank: 0, side: 1, centre: aims[0] };
    s.r = s.base;
    s.set = aims.length > 1 ? between(aims[0], aims[1]) * s.r / STITCH : 0;
    s.pace = s.set; s.wants = need.length > 1 ? (need[0] + need[1]) / 2 : need[0];
    const still = 1 - smooth(0.2, 0.5, s.pace / s.wants), lead = LEAD + ROOM.star;
    s.h = unit(cross(s.d, [0, 1, 0]));                                       // to the right
    if (s.set > 0.5) s.h = unit(mix(aims[1], 1, s.d, -dot(aims[1], s.d)), s.h);
    s.motion = mix(s.h, Math.max(s.set, 1e-3), s.h, 0);                      // how the eye moves, evened out
    // The star and the plain cloth before it come first, so the path starts that much further back: the first sound then lies where the eye was.
    if (still > 0) { const away = cross(s.d, s.h), a = -still * ROUND * STITCH / s.r; s.d = unit(mix(s.d, Math.cos(a), away, Math.sin(a))); s.h = unit(mix(s.h, 1, s.d, -dot(s.h, s.d))); }
    if (still > 0.5) {
      const a = -lead / ROUND, near = dot(s.d, s.centre), from = mix(s.d, 1, s.centre, -near), over = cross(s.centre, from), sign = dot(over, s.h) >= 0 ? 1 : -1;
      s.d = unit(mix(s.centre, near, mix(from, Math.cos(a), over, sign * Math.sin(a)), 1)); s.h = unit(mix(cross(s.centre, s.d), sign, s.d, 0), s.h); s.h = unit(mix(s.h, 1, s.d, -dot(s.h, s.d)));
    } else if (!on) {                                  // where there was no rest, the end of the last stroke lies there: the star is then where the eye was
      const a = -lead * STITCH / s.r, from = s.d; s.d = unit(mix(from, Math.cos(a), s.h, Math.sin(a))); s.h = unit(mix(s.h, Math.cos(a), from, -Math.sin(a))); }
    this.place(s);
    for (let c = 0; c < lead; c++) this.stitch(s, still > 0.5 ? this.steer(s, s.centre, still, ROUND) : 0, 0);
    return s;
  }

  // One slice: work out how far to go and how, then go.
  slice(s, k, one, aims, need) {
    const here = aims[k], before = k ? aims[k - 1] : null;
    if (one.kind === "note") s.note = one.note;
    // how fast the eye goes against how much room the patterns need, both evened out over a few slices
    const moved = before ? between(before, here) * s.r / STITCH : s.set;
    s.pace += (moved - s.pace) * 0.35; s.wants += (need[k] - s.wants) * 0.35;
    if (before) { const by = s.r / STITCH; s.motion = mix(s.motion, 0.65, mix(here, by, before, -by), 0.35); }
    const soon = before ? unit(mix(here, 1.5, before, -0.5)) : here;                                      // half a slice ahead, where the eye will be by the end of it
    const line = unit(mix(s.motion, 1, s.d, -dot(s.motion, s.d)), s.h), ahead = -dot(mix(soon, 1, s.d, -dot(soon, s.d)), line) * s.r / STITCH;      // how far the brush is ahead of the eye
    const winding = Math.max(1 - smooth(0.2, 0.5, s.pace / s.wants), smooth(16, 34, ahead));
    s.centre = winding < 0.5 ? here : unit(mix(s.centre, 0.7, here, 0.3));
    const goal = winding >= 0.5 ? s.centre : soon, round = ROUND + 28 * Math.floor(s.wound / ROUNDS);
    if (winding < 0.5) s.side = dot(cross(s.h, s.d), unit(mix(goal, 1, s.d, -dot(goal, s.d)), s.h)) >= 0 ? -1 : 1;      // the way it would turn is the way it will wind
    const go = ahead > 0 && winding < 0.5 ? 0 : Math.max(0, between(s.d, goal) * s.r / STITCH - winding * round);
    const slack = clamp(go / need[k], 1 / Math.sqrt(1 + STEEP * STEEP / 2), 1), n = go > need[k] ? Math.min(LONGEST, Math.ceil(go)) : need[k];
    const high = Math.sqrt(2 * (1 / (slack * slack) - 1)) * WAVE / (2 * Math.PI);                          // how high the ruffles must be to take up what is over
    this.first.push(s.n); this.room.push(n); this.lead.push((n - need[k]) >> 1);
    for (let c = 0; c < n; c++) {
      s.ruffle += (high - s.ruffle) * 0.07;
      const deep = winding >= 0.5 ? LAYER * (s.wound % ROUNDS) : Math.max(0, s.inner - 0.05), drift = s.n * 0.01 % 48;
      s.inner += clamp(deep - s.inner, -0.05, 0.1);
      const far = clamp(distanceOf(s.note) - this.layer - (s.inner + (drift > 24 ? 48 - drift : drift)) * STITCH, NEAR, FARTHEST);
      s.base += clamp((far - s.base) * 0.2, -RISE * STITCH, RISE * STITCH);
      const along = this.stitch(s, this.steer(s, goal, winding, round), s.ruffle * 2 * Math.PI / WAVE * Math.cos(s.phase), true);
      if (winding >= 0.5) s.wound += along / (2 * Math.PI * round); else s.wound = Math.max(0, s.wound - 0.01);
    }
  }

  // How far to turn, to the left, to follow the eye or to wind round the place it rests on.
  steer(s, goal, winding, round) {
    const { d, h } = s, flat = mix(goal, 1, d, -dot(goal, d)), away = between(d, goal) * s.r / STITCH, to = unit(flat, h), left = cross(h, d);
    // Following: along with the eye, and over to the line it moves on. Being ahead of the eye or behind it is not put
    // right by turning round but by ruffling or stretching. From far behind, it makes straight for the place looked at.
    const go = unit(mix(s.motion, 1, d, -dot(s.motion, d)), h), ahead = dot(to, go) * away, beside = mix(to, away, go, -ahead);
    let want = unit(mix(go, 1, beside, Math.min(0.12, 1.4 / (Math.hypot(beside[0], beside[1], beside[2]) + 1e-6))), h);
    const chase = smooth(10, 26, ahead);
    want = unit(mix(want, 1 - chase, to, chase), h);
    if (winding > 0) {                             // Winding: far from the round it heads in; inside it, out.
      const f = (away * away - round * round) / (away * away + round * round), over = mix(cross(to, d), s.side, d, 0);
      want = unit(mix(want, 1 - winding, mix(to, f, over, Math.sqrt(1 - f * f)), winding), h);
    }
    return Math.atan2(dot(want, left), dot(want, h));
  }

  // One stitch, turning no more sharply than TIGHT. `slope`: how steeply a ruffle rises or falls here. Returns how far it goes along the way.
  stitch(s, turn, slope, moving = false) {
    const along = 1 / Math.sqrt(1 + slope * slope), by = clamp(turn, -TIGHT * along, TIGHT * along), left = cross(s.h, s.d);
    let h = unit(mix(s.h, Math.cos(by), left, Math.sin(by)));
    const a = along * STITCH / s.r, d = unit(mix(s.d, Math.cos(a), h, Math.sin(a)));
    h = unit(mix(h, Math.cos(a), s.d, -Math.sin(a))); h = unit(mix(h, 1, d, -dot(h, d)));
    s.d = d; s.h = h;
    if (moving) { s.phase += 2 * Math.PI * along / WAVE; s.r = s.base + s.ruffle * STITCH * Math.sin(s.phase); }
    s.bank += (clamp(by / along / TIGHT, -1, 1) * 0.6 - s.bank) * 0.08;
    s.n++;
    this.place(s);
    return along;
  }
  place({ n, d, h, r, bank }) {
    if (n * 3 + 3 > this.at.length) this.grow(this.at.length / 3 * 2);
    for (let q = 0; q < 3; q++) { this.at[n * 3 + q] = EYE[q] + d[q] * r; this.way[n * 3 + q] = h[q]; }
    this.bank[n] = bank;
  }
  // The three directions at every place from `from` on. Each is taken from the places on either side of it.
  frames(from) {
    const { n, at, way } = this;
    for (let i = from; i <= n; i++) {
      const a = Math.max(0, i - 1) * 3, b = Math.min(n, i + 1) * 3, j = i * 3;
      const t = unit([at[b] - at[a], at[b + 1] - at[a + 1], at[b + 2] - at[a + 2]], [way[j], way[j + 1], way[j + 2]]);
      const eye = unit([EYE[0] - at[j], EYE[1] - at[j + 1], EYE[2] - at[j + 2]]), flat = unit(cross(eye, t), [0, 1, 0]), lift = cross(t, flat);
      const up = mix(flat, Math.cos(this.bank[i]), lift, Math.sin(this.bank[i])), z = cross(t, up);
      for (let q = 0; q < 3; q++) { this.along[j + q] = t[q]; this.across[j + q] = up[q]; this.out[j + q] = z[q]; }
    }
  }
}

/** The path of a whole stroke, laid at once. */
export const pathOf = (slices, eyes, nth = 0, how = {}) => new Path(nth).lay(slices, eyes, how);

/** The room each slice of a stroke needs. The star that opens the stroke is counted apart. */
export function roomOf(slices) {
  const need = new Array(slices.length);
  for (const e of eventsOf(slices, { from: 0, to: slices.length })) for (let k = 0; k < e.n; k++) need[e.at + k] = e.kind === "quiet" ? ROOM.quiet : k ? ROOM.bead : ROOM.medal + (e.also ? ROOM.chord : 0);
  return need;
}

/**
 * The strokes of a painting: its phrases, each with its own slices, the eye at each of them, the look it was painted in, and where the painter stood.
 * `on`: it begins where the one before it ended, with no rest and no step to the side between them, as a new part of a song
 * does that somebody paints with.
 */
export function strokesOf({ slices, eyes, looks }) {
  const goesOn = (k) => k > 0 && slices[k - 1].kind !== "quiet" && String(standOf(eyes[k - 1])) === String(standOf(eyes[k])) && between(aim(eyes[k - 1]), aim(eyes[k])) * FAR / STITCH < LEAD * 2 + ROOM.star;
  return phrasesOf(slices).map(({ from, to }, nth) => ({ from, to, nth, look: looks[from] || 0, stand: standOf(eyes[from]), on: goesOn(from), slices: slices.slice(from, to), eyes: eyes.slice(from, to) }));
}

// So far the eye goes on, in radians, while such a sound is laid: for the star that opens a phrase, and for what needs so many stitches.
const SET_OUT = (ROOM.star + 2 * LEAD + 8) * STITCH / FAR, farOf = (room) => room * 0.82 * STITCH / FAR;
/**
 * Where the eye might have been, for a sound that was not painted: a drawing made flat, a sound file, or one opened from a
 * link. It goes round the painter in a gentle wave, just fast enough for a few ruffles, with its middle straight
 * ahead; a longer one goes round again lower down, then higher up. After five times round it is full there. A song that is
 * longer still goes on around a place next to that one, and then around the next: whoever listens is taken along (see
 * PLACES). There it begins with a phrase, since a phrase is painted from one place.
 */
export function wander(slices) {
  const eyes = slices.map(() => [0, 0]), rows = [0, -46, 46, -92, 92], steps = [], round = 2 * Math.PI, full = round * rows.length;      // half degrees
  let whole = 0, place = 0;
  for (const { from, to } of phrasesOf(slices)) {
    const need = roomOf(slices.slice(from, to)).map(farOf), long = need.reduce((sum, n) => sum + n, 0);
    if (whole > full * 0.6 && whole + SET_OUT + long > full * 1.02) { place++; whole = 0; }
    whole += SET_OUT;
    for (let k = from; k < to; k++) { steps.push([k, whole, place]); whole += need[k - from]; }
  }
  let yaw = -Math.min(place ? round : whole, round) / 2, turn = 0, there = 0;
  for (const [k, t, place] of steps) {
    if (place !== there) { there = place; turn = 0; }
    const lap = Math.floor(t / round), pitch = rows[lap % rows.length] + (rows[(lap + 1) % rows.length] - rows[lap % rows.length]) * smooth(0.85, 1, t / round % 1) + 14 * Math.sin(t * 2.6), stand = PLACES[place % PLACES.length];
    yaw += (t - turn) / Math.max(0.5, Math.cos(pitch * Math.PI / 360));           // higher up and lower down, once round is not as far
    turn = t;
    eyes[k] = place ? [...eyeOf(aim([yaw * 360 / Math.PI, pitch])), stand[0] * ROAM, 0, stand[1] * ROAM] : eyeOf(aim([yaw * 360 / Math.PI, pitch]));
  }
  return eyes;
}
/**
 * Another way, for one that is not long: a line that winds upwards round the painter, from so many degrees below the eye to so
 * many above, in rings that are narrower at the bottom and at the top. From outside it then looks like a bauble for a Christmas tree.
 */
export function climb(slices, { low = -38, high = 72 } = {}) {
  const eyes = slices.map(() => [0, 0]), steps = [], [a, b] = [low, high].map((d) => Math.sin(d * Math.PI / 180));
  let all = 0;
  for (const { from, to } of phrasesOf(slices)) { all += SET_OUT; roomOf(slices.slice(from, to)).forEach((n, i) => { steps.push([from + i, all]); all += farOf(n); }); }
  for (const [k, t] of steps) { const up = Math.asin(a + (b - a) * t / all); eyes[k] = eyeOf(aim([(up - low * Math.PI / 180) * all / (b - a) * 360 / Math.PI, up * 360 / Math.PI])); }      // it rises as much in each round, and higher up a round is shorter
  return eyes;
}
// Where a long song goes on: the nine places of a square, each next to the last, beginning in the middle and going ahead. [to the right, behind], in steps of as far as one can go.
const PLACES = [[0, 0], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1]];
