// The song that is there before anybody has opened one: Shchedryk, the Ukrainian New Year's song that is also known as
// Carol of the Bells, played by a small orchestra of sampled instruments.
//
// The notes are those of Mykola Leontovych's setting for choir (first sung in 1916, printed in 1921; he died in 1921), which
// belongs to nobody any more. The scoring for instruments below was made for this page, and so is the recording: it is
// under the licence of this repository. The instruments are FluidR3 GM by Frank Wen, under the MIT licence.
//
//   node tools/shchedryk.mjs site/shchedryk.mp3      needs fluidsynth, its sound font (fluid-soundfont-gm) and ffmpeg
//
// Beside the recording it writes what the page reads from it, site/shchedryk.js, so that the song can be drawn before it is
// fetched. A path that ends in .wav gives the recording alone.
//
// A bar lasts a second and a quarter, which is ten of the page's eighths of a second, and the four notes that go through all
// of the song get three, two, two and three of them. So they make the same pattern in every bar.

import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TAPE_RATE, halved, tapeOf } from "../site/tape.js";
import { readMusic } from "../site/music.js";
import { packSound } from "../site/sound.js";

const QUARTER = 5 / 12, EIGHTHS = 6, START = 0.137, KEY = 5;      // seconds; eighths in a bar; where the first note begins; and how much higher than written it is played: in C minor, where the four notes are green, yellow, green and red

// ------------------------------------------------------------- the choir's notes
// Bars are kept apart by "|". A note, then for how many eighths; "-" is a rest, and "~" goes on with the note before it.
const FOUR = "Bb4 2 A4 1 Bb4 1 G4 2", LOW = "Bb3 2 A3 1 Bb3 1 G3 2", same = (note) => `${note} 2 ${note} 1 ${note} 1 ${note} 2`, times = (n, bar) => Array.from({ length: n }, () => bar);
const long = (...notes) => notes.map((n) => `${n} 6`);
const SCALE = "D4 1 E4 1 F#4 1 G4 1 A4 1 Bb4 1", TURN = "C5 1 D5 1 C5 2 Bb4 2";
// 1 to 33, the last of which leads back to 2
const CHOIR = {
  soprano: [...times(16, FOUR), ...times(4, "D5 2 C5 1 D5 1 Bb4 2"), "G5 2 G5 1 G5 1 F5 1 Eb5 1", "D5 2 D5 1 D5 1 C5 1 Bb4 1", "C5 2 C5 1 C5 1 D5 1 C5 1", same("G4"), SCALE, TURN, SCALE, TURN, ...times(5, FOUR)],
  alto: [...times(4, "- 6"), ...long("G4", "F4", "Eb4", "D4", "G4", "F4", "Eb4", "D4"), ...times(4, same("G4")), ...times(4, FOUR), ...times(4, same("G4")), "D4 6", "E4 2 F#4 2 G4 2", "D4 6", "E4 2 F#4 2 G4 2", ...long("D4", "C4", "F4", "Eb4"), "D4 4 - 2"],
  tenor: [...times(8, "- 6"), ...long("Eb4", "Bb3", "C4", "G3"), same("C4"), same("D4"), same("Eb4"), same("D4"), "D4 6", "E4 6", "F4 2 Eb4 2 D4 2", "G4 1 F4 1 Eb4 2 D4 2", "D4 2 Eb4 1 Eb4 1 D4 1 C4 1", same("D4"), "Eb4 2 Eb4 1 Eb4 1 F4 1 Eb4 1", same("D4"), ...times(4, LOW), "G3 6", "~ 6", "~ 6", "~ 6", "~ 4 - 2"],
  bass: [...times(12, "- 6"), same("Eb3"), same("G3"), same("C4"), same("G3"), ...times(4, same("G3")), ...times(4, LOW), ...long("D3", "D3", "D3"), "~ 4 Eb3 2", ...long("F3", "Eb3", "D3", "C3"), "G2 4 - 2"],
};
// and the four bars that end it
const END = { soprano: ["G4 6", "~ 6", "~ 6", "D5 2 C5 1 D5 1 G4 2"], alto: ["D4 6", "~ 6", "~ 6", FOUR], tenor: [LOW, LOW, LOW, "- 6"], bass: ["G2 6", "~ 6", "~ 6", "- 6"] };
for (const [name, bars] of Object.entries(CHOIR)) if (bars.length !== 33) throw new Error(`${name} has ${bars.length} bars`);

const STEP = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }, midi = (name) => { const [, letter, sign, octave] = /^([A-G])(#|b)?(\d)$/.exec(name); return STEP[letter] + (sign === "#" ? 1 : sign === "b" ? -1 : 0) + 12 * (Number(octave) + 1); };
/** Bars as notes: [{ at, long, note }], in eighths from the start of the first of them. */
function notesOf(bars) {
  const out = [];
  bars.forEach((bar, b) => {
    const words = bar.split(" "); let at = b * EIGHTHS;
    for (let i = 0; i < words.length; i += 2) { const many = Number(words[i + 1]), last = out[out.length - 1]; if (words[i] === "~") last.long += many; else if (words[i] !== "-") out.push({ at, long: many, note: midi(words[i]) }); at += many; }
    if (at !== (b + 1) * EIGHTHS) throw new Error(`a bar with ${at - b * EIGHTHS} eighths: ${bar}`);
  });
  return out;
}

// ------------------------------------------------------------- who plays what
// The song is gone through once, bars 1 to 32, and then ends. Where a choir would sing it all again, louder, it grows here from bells alone to everybody.
const LAST = 32, at = (m) => m - 1;
const cut = (voice, from, to) => notesOf(CHOIR[voice].slice(from - 1, to));
// How loud each stretch is: [from bar, to bar, loudness at its start, at its end]
const ARC = [[1, 4, 0.44, 0.46], [5, 8, 0.48, 0.52], [9, 12, 0.56, 0.62], [13, 16, 0.66, 0.7], [17, 20, 0.84, 0.9], [21, 24, 0.98, 0.95], [25, 28, 0.84, 1], [29, 32, 0.78, 0.54]];
function loudAt(b) {
  if (b >= LAST) return 0.48 - (b - LAST) * 0.02;
  for (const [from, to, a, z] of ARC) if (b < to) return a + (z - a) * Math.max(0, b - at(from)) / (to + 1 - from);
  return 0.5;
}
// name: the number of the instrument, its volume, where it sits (0 left, 127 right), and how much of the hall is heard
const BAND = {
  celesta: [8, 120, 54, 50], glockenspiel: [9, 92, 78, 56], bells: [14, 96, 40, 80], harp: [46, 88, 32, 52], pizzicato: [45, 88, 74, 44],
  violins: [48, 124, 46, 56], low: [48, 92, 82, 60], choir: [52, 80, 64, 76], humming: [53, 78, 60, 76], timpani: [47, 104, 70, 56], horn: [60, 64, 88, 70],
  basses: [43, 112, 84, 40], flute: [73, 84, 58, 58],
};
const score = [];                             // { who, at, long, note, loud }: in eighths, and loudness from 0 to 1
const ACCENT = [1, 0.8, 0.8, 0.84, 0.9, 0.8];
/** Let somebody play these notes from a bar on. `up`: so many semitones higher; `loud`: louder or softer than the rest; `hold`: for what part of its length a note is held; `even`: how little the first beat stands out. */
function play(who, notes, from, { up = 0, loud = 1, hold = 0.95, even = 0 } = {}) {
  for (const { at, long, note } of notes) { const t = from * EIGHTHS + at, accent = ACCENT[at % EIGHTHS]; score.push({ who, at: t, long: long * hold, note: note + up + KEY, loud: loudAt(t / EIGHTHS) * loud * (accent + (1 - accent) * even) }); }
}
const hit = (who, b, eighth, note, loud = 1, long = 6) => score.push({ who, at: b * EIGHTHS + eighth, long, note: note + KEY, loud: loudAt(b + eighth / EIGHTHS) * loud });
// A roll that swells
function roll(who, note, from, to, soft, hard) { const many = (to - from) * EIGHTHS * 4; for (let k = 0; k < many; k++) score.push({ who, at: from * EIGHTHS + k / 4, long: 0.6, note: note + KEY, loud: soft + (hard - soft) * (k / many) ** 1.4 }); }
const OCTAVE = 12, HELD = { hold: 1.02, even: 1 }, SUNG = { hold: 0.98, even: 0.8 };

// The four notes, and the tune that grows out of them, are always the loudest; everything else lies below them.
{
  const bells = cut("soprano", 1, 32), tune = (from, to) => [cut("soprano", from, to), at(from)];
  play("celesta", ...tune(1, 12), { loud: 1.16, hold: 0.9 }); play("celesta", ...tune(13, 32), { loud: 0.88, hold: 0.9 }); play("harp", bells, at(1), { up: OCTAVE, loud: 0.6, hold: 0.8 });
  // the altos come down to it, humming, and then the tenors
  play("humming", cut("alto", 5, 8), at(5), { ...HELD, loud: 0.68 }); play("humming", cut("alto", 9, 12), at(9), { ...HELD, loud: 0.58 }); play("low", cut("tenor", 9, 12), at(9), { ...HELD, loud: 0.46 }); play("basses", notesOf(long("Eb3", "Bb2", "C3", "G2")), at(9), { ...HELD, up: -OCTAVE, loud: 0.44 });
  // strings that pluck, and a choir
  play("pizzicato", ...tune(9, 32), { loud: 0.86 }); play("violins", ...tune(13, 16), { loud: 0.9, hold: 0.86, even: 0.3 }); play("violins", ...tune(17, 32), { loud: 1.08, hold: 0.86, even: 0.3 }); play("violins", ...tune(17, 24), { up: OCTAVE, loud: 0.6, hold: 0.86, even: 0.3 });
  for (const voice of ["alto", "tenor"]) play("humming", cut(voice, 13, 16), at(13), { ...SUNG, loud: 0.56 }); play("choir", cut("alto", 17, 24), at(17), { ...SUNG, loud: 0.72 }); play("choir", cut("alto", 29, 32), at(29), { ...SUNG, loud: 0.7 }); play("choir", cut("tenor", 17, 24), at(17), { ...SUNG, loud: 0.7 }); play("choir", cut("tenor", 25, 32), at(25), { ...SUNG, loud: 0.56 }); play("choir", cut("bass", 21, 32), at(21), { ...SUNG, loud: 0.58 });
  play("low", cut("bass", 13, 16), at(13), { loud: 0.68, hold: 0.94, even: 0.4 }); play("low", cut("bass", 17, 24), at(17), { up: -OCTAVE, loud: 0.66, hold: 0.94, even: 0.4 }); play("low", cut("bass", 25, 32), at(25), { loud: 0.68, hold: 0.94, even: 0.4 });
  play("basses", cut("bass", 13, 16), at(13), { up: -OCTAVE, loud: 0.7, hold: 0.9, even: 0.4 }); play("basses", cut("bass", 17, 24), at(17), { up: -2 * OCTAVE, loud: 0.9, hold: 0.9, even: 0.4 }); play("basses", cut("bass", 25, 32), at(25), { up: -OCTAVE, loud: 0.7, hold: 0.9, even: 0.4 });
  // everybody
  play("horn", cut("tenor", 17, 24), at(17), { loud: 0.66, hold: 0.96, even: 0.7 }); play("horn", cut("alto", 25, 28), at(25), { up: -OCTAVE, loud: 0.5, hold: 1, even: 1 }); play("glockenspiel", ...tune(17, 28), { up: OCTAVE, loud: 0.84, hold: 0.8 }); play("flute", ...tune(17, 24), { up: OCTAVE, loud: 0.62, hold: 0.9 }); play("flute", ...tune(25, 28), { loud: 0.86, hold: 0.95 }); play("harp", ...tune(25, 32), { loud: 0.8, hold: 0.9 });
  for (let m = 16; m <= 24; m++) { if (m > 16) hit("timpani", at(m), 0, midi("G2"), 0.66, 4); if (m % 4 === 0) for (const e of [4, 5]) hit("timpani", at(m), e, midi("G2"), 0.5, 2); }
  roll("timpani", midi("D3"), at(25), at(29), 0.18, 0.62);
  for (const [m, note] of [[9, "Eb4"], [13, "G4"], [17, "D5"], [19, "D5"], [21, "G4"], [22, "D4"], [23, "C4"], [24, "G4"], [29, "G4"]]) hit("bells", at(m), 0, midi(note), 0.6, 14);
}
{ // the ending: the four notes over one long chord, and then the bells by themselves, in thirds
  play("celesta", notesOf(END.tenor), LAST, { up: OCTAVE, loud: 1.2, hold: 0.9 }); play("harp", notesOf(END.tenor), LAST, { up: 2 * OCTAVE, loud: 0.62, hold: 0.8 });
  const under = (voice) => notesOf(END[voice].slice(0, 3)).map((one) => ({ ...one, long: 32 }));      // it stays until the last bell has died away
  for (const voice of ["soprano", "alto"]) play("humming", under(voice), LAST, { ...HELD, loud: voice === "alto" ? 0.44 : 0.56 });
  play("basses", under("bass"), LAST, { ...HELD, loud: 0.6 });
  for (const voice of ["soprano", "alto"]) { const last = notesOf(END[voice].slice(3)); last[last.length - 1].long = 12; play("celesta", last, LAST + 3, { loud: voice === "alto" ? 1.1 : 1.4, hold: 0.95 }); play("harp", last, LAST + 3, { up: OCTAVE, loud: 0.62, hold: 1 }); }
  hit("bells", LAST + 3, 4, midi("G4"), 0.5, 12);
  play("celesta", notesOf([FOUR]), LAST + 4, { loud: 0.7, hold: 0.9 }); play("harp", notesOf([FOUR]), LAST + 4, { up: OCTAVE, loud: 0.4, hold: 0.8 });      // once more, from far away
}

// ------------------------------------------------------------- as a MIDI file
const TICKS = 480, tick = (eighths) => Math.round((START / QUARTER + eighths / 2) * TICKS);
let seed = 1916; const chance = () => { seed = Math.imul(seed ^ (seed >>> 15), 2246822519) + 1916 | 0; return ((seed >>> 8) & 65535) / 65536 - 0.5; };
/** The score as a MIDI file; or only what these play. */
export function midiFile(only = null) {
  const names = Object.keys(BAND), events = [[0, 0xff, 0x51, 3, 0x06, 0x5b, 0x9b]];      // 416,667 millionths of a second for a quarter
  names.forEach((name, n) => {                             // channel 9 would be drums
    const channel = n < 9 ? n : n + 1, [program, volume, side, hall] = BAND[name];
    for (const [control, value] of [[7, volume], [10, side], [91, hall], [93, 0]]) events.push([0, 0xb0 + channel, control, value]);
    events.push([0, 0xc0 + channel, program]);
  });
  for (const { who, at, long, note, loud } of score) {
    if (only && !only.includes(who)) continue;
    const n = names.indexOf(who), channel = n < 9 ? n : n + 1, from = tick(at) + Math.round(chance() * 8), to = Math.max(from + 20, tick(at + long)), hard = Math.max(12, Math.min(124, Math.round(24 + 96 * loud * (1 + chance() * 0.07))));
    events.push([from, 0x90 + channel, note, hard], [to, 0x80 + channel, note, 0]);
  }
  events.sort((a, b) => a[0] - b[0] || (a[1] >> 4) - (b[1] >> 4));      // at the same moment a note ends before the next one begins
  const bytes = []; let was = 0;
  for (const [at, ...event] of events) { let wait = at - was; was = at; const out = [wait & 127]; while (wait >>= 7) out.unshift(wait & 127 | 128); bytes.push(...out, ...event); }
  bytes.push(...[0, 0xff, 0x2f, 0]);
  const word = (n) => [n >>> 24, n >> 16 & 255, n >> 8 & 255, n & 255];
  return Uint8Array.from([0x4d, 0x54, 0x68, 0x64, ...word(6), 0, 0, 0, 1, TICKS >> 8, TICKS & 255, 0x4d, 0x54, 0x72, 0x6b, ...word(bytes.length), ...bytes]);
}
export { BAND, CHOIR, END, notesOf, score };

// ------------------------------------------------------------- as a sound file
const LENGTH = 47.25;                        // seconds. The last sound dies away in them, and there is a moment of silence
function record(out, font = "/usr/share/sounds/sf2/FluidR3_GM.sf2") {
  const work = mkdtempSync(join(tmpdir(), "shchedryk-")), run = (program, ...more) => execFileSync(program, more, { stdio: ["ignore", "ignore", "pipe"] }), hall = { active: 1, "room-size": 0.62, damp: 0.3, width: 0.8, level: 0.4 };
  try {
    writeFileSync(join(work, "score.mid"), midiFile());
    run("fluidsynth", "-ni", "-g", "0.8", "-r", "48000", "-C", "0", ...Object.entries(hall).flatMap(([name, value]) => ["-o", `synth.reverb.${name}=${value}`]), "-o", "synth.polyphony=512", "-T", "wav", "-O", "float", "-F", join(work, "all.wav"), font, join(work, "score.mid"));
    // a little louder, with nothing above -1.5 dB, and an end
    const tags = { title: "Shchedryk (Carol of the Bells)", artist: "See Your Slop", composer: "Mykola Leontovych (1877-1921)", date: "2026", comment: "Recorded for https://misterclarity.github.io/see-your-slop/ - PolyForm Noncommercial 1.0.0" };
    run("ffmpeg", "-y", "-nostdin", "-i", join(work, "all.wav"), "-af", `volume=1.2dB,alimiter=limit=0.84:attack=4:release=60:level=false,afade=t=out:st=${LENGTH - 2.2}:d=1.5:curve=qsin,atrim=0:${LENGTH}`, "-ar", "48000", ...Object.entries(tags).flatMap(([name, value]) => ["-metadata", `${name}=${value}`]), ...(out.endsWith(".mp3") ? ["-c:a", "libmp3lame", "-q:a", "3", "-id3v2_version", "3"] : ["-c:a", "pcm_s16le"]), out);
  } finally { rmSync(work, { recursive: true, force: true }); }
}
// What the page reads from a sound file: the same as when somebody opens it there.
async function reading(file) {
  const bytes = execFileSync("ffmpeg", ["-v", "error", "-nostdin", "-i", file, "-f", "f32le", "-ar", String(TAPE_RATE), "-ac", "2", "-"], { maxBuffer: 1 << 28 }), both = new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)), length = both.length / 2;
  const sides = [0, 1].map((side) => Float32Array.from({ length }, (_, i) => both[i * 2 + side])), tape = await tapeOf({ length, numberOfChannels: 2, getChannelData: (side) => sides[side] });
  return readMusic(await halved(tape));
}
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop()) && process.argv[2]) {
  const out = process.argv[2];
  record(out, process.argv[3]);
  if (out.endsWith(".mp3")) {
    const { slices, beats } = await reading(out);
    writeFileSync(out.replace(/\.mp3$/, ".js"), `// What the page reads from shchedryk.mp3, which lies beside it. Made by tools/shchedryk.mjs together with that; not written by hand.

/** Its notes, chords and beat, as in the link of a flat drawing (packSound in sound.js). */
export const READ = ${JSON.stringify(packSound(slices))};
/** When its beats fall, in thousandths of a second. */
export const BEATS = ${JSON.stringify(beats.map((t) => Math.round(t * 1000)))};
`);
  }
}
