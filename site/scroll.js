// The flat drawing as the pictures of a film (film.js): the pattern goes past, a frame goes from motif to motif as each is
// heard, and the motif swells for a moment. It is drawn on a canvas from the cells of the pattern.

import { IMAGE_PALETTE, renderIndexed } from "./pattern.js";
import { RATE, sides } from "./film.js";

const TALL = 40;                              // so many rows of cells are drawn in one go and kept
const INK = "#262426", SHEET = "#fffdf8", PAPER = "#f3efe6", YELLOW = "#e9c438";
const ease = (t) => t * t * (3 - 2 * t), clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

/** A few words in a frame at the lower left of a picture, such as the name of the function that is heard. */
export function caption(g, words, { dark = false, font = "monospace" } = {}) {
  if (!words) return;
  const { width, height } = g.canvas, unit = Math.min(width, height) / 40, pad = unit * 0.75, line = Math.max(2, Math.round(unit / 9));
  g.save();
  g.font = `500 ${Math.round(unit * 1.15)}px ${font}`; g.textBaseline = "middle"; g.textAlign = "left";
  let said = words;
  while (said.length > 4 && g.measureText(said).width > width - unit * 6) said = `${said.replace(/…$/, "").slice(0, -1)}…`;
  const w = Math.round(g.measureText(said).width + pad * 2), h = Math.round(unit * 2.3), x = Math.round(unit * 1.6), y = Math.round(height - unit * 1.6 - h);
  g.fillStyle = dark ? "#0c1022" : SHEET; g.fillRect(x, y, w, h);
  g.strokeStyle = dark ? "#dfe5ff" : INK; g.lineWidth = line; g.strokeRect(x + line / 2, y + line / 2, w - line, h - line);
  g.fillStyle = dark ? "#dfe5ff" : INK; g.fillText(said, x + pad, y + h / 2 + line / 2);
  g.restore();
}
/** Let the picture go down into one colour, so far. */
export function fade(g, much, colour) { if (much <= 0) return; g.save(); g.globalAlpha = Math.min(1, much); g.fillStyle = colour; g.fillRect(0, 0, g.canvas.width, g.canvas.height); g.restore(); }

// ------------------------------------------------------------- where the view is
const CALM = 0.9, GIVES = 0.3, STEP = 0.1;      // seconds: how long a view stands at the least before another takes its place, how long that takes, and how finely a way is worked out

/**
 * Where the view is, moment by moment, so that what is heard is in it. It glides along with the tune. If the tune goes far
 * back, as at the end of a long loop, the view does not rush after it: the old one gives way to a new one, as when a page is
 * turned. And if most of the tune is too fast for gliding, it goes page by page, and each page stands still.
 *   events   [{ t, from, to }]: when something begins to be heard, in seconds, and from where to where it reaches down the sheet, in points
 *   since    when the film begins, until: when it ends
 *   high     how high the view is, most: how far down it can go
 *   fast     more points a second than this are too fast
 * Returns a function of the time, which gives { top, next, much }: where the view begins, and while another takes its place, where that begins and how much of it is seen already, 0 to 1.
 */
export function viewOf(events, { since, until, high, most, fast }) {
  if (!events.length) return () => ({ top: 0, next: null, much: 0 });
  const edge = high * 0.07, lo = (e) => clamp(e.to + edge - high, 0, most), hi = (e) => Math.max(lo(e), clamp(e.from - edge, 0, most));      // the view may begin anywhere between these two
  // What can be shown without a break: [{ t, list, from, to }], from when on, what is heard meanwhile, and how far that reaches.
  // `holds` says whether something more fits in. A view stays for a while, so what is heard only for a moment, far from what
  // comes before and after it, is not gone after: that is done only if more is seen of the next while than without it.
  const shots = (holds) => {
    const begin = (e, t) => ({ t, list: [e], from: e.from, to: e.to }), all = [begin(events[0], since)];
    for (let i = 1; i < events.length; i++) {
      const e = events[i], shot = all[all.length - 1], t = Math.max(e.t, shot.t + CALM), next = begin(e, t);
      if (holds(shot, e)) { shot.list.push(e); shot.from = Math.min(shot.from, e.from); shot.to = Math.max(shot.to, e.to); continue; }
      const seen = (one) => { let sum = 0; for (let k = i; k < events.length && events[k].t < t + CALM; k++) if (holds(one, events[k])) sum += Math.max(0, Math.min(k + 1 < events.length ? events[k + 1].t : until, t + CALM) - Math.max(events[k].t, t)); return sum; };
      if (seen(next) > seen(shot) + 0.05) all.push(next);
    }
    return all;
  };
  // Along with the tune: always where what is heard is in view, and otherwise as straight as a thread that is pulled tight.
  const glide = (list, from, to) => {
    const n = Math.ceil((to - from) / STEP) + 2, way = new Float64Array(n), low = new Float64Array(n), top = new Float64Array(n);
    for (let i = 0, k = 0; i < n; i++) {
      while (k + 1 < list.length && list[k + 1].t <= from + i * STEP) k++;
      low[i] = lo(list[k]); top[i] = hi(list[k]); way[i] = clamp((list[k].from + list[k].to) / 2 - high * 0.42, low[i], top[i]);
    }
    for (let times = 0; times < 160; times++) for (let i = 1, was = way[0]; i < n - 1; i++) { const v = (was + 2 * way[i] + way[i + 1]) / 4; was = way[i]; way[i] = clamp(v, low[i], top[i]); }
    return way;
  };
  const at = (way, x) => {                             // between the places that were worked out it bends softly
    const i = Math.floor(x), u = x - i, v = 1 - u, p = (k) => way[clamp(i + k, 0, way.length - 1)];
    return (p(-1) * v * v * v + p(0) * (3 * u * u * u - 6 * u * u + 4) + p(1) * (3 * v * v * v - 6 * v * v + 4) + p(2) * u * u * u) / 6;
  };
  let all = shots(({ list }, e) => { const was = list[list.length - 1]; return lo(e) <= hi(was) && hi(e) >= lo(was); });
  const begins = (i) => all[i].t, ends = (i) => (i + 1 < all.length ? all[i + 1].t : until);
  let ways = all.map((shot, i) => glide(shot.list, begins(i), ends(i))), rushes = 0, steps = 0;
  for (const way of ways) for (let i = 1; i < way.length; i++) { steps++; if (Math.abs(way[i] - way[i - 1]) > fast * STEP) rushes++; }
  if (rushes > steps * 0.04) {
    all = shots(({ from, to }, e) => Math.max(to, e.to) - Math.min(from, e.from) <= high - edge * 2);
    ways = all.map(({ from }) => [clamp(from - edge, 0, most)]);
  }
  const where = (i, t) => at(ways[i], clamp((t - begins(i)) / STEP, 0, ways[i].length - 1));
  let i = 0;
  return (t) => {
    if (t < begins(i)) i = 0;
    while (i + 1 < all.length && t >= ends(i)) i++;
    // a new view begins to come before what is heard in it, and is all there a moment after that begins
    const early = GIVES * 2 / 3, late = GIVES / 3;
    if (i + 1 < all.length && t > ends(i) - early) return { top: where(i, t), next: where(i + 1, t), much: ease((t - ends(i) + early) / GIVES) };
    if (i && t < begins(i) + late) return { top: where(i - 1, t), next: where(i, t), much: ease((t - begins(i) + early) / GIVES) };
    return { top: where(i, t), next: null, much: 0 };
  };
}

// ------------------------------------------------------------- the film
/**
 * The reel of a flat drawing.
 *   pattern   { w, h, cells, boxes }, as buildPattern or drawSound gives it
 *   sound     what is heard, RATE samples a second, from its first moment to its last. One channel, or a list of two
 *   hears     what is heard at a moment, in seconds: { at, boxes, name }: which one it is, where it is drawn, and what is written below
 *   whole     whether the sound comes to its own end; otherwise the film fades out
 */
export function scrollReel({ pattern, sound, hears, whole = true, width, height, fps, font }) {
  const LEAD = 0.5, REST = whole ? 1 : 0, seconds = sides(sound)[0].length / RATE, many = Math.round((LEAD + seconds + REST) * fps);
  // The cells are as large as the width allows, and there is always a little paper around them. Of a drawing that goes past quickly they are smaller, so that more of it is in view.
  const margin = Math.round(Math.min(width, height) * 0.045), full = clamp(Math.floor((width - margin * 2) / pattern.w), 1, 40), cell = clamp(Math.floor(height / (pattern.h / seconds * 2)), Math.ceil(full * 0.62), full);
  const left = Math.round((width - pattern.w * cell) / 2), long = pattern.h * cell, most = Math.max(0, long + margin * 2 - height), down = margin + Math.max(0, Math.round((height - long - margin * 2) / 2));      // a short one stands in the middle
  const colours = new Uint32Array(IMAGE_PALETTE.map(([r, g, b]) => (255 << 24 | b << 16 | g << 8 | r) >>> 0)), kept = new Map();
  const canvas = (w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };
  const piece = (n) => {                               // rows n * TALL and on, as a canvas; the last few are kept
    let one = kept.get(n);
    if (!one) {
      const { width: w, height: h, raw } = renderIndexed(pattern, cell, { from: n * TALL, to: Math.min(pattern.h, (n + 1) * TALL) }), data = new ImageData(w, h), into = new Uint32Array(data.data.buffer);
      for (let y = 0, k = 0; y < h; y++) for (let x = 0, i = y * (w + 1) + 1; x < w; x++) into[k++] = colours[raw[i++]];
      one = canvas(w, h); one.getContext("2d").putImageData(data, 0, 0);
      kept.set(n, one);
      if (kept.size > 14) kept.delete(kept.keys().next().value);
    }
    return one;
  };
  // What is heard when, and where that is. If it is drawn in two places that are not in view together, the first counts.
  const events = [];
  for (let k = 0, last = null; k < seconds * 40; k++) {
    const { at, boxes } = hears(k / 40);
    if (at === last || !boxes.length) continue;
    last = at;
    const from = Math.min(...boxes.map((b) => b.y)), to = Math.max(...boxes.map((b) => b.y + b.h)), near = (to - from) * cell < height * 0.8, [first] = boxes;
    events.push({ t: k / 40, from: down + (near ? from : first.y) * cell, to: down + (near ? to : first.y + first.h) * cell });
  }
  const view = viewOf(events, { since: -LEAD, until: seconds + REST, high: height, most, fast: cell * 20 });
  const padded = (one) => { const out = new Float32Array(Math.round(many / fps * RATE)), at = Math.round(LEAD * RATE); out.set(one.subarray(0, Math.min(one.length, out.length - at)), at); return out; }, all = Array.isArray(sound) ? sound.map(padded) : padded(sound);
  let was = null, since = 0, other = null;
  // The sheet as it is seen from `top` on, with a frame around what is heard.
  const sheet = (g, top, now, t) => {
    const y = down - Math.round(top), line = Math.max(2, Math.round(cell / 6));
    g.fillStyle = PAPER; g.fillRect(0, 0, width, height);
    g.imageSmoothingEnabled = false;
    for (let n = Math.max(0, Math.floor(-y / cell / TALL)); n * TALL < Math.min((height - y) / cell, pattern.h); n++) g.drawImage(piece(n), left, y + n * TALL * cell);
    g.strokeStyle = INK; g.lineWidth = line; g.strokeRect(left - line / 2, y - line / 2, pattern.w * cell + line, long + line);
    if (!now) return;
    const swell = 1 + 0.22 * Math.exp(-(t - since) / 0.16);
    for (const b of now.boxes) {
      const w = b.w * cell, h = b.h * cell, x = left + b.x * cell, W = w * swell, H = h * swell, X = x - (W - w) / 2, Y = y + b.y * cell - (H - h) / 2, frame = Math.max(3, Math.round(cell / 4)), dark = Math.max(2, Math.round(cell / 8));
      if (Y > height || Y + H < 0) continue;
      g.save(); g.beginPath(); g.rect(X, Y, W, H); g.clip(); g.translate(X, Y); g.scale(swell, swell); g.translate(-b.x * cell, -b.y * cell);
      for (let n = Math.floor(b.y / TALL); n * TALL < b.y + b.h; n++) g.drawImage(piece(n), 0, n * TALL * cell);
      g.restore();
      g.lineWidth = frame + dark * 2; g.strokeStyle = INK; g.strokeRect(X - frame / 2, Y - frame / 2, W + frame, H + frame);
      g.lineWidth = frame; g.strokeStyle = YELLOW; g.strokeRect(X - frame / 2, Y - frame / 2, W + frame, H + frame);
    }
  };
  return {
    many, fps, sound: all,
    draw(k, g) {
      const t = k / fps - LEAD, { top, next, much } = view(t), now = t >= 0 && t < seconds ? hears(t) : null;
      if (now && now.at !== was) { was = now.at; since = t; }
      sheet(g, top, now, t);
      if (next !== null) {
        other ??= canvas(width, height);
        sheet(other.getContext("2d"), next, now, t);
        g.save(); g.globalAlpha = much; g.drawImage(other, 0, 0); g.restore();
      }
      caption(g, now ? now.name : "", { font });
      if (!whole) fade(g, ease(clamp((t - seconds + 0.8) / 0.8, 0, 1)), PAPER);
    },
    end() { kept.clear(); other = null; },
  };
}
