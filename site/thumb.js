// A whole pattern shrunk to fit a card: the gallery's thumbnails.
// The pattern is cut into columns that stand side by side, like the pages of
// a chart book, and drawn at the largest scale at which all of it fits.
// No DOM.

// Several cells become one: the commonest ink in the block, or paper when the
// block is mostly empty. Colours win ties over black, which keeps the look.
function shrink({ w, h, cells }, k) {
  const W = Math.ceil(w / k), H = Math.ceil(h / k), out = new Uint8Array(W * H), tally = new Uint16Array(8);
  for (let Y = 0; Y < H; Y++) for (let X = 0; X < W; X++) {
    tally.fill(0);
    let inked = 0;
    for (let y = Y * k; y < Math.min(h, Y * k + k); y++) for (let x = X * k; x < Math.min(w, X * k + k); x++) {
      const ink = cells[y * w + x];
      if (ink) { tally[ink]++; inked++; }
    }
    if (inked * 3 < k * k) continue;
    let best = 0;
    for (const ink of [2, 3, 4, 5, 1, 6, 7]) if (tally[ink] > tally[best]) best = ink;
    out[Y * W + X] = best;
  }
  return { w: W, h: H, cells: out };
}

/**
 * pattern: { w, h, cells } as buildPattern returns it.
 * Returns { w, h, cells, scale, shown, total }: a grid to draw at one pixel a
 * cell, no larger than the box. scale is the size of one pattern cell in it:
 * 3, 2 or 1, or a fraction (1/2 down to 1/6) for a long file. shown and total
 * count pattern rows; a file too long even at 1/6 is cut off, so shown < total.
 */
export function thumbnail(pattern, { boxW = 140, boxH = 240, gap = 4 } = {}) {
  let src = pattern, scale = 1, columns = 1, rows = boxH, fits = false;
  for (const s of [3, 2, 1]) {                         // whole cells, as large as will fit
    if (pattern.w * s > boxW) continue;
    scale = s;
    columns = Math.max(1, Math.floor((boxW + gap) / (pattern.w * s + gap)));
    rows = Math.floor(boxH / s);
    if ((fits = columns * rows >= pattern.h)) break;
  }
  for (const k of fits ? [] : [2, 3, 4, 5, 6]) {       // then several cells to a pixel
    src = shrink(pattern, k); scale = 1 / k;
    columns = Math.max(1, Math.floor((boxW + gap) / (src.w + gap)));
    rows = boxH;
    if (columns * rows >= src.h) break;
  }
  const s = Math.max(1, scale), { w, h, cells } = src;
  const used = Math.min(columns, Math.ceil(h / rows)), shown = Math.min(h, used * rows);
  const per = shown === h ? Math.ceil(h / used) : rows;        // when it all fits, the columns are made the same height
  const step = w * s + gap, W = used * step - gap, H = Math.min(per, shown) * s;
  const out = new Uint8Array(W * H);
  for (let r = 0; r < shown; r++) {
    const column = Math.floor(r / per), x0 = column * step, y0 = (r - column * per) * s;
    for (let x = 0; x < w; x++) {
      const ink = cells[r * w + x];
      if (!ink) continue;
      for (let dy = 0; dy < s; dy++) for (let dx = 0; dx < s; dx++) out[(y0 + dy) * W + x0 + x * s + dx] = ink;
    }
  }
  const rowsOfPattern = Math.min(pattern.h, Math.round(shown / Math.min(1, scale)));
  return { w: W, h: H, cells: out, scale, shown: rowsOfPattern, total: pattern.h };
}
