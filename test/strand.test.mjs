// Code in 3D (site/strand.js): every statement has a place, in the order it is read; a loop is a ring; what is inside a
// block is nearer; nothing lies on anything else; and the motifs are those of the flat drawing.
import { readFileSync } from "node:fs";
import { parser as python } from "@lezer/python";
import { parser as javascript } from "@lezer/javascript";
import { buildPattern, strandsOf, toIR } from "../site/pattern.js";
import { MOST_SIGNS, hang, partsOf } from "../site/strand.js";
import { EYE, STITCH } from "../site/brush.js";
import { SOLIDS } from "../site/solid.js";
import { SAMPLES } from "../site/samples.js";
import { noteOf } from "../site/sound.js";

let fails = 0;
const check = (ok, what, got) => { if (!ok) { fails++; console.log("FAIL", what, got === undefined ? "" : `\n   got ${JSON.stringify(got)?.slice(0, 600)}`); } };
const site = (name) => [readFileSync(new URL("../site/" + name, import.meta.url), "utf8"), "javascript"];
const irOf = ([code, lang]) => toIR((lang === "python" ? python : javascript).parse(code), code, lang);
const py = (code) => irOf([code, "python"]), hung = (code) => hang(strandsOf(py(code)));
const far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), away = (at) => far(at, EYE);
const NESTED = `def grid(rows):
    total = 0
    for row in rows:
        start = 1
        for cell in row:
            total += cell
        for other in row:
            total -= other
            if other:
                print(other)
    while total:
        total -= 1
    return total
`;
const FILES = { ...Object.fromEntries(Object.entries(SAMPLES).map(([name, s]) => [name, [s.code, s.lang]])), nested: [NESTED, "python"], "brush.js": site("brush.js"), "github.js": site("github.js"), "studio.js": site("studio.js"), "sound.js": site("sound.js") };

for (const [name, file] of Object.entries(FILES)) {
  const ir = irOf(file), program = strandsOf(ir), h = hang(program), flat = buildPattern(ir, { style: "detail", width: 80 });

  // the motifs: what the flat drawing has at the same statement, where that is not drawn double
  const drawn = new Map();
  for (const b of flat.boxes) if (!b.band && b.w <= 9) (drawn.get(`${b.at} ${b.glyph}`) || drawn.set(`${b.at} ${b.glyph}`, []).get(`${b.at} ${b.glyph}`)).push(Array.from({ length: 9 }, (_, y) => Array.from(flat.cells.subarray((b.y + ((b.h - 9) >> 1) + y) * flat.w + b.x, (b.y + ((b.h - 9) >> 1) + y) * flat.w + b.x + b.w))));
  let same = 0, other = 0, black = 0;
  for (const s of program.strands) for (const i of s.items) if (i.kind === "sign") {
    const there = drawn.get(`${i.at} ${i.glyph}`);
    if (!there) continue;
    const mine = i.rows.map((row) => Array.from(row, (ink) => (i.twice ? (ink === 1 ? 0 : ink || 1) : ink)));      // on black, black and paper change places
    if (there.some((one) => String(one) === String(mine))) same++; else other++;      // two statements can begin at one place, as in `let a = 1, b = 2`
    black += i.twice;
  }
  check(same > 5 && other === 0, `${name}: the motifs are those of the flat drawing`, [same, other]);
  check((black > 0) === (flat.stats.repeatShare > 0) && program.stats.repeatShare === flat.stats.repeatShare && program.stats.statements === flat.stats.statements, `${name}: what repeats is marked where the flat drawing marks it`, [black, flat.stats.repeatShare]);

  // every statement once, in the order it is read
  const { signs } = h, places = signs.map((o) => o.item.at);
  check(signs.every((o, k) => o.slice === k) && (file[1] !== "python" || places.every((at, k) => k === 0 || at >= places[k - 1])), `${name}: the signs are numbered in the order they are read`);
  const wanted = program.strands.flatMap((s) => [...(s.fn ? [s.at] : []), ...s.items.filter((i) => i.kind === "sign" && i.glyph !== "comment" && i.glyph !== "doc").map((i) => i.at)]), got = signs.filter((o) => o.kind === "star" || (o.kind === "sign" && o.item.glyph !== "comment" && o.item.glyph !== "doc")).map((o) => o.item.at);
  check(String(got) === String(wanted.slice(0, got.length)) && got.length === h.held && h.held + h.left === wanted.length, `${name}: no statement is left out, except at the end of a very long program`, [got.length, wanted.length, h.held, h.left]);
  check(h.left === 0 || name === "studio.js" || name === "sound.js", `${name}: a program of ordinary length hangs there whole`, h.left);

  // the room: not too high, not too near, and never two signs in one place
  const ys = h.lines.flatMap((l) => Array.from({ length: l.path.n + 1 }, (_, u) => l.path.at[u * 3 + 1])), low = Math.min(...ys), high = Math.max(...ys);
  check(signs.length <= MOST_SIGNS && high - low < 18.5 && high < 10 && low > -17, `${name}: it stays in the room`, [low, high]);
  check(signs.every((o) => away(o.at) > 2.8 && away(o.at) < 20), `${name}: nothing hangs in the face of whoever stands in the middle`, Math.min(...signs.map((o) => away(o.at))));
  let close = [9];
  for (let a = 0; a < signs.length; a++) for (let b = a + 1; b < signs.length; b++) { const d = far(signs[a].at, signs[b].at) / STITCH, room = (signs[a].item.w + signs[b].item.w) / 2; if (d - room < close[0]) close = [d - room, a, b, signs[a].item.glyph, signs[b].item.glyph]; }
  check(close[0] > 0.4, `${name}: no two signs touch`, close);

  // a wreath covers no sign that is not on it: seen from the middle, none lies behind its cloth
  const rings = h.lines.filter((l) => l.round), middles = rings.map((l) => { let x = 0, y = 0, z = 0; for (let u = l.wings; u < l.wings + l.n; u++) { x += l.path.at[u * 3]; y += l.path.at[u * 3 + 1]; z += l.path.at[u * 3 + 2]; } return [x / l.n, y / l.n, z / l.n]; });
  const hidden = [];
  rings.forEach((l, i) => {
    const mine = new Set(l.pieces), m = middles[i], r = l.n / (2 * Math.PI) + Math.max(...l.frames.filter((f) => !f.depth).map((f) => f.half)) + 6, d = m.map((v, q) => v - EYE[q]), long = Math.hypot(...d);
    for (const o of signs) { if (mine.has(o.item)) continue; const v = o.at.map((w, q) => w - EYE[q]), along = (v[0] * d[0] + v[1] * d[1] + v[2] * d[2]) / long; if (along < long) continue; const t = long / along, off = far(v.map((w) => w * t), d) / STITCH; if (off < r - 0.5) hidden.push([i, o.slice, +off.toFixed(1), +r.toFixed(1)]); }
  });
  check(hidden.length <= Math.floor(signs.length / 100), `${name}: seen from the middle, no wreath hides a sign of the strand`, hidden.slice(0, 6));

  // nor does it lie on another wreath, or on a strand it does not stand on, except for the few stitches by which one is pinned to the other: all as it is seen from the middle
  const rim = (l) => l.n / (2 * Math.PI) + Math.max(...l.frames.filter((f) => !f.depth).map((f) => f.half)) + 8, wide = (i) => Math.atan(rim(rings[i]) * STITCH / away(middles[i])), over = [];
  const between = (a, b) => { const v = a.map((w, q) => w - EYE[q]), w = b.map((x, q) => x - EYE[q]), dot = v[0] * w[0] + v[1] * w[1] + v[2] * w[2]; return Math.acos(Math.max(-1, Math.min(1, dot / Math.hypot(...v) / Math.hypot(...w)))); };
  for (let i = 0; i < rings.length; i++) for (let j = i + 1; j < rings.length; j++) {
    if (rings[i].pieces.includes(rings[j].stem.head) || rings[j].pieces.includes(rings[i].stem.head)) continue;
    const gap = (between(middles[i], middles[j]) - wide(i) - wide(j)) * away(middles[i]) / STITCH;
    if (gap < -2) over.push([i, j, +gap.toFixed(1)]);
  }
  for (let i = 0; i < rings.length; i++) for (const l of h.lines) if (!l.round) for (let u = 0; u <= l.path.n; u += 3) {
    const gap = (between([0, 1, 2].map((q) => l.path.at[u * 3 + q]), middles[i]) - wide(i)) * away(middles[i]) / STITCH;
    if (gap < 3) { over.push([i, "strand", l.nth, +gap.toFixed(1)]); break; }
  }
  check(over.length === 0, `${name}: no wreath lies on another, nor on the signs of a strand`, over.slice(0, 5));

  // and between one round of the garland and the next there is air, also for the lowest, which are seen from above
  const rows = h.lines.filter((l) => !l.round).flatMap((l) => Array.from({ length: Math.floor(l.path.n / 3) }, (_, i) => {
    const u = i * 3, v = [0, 1, 2].map((q) => l.path.at[u * 3 + q] - EYE[q]), wide = Math.max(4, ...l.frames.filter((f) => u >= f.from - 2 && u <= f.to + 2).map((f) => f.half)) + 8;
    return { turn: Math.atan2(v[0], -v[2]), rise: Math.atan2(v[1], Math.hypot(v[0], v[2])), far: Math.hypot(...v), wide };
  })).sort((a, b) => a.turn - b.turn);
  let air = 99;
  for (let a = 0; a < rows.length; a++) for (let b = a + 1; b < rows.length && (rows[b].turn - rows[a].turn) * rows[a].far / STITCH < 1.5; b++) air = Math.min(air, (Math.abs(rows[a].rise - rows[b].rise) / STITCH - rows[a].wide / rows[a].far - rows[b].wide / rows[b].far) * Math.max(rows[a].far, rows[b].far));
  check(air > 1.5, `${name}: there is air between the rounds`, air);

  // the shapes: whole numbers of everything, in all three patterns
  if (name === "sound.js") continue;
  for (let look = 0; look < 3; look++) {
    const parts = partsOf(h, { look }), ids = new Set(parts.map((p) => `${p.nth} ${p.from}`)), seen = [];
    let bad = 0;
    for (const p of parts) {
      const s = p.build();
      if (s.marks.length !== p.to - p.from || s.marks.some((m, i) => i && m < s.marks[i - 1]) || s.marks[s.marks.length - 1] !== s.faces.length / 3 || s.at.some((v) => !Number.isFinite(v)) || s.ink.some((i) => (i & 7) > 5) || s.faces.some((f) => f >= s.at.length / 3)) bad++;
      for (const c of s.crowd) { seen.push(c.slice); const o = signs[c.slice]; if (far(c.at, o.at) > 0.2 || ![1, 2].includes(c.slot) || c.name !== (["comment", "doc"].includes(o.item.glyph) ? 12 : noteOf(o.item.cw))) bad++; }
    }
    check(bad === 0 && ids.size === parts.length, `${name}, ${SOLIDS[look]}: the parts are sound, each has a name of its own, and each sign knows its note`, [bad, ids.size, parts.length]);
    check(String(seen.sort((a, b) => a - b)) === String(signs.map((o) => o.slice)), `${name}, ${SOLIDS[look]}: the disco knows every sign`, [seen.length, signs.length]);
  }
}

{ // a loop is a ring: what is in it lies in a circle round one place, above the sign of the loop, clockwise from the bottom
  const h = hung("def f(xs):\n    a = 1\n    for x in xs:\n        a += x\n        print(x)\n        b = a\n    return a\n"), [, , loop, first, second, third, last] = h.signs, ring = h.lines.find((l) => l.round);
  check(h.lines.length === 2 && ring.pieces.filter((p) => p.k !== undefined).length === 3 && h.signs.length === 7, "a loop has a wreath, and what it does lies on it", h.lines.map((l) => l.pieces.length));
  const at = (u) => [0, 1, 2].map((q) => ring.path.at[(u + ring.wings) * 3 + q]), middle = [0, 1, 2].map((q) => (at(0)[q] + at(ring.n / 2)[q]) / 2), r = far(at(0), middle);
  check(Array.from({ length: ring.n }, (_, u) => far(at(u), middle)).every((d) => Math.abs(d - r) < 0.02) && far(at(0), at(ring.n)) < 1e-9 && Math.abs(2 * Math.PI * r / STITCH - ring.n) < 1, "it is round, and closed", [r, ring.n]);
  check(at(0)[1] > loop.at[1] + 0.8 && Math.hypot(at(0)[0] - loop.at[0], at(0)[2] - loop.at[2]) < 0.7 && at(ring.n / 2)[1] > at(0)[1] + 1.5, "it stands upright above the sign of the loop", [loop.at, at(0), at(ring.n / 2)]);
  const side = (o) => { const d = [middle[0] - EYE[0], middle[2] - EYE[2]], v = [o.at[0] - EYE[0], o.at[2] - EYE[2]]; return d[0] * v[1] - d[1] * v[0]; };      // above 0: to the right of the middle, as seen from the start
  check(side(first) < -0.5 && side(third) > 0.5 && second.at[1] > middle[1] + 0.8 && Math.abs(side(second)) < 0.4, "round it one reads clockwise, from the bottom", [side(first), side(second), side(third)]);
  check(away(first.at) < away(loop.at) + 0.3 && far(last.at, loop.at) < 0.8, "the strand goes on right after the loop", [far(last.at, loop.at)]);
}
{ // loops in loops, and one that is too long
  const h = hung(NESTED), rings = h.lines.filter((l) => l.round), lone = hung("def f(xs):\n    for x in xs:\n" + "        print(x, 1)\n        a = x\n".repeat(16));
  check(rings.length === 4 && rings.map((l) => l.pieces.filter((p) => p.k !== undefined).length).join() === "3,1,3,1", "a loop in a loop is a wreath on a wreath", rings.map((l) => l.pieces.filter((p) => p.k !== undefined).length));
  check(lone.lines.length === 1 && lone.lines[0].frames.some((f) => f.ink === 2), "a loop that is too long for a ring stays on the strand, in a red frame", lone.lines.length);
  const deep = hung("for a in x:\n    for b in a:\n        for c in b:\n            for d in c:\n                print(d)\n");
  check(deep.lines.filter((l) => l.round).length === 2 && deep.signs.length === 5, "no more than two wreaths on each other; what is deeper has frames", deep.lines.map((l) => [l.round, l.frames.length]));
}
{ // blocks come nearer, a step for each
  const h = hung("def f(a, b):\n    x = 1\n    if a:\n        y = 2\n        z = 3\n        if b:\n            w = 4\n            v = 5\n    return x\n"), d = (k) => away(h.signs[k].at) / STITCH;
  check(h.lines.length === 1 && Math.abs(d(1) - d(3) - 5) < 1.2 && Math.abs(d(1) - d(6) - 10) < 1.4 && Math.abs(d(1) - d(8)) < 1.2, "a block is five stitches nearer than what is around it, and a block in it five more", [1, 3, 6, 8].map(d));
  check(h.lines[0].frames.map((f) => [f.ink, f.half, f.depth]).join("|") === "1,6,2|1,8,1", "round it there are frames, the outer one further out", h.lines[0].frames);
}
{ // strands: classes, loose code, comments, nothing at all
  const h = strandsOf(py("import os\n# one\n# two\n# three\nx = 1\nclass A:\n    def one(self):\n        pass\n    def two(self, a, b):\n        return a\n")), up = hang(h);
  check(h.strands.map((s) => [s.fn, s.name, s.cls && s.cls.name, s.params].join()).join("|") === "false,,,0|true,one,A,1|true,two,A,3", "functions and loose code are strands, and a method knows its class", h.strands.map((s) => s.name));
  check(up.signs.map((o) => o.item.glyph || o.kind).join() === "sprig,comment,assign,star,jump,star,ret" && String(up.lines[1].key) === String(up.lines[2].key) && up.lines[1].teeth === h.strands[1].cw[1], "comments in a row are one sign; the methods of a class share a ground", up.signs.map((o) => o.item.glyph || o.kind));
  // imports have a strip of their own if there is no other loose code: they are not part of the class that comes first. And each sign says on which strand it is, on a wreath as well
  const first = strandsOf(py("import os\nclass A:\n    size = 1\n    def one(self):\n        for x in self:\n            print(x)\n")), hangs = hang(first);
  check(first.strands.map((s) => [s.fn, s.cls && s.cls.name, s.items.filter((i) => i.rows).length].join()).join("|") === "false,,1|false,A,1|true,A,2" && hangs.signs.map((o) => o.of).join("") === "01222", "imports lie on a strip of their own, and each sign knows its strand", [first.strands.map((s) => [s.fn, s.cls && s.cls.name, s.items.filter((i) => i.rows).length].join()), hangs.signs.map((o) => o.of)]);
  const none = hang(strandsOf(py("")));
  check(none.lines.length === 0 && none.signs.length === 0 && none.left === 0 && partsOf(none).length === 0, "no code, no garland");
  check(hung("def f():\n    pass\n").signs.length === 2 && hung("while True:\n    pass\n").lines.length === 2, "the smallest programs hang there as well");
}
{ // the same program is laid in the same way every time, and a pattern has names of its own
  const h = hung(NESTED), again = hung(NESTED), keys = (g, how) => partsOf(g, how).map((p) => p.key).join();
  check(keys(h) === keys(again) && keys(h) !== keys(h, { look: 1 }) && keys(h, { look: 1 }) !== keys(h, { look: 1, black: false }) && keys(h) === keys(h, { black: false }), "what has not changed need not be built again");
  const black = (how) => partsOf(h, { look: 1, ...how }).reduce((n, p) => n + p.build().faces.length / 36, 0);
  check(black({}) - black({ black: false }) > 20, "the black thread can be taken away", [black({}), black({ black: false })]);
}
{ // for a printer: closed on all sides, in one piece for each function
  const h = hung(NESTED);
  for (let look = 0; look < 3; look++) {
    let open = 0, corners = 0;
    for (const p of partsOf(h, { look })) {
      const s = p.cast(), edges = new Map();
      corners += s.at.length / 3;
      for (let t = 0; t < s.faces.length; t += 3) for (let e = 0; e < 3; e++) { const a = s.faces[t + e], b = s.faces[t + (e + 1) % 3], name = (i) => `${Math.round(s.at[i * 3] * 2e4)} ${Math.round(s.at[i * 3 + 1] * 2e4)} ${Math.round(s.at[i * 3 + 2] * 2e4)}`, k = name(a) + "," + name(b), back = name(b) + "," + name(a); if (edges.get(back) > 0) edges.set(back, edges.get(back) - 1); else edges.set(k, (edges.get(k) || 0) + 1); }
      for (const n of edges.values()) open += n;
    }
    check(open === 0 && corners > 1000, `for a printer, ${SOLIDS[look]}: closed on all sides`, [open, corners]);
  }
}
console.log(fails ? `strand: ${fails} FAILED` : "strand: all passed");
process.exit(fails ? 1 : 0);
