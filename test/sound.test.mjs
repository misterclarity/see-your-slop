// Sound to draw: made-up tones, noise and pauses are read into the right notes,
// and the drawing uses the tiles, colours and lines it says it does.
// Run from the repository root.
import { ALPHABET, letterRows } from '../site/pattern.js';
import { SIGNS } from '../site/inside.js';
import { SoundReader, readSound, drawSound, phrasesOf, saySlice, noteName, noteLetter,
  SLICE, LOW_NOTE, HIGH_NOTE, PHRASE_GAP, LEVEL_INKS, NOISE_SIGNS, MAX_SLICES } from '../site/sound.js';

let fails = 0;
const check = (ok, what, got) => { if (!ok) { fails++; console.log('FAIL', what, got === undefined ? '' : `\n   got ${JSON.stringify(got)}`); } };

// ---- made-up sound, 48,000 samples a second unless said otherwise
const RATE = 48000;
const tone = (hz, secs, amp = 0.3, harmonics = [1], rate = RATE) => {
  const out = new Float32Array(Math.round(secs * rate)), total = harmonics.reduce((s, a) => s + a, 0);
  for (let i = 0; i < out.length; i++) { let v = 0; harmonics.forEach((a, k) => { v += a * Math.sin(2 * Math.PI * hz * (k + 1) * i / rate); }); out[i] = amp * v / total; }
  return out;
};
let seed = 7;
const random = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff * 2 - 1; };
// noise through a filter that keeps what lies around `hz`
const noise = (hz, secs, amp = 0.3) => {
  const w = 2 * Math.PI * hz / RATE, alpha = Math.sin(w) / 2.4, a0 = 1 + alpha, b0 = alpha / a0, a1 = -2 * Math.cos(w) / a0, a2 = (1 - alpha) / a0;
  const out = new Float32Array(Math.round(secs * RATE)); let x1 = 0, x2 = 0, y1 = 0, y2 = 0, peak = 0;
  for (let i = 0; i < out.length; i++) { const x = random(), y = b0 * x - b0 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = x; y2 = y1; y1 = y; out[i] = y; peak = Math.max(peak, Math.abs(y)); }
  return out.map((v) => v / peak * amp);
};
const quiet = (secs) => new Float32Array(Math.round(secs * RATE));
const join = (...parts) => { const out = new Float32Array(parts.reduce((s, p) => s + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out; };
// a slice in short: the note or the noise sign, then q s S L for quiet, soft, strong, loud; a dot for silence
const brief = (slices) => slices.map((s) => (s.kind === 'note' ? `${noteName(s.note)}${'qsSL'[s.level]}` : s.kind === 'noise' ? `${NOISE_SIGNS[s.sign]}${'qsSL'[s.level]}` : '.')).join(' ');
const hzOf = (midi) => 440 * 2 ** ((midi - 69) / 12);

// ---- names and tiles
check(noteName(69) === 'A4' && noteName(60) === 'C4' && noteName(36) === 'C2' && noteName(98) === 'D7' && noteName(61) === 'C♯4', 'note names');
check(LOW_NOTE === 36 && HIGH_NOTE === 98 && noteLetter(36) === 'a' && noteLetter(98) === '_' && noteLetter(57) === 'v' && noteLetter(20) === 'a' && noteLetter(120) === '_', 'each note has the tile of a letter, low to high');
check(new Set(Array.from({ length: 63 }, (_, k) => letterRows(noteLetter(36 + k)).join(''))).size === 63, 'two notes share a tile');

// ---- notes
check(brief(readSound(tone(220, 1), RATE)) === Array(8).fill('A3L').join(' '), 'a second of A3 is eight tiles of A3', brief(readSound(tone(220, 1), RATE)));
check(brief(readSound(tone(220, 1, 0.3, [1, 0.8, 0.6, 0.5, 0.3, 0.2]), RATE)) === Array(8).fill('A3L').join(' '), 'a voice-like tone, rich in overtones, keeps its note');
check(brief(readSound(tone(110, 1, 0.3, [0.2, 1, 0.8, 0.6]), RATE)) === Array(8).fill('A2L').join(' '), 'a tone whose lowest part is weak keeps its note', brief(readSound(tone(110, 1, 0.3, [0.2, 1, 0.8, 0.6]), RATE)));
check(brief(readSound(tone(220, 1, 0.3, [1], 44100), 44100)) === Array(8).fill('A3L').join(' '), 'the same at 44,100 samples a second');
{
  // every note of the alphabet, a quarter second each
  const wrong = [];
  for (let midi = LOW_NOTE; midi <= HIGH_NOTE; midi++) {
    const got = readSound(tone(hzOf(midi), 0.25), RATE);
    if (got.length !== 2 || got.some((s) => s.kind !== 'note' || s.note !== midi)) wrong.push([noteName(midi), brief(got)]);
  }
  check(wrong.length === 0, 'each of the 63 notes is read as itself', wrong);
  const scale = [60, 62, 64, 65, 67, 69, 71, 72];
  check(brief(readSound(join(...scale.map((m) => tone(hzOf(m), 0.25))), RATE)) === scale.map((m) => `${noteName(m)}L ${noteName(m)}L`).join(' '), 'a scale');
  const glide = new Float32Array(RATE); let phase = 0;
  for (let i = 0; i < glide.length; i++) { phase += 2 * Math.PI * (200 + 200 * i / glide.length) / RATE; glide[i] = 0.3 * Math.sin(phase); }
  const notes = readSound(glide, RATE).map((s) => s.note);
  check(notes.length === 8 && notes.every((n, i) => !i || n > notes[i - 1]) && notes[0] >= 55 && notes[7] <= 68, 'a rising glide climbs tile by tile', notes);
}

// ---- loudness, judged against the loudest so far
check(brief(readSound(join(tone(330, 0.5, 0.5), tone(330, 0.5, 0.2), tone(330, 0.5, 0.08), tone(330, 0.5, 0.02)), RATE)) === 'E4L E4L E4L E4L E4S E4S E4S E4S E4s E4s E4s E4s E4q E4q E4q E4q',
  'loud, strong, soft, quiet', brief(readSound(join(tone(330, 0.5, 0.5), tone(330, 0.5, 0.2), tone(330, 0.5, 0.08), tone(330, 0.5, 0.02)), RATE)));

// ---- noise and silence
check(brief(readSound(noise(150, 0.5), RATE)) === '=L =L =L =L' && brief(readSound(noise(1000, 0.5), RATE)) === '*L *L *L *L' && brief(readSound(noise(6000, 0.5), RATE)) === '#L #L #L #L',
  'noise is a rumble, a noise or a hiss', [150, 1000, 6000].map((hz) => brief(readSound(noise(hz, 0.5), RATE))));
check(brief(readSound(quiet(1), RATE)) === Array(8).fill('.').join(' '), 'silence is silence');
{
  // a room is never silent: what is no more than 10 decibels above its hum counts as silence
  const hum = (secs) => Float32Array.from({ length: Math.round(secs * RATE) }, () => 0.0022 * random());       // about 58 decibels below full scale
  const mix = (a, b) => a.map((v, i) => v + b[i]);
  check(brief(readSound(join(hum(0.5), mix(hum(0.25), tone(220, 0.25, 0.004)), hum(0.25)), RATE)) === '. . . . . . . .', 'a sound too faint to tell from the room is silence', brief(readSound(join(hum(0.5), mix(hum(0.25), tone(220, 0.25, 0.004)), hum(0.25)), RATE)));
  check(brief(readSound(join(hum(0.5), mix(hum(0.25), tone(220, 0.25, 0.03)), hum(0.25)), RATE)) === '. . . . A3S A3S . .', 'a sound well above the room is heard', brief(readSound(join(hum(0.5), mix(hum(0.25), tone(220, 0.25, 0.03)), hum(0.25)), RATE)));
}
const song = join(tone(220, 0.5), quiet(0.25), tone(330, 0.5), quiet(1), tone(440, 0.5), noise(6000, 0.25), quiet(0.5));
const slices = readSound(song, RATE);
check(brief(slices) === 'A3L A3L A3L A3L . . E4L E4L E4L E4L . . . . . . . . A4L A4L A4L A4L #S #S . . . .', 'notes, pauses and a hiss, each in its place', brief(slices));
check(slices.every((s, i) => s.index === i), 'slices are numbered');

// ---- wherever a sound falls on the eighths of a second
{
  let edges = 0, counts = new Set(), lost = 0, sung = 0;
  for (const hz of [82.41, 220, 1000]) {
    for (let ms = 0; ms < 125; ms += 4) {
      const got = readSound(join(quiet(0.25 + ms / 1000), tone(hz, 0.5, 0.3, [1, 0.5, 0.3]), quiet(0.5)), RATE);
      if (got.some((s) => s.kind === 'noise')) edges++;
      counts.add(got.filter((s) => s.kind === 'note').length);
    }
  }
  check(edges === 0, 'the start and end of a note are never drawn as noise', edges);
  check([...counts].every((n) => n === 4 || n === 5) && counts.has(4), 'half a second of a note is four tiles, five where it lies just so', [...counts]);
  for (let ms = 0; ms < 250; ms += 3) {
    const clap = quiet(1); const at = Math.round((0.4 + ms / 1000) * RATE);
    for (let i = 0; i < 0.025 * RATE; i++) clap[at + i] = 0.4 * random();
    const got = readSound(clap, RATE), noises = got.filter((s) => s.kind === 'noise').length;
    if (noises !== 1) lost++;
    if (got.some((s) => s.kind === 'note')) sung++;
  }
  check(lost === 0 && sung === 0, 'a clap of 25 thousandths of a second is one noise tile wherever it falls', [lost, sung]);
  const blip = readSound(join(quiet(0.3), tone(440, 0.04), quiet(0.3)), RATE);
  check(brief(blip) === '. . A4L . .', 'a very short note still gets its tile', brief(blip));
}

// ---- the same whatever the size of the pieces the sound arrives in, as from a microphone
for (const size of [128, 1000, 2048, 5000]) {
  const reader = new SoundReader(RATE), got = [];
  for (let at = 0; at < song.length; at += size) got.push(...reader.push(song.subarray(at, at + size)));
  got.push(...reader.finish());
  check(brief(got) === brief(slices), `pieces of ${size} samples give the same slices`, brief(got));
}
check(readSound(tone(220, 3), RATE, 10).length === 10 && MAX_SLICES * SLICE === 120, 'reading stops at the limit');

// ---- phrases
check(JSON.stringify(phrasesOf(slices)) === '[{"from":0,"to":10},{"from":18,"to":24}]' && PHRASE_GAP === 6, 'a pause of three quarters of a second ends a phrase', phrasesOf(slices));
check(phrasesOf(readSound(quiet(1), RATE)).length === 0, 'silence has no phrases');

// ---- the drawing
for (const width of [40, 54, 80, 120]) {
  const p = drawSound(slices, { width });
  const tiles = p.boxes.filter((b) => !b.band), bands = p.boxes.filter((b) => b.band);
  check(p.w === width && p.cells.length === p.w * p.h && JSON.stringify(p.stats) === JSON.stringify({ slices: 28, phrases: 2, notes: 12, noises: 2, lowest: 57, highest: 69 }), `${width}: size and counts`, p.stats);
  check(tiles.length === 14 && bands.length === 2 && tiles.every((b) => b.w === 5 && b.h === 5 && b.x >= 4 && b.x + 5 <= width - 3), `${width}: one box for every tile, inside its frame`, tiles.length);
  let wrong = 0;
  for (const b of tiles) {
    const s = slices[b.at], want = s.kind === 'note' ? letterRows(noteLetter(s.note)) : SIGNS[NOISE_SIGNS[s.sign]], ink = s.kind === 'note' ? LEVEL_INKS[s.level] : 1;
    for (let dy = 0; dy < 5; dy++) for (let dx = 0; dx < 5; dx++) if (p.cells[(b.y + dy) * p.w + b.x + dx] !== (want[dy][dx] === '.' ? 0 : ink)) wrong++;
    // the line under it: solid black for a note, dotted in the colour of its loudness for a noise
    const line = [0, 1, 2, 3, 4].map((dx) => p.cells[(b.y + 6) * p.w + b.x + dx]);
    if (s.kind === 'note' ? line.some((c) => c !== 1) : line.some((c, dx) => c !== ((b.x + dx) % 2 === 0 ? LEVEL_INKS[s.level] : 0))) wrong++;
  }
  check(wrong === 0, `${width}: each tile is the tile of its note or noise, in the colour of its loudness, over its line`, wrong);
  for (const band of bands) {
    const edge = (x, y) => p.cells[y * p.w + x];
    check(edge(band.x, band.y) === 1 && edge(band.x + band.w - 1, band.y + band.h - 1) === 1 && edge(band.x + 5, band.y) === 1 && edge(band.x, band.y + 3) === 1, `${width}: a phrase has a black frame`);
  }
}
{
  // a held note is joined by its line; a new note starts a new line; a silence leaves a place empty
  const p = drawSound(readSound(join(tone(220, 0.25), tone(330, 0.25), quiet(0.25), tone(330, 0.125)), RATE), { width: 80 });
  const [a1, a2, e1, e2, e3] = p.boxes.filter((b) => !b.band), under = (b, dx) => p.cells[(b.y + 6) * p.w + b.x + dx];
  check(under(a1, 5) === 1 && under(a2, 5) === 0 && under(e1, 5) === 1 && under(e2, 5) === 0, 'the line runs on while a note is held, and stops when it changes or ends', [under(a1, 5), under(a2, 5), under(e1, 5), under(e2, 5)]);
  check(e3.x - e2.x === 18 && a2.x - a1.x === 6, 'tiles keep time: two silent slices leave two places empty', [e2.x, e3.x]);
  const empty = drawSound([], { width: 54 });
  check(empty.boxes.length === 0 && empty.w === 54 && empty.h >= 10 && empty.cells.every((c) => c === 0), 'no sound, an empty page');
}
check(saySlice(slices[0]).join(' | ') === 'The note A3 | About 220 Hz, loud. Its tile is the one of the letter v. 0 seconds in.' && saySlice(slices[22])[1] === 'A hiss, strong. 2.8 seconds in.' && saySlice(slices[5])[0] === 'Silence',
  'a slice in words', [saySlice(slices[0]), saySlice(slices[22])]);

console.log(fails ? `sound: ${fails} FAILED` : 'sound: all passed');
process.exit(fails ? 1 : 0);
