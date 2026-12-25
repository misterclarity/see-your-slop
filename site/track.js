// The sound of a video. Phones, cameras and most sites make videos as MP4 or MOV files, in which pictures and sound lie apart:
// a table says where each packet of the sound is (mp4.js writes such files). So only the table and the sound are read, and
// not the pictures, which can be hundreds of megabytes; and of a long one only as much as is wanted. The packets go into a file of
// their own, which is what the page then opens and keeps: AAC with a short head before each packet (ADTS), which every
// browser can unpack, or, where the sound is there as it is, a WAV. Nothing here touches the page.

import { wavHead } from "./sound.js";

const BIG = 64e6;                             // no table is that long
const letters = (v, at) => String.fromCharCode(v.getUint8(at), v.getUint8(at + 1), v.getUint8(at + 2), v.getUint8(at + 3));
const wide = (v, at) => v.getUint32(at) * 2 ** 32 + v.getUint32(at + 4);
/** The boxes that lie side by side between two places: [{ name, from, to }], what is in each. */
function boxesIn(v, from = 0, to = v.byteLength) {
  const out = [];
  while (from + 8 <= to) {
    let long = v.getUint32(from), head = 8;
    if (long === 1 && from + 16 <= to) { long = wide(v, from + 8); head = 16; }
    if (long < head || from + long > to) break;
    out.push({ name: letters(v, from + 4), from: from + head, to: from + long });
    from += long;
  }
  return out;
}
/** What lies in a box, by the names that lead there, or null. */
function within(v, box, ...names) { for (const name of names) { box = box && boxesIn(v, box.from, box.to).find((one) => one.name === name); } return box || null; }

// What the decoder has to know: { kind, rate, channels }, the kind of AAC, the number of its rate, and how many channels; or null if it is no AAC that goes into ADTS.
function setupOf(v, from, to) {
  let at = from;
  while (at + 4 <= to && letters(v, at) !== "esds") at++;                       // in a MOV it can lie deeper
  if (at + 4 > to) return null;
  at += 8;
  // descriptors, each with a number and a length of up to four bytes
  const open = () => { const tag = v.getUint8(at++); let long = 0, more = 128; while (more & 128) { more = v.getUint8(at++); long = long << 7 | more & 127; } return { tag, to: at + long }; };
  if (open().tag !== 3) return null;
  const flags = v.getUint8(at + 2); at += 3 + (flags & 128 ? 2 : 0); if (flags & 64) at += 1 + v.getUint8(at); if (flags & 32) at += 2;
  if (open().tag !== 4 || v.getUint8(at) !== 0x40) return null;
  at += 13;
  if (open().tag !== 5) return null;
  let bit = 0;
  const take = (n) => { let out = 0; for (; n > 0; n--, bit++) out = out * 2 + (v.getUint8(at + (bit >> 3)) >> (7 - (bit & 7)) & 1); return out; }, kindOf = () => { const n = take(5); return n === 31 ? 32 + take(6) : n; };
  let kind = kindOf(); const rate = take(4), channels = take(4);
  if (kind === 5 || kind === 29) { if (take(4) === 15) take(24); kind = kindOf(); }      // the high notes are written down in a shorter way; a decoder finds that out by itself
  return kind >= 1 && kind <= 4 && rate <= 12 && channels >= 1 && channels <= 7 ? { kind, rate, channels } : null;
}
const headOf = ({ kind, rate, channels }, long) => { const n = long + 7; return [0xff, 0xf1, kind - 1 << 6 | rate << 2 | channels >> 2, (channels & 3) << 6 | n >> 11, n >> 3 & 255, (n & 7) << 5 | 31, 252]; };

/**
 * Look for the sound in a file. Resolves to null if it is no MP4 or MOV; otherwise to { film, take }: whether there are pictures
 * in it, and take(seconds), which resolves to its sound as a file of its own, no longer than that. take is null if there
 * is no sound in it, and undefined if there is one of a kind that is not known here.
 */
export async function trackOf(file) {
  const read = async (from, to) => new DataView(await file.slice(from, to).arrayBuffer());
  // The table is in one of the boxes that the file is made of. They are gone through from head to head.
  let moov = null;
  for (let at = 0, n = 0; at + 8 <= file.size && n < 400; n++) {
    const v = await read(at, at + 16), name = letters(v, 4);
    if (!n && !/^(ftyp|moov|mdat|wide|free|skip|pnot)$/.test(name)) return null;
    let long = v.getUint32(0), head = 8;
    if (long === 1) { long = wide(v, 8); head = 16; } else if (long === 0) long = file.size - at;
    if (long < head) break;
    if (name === "moov") { if (long < BIG) moov = await read(at + head, at + long); break; }
    at += long;
  }
  if (!moov) return null;
  const v = moov, all = { from: 0, to: v.byteLength }, clock = within(v, all, "mvhd"), tracks = boxesIn(v).filter((one) => one.name === "trak").map((trak) => { const hdlr = within(v, trak, "mdia", "hdlr"); return { trak, kind: hdlr ? letters(v, hdlr.from + 8) : "" }; });
  const film = tracks.some((one) => one.kind === "vide"), sounds = tracks.filter((one) => one.kind === "soun");
  for (const { trak } of sounds) {
    const mdhd = within(v, trak, "mdia", "mdhd"), table = within(v, trak, "mdia", "minf", "stbl"), [stsd, stsz, stsc, stts, stco, co64] = ["stsd", "stsz", "stsc", "stts", "stco", "co64"].map((name) => within(v, table, name));
    if (!mdhd || !stsd || !stsz || !stsc || !stts || !(stco || co64)) continue;
    const [entry] = boxesIn(v, stsd.from + 8, stsd.to), plain = !!entry && entry.name === "sowt" && v.getUint16(entry.from + 18) === 16, setup = !entry ? null : plain ? { channels: v.getUint16(entry.from + 16) } : entry.name === "mp4a" ? setupOf(v, entry.from, entry.to) : null;
    const each = v.getUint32(stsz.from + 4), many = v.getUint32(stsz.from + 8);
    if (!setup || !many) continue;
    const newer = (box) => v.getUint8(box.from) === 1, time = v.getUint32(mdhd.from + (newer(mdhd) ? 20 : 12)), per = v.getUint32(stts.from + 12) || 1;      // how many parts a second has there, and how many of them a packet lasts
    // What was cut off the sound at its start and its end, as when a video was trimmed on a phone, is not taken.
    const cuts = within(v, trak, "edts", "elst"), list = !cuts ? [] : Array.from({ length: Math.min(9, v.getUint32(cuts.from + 4)) }, (_, k) => { const at = cuts.from + 8 + k * (newer(cuts) ? 20 : 12); return newer(cuts) ? { long: wide(v, at), at: v.getInt32(at + 8) < 0 ? -1 : wide(v, at + 8) } : { long: v.getUint32(at), at: v.getInt32(at + 4) }; }).filter((one) => one.at >= 0);
    const whole = clock ? v.getUint32(clock.from + (newer(clock) ? 20 : 12)) : 0, cut = list.length === 1 ? list[0] : { at: 0, long: 0 }, first = Math.min(many - 1, Math.floor(cut.at / per)), last = cut.long && whole ? Math.min(many, Math.ceil((cut.at + cut.long / whole * time) / per)) : many;
    return {
      film,
      async take(seconds = Infinity) {
        const to = Math.min(last, first + Math.ceil(seconds * time / per)), size = (k) => each || v.getUint32(stsz.from + 12 + k * 4), chunks = v.getUint32((stco || co64).from + 4), pieces = [];
        if (!plain && to - first > 1e6) throw new Error("no sound has so many packets");
        // where they lie: in pieces, each with a number of packets that follow each other
        for (let c = 0, row = 0, k = 0, rows = v.getUint32(stsc.from + 4); c < chunks && k < to; c++) {
          while (row + 1 < rows && v.getUint32(stsc.from + 8 + (row + 1) * 12) <= c + 1) row++;
          const held = v.getUint32(stsc.from + 8 + row * 12 + 4);
          let at = stco ? v.getUint32(stco.from + 8 + c * 4) : wide(v, co64.from + 8 + c * 8);
          if (each) { const a = Math.max(k, first), b = Math.min(k + held, to); if (b > a) pieces.push({ at: at + (a - k) * each, long: (b - a) * each, sizes: plain ? null : Array(b - a).fill(each) }); k += held; continue; }
          const sizes = [];
          let long = 0;
          for (let i = 0; i < held && k < to; i++, k++) { if (k < first) at += size(k); else { sizes.push(size(k)); long += size(k); } }
          if (long) pieces.push({ at, long, sizes });
        }
        const total = pieces.reduce((sum, p) => sum + p.long + (plain ? 0 : p.sizes.length * 7), 0), out = new Uint8Array(total);
        let end = 0;
        for (let i = 0; i < pieces.length; i += 48) {
          const some = pieces.slice(i, i + 48), got = await Promise.all(some.map((p) => file.slice(p.at, p.at + p.long).arrayBuffer()));
          some.forEach((p, n) => {
            const bytes = new Uint8Array(got[n]);
            if (bytes.length < p.long) throw new Error("the file is cut short");
            if (plain) { out.set(bytes, end); end += p.long; return; }
            let from = 0;
            for (const long of p.sizes) { out.set(headOf(setup, long), end); out.set(bytes.subarray(from, from + long), end + 7); end += long + 7; from += long; }
          });
        }
        return plain ? new File([wavHead(total, time, setup.channels), out], file.name, { type: "audio/wav" }) : new File([out], file.name, { type: "audio/aac" });
      },
    };
  }
  return { film, take: sounds.length ? undefined : null };
}
