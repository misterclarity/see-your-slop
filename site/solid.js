// The three looks of the 3D painting. Each puts the patterns of a stroke on its path (brush.js), as blocks: a stitch
// of the flat drawing becomes a small block in one of the same six inks.
//
//   ribbon      a woven band that bends with the path. The sounds lie on paper between black edges, on the trellis
//               ground of the flat woven look, with teeth along both sides. The louder, the wider it opens.
//   stitches    the medallions and beads of the flat drawing on a string, with blocks that stand out towards the eye.
//   ornaments   solids that show a medallion from every side: the tile of the note on the six faces of a hollow cube,
//               the ring as a cage around it, the points on its corners.
//
// The parts mean what they mean in the flat drawing: the middle is the note, its colours the note's name, the ring
// how loud, the points how bright, beads how long, small tiles the other notes of a chord, a dash the beat, and a
// star opens each stroke. New in 3D: the blocks stand out further the louder the sound.
//
// The cloth and the blocks serve programs as well: strand.js puts code on paths of its own and sews it with these.
//
// Nothing here knows of A-Frame. A stroke becomes a list of parts, a second of sound each, and a part can build its
// shape as plain arrays: stage.js shows them, model.js writes them to a file.

import { RELIEF, RIBBON_HALF as HALF, RIBBON_NONE as NONE, RIBBON_ROWS as ROWS, SLOT, STAND, beadTile, eventsOf, liftOf, medallion, noteColours, noteOf, noteTile, ribbon, starTile } from "./sound.js";
import { EYE, LEAD, ROOM, STITCH, pathOf } from "./brush.js";

/** The looks, in the order they are offered; a painting keeps the number. */
export const SOLIDS = ["ribbon", "stitches", "ornaments"];
export const TOGETHER = 8;                           // slices in one part

const BLACK = 1;
const GAP = 0.04;                             // the seam round each block, as a share of a stitch

// ------------------------------------------------------------- shapes
/**
 * A shape as it is built: corners, the ink of each corner (its number in the palette, plus eight times a shade from
 * 0 to 15), and three corners for each triangle. Blocks are closed and wound outwards. A flat stitch of cloth is two
 * triangles that are meant to be seen from both sides; `seam` says which corner of the stitch a corner is, from 1 to
 * 4, so that the seams between stitches can be drawn on the cloth. It is 0 for a block.
 *
 * A symbol can be told from what is around it, so that it can turn by itself (disco.js): `slot` says which of the
 * symbols of its slice a corner belongs to (SLOT in sound.js, 0 for none), and `crowd` is the list of them:
 * { slot, kind, name, at, axis, size, flat, round, level, rows }: its middle, what it turns round, how far it reaches in
 * metres, whether it lies on the cloth, whether it is a solid, how loud it is, and its stitches as in the flat drawing. `name` is
 * which of the twelve notes it is, or 12 for none.
 */
export class Shape {
  constructor(corners = 512, triangles = 768) { this.at = new Float32Array(corners * 3); this.ink = new Uint8Array(corners); this.seam = new Uint8Array(corners); this.slot = new Uint8Array(corners); this.faces = new Uint32Array(triangles * 3); this.corners = 0; this.triangles = 0; this.own = 0; this.crowd = []; }
  room(corners, triangles) {
    if ((this.corners + corners) * 3 > this.at.length) { const n = Math.max(this.corners * 2, this.corners + corners); for (const [name, wide] of [["at", 3], ["ink", 1], ["seam", 1], ["slot", 1]]) { const more = new this[name].constructor(n * wide); more.set(this[name]); this[name] = more; } }
    if ((this.triangles + triangles) * 3 > this.faces.length) { const f = new Uint32Array(Math.max(this.faces.length * 2, (this.triangles + triangles) * 3)); f.set(this.faces); this.faces = f; }
  }
  corner(x, y, z, ink, seam = 0) { const c = this.corners++; this.at[c * 3] = x; this.at[c * 3 + 1] = y; this.at[c * 3 + 2] = z; this.ink[c] = ink; this.seam[c] = seam; this.slot[c] = this.own; return c; }
  /** Add a symbol: `one` tells about it, and what `build` adds to the shape belongs to it. */
  symbol(one, build) { this.crowd.push(one); this.own = one.slot; build(); this.own = 0; }
  face(a, b, c, d) { const f = this.faces, t = this.triangles * 3; f[t] = a; f[t + 1] = b; f[t + 2] = c; f[t + 3] = a; f[t + 4] = c; f[t + 5] = d; this.triangles += 2; }
  // Eight corners were just added, the lower four and then the upper four, each going round to the left as seen from above.
  block(first) {
    const a = first;
    this.face(a + 4, a + 5, a + 6, a + 7); this.face(a + 3, a + 2, a + 1, a);
    this.face(a, a + 1, a + 5, a + 4); this.face(a + 1, a + 2, a + 6, a + 5); this.face(a + 2, a + 3, a + 7, a + 6); this.face(a + 3, a, a + 4, a + 7);
  }
  done() { const n = this.corners; return { at: this.at.slice(0, n * 3), ink: this.ink.slice(0, n), seam: this.seam.slice(0, n), slot: this.slot.slice(0, n), faces: this.faces.slice(0, this.triangles * 3), crowd: this.crowd }; }
}
// A shade for a stitch, always the same for the same place: wool is never quite even.
export const shade = (a, b, c = 0) => ((Math.imul(a + 7, 73856093) ^ Math.imul(b + 131, 19349663) ^ Math.imul(c + 17, 83492791)) >>> 9 & 15) << 3;

// ------------------------------------------------------------- what lies where on a stroke
// The pieces of a stroke: { kind, x, w, ... }, x being the stitch of the path it starts at.
function piecesOf(stroke, path, levels, beats) {
  const out = [{ kind: "star", x: LEAD, w: 9, k: 0 }];
  for (const e of eventsOf(stroke.slices, { from: 0, to: stroke.slices.length })) for (let n = 0; n < e.n; n++) {
    const k = e.at + n, x = path.first[k] + path.lead[k], beat = beats.has(stroke.from + k);
    if (e.kind === "quiet") { out.push({ kind: "quiet", x, w: 3, k, beat }); continue; }
    const s = stroke.slices[k], level = levels[stroke.from + k], inks = e.kind === "note" ? noteColours(e.note) : [BLACK, BLACK, BLACK];
    out.push({ kind: n ? "bead" : "medal", x, w: n ? 3 : 9, k, e, s, level, inks, beat });
    if (!n && e.also) out.push({ kind: "chord", x: x + ROOM.medal, w: 5, k, e, s, level, inks, notes: e.also.split(",").map(Number).sort((a, b) => b - a) });
  }
  return out;
}
// The colours of a stroke are those of the first note in it.
const keyOf = (stroke) => { const s = stroke.slices.find((one) => one.kind === "note"); return s ? noteColours(s.note) : [BLACK, BLACK, BLACK]; };

// ------------------------------------------------------------- the ribbon
// What is on it comes from the ribbon of the flat drawing (sound.js), stitch by stitch: which ink, and how far it stands out.
// Where the cloth lies in space. For every place of the path from `from` to `to` there is a line across it with LINES
// points, one between each two rows and one at either edge. A row near the middle goes the way the path goes there.
// The further out a row, the longer the stretch of the path its direction is a mean of: the cloth fans out round a bend
// and lies in even pleats over a ruffle, where it would otherwise fold over itself.
//   spot   the points    up   which way is out of the cloth, one stitch long
//   near, away   how sharply the cloth bends there, towards the eye and away from it: one over the stitches to the middle of the bend
// The cloth has `half` rows on either side of the middle one, and so `lines` points in each line.
export function sheet(path, from, to, half = HALF) {
  const LINES = 2 * half + 2, LOOK = Math.round((half + 0.5) * 0.75);
  const { at, across, out, n } = path, many = (to - from + 1) * LINES, cloth = { from, half, lines: LINES, spot: new Float64Array(many * 3), up: new Float64Array(many * 3), near: new Float64Array(many), away: new Float64Array(many) };
  // running sums of both directions: the mean over any stretch is then one subtraction
  const lo = Math.max(0, from - 1 - LOOK), hi = Math.min(n, to + 1 + LOOK), sums = new Float64Array((hi - lo + 2) * 6);
  for (let i = lo, k = 6; i <= hi; i++) for (let q = 0; q < 6; q++, k++) sums[k] = sums[k - 6] + (q < 3 ? across[i * 3 + q] : out[i * 3 + q - 3]);
  const mean = (i, m, into) => { const a = Math.max(lo, i - m), b = Math.min(hi, i + m), s = (a - lo) * 6, e = (b - lo + 1) * 6; for (let q = 0; q < 6; q++) into[q] = (sums[e + q] - sums[s + q]) / (b - a + 1); };
  const here = new Float64Array(6), beside = new Float64Array(6);
  for (let u = from; u <= to; u++) for (let j = 0; j <= half; j++) {
    const r = j + 0.5, m = Math.round(r * 0.75);
    mean(u, m, here);
    // how much shorter the way to the next place, and from the one before, gets for each stitch to the side and out of the cloth
    let left = 0, right = 0, near = 0, away = 0;
    for (const way of [-1, 1]) {
      if (u + way < 0 || u + way > n) continue;
      mean(u + way, m, beside);
      let x = 0, y = 0, long = 0;
      for (let q = 0; q < 3; q++) { const go = at[(u + way) * 3 + q] - at[u * 3 + q]; x -= (beside[q] - here[q]) * go; y -= (beside[q + 3] - here[q + 3]) * go; long += go * go; }
      x *= STITCH / long; y *= STITCH / long;
      left = Math.max(left, x); right = Math.max(right, -x); near = Math.max(near, y); away = Math.max(away, -y);
    }
    for (const side of [-1, 1]) {
      const bend = side > 0 ? left : right, w = drawnIn(r, bend), free = 1 - w * bend, c = (u - from) * LINES + half + (side > 0 ? 1 + j : -j);
      for (let q = 0; q < 3; q++) { cloth.spot[c * 3 + q] = at[u * 3 + q] + here[q] * w * side * STITCH; cloth.up[c * 3 + q] = here[q + 3] * STITCH; }
      cloth.near[c] = near / free; cloth.away[c] = away / free;         // the closer to the middle of one bend, the less room there is for the other
    }
  }
  return cloth;
}
/** How far from the line something lies on the inside of a bend, when it would lie `far` stitches from it on the flat: as far, but never quite as far as the middle of the bend. */
function drawnIn(far, bend) { const x = far * bend; return x <= 0.5 ? far : (0.9 - 0.16 / (x - 0.1)) / bend; }
// The point `high` stitches above, or below, point `c` of a sheet.
function raised(sheet, c, high, p, k) {
  const { spot, up } = sheet, h = high > 0 ? drawnIn(high, sheet.near[c]) : high < 0 ? -drawnIn(-high, sheet.away[c]) : 0;
  for (let q = 0; q < 3; q++) p[k + q] = spot[c * 3 + q] + up[c * 3 + q] * h;
}
// Whether there is room for a block on the stitch at point `c`: not where rows are squeezed too close for one to be seen, nor on a slope so steep that it would point into the cloth.
const CLOSE = 0.12, STEEPEST = 0.1;
function roomFor({ spot, up, lines: LINES }, c) {
  const a = c * 3, b = (c + LINES) * 3, side = [spot[a + 3] - spot[a], spot[a + 4] - spot[a + 1], spot[a + 5] - spot[a + 2]], next = [spot[b + 3] - spot[b], spot[b + 4] - spot[b + 1], spot[b + 5] - spot[b + 2]];
  const wide = Math.hypot(...side), then = Math.hypot(...next);
  if (wide < CLOSE * STITCH || then < CLOSE * STITCH) return false;
  for (const [k, w, l] of [[a, side, wide], [b, next, then], [a + 3, side, wide], [b + 3, next, then]]) {
    const o = k >= b ? k - LINES * 3 : k, go = [spot[o + LINES * 3] - spot[o], spot[o + LINES * 3 + 1] - spot[o + 1], spot[o + LINES * 3 + 2] - spot[o + 2]], face = cross(go, w);
    if (face[0] * up[k] + face[1] * up[k + 1] + face[2] * up[k + 2] < STEEPEST * Math.hypot(...go) * l * STITCH) return false;
  }
  return true;
}
/** Put the cloth from place `from` to place `to` into a shape, with its blocks: `points` from sheet, `cloth` as ribbon in sound.js makes it. */
export function sew(shape, points, cloth, from, to) {
  const { ink, high, slot } = cloth, { spot, half: HALF, lines: LINES } = points, ROWS = LINES - 1, p = new Float64Array(24);
  for (let u = from; u < to; u++) for (let row = 0; row < ROWS; row++) {
    const c0 = (u - cloth.from) * ROWS + row, i = ink[c0];
    if (i === NONE) continue;
    const h = high[c0], tone = i | shade(u, row - HALF), c = (u - points.from) * LINES + row;      // point c is this row's near side at this place; c + 1 its other side, c + LINES the next place
    shape.own = slot[c0];
    // the cloth itself
    shape.room(12, 14);
    const flat = shape.corners;
    [c, c + LINES, c + LINES + 1, c + 1].forEach((one, m) => shape.corner(spot[one * 3], spot[one * 3 + 1], spot[one * 3 + 2], tone, m + 1));
    shape.face(flat, flat + 1, flat + 2, flat + 3);
    if (!h || !roomFor(points, c)) continue;
    // a block on it, drawn in a little from its neighbours
    const k = shape.corners;
    for (const y of [0, h]) {
      raised(points, c, y, p, 0); raised(points, c + LINES, y, p, 3); raised(points, c + LINES + 1, y, p, 6); raised(points, c + 1, y, p, 9);
      for (const [f, s] of CORNERS) {
        const a = (1 - f) * (1 - s), b = f * (1 - s), d = f * s, e = (1 - f) * s;
        shape.corner(p[0] * a + p[3] * b + p[6] * d + p[9] * e, p[1] * a + p[4] * b + p[7] * d + p[10] * e, p[2] * a + p[5] * b + p[8] * d + p[11] * e, tone);
      }
    }
    shape.block(k);
  }
  shape.own = 0;
}
// Which of the twelve notes a symbol is, or 12 if it has none. With music in the room it shines when that note sounds.
const nameOf = (p, key, slot) => (p.kind === "star" ? noteOf(key) ?? 12 : p.kind === "chord" ? p.notes[slot - SLOT.chord] % 12 : p.e.kind === "note" ? p.e.note % 12 : 12);
// The symbols of a piece of the ribbon, for the disco. Each lies on the cloth, in the middle of one of its stitches, and turns like a record on it.
function onCloth(p, points, key) {
  const { lines: LINES, half: HALF } = points, add = (slot, rows, v) => {
    const c = (p.x + (p.w >> 1) - points.from) * LINES + v + HALF, four = [c, c + 1, c + LINES, c + LINES + 1], mean = (list) => [0, 1, 2].map((q) => four.reduce((sum, one) => sum + list[one * 3 + q], 0) / 4);
    return { slot, kind: p.kind, name: nameOf(p, key, slot), at: mean(points.spot), axis: unit(mean(points.up)), size: p.w / 2 * STITCH, flat: true, round: false, level: p.level ?? 2, rows };
  };
  if (p.kind === "star") return [add(SLOT.star, starTile(key), 0)];
  if (p.kind === "medal") return [add(SLOT.medal, medallion(p.s, p.level, p.e.n === 1), 0)];
  if (p.kind === "chord") return p.notes.map((note, m) => add(SLOT.chord + m, noteTile(note), p.notes.length === 1 ? 0 : m ? -3 : 3));
  return p.kind === "bead" ? [add(SLOT.bead, beadTile(p.level, p.inks[0]), liftOf(p))] : [];
}
const CORNERS = [[GAP, GAP], [1 - GAP, GAP], [1 - GAP, 1 - GAP], [GAP, 1 - GAP]];
// The same for printing: a slab one stitch thick, closed on all sides, with the blocks set into it. `cloth` reaches a stitch further than from and to, where there is more.
export function cast(shape, points, cloth, from, to, last) {
  const { half: HALF, lines: LINES } = points, ROWS = LINES - 1;
  const { ink, high } = cloth, p = new Float64Array(3), has = (u, row) => u >= cloth.from && u < last && row >= 0 && row < ROWS && ink[(u - cloth.from) * ROWS + row] !== NONE;
  const four = (c, deep, tone) => { for (const one of [c, c + LINES, c + LINES + 1, c + 1]) { raised(points, one, deep, p, 0); shape.corner(p[0], p[1], p[2], tone); } };
  for (let u = from; u < to; u++) for (let row = 0; row < ROWS; row++) {
    if (!has(u, row)) continue;
    const c0 = (u - cloth.from) * ROWS + row, tone = ink[c0] | shade(u, row - HALF), h = high[c0], c = (u - points.from) * LINES + row;
    shape.room(16, 24);
    const k = shape.corners;
    four(c, -1, tone); four(c, 0, tone);
    shape.face(k + 4, k + 5, k + 6, k + 7); shape.face(k + 3, k + 2, k + 1, k);
    if (!has(u, row - 1)) shape.face(k, k + 1, k + 5, k + 4);
    if (!has(u + 1, row)) shape.face(k + 1, k + 2, k + 6, k + 5);
    if (!has(u, row + 1)) shape.face(k + 2, k + 3, k + 7, k + 6);
    if (!has(u - 1, row)) shape.face(k + 3, k, k + 4, k + 7);
    if (h < 0.5 || !roomFor(points, c)) continue;
    const b = shape.corners;
    four(c, -0.5, tone); four(c, h, tone);
    shape.block(b);
  }
}

// ------------------------------------------------------------- stitches and ornaments
// A piece that does not bend has a place and three directions of its own: to the right along the path, up, and towards the eye.
export function standAt(path, x) {
  const a = Math.max(0, Math.min(path.n, Math.floor(x))) * 3, b = Math.min(path.n * 3, a + 3), f = x - Math.floor(x), at = [0, 1, 2].map((q) => path.at[a + q] * (1 - f) + path.at[b + q] * f);
  const z = unit([EYE[0] - at[0], EYE[1] - at[1], EYE[2] - at[2]]), w = [path.way[a], path.way[a + 1], path.way[a + 2]], d = w[0] * z[0] + w[1] * z[1] + w[2] * z[2];
  const right = unit([w[0] - z[0] * d, w[1] - z[1] * d, w[2] - z[2] * d]);
  return { at, right, up: cross(z, right), out: z };
}
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const unit = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
// A block in the directions of `f`: its middle and half its size along each, in stitches of `size` metres.
export function block(shape, f, x, y, z, hx, hy, hz, tone, size = STITCH) {
  shape.room(8, 12);
  const k = shape.corners, { at, right, up, out } = f;
  for (const dz of [-hz, hz]) for (const [sx, sy] of SQUARE) {
    const a = (x + sx * hx) * size, b = (y + sy * hy) * size, c = (z + dz) * size;
    shape.corner(at[0] + right[0] * a + up[0] * b + out[0] * c, at[1] + right[1] * a + up[1] * b + out[1] * c, at[2] + right[2] * a + up[2] * b + out[2] * c, tone);
  }
  shape.block(k);
}
const SQUARE = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
// Half the width of a block. For the screen a seam is left round each; for printing they reach into each other a little, so that they are one piece.
export let HALFBLOCK = 0.5 - GAP, printing = false;
export const forPrint = (work) => { HALFBLOCK = 0.51; printing = true; try { return work(); } finally { HALFBLOCK = 0.5 - GAP; printing = false; } };
// The string: one length of it for each stitch of the path between two pieces. In the colour of the sound while it is held, thin and black from one sound to the next.
export function string(shape, path, from, to, ink, thick) {
  const { at, across, out } = path;
  if (printing) thick = Math.max(thick, 0.45);
  for (let u = Math.max(0, from); u < Math.min(to, path.n); u++) {
    shape.room(8, 12);
    const k = shape.corners, a = u * 3, tone = ink | shade(u, 0, 3);
    for (const dz of [-thick, thick]) for (const [f, side] of [[0, -1], [1, -1], [1, 1], [0, 1]]) {
      const n = a + f * 3, w = side * thick * STITCH, h = dz * STITCH;
      shape.corner(at[n] + across[n] * w + out[n] * h, at[n + 1] + across[n + 1] * w + out[n + 1] * h, at[n + 2] + across[n + 2] * w + out[n + 2] * h, tone);
    }
    shape.block(k);
  }
}
// The flat patterns with every stitch a block that stands out.
export function raise(shape, f, rows, high, seed) {
  const cy = (rows.length - 1) / 2;
  rows.forEach((row, y) => { const cx = (row.length - 1) / 2; for (let x = 0; x < row.length; x++) if (row[x]) { const h = high(x, y); block(shape, f, x - cx, cy - y, h / 2, HALFBLOCK, HALFBLOCK, h / 2, row[x] | shade(x, y, seed)); } });
}
export const moved = (f, x, y) => ({ ...f, at: [0, 1, 2].map((q) => f.at[q] + (f.right[q] * x + f.up[q] * y) * STITCH) });
function stitch(shape, path, p, key) {
  const f = turned(standAt(path, p.x + p.w / 2), -0.36, 0.3);
  if (p.beat) for (let dx = -1; dx <= 1; dx++) block(shape, f, dx, -6, 0.5, HALFBLOCK, HALFBLOCK, 0.5, BLACK | shade(dx, 7, p.k));
  if (p.kind === "quiet") return;
  const symbol = (slot, g, rows, high, seed) => shape.symbol({ slot, kind: p.kind, name: nameOf(p, key, slot), at: g.at, axis: g.out, size: p.w / 2 * STITCH, flat: false, round: false, level: p.level ?? 2, rows }, () => raise(shape, g, rows, high, seed));
  if (p.kind === "star") { if (printing) block(shape, f, 0, 0, -0.4, 4.5, 4.5, 0.5, key[0]); symbol(SLOT.star, f, starTile(key), (x, y) => 2.6 - 0.45 * Math.max(Math.abs(x - 4), Math.abs(y - 4)), 1); return; }
  const up = STAND[p.level];
  if (printing && p.kind !== "bead") for (const y of p.kind === "chord" && p.notes.length > 1 ? [3, -3] : [0]) block(shape, moved(f, 0, y), 0, 0, -0.4, p.w / 2, p.w / 2, 0.5, p.inks[0]);      // a plate to hold the blocks
  if (p.kind === "medal") symbol(SLOT.medal, f, medallion(p.s, p.level, p.e.n === 1), (x, y) => RELIEF[Math.max(Math.abs(x - 4), Math.abs(y - 4))] * up, p.k);
  else if (p.kind === "chord") p.notes.forEach((note, m) => symbol(SLOT.chord + m, moved(f, 0, p.notes.length === 1 ? 0 : m ? -3 : 3), noteTile(note), (x, y) => (2 - 0.3 * Math.max(Math.abs(x - 2), Math.abs(y - 2))) * up, note));
  else symbol(SLOT.bead, moved(f, 0, liftOf(p)), beadTile(p.level, p.inks[0]), (x, y) => (x === 1 && y === 1 ? 2 : 1.5) * up, p.k);
}
// Ornaments are a little smaller than their room and turned, so that three of their sides show from where the painter stands.
export const SMALL = 0.8 * STITCH;
export function turned(f, yaw = -0.6, pitch = 0.42) {
  const c = Math.cos(yaw), s = Math.sin(yaw), right = mix(f.right, c, f.out, -s), out = mix(f.right, s, f.out, c), d = Math.cos(pitch), t = Math.sin(pitch);
  return { at: f.at, right, up: mix(f.up, d, out, -t), out: mix(f.up, t, out, d) };
}
const mix = (a, p, b, q) => [a[0] * p + b[0] * q, a[1] * p + b[1] * q, a[2] * p + b[2] * q];
// For printing: what floats is held by a rod from the middle.
export function rod(shape, f, x, y, z, ink, size) {
  const l = Math.hypot(x, y, z);
  if (l < 2) return;
  const add = (a, b, c) => [0, 1, 2].map((q) => f.right[q] * a + f.up[q] * b + f.out[q] * c), out = add(x / l, y / l, z / l), side = unit(cross(Math.abs(out[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], out));
  block(shape, { at: f.at, right: side, up: cross(out, side), out }, 0, 0, l / 2, 0.42, 0.42, l / 2, ink, size);
}
// A cube with a tile on every face. It is hollow: an empty place in the tile says which note it is, as a stitch does,
// so nothing may show behind it. For printing its middle is filled with `core`, which holds the tiles.
export function cube(shape, f, tile, core, size, seed) {
  const far = (tile.length - 1) / 2;
  for (let a = -far; a <= far; a++) for (let b = -far; b <= far; b++) for (let c = -far; c <= far; c++) {
    const d = Math.max(Math.abs(a), Math.abs(b), Math.abs(c));
    const ink = d === far ? (Math.abs(c) === far ? tile[far - b][a + far] : Math.abs(b) === far ? tile[far - c][a + far] : tile[far - b][c + far]) : printing ? core : 0;
    if (ink) block(shape, f, a, b, c, HALFBLOCK, HALFBLOCK, HALFBLOCK, ink | shade(a, b, c + seed), size);
  }
}
function ornament(shape, path, p, key) {
  const g = standAt(path, p.x + p.w / 2), f = turned(g), one = (x, y, z, ink, size = SMALL) => { block(shape, f, x, y, z, HALFBLOCK, HALFBLOCK, HALFBLOCK, ink | shade(x, y, z + p.k), size); if (printing) rod(shape, f, x, y, z, ink, size); };
  const symbol = (slot, h, rows, size, build) => shape.symbol({ slot, kind: p.kind, name: nameOf(p, key, slot), at: h.at, axis: h.up, size: p.w / 2 * size, flat: false, round: true, level: p.level ?? 2, rows }, build);
  if (p.beat) block(shape, g, 0, -7.4, 0, 1.5, 0.45, 0.45, BLACK | shade(0, 7, p.k));
  if (p.kind === "quiet") return;
  if (p.kind === "star") {                         // three stars that cross
    const star = starTile(key);
    symbol(SLOT.star, f, star, SMALL, () => { for (let a = -4; a <= 4; a++) for (let b = -4; b <= 4; b++) { const ink = star[4 - b][a + 4]; if (!ink) continue; one(a, b, 0, ink); if (a) one(0, b, a, ink); if (b && a) one(a, 0, b, ink); } });
    return;
  }
  if (p.kind === "chord") { p.notes.forEach((note, m) => { const h = turned(moved(g, 0, p.notes.length === 1 ? 0 : m ? -3 : 3)), tile = noteTile(note); symbol(SLOT.chord + m, h, tile, SMALL * 0.9, () => cube(shape, h, tile, noteColours(note)[1], SMALL * 0.9, note)); }); return; }
  if (p.kind === "bead") {                         // one block, a cross, a cube with holes in its sides, a whole cube
    const h = { ...f, at: moved(g, 0, liftOf(p)).at }, size = STITCH * 0.92;
    symbol(SLOT.bead, h, beadTile(p.level, p.inks[0]), size, () => {
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) {
        const d = Math.abs(a) + Math.abs(b) + Math.abs(c);
        if (printing && !d) block(shape, h, 0, 0, 0, HALFBLOCK, HALFBLOCK, HALFBLOCK, p.inks[0], size);
        if (p.level === 0 ? d === 0 : p.level === 1 ? d <= 1 : p.level === 2 ? d >= 2 : d >= 1) block(shape, h, a, b, c, HALFBLOCK, HALFBLOCK, HALFBLOCK, p.inks[0] | shade(a, b, c + p.k), size);
      }
    });
    return;
  }
  const m = medallion(p.s, p.level, p.e.n === 1), tile = Array.from({ length: 5 }, (_, y) => m[y + 2].slice(2, 7)), ring = p.e.kind === "note" ? p.inks[1] : BLACK;
  symbol(SLOT.medal, f, m, SMALL, () => {
    cube(shape, f, tile, p.inks[1], SMALL, p.k);
    for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) for (let c = -3; c <= 3; c++) {       // the cage: the edges of a cube of 7. Nothing, a block in the middle of each, every other block, whole
      const edges = (Math.abs(a) === 3) + (Math.abs(b) === 3) + (Math.abs(c) === 3);
      if (edges < 2) continue;
      const along = Math.abs(a) !== 3 ? a : Math.abs(b) !== 3 ? b : Math.abs(c) !== 3 ? c : 3;
      if (p.level >= 3 || (p.level === 2 && along % 2 !== 0) || (p.level === 1 && along === 0)) one(a, b, c, ring);
    }
    if (p.e.kind === "note" && p.s.bright >= 1) for (const s of [-4, 4]) { one(s, 0, 0, p.inks[0]); one(0, s, 0, p.inks[0]); one(0, 0, s, p.inks[0]); }
    if (p.e.kind === "note" && p.s.bright >= 2) for (const a of [-4, 4]) for (const b of [-4, 4]) for (const c of [-4, 4]) one(a, b, c, p.inks[0]);
  });
}

// ------------------------------------------------------------- pointing at something
/**
 * What there is in a stroke to point at: the star that opens it, and the medallion, the chord and the beads of each
 * sound. For each { kind, slice, at, size }: the slice of the whole painting it belongs to, where its middle is, and how
 * far it reaches from there, in metres.
 *   path   the Path of the stroke, if it has been laid already
 */
export function symbolsOf(stroke, levels, path = pathOf(stroke.slices, stroke.eyes, stroke.nth, { on: stroke.on })) {
  const small = SOLIDS[stroke.look] === "ornaments", stand = stroke.stand || [0, 0, 0];
  return piecesOf(stroke, path, levels, new Set()).filter((p) => p.kind !== "quiet").map((p) => {
    const f = standAt(path, p.x + p.w / 2), lift = p.kind === "bead" ? liftOf(p) : 0, out = small ? 0 : p.kind === "bead" ? 0.6 : 1.2;      // blocks stand out from the cloth or the string; an ornament has its middle on it
    const reach = p.kind === "bead" ? 2.2 : p.kind === "chord" ? (p.notes.length > 1 ? 6 : 3.4) : p.kind === "star" ? (small ? 5.2 : 6.4) : p.e.kind === "note" && p.s.bright >= 2 ? 6.4 : 5;
    return { kind: p.kind, slice: stroke.from + p.k, at: [0, 1, 2].map((q) => f.at[q] + (f.up[q] * lift + f.out[q] * out + stand[q]) * STITCH), size: reach * (small ? 1 : 1.1) * STITCH };
  });
}

// ------------------------------------------------------------- a stroke
/**
 * A stroke of a painting (see strokesOf in brush.js) as parts of a second of sound each: [{ nth, from, to, key, build }].
 * `from` and `to` are slices of the whole painting. `key` says all that the part's shape depends on, so a part whose
 * key has not changed need not be built again. build() returns { at, ink, seam, slot, faces, crowd, marks }: see Shape;
 * each of the crowd also has the `slice` of the painting it belongs to, and `marks` says how many triangles there are up
 * to the end of each slice, so that a part can be shown as it grew.
 *   levels   how loud each slice of the painting is, from levelsOf
 *   beats    the slices a beat falls on, as a Set
 *   closed   false while the stroke is still being painted: its end is left open
 *   thread   whether a thin black thread leads from one sound to the next in stitches and ornaments. The string of a sound that is held is always there
 *   path     the Path of the stroke, if it has been laid already
 */
export function partsOf(stroke, levels, { beats = new Set(), closed = true, thread = true, path = pathOf(stroke.slices, stroke.eyes, stroke.nth, { closed, on: stroke.on }) } = {}) {
  const pieces = piecesOf(stroke, path, levels, beats), key = keyOf(stroke), many = stroke.slices.length, look = SOLIDS[stroke.look] || SOLIDS[0], woven = look === "ribbon", parts = [];
  // The path is laid as if the painter had stood at the start. The finished shape is set down where they did.
  const stand = (stroke.stand || []).map((v) => v * STITCH), moved = stand.some((v) => v !== 0), there = (shape) => { if (moved) { for (let i = 0; i < shape.at.length; i++) shape.at[i] += stand[i % 3]; for (const one of shape.crowd) one.at = one.at.map((v, q) => v + stand[q]); } return shape; };
  // all that can be seen of one slice, as a number
  const seen = stroke.slices.map((s, k) => {
    const kind = s.kind === "note" ? 2 : s.kind === "noise" ? 1 : 0, off = kind === 2 ? 12 * Math.log2(s.hz / 440) + 69 - s.note : 0;
    return [kind, kind === 1 ? s.sign : 0, kind === 2 ? s.bright : 0, levels[stroke.from + k] + 1, off > 0.2 ? 1 : off < -0.2 ? 2 : 0, beats.has(stroke.from + k) ? 1 : 0, ...(s.also || [])].reduce((sum, v) => Math.imul(sum ^ v, 16777619), 7);
  });
  const reach = woven ? 5 : 1;                 // how many slices on either side can be seen in a part: the edges of the ribbon run on
  for (let k = 0; k < many; k += TOGETHER) {
    const end = Math.min(many, k + TOGETHER), from = k ? path.first[k] : 0, to = end === many ? path.n : path.first[end], mine = pieces.map((p, i) => [p, i]).filter(([p]) => p.k >= k && p.k < end);
    let sum = path.sums[Math.min(many, end + reach) - 1];
    for (let j = Math.max(0, k - reach); j < Math.min(many, end + reach); j++) sum = Math.imul(sum ^ seen[j], 16777619);
    parts.push({
      nth: stroke.nth, from: stroke.from + k, to: stroke.from + end, key: `${look}${woven || thread ? "" : " unthreaded"}${moved ? ` from ${stroke.stand}` : ""} ${from} ${to} ${many - end < reach ? `${path.n} ${closed}` : ""} ${key} ${sum >>> 0}`,
      build() {
        const shape = new Shape(woven ? (to - from) * 27 * 5 : 2048, woven ? (to - from) * 27 * 4 : 3072), marks = [], cloth = woven ? ribbon(pieces, path.n, key, { from, to, end: closed }) : null, points = woven ? sheet(path, from, to) : null;
        for (let one = k; one < end; one++) {              // a slice at a time, noting how many triangles there are after each
          const had = shape.crowd.length;
          if (cloth) { sew(shape, points, cloth, one ? path.first[one] : 0, one + 1 === many ? path.n : path.first[one + 1]); for (const [p] of mine) if (p.k === one) shape.crowd.push(...onCloth(p, points, key)); }
          else for (const [p, i] of mine) if (p.k === one) {
            (look === "stitches" ? stitch : ornament)(shape, path, p, key);
            const before = pieces[i - 1];
            if (!before) continue;
            const held = p.kind !== "medal" && p.e && before.e === p.e;
            if (held) string(shape, path, before.x + before.w, p.x, p.inks[0], 0.42); else if (thread) string(shape, path, before.x + before.w, p.x, BLACK, 0.16);
            if (p.kind === "quiet" && thread) string(shape, path, p.x, p.x + p.w, BLACK, 0.16);
            if (p.kind === "chord" && p.notes.length > 1) string(shape, path, p.x, p.x + p.w, p.inks[0], 0.42);
          }
          for (const symbol of shape.crowd.slice(had)) symbol.slice = stroke.from + one;
          marks.push(shape.triangles);
        }
        return { ...there(shape.done()), marks };
      },
      /** The same part for a 3D printer: closed solids that reach into each other, so that the stroke is one piece. The thread is in it whether it is shown or not: it holds the pieces together. */
      cast: () => forPrint(() => {
        const shape = new Shape();
        if (woven) { const a = Math.max(0, from - 1), b = Math.min(path.n, to + 1); cast(shape, sheet(path, from, to), ribbon(pieces, path.n, key, { from: a, to: b, end: closed }), from, to, b); return there(shape.done()); }
        for (const [p, i] of mine) {
          (look === "stitches" ? stitch : ornament)(shape, path, p, key);
          const before = pieces[i - 1];
          string(shape, path, before ? before.x + before.w : p.x, p.x + p.w, p.inks ? p.inks[0] : BLACK, 0.45);      // the string runs on through every piece
        }
        return there(shape.done());
      }),
    });
  }
  return parts;
}
