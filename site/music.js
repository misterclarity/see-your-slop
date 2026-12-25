// A recording of music, read for its pattern. No DOM and no Web Audio: readMusic takes samples and gives slices like those
// of SoundReader (sound.js), so all that draws, counts and lays sound in space takes them as they are.
//
// SoundReader is made for one voice in a room. It asks how often a sound repeats itself, and a band with drums does not: most
// of a song would be a noise to it. So music is read another way. A file is there as a whole, and may be gone through more
// than once, and each question can be answered from all of it:
//
//   1. What starts, and when. Ninety-six times a second the spectrum is put into bands, and what has grown in each is added up.
//   2. The beat. The time after which those starts fall on themselves again is the tempo; then the beats are laid through all of
//      the song where the most starts lie on them, each about that far from the last (dynamic programming, Ellis 2007). So they
//      follow a band that hurries.
//   3. The notes. For each eighth of a second the peaks of two spectra, a long one for what is low and a shorter one for what is
//      high, are given to the notes they are overtones of. The line that leads is the way through the strongest notes that has
//      few leaps in it (Viterbi 1967); one or two that sound with it are its chord. Where there is no peak to speak of, it is
//      only drums.
//   4. The parts. Where notes, colour and loudness of the music change from one bar to the next, a new phrase begins, also
//      without a pause.
import { HIGH_NOTE, LOW_NOTE, SLICE, SoundReader, withConsonants } from "./sound.js";

/** Samples a second that music is read at: half of what a file is decoded to. A slice is a whole number of them. */
export const READ_RATE = 24000;
const PER = READ_RATE * SLICE;                // samples in a slice
const LOOKS = 12, HOP = PER / LOOKS;          // looks in a slice, for what starts, and samples from one to the next
const FAINT = 1;                              // something that is struck, plucked or sung anew makes a start greater than this; a sound that swells does not
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

/** A transform for real samples of one length, a power of two: call it with samples and where to begin, and it gives the strength of each frequency. */
export function transform(length) {
  const half = length >> 1, re = new Float64Array(half), im = new Float64Array(half), fade = new Float64Array(length), turn = new Float64Array(half), other = new Float64Array(half), order = new Uint32Array(half), out = new Float64Array(half);
  let sum = 0;
  for (let i = 0; i < length; i++) { fade[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * (i + 0.5) / length); sum += fade[i]; }
  for (let i = 0; i < length; i++) fade[i] *= 2 / sum;      // a tone as strong as 1 gives 1
  for (let k = 0; k < half; k++) { turn[k] = Math.cos(2 * Math.PI * k / length); other[k] = -Math.sin(2 * Math.PI * k / length); }
  for (let i = 0, bits = Math.log2(half); i < half; i++) { let j = 0; for (let b = 0; b < bits; b++) if (i & 1 << b) j |= 1 << (bits - 1 - b); order[i] = j; }
  return (samples, from = 0) => {
    // two real samples go in as one complex one, which halves the work
    for (let i = 0; i < half; i++) { const j = order[i], a = from + 2 * i, b = a + 1; re[j] = (a >= 0 && a < samples.length ? samples[a] : 0) * fade[2 * i]; im[j] = (b >= 0 && b < samples.length ? samples[b] : 0) * fade[2 * i + 1]; }
    for (let size = 2; size <= half; size <<= 1) {
      const mid = size >> 1, step = length / size;
      for (let k = 0; k < mid; k++) {
        const c = turn[k * step] ?? 0, s = other[k * step] ?? 0;
        for (let i = k; i < half; i += size) { const j = i + mid, x = re[j] * c - im[j] * s, y = re[j] * s + im[j] * c; re[j] = re[i] - x; im[j] = im[i] - y; re[i] += x; im[i] += y; }
      }
    }
    for (let k = 0; k < half; k++) {                    // and are taken apart again
      const j = k ? half - k : 0, ar = (re[k] + re[j]) / 2, ai = (im[k] - im[j]) / 2, br = (im[k] + im[j]) / 2, bi = (re[j] - re[k]) / 2, c = turn[k], s = other[k];
      out[k] = Math.hypot(ar + br * c - bi * s, ai + br * s + bi * c);
    }
    return out;
  };
}

// ------------------------------------------------------------- what starts, and when
const BANDS = [40, 90, 160, 280, 480, 820, 1400, 2400, 4000, 7000, 11000];
/** The energy in each band at each look, and how loud each look is in decibels below full scale. */
function looksOf(samples, many, look, spectrum) {
  const bin = READ_RATE / 1024, bands = BANDS.slice(1).map((hz, b) => [Math.max(1, Math.round(BANDS[b] / bin)), Math.round(hz / bin)]), wide = bands.length;
  for (let n = look.done, to = Math.min(many, n + 400); n < to; n++) {
    const mags = spectrum(samples, Math.round((n + 0.5) * HOP) - 512);
    bands.forEach(([from, to], b) => { let sum = 0; for (let k = from; k < to; k++) sum += mags[k] * mags[k]; look.bands[n * wide + b] = sum; });
    let power = 0; const a = n * HOP; for (let i = a; i < a + HOP && i < samples.length; i++) power += samples[i] * samples[i];
    look.power[n] = power / HOP; look.done = n + 1;
  }
  return look.done >= many;
}
// What has grown since two looks before, on a scale on which twice as loud is one step anywhere; far below the music it is nothing.
function startsOf({ bands, power }, many) {
  const wide = BANDS.length - 1, starts = new Float64Array(many), low = new Float64Array(many), high = new Float64Array(many), loud = Float64Array.from(power).sort(), top = loud[Math.floor(loud.length * 0.95)] || 1e-9;
  const still = top * 4e-4;
  for (let n = 2; n < many; n++) for (let b = 0; b < wide; b++) {
    const up = Math.log2((bands[n * wide + b] + still) / (bands[(n - 2) * wide + b] + still));
    if (up > 0) { starts[n] += up * (b < 2 ? 1.6 : 1); if (b < 2) low[n] += up; if (b > 6) high[n] += up; }
  }
  // each against what is usual around it: half a second either way
  const span = 48, out = new Float64Array(many);
  let sum = 0;
  for (let n = 0; n < many + span; n++) { if (n < many) sum += starts[n]; if (n - 2 * span - 1 >= 0) sum -= starts[n - 2 * span - 1]; const at = n - span; if (at >= 0) out[at] = Math.max(0, starts[at] - 1.1 * sum / (Math.min(many - 1, n) - Math.max(0, n - 2 * span) + 1)); }
  return { starts: out, low, high, top };
}

// ------------------------------------------------------------- the beat
/** Where the beats fall, in looks: { beats, period, sure }, or null where nothing keeps time. */
export function beatsOf(starts) {
  const many = starts.length, list = Float64Array.from(starts, Math.sqrt), mean = list.reduce((a, b) => a + b, 0) / many;
  for (let i = 0; i < many; i++) list[i] -= mean;
  const power = list.reduce((a, b) => a + b * b, 0) / many;
  if (!(power > 1e-6) || many < 96 * 5) return null;
  const alike = new Map(), like = (lag) => { const get = (l) => { if (!alike.has(l)) { let sum = 0; for (let i = 0; i + l < many; i++) sum += list[i] * list[i + l]; alike.set(l, l < many ? sum / (many - l) / power : 0); } return alike.get(l); }, a = Math.floor(lag), f = lag - a; return get(a) * (1 - f) + (f ? get(a + 1) * f : 0); };
  const per = 60 * LOOKS / SLICE, fit = (lag) => (like(lag) + like(2 * lag) + 0.6 * like(3 * lag) + 0.9 * like(4 * lag)) / 3.5 * Math.exp(-0.5 * (Math.log2(per / lag / 115) / 0.95) ** 2);
  let P = 0, best = -1;
  for (let lag = per / 200; lag <= per / 56; lag *= 1.004) { const v = fit(lag); if (v > best) { best = v; P = lag; } }
  // the beats: each start counts for what it is, and each step from one beat to the next for how near it is to the tempo
  const unit = Math.sqrt(power), score = new Float64Array(many), from = new Int32Array(many).fill(-1), near = Math.round(P * 0.6), far = Math.round(P * 1.6), cost = Float64Array.from({ length: far + 1 }, (_, t) => (t >= near ? 90 * Math.log(t / P) ** 2 : Infinity));
  for (let n = 0; n < many; n++) {
    let top = 0, where = -1;
    for (let t = near; t <= far && t <= n; t++) { const v = score[n - t] - cost[t]; if (v > top) { top = v; where = n - t; } }
    score[n] = Math.max(list[n], 0.7 * Math.max(list[n - 1] ?? -1, list[n + 1] ?? -1)) / unit + top; from[n] = where;
  }
  let end = many - 1; for (let n = Math.max(0, many - far); n < many; n++) if (score[n] > score[end]) end = n;
  const beats = []; for (let n = end; n >= 0; n = from[n]) beats.unshift(n);
  const on = beats.reduce((sum, n) => sum + Math.max(list[n - 1] ?? 0, list[n], list[n + 1] ?? 0), 0) / beats.length / unit;
  const usual = quantile(beats.map((n) => Math.max(starts[n - 1] ?? 0, starts[n], starts[n + 1] ?? 0)), 0.5);
  return { beats, period: P, sure: clamp(on / 1.6, 0, 1) * clamp(best * 5, 0, 1) * clamp(usual / FAINT, 0, 1) };
}

// ------------------------------------------------------------- the notes
const MANY = HIGH_NOTE - LOW_NOTE + 1, OVERTONES = 10, SHARE = Array.from({ length: OVERTONES }, (_, h) => 0.8 ** h);      // an overtone counts for less the higher it is
const midiOf = (hz) => 69 + 12 * Math.log2(hz / 440), hzOf = (midi) => 440 * 2 ** ((midi - 69) / 12);
// Peaks of a spectrum between two frequencies: narrow ones, as tones make them. `pure`: with next to nothing on either side.
function peaksIn(mags, bin, from, to, floor, out) {
  const last = Math.min(mags.length - 5, Math.floor(to / bin));
  for (let k = Math.max(4, Math.ceil(from / bin)); k < last; k++) {
    const b = mags[k], a = mags[k - 1], c = mags[k + 1];
    if (b < floor || b < a || b <= c) continue;
    const beside = Math.max(mags[k - 4], mags[k + 4]), la = Math.log(a + 1e-12), lb = Math.log(b + 1e-12), lc = Math.log(c + 1e-12), bend = la - 2 * lb + lc, off = bend < 0 ? 0.5 * (la - lc) / bend : 0;
    if (beside > 0.5 * b) continue;
    out.push({ hz: (k + off) * bin, strong: b, bin: k, pure: beside < 0.35 * b });
  }
}
/** The peaks of one slice, and how much of all that sounds is in them (`clear`), and in those that are pure. */
function heardIn(samples, k, long, short) {
  const mid = Math.round((k + 0.5) * PER), peaks = [], parts = [[long(samples, mid - 4096), READ_RATE / 8192, 55, 500], [short(samples, mid - 2048), READ_RATE / 4096, 500, 5200]];
  let most = 0, all = 0, held = 0, fine = 0;
  for (const [mags, bin, from, to] of parts) for (let i = Math.ceil(from / bin), end = Math.floor(to / bin); i < end; i++) most = Math.max(most, mags[i]);
  for (const [mags, bin, from, to] of parts) {
    const had = peaks.length;
    peaksIn(mags, bin, from, to, most * 0.008, peaks);
    let sum = 0, own = 0, best = 0;
    for (let i = Math.ceil(from / bin), end = Math.floor(to / bin); i < end; i++) sum += mags[i] * mags[i];
    for (const p of peaks.slice(had)) for (let i = p.bin - 2; i <= p.bin + 2; i++) { own += mags[i] * mags[i]; if (p.pure) best += mags[i] * mags[i]; }
    all += sum * bin; held += own * bin; fine += best * bin;      // a long window has more, narrower places for the same noise
  }
  const mags = parts[1][0]; let same = 0, high = 0;
  for (let i = 10; i < 2040; i++) { const e = mags[i] * mags[i], hz = i * READ_RATE / 4096; same += e; high += e * hz; }
  return { peaks, clear: all > 0 ? Math.min(1, held / all) : 0, pure: all > 0 ? Math.min(1, fine / all) : 0, centre: same > 0 ? high / same : 0 };
}
// How much there is of every note, from the peaks that could be the note itself or an overtone of it. All overtones of a
// note are also every second one of the note an octave below. So these count for no more than those that only the lower one has.
const second = new Float64Array(MANY);
function salience(peaks, tuning, out) {
  out.fill(0); second.fill(0);
  for (const { hz, strong } of peaks) {
    const s = Math.sqrt(strong) / (1 + (130 / hz) ** 2);      // what is low is felt more than heard as a note
    for (let h = 1; h <= OVERTONES; h++) {
      const note = midiOf(hz / h) - tuning, near = Math.round(note), off = Math.abs(note - near), n = near - LOW_NOTE;
      if (n < 0) break;
      if (n < MANY && off < 0.45) (h % 2 ? out : second)[n] += s * SHARE[h - 1] * Math.cos(off * Math.PI / 0.9) ** 2;
    }
  }
  for (let n = 0; n < MANY; n++) out[n] += Math.min(second[n], out[n]);
}
// The line that leads: for every slice the note, as a number from LOW_NOTE on. It is the way through the strongest notes that costs least, where every leap costs something.
function lineOf(all, many) {
  const n = all.length / MANY, STAY = 0, LEAP = 0.34, FAR = 0.16, score = new Float64Array(MANY), next = new Float64Array(MANY), from = new Uint8Array(all.length);
  for (let k = 0; k < n; k++) {
    let best = 0; for (let m = 1; m < MANY; m++) if (score[m] > score[best]) best = m;
    for (let m = 0; m < MANY; m++) {
      let top = score[m] - STAY, where = m;
      for (let o = 0; o < MANY; o++) { const v = score[o] - LEAP - FAR * Math.min(12, Math.abs(o - m)) / 12; if (v > top) { top = v; where = o; } }
      next[m] = top + all[k * MANY + m]; from[k * MANY + m] = where;
    }
    score.set(next);
  }
  let m = 0; for (let o = 1; o < MANY; o++) if (score[o] > score[m]) m = o;
  const line = new Uint8Array(n); for (let k = n - 1; k >= 0; k--) { line[k] = m; m = from[k * MANY + m]; }
  return line;
}

const quantile = (list, p) => { const a = Float64Array.from(list).sort(); return a.length ? a[Math.floor((a.length - 1) * p)] : 0; };

/**
 * Read a recording of music: `samples`, one channel, READ_RATE a second. Resolves to { slices, beats }: its slices, and where
 * its beats fall, in seconds; none if it keeps no steady time. `progress` is told how far it is, 0 to 1, and `rest` is
 * waited for now and then, so that a page stays awake.
 */
export async function readMusic(samples, { progress = () => {}, rest = () => {} } = {}) {
  const count = Math.floor(samples.length / PER + 0.5), many = Math.floor(samples.length / HOP);
  if (!count) return { slices: [], beats: [] };
  // ---- what starts, and the beat
  const look = { bands: new Float32Array(many * (BANDS.length - 1)), power: new Float32Array(many), done: 0 }, quick = transform(1024);
  while (!looksOf(samples, many, look, quick)) { progress(0.45 * look.done / many); await rest(); }
  const { starts, low, high, top } = startsOf(look, many), time = beatsOf(starts), steady = !!time && time.sure > 0.35;
  // ---- the peaks of every slice, and how the band is tuned
  const long = transform(8192), short = transform(4096), heard = [];
  let x = 0, y = 0;
  for (let k = 0; k < count; k++) {
    const one = heardIn(samples, k, long, short); heard.push(one);
    for (const { hz, strong } of one.peaks) if (hz > 150 && hz < 2000) { const a = 2 * Math.PI * midiOf(hz), w = Math.sqrt(strong); x += w * Math.cos(a); y += w * Math.sin(a); }
    if (k % 60 === 59) { progress(0.45 + 0.5 * k / count); await rest(); }
  }
  const tuning = Math.atan2(y, x) / (2 * Math.PI);
  // ---- how loud each slice is, and whether anything sounds in it, or only drums
  const db = new Float64Array(count), struck = new Float64Array(count), deep = new Float64Array(count), sharp = new Float64Array(count);
  for (let k = 0; k < count; k++) {
    let sum = 0, n = 0;
    for (let i = k * LOOKS; i < (k + 1) * LOOKS && i < many; i++) { sum += look.power[i]; n++; struck[k] = Math.max(struck[k], starts[i]); deep[k] = Math.max(deep[k], low[i]); sharp[k] = Math.max(sharp[k], high[i]); }
    db[k] = 10 * Math.log10(sum / Math.max(1, n) + 1e-10);
  }
  const full = 10 * Math.log10(top + 1e-10), gate = Math.max(-66, full - 42);
  // ---- the notes
  const all = new Float64Array(count * MANY), one = new Float64Array(MANY);
  const lean = Array.from({ length: MANY }, (_, m) => Math.exp(-0.5 * ((m + LOW_NOTE - 67) / 17) ** 2));      // the voice that leads lies mostly in the middle
  const loudest = new Float64Array(count), was = new Float64Array(MANY), same = new Float64Array(count).fill(1);      // same: how much the notes of a slice are those of the one before it, 0 to 1
  for (let k = 0; k < count; k++) {
    salience(heard[k].peaks, tuning, one);
    let a = 0, b = 0, both = 0;
    for (let m = 0; m < MANY; m++) { a += one[m] ** 2; b += was[m] ** 2; both += one[m] * was[m]; all[k * MANY + m] = one[m] * lean[m]; loudest[k] = Math.max(loudest[k], all[k * MANY + m]); }
    if (k && a * b > 0) same[k] = both / Math.sqrt(a * b);
    was.set(one);
  }
  const usual = quantile(loudest, 0.7) || 1;
  for (let k = 0; k < count; k++) { const by = 1 / Math.max(loudest[k], usual * 0.25); for (let m = 0; m < MANY; m++) all[k * MANY + m] *= by; }
  const line = lineOf(all);
  // ---- drums alone, silence, or a note
  const kinds = heard.map(({ clear }, k) => (db[k] < gate ? "quiet" : clear < 0.2 || loudest[k] < usual * 0.22 ? "noise" : "note"));
  const runs = (is, then) => { for (let a = 0; a < count;) { let b = a + 1; while (b < count && is(b) === is(a)) b++; then(is(a), a, b); a = b; } };
  // The sea, applause, a crowd: many peaks, and others at every moment. Where that goes on for more than a second there are no notes in it.
  const about = (list, k) => { let sum = 0, n = 0; for (let j = Math.max(0, k - 4); j <= k + 4 && j < count; j++) { sum += list[j]; n++; } return sum / n; }, pure = heard.map((h) => h.pure);
  runs((k) => kinds[k] !== "quiet" && about(pure, k) < 0.12 && about(same, k) < 0.7, (hiss, a, b) => { if (hiss && b - a >= 12) kinds.fill("noise", a, b); });
  // A drum that falls into a tune is part of it: only where there are drums alone for three slices or more is it a noise.
  runs((k) => kinds[k], (kind, a, b) => { if (kind === "noise" && b - a < 3 && (kinds[a - 1] === "note" || kinds[b] === "note")) kinds.fill("note", a, b); });
  // ---- where a sound starts: where the note is another, and where it is struck again on a beat
  const beats = steady ? [...new Set(time.beats.map((n) => Math.floor(n / LOOKS)))].filter((k) => k < count) : [], onBeat = new Set(beats), hit = beats.length ? quantile(beats.map((k) => struck[k]), 0.5) : quantile(struck, 0.9);
  const again = (k) => struck[k] > Math.max(FAINT, hit * (onBeat.has(k) ? 0.5 : 1.5)) && struck[k] >= (struck[k - 1] ?? 0) && struck[k] >= (struck[k + 1] ?? 0) * 0.8;
  // ---- how loud: music is often made as loud as it goes from end to end, so what is left between soft and loud is stretched
  const sound = [...db].filter((_, k) => kinds[k] !== "quiet"), over = quantile(sound, 0.9), wide = clamp(15 / Math.max(1, over - quantile(sound, 0.08)), 1, 4), stretched = (v) => over - (over - v) * (v < over ? wide : 1);
  const centres = heard.map((h) => h.centre).filter((_, k) => kinds[k] === "note"), dark = quantile(centres, 0.35), bright = Math.max(quantile(centres, 0.68), dark * 1.2);
  const slices = [], opens = partsIn({ count, beats, all, db, heard, kinds });
  for (let a = 0; a < count;) {
    const kind = kinds[a]; let b = a + 1;
    while (b < count && kinds[b] === kind && !opens.has(b) && (kind === "quiet" || ((kind === "noise" || line[b] === line[a]) && !again(b)))) b++;
    const start = a && kinds[a - 1] === kind && !opens.has(a) && (kind === "noise" || line[a - 1] === line[a]), also = kind === "note" ? chordOf(heard, a, b, line[a], tuning) : [];
    let sum = 0, tone = 0; for (let k = a; k < b; k++) { sum += heard[k].centre * 10 ** (db[k] / 10); tone += 10 ** (db[k] / 10); }
    const centre = sum / tone;
    for (let k = a; k < b; k++) {
      const s = { kind, index: k };
      if (kind === "note") { s.note = line[a] + LOW_NOTE; s.hz = pitchOf(heard[k].peaks, s.note, tuning); s.db = stretched(db[k]); s.bright = centre < dark ? 0 : centre < bright ? 1 : 2; if (also.length) s.also = also; }
      if (kind === "noise") { s.sign = centre < 500 ? 0 : centre < 3500 ? 1 : 2; s.db = stretched(db[k]); }
      if (kind !== "quiet") { if (k === a && start) s.again = true; if (opens.has(k)) s.opens = true; if (onBeat.has(k)) s.beat = true; }
      slices.push(s);
    }
    a = b;
  }
  progress(1);
  return { slices, beats: steady ? time.beats.map((n) => (n + 0.5) * HOP / READ_RATE) : [] };
}

/**
 * Whether a recording is one voice, sung, spoken or whistled, and nothing else. SoundReader (sound.js) reads that better: it
 * knows a breath from a consonant. It is tried on three short pieces of it. In a voice there is mostly one clear note at a
 * time, and next to nothing beside that note and its overtones; that is what gives away a band that plays softly behind a
 * singer. And a voice stops now and then, or goes from note to note without leaps; an instrument played by itself does
 * neither. `piece(at, many)` gives so many samples from one place on, `rate` a second, and there are `length` of them.
 */
export async function isVoice(piece, { rate, length, rest = () => {} }) {
  const long = Math.min(length, 6 * rate), beside = besides(rate), share = (n, of) => n / Math.max(1, of), count = { all: 0, sounds: 0, alone: 0, noise: 0, notes: 0, beside: 0, steps: 0, leaps: 0 };
  for (const at of length > 20 * rate ? [0.2, 0.5, 0.8] : length > 7 * rate ? [0, 1] : [0]) {
    const samples = piece(Math.floor(at * (length - long)), long), reader = new SoundReader(rate), got = [...reader.push(samples), ...reader.finish()];
    got.forEach((s, k) => {
      const was = got[k - 1]; count.all++;
      if (s.kind !== "quiet") count.sounds++;
      if (s.kind !== "note") return;
      if (!s.also) count.alone++;
      if (was && was.kind === "note") { count.steps++; if (Math.abs(s.note - was.note) > 4) count.leaps++; }
      const more = beside(samples, k, s.hz); if (more !== null) { count.notes++; count.beside += more; }
    });
    count.noise += withConsonants(got).filter((s) => s.kind === "noise").length;
    await rest();
  }
  const quiet = share(count.all - count.sounds, count.all), others = share(count.beside, count.notes), leaps = share(count.leaps, count.steps);
  if (share(count.alone, count.sounds) <= 0.5 || share(count.noise, count.sounds) >= 0.3 || others >= 0.28 + 0.5 * quiet) return false;      // whoever stops now and then may be in a room that hums
  return others < 0.16 ? leaps < 0.17 : quiet > 0.04 || leaps < 0.08;
}
// Whether something sounds beside a note, 0 to 1: how much of the tones in that slice are no overtones of it. A twentieth is nothing, a fifth is another instrument.
function besides(rate) {
  const size = 2 ** Math.round(Math.log2(rate * 0.17)), bin = rate / size, spectrum = transform(size);
  return (samples, k, hz) => {
    const mags = spectrum(samples, Math.round((k + 0.5) * SLICE * rate) - size / 2), peaks = []; let most = 0, all = 0, own = 0;
    for (let i = Math.ceil(47 / bin), end = Math.floor(7030 / bin); i < end; i++) most = Math.max(most, mags[i]);
    peaksIn(mags, bin, 55, 7000, most * 0.03, peaks);
    for (const p of peaks) { const h = p.hz / hz, n = Math.round(h); if (n > 12) continue; all += p.strong ** 2; if (n && Math.abs(h / n - 1) < 0.035) own += p.strong ** 2; }
    return all ? clamp((1 - own / all - 0.03) / 0.17, 0, 1) : null;
  };
}

// The note as it is played: the peak nearest to it, set against how the band is tuned.
function pitchOf(peaks, note, tuning) {
  let best = null;
  for (const { hz, strong } of peaks) { const off = midiOf(hz) - tuning - note; if (Math.abs(off) < 0.5 && (!best || strong > best.strong)) best = { off, strong }; }
  return hzOf(note + (best ? best.off : 0));
}
// One or two notes that sound with the one that leads, all through a sound: from what is left when its overtones are taken away.
function chordOf(heard, a, b, lead, tuning) {
  const sum = new Float64Array(MANY), one = new Float64Array(MANY), found = [], taken = [lead];
  const left = (peaks) => peaks.filter(({ hz }) => !taken.some((m) => { const h = hz / hzOf(m + LOW_NOTE + tuning), n = Math.round(h); return n >= 1 && Math.abs(h / n - 1) < 0.03; }));
  salienceOver(heard, a, b, (p) => p, tuning, sum, one);
  const first = sum[lead] || 1;
  while (found.length < 2) {
    salienceOver(heard, a, b, left, tuning, sum, one);
    let best = -1;
    for (let m = 0; m < MANY; m++) if (!taken.some((t) => (m - t) % 12 === 0 || Math.abs(m - t) < 3) && (best < 0 || sum[m] > sum[best])) best = m;
    if (best < 0 || sum[best] < first * (found.length ? 0.55 : 0.45)) break;
    found.push(best); taken.push(best);
  }
  return found.map((m) => m + LOW_NOTE).sort((x, y) => x - y);
}
function salienceOver(heard, a, b, which, tuning, sum, one) { sum.fill(0); for (let k = a; k < b; k++) { salience(which(heard[k].peaks), tuning, one); for (let m = 0; m < MANY; m++) sum[m] += one[m]; } }

// ------------------------------------------------------------- the parts
// Where a new phrase begins, as slices: at the first of four beats where the music before and after differ most, eight or sixteen beats apart if nothing speaks against it.
function partsIn({ count, beats, all, db, heard, kinds }) {
  const grid = beats.length > 16 ? beats : Array.from({ length: Math.floor(count / 4) }, (_, i) => i * 4), many = grid.length, out = new Set();
  if (many < 16) return out;
  const says = grid.map((from, i) => {                    // what each beat is like: its twelve notes, how loud, how bright
    const to = Math.max(from + 1, grid[i + 1] ?? count), notes = new Float64Array(12); let loud = 0, high = 0;
    for (let k = from; k < to; k++) { for (let m = 0; m < MANY; m++) notes[(m + LOW_NOTE) % 12] += all[k * MANY + m] ** 2; loud += Math.max(-60, db[k]); high += Math.log2(100 + heard[k].centre); }
    const size = Math.hypot(...notes) || 1;
    return [...notes.map((v) => v / size), loud / (to - from) / 9, high / (to - from) / 1.2];
  });
  const mean = (a, b) => { const sum = new Float64Array(14); a = Math.max(0, a); b = Math.min(many, b); for (let i = a; i < b; i++) for (let q = 0; q < 14; q++) sum[q] += says[i][q] / (b - a); return sum; };
  const change = (i, w) => { if (i < 2 || i > many - 2) return 0; const x = mean(i - w, i), y = mean(i, i + w); return Math.hypot(...x.map((v, q) => v - y[q])); };
  // Chords change with every bar, and that is no new part. But it says which of four beats is the first: the one on which they change.
  const firsts = [0, 1, 2, 3].map((shift) => { let sum = 0, n = 0; for (let i = shift; i < many; i += 4) { sum += change(i, 2); n++; } return sum / n; }), first = firsts.indexOf(Math.max(...firsts));
  // Over sixteen beats and more that evens out, and what is left of a change is another passage. It begins where that is greatest, and not two bars to either side.
  const wide = grid.map((_, i) => change(i, 16) + 0.5 * change(i, 32)), unit = quantile(wide, 0.9) || 1, news = wide.map((v, i) => (i >= 8 && i <= many - 8 && v >= Math.max(...wide.slice(i - 8, i + 9)) - 1e-9 ? v : 0));
  const beat = (grid[many - 1] - grid[0]) / (many - 1) * SLICE, usual = beat * 16 <= 10.5 ? 16 : 8;
  const at = []; for (let i = first; i < many; i += 4) at.push(i);
  const score = at.map(() => -Infinity), from = at.map(() => -1);
  score[0] = 0;                                           // it begins with the song, or up to three beats into it
  at.forEach((i, n) => {
    const here = news[i] / unit;
    for (let back = 2; back <= 8 && back <= n; back++) { const long = back * 4, cost = long === usual ? 0 : long === usual * 2 || long * 2 === usual ? 0.35 : 0.6, v = score[n - back] + here - cost - 0.05; if (v > score[n]) { score[n] = v; from[n] = n - back; } }
  });
  let end = -1, most = -Infinity;
  for (let n = at.length - 1; n >= 0 && many - at[n] <= usual * 2; n--) { const left = many - at[n], v = score[n] - (left > usual * 1.25 || left < 6 ? 0.35 : 0); if (v > most) { most = v; end = n; } }
  for (let n = end; n > 0; n = from[n]) { let k = grid[at[n]]; if (k >= count - 8) continue; while (k < count && kinds[k] === "quiet") k++; if (k < count) out.add(k); }
  return out;
}
