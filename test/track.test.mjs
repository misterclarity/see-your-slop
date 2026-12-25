// The sound that is taken out of a video: the packets are those that were in it, and as little as possible is read.
// The videos are made with the page's own writer (mp4.js). Run: node test/track.test.mjs
import { aacSetup, frontOf } from "../site/mp4.js";
import { trackOf } from "../site/track.js";

let failed = 0;
const check = (ok, what, got) => { if (!ok) { failed++; console.log("FAIL", what, got === undefined ? "" : `\n   got ${JSON.stringify(got).slice(0, 400)}`); } };
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const joined = (list) => { const out = new Uint8Array(list.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of list) { out.set(p, at); at += p.length; } return out; };
let seed = 5;
const some = (n) => Uint8Array.from({ length: n }, () => (seed = Math.imul(seed, 1103515245) + 12345 & 0x7fffffff) >> 16 & 255);
const FPS = 10, RATE = 48000;

/** A film of so many seconds: { front, packets, pictures, all }, with a second of each in turn. */
function film(seconds, { kind = "mp4a", rate = RATE, channels = 2, skip = 1024, setup = null, long = null } = {}) {
  const plain = kind === "sowt", each = plain ? 1 : 1024, many = Math.ceil(seconds * rate / each), packets = plain ? null : Array.from({ length: many }, (_, k) => some(40 + k * 7 % 90)), samples = plain ? some(many * channels * 2) : null, pictures = Array.from({ length: seconds * FPS }, () => some(900)), lies = [], parts = [];
  for (let s = 0, done = 0; s < seconds; s++) {
    const shots = pictures.slice(s * FPS, (s + 1) * FPS), to = Math.min(many, Math.ceil((s + 1) * rate / each)), heard = plain ? [samples.subarray(done * channels * 2, to * channels * 2)] : packets.slice(done, to);
    lies.push({ of: "video", many: shots.length, bytes: shots.reduce((n, p) => n + p.length, 0) }, { of: "audio", many: to - done, bytes: heard.reduce((n, p) => n + p.length, 0) }); parts.push(...shots, ...heard); done = to;
  }
  const front = frontOf({
    video: { kind: "avc1", setup: some(30), width: 320, height: 240, fps: FPS, sizes: pictures.map((p) => p.length), keys: [0], shown: pictures.map((_, k) => k), colours: null },
    audio: { kind, setup: setup || (kind === "Opus" ? 312 : aacSetup(rate, channels)), rate, channels, sizes: packets ? packets.map((p) => p.length) : [], each, skip, long: long ?? many * each - skip }, lies,
  });
  return { front, packets, samples, pictures, all: joined([front, ...parts]) };
}
/** A file that counts what is read of it. */
const file = (bytes, name = "a film.mp4") => { const f = new File([bytes], name), slice = f.slice.bind(f); f.read = 0; f.slice = (a, b, t) => { f.read += Math.max(0, Math.min(b, f.size) - a); return slice(a, b, t); }; return f; };
/** A file of AAC taken apart again: [{ kind, rate, channels, data }]. */
async function packetsOf(f) {
  const b = new Uint8Array(await f.arrayBuffer()), out = [];
  for (let at = 0; at < b.length;) { const long = (b[at + 3] & 3) << 11 | b[at + 4] << 3 | b[at + 5] >> 5; if (b[at] !== 0xff || (b[at + 1] & 0xf6) !== 0xf0 || long < 7) return null; out.push({ kind: (b[at + 2] >> 6) + 1, rate: b[at + 2] >> 2 & 15, channels: (b[at + 2] & 1) << 2 | b[at + 3] >> 6, data: b.subarray(at + 7, at + long) }); at += long; }
  return out;
}
const word = (bytes, at) => new DataView(bytes.buffer, bytes.byteOffset).getUint32(at), find = (bytes, name, from = 0) => { for (let i = from; i + 4 <= bytes.length; i++) if (String.fromCharCode(...bytes.subarray(i, i + 4)) === name) return i; return -1; };

{ // AAC, as in almost every video
  const made = film(12), f = file(made.all), track = await trackOf(f), out = await track.take(), got = await packetsOf(out);
  check(track.film && out.type === "audio/aac" && out.name === "a film.mp4" && got && got.every((p) => p.kind === 2 && p.rate === 3 && p.channels === 2), "aac: each packet has its head, which says what it is", got && got[0]);
  check(got.length === made.packets.length - 1 && got.every((p, k) => same(p.data, made.packets[k + 1])), "aac: all packets are there as they were, but for the one before the sound begins", [got.length, made.packets.length]);
  check(f.read < made.front.length + made.packets.reduce((n, p) => n + p.length, 0) + 200, "aac: the pictures are not read", [f.read, f.size]);
  const part = await packetsOf(await track.take(3));
  check(part.length === Math.ceil(3 * RATE / 1024) && part.every((p, k) => same(p.data, got[k].data)), "aac: of a long one only as much as is wanted", part.length);
  // the table behind the pictures and the sound, as cameras write it
  const start = find(made.all, "moov") - 4, long = word(made.all, start), moov = made.all.slice(start, start + long), at = new DataView(moov.buffer);
  for (let i = find(moov, "stco"); i > 0; i = find(moov, "stco", i + 4)) for (let k = 0, n = at.getUint32(i + 8); k < n; k++) at.setUint32(i + 12 + k * 4, at.getUint32(i + 12 + k * 4) - long);
  const turned = await packetsOf(await (await trackOf(file(joined([made.all.subarray(0, start), made.all.subarray(start + long), moov])))).take());
  check(turned.length === got.length && turned.every((p, k) => same(p.data, got[k].data)), "aac: the table can lie at the end of the file", turned.length);
  // one that was trimmed: from 2 seconds on, 5 seconds long
  const cut = await packetsOf(await (await trackOf(file(film(12, { skip: 2 * RATE, long: 5 * RATE }).all))).take());
  check(Math.abs(cut.length - 5 * RATE / 1024) <= 2, "aac: what was cut off a video is not taken", cut.length);
  // a table can begin with a pause, which is written as a place of -1: the sound itself is then all there is
  const late = made.all.slice(), edit = find(late, "elst"); new DataView(late.buffer).setInt32(edit + 16, -1);
  check((await packetsOf(await (await trackOf(file(late))).take())).length === made.packets.length, "aac: a pause before the sound begins cuts nothing off");
  let broke = false;
  try { await (await trackOf(file(made.all.subarray(0, made.all.length - 3000)))).take(); } catch { broke = true; }
  check(broke, "aac: a file that is cut short is not taken for a whole one");
}
{ // other kinds of it
  const [mono] = await packetsOf(await (await trackOf(file(film(2, { rate: 22050, channels: 1 }).all))).take());
  check(mono.rate === 7 && mono.channels === 1, "aac: one channel, and another rate", mono);
  // high notes written down in a shorter way: kind 5 at 22050, which comes out at 44100, around kind 2
  const [short] = await packetsOf(await (await trackOf(file(film(2, { rate: 22050, setup: Uint8Array.of(0x2b, 0x92, 0x08) }).all))).take());
  check(short.kind === 2 && short.rate === 7 && short.channels === 2, "aac: with high notes in a shorter way it is what is around them", short);
  check((await trackOf(file(film(2, { setup: Uint8Array.of(0x17, 0x80, 0, 0, 0) }).all))).take === undefined, "aac: a rate that has no number is left to the browser");
}
{ // samples as they are, as this page's own films have them where a browser writes no AAC
  const made = film(3, { kind: "sowt", skip: 0 }), out = await (await trackOf(file(made.all, "mine.mov"))).take(), b = new Uint8Array(await out.arrayBuffer()), v = new DataView(b.buffer);
  check(out.type === "audio/wav" && v.getUint16(22, true) === 2 && v.getUint32(24, true) === RATE && v.getUint32(40, true) === b.length - 44 && same(b.subarray(44), made.samples), "samples: they come out as a WAV, each as it was", [b.length, made.samples.length]);
  check((await (await trackOf(file(made.all))).take(1.5)).size === 44 + 1.5 * RATE * 4, "samples: and only as many as are wanted");
}
{ // what has none, and what is none
  const none = film(2).all.slice(); none.set([0x74, 0x65, 0x78, 0x74], find(none, "soun"));      // the second track is text
  check(JSON.stringify(await trackOf(file(none))) === '{"film":true,"take":null}', "a film without sound says so", await trackOf(file(none)));
  const other = await trackOf(file(film(2, { kind: "Opus" }).all));
  check(other.film && other.take === undefined, "a kind of sound that is not known here is left to the browser", other);
  const song = film(2).all.slice(); song.set([0x74, 0x65, 0x78, 0x74], find(song, "vide"));
  const alone = await trackOf(file(song));
  check(!alone.film && typeof alone.take === "function", "a song in the same kind of file is no film");
  const mp3 = file(some(5000));
  check(await trackOf(mp3) === null && mp3.read === 16 && await trackOf(file(some(3))) === null && await trackOf(file(new Uint8Array(0))) === null, "any other file is left alone after its first bytes", mp3.read);
  // whatever is wrong in it, it gives something or fails, and does not go on for ever
  let odd = 0;
  for (let n = 0; n < 400; n++) { const broken = film(1).all.slice(), until = find(broken, "mdat"); for (let k = 0; k < 6; k++) broken[Math.floor(some(1)[0] / 256 * until) + some(1)[0] % 4] = some(1)[0]; try { const got = await trackOf(file(broken)); if (got && got.take && (await got.take(600)).size > 5e6) odd++; } catch { /* it says that it cannot */ } }
  check(odd === 0, "a table with mistakes in it does no harm", odd);
}
{ // a film of five gigabytes, which is not there but for its table and its sound
  const seconds = 20, sizes = Array.from({ length: seconds * FPS }, () => 25e6), packets = Array.from({ length: Math.ceil(seconds * RATE / 1024) }, (_, k) => some(60 + k % 40)), lies = [], heard = [];
  for (let s = 0, k = 0; s < seconds; s++) { const to = Math.min(packets.length, Math.ceil((s + 1) * RATE / 1024)), mine = packets.slice(k, to); lies.push({ of: "video", many: FPS, bytes: 25e6 * FPS }, { of: "audio", many: mine.length, bytes: mine.reduce((n, p) => n + p.length, 0) }); heard.push(joined(mine)); k = to; }
  const front = frontOf({ video: { kind: "avc1", setup: some(30), width: 320, height: 240, fps: FPS, sizes, keys: [0], shown: sizes.map((_, k) => k), colours: null }, audio: { kind: "mp4a", setup: aacSetup(RATE, 2), rate: RATE, channels: 2, sizes: packets.map((p) => p.length), each: 1024, skip: 0, long: packets.length * 1024 }, lies });
  let end = front.length, read = 0; const there = [[0, front]]; lies.forEach((one, i) => { if (one.of === "audio") there.push([end, heard[i >> 1]]); end += one.bytes; });
  const huge = { name: "long.mov", size: end, slice: (a, b) => { b = Math.min(b, end); read += b - a; const out = new Uint8Array(b - a); for (const [at, bytes] of there) for (let i = Math.max(a, at); i < Math.min(b, at + bytes.length); i++) out[i - a] = bytes[i - at]; return { arrayBuffer: async () => out.buffer }; } };
  const got = await packetsOf(await (await trackOf(huge)).take());
  check(end > 2 ** 32 && got.length === packets.length && got.every((p, k) => same(p.data, packets[k])) && read < front.length * 2 + 2e5, "a film of five gigabytes: its sound is found, and little is read", [end, got.length, read]);
}

if (failed) { console.log(`track: ${failed} FAILED`); process.exit(1); }
console.log("track: all passed");
