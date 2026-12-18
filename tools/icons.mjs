// Draws the site's icon and the preview picture shown when a link to the site
// is shared. Both are made with the page's own drawing code, so they are real
// motifs and a real pattern. Run from the repository root after changing how
// things are drawn:
//   node tools/icons.mjs
import fs from 'fs';
import { parser as python } from '@lezer/python';
import { parser as javascript } from '@lezer/javascript';
import { buildPattern, glyphGrid, renderIndexed, encodePNG } from '../site/pattern.js';
import { makeParsers, readCode } from '../site/read.js';
import { SAMPLES } from '../site/samples.js';

const save = async (file, grid, cell, rows) => {
  const png = await encodePNG(renderIndexed(grid, cell, rows));
  fs.writeFileSync(file, Buffer.from(await png.arrayBuffer()));
  console.log(file, `${grid.w * cell + 1} px wide`);
};

// icon: the star that starts a function, on chart paper (177 px square)
await save('site/icon.png', glyphGrid('fn', [2, 3, 4]), 16);

// preview: the tidy sample in Chart look, 120 cells wide, the first 63 rows (1201 x 631 px)
const sample = SAMPLES['tidy-python'];
const { ir } = readCode(makeParsers(python, javascript), sample.code, sample.lang);
await save('site/social.png', buildPattern(ir, { width: 120, style: 'chart' }), 10, { from: 0, to: 63 });
