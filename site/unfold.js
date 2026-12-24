// Looking inside a motif in 3D: its statement hangs in the air like a page, and nothing of it is left out.
//
// It is what inside.js draws on paper: a tile for every character, a square for every whole number, in rows that are
// read like text. In 3D
//
//   the line under the tiles   says what they are together, as on paper: a name, a word of the language, text, a comment
//   what is in brackets        comes nearer to the eye, and further with every bracket inside a bracket. On a ribbon there
//                              is a frame round it, in stitches and ornaments the string has its colour: black, then red,
//                              green and orange, like the lines under brackets on paper
//   ground and teeth           have the colours of the motif that was opened
//
// The rows are lines as strand.js makes them, so the same blocks and cloth serve, in all three patterns, and a tile can be
// pointed at like a motif. Nothing here knows of A-Frame.

import { EYE, LEAD, STITCH } from "./brush.js";
import { MOST_SIGNS, nearer, pathThrough, signsOf } from "./strand.js";
import { DEPTH_INKS, lineOf, tilesOf } from "./inside.js";
import { colourway } from "./pattern.js";

const ROOM = 2, APART = 2;                    // plain stitches between two tiles, and so many more between two parts
const GATE = 4;                               // stitches from the edge of a frame to the bracket it begins or ends with
const LIFT = 1;                               // so many rows above the middle the tiles of characters lie: together with the line under them they are in the middle
const FRAME = 6, WIDEST = 12;                 // how far from the middle the innermost frame is, each further one two rows out, and the outermost there is room for
const RIBBON = { half: 12, brim: 8, air: 4 }; // how much room a row needs above and below its middle: with no frame, and beyond the outermost frame it has; and what is left between two rows
const STRING = { half: 7, brim: 0, air: 3 };  // the same without cloth. No bar there is longer than that
const STEP = 4, NEARER = 14;                  // how many stitches nearer a bracket brings what is in it, and all of them together at the most
const NEAR = 2.6, FAR = 13, BACK = 12.5;                        // how far from the start it hangs, in metres. A page that has to be further away to be seen whole is looked at from behind the start
const BEND = 2.2;                             // the page is a little hollow, a piece of a drum: how much wider the drum is than the page is far from whoever looks
const ACROSS = 0.88, MARGIN = 0.02;           // how much of the width of the view it takes, and how much of its height is left free above and below, besides what lies over the view there
const LONGEST = 640;                          // the most stitches in a row: whichever way it hangs, it stays within the walls of the room

/**
 * Hang up a statement: `parts` from partsAt in inside.js.
 *   cw           the colours of the motif that was opened
 *   yaw          which way it hangs from the start, in radians to the right of straight ahead
 *   wide, high   how far the view reaches to either side, and up and down, one metre from the eye, in metres
 *   above, below how much of the height of the view the words at the top and the buttons at the bottom lie over
 *   woven        whether it is to be a ribbon. Without cloth the rows are closer together, and larger
 * Returns { lines, signs, held, left, far, back }, the first four like hang in strand.js: `held`, how many tiles there are,
 * and `left`, how many found no room. The item of a sign is its tile, with { ch, part }: the character, and the number of
 * its part. `far`: how far from the start it hangs, and `back`: how far behind the start one has to stand to see all of it,
 * in metres.
 */
export function unfold(parts, { cw, yaw = 0, wide = 0.75, high = 0.577, above = 0.1, below = 0.1, woven = true }) {
  const pairs = bracketsOf(parts), step = Math.min(STEP, NEARER / Math.max(1, ...pairs.map((p) => p.depth))), { bits, all } = tiled(parts, pairs), words = wordsOf(bits, parts), lined = parts.map(lineOf);
  if (!bits.length) return { lines: [], signs: [], held: 0, left: 0, far: NEAR, back: 0 };
  // As many tiles go into a row as make it look largest: of a few widths, the one that can hang nearest.
  const long = bits.reduce((sum, one) => sum + one.gap + one.wide, 2 * LEAD), least = Math.max(...bits.flatMap((one) => one.tiles.map((t) => t.w))) + ROOM + 2 * (LEAD + GATE);
  const half = reaches(wide * ACROSS), free = Math.max(0.3, 1 - above - below - 2 * MARGIN), rise = (far) => (below - above) * high * far / STITCH;      // rise: how much higher than the eye its middle is
  let page = null;
  for (let width = Math.min(LONGEST, long); ; width *= 0.88) {
    const { rows, torn } = flow(words, pairs, lined, Math.max(least, width));
    let far = NEAR, size;
    for (let tries = 0; tries < 3; tries++) { size = measure(rows, Math.min(FAR, far), rise(far), step, woven ? RIBBON : STRING); far = Math.max(NEAR, size.wide * STITCH / 2 / half, size.high * STITCH / 2 / (high * free)); }
    const cost = far * (1 + 0.6 * Math.max(0, 0.45 - rows[rows.length - 1].n / size.wide) + 0.06 * Math.min(10, torn));      // a last row with next to nothing in it is no good, nor is it to tear apart what belongs together
    if (!page || cost < page.cost - 1e-6) page = { ...size, far, cost };
    if (width <= least) break;
  }
  const { rows } = page, far = Math.min(FAR, page.far), drum = page.far * BEND, top = page.high / 2 + rise(page.far), held = rows.reduce((sum, row) => sum + row.tiles.length, 0);
  // A place on the page: so many stitches to the right of its middle and above it, and so many nearer to the eye.
  const spot = (x, y, near) => {
    const turn = x * STITCH / drum, at = [Math.sin(turn) * drum, y * STITCH, (1 - Math.cos(turn)) * drum - far], [a, b, c] = at.map((v) => v * (1 - near * STITCH / Math.hypot(...at)));
    return [EYE[0] + a * Math.cos(yaw) - c * Math.sin(yaw), EYE[1] + b, EYE[2] + a * Math.sin(yaw) + c * Math.cos(yaw)];
  };
  const lines = rows.map(({ n, tiles, marks, frames, down }, nth) => {
    const near = nearer(n, frames, 0, step);
    return { nth, of: 0, n, key: cw, teeth: cw[1], loose: false, wings: 0, pieces: [...tiles, ...marks], frames, near, path: pathThrough(n, (u) => spot(u - page.wide / 2, top - down, near[u])) };
  });
  return { lines, signs: signsOf(lines), held, left: all - held, far, back: Math.min(BACK, page.far - far) };
}

// How far a page may reach to either side for its edge to be seen no further out than `out`, all for a page one metre away: as it is hollow, its sides come nearer.
function reaches(out) {
  let lo = 0, hi = 1.4;
  for (let i = 0; i < 20; i++) { const mid = (lo + hi) / 2, turn = mid / BEND; if (Math.sin(turn) * BEND / (1 - (1 - Math.cos(turn)) * BEND) < out) lo = mid; else hi = mid; }
  return lo;
}

// The brackets, as pairs of parts: { open, close, depth, tall }: the numbers of the two, or -1 if it is never closed; how many brackets they are inside, themselves counted; and how many there are inside each other in them, themselves counted.
function bracketsOf(parts) {
  const pairs = [], open = [];
  parts.forEach((p, i) => {
    if (p.kind !== "sign") return;
    if (open.length && /^[)\]}]/.test(p.text)) open.pop().close = i;
    if (!/[([{]$/.test(p.text)) return;
    open.push({ open: i, close: -1, depth: open.length + 1, tall: 1 }); pairs.push(open[open.length - 1]);
    for (const [k, outer] of open.entries()) outer.tall = Math.max(outer.tall, open.length - k);
  });
  return pairs;
}

// The tiles, as many as there is room for, in bits that a row is not broken in: a name, a sign, a word of a text. { part, tiles, first, last, gap, before, after, wide }: whether
// it is the first bit of its part and the last, how far it is from the bit before it, and how much room it needs, with that before a bracket that opens and after one that closes.
function tiled(parts, pairs) {
  const bits = [], opens = new Set(pairs.map((p) => p.open)), closes = new Set(pairs.map((p) => p.close));
  let k = 0, all = 0;
  parts.forEach((part, index) => {
    const found = tilesOf(part), cw = colourway(part.text), level = part.kind === "sign" ? 1 : 2, mine = [[]];
    for (const { ch, rows, ink } of found.slice(0, MOST_SIGNS - k)) {
      mine[mine.length - 1].push({ kind: "tile", ch, part: index, k: k++, w: rows[0].length, ink, cw: ink === 1 ? null : cw, level, lift: rows.length > 5 ? 0 : LIFT, rows: rows.map((row) => Array.from(row, (c) => (c === "." ? 0 : c === "#" ? ink : +c))) });
      if (/\s/.test(ch)) mine.push([]);
    }
    all += found.length;
    mine.filter((tiles) => tiles.length).forEach((tiles, i, list) => {
      const first = i === 0, last = i === list.length - 1, before = first && opens.has(index) ? GATE : 0, after = last && closes.has(index) ? GATE : 0;
      bits.push({ part: index, tiles, first, last, gap: first ? APART : 0, before, after, wide: tiles.reduce((sum, t) => sum + t.w + ROOM, before + after) });
    });
  });
  return { bits, all };
}

// Bits that belong together, as in a book: no row begins with a comma or a bracket that closes, and none ends with one that opens.
function wordsOf(bits, parts) {
  const words = [], sign = ({ part }) => (parts[part].kind === "sign" ? parts[part].text : "");
  bits.forEach((one, i) => { if (i && (/[([{]$/.test(sign(bits[i - 1])) || /^[)\]},;:.]/.test(sign(one)))) words[words.length - 1].push(one); else words.push([one]); });
  return words;
}

// The tiles in rows of so many stitches at the most, as { rows, torn }. What belongs together stays in one row where it fits into one. torn: how often it did not, and a name or a word that was broken counts five times.
function flow(words, pairs, lined, width) {
  const rows = [], places = new Map(), most = width - LEAD;
  let row, torn = 0;
  const fresh = () => rows.push(row = { n: LEAD, tiles: [], marks: [], frames: [] }), parted = (gap, wide) => row.tiles.length > 0 && row.n + gap + wide > most && wide <= most - LEAD;
  fresh();
  for (const word of words) {
    if (parted(word[0].gap, word.reduce((sum, one) => sum + one.gap + one.wide, -word[0].gap))) fresh();
    word.forEach(({ part, tiles, first, last, gap, before, after, wide }, i) => {
      if (parted(gap, wide)) { fresh(); if (i) torn++; } else if (row.tiles.length) row.n += gap;
      if (first) places.set(part, { row: rows.length - 1, from: row.n });
      row.n += before;
      tiles.forEach((t, j) => {
        if (row.tiles.length && row.n + t.w + ROOM > most) { fresh(); if (j) torn += 5; }
        row.tiles.push({ ...t, x: row.n + (ROOM >> 1) }); row.n += t.w + ROOM;
      });
      row.n += after;
      if (last) Object.assign(places.get(part), { last: rows.length - 1, to: row.n });
    });
  }
  for (const one of rows) one.n += LEAD;
  // the line under each part, piece by piece: under a tile, and on to the next one of the same part
  for (const { tiles, marks } of rows) tiles.forEach((t, i) => {
    const line = lined[t.part], next = tiles[i + 1];
    if (!line || t.w > 5) return;                       // a square of a character that has no tile of its own reaches down to where the line is
    marks.push({ kind: "under", x: t.x, w: next && next.part === t.part ? next.x - t.x : t.w, ink: line[0], dash: line[1], first: t.x - tiles.find((o) => o.part === t.part).x });
  });
  // the frames. One that is not closed in the row it began in goes on in the next
  for (const { open, close, depth, tall } of pairs) {
    const from = places.get(open), to = places.get(close);
    if (!from) continue;                                // there was no room for it
    const ink = DEPTH_INKS[(depth - 1) % DEPTH_INKS.length], half = Math.min(WIDEST, FRAME + 2 * (tall - 1)), end = to ? to.last : rows.length - 1;
    for (let r = from.row; r <= end; r++) {
      const { n, marks, frames } = rows[r], begins = r === from.row, ends = !!to && r === end;
      frames.push({ ink, half, depth, from: begins ? from.from : 0, to: ends ? to.to : n, goes: !begins || !ends });
      if (begins) marks.push({ kind: "bar", x: from.from, w: 1, ink, half });
      if (ends) marks.push({ kind: "bar", x: to.to - 1, w: 1, ink, half, end: true });
    }
  }
  return { rows, torn };
}

// How much room the rows take from so far away, with their middle so much higher than the eye, in stitches: { rows, wide, high }, each row with how far `down` its middle is from the top. What is nearer looks larger, and of a row high up or low down the eye sees less, so that two there need more room.
function measure(rows, far, rise, step, { half: least, brim, air }) {
  const half = rows.map(({ frames }) => frames.reduce((most, f) => Math.max(most, (brim ? f.half + brim : least) / Math.max(0.5, 1 - f.depth * step * STITCH / far)), least)), apart = half.slice(1).map((h, i) => half[i] + air + h);
  const place = (gaps) => gaps.reduce((down, gap) => [...down, down[down.length - 1] + gap], [half[0]]), flat = place(apart), level = (flat[flat.length - 1] + half[half.length - 1]) / 2 + rise;
  const down = place(apart.map((gap, i) => gap * Math.hypot(1, (flat[i] + gap / 2 - level) * STITCH / far)));
  return { rows: rows.map((row, i) => ({ ...row, down: down[i] })), wide: Math.max(...rows.map((row) => row.n)), high: down[down.length - 1] + half[half.length - 1] };
}
