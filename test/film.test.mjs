// Films (site/film.js, mp4.js, scroll.js, filmbox.js) without a browser: the file is put together so that every picture and
// every bit of sound is found again, at its time; the view of a flat drawing has in it what is heard; the lengths on offer.
// What the browser's own encoders make of it is tried in test/browser/film_walkthrough.py. Run from the repository root.
import { readFileSync } from "node:fs";
import { parser as python } from "@lezer/python";
import { parser as javascript } from "@lezer/javascript";
import { aacSetup, fromWire, frontOf, goodSetup } from "../site/mp4.js";
import { RATE, twice, upTo } from "../site/film.js";
import { lengthsOf } from "../site/filmbox.js";
import { buildPattern, strandsOf, toIR } from "../site/pattern.js";
import { SLICE } from "../site/sound.js";
import { tuneOf } from "../site/tune.js";
import { SAMPLES } from "../site/samples.js";

let fails = 0;
const check = (ok, what, got) => { if (!ok) { fails++; console.log("FAIL", what, got === undefined ? "" : `\n   got ${JSON.stringify(got)?.slice(0, 700)}`); } };
const hex = (s) => Uint8Array.from(s.match(/../g), (b) => parseInt(b, 16)), same = (a, b) => a && b && a.length === b.length && a.every((v, i) => v === b[i]);
const join = (list) => { const out = new Uint8Array(list.reduce((n, b) => n + b.length, 0)); let at = 0; for (const b of list) { out.set(b, at); at += b.length; } return out; };

// ---- a reader of such files that knows nothing of the writer: boxes in boxes
const INSIDE = new Set(["moov", "trak", "mdia", "minf", "dinf", "stbl", "edts"]);
function boxesOf(bytes, from = 0, to = bytes.length) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), out = [];
  for (let at = from; at < to;) {
    let size = v.getUint32(at), head = 8;
    const name = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    if (size === 1) { size = Number(v.getBigUint64(at + 8)); head = 16; }
    out.push({ name, at, head, size, body: bytes.subarray(at + head, Math.min(at + size, bytes.length)), inside: INSIDE.has(name) ? boxesOf(bytes, at + head, at + size) : [] });
    if (size < head) throw new Error(`a box called ${name} of ${size} bytes`);
    at += size;
  }
  return out;
}
const find = (boxes, path) => path.split("/").reduce((here, name) => (here.inside || here).find((b) => b.name === name) || { inside: [] }, { inside: boxes });
const numbers = (box, from = 0) => { const b = box.body, v = new DataView(b.buffer, b.byteOffset, b.byteLength), out = []; for (let i = from; i + 4 <= b.length; i += 4) out.push(v.getUint32(i)); return out; };
/** What a player makes of one track: for every sample where it lies, how large it is, and from when to when it is seen, in seconds of the film. */
function track(boxes, n) {
  const t = boxes.find((b) => b.name === "moov").inside.filter((b) => b.name === "trak")[n], table = (name) => find(t.inside, `mdia/minf/stbl/${name}`), rate = numbers(find(t.inside, "mdia/mdhd"), 12)[0];
  const [, many, ...sizes] = [...numbers(table("stsz"), 4).slice(0, 2), ...numbers(table("stsz"), 12)], same = numbers(table("stsz"), 4)[0], [, ...times] = numbers(table("stts"), 4), late = table("ctts").body ? numbers(table("ctts"), 8) : null;
  const wide = table("co64").body, spots = wide ? Array.from({ length: numbers(wide ? table("co64") : 0, 4)[0] }, (_, i) => Number(new DataView(wide.buffer, wide.byteOffset).getBigUint64(8 + i * 8))) : numbers(table("stco"), 8), [, ...held] = numbers(table("stsc"), 4);
  const skip = find(t.inside, "edts/elst").body ? numbers(find(t.inside, "edts/elst"), 8) : [0, 0], long = [], seen = [], out = [];
  for (let i = 0; i < times.length; i += 2) for (let k = 0; k < times[i]; k++) long.push(times[i + 1]);
  if (late) for (let i = 0; i < late.length; i += 2) for (let k = 0; k < late[i]; k++) seen.push(late[i + 1]);
  let s = 0, now = 0;
  spots.forEach((spot, c) => {
    let per = 0;
    for (let i = 0; i < held.length; i += 3) if (held[i] <= c + 1) per = held[i + 1];
    for (let k = 0; k < per; k++) { const size = same || sizes[s]; out.push({ at: spot, size, from: (now + (seen[s] || 0) - skip[1]) / rate, long: long[s] / rate }); spot += size; now += long[s]; s++; }
  });
  return { many: same ? many : sizes.length, samples: out, rate, table, box: t, whole: numbers(find(t.inside, "mdia/mdhd"), 16)[0] / rate, shown: numbers(find(t.inside, "tkhd"), 20)[0], skip };
}

// ---- the setup of the sound and of the pictures
check(same(aacSetup(48000, 2), hex("1190")) && same(aacSetup(44100, 2), hex("1210")) && same(aacSetup(48000, 1), hex("1188")), "what an AAC decoder has to know, as the standard writes it", [...aacSetup(48000, 2)]);
const REAL = hex("01640c1effe1001367640c1eac18d01405ff2cdc0434041e1108d401000468ce3c80fdf8f800");      // the avcC of a film that Chrome made
check(goodSetup(REAL), "a real avcC is taken for one");
check(!goodSetup(null) && !goodSetup(REAL.subarray(0, 20)) && !goodSetup(new Uint8Array(40)) && !goodSetup(hex("01640028ffe100c8010203040506")) && !goodSetup(REAL.map((b, i) => (i === 1 ? 66 : b))) && !goodSetup(REAL.map((b, i) => (i === 5 ? 0xe0 : b))), "one that is cut off, empty, too long for itself, of another kind than it says, or without a description is not");
{
  const sps = REAL.subarray(8, 27), pps = REAL.subarray(30, 34), idr = hex("65b8040102030405000003"), more = hex("41e00102"), mark = hex("00000001"), short = hex("000001");
  const got = fromWire(join([mark, hex("09f0"), mark, sps, mark, pps, short, idr.subarray(0, 8), mark, more]));
  check(same(got.setup, REAL), "the same avcC is made from the descriptions that a picture brings along over a wire", got.setup && [...got.setup].map((b) => b.toString(16).padStart(2, "0")).join(""));
  check(same(got.data, join([hex("00000008"), idr.subarray(0, 8), hex("00000004"), more])), "and what is left is each part behind its length, without the descriptions and the marks", [...got.data]);
  check(fromWire(join([mark, more])).setup === null, "a picture without descriptions has no setup");
}

// ---- the file: three seconds of pictures at ten a second and of sound in packets, a second of each in turn
const video = (many, shown, more = {}) => ({ kind: "avc1", setup: REAL, width: 640, height: 360, fps: 10, sizes: Array.from({ length: many }, (_, i) => 50 + i * 3), keys: [0, 20], shown, colours: { primaries: "bt709", transfer: "bt709", matrix: "bt709", fullRange: false }, ...more });
const upTill = (n) => Array.from({ length: n }, (_, i) => i);
function made(v, a, { pieces = 3 } = {}) {
  const lies = [], data = [], sum = (l) => l.reduce((x, y) => x + y, 0), rows = [v.sizes, a.sizes].map((sizes, of) => sizes.map((n, i) => new Uint8Array(n).fill(of * 128 + i % 128))), cut = (list, i) => list.slice(Math.ceil(list.length * i / pieces), Math.ceil(list.length * (i + 1) / pieces));
  for (let i = 0; i < pieces; i++) for (const of of [0, 1]) { const some = cut(rows[of], i); if (some.length) { lies.push({ of: of ? "audio" : "video", many: a.kind === "sowt" && of ? sum(some.map((b) => b.length)) / (a.channels * 2) : some.length, bytes: sum(some.map((b) => b.length)) }); data.push(...some); } }
  return join([frontOf({ video: v, audio: a.kind === "sowt" ? { ...a, sizes: [] } : a, lies, made: 0 }), ...data]);
}
const aac = { kind: "mp4a", setup: aacSetup(RATE, 2), rate: RATE, channels: 2, each: 1024, skip: 2112, long: RATE * 3, sizes: Array.from({ length: 143 }, (_, i) => 200 + i % 7) };
{
  const file = made(video(30, upTill(30)), aac), boxes = boxesOf(file), pictures = track(boxes, 0), sound = track(boxes, 1);
  check(boxes.map((b) => b.name).join() === "ftyp,moov,mdat" && boxes[2].at + boxes[2].size === file.length, "the file: what it is, what is in it, and then the pictures and the sound, to its last byte", boxes.map((b) => [b.name, b.size]));
  check(pictures.samples.length === 30 && pictures.samples.every((s, i) => s.size === 50 + i * 3 && file.subarray(s.at, s.at + s.size).every((b) => b === i)), "every picture is where the tables say", pictures.samples.slice(0, 3));
  check(sound.samples.length === 143 && sound.samples.every((s, i) => file.subarray(s.at, s.at + s.size).every((b) => b === 128 + i % 128)), "and so is every packet of sound", sound.samples.slice(0, 3));
  check(pictures.samples.every((s, i) => Math.abs(s.from - i / 10) < 1e-9 && Math.abs(s.long - 0.1) < 1e-9), "a picture stands for a tenth of a second, and the first is seen at once", pictures.samples.slice(0, 3));
  check(Math.abs(sound.samples[0].from + 2112 / RATE) < 1e-9 && sound.shown === 48000 * 3, "the run-up of the sound is skipped, and it is as long as it was", [sound.samples[0].from, sound.shown]);
  check(numbers(pictures.table("stss"), 8).join() === "1,21", "the pictures that can be drawn by themselves are named", numbers(pictures.table("stss"), 8));
  const entry = pictures.table("stsd").body.subarray(8), inner = boxesOf(entry, 86, entry.length);
  check(String.fromCharCode(...entry.subarray(4, 8)) === "avc1" && same(inner[0].body, REAL) && inner.map((b) => b.name).join() === "avcC,colr,pasp" && same(inner[1].body, hex("6e636c7800010001000100")), "the pictures say how they are packed, and what their colours mean", inner.map((b) => [b.name, [...b.body]]));
  const es = [...sound.table("stsd").body].map((b) => b.toString(16).padStart(2, "0")).join("");
  check(es.includes("65736473") && es.includes("05808080021190068080800102"), "the sound says how it is packed", es);
}
{                                                      // B, P and I pictures: they lie in another order than they are seen in
  const order = [0, 3, 1, 2, 6, 4, 5, 9, 7, 8], file = made(video(10, order, { keys: [0] }), aac), { samples } = track(boxesOf(file), 0);
  check(samples.every((s, i) => Math.abs(s.from - order[i] / 10) < 1e-9), "pictures that lie in another order are seen in the right one", samples.map((s) => +s.from.toFixed(3)));
  check(track(boxesOf(file), 0).skip[1] > 0, "and the film begins with the first of them");
}
{                                                      // the encoder has left out two
  const shown = [0, 1, 2, 3, 5, 6, 8, 9], file = made(video(8, shown, { keys: [0] }), aac), { samples, whole } = track(boxesOf(file), 0);
  check(samples.every((s, i) => Math.abs(s.from - shown[i] / 10) < 1e-9) && Math.abs(samples[3].long - 0.2) < 1e-9 && Math.abs(whole - 1) < 1e-9, "where a picture is missing, the one before it stands for longer, and the rest keep their time", [samples.map((s) => +s.from.toFixed(3)), whole]);
}
{                                                      // no encoder for the sound: a MOV
  const file = made(video(30, upTill(30)), { kind: "sowt", setup: null, rate: RATE, channels: 2, each: 1, skip: 0, long: RATE * 3, sizes: [RATE * 4, RATE * 4, RATE * 4] }), boxes = boxesOf(file), sound = track(boxes, 1);
  check(String.fromCharCode(...boxes[0].body.subarray(0, 4)) === "qt  " && sound.many === RATE * 3 && sound.samples.length === RATE * 3 && sound.samples[RATE * 3 - 1].at + 4 === file.length, "sound as it is makes the file a MOV, with a sample for each moment", [sound.many, sound.samples.length]);
  check(sound.samples.every((s, i) => file[s.at] === 128 + Math.floor(i / RATE)), "and each is where the tables say");
  check(find(boxes, "moov").inside.filter((b) => b.name === "trak").every((t) => find(t.inside, "mdia/minf").inside.some((b) => b.name === "hdlr" && String.fromCharCode(...b.body.subarray(4, 12)) === "dhlrurl ")), "as the older form of the file has it, each half says how its data is reached");
}
{                                                      // more than four gigabytes. Such a film is not made here, but the tables would hold it.
  const front = frontOf({ video: video(2, [0, 1], { sizes: [5e9, 3e9].map((n) => n / 2), keys: [0] }), audio: { ...aac, sizes: [10], long: 1024 }, lies: [{ of: "video", many: 1, bytes: 25e8 }, { of: "audio", many: 1, bytes: 25e8 }, { of: "video", many: 1, bytes: 15e8 }], made: 0 }), head = front.subarray(front.length - 16), { samples } = track(boxesOf(front.subarray(0, front.length - 16)), 0);
  check(samples[0].at === front.length && samples[1].at === front.length + 5e9 && String.fromCharCode(...head.subarray(4, 8)) === "mdat" && new DataView(head.buffer, head.byteOffset).getBigUint64(8) === 6500000016n, "of a very large file the places are written with longer numbers", samples);
}

// ---- the sound: twice as many samples a second, and the end of a part
{
  const n = 4800, half = Float32Array.from({ length: n }, (_, i) => Math.sin(2 * Math.PI * 3000 * i / 24000 + 0.4) * 0.5 + Math.sin(2 * Math.PI * 220 * i / 24000) * 0.4), full = twice(half);
  let worst = 0;
  for (let i = 200; i < n * 2 - 200; i++) worst = Math.max(worst, Math.abs(full[i] - (Math.sin(2 * Math.PI * 3000 * i / 48000 + 0.4) * 0.5 + Math.sin(2 * Math.PI * 220 * i / 48000) * 0.4)));
  check(full.length === n * 2 && half.every((v, i) => full[i * 2] === v) && worst < 0.002, "twice as many samples are the same sound", worst);
  const tone = new Float32Array(RATE * 4).fill(0.5), part = upTo(tone, 2.5);
  check(part.length === RATE * 2.5 && part[RATE] === 0.5 && part[part.length - 1] === 0 && part[part.length - Math.round(RATE * 0.6)] < 0.2 && tone[RATE * 2.5 - 1] === 0.5, "a part of a sound dies away at its end, and the sound itself is left alone", [part.length, part[part.length - 1]]);
  check(upTo(tone, Infinity).every((v) => v === 0.5) && upTo(tone, 4).length === tone.length && upTo(tone, 4)[tone.length - 1] === 0.5, "all of it is as it was");
}

// ---- how much of it can be filmed
{
  const words = (lasts, round) => { const { list, first } = lengthsOf(lasts, round); return `${list.map((l) => l.words).join(" | ")} > ${list[first].words}`; };
  check(words(24, false) === "All of it · 0:24 > All of it · 0:24", "what is short is filmed whole", words(24, false));
  check(words(190, false) === "The first 30 seconds | The first minute | All of it · 3:10 > The first minute" && words(190, true) === words(190, false), "of what is long, a part can be filmed", words(190, false));
  check(words(8, true) === "Once · 0:08 | 4 times · 0:32 | 8 times · 1:04 > 4 times · 0:32" && words(40, true) === "Once · 0:40 | Twice · 1:20 > Once · 0:40" && words(70, true) === "Once · 1:10 > Once · 1:10", "what goes round and round is filmed so many times over, always to its end", [words(8, true), words(40, true)]);
  check(lengthsOf(301, false, true).list.at(-1).words === "All that is played · 5:01", "of what is longer than what is played it does not say that it is all");
  check(lengthsOf(8, true).list.map((l) => l.seconds).join() === "Infinity,32,64" && lengthsOf(190, false).list.map((l) => l.seconds).join() === "30,60,Infinity", "and these are the seconds");
}

// ---- the flat drawing goes past. A pen that only writes down what is drawn, in place of a canvas
globalThis.ImageData = class { constructor(w, h) { this.width = w; this.height = h; this.data = new Uint8ClampedArray(w * h * 4); } };
const pen = (canvas) => ({ canvas, did: [], globalAlpha: 1, save() {}, restore() { this.globalAlpha = 1; }, fillRect(...a) { this.did.push(["fill", this.fillStyle, ...a, this.globalAlpha]); }, strokeRect(...a) { this.did.push(["frame", this.strokeStyle, ...a]); }, drawImage(...a) { this.did.push(["image", ...a, this.globalAlpha]); }, beginPath() {}, rect() {}, clip() {}, translate() {}, scale() {}, putImageData() {}, fillText(t) { this.did.push(["words", t]); }, measureText: (t) => ({ width: t.length * 10 }) });
globalThis.document = { createElement: () => ({ getContext() { return this.pen ??= pen(this); } }) };
const { scrollReel, viewOf } = await import("../site/scroll.js");
const site = (name) => [readFileSync(new URL("../site/" + name, import.meta.url), "utf8"), "javascript"];
const flat = ([code, lang], { cells = 80, style = "plain", size: [width, height] = [1920, 1080], part = Infinity } = {}) => {
  const ir = toIR((lang === "python" ? python : javascript).parse(code), code, lang), pattern = buildPattern(ir, { width: cells, style }), { strands } = strandsOf(ir), tune = tuneOf(strands), { notes, parts } = tune, places = new Map(), lasts = tune.long * SLICE;
  for (const b of pattern.boxes) if (!b.band) places.set(b.at, [...(places.get(b.at) || []), b]);
  const hears = (s) => { const t = s / SLICE, one = notes.findLast((n) => n.t <= t) || notes[0], p = parts.findLast((x) => x.from <= t) || parts[0]; return { at: one.t, boxes: places.get(one.at) || [], name: strands[p.of].name || "" }; };
  const seconds = Math.min(lasts, part), reel = scrollReel({ pattern, sound: new Float32Array(Math.round(seconds * RATE)).fill(0.5), hears, whole: seconds === lasts, width, height, fps: 30, font: "x" }), canvas = { width, height }, g = pen(canvas);
  return { reel, hears, seconds, lasts, pattern, draw(k) { g.did = []; reel.draw(k, g); const page = g.did.find((d) => d[0] === "image" && d.length === 5 && d[1].width === width && d[1].height === height), sheet = g.did.find((d) => d[0] === "frame"), layers = [g.did, page ? page[1].pen.did : []]; if (page) page[1].pen.did = []; return { top: sheet[3], cell: null, turning: page ? page[4] : 0, frames: layers.map((l) => l.filter((d) => d[0] === "frame" && d[1] === "#e9c438").map(([, , x, y, w, h]) => ({ x, y, w, h }))), words: g.did.filter((d) => d[0] === "words").map((d) => d[1]), faded: Math.max(0, ...g.did.filter((d) => d[0] === "fill" && d[7 - 1] < 1).map((d) => d[6])), did: g.did }; } };
};
{
  const f = flat([SAMPLES["tidy-python"].code, "python"]), { reel } = f;
  check(reel.many === Math.round((0.5 + f.lasts + 1) * 30) && reel.sound.length === Math.round(reel.many / 30 * RATE) && reel.sound[RATE * 0.5 - 1] === 0 && reel.sound[RATE * 0.5] === 0.5, "a film of the drawing: half a second of silence, the tune, and a second to end on", [reel.many, f.lasts]);
  let seen = 0, lost = 0, moved = 0, was = null, names = new Set();
  for (let k = 0; k < reel.many; k++) {
    const t = k / 30 - 0.5, d = f.draw(k), here = t >= 0 && t < f.seconds;
    if (!here) { check(!d.frames[0].length && !d.words.length, "before and after the tune nothing is marked", [k, d.frames[0], d.words]); continue; }
    if (d.frames[0].some((r) => r.y > -4 && r.y + r.h < 1084)) seen++; else lost++;
    for (const n of d.words) names.add(n);
    if (was !== null) moved = Math.max(moved, Math.abs(d.top - was)); was = d.top;
  }
  check(!lost && seen > 400, "what is heard is always in view, in a yellow frame", [seen, lost]);
  check(moved > 2 && moved < 25, "the view glides after it, and never jumps", moved);
  check([...names].join() === "load_items,total_value,low_stock,report", "and below stands which function that is", [...names]);
  // the frame is around the motif that is heard, and that is larger for a moment
  const first = f.draw(Math.round(30 * (0.5 + 4.0)) + 1), then = f.draw(Math.round(30 * (0.5 + 4.0)) + 7), { boxes } = f.hears(4.05);
  check(first.frames[0].length === boxes.length && first.frames[0][0].w > boxes[0].w * 22 * 1.12 && then.frames[0][0].w < first.frames[0][0].w && then.frames[0][0].w > boxes[0].w * 22, "a motif swells as its note begins, and goes back", [boxes[0], first.frames[0], then.frames[0]]);
  // the same picture comes out whether the ones before it were drawn or not, but for the swelling, which needs to know when a note began
  const other = flat([SAMPLES["tidy-python"].code, "python"]);
  check(other.draw(300).top === f.draw(300).top, "where the view is depends on the moment alone");
}
{                                                      // long programs, in every look and every shape: what is heard is nearly always in view, the view is calm, and pages are not turned too often
  for (const [name, how, least, most] of [["brush.js", {}, 0.98, 2], ["solid.js", { style: "detail", cells: 40, size: [1080, 1920] }, 0.92, 45], ["pattern.js", { style: "chart" }, 0.96, 40], ["studio.js", { cells: 60, size: [1080, 1080] }, 0.98, 30]]) {
    const f = flat(site(name), { ...how, part: 60 });
    let seen = 0, all = 0, pages = 0, turning = false, quick = 0, was = null, shortest = 1e9, since = -1e9;
    for (let k = 15; k < f.reel.many; k++) {
      const d = f.draw(k), high = (how.size || [1920, 1080])[1], inView = (r) => r.y > -4 && r.y + r.h < high + 4;
      all++; if (d.frames[0].some(inView) || (d.turning && d.frames[1].some(inView))) seen++;
      if (d.turning && !turning) { pages++; shortest = Math.min(shortest, k - since); since = k; }
      if (was !== null && !d.turning && !turning && Math.abs(d.top - was) > 25) quick++;
      turning = !!d.turning; was = d.top;
    }
    check(seen / all > least, `${name}: what is heard is in view`, [seen, all, seen / all]);
    check(pages <= most && shortest >= 24 && quick < all * 0.02, `${name}: pages are turned calmly, and nothing rushes past`, { pages, shortest, quick });
  }
}
{                                                      // a part of a long one goes down into the paper at its end
  const f = flat(site("brush.js"), { part: 30 }), last = f.draw(f.reel.many - 1), before = f.draw(f.reel.many - 40);
  check(f.reel.many === Math.round(30.5 * 30) && String(last.did.at(-1).slice(0, 6)) === "fill,#f3efe6,0,0,1920,1080" && last.did.at(-1)[6] > 0.97 && before.did.at(-1)[0] !== "fill", "a film that ends in the middle fades out", last.did.slice(-2));
}
{                                                      // the planner by itself
  const high = 1000, at = (t, y) => ({ t, from: y, to: y + 100 }), plan = (events, more = {}) => viewOf(events, { since: -0.5, until: 20, high, most: 9000, fast: 400, ...more });
  const still = plan([at(0, 300), at(1, 500), at(2, 300), at(3, 700)]);
  check([[0, 300], [1, 500], [2, 300], [3, 700], [9, 700]].every(([t, y]) => still(t).next === null && still(t).top < y && still(t).top + high > y + 100), "what fits in one view does not need another", [0, 1, 2, 3, 9].map((t) => still(t)));
  const quick = [[0, 100], [4, 850], [4.5, 100]], both = plan(quick.map((e) => at(...e))), off = [];
  for (let t = 0; t < 8; t += 0.05) { const [, y] = quick.findLast(([from]) => from <= t), { top } = both(t); if (top > y || top + high < y + 100) off.push([+t.toFixed(2), Math.round(top)]); }
  check(!off.length, "and what is heard is in it at every moment", off);
  const far = plan([at(0, 200), at(3, 6000), at(6, 200)]), turn = far(3);
  const gives = Array.from({ length: 12 }, (_, k) => far(2.75 + k / 30)).map(({ next, much, top }) => (next === null ? (top > 3000 ? 1 : 0) : much));
  check(gives[0] === 0 && gives.at(-1) === 1 && gives.every((v, i) => !i || (v >= gives[i - 1] && v - gives[i - 1] < 0.2)), "one view gives way to another little by little", gives);
  check(turn.next !== null && turn.much > 0.5 && far(2.7).next === null && far(3.2).next === null && far(3.2).top < 6000 && far(3.2).top + high > 6100 && far(6.5).top < 200, "what is far off gets a view of its own, which is there when it is heard", [far(2.7), turn, far(3.2)]);
  const blink = plan([at(0, 200), at(3, 6000), at(3.25, 200)]);
  check([2.9, 3, 3.1, 3.3].every((t) => blink(t).next === null && blink(t).top < 200), "something short is not gone after, there and back", [2.9, 3, 3.1, 3.3].map((t) => blink(t)));
  check(viewOf([], { since: 0, until: 1, high, most: 0, fast: 1 })(0).top === 0, "nothing to see is seen from the top");
}

console.log(fails ? `film: ${fails} FAILED` : "film: all passed");
process.exitCode = fails ? 1 : 0;
