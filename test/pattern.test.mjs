// The drawing: every sample is drawn in every style and compared with a stored
// fingerprint, so a change to any picture shows up as a failure.
//   node test/pattern.test.mjs            check
//   node test/pattern.test.mjs --update   accept the pictures as they are now
// Run from the repository root.
import fs from 'fs';
import { createHash } from 'crypto';
import { parser as python } from '@lezer/python';
import { parser as javascript } from '@lezer/javascript';
import { buildPattern, boxAt, outline, saveParts, SAVE_CELL, SHARP_CELL, SAVE_PIXELS, SAVE_SIDE, renderPixels, renderIndexed, encodePNG, IMAGE_PALETTE, STYLES,
  ALPHABET, letterRows, numberRows, parseNumber, SEED_LIMIT } from '../site/pattern.js';
import { SAMPLES } from '../site/samples.js';
import { writeProgram, exampleProgram } from '../site/emit.js';
import { makeParsers, readCode } from '../site/read.js';
import { FIXTURES } from './fixtures.mjs';
import { thumbnail } from '../site/thumb.js';

const update = process.argv.includes('--update');
const GOLDEN = new URL('./golden.json', import.meta.url);
const parsers = makeParsers(python, javascript);
const parse = (lang, code) => readCode(parsers, code, lang).ir;
const lineOf = (code, at) => code.slice(0, at).split('\n').length - 1;
let fails = 0;
const check = (ok, what) => { if (!ok) { fails++; console.log('FAIL', what); } };

const sources = JSON.parse(fs.readFileSync('site/sources.json', 'utf8'));
const example = writeProgram(exampleProgram(), 'python');
const cases = {
  ...Object.fromEntries(Object.entries(SAMPLES).map(([id, s]) => [id, { lang: s.lang, code: s.code }])),
  ...FIXTURES,
  ...Object.fromEntries(sources.map((s) => [s.label, { lang: s.lang, code: fs.readFileSync('site/' + s.path, 'utf8') }])),
  'editor-example': { lang: 'python', code: example.code },
};

// ---- fingerprints, and each motif traced back to its line
const seen = {};
for (const [id, { lang, code }] of Object.entries(cases)) {
  const ir = parse(lang, code), lines = code.split('\n');
  for (const style of STYLES) for (const width of [40, 80]) {
    const p = buildPattern(ir, { width, style }), key = `${id} · ${style} · ${width}`;
    seen[key] = { size: `${p.w}x${p.h}`, statements: p.stats.statements, functions: p.stats.functions, depth: p.stats.maxDepth,
      repeated: +p.stats.repeatShare.toFixed(3), cells: createHash('sha256').update(p.cells).digest('hex').slice(0, 16) };
    const motifs = p.boxes.filter((b) => !b.band);
    check(motifs.length > 0, `${key}: no motifs recorded`);
    check(motifs.every((b) => lines[lineOf(code, b.at)].trim()), `${key}: a motif points at a blank line`);
    check(p.boxes.every((b) => typeof b.glyph === 'string' && b.glyph), `${key}: a box does not say which motif it is`);
    check(p.boxes.every((b) => b.x >= 0 && b.y >= 0 && b.x + b.w <= p.w && b.y + b.h <= p.h), `${key}: a box lies outside the pattern`);
    check(motifs.every((b) => { const hit = boxAt(p.boxes, b.x + (b.w >> 1), b.y + (b.h >> 1)); return hit && hit.at === b.at; }), `${key}: the middle of a motif does not find it`);
    // each import can be tapped, and has its own place in the text; the chart look draws it twice, face to face
    check(p.boxes.filter((b) => b.glyph === 'import').length === p.stats.imports.length * (style === 'chart' ? 2 : 1) && p.boxes.every((b) => b.glyph !== 'import' || /^(import|from|const|let|var|export)\b/.test(lines[lineOf(code, b.at)].trim())), `${key}: an import has no box`);
    // every function and class in the outline has a panel to jump to
    const bands = new Set(p.boxes.filter((b) => b.band).map((b) => b.at));
    check(outline(ir).every((e) => bands.has(e.at)), `${key}: something in the outline has no panel`);
    // the saved picture: cells large enough to zoom into, no image too large to open, nothing cut through
    const plan = saveParts(p), cuts = plan.parts.slice(1).map((q) => q.from);
    check(plan.cell >= SHARP_CELL && plan.cell <= SAVE_CELL, `${key}: saved cells are ${plan.cell} pixels`);
    check(plan.parts[0].from === 0 && plan.parts.at(-1).to === p.h && plan.parts.every((q, i) => q.to > q.from && (!i || q.from === plan.parts[i - 1].to)),
      `${key}: the saved images do not cover the pattern once, in order`);
    check(plan.parts.every((q) => plan.width * q.height <= SAVE_PIXELS * 1.01 && q.height <= SAVE_SIDE + plan.cell), `${key}: a saved image is too large (${plan.width} wide, ${plan.parts.map((q) => q.height)})`);
    check(cuts.every((r) => !p.boxes.some((b) => !b.band && b.y < r && r < b.y + b.h)), `${key}: a saved image is cut through a motif`);
    // the thumbnail fits its card and is not blank
    const t = thumbnail(p);
    check(t.w <= 140 && t.h <= 240 && t.w > 0 && t.h > 0 && t.cells.length === t.w * t.h, `${key}: the thumbnail does not fit its card (${t.w}x${t.h})`);
    check(t.cells.some((c) => c) && t.shown <= t.total && t.shown > 0, `${key}: the thumbnail is blank`);
    if (p.h <= 80) check(t.scale >= 1 && t.shown === t.total, `${key}: a short pattern should be shown whole, at full size or larger`);
  }
}
if (update) { fs.writeFileSync(GOLDEN, JSON.stringify(seen, null, 1) + '\n'); console.log(`pattern: stored ${Object.keys(seen).length} fingerprints`); }
else {
  const golden = fs.existsSync(GOLDEN) ? JSON.parse(fs.readFileSync(GOLDEN, 'utf8')) : {};
  for (const key of new Set([...Object.keys(golden), ...Object.keys(seen)])) {
    const a = JSON.stringify(golden[key]), b = JSON.stringify(seen[key]);
    if (a !== b) { fails++; console.log('FAIL picture changed:', key, '\n   stored', a, '\n   now   ', b); }
  }
}

// ---- the outline names what can be jumped to
{
  const names = (id) => outline(parse(cases[id].lang, cases[id].code)).map((e) => `${e.kind} ${e.name}`);
  check(JSON.stringify(names('tidy-python')) === JSON.stringify(['fn load_items', 'fn total_value', 'fn low_stock', 'fn report']), 'outline: the functions of the tidy sample, in order');
  check(JSON.stringify(names('class-python')) === JSON.stringify(['class Store', 'fn Store · __init__', 'fn Store · ready', 'fn Store · load']), 'outline: a class and its methods');
  // saving: a short pattern is one image at the largest cell; a long one is several, cut between panels
  {
    const short = buildPattern(parse('python', cases['tidy-python'].code), { width: 80 }), one = saveParts(short);
    check(one.parts.length === 1 && one.cell === SAVE_CELL && one.width === 80 * SAVE_CELL + 3 && one.parts[0].height === short.h * SAVE_CELL + 3,
      `save: a short pattern is one image at ${SAVE_CELL} pixels a cell (${JSON.stringify(one)})`);
    const ix = renderIndexed(short, one.cell, { from: 0, to: short.h, close: true });
    check(ix.width === one.width && ix.height === one.parts[0].height, `save: the plan gives the size that is drawn (${ix.width}x${ix.height})`);

    const long = buildPattern(parse('python', cases['archetypal_brain.py'].code), { width: 80, style: 'chart' }), many = saveParts(long);
    const empty = (r) => { for (let x = 0; x < long.w; x++) if (long.cells[r * long.w + x]) return false; return true; };
    const cuts = many.parts.slice(1).map((q) => q.from);
    check(many.parts.length > 1 && many.cell === SHARP_CELL, `save: a long pattern is several images at ${SHARP_CELL} pixels a cell (${many.parts.length} at ${many.cell})`);
    check(cuts.every((r) => empty(r) || empty(r - 1)), `save: this long pattern is cut only in the empty rows between panels (${cuts})`);
    const mid = many.parts[1], part = renderIndexed(long, many.cell, { from: mid.from, to: mid.to, close: true });
    check(part.width === many.width && part.height === mid.height, `save: a middle image has the planned size, closing line included (${part.width}x${part.height})`);
    const open = renderIndexed(long, many.cell, { from: mid.from, to: mid.to });
    check(open.height === mid.height - 1 && open.raw.every((v, i) => v === part.raw[i]), 'save: the closing line is added to the rows, which are otherwise the same');
    const blob = await encodePNG(part), bytes = new Uint8Array(await blob.arrayBuffer()), view = new DataView(bytes.buffer);
    check(view.getUint32(16) === part.width && view.getUint32(20) === part.height && blob.size < 2e6, `save: the image is written as a PNG of that size (${blob.size} bytes)`);

    // where the picture has to go through a canvas the images are smaller, and a pattern with nowhere good to cut is still cut
    const small = saveParts(long, { pixels: 12e6, side: 16000 });
    check(small.parts.length > many.parts.length && small.parts.every((q) => small.width * q.height <= 12e6 * 1.01 && q.height <= 16000 + small.cell), 'save: a smaller limit gives more, smaller images');
    const solid = { w: 40, h: 9000, cells: new Uint8Array(40 * 9000).fill(2), boxes: [{ x: 0, y: 0, w: 40, h: 9000, glyph: 'fn' }] }, forced = saveParts(solid);
    check(forced.parts.length > 1 && forced.parts.at(-1).to === 9000 && forced.parts.every((q) => q.height <= SAVE_SIDE + forced.cell), 'save: a pattern with no good place to cut is still cut');
  }

  // a very long file still gets a whole thumbnail, at a fraction of a cell a pixel
  const long = buildPattern(parse('python', cases['archetypal_brain.py'].code), { width: 40 }), t = thumbnail(long);
  check(t.scale < 1 && t.shown === t.total, `thumbnail: a long file is shrunk, not cut (${t.scale}, ${t.shown} of ${t.total})`);
}

// ---- the editor's example: every step can be found from the pattern
{
  const p = buildPattern(parse('python', example.code), { width: 40, style: 'plain' });
  const steps = new Set(p.boxes.map((b) => example.ids[lineOf(example.code, b.at)]));
  check(!steps.has(null) && !steps.has(undefined), 'editor example: a motif maps to no step');
  check(steps.size === new Set(example.ids.filter(Boolean)).size, 'editor example: not every step has a motif');
}

// ---- the page's own PNG writer must match the plain renderer, pixel for pixel
{
  const { lang, code } = cases['tidy-python'];
  const whole = buildPattern(parse(lang, code), { width: 40 }), h = Math.min(120, whole.h);
  const sub = { w: 40, h, cells: whole.cells.subarray(0, 40 * h) };
  for (const cell of [6, 10, 13, 24]) {
    const a = renderPixels(sub, cell), b = renderIndexed(sub, cell);
    let bad = a.width !== b.width || a.height !== b.height ? 1 : 0;
    for (let y = 0; !bad && y < a.height; y++) for (let x = 0; x < a.width; x++) {
      const c = IMAGE_PALETTE[b.raw[y * (b.width + 1) + 1 + x]], i = (y * a.width + x) * 4;
      if (a.data[i] !== c[0] || a.data[i + 1] !== c[1] || a.data[i + 2] !== c[2]) { bad++; break; }
    }
    check(!bad, `png: indexed and RGBA renderers differ at cell ${cell}`);
    const top = renderIndexed(sub, cell, { from: 0, to: 50 }), rest = renderIndexed(sub, cell, { from: 50, to: h });
    check(Buffer.compare(Buffer.concat([Buffer.from(top.raw), Buffer.from(rest.raw)]), Buffer.from(b.raw)) === 0, `png: two sections do not add up to the whole at cell ${cell}`);
  }
  const png = Buffer.from(await (await encodePNG(renderIndexed(sub, 10))).arrayBuffer());
  check(png.subarray(1, 4).toString() === 'PNG' && png.readUInt32BE(16) === 40 * 10 + 1, 'png: header');
}

// ---- seeds: letters and numbers
{
  const shapes = new Set([...ALPHABET].map((ch) => letterRows(ch).join('|')));
  check(ALPHABET.length === 63 && shapes.size === 63, 'seeds: 63 letters, all different');
  check(!shapes.has(Array(5).fill('.....').join('|')), 'seeds: no letter is blank');
  const numbers = new Set();
  for (let i = 0n; i < 20000n; i++) numbers.add(numberRows(i).join('|'));
  check(numbers.size === 20000, 'seeds: the first 20,000 numbers are all different');
  check(SEED_LIMIT === 5n ** 15n && numberRows(SEED_LIMIT) === null && numberRows(SEED_LIMIT - 1n) !== null, 'seeds: exact below 5^15');
  const n = (t) => { const p = parseNumber(t); return `${p.value}${p.negative ? ' negative' : ''}${p.decimal ? ' decimal' : ''}`; };
  check(n('-12') === '12 negative' && n('0.25') === '25 decimal' && n('0xFF') === '255' && n('1_000') === '1000' && n('10n') === '10', 'seeds: numbers as written');
}

console.log(fails ? `pattern: ${fails} FAILED` : `pattern: all passed (${Object.keys(seen).length} pictures)`);
process.exit(fails ? 1 : 0);
