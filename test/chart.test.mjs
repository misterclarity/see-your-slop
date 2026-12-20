// The chart to stitch: how a pattern is cut into pages, and the PDF that is written for it.
import { inflateSync } from 'node:zlib';
import { chartPdf, chartPlan, THREADS, SIGN_NAMES, MAX_PAGES } from '../site/chart.js';
import { buildPattern, PALETTE } from '../site/pattern.js';
import { drawSound } from '../site/sound.js';

let fails = 0;
const check = (ok, name, got) => { if (!ok) { fails++; console.log('FAIL', name, got === undefined ? '' : `\n   got ${JSON.stringify(got)}`); } };
const hzOf = (m) => 440 * 2 ** ((m - 69) / 12);
const notes = (list) => list.flatMap(([note, n]) => Array.from({ length: n }, () => (note ? { kind: 'note', note, hz: hzOf(note), db: -20, bright: 1 } : { kind: 'quiet' }))).map((s, index) => ({ ...s, index }));
const sound = notes([[57, 4], [60, 2], [64, 6], [0, 2], [62, 3], [0, 8], [50, 1], [52, 4], [55, 2], [0, 9], [69, 6], [67, 5]]);
const latin = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192)); return s; };

// what is inside a PDF written here: its objects by number, and the drawing of each page unpacked
function open(pdf) {
  const text = latin(pdf), objects = new Map();
  const xref = +/startxref\n(\d+)\n%%EOF\n$/.exec(text)[1], table = text.slice(xref).split('\n');
  const count = +table[1].split(' ')[1], offsets = table.slice(3, 2 + count).map((line) => +line.slice(0, 10));
  offsets.forEach((at, i) => { const end = text.indexOf('endobj', at); objects.set(i + 1, { at, body: text.slice(at, end), from: at }); });
  const pages = [...objects.values()].filter((o) => /\/Type \/Page /.test(o.body)).map((o) => {
    const c = objects.get(+/\/Contents (\d+) 0 R/.exec(o.body)[1]), start = c.body.indexOf('stream\n') + 7, length = +/\/Length (\d+)/.exec(c.body)[1];
    const data = pdf.subarray(c.at + start, c.at + start + length);
    return /FlateDecode/.test(c.body) ? latin(inflateSync(data)) : latin(data);
  });
  return { text, objects, offsets, pages, count };
}
// the area filled in each colour on a page, in square points
function filled(page) {
  const area = new Map();
  let ink = null;
  for (const line of page.split('\n')) {
    const colour = /^([\d.]+) ([\d.]+) ([\d.]+) rg$/.exec(line);
    if (colour) { ink = PALETTE.findIndex((c) => c.every((v, i) => Math.abs(v / 255 - +colour[i + 1]) < 0.006)); continue; }
    const rect = /^([\d.]+) ([\d.]+) ([\d.]+) ([\d.]+) re$/.exec(line);
    if (rect && ink > 0) area.set(ink, (area.get(ink) || 0) + +rect[3] * +rect[4]);
    if (line === 'f') ink = null;
  }
  return area;
}

// ---- the plan
{
  const p80 = drawSound(sound, { width: 80 }), plan = chartPlan(p80);
  check(plan.cols === 80 && plan.cell > 6 && plan.cell <= 6.4 && plan.rows % 10 === 0 && plan.rows >= 100, 'a pattern 80 stitches wide keeps its width on one page, with stitches over 2 mm', plan);
  check(plan.pages.length === Math.ceil(p80.h / plan.rows) && plan.pages.every((q, i) => q.x === 0 && q.w === 80 && q.y === i * plan.rows) && plan.pages.reduce((sum, q) => sum + q.h, 0) === p80.h, 'pages follow one another down the pattern and miss no row', plan.pages);
  check(plan.counts.reduce((sum, v) => sum + v, 0) === 80 * p80.h && plan.counts.every((v, ink) => v === p80.cells.filter((c) => c === ink).length), 'the stitches of each colour are counted');
  const wide = drawSound(sound, { width: 120 }), cut = chartPlan(wide);
  check(cut.cols === 60 && cut.pages[0].w === 60 && cut.pages[1].x === 60 && cut.pages[1].y === 0 && cut.pages.length === 2 * Math.ceil(wide.h / cut.rows), 'a pattern 120 wide is cut into two strips of 60, left then right', cut.pages.slice(0, 3));
  const covered = new Uint8Array(wide.w * wide.h);
  for (const q of cut.pages) for (let y = q.y; y < q.y + q.h; y++) for (let x = q.x; x < q.x + q.w; x++) covered[y * wide.w + x]++;
  check(covered.every((v) => v === 1), 'every stitch is on exactly one page');
  check(chartPlan(drawSound(sound, { width: 40 })).cell === 9, 'a narrow pattern is not blown up: a stitch is at most 9 points');
  check(THREADS.slice(1).every((t) => t && /^\d+$/.test(t.dmc) && t.colour && t.thread) && THREADS[0] === null && SIGN_NAMES.length === 6 && new Set(SIGN_NAMES.slice(1)).size === 5, 'each ink has a thread and a sign of its own');
}

// ---- the file
for (const [name, pattern] of [['sound, line look', drawSound(sound, { width: 80 })], ['sound, woven look, wide', drawSound(sound, { width: 120, look: 'woven' })], ['code', buildPattern([{ kind: 'def', name: 'main', body: [{ kind: 'expr' }, { kind: 'call' }] }], { width: 60 })]]) {
  const plan = chartPlan(pattern), pdf = await chartPdf(pattern, { title: 'A test (with brackets) \\ and \u266f', made: '1 January 2027' }), file = open(pdf);
  check(file.text.startsWith('%PDF-1.4\n') && file.text.endsWith('%%EOF\n'), `${name}: the file starts and ends as a PDF does`);
  check(file.offsets.every((at, i) => file.text.startsWith(`${i + 1} 0 obj\n`, at)), `${name}: every object is where the table at the end says it is`);
  check(file.pages.length === plan.pages.length + 1 && new RegExp(`/Count ${file.pages.length} `).test(file.objects.get(2).body) && /\/Pages 2 0 R/.test(file.objects.get(1).body), `${name}: a key page and then one page for each part of the plan`, file.pages.length);
  check([...file.objects.values()].filter((o) => /\/MediaBox \[0 0 595.28 841.89\]/.test(o.body)).length === file.pages.length, `${name}: every page is A4`);
  // each chart page fills, in each colour, the area of its stitches
  let right = true;
  plan.pages.forEach((q, i) => {
    const area = filled(file.pages[i + 1]);
    for (let ink = 1; ink <= 5; ink++) {
      let n = 0;
      for (let y = q.y; y < q.y + q.h; y++) for (let x = q.x; x < q.x + q.w; x++) if (pattern.cells[y * pattern.w + x] === ink) n++;
      if (Math.abs((area.get(ink) || 0) - n * plan.cell * plan.cell) > 0.02 * n * plan.cell * plan.cell + 0.5) right = false;
    }
  });
  check(right, `${name}: every chart page fills each colour over exactly its stitches`);
  const key = file.pages[0];
  check(key.includes('(A test \\(with brackets\\) \\\\ and ?)') && key.includes('1 January 2027') && key.includes(`(${pattern.w} by ${pattern.h} stitches, on ${plan.pages.length} chart ${plan.pages.length === 1 ? 'page' : 'pages'} after this one.)`), `${name}: the key page has the title, safely written, the date and the size in stitches`);
  check([1, 2, 3, 4, 5].every((ink) => !plan.counts[ink] === !key.includes(`(DMC ${THREADS[ink].dmc}  ${THREADS[ink].thread})`) && (!plan.counts[ink] || key.includes(`(${plan.counts[ink].toLocaleString('en-US')})`))), `${name}: the key lists each colour that is used, with its thread and its number of stitches, and no other`);
  const cm = (v) => (v / 14 * 2.54).toFixed(1);
  check(key.includes(`On 14-count fabric \\(14 stitches to the inch\\): ${cm(pattern.w)} by ${cm(pattern.h)} cm`), `${name}: the key says how large the piece comes out`);
  check(file.pages.slice(1).every((page, i) => page.includes(`(Page ${i + 2} of ${file.pages.length}  \xb7  columns ${plan.pages[i].x + 1} to ${plan.pages[i].x + plan.pages[i].w}, rows ${plan.pages[i].y + 1} to ${plan.pages[i].y + plan.pages[i].h})`)), `${name}: each chart page says which columns and rows it holds`);
  // the grid: a heavy line at every tenth stitch of the whole pattern, and its number beside it
  const second = file.pages[1], heavy = second.slice(second.indexOf('0 0 0 RG 0.8 w')), q = plan.pages[0];
  check((heavy.match(/ m /g) || []).length === Math.floor(q.w / 10) + Math.floor(q.h / 10) + 2 + (q.w % 10 ? 1 : 0) + (q.h % 10 ? 1 : 0) && second.includes('(10) Tj'), `${name}: a heavy line every ten stitches, with its number`, (heavy.match(/ m /g) || []).length);
}
// a pattern too long to chart
{
  const long = { w: 80, h: 110 * (MAX_PAGES + 1), cells: new Uint8Array(80 * 110 * (MAX_PAGES + 1)) };
  let said = null;
  try { await chartPdf(long); } catch (e) { said = e; }
  check(said instanceof RangeError && chartPlan(long).pages.length === MAX_PAGES + 1, 'a pattern that would need too many pages is refused');
  const one = await chartPdf({ w: 12, h: 12, cells: new Uint8Array(144).fill(1) });
  check(open(one).pages.length === 2 && filled(open(one).pages[1]).get(1) > 0, 'the smallest pattern still gets a key and a chart page');
}
console.log(fails ? `chart: ${fails} FAILED` : 'chart: all passed');
process.exit(fails ? 1 : 0);
