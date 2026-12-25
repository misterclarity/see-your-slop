// Makes a film with sound of what plays on the page. Nothing is recorded: the pictures are drawn one after the other, each
// as it is to be at its moment, however long that takes, and the browser's own encoder (WebCodecs) packs them. So the film
// is as smooth on a slow device as on a fast one, only later done. What is in it comes from a reel:
//
//   { many, fps, sound, draw(k, g), end() }     how many pictures, how many a second, the sound as samples (RATE a second,
//                                               one channel, or a list of the left one and the right one), a function that
//                                               draws picture k, and one that is called at the end
//
// There are two: the stage (reel in studio.js) and the flat drawing (scroll.js). The file is written in mp4.js.
//
// Encoders have faults that cannot be seen from outside. So what is known to go wrong is gone round here, and the finished
// film is played, unseen, and compared with what was drawn. If they differ, it is made once more in another way.

import { aacSetup, fromWire, frontOf, goodSetup } from "./mp4.js";

/** Samples a second of the sound in a film. */
export const RATE = 48000;
const CHANNELS = 2, LOOKS = [0.12, 0.45, 0.8, 0, 1];      // LOOKS: where the film is compared with what was drawn, and two more places that it could show by mistake
const PICTURES = ["avc1.640028", "avc1.4d0028", "avc1.42e028", "vp09.00.40.08"];      // H.264, from the best kind to the plainest; and VP9 where there is none
const SOUNDS = [["mp4a", { codec: "mp4a.40.2", aac: { format: "aac" } }], ["Opus", { codec: "opus", opus: { frameDuration: 20000 } }]];
const NAMES = { avc1: "H.264", vp09: "VP9", mp4a: "AAC", Opus: "Opus", sowt: "uncompressed sound" };

/** Whether this browser can make films at all. */
export const canFilm = () => typeof VideoEncoder === "function" && typeof VideoFrame === "function";
/** Whether the film would be a MOV file: there is then no encoder for the sound. */
export const makesMov = async () => (await soundWays())[0].kind === "sowt";

const wrong = (code, words = code) => Object.assign(new Error(words), { code });
// The next turn, at once. Timers would not do: in a window that is not in front they come once a second.
const turn = () => new Promise((go) => { const { port1, port2 } = new MessageChannel(); port1.onmessage = () => { port1.close(); go(); }; port2.postMessage(0); });
const event = (target, name, most) => new Promise((ok) => { const done = (v) => { clearTimeout(timer); target.removeEventListener(name, yes); ok(v); }, yes = () => done(true), timer = setTimeout(() => done(false), most); target.addEventListener(name, yes); });
const room = async (encoder, most, failed) => { while (encoder.encodeQueueSize > most && !failed()) await (encoder.addEventListener ? event(encoder, "dequeue", 40) : new Promise((go) => setTimeout(go, 4))); };

/** Twice as many samples a second, for the band's 24,000: the ones in between are worked out from the sixteen on either side. */
export function twice(samples) {
  const out = new Float32Array(samples.length * 2), half = 16, by = Array.from({ length: half }, (_, k) => { const x = Math.PI * (k + 0.5), w = 0.5 + 0.5 * Math.cos(Math.PI * (k + 0.5) / half); return Math.sin(x) / x * w; });
  for (let i = 0; i < samples.length; i++) {
    let v = 0;
    for (let k = 0; k < half; k++) v += by[k] * ((samples[i - k] || 0) + (samples[i + 1 + k] || 0));
    out[i * 2] = samples[i]; out[i * 2 + 1] = v;
  }
  return out;
}

/** Let a sound die away before this sample, in the last second or so. */
export function dieAway(samples, end = samples.length) { const long = Math.min(end, RATE * 1.2); for (let i = 0; i < long; i++) samples[end - 1 - i] *= (i / long) ** 2; }
/** The channels of a sound: the left one and the right one, which are the same if there is only one. */
export const sides = (sound) => (Array.isArray(sound) ? [sound[0], sound[1] || sound[0]] : [sound, sound]);
/** So many seconds of a sound, from its start. If that is not all of it, it dies away. */
export function upTo(samples, seconds) {
  if (Array.isArray(samples)) return samples.map((one) => upTo(one, seconds));
  const n = Math.round(seconds * RATE);
  if (!(n < samples.length)) return samples;
  const out = samples.slice(0, n);
  dieAway(out);
  return out;
}

// ------------------------------------------------------------- the sound
// The ways to pack it that this browser has, the best first. The last one is not to pack it at all, and always works.
async function soundWays() {
  const all = [];
  if (typeof AudioEncoder === "function" && typeof AudioData === "function") for (const [kind, how] of SOUNDS) {
    const config = { ...how, sampleRate: RATE, numberOfChannels: CHANNELS, bitrate: 160000 };
    try { if ((await AudioEncoder.isConfigSupported(config)).supported) all.push({ kind, config }); } catch { /* not that one */ }
  }
  return [...all, { kind: "sowt" }];
}
/** The sound, packed: { kind, setup, rate, channels, packets, each, skip, long }, as frontOf in mp4.js wants it, and the packets themselves. */
async function packSound(heard, stopped) {
  const sound = sides(heard), [{ length }] = sound, about = { rate: RATE, channels: CHANNELS, packets: [], each: 1, skip: 0, long: length, setup: null };
  for (const { kind, config } of await soundWays()) {
    if (kind !== "sowt") { try { return { ...about, kind, ...await encoded(kind, config, sound, stopped) }; } catch (e) { if (e.code === "stopped") throw e; continue; } }
    for (let at = 0; at < length; at += RATE) {      // as it is, a second at a time
      const n = Math.min(RATE, length - at), one = new DataView(new ArrayBuffer(n * CHANNELS * 2));
      for (let c = 0; c < CHANNELS; c++) for (let i = 0; i < n; i++) one.setInt16((i * CHANNELS + c) * 2, Math.round(Math.max(-1, Math.min(1, sound[c][at + i])) * 32767), true);
      about.packets.push(new Uint8Array(one.buffer));
    }
    return { ...about, kind };
  }
}
/** How many samples come out of one packet: that stands in the packet itself. What an encoder says of its length is not always so (WebKitGTK gives the length of what was put in). */
function samplesOf(kind, packet) {
  if (kind === "mp4a") return 1024;
  const form = packet[0] >> 3, times = [1, 2, 2, packet[1] & 63][packet[0] & 3];      // the first byte of Opus (RFC 6716, 3.1)
  return times * 48 * (form < 12 ? [10, 20, 40, 60][form & 3] : form < 16 ? [10, 20][form & 1] : [2.5, 5, 10, 20][form & 3]);
}
async function encoded(kind, config, sound, stopped) {
  const packets = [], [{ length }] = sound;
  let failed = null, head = null;
  const encoder = new AudioEncoder({
    output(chunk, more) {
      const b = new Uint8Array(chunk.byteLength);
      chunk.copyTo(b); packets.push(b);
      const d = more && more.decoderConfig && more.decoderConfig.description;
      if (d && !head) head = d instanceof ArrayBuffer ? new Uint8Array(d.slice(0)) : new Uint8Array(d.buffer, d.byteOffset, d.byteLength).slice();
    },
    error(e) { failed = e; },
  });
  try {
    encoder.configure(config);
    const most = length + 4096, piece = RATE / 2;      // a little silence behind it pushes the last of the sound out of the encoder
    for (let at = 0; at < most && !failed; at += piece) {
      if (stopped()) throw wrong("stopped");
      const n = Math.min(piece, most - at), data = new Float32Array(n * CHANNELS);
      for (let c = 0; c < CHANNELS; c++) data.set(sound[c].subarray(at, at + n), c * n);
      const one = new AudioData({ format: "f32-planar", sampleRate: RATE, numberOfFrames: n, numberOfChannels: CHANNELS, timestamp: Math.round(at / RATE * 1e6), data });
      encoder.encode(one); one.close();
      await room(encoder, 8, () => failed);
    }
    if (!failed) await encoder.flush();
  } finally { if (encoder.state !== "closed") encoder.close(); }
  const each = packets.length ? samplesOf(kind, packets[0]) : 0, holds = packets.length * each;
  if (failed || holds < length || holds > length + 4096 * 4) throw wrong("sound", String(failed || `${holds} samples for ${length}`));      // some of it is missing, or there is more than there can be
  if (kind === "Opus") { const skip = head && head.length >= 12 ? head[10] | head[11] << 8 : 312; return { packets, each, skip, setup: skip }; }
  // What a browser hands out as the setup of AAC can be wrong (Safari 26, WebKit bug 302253), so it is made here.
  const setup = aacSetup(RATE, CHANNELS), late = await runUp({ setup, packets, each }, sound[0]);
  if (late === false) throw wrong("sound", "it does not sound like what was put in");
  return { packets, each, setup, skip: late ?? (/apple/i.test(navigator.vendor || "") ? 2112 : 1024) };
}
/**
 * How many samples come out of a decoder before the sound begins: an AAC encoder needs a run-up, and does not say how long
 * it is. So the first loud place is decoded again and looked for. False if it is not there, null if that cannot be told.
 */
async function runUp({ setup, packets, each }, sound) {
  if (typeof AudioDecoder !== "function") return null;
  const loud = sound.findIndex((v) => Math.abs(v) > 0.05), from = Math.max(0, loud - 600), long = 4096, most = 5000;
  if (loud < 0 || from + long > sound.length) return null;
  const need = from + long + most, got = new Float32Array(need);
  let n = 0;
  try {
    const decoder = new AudioDecoder({
      output(d) {                                      // copied as it is: to have it converted has brought down whole pages
        const flat = d.format.endsWith("planar"), per = flat ? 1 : d.numberOfChannels, kind = { u8: Uint8Array, s16: Int16Array, s32: Int32Array, f32: Float32Array }[d.format.split("-")[0]], raw = new kind(d.allocationSize({ planeIndex: 0 }) / kind.BYTES_PER_ELEMENT);
        d.copyTo(raw, { planeIndex: 0 });
        for (let i = 0; i < d.numberOfFrames && n < need; i++) got[n++] = raw[i * per];
        d.close();
      },
      error() { n = 0; },
    });
    decoder.configure({ codec: "mp4a.40.2", sampleRate: RATE, numberOfChannels: CHANNELS, description: setup });
    for (let k = 0; k < packets.length && k * each < need + 4096; k++) decoder.decode(new EncodedAudioChunk({ type: "key", timestamp: Math.round(k * each / RATE * 1e6), duration: Math.round(each / RATE * 1e6), data: packets[k] }));
    await decoder.flush(); decoder.close();
  } catch { return null; }
  if (n < from + long) return null;
  let best = null, own = 0;
  for (let i = 0; i < long; i++) own += sound[from + i] ** 2;
  for (let late = 0; late < Math.min(most, n - from - long); late++) {
    let sum = 0, other = 0;
    for (let i = 0; i < long; i++) { const v = got[from + late + i]; sum += sound[from + i] * v; other += v * v; }
    const alike = sum / Math.sqrt(own * other + 1e-9);
    if (!best || alike > best[0]) best = [alike, late];
  }
  return best && best[0] > 0.8 ? best[1] : false;
}

// ------------------------------------------------------------- the pictures
async function pictureWay({ width, height, fps, bitrate }, wire) {
  for (const codec of PICTURES) {
    const config = { codec, width, height, framerate: fps, bitrate, latencyMode: "quality", ...(codec.startsWith("avc1") ? { avc: { format: wire ? "annexb" : "avc" } } : {}) };
    try { if ((await VideoEncoder.isConfigSupported(config)).supported) return config; } catch { /* not that one */ }
  }
  throw wrong("cannot");
}
// A picture made very small, to compare it by. In two steps, so that every point of it counts.
const SMALL = [48, 27];
function small(source) {
  const [a, b] = [document.createElement("canvas"), document.createElement("canvas")];
  a.width = SMALL[0] * 6; a.height = SMALL[1] * 6; [b.width, b.height] = SMALL;
  for (const [c, from] of [[a, source], [b, a]]) { const g = c.getContext("2d", { willReadFrequently: true }); g.imageSmoothingQuality = "high"; g.drawImage(from, 0, 0, c.width, c.height); }
  return b.getContext("2d").getImageData(0, 0, ...SMALL).data;
}
// How alike two of these are: 1 the same, 0 not at all, and what is all of one colour is like nothing. And by how much they differ.
function alike(p, q) {
  const n = p.length / 4 * 3, get = (d, i) => d[(i / 3 | 0) * 4 + i % 3];
  let a = 0, b = 0, ab = 0, aa = 0, bb = 0, off = 0;
  for (let i = 0; i < n; i++) { const x = get(p, i), y = get(q, i); a += x; b += y; ab += x * y; aa += x * x; bb += y * y; off += Math.abs(x - y); }
  const spread = Math.sqrt(Math.max(0, aa / n - (a / n) ** 2) * Math.max(0, bb / n - (b / n) ** 2));
  return { much: spread < 0.5 ? (off / n < 4 ? 1 : 0) : (ab / n - a / n * (b / n)) / spread, off: off / n };
}

/**
 * Play the finished film, unseen, and compare it with what was drawn. `marks`: [{ k, small }], the first three to look at.
 *   "good"      what is seen is what was drawn
 *   "wrong"     at two places or more it is something else, though the browser says that it is there
 *   "unknown"   this browser does not show the film here, or takes too long. That says nothing about the film
 */
async function look(film, marks, fps) {
  const v = document.createElement("video"), url = URL.createObjectURL(film), broken = new Promise((ok) => v.addEventListener("error", () => ok("error"), { once: true }));
  // Go to picture k. The event that a video has gone somewhere can come before its picture does, or belong to the time
  // before; so the picture is only believed if the browser says which one it is.
  const at = (k) => new Promise((ok) => {
    let over = false;
    const done = (yes) => { if (over) return; over = true; clearTimeout(timer); ok(yes); }, timer = setTimeout(() => done(false), 3000);
    const ask = () => v.requestVideoFrameCallback((_, { mediaTime }) => { if (Math.abs(mediaTime * fps - k) < 0.6) done(true); else if (!over) ask(); });
    if (v.requestVideoFrameCallback) ask(); else v.addEventListener("seeked", () => setTimeout(() => done(true), 400), { once: true });
    v.currentTime = (k + 0.5) / fps;
  });
  v.muted = v.playsInline = true; v.preload = "auto"; v.src = url;
  v.style.cssText = "position:fixed;left:0;bottom:0;width:2px;height:2px;opacity:.01;pointer-events:none"; v.setAttribute("aria-hidden", "true"); document.body.append(v);      // some browsers do not go on with a film that is nowhere on the page
  try {
    const there = event(v, "loadeddata", 6000);
    v.play().catch(() => {});                          // a phone does not load a film before it is to be played
    const first = await Promise.race([broken, there]);
    if (first === "error") return v.canPlayType(film.type) ? "wrong" : "unknown";
    if (!first) return "unknown";
    v.pause();
    let good = 0, bad = 0;
    for (const { k, small: drawn } of marks.slice(0, 3)) {
      if (!await at(k)) break;                         // it would take too long with the others as well
      const seen = small(v), own = alike(drawn, seen);
      // it is the picture of another moment if that is a good deal more like it
      if (own.much < 0.6 || marks.some((other) => other.k !== k && alike(other.small, seen).off < own.off * 0.5 - 1.5)) bad++; else good++;
    }
    return bad > 1 ? "wrong" : good ? "good" : "unknown";
  } catch { return "unknown"; } finally { v.removeAttribute("src"); v.load(); v.remove(); URL.revokeObjectURL(url); }
}

// ------------------------------------------------------------- the film
/**
 * Make a film. `open` gives the reel; it is asked for again if the film has to be made anew.
 *   progress(part, left)   how much of it is done, 0 to 1, and in how many seconds the rest will be, once that can be told
 *   peek(canvas)           now and then, the picture that was just drawn
 *   signal                 an AbortSignal that stops it
 * Resolves to { film, name, seconds, width, height, kinds, seen }: a Blob, how its name ends, how long and how large it is,
 * what it is packed with, and what came of looking it over (look). If that is "wrong", it was made twice and is no better;
 * whoever gets it should look at it. Fails with a `code`: "stopped", "cannot" if this browser has no encoder for it, or "failed".
 */
export async function makeFilm({ open, width, height, progress = () => {}, peek = () => {}, signal = null }) {
  if (!canFilm()) throw wrong("cannot");
  const stopped = () => !!signal && signal.aborted, how = { wire: false, pixels: false };
  for (;;) {
    try {
      const made = await once({ open, width, height, progress, peek, stopped, how });
      if (made.seen !== "wrong" || how.pixels) return made;
      how.pixels = true;                               // again, and now the pictures do not go straight from the canvas any more
    } catch (e) {
      if (stopped()) throw wrong("stopped");
      if (e.code === "setup" && !how.wire) { how.wire = true; continue; }
      throw e.code ? e : wrong("failed", String(e));
    }
  }
}
async function once({ open, width, height, progress, peek, stopped, how }) {
  const reel = await open(), { many, fps } = reel;
  let encoder = null;
  try {
    const seconds = many / fps, bitrate = Math.round(Math.min(width * height * fps * 0.15, 1.1e9 / seconds)), config = await pictureWay({ width, height, fps, bitrate }, how.wire), plain = config.codec.startsWith("avc1");
    progress(0, null);
    const sound = await packSound(reel.sound, stopped);
    // What lies in the file: a second of pictures and a second of sound in turn. What is done is put by as a Blob, which the browser need not keep in its memory.
    const lies = [], pile = [], video = { kind: plain ? "avc1" : "vp09", setup: plain ? null : [0, 40], width, height, fps, sizes: [], keys: [], shown: [], colours: null }, sum = (list) => list.reduce((n, b) => n + b.length, 0);
    let loose = [], weight = 0, waiting = [], second = 0, heard = 0, failed = null;
    const lay = (of, list, count) => { if (!list.length) return; const bytes = sum(list); lies.push({ of, many: count, bytes }); loose.push(...list); weight += bytes; if (weight > 8e6) { pile.push(new Blob(loose)); loose = []; weight = 0; } };
    const turnOver = (all) => {
      lay("video", waiting, waiting.length); waiting = []; second++;
      const from = heard, per = sound.kind === "sowt" ? RATE : sound.each;
      while (heard < sound.packets.length && (all || heard * per < second * RATE + sound.skip)) heard++;
      const some = sound.packets.slice(from, heard);
      lay("audio", some, sound.kind === "sowt" ? sum(some) / (CHANNELS * 2) : some.length);
    };
    encoder = new VideoEncoder({
      output(chunk, more) {
        if (failed) return;
        let data = new Uint8Array(chunk.byteLength);
        chunk.copyTo(data);
        const said = more && more.decoderConfig, d = said && said.description;
        if (said && said.colorSpace) video.colours = said.colorSpace;
        if (plain && how.wire && !d) { const got = fromWire(data); data = got.data; video.setup ??= got.setup; }
        else if (plain && d && !video.setup) video.setup = d instanceof ArrayBuffer ? new Uint8Array(d.slice(0)) : new Uint8Array(d.buffer, d.byteOffset, d.byteLength).slice();
        if (!video.sizes.length && plain && !goodSetup(video.setup)) { failed = wrong("setup"); return; }
        if (chunk.type === "key") video.keys.push(video.sizes.length);
        video.sizes.push(data.length); video.shown.push(chunk.timestamp); waiting.push(data);
        if (video.sizes.length % fps === 0) turnOver(false);
      },
      error(e) { failed ??= wrong("failed", String(e)); },
    });
    encoder.configure(config);
    const canvas = document.createElement("canvas"), began = performance.now(), at = (k) => Math.round(k * 1e6 / fps), check = LOOKS.map((v) => Math.min(many - 1, Math.round(v * many))), marks = check.map((k) => ({ k, small: null }));
    canvas.width = width; canvas.height = height;
    const g = canvas.getContext("2d", { alpha: false, willReadFrequently: how.pixels });
    let told = 0;
    for (let k = 0; k < many; k++) {
      reel.draw(k, g);
      if (check.includes(k)) { const seen = small(canvas); for (const m of marks) if (m.k === k) m.small = seen; }
      const when = { timestamp: at(k), duration: at(k + 1) - at(k) };
      const frame = how.pixels ? new VideoFrame(g.getImageData(0, 0, width, height).data, { format: "RGBX", codedWidth: width, codedHeight: height, ...when }) : new VideoFrame(canvas, when);
      encoder.encode(frame, { keyFrame: k % (2 * fps) === 0 }); frame.close();
      await room(encoder, 4, () => failed); await turn();
      if (failed) throw failed;
      if (stopped()) throw wrong("stopped");
      const now = performance.now(), gone = (now - began) / 1000;
      if (now - told > 250) { told = now; progress(k / many, gone > 1.5 ? gone / (k + 1) * (many - k - 1) : null); }
      peek(canvas);
    }
    await encoder.flush().catch((e) => { failed ??= wrong("failed", String(e)); });
    if (failed) throw failed;
    if (video.sizes.length < many * 0.98) throw wrong("failed", `${video.sizes.length} of ${many} pictures`);
    turnOver(true);
    const least = video.shown.reduce((a, b) => Math.min(a, b));      // one browser says each time by one picture too late
    video.shown = video.shown.map((t) => Math.round((t - least) * fps / 1e6));
    const mov = sound.kind === "sowt", sizes = mov ? [] : sound.packets.map((b) => b.length), film = new Blob([frontOf({ video, audio: { ...sound, sizes }, lies }), ...pile, ...loose], { type: mov ? "video/quicktime" : "video/mp4" });
    progress(1, 0);
    return { film, name: mov ? "mov" : "mp4", seconds, width, height, kinds: [NAMES[video.kind], NAMES[sound.kind]], seen: await look(film, marks, fps) };
  } finally {
    if (encoder && encoder.state !== "closed") try { encoder.close(); } catch { /* it has gone already */ }
    reel.end();
  }
}
