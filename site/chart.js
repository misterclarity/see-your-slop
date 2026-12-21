// A pattern as a chart to stitch: a PDF with a thread key, then the pattern on gridded pages.
//
// The patterns are cross-stitch charts already: one cell is one stitch. What a stitcher needs on top of
// the picture is a grid with a heavier line every ten stitches, numbers along the edges, a sign in every
// cell so that the chart still reads when printed in black and white, how many stitches there are of
// each colour, a thread close to each, and how large the finished piece will be.
//
// The file is written here, byte by byte, with no library: a PDF of vector shapes in the two fonts every
// reader has built in. It is A4, which prints on Letter paper when "fit to page" is chosen.

import { PALETTE } from "./pattern.js";

/**
 * A thread close to each ink: DMC stranded cotton. They were picked without thread in hand, and a printed
 * or shown colour is never quite the thread's, so the key says to check against a real shade card.
 * Ink 0 is the paper: those squares are left unstitched.
 */
export const THREADS = [
  null,
  { colour: "Black", dmc: "310", thread: "Black" },
  { colour: "Red", dmc: "347", thread: "Salmon, very dark" },
  { colour: "Yellow", dmc: "307", thread: "Lemon" },
  { colour: "Green", dmc: "910", thread: "Emerald green, dark" },
  { colour: "Orange", dmc: "922", thread: "Copper, light" },
];

/** The most pages a chart may have. A longer pattern is not charted. */
export const MAX_PAGES = 150;
const PAGE = [595.28, 841.89], EDGE = 36, RULER = 16, HEAD = 34, FOOT = 18;

/**
 * How a pattern is cut into pages: { cell, cols, rows, pages: [{ x, y, w, h }], counts }.
 * A pattern up to 84 stitches wide keeps its whole width on a page; a wider one is cut into strips of equal width.
 * A page holds a whole number of tens of rows, so every page starts on a heavy line. `counts[ink]` is the number of stitches.
 */
export function chartPlan(pattern) {
  const { w, h, cells } = pattern, strips = w <= 84 ? 1 : Math.ceil(w / 72), cols = Math.ceil(w / strips);
  const wide = PAGE[0] - 2 * EDGE - RULER, high = PAGE[1] - 2 * EDGE - HEAD - RULER - FOOT;
  const cell = Math.min(9, Math.floor(wide / cols * 100) / 100), rows = Math.max(10, Math.floor(high / cell / 10) * 10);
  const pages = [];
  for (let y = 0; y < h; y += rows) for (let x = 0; x < w; x += cols) pages.push({ x, y, w: Math.min(cols, w - x), h: Math.min(rows, h - y) });
  const counts = [0, 0, 0, 0, 0, 0];
  for (let i = 0; i < w * h; i++) counts[cells[i]]++;
  return { cell, cols, rows, pages, counts };
}

// ---- drawing with PDF operators ------------------------------------------------------------------
const n2 = (v) => String(+v.toFixed(2));
const rgb = (ink) => PALETTE[ink].map((v) => n2(v / 255)).join(" ");
// Text in the built-in fonts can hold Latin letters only; anything else becomes a question mark.
const plain = (text) => String(text).replace(/[^\x20-\x7e\xa0-\xff]/g, "?").replace(/[\\()]/g, "\\$&");
const text = (x, y, size, words, bold = false) => `0 0 0 rg BT /${bold ? "F2" : "F1"} ${size} Tf ${n2(x)} ${n2(y)} Td (${plain(words)}) Tj ET\n`;      // always in black, whatever was filled before
// The sign in a cell of each ink, drawn in a square of side s with its lower left corner at (x, y). Black needs none: it is the only solid one.
const SIGN_INK = [null, null, "1 1 1", "0.15 0.15 0.15", "1 1 1", "0.15 0.15 0.15"];
function sign(ink, x, y, s) {
  const a = s * 0.25, b = s * 0.75, m = s / 2, at = (dx, dy) => `${n2(x + dx)} ${n2(y + dy)}`;
  if (ink === 2) return `${at(a, a)} m ${at(b, b)} l ${at(a, b)} m ${at(b, a)} l S\n`;                              // red: a cross
  if (ink === 3) return `${at(m - s * 0.12, m - s * 0.12)} ${n2(s * 0.24)} ${n2(s * 0.24)} re f\n`;                  // yellow: a dot
  if (ink === 4) return `${at(m, a)} m ${at(m, b)} l ${at(a, m)} m ${at(b, m)} l S\n`;                              // green: a plus
  if (ink === 5) return `${at(a, a)} m ${at(b, b)} l S\n`;                                                          // orange: a stroke
  return "";
}
export const SIGN_NAMES = [null, "solid", "a cross", "a dot", "a plus", "a stroke"];

// The cells x0..x0+w, y0..y0+h of a pattern, drawn with their lower left corner at (left, bottom) and `cell` points to a stitch.
function drawCells(pattern, x0, y0, w, h, left, bottom, cell, signs) {
  let out = "";
  const top = bottom + h * cell;
  for (let ink = 1; ink <= 5; ink++) {
    let fill = "", marks = "";
    for (let r = 0; r < h; r++) {
      const y = top - (r + 1) * cell;
      for (let c = 0; c < w; c++) {
        if (pattern.cells[(y0 + r) * pattern.w + x0 + c] !== ink) continue;
        let run = 1;
        while (c + run < w && pattern.cells[(y0 + r) * pattern.w + x0 + c + run] === ink) run++;
        fill += `${n2(left + c * cell)} ${n2(y)} ${n2(run * cell)} ${n2(cell)} re\n`;
        if (signs) for (let k = 0; k < run; k++) marks += sign(ink, left + (c + k) * cell, y, cell);
        c += run - 1;
      }
    }
    if (fill) out += `${rgb(ink)} rg\n${fill}f\n`;
    if (marks) out += `${SIGN_INK[ink]} RG ${SIGN_INK[ink]} rg ${n2(Math.max(0.5, cell * 0.11))} w\n${marks}`;
  }
  return out;
}

function chartPage(pattern, plan, page, number, total, title) {
  const { cell } = plan, left = EDGE + RULER, top = PAGE[1] - EDGE - HEAD - RULER, bottom = top - page.h * cell, right = left + page.w * cell;
  let out = text(EDGE, PAGE[1] - EDGE - 12, 11, title, true);
  out += text(EDGE, PAGE[1] - EDGE - 26, 8.5, `Page ${number} of ${total}  \xb7  columns ${page.x + 1} to ${page.x + page.w}, rows ${page.y + 1} to ${page.y + page.h}`);
  out += drawCells(pattern, page.x, page.y, page.w, page.h, left, bottom, cell, true);
  // the grid: a thin line for every stitch, a heavy one for every ten, counted from the pattern's own first row and column
  let thin = "", heavy = "";
  for (let c = 0; c <= page.w; c++) { const x = n2(left + c * cell), line = `${x} ${n2(bottom)} m ${x} ${n2(top)} l\n`; if ((page.x + c) % 10 === 0 || c === 0 || c === page.w) heavy += line; else thin += line; }
  for (let r = 0; r <= page.h; r++) { const y = n2(top - r * cell), line = `${n2(left)} ${y} m ${n2(right)} ${y} l\n`; if ((page.y + r) % 10 === 0 || r === 0 || r === page.h) heavy += line; else thin += line; }
  out += `0.55 0.55 0.55 RG 0.25 w\n${thin}S\n0 0 0 RG 0.8 w\n${heavy}S\n`;
  // numbers along the top and down the left, at every tenth stitch
  for (let c = 10 - (page.x % 10); c <= page.w; c += 10) out += text(left + c * cell - (page.x + c >= 100 ? 9 : 6), top + 4, 6.5, page.x + c);
  for (let r = 10 - (page.y % 10); r <= page.h; r += 10) out += text(EDGE - 2, top - r * cell + 1, 6.5, page.y + r);
  out += text(EDGE, EDGE - 4, 7, "Made with See Your Slop  \xb7  misterclarity.github.io/see-your-slop");
  return out;
}

function keyPage(pattern, plan, title, made) {
  const { w, h } = pattern, { counts, pages } = plan, total = pages.length + 1;
  let y = PAGE[1] - EDGE - 20, out = text(EDGE, y, 20, title, true);
  out += text(EDGE, y -= 20, 11, `A chart to stitch${made ? `  \xb7  ${made}` : ""}`);
  out += text(EDGE, y -= 30, 11, `${w} by ${h} stitches, on ${pages.length} chart ${pages.length === 1 ? "page" : "pages"} after this one.`);
  out += text(EDGE, y -= 26, 12, "How large it comes out", true);
  for (const count of [14, 16, 18]) {
    const cm = (v) => (v / count * 2.54).toFixed(1), inch = (v) => (v / count).toFixed(1);
    out += text(EDGE, y -= 15, 10, `On ${count}-count fabric (${count} stitches to the inch): ${cm(w)} by ${cm(h)} cm, or ${inch(w)} by ${inch(h)} inches, before any border.`);
  }
  out += text(EDGE, y -= 30, 12, "Threads", true);
  y -= 15;
  out += text(EDGE, y, 8.5, "Sign") + text(EDGE + 62, y, 8.5, "Colour") + text(EDGE + 128, y, 8.5, "Thread") + text(EDGE + 356, y, 8.5, "Stitches");       // each heading over its column
  for (let ink = 1; ink <= 5; ink++) {
    if (!counts[ink]) continue;
    y -= 22;
    out += `${rgb(ink)} rg ${n2(EDGE)} ${n2(y - 4)} 16 16 re f\n`;
    if (SIGN_INK[ink]) out += `${SIGN_INK[ink]} RG ${SIGN_INK[ink]} rg 1.6 w\n${sign(ink, EDGE, y - 4, 16)}`;
    out += `0 0 0 RG 0.6 w ${n2(EDGE)} ${n2(y - 4)} 16 16 re S\n`;
    out += text(EDGE + 62, y, 10, THREADS[ink].colour) + text(EDGE + 128, y, 10, `DMC ${THREADS[ink].dmc}  ${THREADS[ink].thread}`) + text(EDGE + 356, y, 10, counts[ink].toLocaleString("en-US"));
  }
  const stitched = counts.slice(1).reduce((sum, v) => sum + v, 0);
  out += text(EDGE, y -= 24, 10, `${stitched.toLocaleString("en-US")} stitches in all. Squares with no colour are left unstitched: ${counts[0].toLocaleString("en-US")} of them.`);
  out += text(EDGE, y -= 22, 8.5, "The threads are DMC stranded cottons close to the colours on screen. They were picked without thread in hand.");
  out += text(EDGE, y -= 12, 8.5, "Thread, screen and printer never agree exactly, so check them against a real shade card before you buy.");
  out += text(EDGE, y -= 22, 8.5, "On the chart pages a heavy line runs every ten stitches, and the numbers along the top and the left count stitches");
  out += text(EDGE, y -= 12, 8.5, `from the first column and the first row of the whole pattern.${plan.cols < w ? " A wide pattern is cut into strips: pages follow left to right, then down." : " Pages follow one another from top to bottom."}`);
  // the whole pattern, small, with the pages marked on it, if it can be shown at a size worth looking at
  const room = y - 44 - EDGE - FOOT, scale = Math.min(4, (PAGE[0] - 2 * EDGE) / w, room / h);
  if (scale >= 0.9 && room > 60) {
    const left = EDGE, bottom = y - 44 - h * scale;
    out += text(EDGE, y - 32, 12, "The whole pattern", true);
    out += drawCells(pattern, 0, 0, w, h, left, bottom, scale, false);
    out += "0 0 0 RG 0.5 w\n";
    pages.forEach((p, i) => {
      out += `${n2(left + p.x * scale)} ${n2(bottom + (h - p.y - p.h) * scale)} ${n2(p.w * scale)} ${n2(p.h * scale)} re S\n`;
      if (pages.length > 1 && p.h * scale > 14) out += `1 1 1 rg ${n2(left + p.x * scale + 2)} ${n2(bottom + (h - p.y) * scale - 12)} 34 10 re f\n` + text(left + p.x * scale + 4, bottom + (h - p.y) * scale - 10, 7, `page ${i + 2}`);
    });
  }
  out += text(EDGE, EDGE - 4, 7, `Page 1 of ${total}  \xb7  Made with See Your Slop  \xb7  misterclarity.github.io/see-your-slop`);
  return out;
}

// ---- the file --------------------------------------------------------------------------------------
const bytesOf = (words) => Uint8Array.from(words, (c) => c.charCodeAt(0) & 0xff);
async function squeeze(bytes) {
  if (typeof CompressionStream === "undefined") return null;
  const packed = await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate"))).arrayBuffer();
  return new Uint8Array(packed);
}

/**
 * The pattern as a PDF: a first page with the thread key and the finished size, then the chart pages.
 * `title` heads every page and `made` (a date in words, say) is added to the first. Returns a Uint8Array.
 * Throws a RangeError for a pattern that would need more than MAX_PAGES pages.
 */
export async function chartPdf(pattern, { title = "A pattern", made = "" } = {}) {
  const plan = chartPlan(pattern);
  if (plan.pages.length > MAX_PAGES) throw new RangeError(`This pattern would need ${plan.pages.length} chart pages.`);
  const total = plan.pages.length + 1;
  const streams = [keyPage(pattern, plan, title, made), ...plan.pages.map((page, i) => chartPage(pattern, plan, page, i + 2, total, title))];
  // objects: 1 the catalogue, 2 the list of pages, 3 and 4 the two fonts, then a page and its drawing for each stream
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Count ${streams.length} /Kids [${streams.map((_, i) => `${5 + 2 * i} 0 R`).join(" ")}] >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
  ];
  for (let i = 0; i < streams.length; i++) {
    const raw = bytesOf(streams[i]), packed = await squeeze(raw);
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE[0]} ${PAGE[1]}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${6 + 2 * i} 0 R >>`);
    objects.push({ head: `<< /Length ${(packed || raw).length}${packed ? " /Filter /FlateDecode" : ""} >>`, data: packed || raw });
  }
  const parts = [bytesOf("%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")], offsets = [];
  let at = parts[0].length;
  const add = (piece) => { const b = typeof piece === "string" ? bytesOf(piece) : piece; parts.push(b); at += b.length; };
  objects.forEach((object, i) => {
    offsets.push(at);
    if (typeof object === "string") add(`${i + 1} 0 obj\n${object}\nendobj\n`);
    else { add(`${i + 1} 0 obj\n${object.head}\nstream\n`); add(object.data); add("\nendstream\nendobj\n"); }
  });
  const start = at;
  add(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`);
  const file = new Uint8Array(at);
  let to = 0;
  for (const p of parts) { file.set(p, to); to += p.length; }
  return file;
}
