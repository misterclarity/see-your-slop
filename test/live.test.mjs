// Music in the room (site/live.js): made-up songs go in as a microphone would give them. The light has to fall on their
// beat, each note has to shine when it sounds, nothing may move in a quiet room, and nothing may flash.
// Run from the repository root.
import { KnownMusic, LiveMusic, PULSES, beatAt } from "../site/live.js";

let fails = 0;
const check = (ok, what, got) => { if (!ok) { fails++; console.log("FAIL", what, got === undefined ? "" : `\n   got ${JSON.stringify(got)?.slice(0, 600)}`); } };

// ---- made-up music: drums, a bass and chords, a small room, and what a microphone adds
const RATE = 24000, hz = (n) => 440 * 2 ** ((n - 69) / 12);
let seed = 3;
const random = () => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return seed / 0x40000000 - 1; };
const CHORDS = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]];
function song({ bpm = 120, seconds = 14, drums = "house", chords = CHORDS, bar = 4, loud = 1, hiss = 0.002 } = {}) {
  const out = new Float32Array(seconds * RATE), beats = [], beat = 60 / bpm;
  seed = 3;
  const put = (t, long, f) => { const a = Math.round(t * RATE); for (let i = 0; i < long * RATE && a + i < out.length; i++) out[a + i] += f(i / RATE); };
  const kick = (t) => { let p = 0; put(t, 0.22, (s) => { p += 2 * Math.PI * (48 + 140 * Math.exp(-s / 0.025)) / RATE; return Math.sin(p) * Math.exp(-s / 0.08) * 0.8; }); };
  const snare = (t) => put(t, 0.18, (s) => (random() * 0.5 + Math.sin(2 * Math.PI * 190 * s) * 0.3) * Math.exp(-s / 0.05));
  const hat = (t) => { let a = 0; put(t, 0.05, (s) => { const x = random(), y = x - a; a = x; return y * 0.16 * Math.exp(-s / 0.012); }); };
  const tone = (t, long, note, v) => put(t, long, (s) => { let x = 0; for (let k = 1; k < 6; k++) x += Math.sin(2 * Math.PI * hz(note) * k * s) / k ** 1.4; return x * v * Math.min(1, s / 0.006, (long - s) / 0.04) * Math.exp(-s / (long * 1.2)); });
  for (let b = 0, t = 0; t < seconds; b++, t += beat) {
    const at = b % bar, chord = chords[Math.floor(b / bar) % chords.length];
    beats.push(t);
    if (drums === "house") { kick(t); if (at % 2) snare(t); hat(t + beat / 2); }
    if (drums === "rock") { if (at % 2) snare(t); else kick(t); if (at === 2) kick(t + beat / 2); hat(t); hat(t + beat / 2); }
    if (drums === "waltz") { if (at) snare(t); else kick(t); hat(t); }
    if (drums === "piano") for (const n of at ? [chord[(b + 1) % 3] + 12] : [chord[0] - 12, ...chord]) tone(t, beat * 1.4, n, 0.12);
    else { tone(t, beat * 0.9, chord[0] - 12, 0.12); if (!at) for (const n of chord) tone(t, beat * bar * 0.95, n, 0.06); }
  }
  const wet = Float32Array.from(out);
  for (const [later, v] of [[0.013, 0.35], [0.029, 0.3], [0.047, 0.22]]) { const k = Math.round(later * RATE); for (let i = k; i < out.length; i++) wet[i] += out[i - k] * v; }
  return { samples: wet.map((v) => Math.max(-1, Math.min(1, v * 0.4 * loud)) + random() * hiss), beats, chords, beat, bar };
}
/** Listen to it as the page does: samples in pieces, each a little late, and a picture sixty times a second, or `fps` times. `lost`: from when to when, in seconds, the microphone gives nothing. */
function listen(samples, picture, rate = RATE, lost = [0, 0], fps = 60) {
  const live = new LiveMusic(rate), clock = 1000;          // the page has been open for a while
  let t = 0;
  for (let at = 0; at < samples.length; at += 1024) {
    const heard = Math.min(samples.length, at + 1024) / rate;
    if (heard <= lost[0] || heard > lost[1]) live.push(samples.subarray(at, at + 1024), clock + heard + (random() + 1) * 0.01);
    for (; t < heard; t += 1 / fps) picture(t, live.frame(clock + t, 1 / fps), live);
  }
  return live;
}
/** When the light pulsed, in seconds. */
const pulses = (samples, rate, lost) => { const out = []; let was = 0; const live = listen(samples, (t, f) => { if (Math.floor(f.beat) > Math.floor(was)) out.push(t); was = f.beat; }, rate, lost); return { out, live }; };
const nearest = (beats, t) => Math.min(...beats.map((b) => Math.abs(b - t)));

// ---- the beat
for (const [name, how, tempo, share] of [["house, 124 beats a minute", { bpm: 124 }, 124, 1], ["rock, 96", { bpm: 96, drums: "rock" }, 96, 1], ["a waltz, 90", { bpm: 90, drums: "waltz", bar: 3 }, 90, 1], ["a piano without drums, 100", { bpm: 100, drums: "piano" }, 100, 1],
  ["fast, 150: every second beat", { bpm: 150 }, 150, 2], ["from the far end of the room, 120", { bpm: 120, loud: 0.03, hiss: 0.0015 }, 120, 1], ["in a noisy place, 115", { bpm: 115, drums: "rock", hiss: 0.05 }, 115, 1]]) {
  const made = song(how), { out, live } = pulses(made.samples), later = out.filter((t) => t > 5), on = later.filter((t) => nearest(made.beats, t) < 0.06).length / later.length;
  const each = later.length > 1 ? (later[later.length - 1] - later[0]) / (later.length - 1) : 0;
  check(Math.abs(live.bpm - tempo) < 1.5, `${name}: the tempo is found`, live.bpm);
  check(on > 0.9, `${name}: the light falls on the beat`, later.map((t) => +nearest(made.beats, t).toFixed(3)));
  check(Math.abs(each - made.beat * share) < 0.02, `${name}: once a beat${share > 1 ? ", and never two that follow on each other" : ""}`, each);
}
{ // a microphone gives twice as many samples a second as are needed, or fewer
  const { samples } = song({ bpm: 110, seconds: 10 });
  for (const rate of [48000, 16000]) {
    const { live } = pulses(Float32Array.from({ length: samples.length * rate / RATE }, (_, i) => { const at = i * RATE / rate, k = Math.floor(at); return samples[k] + ((samples[k + 1] ?? samples[k]) - samples[k]) * (at - k); }), rate);
    check(Math.abs(live.bpm - 110) < 1.5, `${rate} samples a second will do`, live.bpm);
  }
}

{ // a device that draws only six pictures a second: each shows the light as it is at that moment
  const made = song({ bpm: 116 }), off = [];
  listen(made.samples, (t, f) => { if (t > 6) { const d = f.beat - t / made.beat; off.push(d - Math.round(d)); } }, RATE, [0, 0], 6);
  check(off.length > 40 && off.every((v) => Math.abs(v) < 0.09), "with few pictures a second the light runs neither ahead nor behind", off.map((v) => +v.toFixed(2)));
}
{ // a device can lose some samples, here a fifth of a second: the light is on the beat again soon after, not beside it for the rest of the evening
  const made = song({ bpm: 116, seconds: 20 }), { out } = pulses(made.samples, RATE, [7, 7.2]), later = out.filter((t) => t > 13);
  check(later.length > 9 && later.every((t) => nearest(made.beats, t) < 0.07), "it finds its way back after a gap in the sound", later.map((t) => +nearest(made.beats, t).toFixed(3)));
}

// ---- the notes: those of the chord shine, and the others do not
{
  const made = song({ bpm: 100, seconds: 20 });
  let good = 0, all = 0, wrong = 0;
  listen(made.samples, (t, f) => {
    const long = made.beat * made.bar, into = t % long;
    if (t < 3 || into < 0.5) return;
    const chord = made.chords[Math.floor(t / long) % 4].map((n) => n % 12), order = [...f.tones.slice(0, 12)].map((v, i) => [v, i]).sort((a, b) => b[0] - a[0]);
    all++; good += order.slice(0, 3).filter(([, i]) => chord.includes(i)).length / 3; wrong += order.filter(([v, i]) => v > 0.5 && !chord.includes(i)).length;
  });
  check(good / all > 0.8 && wrong / all < 0.05, "the three notes that shine most are those of the chord", [good / all, wrong / all]);
  const held = Float32Array.from({ length: 6 * RATE }, (_, i) => 0.1 * Math.sin(2 * Math.PI * hz(57) * i / RATE) + random() * 0.001), live = listen(held, () => {});
  check(live.shine[9] > 0.8 && live.shine.every((v, i) => i === 9 || v < 0.05), "an A that is held is an A", [...live.shine]);
  const brightest = (sound) => { const most = new Float32Array(13); listen(Float32Array.from({ length: 5 * RATE }, (_, i) => sound(i / RATE) + random() * 0.0005), (t, f) => { if (t > 2) f.tones.forEach((v, i) => { most[i] = Math.max(most[i], v); }); }); return most; };
  const low = brightest((s) => { let x = 0; for (let k = 1; k <= 20; k++) x += Math.sin(2 * Math.PI * hz(36) * k * s) / k; return 0.1 * x; }), snare = brightest((s) => 0.08 * Math.sin(2 * Math.PI * 440 * s) + 0.25 * random() * Math.exp(-(s % 0.5) / 0.08));
  check(low[0] > 0.8 && low.every((v, i) => i === 0 || v < 0.1), "a low C with all its overtones is a C, and no G", [...low]);
  check(snare[9] > 0.8 && snare.every((v, i) => i === 9 || i === 12 || v < 0.1), "a snare drum beside it lights no notes", [...snare]);
}

// ---- a quiet room, a hiss, and music that stops
{
  let last = null;
  listen(Float32Array.from({ length: 8 * RATE }, () => random() * 0.0008), (t, f) => { last = f; });
  check(last.beat === 0 && last.swing === 0 && last.tones.every((v) => v === 0) && last.sure === 0, "in a quiet room all of it stands still", last);
  listen(Float32Array.from({ length: 8 * RATE }, () => random() * 0.2), (t, f) => { last = f; });
  check(last.tones.every((v, i) => i === 12 || v < 0.05) && last.sure < 0.3, "a steady hiss has no note and no beat", last);
  const first = song({ bpm: 124, seconds: 9 }), then = song({ bpm: 92, seconds: 13, drums: "rock" }), tape = new Float32Array(25 * RATE);
  tape.set(first.samples); tape.set(Float32Array.from({ length: 3 * RATE }, () => random() * 0.0008), 9 * RATE); tape.set(then.samples, 12 * RATE);
  const tempo = {}, stood = [];
  listen(tape, (t, f, live) => { tempo[Math.round(t * 2) / 2] = live.bpm; if (t > 11 && t < 12) stood.push(f.beat); });
  check(Math.abs(tempo[8.5] - 124) < 2 && stood[stood.length - 1] - stood[0] < 0.1 && tempo[12.5] === 0 && Math.abs(tempo[17.5] - 92) < 2, "when the music stops they come to rest and its beat is forgotten; a new song is found by itself", [tempo[8.5], stood[stood.length - 1] - stood[0], tempo[12.5], tempo[17.5]]);
}

// ---- nothing flashes: at most three times in any second, which is what the rules for safe pages allow (WCAG 2.3.1)
{
  const busy = Array.from({ length: 8 }, (_, i) => [48 + (i * 5) % 12, 52 + (i * 7) % 12, 55 + (i * 3) % 12]);
  for (const how of [{ bpm: 190, bar: 1, chords: busy, drums: "piano" }, { bpm: 131, bar: 1, chords: busy }, { bpm: 156, bar: 2, chords: busy, drums: "rock" }]) {
    const ups = Array.from({ length: 13 }, () => []), low = new Float32Array(13), was = new Float32Array(13), { out } = pulses(song(how).samples);
    listen(song(how).samples, (t, f) => f.tones.forEach((v, i) => { low[i] = Math.min(v, v < was[i] - 1e-6 ? v : low[i]); if (v > low[i] + 0.1 && was[i] <= low[i] + 0.1) ups[i].push(t); was[i] = v; }));
    const most = (times) => Math.max(0, ...times.map((t) => times.filter((x) => x >= t && x < t + 1).length));
    check(most(out) <= 3 && out.length / 14 <= PULSES + 0.05, `${how.bpm} beats a minute: the light pulses no more than three times in any second`, [most(out), out.length / 14]);
    check(Math.max(...ups.map(most)) <= 3, `${how.bpm} beats a minute: nor does any note`, ups.map(most));
  }
  // one note that is struck four times a second, with a gap each time
  const struck = Float32Array.from({ length: 8 * RATE }, (_, i) => { const t = (i / RATE) % 0.25; return (t < 0.14 ? 0.2 * Math.sin(2 * Math.PI * 440 * i / RATE) * Math.min(1, t / 0.005, (0.14 - t) / 0.005) : 0) + random() * 0.0005; }), rises = [];
  let low = 0, before = 0;
  listen(struck, (t, f) => { const v = f.tones[9]; low = v < before - 1e-6 ? v : Math.min(low, v); if (v > low + 0.1 && before <= low + 0.1) rises.push(t); before = v; });
  check(rises.length > 8 && rises.every((t, i) => i < 3 || t - rises[i - 3] > 1), "a note that is struck more often than that does not shine each time", rises);
  for (const later of [0, 0.13, 0.26, 0.39]) {           // the beat is found when the time is somewhere else: it catches up without a leap
    let was = null, back = 0, leap = 0;
    listen(song({ bpm: 128, seconds: 7 }).samples.subarray(Math.round(later * RATE)), (t, f) => { if (was !== null) { back = Math.min(back, f.beat - was); leap = Math.max(leap, f.beat - was); } was = f.beat; });
    check(back === 0 && leap <= 2.81 / 60, "the time never goes back, and never leaps", [later, back, leap * 60]);
  }
}

// ---- a song that is played from a file: its beats are known, and the light goes by them
{
  const steady = (bpm, n = 80, from = 0.4) => Array.from({ length: n }, (_, k) => from + k * 60 / bpm), loose = steady(120).map((t, k) => t + 0.018 * Math.sin(k * 1.7)), nod = steady(96).map((t, k) => t + 0.0004 * k * k);
  check(beatAt([1, 2, 4], 1, 1) === 0 && beatAt([1, 2, 4], 3, 1) === 1.5 && beatAt([1, 2, 4], 0, 0.5) === -2 && beatAt([1, 2, 4], 5, 0.5) === 4, "a moment has its place between the beats, and before and after them", [beatAt([1, 2, 4], 3, 1), beatAt([1, 2, 4], 0, 0.5)]);
  /** Play it: `at(t)` is what second of the file is heard after t seconds, or null. The moments at which the light goes up, and what frame() gave. */
  const watch = (beats, at = (t) => t, seconds = 14, fps = 60) => { let t = 0; const music = new KnownMusic(() => { const s = at(t); return s === null ? null : { beats, at: s, loud: 0.8 }; }), all = [], ups = []; music.beat = 7.3; for (let k = 0; k < seconds * fps; k++) { t = k / fps; const f = music.frame(100 + t, 1 / fps), was = all[all.length - 1]; if (was && Math.floor(f.beat) > Math.floor(was.beat)) ups.push(t); all.push({ t, ...f }); } return { all, ups }; };
  for (const [name, beats] of [["a steady beat", steady(118)], ["a drummer who is not a clock", loose], ["a band that slows down", nod]]) {
    const { ups, all } = watch(beats), off = ups.filter((t) => t > 2).map((t) => Math.min(...beats.map((b) => Math.abs(b - t))));
    check(off.length > 14 && Math.max(...off) < 0.05 && all.every((f) => f.tones === null), `known: with ${name} the light pulses on it`, [off.length, Math.max(...off)]);
  }
  const quick = watch(steady(180)), slow = watch(steady(60));
  check(Math.abs(quick.ups.length / 14 - 1.5) < 0.1 && Math.abs(slow.ups.length / 14 - 1) < 0.1, "known: of a fast beat it takes every second one", [quick.ups.length, slow.ups.length]);
  // somebody goes to another place in the song, again and again; or it was painted in pieces, with rests
  for (const [name, at] of [["another place each second", (t) => (Math.floor(t) * 7.31) % 30 + t % 1], ["pieces of it", (t) => (t % 1.4 > 1 ? null : t * 1.9 % 33)]]) {
    const { all, ups } = watch(steady(131), at), steps = all.slice(1).map((f, k) => f.beat - all[k].beat), most = Math.max(...ups.map((t) => ups.filter((x) => x >= t && x < t + 1).length));
    check(Math.min(...steps) >= 0 && Math.max(...steps) <= 2.81 / 60 && most <= 3, `known: ${name}, and it never goes back, leaps or flashes`, [Math.min(...steps), Math.max(...steps) * 60, most]);
  }
  const faint = new KnownMusic(() => ({ beats: steady(100), at: 3, loud: 0 })); for (let k = 0; k < 200; k++) faint.frame(k / 60, 1 / 60);
  check(faint.loud > 0.29 && faint.loud < 0.35 && watch(steady(100)).all.at(-1).swing > 0.75, "known: it swings less where the song is quiet", faint.loud);
}

console.log(fails ? `live: ${fails} FAILED` : "live: all passed");
process.exit(fails ? 1 : 0);
