// Reading a recording of music (site/music.js): made-up songs of which every note, beat and part is known.
// Run: node test/music.test.mjs
import { READ_RATE, beatsOf, isVoice, readMusic, transform } from "../site/music.js";
import { HIGH_NOTE, LOW_NOTE, SLICE, beatOf, eventsOf, noteName, phrasesOf, spectrum } from "../site/sound.js";
import { CHORUS, RATE, VERSE, band, hz, random } from "./band.mjs";

let failed = 0;
const check = (ok, what, got) => { if (!ok) { failed++; console.log("FAIL", what, got === undefined ? "" : `\n   got ${JSON.stringify(got)?.slice(0, 500)}`); } };
const share = (list, f) => list.filter(f).length / Math.max(1, list.length);

/** How much of the line was read as it was played: of the slices that lie whole inside a note. */
const inTune = ({ slices }, { line }, same = (a, b) => a === b) => { const all = slices.flatMap((s, k) => { const n = line.find((n) => n.from <= k * SLICE + 0.02 && n.to >= (k + 1) * SLICE - 0.02); return n ? [s.kind === "note" && same(s.note, n.note)] : []; }); return share(all, Boolean); };
const onBeat = (found, { beats }, by = 0.05) => share(beats, (t) => found.some((b) => Math.abs(b - t) < by));

// ---- the transform
{
  check(RATE === READ_RATE, "the band plays as many samples a second as are read");
  const n = 1024, some = Float32Array.from({ length: n }, (_, i) => 0.5 * Math.sin(2 * Math.PI * 40 * i / n) + 0.2 * Math.cos(2 * Math.PI * 200.5 * i / n)), fast = transform(n)(some), slow = spectrum(some, n), by = slow[40] / fast[40];
  check(Math.abs(fast[40] - 0.5) < 0.02 && slow.length >= fast.length && fast.every((v, k) => k < 2 || Math.abs(v * by - slow[k]) < 0.004 * by), "transform: it gives what the slow one gives, and a tone as loud as it is", [fast[40], fast[200]]);
  check(transform(256)(new Float32Array(0), 0).every((v) => v === 0) && transform(256)(some, -100).some((v) => v > 0), "transform: beyond the ends there is silence");
}
// ---- a song with a verse and a chorus
const SONG = [VERSE, VERSE, CHORUS, CHORUS, VERSE, VERSE, CHORUS, CHORUS], one = band(SONG), read = await readMusic(one.samples);
{
  const { slices, beats } = read, kinds = (k) => share(slices, (s) => s.kind === k);
  check(slices.length === Math.floor(one.samples.length / (RATE * SLICE) + 0.5) && slices.every((s, k) => s.index === k), "song: a slice for each eighth of a second", slices.length);
  check(kinds("note") > 0.97, "song: with a whole band playing it is read as notes, not as noise", [kinds("note"), kinds("noise")]);
  check(inTune(read, one) > 0.9, "song: the line that leads is what is read", inTune(read, one));
  check(slices.every((s) => s.kind !== "note" || (s.note >= LOW_NOTE && s.note <= HIGH_NOTE && Math.abs(12 * Math.log2(s.hz / hz(s.note))) < 0.55 && [0, 1, 2].includes(s.bright) && Number.isFinite(s.db))), "song: each note has its pitch, its loudness and its colour");
  // the notes beside the line are from the chord that is played
  let right = 0, all = 0;
  slices.forEach((s, k) => { const t = (k + 0.5) * SLICE, bar = Math.floor(t / (60 / 112) / 4), part = SONG[bar >> 2]; if (!part || !s.also) return; const names = part.chords[bar % 4].map((n) => n % 12), lead = one.line.find((n) => n.from <= t && n.to >= t); for (const n of s.also) { all++; if (names.includes(n % 12) || (lead && lead.note % 12 === n % 12)) right++; } });
  check(all > slices.length * 0.25 && right / all > 0.95, "song: its chords are those that are played", [all, right / all]);
  check(onBeat(beats, one) > 0.95 && Math.abs(beats.length - one.beats.length) < 4, "song: every beat is found where it falls", [onBeat(beats, one), beats.length, one.beats.length]);
  const beat = beatOf(slices);
  check(beat && Math.abs(beat.bpm - 112) < 1.5 && beat.steady === 1 && beat.beats.every((k) => slices[k].beat), "song: and the drawing knows its tempo", beat && [beat.bpm, beat.period]);
  const phrases = phrasesOf(slices).map((p) => p.from * SLICE), bar = 60 / 112 * 4;
  check(one.begins.every((t) => phrases.some((p) => Math.abs(p - t) < bar * 0.3)), "song: where the music changes, a phrase begins", [one.begins, phrases]);
  check(phrases.length === 8 && phrases.every((t, k) => Math.abs(t / bar - k * 4) < 0.12), "song: a phrase begins on the first beat of every fourth bar", phrases.map((t) => +(t / bar).toFixed(2)));
  const over = await readMusic(band(Array(6).fill(VERSE), { bpm: 118 }).samples), rounds = phrasesOf(over.slices).map((p) => p.from * SLICE / (240 / 118));
  check(rounds.length === 6 && rounds.every((t, k) => Math.abs(t - k * 4) < 0.12), "song: also where nothing ever changes, counted from the start", rounds.map((t) => +t.toFixed(2)));
  check(slices.filter((s) => s.opens).every((s) => s.kind !== "quiet"), "song: silence opens no phrase");
  check(share(slices, (s) => s.bright === 0) > 0.1 && share(slices, (s) => s.bright === 2) > 0.1, "song: dark and bright are told apart within the song");
  const soft = await readMusic(one.samples.map((v) => v * 0.05)), twin = share(slices, (s, k) => s.kind === soft.slices[k].kind && s.note === soft.slices[k].note);
  check(twin > 0.98, "song: a faint recording is read like a loud one", twin);
}
// ---- the same with another tempo, sharp by a third of a semitone, and with silence before it
{
  const fast = band([VERSE, CHORUS, VERSE, CHORUS], { bpm: 138, off: 0.33, head: 1.5 }), got = await readMusic(fast.samples);
  check(inTune(got, fast) > 0.85, "a band that is tuned a little sharp plays the same notes", inTune(got, fast));
  check(onBeat(got.beats, fast) > 0.95, "a fast beat is found too", [onBeat(got.beats, fast), got.beats.length, fast.beats.length]);
  check(got.slices.slice(0, 11).every((s) => s.kind === "quiet") && got.slices[12].kind === "note" && !got.slices[12].again, "silence before it is silence", got.slices.slice(8, 14).map((s) => s.kind));
  const slow = band([VERSE, CHORUS], { bpm: 74 }), then = await readMusic(slow.samples), found = then.beats.length / slow.beats.length;
  check(onBeat(then.beats, slow) > 0.9 && (Math.abs(found - 1) < 0.1 || Math.abs(found - 2) < 0.2), "and a slow one, or its half", [onBeat(then.beats, slow), found]);
}
// ---- a note that is struck again
{
  const same = { chords: null, lead: Array.from({ length: 16 }, () => [69, 1]), loud: 1 }, struck = band([same, same], { bpm: 120, drums: false }), held = band([{ chords: null, lead: [[69, 16]], loud: 1 }, { chords: null, lead: [[69, 16]], loud: 1 }], { bpm: 120, drums: false });
  const events = async (song) => { const { slices } = await readMusic(song.samples); return phrasesOf(slices).flatMap((p) => eventsOf(slices, p)).filter((e) => e.kind === "note"); }, [often, once] = [await events(struck), await events(held)];
  check(often.length >= 28 && often.length <= 36 && often.filter((e) => e.n === 4).length > 24, "a note that is struck again is another one", [often.length, often.map((e) => e.n).join("")]);
  check(once.length <= 5, "and one that is held is not", once.map((e) => e.n));
}
// ---- two voices of which now one and now the other is louder: the tune does not leap to and fro
{
  const n = RATE * 6, pair = Float32Array.from({ length: n }, (_, i) => { const t = i / RATE, turn = 0.18 * Math.sin(2 * Math.PI * 3.1 * t); let v = 0; for (let k = 1; k < 5; k++) v += ((1 + turn) * Math.sin(2 * Math.PI * hz(69) * k * t) + (1 - turn) * Math.sin(2 * Math.PI * hz(62) * k * t)) / k ** 1.3; return 0.14 * v; });
  const { slices } = await readMusic(pair); let leaps = 0; slices.forEach((s, k) => { if (k && s.note !== slices[k - 1].note) leaps++; });
  check(leaps <= 2 && slices.every((s) => s.note === 69 || s.note === 62) && share(slices, (s) => (s.also || []).includes(s.note === 69 ? 62 : 69)) > 0.8, "of two voices one leads, and the other is its chord", [leaps, slices.slice(0, 12).map((s) => [s.note, s.also])]);
}
// ---- a drum that falls into a tune is part of it; noise that goes on is not
{
  const put = (parts) => { const out = []; random(3); for (const [kind, secs] of parts) for (let i = 0; i < secs * RATE; i++) out.push(kind === "tone" ? 0.25 * (Math.sin(2 * Math.PI * hz(67) * i / RATE) + 0.4 * Math.sin(4 * Math.PI * hz(67) * i / RATE)) * Math.min(1, i / 200, (secs * RATE - i) / 200) : kind === "noise" ? 0.3 * random() * Math.min(1, i / 60, (secs * RATE - i) / 60) : 0); return Float32Array.from(out); };
  const kinds = async (parts) => (await readMusic(put(parts))).slices.map((s) => (s.kind === "note" ? "n" : s.kind === "noise" ? "x" : ".")).join("");
  const one = await kinds([["tone", 2], ["noise", 0.2], ["tone", 2]]), wash = await kinds([["tone", 2], ["noise", 3], ["tone", 2]]);
  check(!one.includes("x"), "a drum that falls into a tune is part of it", one);
  check(/^n{14,22}x{12,26}n{14,22}$/.test(wash), "the sea, or applause, has no notes", wash);
}
// ---- drums by themselves, and nothing at all
{
  const solo = { chords: null, lead: null, loud: 1 }, song = band([VERSE, solo, VERSE], { bpm: 120 }), { slices } = await readMusic(song.samples), middle = slices.slice(70, 122);
  check(share(middle, (s) => s.kind === "note") < 0.2 && share(middle, (s) => s.kind === "noise") > 0.5 && share(slices.slice(0, 60), (s) => s.kind === "note") > 0.95, "where there are only drums, there are only drums, and silence between them", middle.map((s) => s.kind[0]).join(""));
  // also when they are louder than all the rest
  const bang = song.samples.map((v, i) => (i > 8 * RATE && i < 16 * RATE ? Math.max(-1, Math.min(1, v * 5)) : v * 0.4)), loud = (await readMusic(bang)).slices.slice(70, 122);
  check(share(loud, (s) => s.kind === "note") < 0.5 && share(loud, (s) => s.kind === "noise") > 0.3, "loud drums are drums as well, but for a snare that has a note", loud.map((s) => (s.kind === "note" ? "n" : s.kind === "noise" ? "x" : ".")).join(""));
  const none = await readMusic(new Float32Array(RATE * 3)), short = await readMusic(new Float32Array(100)), empty = await readMusic(new Float32Array(0));
  check(none.slices.length === 24 && none.slices.every((s) => s.kind === "quiet") && !none.beats.length && !short.slices.length && !empty.slices.length && !empty.beats.length, "nothing is heard in silence", [none.slices.length, none.beats.length]);
  const blip = Float32Array.from({ length: RATE * 0.5 }, (_, i) => 0.3 * Math.sin(2 * Math.PI * hz(72) * i / RATE)), tiny = await readMusic(blip);
  check(tiny.slices.length === 4 && tiny.slices.every((s) => s.kind === "note" && s.note === 72), "half a second is enough for a note", tiny.slices.map((s) => s.kind === "note" ? noteName(s.note) : s.kind));
}
// ---- music that keeps no time
{
  const n = RATE * 30, pad = new Float32Array(n);
  random(9);
  for (let v = 0; v < 24; v++) { const at = Math.abs(random()) * 26, note = [48, 55, 60, 64, 67, 71, 74][v % 7], long = 5 + Math.abs(random()) * 4; for (let i = Math.floor(at * RATE), k = 0; k < long * RATE && i < n; i++, k++) { const s = k / RATE; pad[i] += 0.07 * Math.sin(2 * Math.PI * hz(note) * s) * Math.sin(Math.PI * s / long); } }
  const { slices, beats } = await readMusic(pad);
  check(!beats.length && !slices.some((s) => s.beat), "sounds that swell and fade have no beat", beats.length);
  check(share(slices, (s) => s.kind === "note") > 0.9 && share(slices.filter((s) => s.kind === "note"), (s) => [48, 55, 60, 64, 67, 71, 74].map((n) => n % 12).includes(s.note % 12)) > 0.95, "but notes", share(slices, (s) => s.kind === "note"));
  check(beatsOf(new Float64Array(50)) === null && beatsOf(new Float64Array(2000)) === null, "no beat is made up for nothing");
}
// ---- while it works
{
  let last = 0, rests = 0, ordered = true;
  await readMusic(band([VERSE]).samples, { progress: (p) => { if (p < last || p > 1) ordered = false; last = p; }, rest: () => { rests++; } });
  check(ordered && last === 1 && rests > 1, "it says how far it is, and lets the page have its turn", [ordered, last, rests]);
}
// ---- one voice, or a band
{
  const whole = (samples, rate = RATE) => isVoice((at, n) => samples.subarray(at, at + n), { rate, length: samples.length });
  check(await whole(one.samples) === false && await whole(band([VERSE], { head: 3, tail: 3 }).samples) === false, "a band is not a voice, nor is one that begins and ends with silence");
  // a voice: vowels with a wobble, a breath now and then, and consonants
  const sing = (notes, { breath = 0.35, seconds = 0.42 } = {}) => { const out = []; let ph = 0; notes.forEach((m, i) => { for (let k = 0; k < (i % 3 ? 0 : 0.08 * RATE); k++) out.push(random() * 0.05); const n = Math.round(RATE * (i % 5 === 4 ? seconds * 2 : seconds)); for (let k = 0; k < n; k++) { const f = hz(m) * (1 + 0.008 * Math.sin(2 * Math.PI * 5.5 * k / RATE)); ph += 2 * Math.PI * f / RATE; let v = 0; for (let h = 1; h <= 14 && h * f < 11000; h++) { const z = h * f; v += Math.sin(h * ph) * (Math.exp(-(((z - 700) / 200) ** 2)) + 0.5 * Math.exp(-(((z - 1200) / 260) ** 2)) + 0.25 / h); } out.push(v * 0.12 * Math.min(1, k / 500, (n - k) / 700)); } if (i % 5 === 4) for (let k = 0; k < RATE * breath; k++) out.push(random() * 0.003); }); return Float32Array.from(out); };
  const tune = [60, 62, 64, 65, 67, 67, 65, 64, 62, 60, 64, 67, 72, 71, 67, 64, 65, 62, 60, 62, 64, 60];
  check(await whole(sing([...tune, ...tune, ...tune])) === true, "somebody who sings is a voice");
  check(await whole(sing(tune, { breath: 0 })) === true, "also without a breath in between");
  check(await whole(sing(tune.slice(0, 9))) === true, "and a short one");
  check(await whole(new Float32Array(RATE * 4)) === false && await whole(new Float32Array(0)) === false, "silence is no voice");
  // a singer with somebody who plays along softly, and rests with every breath: there is one clear note at a time, and there are pauses, but that is not all there is
  const song = sing([...tune, ...tune, ...tune]), power = (s) => Math.sqrt(s.reduce((sum, v) => sum + v * v, 0) / s.length), behind = (other, db) => { const v = 10 ** (db / 20) * power(song) / power(other); return song.map((s, i) => s + other[i] * v); };
  let still = 0; const sings = song.map((v) => ((still = Math.max(Math.abs(v), still * 0.9995)) > 0.012 ? 1 : 0)), chords = [[48, 55, 64], [53, 57, 60], [43, 55, 59], [48, 52, 67]];
  const tone = (m, s) => { let v = 0; for (let h = 1; h <= 6; h++) v += Math.sin(2 * Math.PI * h * hz(m) * s + m * h) / h ** 1.2; return v; };
  const harp = song.map((_, i) => { const s = i / RATE, k = Math.floor(s / 0.15), t = s - k * 0.15; return sings[i] * tone(chords[(k >> 3) % 4][[0, 1, 2, 1][k % 4]] + (k % 8 > 3 ? 12 : 0), s) * Math.min(1, t / 0.01, (0.15 - t) / 0.01); });
  check(await whole(behind(harp, -6)) === false && await whole(behind(harp, -3)) === false, "a singer with a harp is no voice alone");
  check(await whole(behind(harp, -40)) === true, "one that can hardly be heard changes nothing");
  // but a room, a hum and a hiss are nobody who plays
  const room = (dry, wet) => { const out = Float32Array.from(dry); for (let k = 1; k <= 24; k++) { const by = Math.round((0.011 + 0.0237 * k + 0.004 * Math.sin(k * 7)) * RATE), v = wet * 0.82 ** k * (k % 2 ? 1 : -1); for (let i = by; i < out.length; i++) out[i] += dry[i - by] * v; } return out; };
  check(await whole(room(song, 0.35)) === true, "a voice in a room is a voice");
  check(await whole(behind(song.map((_, i) => Math.sin(2 * Math.PI * 50 * i / RATE) + 0.4 * Math.sin(2 * Math.PI * 150 * i / RATE)), -26)) === true && await whole(behind(song.map(() => random()), -26)) === true, "so is one with a hum or a hiss behind it");
}

if (failed) { console.log(`music: ${failed} FAILED`); process.exit(1); }
console.log("music: all passed");
