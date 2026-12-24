// Looking inside one motif: the statement it stands for, drawn so that nothing is left out.
// Every character has a tile of its own, and a whole number is drawn as its number square.
// No DOM. partsAt() takes a statement apart; drawInside() draws the parts.
import { ALPHABET, letterRows, numberRows, colourway, SEED_LIMIT } from "./pattern.js";

// ------------------------------------------------------------- the parts
// A statement is taken apart into parts, in the order they are written:
//   name    a name the code gives or uses                 total, item, load_items
//   word    a word of the language                         if, return, def, const, True
//   number  a number                                       3, 0.25, 0x1F
//   text    text in quotes, with its quotes                "qty", f"…", `…`
//   note    a comment                                      # Read the file.
//   sign    everything else that is written                = + ( ) [ ] . , : == =>
//   block   the statements inside, which have motifs of their own in the pattern
// Spaces and line breaks between parts say nothing and are dropped; inside text and notes they are kept.
const HOLDS = new Set(["Script", "Body", "Block", "ClassBody", "SwitchBody"]);      // nodes that hold statements
const NOTE = /Comment$/;
const TEXT = /^(String|RegExp|JSXText|JSXAttributeValue|Escape)$/;                  // text as a whole, with the escapes it holds
const TEXT_AROUND = /^(FormatString|TemplateString|FormatSpec)$/;                   // text with values in it: what lies between the values is text
const NAME = /Name$|Definition$|Identifier$/;
const RUNS = /[\p{L}\p{N}_$]+|[^\p{L}\p{N}_$\s]+/gu;
const wordy = (s) => /^[\p{L}\p{N}_$]/u.test(s);

/**
 * The statement that starts at `at` in a Lezer syntax tree, taken apart.
 * Returns { from, to, parts }: where it lies in the text, and its parts as
 * { kind, text, at, depth }. depth counts the brackets a part sits inside.
 * A block has no text; its `to` is where its last statement ends.
 */
export function partsAt(tree, text, at) {
  let node = tree.resolveInner(at, 1);
  while (node.parent && node.parent.from === node.from && !HOLDS.has(node.parent.name)) node = node.parent;
  if (node.parent && /^Decorated/.test(node.parent.name)) node = node.parent;      // a decorator belongs to what it decorates
  const parts = [];
  const push = (kind, from, to) => { if (to > from) parts.push({ kind, at: from, text: text.slice(from, to) }); };
  const runs = (from, to, named) => {
    for (const m of text.slice(from, to).matchAll(RUNS)) push(wordy(m[0]) ? (named ? "name" : "word") : "sign", from + m.index, from + m.index + m[0].length);
  };
  const leaf = (n) => {
    if (n.name === "Number") push("number", n.from, n.to);
    else if (!/[\p{L}\p{N}_]/u.test(text.slice(n.from, n.to))) push("sign", n.from, n.to);     // ${ is one sign, not a name
    else runs(n.from, n.to, NAME.test(n.name));
  };
  const walk = (n) => {
    if (NOTE.test(n.name)) { push("note", n.from, n.to); return; }
    if (TEXT.test(n.name) || (TEXT_AROUND.test(n.name) && !n.firstChild)) { push("text", n.from, n.to); return; }
    if (!n.firstChild) { leaf(n); return; }
    const holds = HOLDS.has(n.name), around = TEXT_AROUND.test(n.name);
    let pos = n.from, block = null;
    const between = (to) => { if (to > pos) { if (around) push("text", pos, to); else runs(pos, to, false); } };
    for (let c = n.firstChild; c; c = c.nextSibling) {
      const isSign = !c.firstChild && !NOTE.test(c.name) && !/[\p{L}\p{N}]/u.test(text.slice(c.from, c.to));
      between(c.from);
      if (holds && !isSign) {                         // a statement of the block: one mark stands for all of them
        if (!block) parts.push(block = { kind: "block", at: c.from, text: "", to: c.to });
        block.to = c.to;
      } else { block = null; walk(c); }
      pos = c.to;
    }
    between(n.to);
  };
  walk(node);
  for (let i = parts.length - 1; i > 0; i--) {         // text cut at an escape is one text again
    const a = parts[i - 1], b = parts[i];
    if (a.kind === "text" && b.kind === "text" && a.at + a.text.length === b.at) { a.text += b.text; parts.splice(i, 1); }
  }
  let depth = 0;
  for (const p of parts) {
    const opens = p.kind === "sign" && /[([{]$/.test(p.text), closes = p.kind === "sign" && /^[)\]}]/.test(p.text);
    if (opens) depth++;
    p.depth = depth;
    if (closes) depth = Math.max(0, depth - 1);
  }
  return { from: node.from, to: node.to, parts };
}

/** The statement as it is written, with each block inside it shortened to "…", and moved to the left margin. */
export function shortCode(text, { from, to, parts }) {
  let out = "", pos = from;
  for (const p of parts) if (p.kind === "block") { out += text.slice(pos, p.at) + "…"; pos = p.to; }
  const indent = from - text.lastIndexOf("\n", from - 1) - 1;        // how far in the statement starts
  return (out + text.slice(pos, to)).trim().split("\n").map((line, i) => (i ? line.replace(new RegExp(`^[ \\t]{0,${indent}}`), "") : line)).join("\n");
}

// ------------------------------------------------------------- the tiles
// Letters and digits use the seeds of the chart style (letterRows). The signs
// are small pictures of themselves; a tile is 5 by 5.
const pic = (...rows) => rows;
export const SIGNS = {
  " ": pic(".....", ".....", ".....", ".....", "#...#"),
  "!": pic("..#..", "..#..", "..#..", ".....", "..#.."),
  '"': pic(".#.#.", ".#.#.", ".....", ".....", "....."),
  "#": pic(".#.#.", "#####", ".#.#.", "#####", ".#.#."),
  "$": pic(".####", "#.#..", ".###.", "..#.#", "####."),
  "%": pic("##..#", "##.#.", "..#..", ".#.##", "#..##"),
  "&": pic(".##..", "#..#.", ".##.#", "#..#.", ".##.#"),
  "'": pic("..#..", "..#..", ".....", ".....", "....."),
  "(": pic("...#.", "..#..", "..#..", "..#..", "...#."),
  ")": pic(".#...", "..#..", "..#..", "..#..", ".#..."),
  "*": pic("#.#.#", ".###.", "#####", ".###.", "#.#.#"),
  "+": pic("..#..", "..#..", "#####", "..#..", "..#.."),
  ",": pic(".....", ".....", ".....", "..#..", ".#..."),
  "-": pic(".....", ".....", "#####", ".....", "....."),
  ".": pic(".....", ".....", ".....", ".....", "..#.."),
  "/": pic("....#", "...#.", "..#..", ".#...", "#...."),
  ":": pic(".....", "..#..", ".....", "..#..", "....."),
  ";": pic(".....", "..#..", ".....", "..#..", ".#..."),
  "<": pic("...#.", "..#..", ".#...", "..#..", "...#."),
  "=": pic(".....", "#####", ".....", "#####", "....."),
  ">": pic(".#...", "..#..", "...#.", "..#..", ".#..."),
  "?": pic(".###.", "#...#", "..##.", ".....", "..#.."),
  "@": pic(".###.", "#.###", "#.#.#", "#.###", ".###."),
  "[": pic("..##.", "..#..", "..#..", "..#..", "..##."),
  "\\": pic("#....", ".#...", "..#..", "...#.", "....#"),
  "]": pic(".##..", "..#..", "..#..", "..#..", ".##.."),
  "^": pic("..#..", ".#.#.", "#...#", ".....", "....."),
  "`": pic(".#...", "..#..", ".....", ".....", "....."),
  "{": pic("..##.", "..#..", ".#...", "..#..", "..##."),
  "|": pic("..#..", "..#..", "..#..", "..#..", "..#.."),
  "}": pic(".##..", "..#..", "...#.", "..#..", ".##.."),
  "~": pic(".....", ".#..#", "#.#.#", "#..#.", "....."),
  "\n": pic("....#", "....#", ".#..#", "#####", ".#..."),
  "\t": pic(".....", "..#.#", "#####", "..#.#", "....."),
};
export const BLOCK_TILE = pic("#####", "#...#", "#.#.#", "#...#", "#####");
const BLOCK_INK = 5;
/** Brackets inside brackets: black, red, green, orange, as the frames are. */
export const DEPTH_INKS = [1, 2, 4, 5];

/** A whole number written plainly, small enough for a number square. */
export const plainNumber = (t) => /^(0|[1-9]\d*)$/.test(t) && BigInt(t) < SEED_LIMIT;
/** An 11 by 11 square around the seed of a number: `edge` is its outline, as rows of '#' and '.'. */
function square(value, dotted) {
  const inner = numberRows(BigInt(value)), edge = dotted ? "#.#.#.#.#.#" : "###########";
  return [edge, ...inner.map((r, i) => { const side = dotted && i % 2 === 0 ? "." : "#"; return side + r + side; }), edge];
}

/**
 * The tiles of one part: [{ ch, rows, ink }]. rows hold '.', '#' (drawn in
 * `ink`) and the digits 2 to 5, which are inks themselves.
 *   a letter or digit   its 5 by 5 seed, in the first colour of the part, or black in a word
 *   a sign              its picture, in black
 *   any other character a dotted square around the seed of its number in Unicode
 *   a plain number      a square around its seed
 */
export function tilesOf(part) {
  const [first] = colourway(part.text), ink = part.kind === "word" ? 1 : first;
  if (part.kind === "block") return [{ ch: "", rows: BLOCK_TILE, ink: BLOCK_INK }];
  if (part.kind === "number" && plainNumber(part.text)) return [{ ch: part.text, rows: square(part.text, false), ink }];
  return [...part.text].map((ch) => {
    if (ALPHABET.includes(ch)) return { ch, rows: letterRows(ch).map((r) => r.replace(/A/g, "#")), ink };
    if (SIGNS[ch]) return { ch, rows: SIGNS[ch], ink: 1 };
    return { ch, rows: square(ch.codePointAt(0), true), ink: part.kind === "sign" ? 1 : ink };
  });
}

const clip = (t, n = 48) => { t = t.replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n - 1) + "…" : t; };
/** What a tile stands for, in words: `ch` is its character, or the number it is the square of, and `part` the part it belongs to. */
export function sayTile(ch, part) {
  if (part.kind === "block") return "The statements inside. Each has a motif of its own in the pattern.";
  if (part.kind === "number" && plainNumber(part.text)) return `The number ${part.text}, drawn as its number square.`;
  if (part.kind === "sign") {
    const role = /[([{]$/.test(part.text) ? ", which opens a bracket" : /^[)\]}]/.test(part.text) ? ", which closes a bracket" : "";
    return part.text.length > 1 ? `The character ${ch}, in the sign ${part.text}${role}.` : `The sign ${part.text}${role}.`;
  }
  const what = { " ": "A space", "\n": "A line break", "\t": "A tab" }[ch] || `The character ${ch}`;
  const kind = { name: "the name", word: "the word", text: "the text", note: "the comment", number: "the number" }[part.kind];
  return `${what}, in ${kind} ${clip(part.text)}`;
}

// The line under a part says what kind it is.
//   name    a solid line in its second colour        word    a solid black line
//   text    a dotted line in its second colour       note    a dotted black line
//   number  a dashed line in its second colour, when it is spelled out; a number square has none
//   sign    no line
const SOLID = 0, DOTTED = 1, DASHED = 2;
/** The line under a part: [ink, dash], or null if it has none. */
export function lineOf(part) {
  const second = colourway(part.text)[1];
  switch (part.kind) {
    case "name": return [second, SOLID];
    case "word": return [1, SOLID];
    case "text": return [second, DOTTED];
    case "note": return [1, DOTTED];
    case "number": return plainNumber(part.text) ? null : [second, DASHED];
    default: return null;
  }
}
/** Whether cell `i` of such a line is drawn. */
export const dashed = (dash, i) => (dash === DOTTED ? i % 2 === 0 : dash === DASHED ? i % 4 < 3 : true);

const CUT = pic(".....", ".....", ".....", ".....", "#.#.#");      // there is more of it
/**
 * A few parts side by side as a small grid { w, h, cells }, each with its line below: a piece of a value in the editor.
 * Of a long part only the first tiles are drawn. Without a square in it, it is as high as a tile and its line.
 */
export function partGrid(parts, most = 12) {
  const all = parts.flatMap((part) => { const tiles = tilesOf(part), line = lineOf(part); return (tiles.length > most ? [...tiles.slice(0, most - 1), { rows: CUT, ink: 1 }] : tiles).map((t, i, list) => ({ ...t, line, end: i === list.length - 1 })); });
  const w = all.reduce((sum, t) => sum + t.rows[0].length + 1, 1), tall = Math.max(...all.map((t) => t.rows.length)), h = Math.max(tall, 5) + 4, cells = new Uint8Array(w * h);
  let x = 1, from = 1, was = null;
  for (const t of all) {
    if (t.line !== was) from = x;
    was = t.line;
    t.rows.forEach((row, y) => [...row].forEach((c, dx) => { if (c !== ".") cells[(1 + tall - t.rows.length + y) * w + x + dx] = c === "#" ? t.ink : +c; }));
    const wide = t.rows[0].length + (t.end ? 0 : 1);
    if (t.line) for (let dx = 0; dx < wide; dx++) if (dashed(t.line[1], x - from + dx)) cells[(h - 2) * w + x + dx] = t.line[0];
    x += t.rows[0].length + 1;
  }
  return { w, h, cells };
}

/**
 * Draw the parts of a statement on a page `width` cells wide.
 * Returns { w, h, cells, tiles }: a grid of colour numbers like a pattern's, and for every tile
 * { x, y, w, h, ch, part } with `part` the index of its part.
 *
 * Tiles run left to right and wrap. Under each row of tiles is the line of each part, and under
 * that one line for every bracket the tile sits inside, so brackets inside brackets stack up.
 */
export function drawInside(parts, { width = 72 } = {}) {
  const MARGIN = 2, avail = width - 2 * MARGIN;
  // 1. place the tiles in rows
  const rows = [[]];
  let x = MARGIN;
  const newRow = () => { rows.push([]); x = MARGIN; };
  parts.forEach((part, index) => {
    const tiles = tilesOf(part), wide = tiles.reduce((s, t) => s + t.rows[0].length + 1, -1);
    if (x > MARGIN && x + wide > MARGIN + avail && wide <= avail) newRow();        // keep a part whole where it fits on one row
    tiles.forEach((t, k) => {
      const w = t.rows[0].length;
      if (x > MARGIN && x + w > MARGIN + avail) newRow();
      rows.at(-1).push({ ...t, x, w, h: t.rows.length, part: index, depth: part.depth || 0, startsPart: k === 0 });
      x += w + 1;
    });
    x += 2;                                             // three cells between parts, one between the tiles of a part
  });
  // 2. draw row by row
  const lines = [];
  const set = (cx, cy, ink) => { while (lines.length <= cy) lines.push(new Uint8Array(width)); if (cx >= 0 && cx < width) lines[cy][cx] = ink; };
  const tiles = [];
  let y = MARGIN;
  for (const row of rows) {
    if (!row.length) continue;
    const tall = Math.max(...row.map((t) => t.h)), deep = Math.max(...row.map((t) => t.depth));
    const lineY = y + tall + 1, depthY = lineY + 2;
    row.forEach((t, i) => {
      const top = y + tall - t.h;
      t.rows.forEach((r, dy) => { for (let dx = 0; dx < t.w; dx++) { const c = r[dx]; if (c !== ".") set(t.x + dx, top + dy, c === "#" ? t.ink : +c); } });
      tiles.push({ x: t.x, y: top, w: t.w, h: t.h, ch: t.ch, part: t.part });
      const next = row[i + 1], line = lineOf(parts[t.part]);
      if (line) {                                       // the part's line, carried across the gap to its next tile
        const [ink, dash] = line, first = row.find((o) => o.part === t.part).x;
        const end = next && next.part === t.part ? next.x : t.x + t.w;
        for (let cx = t.x; cx < end; cx++) if (dashed(dash, cx - first)) set(cx, lineY, ink);
      }
      for (let level = 1; level <= t.depth; level++) {  // one line for each bracket it is inside
        const end = next && next.depth >= level ? next.x : t.x + t.w;
        for (let cx = t.x; cx < end; cx++) set(cx, depthY + level - 1, DEPTH_INKS[(level - 1) % DEPTH_INKS.length]);
      }
    });
    y = (deep ? depthY + deep : lineY + 1) + 2;
  }
  const h = Math.max(y, MARGIN * 2 + 5), cells = new Uint8Array(width * h);
  lines.forEach((line, r) => { if (r < h) cells.set(line, r * width); });
  return { w: width, h, cells, tiles };
}
