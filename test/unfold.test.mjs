// Looking inside a motif in 3D (site/unfold.js): every character of the statement has a tile there, in the order it is read
// and with the picture it has on paper; all of it is in view from where one stands; what is in brackets is nearer; and no
// two tiles, and no two rows, lie on each other.
import { readFileSync } from "node:fs";
import { parser as python } from "@lezer/python";
import { parser as javascript } from "@lezer/javascript";
import { colourway, strandsOf } from "../site/pattern.js";
import { makeParsers, readCode } from "../site/read.js";
import { MOST_SIGNS, partsOf } from "../site/strand.js";
import { partsAt, sayTile, tilesOf } from "../site/inside.js";
import { unfold } from "../site/unfold.js";
import { EYE, STITCH } from "../site/brush.js";
import { SOLIDS } from "../site/solid.js";
import { SAMPLES } from "../site/samples.js";
import { noteOf } from "../site/sound.js";
import { FIXTURES } from "./fixtures.mjs";

let fails = 0;
const check = (ok, what, got) => { if (!ok) { fails++; console.log("FAIL", what, got === undefined ? "" : `\n   got ${JSON.stringify(got)?.slice(0, 600)}`); } };
const parsers = makeParsers(python, javascript), py = (text) => partsAt(readCode(parsers, text, "python").tree, text, 0).parts;
const far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const VIEWS = { "a tablet on its side": { wide: 0.77, high: 0.577, above: 0.11, below: 0.16 }, "a phone held upright": { wide: 0.41, high: 0.84, above: 0.12, below: 0.09 }, "a phone on its side": { wide: 1.15, high: 0.577, above: 0.23, below: 0.18 }, "a headset": { wide: 0.75, high: 0.6 } };
const WIDEST = 0.98;                                   // how much of the view the tiles may reach across

// ---- every statement of the samples, from every side
const files = { ...Object.fromEntries(Object.entries(SAMPLES).map(([name, s]) => [name, [s.code, s.lang]])), ...Object.fromEntries(Object.entries(FIXTURES).map(([name, s]) => [name, [s.code, s.lang]])), "inside.js": [readFileSync(new URL("../site/inside.js", import.meta.url), "utf8"), "javascript"] };
let many = 0;
for (const [name, [text, lang]] of Object.entries(files)) {
  const { tree, ir } = readCode(parsers, text, lang), bad = { order: [], pictures: [], view: [], touch: [], room: [], rows: [], nearer: [] };
  for (const { items, fn, at, cw } of strandsOf(ir).strands) for (const sign of [...(fn ? [{ at, cw }] : []), ...items.filter((i) => i.rows)]) {
    const { parts } = partsAt(tree, text, sign.at), tiles = parts.flatMap((p, part) => tilesOf(p).map((t) => ({ ...t, part })));
    many++;
    for (const [n, [view, seen]] of Object.entries(VIEWS).entries()) {
      if (n !== many % 4 && tiles.length < 400) continue;      // each from one of the sides, and the long ones from all
      const woven = many % 3 !== 0, yaw = many * 0.7, h = unfold(parts, { cw: sign.cw, yaw, woven, ...seen }), { signs, lines, back } = h, what = [view, woven, text.slice(sign.at, sign.at + 40)];
      // nothing left out, each with the picture it has on paper, numbered as they are read: along a row, then the next one below
      if (signs.length !== Math.min(tiles.length, MOST_SIGNS) || h.held + h.left !== tiles.length || signs.some((o, k) => o.slice !== k || o.item.ch !== tiles[k].ch || o.item.part !== tiles[k].part)) bad.order.push(what);
      if (signs.some(({ item }, k) => item.rows.some((row, y) => row.some((ink, x) => { const c = tiles[k].rows[y][x]; return ink !== (c === "." ? 0 : c === "#" ? tiles[k].ink : +c); })))) bad.pictures.push(what);
      const row = new Map(lines.flatMap((l) => l.pieces.map((p) => [p, l]))), of = signs.map((o) => row.get(o.item));
      if (of.some((l, k) => k && (l.nth < of[k - 1].nth || (l === of[k - 1] ? signs[k].item.x < signs[k - 1].item.x + signs[k - 1].item.w + 1 : l.nth !== of[k - 1].nth + 1)))) bad.order.push([...what, "rows"]);
      // seen from where one stands: straight ahead is the side it was opened on, and all of it is in view
      const stand = [EYE[0] - Math.sin(yaw) * back, EYE[1], EYE[2] + Math.cos(yaw) * back], look = (p) => { const v = p.map((w, q) => w - stand[q]), ahead = v[0] * Math.sin(yaw) - v[2] * Math.cos(yaw); return [(v[0] * Math.cos(yaw) + v[2] * Math.sin(yaw)) / ahead / seen.wide, v[1] / ahead / seen.high, ahead]; };
      const views = signs.map((o) => look(o.at));
      const { above = 0.1, below = 0.1 } = seen;           // nothing is behind the words or the buttons, but for the very edge, which is nearer
      if (views.some(([x, y, ahead]) => ahead < 1.2 || Math.abs(x) > WIDEST || y > 1.06 - 2 * above || y < -1.06 + 2 * below) && back < 12.4) bad.view.push([...what, Math.max(...views.map((v) => Math.abs(v[0]))), Math.max(...views.map((v) => v[1])), Math.min(...views.map((v) => v[1]))]);
      if (views[0][0] > 0.02 && lines.length > 1) bad.view.push([...what, "begins on the left"]);
      // in the room, never in anybody's face, and not on each other
      if (signs.some((o) => far(o.at, EYE) < 1.7 || Math.max(...o.at.map((w, q) => Math.abs(w - EYE[q]))) > 19.5)) bad.room.push([...what, Math.min(...signs.map((o) => far(o.at, EYE)))]);
      let close = 9;
      signs.forEach((a, i) => { for (let j = i + 1; j < signs.length; j++) { const b = signs[j]; if (of[i] !== of[j] || j - i < 4) close = Math.min(close, far(a.at, b.at) / STITCH - (a.item.w + b.item.w) / 2); } });
      if (close < 0.9) bad.touch.push([...what, close]);
      // the cloth of two rows: the lower edge of one is above the upper edge of the next, as the eye sees them
      const edge = (l, side) => Array.from({ length: Math.ceil(l.n / 6) }, (_, i) => { const u = Math.min(l.n, i * 6), at = [0, 1, 2].map((q) => l.path.at[u * 3 + q] + (woven ? side * l.path.across[u * 3 + q] * (Math.max(4, ...l.frames.filter((f) => u >= f.from - 2 && u <= f.to + 2).map((f) => f.half)) + 8) * STITCH : 0)), v = at.map((w, q) => w - EYE[q]); return [u, Math.atan2(v[1], Math.hypot(v[0], v[2]))]; });
      lines.slice(1).forEach((l, i) => { const upper = new Map(edge(lines[i], -1)); for (const [u, rise] of edge(l, 1)) if (upper.has(u) && upper.get(u) - rise < (woven ? 0.5 : 5) * STITCH / 14) bad.rows.push([...what, i, u, (upper.get(u) - rise) / STITCH * 10]); });
      // as in a book, no row begins with a comma or a bracket that closes, and none ends with one that opens, unless it is so narrow that there is no room for anything else
      const least = Math.max(...parts.map((p) => tilesOf(p).reduce((s, t) => s + t.rows[0].length + 2, 0)));
      if (least < Math.max(...lines.map((l) => l.n)) / 3) lines.forEach((l, i) => { const t = l.pieces.filter((p) => p.k !== undefined), first = parts[t[0].part], last = parts[t[t.length - 1].part]; if (first.kind === "sign" && i && /^[)\]},;]/.test(first.text) && !/^[)\]},;]/.test(parts[t[0].part - 1].text) || (last.kind === "sign" && i < lines.length - 1 && /[([{]$/.test(last.text))) bad.rows.push([...what, i, first.text, last.text]); });
      // brackets come nearer, and further for each one inside
      const depth = (o) => parts[o.item.part].depth, spot = (o) => { const l = row.get(o.item), u = Math.round(o.item.x + o.item.w / 2); return l.near[u]; };
      const nears = signs.map((o) => [depth(o), spot(o)]);
      if (nears.some(([d, z]) => (d === 0 ? z > 2.5 : z < d * 0.9)) || nears.some(([, z]) => z > 14.1)) bad.nearer.push([...what, nears.slice(0, 20)]);
    }
  }
  check(!bad.order.length, `${name}: every character has a tile, in the order it is read`, bad.order.slice(0, 4));
  check(!bad.pictures.length, `${name}: the tiles are those of the picture on paper`, bad.pictures.slice(0, 4));
  check(!bad.view.length, `${name}: the whole statement is in view`, bad.view.slice(0, 4));
  check(!bad.room.length, `${name}: it hangs in the room, and not in anybody's face`, bad.room.slice(0, 4));
  check(!bad.touch.length, `${name}: no two tiles touch`, bad.touch.slice(0, 4));
  check(!bad.rows.length, `${name}: the rows lie one below the other, and are broken as in a book`, bad.rows.slice(0, 4));
  check(!bad.nearer.length, `${name}: what is in brackets comes nearer`, bad.nearer.slice(0, 2));
}
check(many > 150, "there were enough statements to try", many);

// ---- the shapes, in all three patterns
const DEEP = "result = merge(sort(half[:mid], key=lambda a: (a[0], -a[1])), {\"rows\": [1, 2, 144]}, café=0.5)  \n", LONG = `words = [${Array.from({ length: 200 }, (_, i) => `"w${i}"`).join(", ")}]\n`;
for (const [name, text] of Object.entries({ "a statement with brackets": DEEP, "a loop": "for item in items:\n    print(item)\n", "a very long one": LONG })) for (let look = 0; look < 3; look++) {
  const parts = py(text), h = unfold(parts, { cw: [2, 5, 3], woven: look === 0 }), all = partsOf(h, { look }), ids = new Set(all.map((p) => `${p.nth} ${p.from}`)), seen = [];
  const level = (o) => Math.abs(o.at[1] - EYE[1]) < 1;      // higher up and lower down the cloth leans back
  let bad = 0;
  for (const p of all) {
    const s = p.build();
    if (s.marks.length !== p.to - p.from || s.marks.some((m, i) => i && m < s.marks[i - 1]) || s.marks[s.marks.length - 1] !== s.faces.length / 3 || s.at.some((v) => !Number.isFinite(v)) || s.ink.some((i) => (i & 7) > 5) || s.faces.some((f) => f >= s.at.length / 3)) bad++;
    for (const c of s.crowd) { seen.push(c.slice); const o = h.signs[c.slice]; if (far(c.at, o.at) > 0.12 || (level(o) && Math.abs(c.at[1] - o.at[1]) > 0.035) || c.name !== (o.item.cw ? noteOf(o.item.cw) : 12) || c.kind !== (o.item.w > 5 ? "medal" : "chord")) bad++; }
  }
  // the blocks of a tile lie round its middle: letters are even, so the middle of all their blocks is the middle of the tile
  for (const p of all) { const s = p.build(); s.crowd.forEach((c, i) => { const o = h.signs[c.slice], from = i ? s.marks[i - 1] : 0, high = [Infinity, -Infinity]; for (let t = from * 3; t < s.marks[i] * 3; t++) { const f = s.faces[t]; if (s.slot[f] && (look || !s.seam[f])) { const y = s.at[f * 3 + 1]; high[0] = Math.min(high[0], y); high[1] = Math.max(high[1], y); } } if (level(o) && /^[a-z0-9]$/.test(o.item.ch) && Math.abs((high[0] + high[1]) / 2 - o.at[1]) > 0.04) bad++; }); }
  check(bad === 0 && ids.size === all.length && String(seen.sort((a, b) => a - b)) === String(h.signs.map((o) => o.slice)), `${name}, ${SOLIDS[look]}: the parts are sound, and the disco knows every tile`, [bad, ids.size, all.length, seen.length]);
}
{ // of a very long one there is as much as there is room for, and it says how much that is
  const parts = py(LONG), h = unfold(parts, { cw: [2, 5, 3] }), tiles = parts.reduce((sum, p) => sum + tilesOf(p).length, 0);
  check(h.held === MOST_SIGNS && h.left === tiles - MOST_SIGNS && h.left > 100 && h.lines[h.lines.length - 1].frames[0].goes && h.lines.every((l) => l.frames.length), "a very long statement is cut where the room ends, and its bracket stays open", [h.held, h.left]);
  check(unfold(py(LONG), { cw: [2, 5, 3], wide: 0.41, high: 0.84 }).back > 6 && h.far <= 13, "it is looked at from further away", [h.far, h.back]);
}
const one = { cw: [2, 5, 3], ...VIEWS["a tablet on its side"] };
{ // the line under a part, and frames round brackets that go on from row to row
  const parts = py(DEEP), h = unfold(parts, { cw: [2, 5, 3] }), under = (t) => h.lines.flatMap((l) => l.pieces.filter((p) => p.kind === "under" && p.x >= t.x && p.x < t.x + t.w && l.pieces.includes(t))), of = (word) => { const i = parts.findIndex((p) => p.text === word); return h.signs.filter((o) => o.item.part === i).map((o) => o.item); };
  const name = of("merge").flatMap(under), text = of('"rows"').flatMap(under), word = of("lambda").flatMap(under), number = of("0.5").flatMap(under);
  check(name.length === 5 && name.every((p) => p.dash === 0 && p.ink === colourway("merge")[1]) && word.every((p) => p.dash === 0 && p.ink === 1) && text.every((p) => p.dash === 1 && p.ink === colourway('"rows"')[1]) && number.every((p) => p.dash === 2) && !of("144").flatMap(under).length && !of("=").flatMap(under).length, "the line under a part says what kind it is", [name, text, word, number].map((l) => l.map((p) => [p.ink, p.dash])));
  check(name.every((p, i) => i === 4 || p.x + p.w === name[i + 1].x) && String(text.map((p) => p.first)) === String(text.map((p) => p.x - text[0].x)), "it goes on from tile to tile, and its dots with it", name.map((p) => [p.x, p.w]));
  const frames = h.lines.map((l) => l.frames.map((f) => `${f.ink}${f.half}${f.goes ? "+" : ""}`).join(" ")), bars = h.lines.flatMap((l) => l.pieces.filter((p) => p.kind === "bar"));
  check(bars.length === 2 * parts.filter((p) => p.kind === "sign" && /[([{]$/.test(p.text)).length && bars.filter((p) => p.end).length * 2 === bars.length && h.lines.every((l) => l.frames.every((f) => f.goes === (f.from === 0 || f.to === l.n))) && frames.some((f) => f.includes("+")), "every bracket has a frame with a beginning and an end, open where it goes on in the next row", [bars.length, frames]);
  check(h.lines[0].frames.map((f) => f.ink).slice(0, 3).join() === "1,2,4", "brackets inside brackets: black, red, green", h.lines[0].frames.map((f) => f.ink));
  check(h.lines.every((l) => l.pieces.filter((p) => p.kind === "bar").every((b) => l.frames.some((f) => f.ink === b.ink && f.half === b.half && (b.end ? f.to - 1 : f.from) === b.x))), "the bars stand at both ends of a frame");
  // nearer to the eye by four stitches for each bracket, in one row
  const deep = unfold(py("a = f(b, g(c, h(d)))\n"), { cw: [2, 5, 3] }), drum = (deep.far + deep.back) * 2.2;
  const comes = (ch) => {                              // how much nearer it is than the page in that direction, which is a piece of a drum
    const v = deep.signs.find((o) => o.item.ch === ch).at.map((w, q) => w - EYE[q]), page = (t) => [Math.sin(t) * drum, deep.far - (1 - Math.cos(t)) * drum];
    let lo = -0.7, hi = 0.7;
    for (let i = 0; i < 40; i++) { const t = (lo + hi) / 2, [x, z] = page(t); if (x / z < v[0] / -v[2]) lo = t; else hi = t; }
    return (Math.hypot(...page(lo)) - Math.hypot(v[0], v[2])) / STITCH;
  }, near = ["f", "b", "c", "d"].map(comes);
  check(near.every((v, depth) => Math.abs(v - 1.2 - 4 * depth) < 0.8), "every bracket brings what is in it four stitches nearer", near);
  // a square has no line under it, as it reaches down to where that would be; and a long word is broken where the row ends
  check(of("café").flatMap(under).length === 3 && of("café")[3].w === 11, "a character without a tile of its own is a square of its number, with no line through it", of("café").map((t) => t.w));
  const long = unfold(py(`x = "${"a".repeat(200)}"\n`), one);
  check(long.lines.length > 3 && long.far + long.back < 12, "what is too long for a row goes on in the next", [long.lines.length, long.far]);
  check(of("merge").every((t) => noteOf(t.cw) === noteOf(colourway("merge"))) && [...of("lambda"), ...of("=")].every((t) => t.cw === null), "a name has the note of its colours, and what is black has none");
  const odd = unfold(py("f(a, b(c\n"), { cw: [2, 5, 3] }), shut = unfold([{ kind: "sign", at: 0, text: ")", depth: 0 }], { cw: [2, 5, 3] });
  check(odd.signs.length === 7 && odd.lines[0].frames.map((f) => [f.ink, f.half, f.goes]).join("|") === "1,8,true|2,6,true" && shut.signs.length === 1 && !shut.lines[0].frames.length, "a bracket that is never closed, or never opened, does no harm", [odd.lines[0].frames, shut.lines[0].frames]);
  check(unfold([], { cw: [2, 5, 3] }).signs.length === 0 && partsOf(unfold([], { cw: [2, 5, 3] })).length === 0, "nothing opened is nothing");
}
{ // it hangs where one looks, as large as the view can hold it; without cloth the rows are closer together and larger
  const parts = py(DEEP), h = unfold(parts, one), turned = unfold(parts, { ...one, yaw: 1.2 }), string = unfold(parts, { ...one, woven: false }), upright = unfold(parts, { ...one, ...VIEWS["a phone held upright"] });
  const middle = (g) => { const xs = g.lines.map((l) => [0, 1, 2].map((q) => (l.path.at[q] + l.path.at[l.n * 3 + q]) / 2)); return xs[0]; }, way = (p) => Math.atan2(p[0] - EYE[0], -(p[2] - EYE[2]));
  check(Math.abs(way(middle(turned)) - way(middle(h)) - 1.2) < 1e-6 && turned.signs.length === h.signs.length, "it hangs where the view is turned to", way(middle(turned)) - way(middle(h)));
  check(string.far < h.far * 0.75 && string.lines.length > h.lines.length && upright.lines.length > h.lines.length && Math.max(...upright.lines.map((l) => l.n)) < Math.max(...h.lines.map((l) => l.n)), "its rows fit the view, and the pattern", [h, string, upright].map((g) => [g.far, g.lines.length]));
  // between the words at the top and the buttons at the foot of the view, whichever takes more room
  const level = (how) => { const g = unfold(py("total = price\n"), { ...one, ...how }), ys = g.lines.map((l) => (l.path.at[1] - EYE[1]) / g.far / one.high); return (ys[0] + ys[ys.length - 1]) / 2; };
  check(Math.abs(level({ above: 0.1, below: 0.2 }) - 0.1) < 0.02 && Math.abs(level({ above: 0.25, below: 0.1 }) + 0.15) < 0.02, "it hangs in the middle of what is free of the view", [level({ above: 0.1, below: 0.2 }), level({ above: 0.25, below: 0.1 })]);
  const keys = (g, how) => partsOf(g, how).map((p) => p.key).join();
  check(keys(h) === keys(unfold(parts, one)) && keys(h) !== keys(turned) && keys(h) !== keys(unfold(py(DEEP.replace("144", "145")), one)), "what has not changed need not be built again");
}
{ // for a printer: closed on all sides, and all of a row hangs together
  const h = [0, 1, 2].map((look) => unfold(py(DEEP), { cw: [2, 5, 3], woven: look === 0 }));
  for (let look = 0; look < 3; look++) {
    let open = 0;
    const edges = new Map(), boxes = new Map();         // boxes: the blocks of each row, as [lowest, highest] corner along the three axes
    for (const p of partsOf(h[look], { look })) {
      const s = p.cast();
      for (let t = 0; t < s.faces.length; t += 3) for (let e = 0; e < 3; e++) { const a = s.faces[t + e], b = s.faces[t + (e + 1) % 3], name = (i) => `${Math.round(s.at[i * 3] * 2e4)} ${Math.round(s.at[i * 3 + 1] * 2e4)} ${Math.round(s.at[i * 3 + 2] * 2e4)}`, k = name(a) + "," + name(b), back = name(b) + "," + name(a); if (edges.get(back) > 0) edges.set(back, edges.get(back) - 1); else edges.set(k, (edges.get(k) || 0) + 1); }
      if (look) for (let c = 0; c < s.at.length / 3; c += 8) { const all = Array.from({ length: 8 }, (_, i) => [0, 1, 2].map((q) => s.at[(c + i) * 3 + q])); (boxes.get(p.nth) || boxes.set(p.nth, []).get(p.nth)).push([[0, 1, 2].map((q) => Math.min(...all.map((v) => v[q]))), [0, 1, 2].map((q) => Math.max(...all.map((v) => v[q])))]); }
    }
    for (const n of edges.values()) open += n;
    check(open === 0, `for a printer, ${SOLIDS[look]}: closed on all sides`, open);
    if (!look) continue;
    const apart = [...boxes.values()].map((list) => { const seen = new Uint8Array(list.length), wait = [0]; seen[0] = 1; let n = 1; while (wait.length) { const [lo, hi] = list[wait.pop()]; list.forEach(([a, b], j) => { if (!seen[j] && [0, 1, 2].every((q) => a[q] <= hi[q] + 1e-4 && b[q] >= lo[q] - 1e-4)) { seen[j] = 1; n++; wait.push(j); } }); } return list.length - n; });
    check(apart.every((n) => n === 0), `for a printer, ${SOLIDS[look]}: each row hangs together`, apart);
  }
}
{ // the words for a tile
  const parts = py("total = f(\"a b\", 24, 0.5)  # why\n"), said = (text, ch) => sayTile(ch, parts.find((p) => p.text === text));
  check(said("total", "t") === "The character t, in the name total" && said("=", "=") === "The sign =." && said("(", "(") === "The sign (, which opens a bracket." && said(")", ")") === "The sign ), which closes a bracket." && said("24", "24") === "The number 24, drawn as its number square." && said('"a b"', " ") === 'A space, in the text "a b"' && said("0.5", "5") === "The character 5, in the number 0.5", "what a tile stands for is said in words", parts.map((p) => p.text));
}
console.log(fails ? `unfold: ${fails} FAILED` : `unfold: all passed (${many} statements)`);
process.exit(fails ? 1 : 0);
