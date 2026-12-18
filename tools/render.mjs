// Draw code as PNG files in out/, one per style.
//   node tools/render.mjs                         every sample and fixture
//   node tools/render.mjs tidy-python,class-python 60
//   node tools/render.mjs path/to/file.py 80      any Python, JavaScript or TypeScript file
// Run from the repository root.
import fs from 'fs';
import path from 'path';
import { parser as python } from '@lezer/python';
import { parser as javascript } from '@lezer/javascript';
import { buildPattern, renderIndexed, encodePNG, STYLES } from '../site/pattern.js';
import { SAMPLES } from '../site/samples.js';
import { FIXTURES } from '../test/fixtures.mjs';
import { makeParsers, readCode } from '../site/read.js';
import { languageOf } from '../site/github.js';

const parsers = makeParsers(python, javascript);
const sources = JSON.parse(fs.readFileSync('site/sources.json', 'utf8'));
const cases = {
  ...Object.fromEntries(Object.entries(SAMPLES).map(([id, s]) => [id, { lang: s.lang, code: s.code }])),
  ...FIXTURES,
  ...Object.fromEntries(sources.map((s) => [s.label, { lang: s.lang, code: fs.readFileSync('site/' + s.path, 'utf8') }])),
};
const [what, widthArg] = process.argv.slice(2), width = +(widthArg || 80);
let chosen = Object.entries(cases);
if (what && fs.existsSync(what)) chosen = [[path.basename(what), { lang: languageOf(what) || 'auto', code: fs.readFileSync(what, 'utf8') }]];
else if (what) chosen = what.split(',').map((id) => { if (!cases[id]) throw new Error(`No sample called ${id}. There are: ${Object.keys(cases).join(', ')}`); return [id, cases[id]]; });

fs.mkdirSync('out', { recursive: true });
for (const [id, { lang, code }] of chosen) {
  const { ir } = readCode(parsers, code, lang);
  for (const style of STYLES) {
    const p = buildPattern(ir, { width, style }), file = `out/${id}-${style}-${p.w}.png`;
    fs.writeFileSync(file, Buffer.from(await (await encodePNG(renderIndexed(p, 10))).arrayBuffer()));
    console.log(file, `${p.w}x${p.h} cells`, `${p.stats.statements} statements`, `${Math.round(p.stats.repeatShare * 100)}% repeated`);
  }
}
