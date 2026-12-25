// A made-up band, to test how songs are read and played: drums, a bass, chords and a line that leads, in a small room. Every
// note, beat and part of it is known. As a program it writes a song as a sound file:
//
//     node test/band.mjs song.wav 16 112        so many parts of four bars, at so many beats a minute
import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

/** Samples a second of what band() plays. */
export const RATE = 24000;
export const hz = (n) => 440 * 2 ** ((n - 69) / 12);
let seed = 5;
/** Noise from -1 to 1, the same each time. `from`: begin anew. */
export const random = (from) => { if (from !== undefined) seed = from; seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return seed / 0x40000000 - 1; };
const AM = [57, 60, 64], F = [53, 57, 60], C = [48, 52, 55], G = [55, 59, 62], DM = [50, 53, 57], E = [52, 56, 59];
export const VERSE = { chords: [AM, F, C, G], lead: [[69, 1], [72, 1], [76, 2], [77, 1], [76, 1], [72, 2], [79, 1.5], [76, 0.5], [72, 2], [74, 1], [71, 1], [67, 2]], loud: 0.8 };
export const CHORUS = { chords: [DM, E, AM, AM], lead: [[81, 2], [77, 1], [74, 1], [80, 2], [83, 2], [84, 3], [81, 1], [76, 4]], loud: 1.25 };

/**
 * `parts`: which come after one another, four bars each. Returns { samples, sides, beats, line, begins, seconds }: what is heard
 * in the middle of the room, and what on the left (the chords and the bass) and on the right (the line); when each beat
 * falls, each note of the line, and when another part begins.
 */
export function band(parts, { bpm = 112, drums = true, lead = 0.34, off = 0, tail = 0.3, head = 0 } = {}) {
  const beat = 60 / bpm, long = parts.length * 16 * beat, many = Math.round((head + long + tail) * RATE), sides = [new Float32Array(many), new Float32Array(many)], beats = [], line = [], begins = [];
  random(5);
  const put = (t, secs, f, right = 0.5) => { const a = Math.round((head + t) * RATE); for (let i = 0; i < secs * RATE && a + i < many; i++) { const v = f(i / RATE); sides[0][a + i] += v * 2 * (1 - right); sides[1][a + i] += v * 2 * right; } };
  const tone = (t, secs, note, v, right, fall = 1.3, count = 8) => { const w = 2 * Math.PI * hz(note + off); put(t, secs, (s) => { let x = 0; for (let k = 1; k <= count && k * hz(note) < 9000; k++) x += Math.sin(w * k * s) / k ** fall; return x * v * Math.min(1, s / 0.008, (secs - s) / 0.03) * (0.55 + 0.45 * Math.exp(-s / 0.25)); }, right); };
  const kick = (t) => { let p = 0; put(t, 0.2, (s) => { p += 2 * Math.PI * (48 + 130 * Math.exp(-s / 0.025)) / RATE; return Math.sin(p) * Math.exp(-s / 0.07) * 0.7; }); };
  const snare = (t) => put(t, 0.16, (s) => (random() * 0.36 + Math.sin(2 * Math.PI * 190 * s) * 0.2) * Math.exp(-s / 0.05)), hat = (t) => { let a = 0; put(t, 0.05, (s) => { const x = random(), y = x - a; a = x; return y * 0.09 * Math.exp(-s / 0.012); }); };
  parts.forEach((part, n) => {
    const start = n * 16 * beat;
    if (part !== parts[n - 1]) begins.push(head + start);
    for (let b = 0; b < 16; b++) {
      const t = start + b * beat, chord = part.chords ? part.chords[b >> 2] : null;
      beats.push(head + t);
      if (drums) { if (b % 2) snare(t); else kick(t); hat(t); hat(t + beat / 2); }
      if (chord) { tone(t, beat * 0.92, chord[0] - 12, 0.16 * part.loud, 0.3); if (b % 4 === 0) for (const m of chord) tone(t, beat * 3.95, m, 0.075 * part.loud, 0.2, 1.6); }
    }
    let t = start;
    for (const [note, n] of part.lead || []) { tone(t, n * beat * 0.97, note, lead * part.loud, 0.8, 1.1); line.push({ from: head + t, to: head + t + n * beat * 0.97, note }); t += n * beat; }
  });
  const room = (dry) => { const wet = Float32Array.from(dry); for (const [later, v] of [[0.017, 0.25], [0.037, 0.18]]) { const k = Math.round(later * RATE); for (let i = k; i < many; i++) wet[i] += dry[i - k] * v; } return wet.map((v) => Math.max(-1, Math.min(1, v * 0.42)) + random() * 1e-4); };
  const [left, right] = sides.map(room);
  return { samples: left.map((v, i) => (v + right[i]) / 2), sides: [left, right], beats, line, begins, seconds: head + long };
}

/** Two channels as a WAV of 48,000 samples a second. */
export function wavOfSides([left, right]) {
  const n = left.length * 2, data = Buffer.alloc(44 + n * 4), at = (a, i) => (i % 2 ? (a[i >> 1] + (a[(i >> 1) + 1] || 0)) / 2 : a[i >> 1]);
  data.write("RIFF", 0); data.writeUInt32LE(36 + n * 4, 4); data.write("WAVEfmt ", 8); data.writeUInt32LE(16, 16); data.writeUInt16LE(1, 20); data.writeUInt16LE(2, 22); data.writeUInt32LE(RATE * 2, 24); data.writeUInt32LE(RATE * 8, 28); data.writeUInt16LE(4, 32); data.writeUInt16LE(16, 34); data.write("data", 36); data.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) { data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, at(left, i))) * 32767), 44 + i * 4); data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, at(right, i))) * 32767), 46 + i * 4); }
  return data;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , file, many = "4", bpm = "112"] = process.argv, song = band(Array.from({ length: +many }, (_, k) => (k % 4 < 2 ? VERSE : CHORUS)), { bpm: +bpm });
  writeFileSync(file, wavOfSides(song.sides));
  console.log(JSON.stringify({ seconds: song.seconds, beats: song.beats, begins: song.begins, line: song.line }));
}
