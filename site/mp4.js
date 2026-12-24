// Writes a film: pictures and sound that are encoded already, in an MP4 file. Where the browser can encode pictures but no
// sound, the sound goes in as it is, and the file is a MOV: the same boxes, in the older form that Apple's programs and
// most others know as well.
//
// Such a file is a row of boxes, each with its length and a name of four letters. What is in the film comes first (`moov`),
// so that it can be shown before all of it is there; the pictures and the sound themselves lie behind it (`mdat`), a second
// of each in turn. Nothing here touches the page.

const join = (parts) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out; };
const number = (n, size) => { const out = new Uint8Array(size); for (let i = size - 1; i >= 0; i--) { out[i] = n % 256; n = Math.floor(n / 256); } return out; };
const u8 = (...list) => Uint8Array.from(list), u16 = (...list) => join(list.map((n) => number(n, 2))), u32 = (...list) => join(list.map((n) => number(n, 4)));
const text = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));
/** Many numbers of four bytes each. */
const table = (list) => { const out = new DataView(new ArrayBuffer(list.length * 4)); for (let i = 0; i < list.length; i++) out.setUint32(i * 4, list[i]); return new Uint8Array(out.buffer); };
const box = (name, ...inside) => { const all = join(inside); return join([u32(all.length + 8), text(name), all]); };
const full = (name, version, flags, ...inside) => box(name, u8(version), number(flags, 3), ...inside);
const none = (n) => new Uint8Array(n);

// What a colour space is called in the numbers of the standard (ITU-T H.273). What a browser does not say is not written.
const PRIMARIES = { bt709: 1, bt470bg: 5, smpte170m: 6, bt2020: 9, smpte432: 12 }, TRANSFER = { bt709: 1, smpte170m: 6, linear: 8, "iec61966-2-1": 13, pq: 16, hlg: 18 }, MATRIX = { rgb: 0, bt709: 1, bt470bg: 5, smpte170m: 6, "bt2020-ncl": 9 };
const coloursOf = (c) => (c && c.primaries in PRIMARIES && c.transfer in TRANSFER && c.matrix in MATRIX ? [PRIMARIES[c.primaries], TRANSFER[c.transfer], MATRIX[c.matrix], c.fullRange ? 1 : 0] : null);

// The same length many times over is written once: [[how many, how long], ...]
const runsOf = (list) => { const out = []; for (const v of list) { const last = out[out.length - 1]; if (last && last[1] === v) last[0]++; else out.push([1, v]); } return out; };
const TIME = 48000;                           // the film's own time is counted in so many parts of a second
const SHAPE = u32(0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000);      // as it is: neither turned nor stretched

/** What an AAC decoder has to know of the sound: plain AAC (low complexity), its rate and its channels. */
export function aacSetup(rate, channels) {
  const at = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000].indexOf(rate), bits = 2 << 11 | at << 7 | channels << 3;
  return u8(bits >> 8, bits & 255);
}
// The same, wrapped the way MP4 files have it: descriptors, each with a number and a length.
const esds = (setup, rate) => {
  const part = (tag, ...inside) => { const all = join(inside); return join([u8(tag, 0x80, 0x80, 0x80, all.length), all]); };
  return full("esds", 0, 0, part(3, u16(1), u8(0), part(4, u8(0x40, 0x15), number(0, 3), u32(rate, rate), part(5, setup)), part(6, u8(2))));
};

/**
 * Whether the setup of an H.264 film (its `avcC`) can be right: some browsers hand out one that no player understands. It has
 * to hold at least one description of the sequence and one of the pictures, and nothing beside them that makes no sense.
 */
export function goodSetup(b) {
  if (!b || b.length < 11 || b[0] !== 1 || (b[4] & 3) !== 3) return false;
  let at = 5;
  for (const [mask, kind] of [[31, 7], [255, 8]]) {
    const many = b[at++] & mask;
    if (!many) return false;
    for (let k = 0; k < many; k++) { const long = b[at] << 8 | b[at + 1]; at += 2; if (long < 2 || at + long > b.length || (b[at] & 31) !== kind) return false; if (kind === 7 && b[at + 1] !== b[1]) return false; at += long; }
    if (at >= b.length && kind === 7) return false;
  }
  return true;
}

/**
 * Pictures of H.264 as they come over a wire, each part behind a mark (00 00 01), turned into what a file holds: each part
 * behind its length. Returns { data, setup }; setup is the `avcC` made from the descriptions, where the picture brings them along.
 */
export function fromWire(wire) {
  const parts = [];
  let from = -1;
  for (let i = 0; i + 2 < wire.length; i++) if (wire[i] === 0 && wire[i + 1] === 0 && wire[i + 2] === 1) { if (from >= 0) parts.push([from, i]); from = i + 3; i += 2; }
  if (from >= 0) parts.push([from, wire.length]);
  const kept = [], about = { 7: [], 8: [] };
  for (let [a, b] of parts) {
    while (b > a && wire[b - 1] === 0) b--;            // the mark can have a third 0 in front
    const one = wire.subarray(a, b), kind = one[0] & 31;
    if (about[kind]) about[kind].push(one); else if (kind !== 9) kept.push(u32(one.length), one);
  }
  const [sps] = about[7], listed = (list) => join(list.flatMap((one) => [u16(one.length), one]));
  const high = sps && [100, 110, 122, 144].includes(sps[1]) ? u8(0xfd, 0xf8, 0xf8, 0) : none(0);      // of these kinds it is also said that the colours have a quarter of the points, and eight bits
  return { data: join(kept), setup: sps && about[8].length ? join([u8(1, sps[1], sps[2], sps[3], 0xff, 0xe0 | about[7].length), listed(about[7]), u8(about[8].length), listed(about[8]), high]) : null };
}

/**
 * The front of the file: all but the pictures and the sound themselves.
 *   video   { kind, setup, width, height, fps, sizes, keys, shown, colours }. kind: "avc1", H.264 with its avcC as `setup`, or
 *           "vp09", VP9 with [profile, level]. In the order in which they lie in the file: `sizes`, how many bytes each picture
 *           has; `keys`, the numbers of those that can be drawn by themselves; and `shown`, when each is to be seen, counted in
 *           pictures from 0 on. One that is missing leaves the one before it standing
 *   audio   { kind, setup, rate, channels, sizes, each, skip, long }. kind: "mp4a", AAC, "Opus" with the samples to be skipped
 *           as `setup`, or "sowt", samples of 16 bits as they are, which makes the file a MOV. sizes: how many bytes each packet
 *           has; `each`, how many samples; `skip`, how many samples come out before the sound begins; `long`, how many there are after that
 *   lies    what lies behind it, in order: [{ of: "video" | "audio", many, bytes }], so many pictures, or packets of sound, or samples where they are as they are
 *   made    when it was made, in milliseconds since 1970
 */
export function frontOf({ video, audio, lies, made = Date.now() }) {
  const mov = audio.kind === "sowt", when = Math.floor(made / 1000) + 2082844800, many = video.sizes.length;      // counted from 1904
  const stamp = mov ? box("ftyp", text("qt  "), u32(0x20050300), text("qt  ")) : box("ftyp", text("isom"), u32(512), text("isomiso2avc1mp41"));
  const bytes = lies.reduce((sum, one) => sum + one.bytes, 0), wide = bytes + 16 > 0xf0000000;      // more than four gigabytes need longer numbers
  const order = Uint32Array.from(video.shown).sort(), stands = [...order].map((s, i) => (i + 1 < many ? order[i + 1] - s : 1));      // the order they are seen in, and for how many pictures each stands
  const each = 512, videoTime = video.fps * each, frames = order[many - 1] + 1, videoLong = Math.round(frames / video.fps * TIME), audioLong = Math.round(audio.long / audio.rate * TIME), long = Math.max(videoLong, audioLong);
  // Pictures can lie in another order than they are seen in. Then all are said to be seen a little later, and the film to begin at the first.
  const late = video.shown.reduce((most, s, i) => Math.max(most, order[i] - s), 0);
  const handler = (kind, tag, name) => full("hdlr", 0, 0, kind ? text(kind) : none(4), text(tag), none(12), mov ? u8(name.length) : none(0), text(name), mov ? none(0) : u8(0));
  const front = (start) => {
    const track = (n, length, tag, more, setup, tables) => box("trak",
      full("tkhd", 0, 3, u32(when, when, n, 0, length), none(8), u16(0, 0, tag === "soun" ? 0x100 : 0, 0), SHAPE, tag === "soun" ? none(8) : u32(video.width * 65536, video.height * 65536)),
      more.skip ? box("edts", full("elst", 0, 0, u32(1, length, more.skip), u16(1, 0))) : none(0),
      box("mdia", full("mdhd", 0, 0, u32(when, when, more.time, more.long), u16(0x55c4, 0)), handler(mov ? "mhlr" : "", tag, tag === "soun" ? "Sound" : "Pictures"),
        box("minf", tag === "soun" ? full("smhd", 0, 0, none(4)) : full("vmhd", 0, 1, none(8)), mov ? handler("dhlr", "url ", "Data") : none(0), box("dinf", full("dref", 0, 0, u32(1), full("url ", 0, 1))), box("stbl", full("stsd", 0, 0, u32(1), setup), ...tables))));
    // where the pieces of one of the two lie, and how many of its samples are in each
    const where = (of) => {
      const lie = [], held = [];
      let at = start;
      for (const one of lies) { if (one.of === of) { lie.push(at); held.push(one.many); } at += one.bytes; }
      let n = 1;
      const steps = runsOf(held).map(([times, samples]) => { const row = [n, samples, 1]; n += times; return row; });
      return [full("stsc", 0, 0, u32(steps.length), table(steps.flat())), wide ? full("co64", 0, 0, u32(lie.length), join(lie.map((v) => number(v, 8)))) : full("stco", 0, 0, u32(lie.length), table(lie))];
    };
    const steady = (count, by) => full("stts", 0, 0, u32(1, count, by)), times = runsOf(stands.map((n) => n * each)), colours = coloursOf(video.colours);
    const picture = box(video.kind, none(6), u16(1), none(16), u16(video.width, video.height), u32(0x480000, 0x480000, 0), u16(1), none(32), u16(0x18, 0xffff),
      video.kind === "avc1" ? box("avcC", video.setup) : full("vpcC", 1, 0, u8(video.setup[0], video.setup[1], 8 << 4 | 1 << 1 | (colours ? colours[3] : 0), ...(colours ? colours.slice(0, 3) : [2, 2, 2])), u16(0)),
      colours ? (mov ? box("colr", text("nclc"), u16(...colours.slice(0, 3))) : box("colr", text("nclx"), u16(...colours.slice(0, 3)), u8(colours[3] << 7))) : none(0), box("pasp", u32(1, 1)));
    const sound = box(audio.kind, none(6), u16(1), none(8), u16(audio.channels, 16, 0, 0), u32(audio.rate * 65536),
      audio.kind === "mp4a" ? esds(audio.setup, 160000) : audio.kind === "Opus" ? box("dOps", u8(0, audio.channels), u16(audio.setup), u32(48000), u16(0), u8(0)) : none(0));
    const seen = video.shown.map((s, i) => (s + late - order[i]) * each), packets = audio.sizes.length, samples = mov ? audio.long : packets * audio.each;
    return box("moov", full("mvhd", 0, 0, u32(when, when, TIME, long, 0x10000), u16(0x100, 0), none(8), SHAPE, none(24), u32(3)),
      track(1, videoLong, "vide", { time: videoTime, long: frames * each, skip: late * each }, picture, [full("stts", 0, 0, u32(times.length), table(times.flat())),
        late ? full("ctts", 0, 0, u32(runsOf(seen).length), table(runsOf(seen).flat())) : none(0), full("stss", 0, 0, u32(video.keys.length), table(video.keys.map((k) => k + 1))),
        full("stsz", 0, 0, u32(0, many), table(video.sizes)), ...where("video")]),
      track(2, audioLong, "soun", { time: audio.rate, long: samples, skip: audio.skip }, sound, [steady(mov ? samples : packets, mov ? 1 : audio.each),
        mov ? full("stsz", 0, 0, u32(audio.channels * 2, samples)) : full("stsz", 0, 0, u32(0, packets), table(audio.sizes)), ...where("audio")]));
  };
  const head = wide ? join([u32(1), text("mdat"), number(bytes + 16, 8)]) : join([u32(bytes + 8), text("mdat")]);
  const start = stamp.length + front(0).length + head.length;      // how long the front is does not depend on where things lie
  return join([stamp, front(start), head]);
}
