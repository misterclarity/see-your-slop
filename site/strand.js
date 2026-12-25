// Code in 3D: a program as a garland that hangs in the air around whoever looks at it.
//
// It is the flat drawing taken off the page. Every function is a strand that opens with its star, and its statements
// follow in the order they are read, each with the motif it has on paper. The strands hang one after the other from left
// to right. A long program goes round more than once, each round below the last, like a staircase.
//
//   a loop        is a wreath: a ring that stands on the strand above the sign of the loop. What the loop does over and
//                 over goes round in it, clockwise from the bottom. A loop inside it is a smaller wreath on the outside
//                 of the first. A loop too long for a ring stays in line, like the other blocks
//   other blocks  come nearer to the eye, and further with every block inside a block
//   frames        as on paper: red round a loop, black round a branch, green round try and with, orange round a function
//                 inside another. On a ribbon they are lines along it, in stitches and ornaments the string has their colour
//   how much there is in a statement   is how far its stitches stand out
//   repeated code lies on black; the methods of a class have the ground of the ribbon in its colours
//
// What is laid here is sewn with the cloth and the blocks of solid.js, in the same three patterns as a painting. A sign
// has a number, which stands where a painting has the number of a slice: so the disco, the night and a tap on the stage
// need not know which of the two they are dealing with. Nothing here knows of A-Frame.
//
// A sign can be opened: unfold.js then hangs up its statement, character by character, as lines like the ones here. For
// those there are two more kinds of pieces: a "tile", and what lies "under" it.

import { EYE, LEAD, Path, STITCH } from "./brush.js";
import { MAX_SLICES, RELIEF, RIBBON_NONE as NONE, SLOT, STAND, TEETH, ground, noteOf, starTile } from "./sound.js";
import { HALFBLOCK, SMALL, SOLIDS, Shape, block, cast, cube, forPrint, moved, printing, raise, rod, sew, shade, sheet, standAt, string, turned, unit } from "./solid.js";
import { dashed } from "./inside.js";

const BLACK = 1;
export const MOST_SIGNS = MAX_SLICES;         // no more signs than there are places in the table of the disco (disco.js)
const HALF = 20;                              // rows of cloth on either side of the middle at the widest: signs, four frames, an edge, ground and teeth
const PLAIN = 5, FRAME = 6, WIDEST = 12;      // where the paper ends beside a sign with no frame round it; how far from the middle the innermost frame lies, each further one two rows out; and the outermost there is room for
const SIDE = 3;                               // rows of ground
const ROOM = 2;                               // plain stitches from one sign to the next
const EDGE = 4;                               // stitches for the beginning and for the end of a block that stays in line
const STEP = 5, LAYER = 8;                    // how many stitches nearer a block is than what is around it, and a wreath than what it stands on
const HOLE = 5, LONGEST = 288;                // how wide the hole in the smallest wreath is, from its middle; and how many stitches round the largest is
const WIDER = 1.05, LARGER = 1.12;            // a wreath is nearer to the eye than what it stands on, and so takes this much more room: on a strand, and on another wreath
const PIN = 7;                                // the rim of a wreath begins this many stitches above the middle of the strand: it covers the ground there, and no sign
const BRIM = 8;                               // from the outermost frame of a line to its rim: paper, edge, ground and teeth
const BETWEEN = 12;                           // plain air between two strands
const AIR = 4;                                // and between one round of the garland and the next
const NEAREST = 4.6, WIDE = 12, TALLEST = 18.3; // how far away the garland hangs, and how high it may be, in metres
const begins = (radius) => -9 + (radius - NEAREST) / (WIDE - NEAREST) * 100;      // how high above the eye the first round hangs, in stitches: a little below it, and higher where many follow
const SLOPE = 0.16;                           // the steepest it hangs
const WINGS = 24;                             // how far the path of a wreath goes on beyond its two ends, so that it is the same there as anywhere

const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

// ------------------------------------------------------------- what is on a strand
// The items of a strand as a tree: signs and blocks, a block with the signs and blocks in it. Comments in a row are one sign. The signs are numbered in the order they are read.
export function treeOf(items, number) {
  const top = { parts: [] }, open = [top];
  for (const item of items) {
    const here = open[open.length - 1], last = here.parts[here.parts.length - 1];
    if (item.kind === "open") { const node = { kind: "block", ink: item.block.ink, loop: item.block.kind === "loop", parts: [] }; here.parts.push(node); open.push(node); }
    else if (item.kind === "close") open.pop();
    else if (item.glyph === "comment" && last && last.glyph === "comment") last.level = Math.min(3, last.level + 1);
    else { const k = number(); if (k < 0) break; here.parts.push({ level: 1, ...item, k, w: item.rows[0].length }); }
  }
  // how many frames there are inside each other, itself counted; and whether anything is left in it at all
  (function measure(node) { node.parts = node.parts.filter((p) => p.kind !== "block" || (measure(p), true)); node.tall = 1 + Math.max(0, ...node.parts.filter((p) => p.kind === "block" && !p.loop).map((p) => p.tall)); })(top);
  return top;
}

// A line that signs are put on, one after the other: a strand, or a wreath.
class Line {
  constructor(like) { Object.assign(this, like); this.n = 0; this.pieces = []; this.frames = []; this.rings = []; this.edge = -1e9; }
  // Something of this width, with room round it.
  put(piece, w) { this.pieces.push({ ...piece, x: this.n + (ROOM >> 1), w }); this.n += w + ROOM; return this.pieces[this.pieces.length - 1]; }
}
// Put these parts on a line. `depth`: how many blocks that stay in line they are in; `rings`: how many wreaths.
function fill(line, parts, { depth = 0, rings = 0, inline = false } = {}) {
  parts.forEach((p, i) => {
    const next = parts[i + 1];
    if (p.kind === "block") {
      if (p.done) return;
      const from = line.n, frame = { ink: p.ink, half: Math.min(WIDEST, FRAME + 2 * (p.tall - 1)), depth: depth + 1 };
      line.pieces.push({ kind: "bar", x: from, w: 1, ink: p.ink, half: frame.half }); line.n += EDGE;
      if (p.parts.length) fill(line, p.parts, { depth: depth + 1, rings, inline }); else line.n += 3;
      line.n += EDGE; line.pieces.push({ kind: "bar", x: line.n - 1, w: 1, ink: p.ink, half: frame.half, end: true });
      line.frames.push({ ...frame, from, to: line.n });
      return;
    }
    // the sign of a loop, and its wreath
    if (next && next.kind === "block") next.done = false;
    const ring = !inline && next && next.loop && rings < 2 ? ringOf(next, rings + 1) : null;
    if (ring) {
      const reach = ring.circles.map((c) => [c.x - c.r * WIDER, c.x + c.r * WIDER]), left = Math.min(...reach.map((r) => r[0])), middle = line.n + (ROOM >> 1) + p.w / 2;
      if (!line.round) { line.n += Math.max(0, Math.ceil(line.edge + 2 - (middle + left))); line.edge = Math.max(line.edge, line.n + (ROOM >> 1) + p.w / 2 + Math.max(...reach.map((r) => r[1]))); }
      const head = line.put(p, p.w);
      line.rings.push({ ring, head, x: head.x + p.w / 2 });
      next.done = true;
    } else line.put(p, p.w);
  });
}
/**
 * The wreath of a loop: a closed line. Places on it are counted clockwise from the bottom, where it stands on the sign of
 * the loop. `circles`: how much room it takes with all the wreaths on it, as { x, y, r } from the middle of that sign.
 * Null if it would be too large.
 */
function ringOf(node, rings) {
  for (const inline of rings < 2 ? [false, true] : [true]) {
    const line = new Line({ round: true, ink: node.ink });
    fill(line, node.parts, { rings, inline });
    const used = Math.max(line.n, 1), half = Math.min(WIDEST, FRAME + 2 * (node.tall - 1)), rim = half + BRIM;
    line.up = PIN + rim;                               // from the line it stands on to the lowest of its own places
    for (let n = Math.ceil(Math.max(used + 8, 2 * Math.PI * (rim + HOLE)) / 6) * 6; n <= LONGEST; n += 6) {      // six: teeth and trellis then close round it
      const r = n / (2 * Math.PI), turns = place(line, used, n, r);
      if (!turns) continue;
      const middle = line.up + r, circles = [{ x: 0, y: middle, r: r + rim }];
      for (const [k, one] of line.rings.entries()) for (const c of one.ring.circles) { const a = turns[k], d = r + c.y; circles.push({ x: -Math.sin(a) * d - Math.cos(a) * c.x, y: middle - Math.cos(a) * d + Math.sin(a) * c.x, r: c.r * LARGER }); }
      line.n = n; line.r = r; line.circles = circles; line.frames.push({ ink: node.ink, half, depth: 0, from: 0, to: n });
      return line;
    }
    for (const p of node.parts) if (p.kind === "block") p.done = false;
  }
  return null;
}
// Spread what is on a wreath of n stitches: evenly, and where wreaths stand on it so that they touch neither each other nor what this one stands on. Returns where those are, as angles from the bottom; null if there is no room.
function place(line, used, n, r) {
  const slack = n - used, { rings, pieces } = line, apart = rings.map(({ ring }) => { const c = ring.circles; return Math.max(...c.map((one) => Math.asin(clamp((one.r * LARGER + 1) / Math.hypot(one.x, r + one.y), 0, 1)) + Math.abs(Math.atan2(one.x, r + one.y)))); });
  const low = rings.map(({ ring }) => Math.max(...ring.circles.map((one) => Math.acos(clamp((r + line.up - one.r * LARGER - 9) / Math.hypot(one.x, r + one.y), -1, 1)))));      // so far round, at least, that it clears the strand
  if (!rings.length) {                                 // the same room after each sign of its own
    const signs = pieces.filter((p) => p.kind !== "bar"), each = slack / (signs.length + 1);
    if (line.laid === n) return [];
    let k = 0; const moves = pieces.map((p) => { if (p.kind !== "bar" || !p.end) k += p.kind === "bar" ? 0 : 1; return Math.round(each * Math.max(1, k + (p.kind === "bar" && !p.end ? 1 : 0))); });
    line.frames = line.frames.map((f) => { const a = pieces.findIndex((p) => p.x === f.from), b = pieces.findIndex((p) => p.end && p.x === f.to - 1); return { ...f, from: f.from + moves[a], to: f.to + moves[b] }; });
    pieces.forEach((p, i) => { p.x += moves[i]; }); line.laid = n;
    return [];
  }
  // with wreaths on it: what is missing is added before each of them
  const adds = [], at = [];
  let more = 4;
  for (const [k, { x }] of rings.entries()) {
    const want = Math.max(low[k] * r, k ? at[k - 1] + (apart[k - 1] + apart[k]) * r : 0);
    more = Math.max(more, want - x); adds.push(more); at.push(x + more);
  }
  if (at[at.length - 1] > n - low[low.length - 1] * r || used + more > n - 4) return null;
  const shift = Math.min((n - 4 - used - more) / 2, Math.max(0, n - low[low.length - 1] * r - at[at.length - 1])), before = (x) => { let k = 0; while (k < rings.length && x > rings[k].head.x) k++; return Math.round(k < rings.length ? adds[k] + shift : adds[adds.length - 1] + shift); };
  const old = pieces.map((p) => p.x), xs = rings.map((one) => one.head.x);
  line.frames = line.frames.map((f) => ({ ...f, from: f.from + before(f.from), to: f.to + before(f.to) }));
  const moves = old.map((x) => { let k = 0; while (k < xs.length && x > xs[k]) k++; return Math.round((k < xs.length ? adds[k] : adds[adds.length - 1]) + shift); });
  pieces.forEach((p, i) => { p.x += moves[i]; });
  for (const one of rings) one.x = one.head.x + one.head.w / 2;
  return rings.map((one) => one.x / r);
}

// ------------------------------------------------------------- where it hangs
/**
 * Hang up a program (strandsOf in pattern.js). Returns { lines, signs, held, left }:
 *   lines   the strands and the wreaths, each a line with its pieces and its path
 *   signs   what can be pointed at, in the order it is read: { kind, slice, at, size, item, of }: the number of the sign, where its middle is, how far it reaches, in metres, the item it was made from, and on which strand it is
 *   held    how many statements hang there, functions counted but not comments, and `left`: how many found no room
 */
export function hang({ strands }) {
  // The room has an end, so a very long program is cut where it would reach the floor of it: at the most signs that fit.
  let best = hangUp(strands, MOST_SIGNS), fits = 0, not = best.count;
  if (best.high <= TALLEST) return best;
  for (let tries = 0; tries < 7 || !fits; tries++) {
    const most = Math.max(1, (fits + not) >> 1), hung = hangUp(strands, most);
    if (hung.high <= TALLEST) { best = hung; fits = most; } else not = most;
    if (not - fits < 6) break;
  }
  return best;
}
function hangUp(strands, most) {
  let count = 0;
  const number = () => (count < most ? count++ : -1), garland = new Line({ garland: true }), lines = [];
  for (const [of, s] of strands.entries()) {
    if (count >= most) break;
    const from = garland.n, first = garland.pieces.length, frames = garland.frames.length, rings = garland.rings.length, star = s.fn ? { kind: "star", at: s.at, cw: s.cw, k: number(), w: 9, rows: starTile(s.cw), level: 2 } : null;
    garland.n += LEAD;
    if (star) { garland.put(star, 9); if (s.params) garland.put({ kind: "params", k: star.k, many: s.params, ink: s.cw[1] }, 1); garland.n += 1; }
    fill(garland, treeOf(s.items, number).parts);
    garland.n += LEAD;
    lines.push({ of, strand: s, from, to: garland.n, pieces: garland.pieces.slice(first), frames: garland.frames.slice(frames), rings: garland.rings.slice(rings) });
    garland.n += BETWEEN;
  }
  if (!lines.length) return { lines: [], signs: [], held: 0, left: 0, count, high: 0 };
  const many = garland.n - BETWEEN, up = new Float64Array(many + 1).fill(PLAIN - 1 + BRIM), down = new Float64Array(many + 1).fill(PLAIN - 1 + BRIM);
  // how much room there has to be above and below the middle of the garland
  for (const f of garland.frames) { const wide = (f.half + BRIM) * (1 + f.depth * STEP * STITCH / WIDE); for (let u = Math.max(0, f.from - 2); u <= Math.min(many, f.to + 2); u++) up[u] = down[u] = Math.max(up[u], wide); }      // what is nearer looks larger
  for (const { ring, x } of garland.rings) for (const c of ring.circles) for (let u = Math.max(0, Math.ceil(x + c.x - c.r)); u <= Math.min(many, x + c.x + c.r); u++) up[u] = Math.max(up[u], c.y + Math.sqrt(Math.max(0, c.r * c.r - (u - x - c.x) ** 2)));
  // the more there is, the further away it hangs, so that it is about as high as it is wide
  let radius = NEAREST, round, high, top, bottom;
  for (; ; radius = Math.min(WIDE, radius * 1.12)) {
    round = 2 * Math.PI * radius / STITCH; high = heights(many, up, down, round, begins(radius)); top = -Infinity; bottom = Infinity;
    for (let u = 0; u <= many; u++) { top = Math.max(top, high[u] + up[u]); bottom = Math.min(bottom, high[u] - down[u]); }
    if (radius >= WIDE || (top - bottom) * STITCH <= Math.max(5, 1.7 * radius)) break;
  }
  const lift = begins(radius) - high[0], start = -Math.min(many / 2 * STITCH / radius, 0.9);      // it begins a little below the eye, to the left of what is straight ahead
  // a place on the garland, `near` stitches nearer to the eye
  const spot = (x, near = 0) => {
    const u = clamp(x, 0, many), a = Math.floor(u), y = (high[a] + (high[Math.min(many, a + 1)] - high[a]) * (u - a) + lift) * STITCH, yaw = start + x * STITCH / radius, far = Math.hypot(radius, y), d = [Math.sin(yaw) * radius / far, y / far, -Math.cos(yaw) * radius / far];
    return EYE.map((v, q) => v + d[q] * (far - near * STITCH));
  };
  const out = [];
  for (const line of lines) {
    const { strand, from, to } = line, n = to - from, near = nearer(n, line.frames.map((f) => ({ ...f, from: f.from - from, to: f.to - from })), 0);
    const me = { nth: out.length, of: line.of, n, key: strand.cls ? strand.cls.cw : strand.cw, teeth: strand.cw[1], loose: !strand.fn, wings: 0, pieces: line.pieces.map((p) => ({ ...p, x: p.x - from })), frames: line.frames.map((f) => ({ ...f, from: f.from - from, to: f.to - from })), near };
    me.path = pathThrough(n, (u) => spot(from + u, near[u])); out.push(me);
    for (const { ring, x, head } of line.rings) stand(out, ring, me, x - from, head);
  }
  const counts = (i) => i.kind === "sign" && i.glyph !== "comment" && i.glyph !== "doc", signs = signsOf(out), held = signs.filter((o) => o.kind === "star" || counts(o.item)).length;
  const all = strands.reduce((sum, s) => sum + (s.fn ? 1 : 0) + s.items.filter(counts).length, 0);
  return { lines: out, signs, held, left: all - held, count, high: (top - bottom) * STITCH };
}
// How high the garland hangs at each place, in stitches: the first round level, the others as high as there is room for under the one above, and never steep.
function heights(many, up, down, round, begin) {
  let first = 0; for (let u = 0; u <= Math.min(many, round); u++) first = Math.max(first, up[u]);
  // Below the eye the garland leans back to face it. Seen at a slant, two rounds need more height between them.
  const slant = (y) => Math.hypot(1, (y + first + begin) / (round / 2 / Math.PI));
  const need = new Float64Array(many + 1), high = new Float64Array(many + 1), step = Math.max(1, Math.floor(round / 2) - 2), before = Math.floor(round);
  for (let from = 0; from <= many; from += step) {
    const to = Math.min(many, from + step - 1), ahead = Math.min(many, from + 2 * step - 1);
    for (let u = from; u <= ahead; u++) { const over = u < before ? 0 : high[u - before], room = u < before ? 0 : down[u - before] + AIR + up[u]; need[u] = u < before ? -first : over - room * slant(over - room); }
    for (let u = ahead - 1; u >= from; u--) need[u] = Math.min(need[u], need[u + 1] + SLOPE);
    if (from) need[from] = clamp(need[from], high[from - 1] - SLOPE, high[from - 1] + SLOPE);
    for (let u = from + 1; u <= ahead; u++) need[u] = Math.min(need[u], need[u - 1] + SLOPE);
    for (let u = from; u <= to; u++) high[u] = need[u];
  }
  const even = Float64Array.from(high);
  for (let u = 0; u <= many; u++) { let sum = 0, n = 0; for (let v = Math.max(0, u - 16); v <= Math.min(many, u + 16); v++) { sum += high[v]; n++; } even[u] = sum / n; }
  return even;
}
// How many stitches nearer to the eye each place of a line is: a step for each block that stays in line, with a ramp in and out.
export function nearer(n, frames, base, step = STEP) {
  const want = new Float64Array(n + 1), out = new Float64Array(n + 1);
  for (const f of frames) for (let u = Math.max(0, f.from + 1); u <= Math.min(n, f.to - 1); u++) want[u] = Math.max(want[u], f.depth);
  for (let u = 0; u <= n; u++) { let sum = 0, many = 0; for (let v = u - 3; v <= u + 3; v++) { const w = v < 0 || v > n ? 0 : want[v]; sum += w; many++; } out[u] = base + sum / many * step; }
  return out;
}
// The path through a row of places, with a direction out of the cloth, towards the eye, at each: what sheet and string of solid.js want.
export function pathThrough(n, at) {
  const path = new Path(); path.grow(Math.max(256, n + 2));
  for (let u = 0; u <= n; u++) path.at.set(at(u), u * 3);
  for (let u = 0; u <= n; u++) { const a = Math.max(0, u - 1) * 3, b = Math.min(n, u + 1) * 3; path.way.set(unit([0, 1, 2].map((q) => path.at[b + q] - path.at[a + q])), u * 3); }
  path.n = n; path.bank.fill(0); path.frames(0);
  return path;
}
// Stand a wreath on a line, and on it the wreaths it has. It lies flat, facing the eye.
function stand(out, ring, on, x, head) {
  const f = standAt(on.path, x + on.wings), { n, r } = ring, { wings } = { wings: WINGS }, base = on.near[Math.round(x)] + LAYER, near = nearer(n, ring.frames.filter((one) => one.depth), base), wrap = (u) => ((u % n) + n) % n;
  const foot = f.at.map((v, q) => v - f.out[q] * on.near[Math.round(x)] * STITCH);      // where the line would be if it were not nearer here
  const me = { nth: out.length, of: on.of, n, key: on.key, teeth: on.teeth, loose: false, wings, pieces: ring.pieces, frames: ring.frames, near, round: true, stem: { from: f, head, ink: ring.ink, up: ring.up } };
  me.path = pathThrough(n + 2 * wings, (i) => {
    const u = wrap(i - wings), a = (i - wings) / r, dx = -Math.sin(a) * r, dy = ring.up + r - Math.cos(a) * r, a0 = Math.floor(u), z = near[a0] + (near[Math.min(n, a0 + 1)] - near[a0]) * (u - a0);
    return foot.map((v, q) => v + (f.right[q] * dx + f.up[q] * dy + f.out[q] * z) * STITCH);
  });
  out.push(me);
  for (const one of ring.rings) stand(out, one.ring, me, one.x, one.head);
}

// ------------------------------------------------------------- the cloth of a ribbon
// One stretch of it, as ribbon in sound.js makes one: { ink, high, slot, from }.
function weave(line, from, to) {
  const { n, wings, key, teeth, loose, round } = line, ROWS = 2 * HALF + 1, many = (to - from) * ROWS, ink = new Uint8Array(many).fill(NONE), high = new Float32Array(many), slot = new Uint8Array(many);
  const set = (u, v, i, h, s = 0) => { if (u >= from && u < to && v >= -HALF && v <= HALF) { const c = (u - from) * ROWS + v + HALF; ink[c] = i; high[c] = h; slot[c] = s; } };
  const wrap = (u) => (round ? ((u - wings) % n + n) % n : u - wings), lo = from - 12, hi = to + 12;
  // how far the paper reaches: past the outermost frame. It widens before a frame begins, a row for each stitch
  const wide = new Int16Array(hi - lo).fill(PLAIN);
  for (let u = lo; u < hi; u++) for (const f of line.frames) if (wrap(u) >= f.from && wrap(u) < f.to) wide[u - lo] = Math.max(wide[u - lo], f.half + 1);
  for (let i = 1; i < wide.length; i++) wide[i] = Math.max(wide[i], wide[i - 1] - 1);
  for (let i = wide.length - 2; i >= 0; i--) wide[i] = Math.max(wide[i], wide[i + 1] - 1);
  for (let u = from; u < to; u++) {
    const x = wrap(u), paper = wide[u - lo], tip = round ? 99 : Math.min(x, n - 1 - x), w = loose ? paper + 1 : Math.min(paper + 1 + SIDE, 3 + 2 * tip), tooth = tip < 4 || loose ? 0 : TEETH[2][x % 6];
    for (let v = -w - tooth; v <= w + tooth; v++) {
      const a = Math.abs(v);
      if (loose) { const edge = (tip === 0 || a === w) && (x + v) % 2 === 0; set(u, v, edge ? BLACK : 0, edge ? 0.4 : 0); }
      else if (a > w) set(u, v, teeth, 0.5);
      else if (a <= paper && (round || tip > 1)) set(u, v, 0, 0);
      else if (a <= paper + 1) set(u, v, BLACK, 0.7);
      else { const i = ground(x, v, key); set(u, v, i, i === key[0] ? 0 : 0.35); }
    }
    for (const f of line.frames) if (x >= f.from && x < f.to && (!f.goes || f.half <= w)) for (const v of [-f.half, f.half]) set(u, v, f.ink, 0.7);      // one that goes on in the next line of a statement ends where the cloth does
  }
  // what lies on it
  for (const p of line.pieces) {
    const at = p.x + wings;
    if (at > to + 12 || at + p.w < from - 12) continue;
    if (p.kind === "bar") { for (let v = -p.half; v <= p.half; v++) set(at, v, p.ink, 0.7); continue; }
    if (p.kind === "params") { for (const v of DOTS[p.many - 1]) set(at, v, p.ink, 1.2); continue; }
    if (p.kind === "under") { for (let dx = 0; dx < p.w; dx++) if (dashed(p.dash, p.first + dx)) set(at + dx, UNDER, p.ink, 0.7); continue; }
    if (p.twice) for (let u = at - 1; u <= at + p.w; u++) for (let v = -PLAIN; v <= PLAIN; v++) set(u, v, BLACK, 0);
    const s = p.kind === "star" ? SLOT.star : SLOT.medal, up = 0.8 * STAND[p.level], top = ((p.rows.length - 1) >> 1) + (p.lift || 0);
    p.rows.forEach((row, y) => { for (let dx = 0; dx < p.w; dx++) { const i = p.twice ? (row[dx] === BLACK ? 0 : row[dx] || BLACK) : row[dx]; if (i || p.twice) set(at + dx, top - y, i, i === BLACK && p.twice ? 0 : relief(p, dx, y) * up, s); } });
  }
  return { ink, high, slot, from };
}
const DOTS = [[0], [-2, 2], [-3, 0, 3], [-3, -1, 1, 3], [-4, -2, 0, 2, 4]];      // one for each parameter of a function
// how far a stitch of a sign stands out: the nearer to its middle the further
const relief = (p, x, y) => (p.kind === "star" ? 1.75 : p.kind === "tile" ? 1.5 : RELIEF[Math.min(4, Math.round(Math.max(Math.abs(x - (p.w - 1) / 2), Math.abs(y - (p.rows.length - 1) / 2))))]);
/** Of a statement that was opened: how many rows below the middle the line lies that says what a part is. */
export const UNDER = -3;
// The frame that is innermost at a place: its ink, or 0.
const inkAt = (line, x) => { let best = null; for (const f of line.frames) if (x >= f.from && x < f.to && (!best || f.depth >= best.depth)) best = f; return best ? best.ink : 0; };

// ------------------------------------------------------------- stitches and ornaments
const placeOf = (line, p) => { const g = standAt(line.path, p.x + line.wings + p.w / 2); return p.lift ? moved(g, 0, p.lift) : g; };
// The line under the tiles of a part. For printing it is held by the string.
function under(shape, line, p) {
  for (let dx = 0; dx < p.w; dx++) if (printing || dashed(p.dash, p.first + dx)) block(shape, standAt(line.path, p.x + line.wings + dx + 0.5), 0, UNDER, 0, HALFBLOCK, HALFBLOCK, HALFBLOCK, p.ink | shade(dx, 5, p.x));
  if (printing) block(shape, placeOf(line, p), 0, UNDER / 2, 0, 0.45, -UNDER / 2, 0.45, p.ink);
}
function stitch(shape, line, p) {
  if (p.kind === "under") { under(shape, line, p); return; }
  const g = placeOf(line, p);
  if (p.kind === "bar") { const h = Math.min(p.half, 7); for (let v = -h; v <= h; v++) block(shape, g, 0, v, 0.6, HALFBLOCK, HALFBLOCK, 0.6, p.ink | shade(p.x, v)); return; }
  if (p.kind === "params") { for (const v of DOTS[p.many - 1]) block(shape, g, 0, v, 0.9, HALFBLOCK, HALFBLOCK, 0.9, p.ink | shade(1, v)); return; }
  const f = turned(g, -0.36, 0.3), up = STAND[p.level], plate = p.w / 2;
  if (printing) block(shape, f, 0, 0, -0.4, plate, p.rows.length / 2, 0.5, p.twice ? BLACK : p.rows[p.rows.length >> 1].find((i) => i) || BLACK);      // a plate to hold the blocks
  shape.symbol({ slot: p.kind === "star" ? SLOT.star : SLOT.medal, kind: danceOf(p), name: nameOf(p), at: f.at, axis: f.out, size: p.w / 2 * STITCH, flat: false, round: false, level: p.level, rows: p.rows }, () => {
    if (p.twice) block(shape, f, 0, 0, 0.15, p.w / 2 + 1, p.rows.length / 2 + 1, 0.15, BLACK);
    raise(shape, f, p.twice ? p.rows.map((row) => Array.from(row, (i) => (i === BLACK ? PAPER : i))) : p.rows, (x, y) => (p.kind === "star" ? 2.6 - 0.45 * Math.max(Math.abs(x - 4), Math.abs(y - 4)) : relief(p, x, y) * up), p.k);
  });
}
const PAPER = 256;                                     // the ink of paper, for raise, which leaves out what has none. In a byte it is 0
// Which way the motif of a sign is turned to make a solid of it: three of it that cross where it looks the same from left and right, above and below; otherwise two that share the line it is even about.
const CROSSED = { ret: "along", ret0: "along", guard: "up", loop: "up", comment: "up", doc: "up", sprig: "up", jump: "up" };
function ornament(shape, line, p) {
  if (p.kind === "under") { under(shape, line, p); return; }
  const g = placeOf(line, p);
  if (p.kind === "bar") {                              // a gate that the string goes through
    for (let a = -5; a <= 5; a++) for (let b = -5; b <= 5; b++) if (Math.max(Math.abs(a), Math.abs(b)) === 5) block(shape, g, 0, a, b, HALFBLOCK, HALFBLOCK, HALFBLOCK, p.ink | shade(a, b, p.x), SMALL);
    if (printing) for (const [a, b] of [[5, 0], [-5, 0], [0, 5], [0, -5]]) rod(shape, g, 0, a, b, p.ink, SMALL);
    return;
  }
  if (p.kind === "params") { for (const v of DOTS[p.many - 1]) block(shape, g, 0, v, 0, HALFBLOCK, HALFBLOCK, HALFBLOCK, p.ink | shade(1, v)); return; }
  if (p.kind === "tile") {                             // a letter block: the tile is on every side of it
    const f = turned(g), size = SMALL * (p.w > 5 ? 0.82 : 1);
    shape.symbol({ slot: SLOT.medal, kind: danceOf(p), name: nameOf(p), at: f.at, axis: f.up, size: p.w / 2 * size, flat: false, round: true, level: p.level, rows: p.rows }, () => cube(shape, f, p.rows, p.ink, size, p.k));
    return;
  }
  // the black outline of a motif would hide its colours from the side: it is left out where there are enough of them
  const rows = p.kind === "star" || p.rows.reduce((sum, row) => sum + row.filter((i) => i > BLACK).length, 0) < 12 ? p.rows : p.rows.map((row) => row.map((i) => (i === BLACK ? 0 : i)));
  const f = turned(g), size = SMALL * (rows === p.rows ? 0.82 : 0.96) * (1 + 0.1 * p.level), way = p.kind === "sprig" ? "up" : CROSSED[p.glyph] || "all", x0 = (p.w - 1) / 2, y0 = (p.rows.length - 1) / 2, done = new Set();
  const one = (a, b, c, ink) => { const name = `${a} ${b} ${c}`; if (done.has(name)) return; done.add(name); block(shape, f, a, b, c, HALFBLOCK, HALFBLOCK, HALFBLOCK, ink | shade(a * 2, b * 2, c * 2 + p.k), size); if (printing) rod(shape, f, a, b, c, ink, size); };
  shape.symbol({ slot: p.kind === "star" ? SLOT.star : SLOT.medal, kind: danceOf(p), name: nameOf(p), at: f.at, axis: f.up, size: p.w / 2 * size, flat: false, round: true, level: p.level, rows: p.rows }, () => {
    rows.forEach((row, y) => { for (let x = 0; x < p.w; x++) if (row[x]) one(x - x0, y0 - y, 0, row[x]); });
    if (way !== "along") rows.forEach((row, y) => { for (let x = 0; x < p.w; x++) if (row[x]) one(0, y0 - y, x - x0, row[x]); });
    if (way !== "up") rows.forEach((row, y) => { for (let x = 0; x < p.w; x++) if (row[x]) one(x - x0, 0, y0 - y, row[x]); });
    if (p.twice) for (let a = -5; a <= 5; a++) for (let b = -5; b <= 5; b++) for (let c = -5; c <= 5; c++) if ((Math.abs(a) === 5) + (Math.abs(b) === 5) + (Math.abs(c) === 5) > 1) one(a, b, c, BLACK);      // what is repeated hangs in a black cage
  });
}
// The string between two places of a line, in the colour of the block it goes through. Outside of blocks it is thin and black, and can be left out.
function thread(shape, line, from, to, black) {
  for (let u = from; u < to;) {
    const ink = inkAt(line, u);
    let v = u + 1;
    while (v < to && inkAt(line, v) === ink) v++;
    if (ink) string(shape, line.path, u + line.wings, v + line.wings, ink, 0.3); else if (black || printing) string(shape, line.path, u + line.wings, v + line.wings, BLACK, 0.16);
    u = v;
  }
}
// What holds a wreath: a short stem from the sign it stands on to its lowest place.
function stem(shape, line, woven) {
  const { from: f, ink, up } = line.stem, low = woven ? 6 : 5, high = woven && !printing ? PIN : up, thick = printing ? 0.6 : woven ? 0.45 : 0.3;
  for (let y = low; y < high; y++) { const t = (y + 0.5 - low) / (up - low), z = t * LAYER; block(shape, f, 0, y + 0.5, z, thick, HALFBLOCK, thick, ink | shade(3, y)); }
}

// ------------------------------------------------------------- pointing at something
const isSign = (p) => p.k !== undefined && p.kind !== "params";
export function signsOf(lines) {
  return lines.flatMap((line) => line.pieces.filter(isSign).map((p) => {
    const f = placeOf(line, p);
    return { kind: p.kind, slice: p.k, at: [0, 1, 2].map((q) => f.at[q] + f.out[q] * 1.2 * STITCH), size: (Math.max(p.w, p.rows.length) / 2 + 1.2) * STITCH, item: p, of: line.of };
  })).sort((a, b) => a.slice - b.slice);
}

// ------------------------------------------------------------- the parts
const TOGETHER = 6;                                    // signs in one part
/**
 * A program that has been hung up, as parts for the stage: [{ nth, from, to, key, build, cast }], as partsOf in solid.js
 * makes them of a stroke. `look` is a number in SOLIDS; `black`: whether the thin black thread is there.
 */
export function partsOf({ lines }, { look = 0, black = true } = {}) {
  const name = SOLIDS[look] || SOLIDS[0], woven = name === "ribbon";
  return lines.flatMap((line) => {
    const { pieces, wings, n, path } = line, all = pieces.filter(isSign), signs = all.length ? all : [{ k: line.stem ? line.stem.head.k : 0, x: 0, w: 0 }], out = [];
    const cut = signs.map((p, i) => (i ? Math.round((signs[i - 1].x + signs[i - 1].w + p.x) / 2) : 0)).concat(n);      // where one sign ends and the next begins: half way between the two
    line.sum ??= sumOf(line);
    for (let i = 0; i < signs.length; i += TOGETHER) {
      const mine = signs.slice(i, i + TOGETHER), from = cut[i], to = cut[Math.min(signs.length, i + TOGETHER)];
      const make = (print) => {
        const shape = new Shape(woven ? (to - from) * 150 : 6144, woven ? (to - from) * 130 : 9216), marks = [], a0 = from + wings, b0 = to + wings, over = print ? 1 : 0;
        const points = woven ? sheet(path, a0, b0, HALF) : null, cloth = woven ? weave(line, Math.max(0, a0 - over), Math.min(path.n, b0 + over)) : null;
        if (!i && line.stem) stem(shape, line, woven);
        mine.forEach((p, j) => {
          const a = cut[i + j], b = cut[i + j + 1], had = shape.crowd.length;
          if (woven) { (print ? cast : sew)(shape, points, cloth, a + wings, b + wings, Math.min(path.n, b0 + over)); if (p.rows) shape.crowd.push(onCloth(p, points, p.x + wings)); }
          else { thread(shape, line, a, b, black); for (const one of pieces) if (one.x >= a && one.x < b) (name === "stitches" ? stitch : ornament)(shape, line, one); }
          for (const one of shape.crowd.slice(had)) one.slice = p.k;
          while (marks.length < (j + 1 < mine.length ? mine[j + 1].k : p.k + 1) - mine[0].k) marks.push(shape.triangles);      // the numbers in between are those of signs on other lines
        });
        return { ...shape.done(), marks };
      };
      out.push({ nth: line.nth, from: mine[0].k, to: mine[mine.length - 1].k + 1, key: `code ${name}${woven || black ? "" : " unthreaded"} ${line.sum} ${from} ${to}`, build: () => make(false), cast: () => forPrint(() => make(true)) });
    }
    return out;
  });
}
// Which of the twelve notes the colours of a sign are; 12 for a comment, which has none, and for what is black in a statement that was opened.
const nameOf = (p) => (p.glyph === "comment" || p.glyph === "doc" || !p.cw ? 12 : noteOf(p.cw));
// What it is in the disco (SPIN and BEAMS in disco.js): the small tile of a character throws less light than a motif does.
const danceOf = (p) => (p.kind === "star" ? "star" : p.kind === "tile" && p.w <= 5 ? "chord" : "medal");
// A symbol of the ribbon, for the disco: it lies on the cloth and turns like a record on it.
function onCloth(p, points, x) {
  const { lines, half, from, spot, up } = points, c = (x + (p.w >> 1) - from) * lines + half + (p.lift || 0), four = [c, c + 1, c + lines, c + lines + 1], mean = (list) => [0, 1, 2].map((q) => four.reduce((sum, one) => sum + list[one * 3 + q], 0) / 4);
  return { slot: p.kind === "star" ? SLOT.star : SLOT.medal, kind: danceOf(p), name: nameOf(p), at: mean(spot), axis: unit(mean(up)), size: Math.max(p.w, p.rows.length) / 2 * STITCH, flat: true, round: false, level: p.level, rows: p.rows };
}
// A number that stands for all that the shape of a line depends on.
function sumOf(line) {
  let sum = 2166136261;
  const add = (v) => { sum = Math.imul(sum ^ v, 16777619); };
  for (const p of line.pieces) { for (const v of [p.x, p.w, p.k ?? -1, p.level ?? 0, p.ink ?? 0, p.half ?? 0, p.many ?? 0, p.twice ? 1 : 0, p.end ? 1 : 0, p.lift ?? 0, p.dash ?? 0, p.first ?? 0]) add(v); if (p.rows) for (const row of p.rows) for (const i of row) add(i); }
  for (const f of line.frames) for (const v of [f.ink, f.half, f.from, f.to, f.goes ? 1 : 0]) add(v);
  for (const v of [...line.key, line.teeth, line.loose ? 1 : 0, line.n]) add(v);
  for (let i = 0; i < line.path.n * 3; i += 31) add(Math.round(line.path.at[i] * 1000));
  return sum >>> 0;
}
