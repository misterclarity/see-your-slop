// Sound to draw: made-up tones, noise and pauses are read into the right notes,
// and the drawing puts each thing about the sound where the reading guide says.
// Run from the repository root.
import { ALPHABET, letterRows, glyphGrid } from '../site/pattern.js';
import { SIGNS } from '../site/inside.js';
import { SoundReader, readSound, drawSound, phrasesOf, eventsOf, levelsOf, medallion, saySlice, noteName, noteLetter, noteColours,
  SLICE, LOW_NOTE, HIGH_NOTE, PHRASE_GAP, NOISE_SIGNS, MAX_SLICES } from '../site/sound.js';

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
const brief = (slices) => { const levels = levelsOf(slices); return slices.map((s, i) => (s.kind === 'note' ? `${noteName(s.note)}${'qsSL'[levels[i]]}` : s.kind === 'noise' ? `${NOISE_SIGNS[s.sign]}${'qsSL'[levels[i]]}` : '.')).join(' '); };
const hzOf = (midi) => 440 * 2 ** ((midi - 69) / 12);

// ---- names, tiles and colours
check(noteName(69) === 'A4' && noteName(60) === 'C4' && noteName(36) === 'C2' && noteName(98) === 'D7' && noteName(61) === 'C♯4', 'note names');
check(LOW_NOTE === 36 && HIGH_NOTE === 98 && noteLetter(36) === 'a' && noteLetter(98) === '_' && noteLetter(57) === 'v' && noteLetter(20) === 'a' && noteLetter(120) === '_', 'each note has the tile of a letter, low to high');
check(new Set(Array.from({ length: 63 }, (_, k) => letterRows(noteLetter(36 + k)).join(''))).size === 63, 'two notes share a tile');
{
  const twelve = Array.from({ length: 12 }, (_, k) => noteColours(60 + k));
  check(new Set(twelve.map(([a, b]) => `${a},${b}`)).size === 12, 'the twelve note names have twelve different pairs of colours', twelve);
  check(twelve.every((c) => new Set(c).size === 3 && c.every((ink) => [2, 3, 4, 5].includes(ink))), 'a note has three different inks');
  check(String(noteColours(57)) === String(noteColours(69)) && String(noteColours(57)) === String(noteColours(33)) && String(noteColours(57)) !== String(noteColours(58)), 'a note has the same colours in every octave');
}

// ---- notes
check(brief(readSound(tone(220, 1), RATE)) === Array(8).fill('A3L').join(' '), 'a second of A3 is eight slices of A3', brief(readSound(tone(220, 1), RATE)));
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
  check(notes.length === 8 && notes.every((n, i) => !i || n > notes[i - 1]) && notes[0] >= 55 && notes[7] <= 68, 'a rising glide climbs note by note', notes);
}

// ---- loudness: kept in decibels by the reader, and judged against the sound itself when it is drawn
{
  const steps = readSound(join(tone(330, 0.5, 0.5), tone(330, 0.5, 0.25), tone(330, 0.5, 0.125), tone(330, 0.5, 0.03)), RATE);
  check(brief(steps) === 'E4L E4L E4L E4L E4S E4S E4S E4S E4s E4s E4s E4s E4q E4q E4q E4q', 'loud, strong, soft, quiet', brief(steps));
  check(Math.abs(steps[0].db - 20 * Math.log10(0.5 / Math.SQRT2)) < 0.5 && Math.abs(steps[0].db - steps[5].db - 6.02) < 0.5, 'a slice keeps its loudness in decibels', [steps[0].db, steps[5].db]);
  // the same sound through a microphone ten times fainter gives the same picture
  const faint = readSound(join(quiet(0.25), tone(330, 0.5, 0.05), tone(330, 0.5, 0.025), tone(330, 0.5, 0.0125), tone(330, 0.5, 0.003)), RATE);
  check(brief(faint) === '. . E4L E4L E4L E4L E4S E4S E4S E4S E4s E4s E4s E4s E4q E4q E4q E4q', 'a faint microphone gives the same loudness as a strong one', brief(faint));
  const db = (list) => levelsOf(list.map((v, index) => (v === null ? { kind: 'quiet', index } : { kind: 'note', note: 60, hz: 261.6, bright: 0, db: v, index })));
  check(String(db([-20, -22, -27, -33, -50, null])) === '3,3,2,1,0,-1', 'the steps are 3, 8 and 14 decibels under the loudest', db([-20, -22, -27, -33, -50, null]));
  check(String(db([-20, -20, -20, -20, -20, -20, -20, -20, -20, -2])) === '3,3,3,3,3,3,3,3,3,3' && String(db([-30, -30, -30, -30, -30, -30, -30, -30, -30, -30, -30, -30, -30, -30, -30, -30, -30, -30, -30, -5]))[0] === '3',
    'one loud bang among twenty slices does not make all the rest quiet');
  check(levelsOf([]).length === 0, 'no slices, no levels');
}

// ---- brightness
{
  const bright = (samples) => readSound(samples, RATE).map((s) => s.bright).join('');
  check(bright(tone(220, 0.5)) === '0000' && bright(tone(1000, 0.5)) === '1111' && bright(tone(2000, 0.5)) === '2222', 'a plain tone is dark when low and bright when high', [bright(tone(220, 0.5)), bright(tone(1000, 0.5)), bright(tone(2000, 0.5))]);
  check(bright(tone(220, 0.5, 0.3, [1, 0.6, 0.3])) === '0000' && bright(tone(220, 0.5, 0.3, [1, 1, 1, 1, 1, 1, 1])) === '1111' && bright(tone(220, 0.5, 0.3, [0.3, 0.3, 0.5, 0.5, 1, 1, 1, 1, 1, 1, 1, 1])) === '2222',
    'the same note is brighter the stronger its overtones', [bright(tone(220, 0.5, 0.3, [1, 0.6, 0.3])), bright(tone(220, 0.5, 0.3, [1, 1, 1, 1, 1, 1, 1])), bright(tone(220, 0.5, 0.3, [0.3, 0.3, 0.5, 0.5, 1, 1, 1, 1, 1, 1, 1, 1]))]);
}

// ---- noise and silence
check(brief(readSound(noise(150, 0.5), RATE)) === '=L =L =L =L' && brief(readSound(noise(1000, 0.5), RATE)) === '*L *L *L *L' && brief(readSound(noise(6000, 0.5), RATE)) === '#L #L #L #L',
  'noise is a rumble, a noise or a hiss', [150, 1000, 6000].map((hz) => brief(readSound(noise(hz, 0.5), RATE))));
check(brief(readSound(quiet(1), RATE)) === Array(8).fill('.').join(' '), 'silence is silence');
{
  // a room is never silent: what is no more than 10 decibels above its hum counts as silence
  const hum = (secs) => Float32Array.from({ length: Math.round(secs * RATE) }, () => 0.0022 * random());       // about 58 decibels below full scale
  const mix = (a, b) => a.map((v, i) => v + b[i]);
  check(brief(readSound(join(hum(0.5), mix(hum(0.25), tone(220, 0.25, 0.004)), hum(0.25)), RATE)) === '. . . . . . . .', 'a sound too faint to tell from the room is silence', brief(readSound(join(hum(0.5), mix(hum(0.25), tone(220, 0.25, 0.004)), hum(0.25)), RATE)));
  check(brief(readSound(join(hum(0.5), mix(hum(0.25), tone(220, 0.25, 0.03)), hum(0.25)), RATE)) === '. . . . A3L A3L . .', 'a sound well above the room is heard', brief(readSound(join(hum(0.5), mix(hum(0.25), tone(220, 0.25, 0.03)), hum(0.25)), RATE)));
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
  check([...counts].every((n) => n === 4 || n === 5) && counts.has(4), 'half a second of a note is four slices, five where it lies just so', [...counts]);
  for (let ms = 0; ms < 250; ms += 3) {
    const clap = quiet(1); const at = Math.round((0.4 + ms / 1000) * RATE);
    for (let i = 0; i < 0.025 * RATE; i++) clap[at + i] = 0.4 * random();
    const got = readSound(clap, RATE), noises = got.filter((s) => s.kind === 'noise').length;
    if (noises !== 1) lost++;
    if (got.some((s) => s.kind === 'note')) sung++;
  }
  check(lost === 0 && sung === 0, 'a clap of 25 thousandths of a second is one noise wherever it falls', [lost, sung]);
  const blip = readSound(join(quiet(0.3), tone(440, 0.04), quiet(0.3)), RATE);
  check(brief(blip) === '. . A4L . .', 'a very short note is still heard', brief(blip));
}

// ---- the same whatever the size of the pieces the sound arrives in, as from a microphone
for (const size of [128, 1000, 2048, 5000]) {
  const reader = new SoundReader(RATE), got = [];
  for (let at = 0; at < song.length; at += size) got.push(...reader.push(song.subarray(at, at + size)));
  got.push(...reader.finish());
  check(JSON.stringify(got) === JSON.stringify(slices), `pieces of ${size} samples give the same slices`, brief(got));
}
check(readSound(tone(220, 3), RATE, 10).length === 10 && MAX_SLICES * SLICE === 120, 'reading stops at the limit');

// ---- phrases and what happens in them
check(JSON.stringify(phrasesOf(slices)) === '[{"from":0,"to":10},{"from":18,"to":24}]' && PHRASE_GAP === 6, 'a pause of three quarters of a second ends a phrase', phrasesOf(slices));
check(phrasesOf(readSound(quiet(1), RATE)).length === 0, 'silence has no phrases');
check(JSON.stringify(eventsOf(slices, { from: 0, to: 10 }).map((e) => [e.kind, e.at, e.n, e.note])) === '[["note",0,4,57],["quiet",4,2,null],["note",6,4,64]]'.replace(/null/g, 'null')
  || JSON.stringify(eventsOf(slices, { from: 0, to: 10 }).map((e) => [e.kind, e.at, e.n])) === '[["note",0,4],["quiet",4,2],["note",6,4]]', 'a held note, a silence and a noise that goes on are each one thing', eventsOf(slices, { from: 0, to: 10 }));
check(JSON.stringify(eventsOf(slices, { from: 18, to: 24 }).map((e) => [e.kind, e.at, e.n, e.kind === 'note' ? e.note : e.sign])) === '[["note",18,4,69],["noise",22,2,2]]', 'a note and the hiss after it', eventsOf(slices, { from: 18, to: 24 }));

// ---- a medallion: the middle is the note, the ring the loudness, the points the brightness
const inked = (rows, keep) => { let n = 0; rows.forEach((r, y) => r.forEach((ink, x) => { if (ink && keep(Math.max(Math.abs(x - 4), Math.abs(y - 4)), ink, x, y)) n++; })); return n; };
{
  const note = { kind: 'note', note: 57, hz: 220, db: -20, bright: 0, index: 0 }, [main, second, third] = noteColours(57), tile = letterRows('v');
  for (let level = 0; level < 4; level++) for (let bright = 0; bright < 3; bright++) {
    const m = medallion({ ...note, bright }, level);
    let middle = true;
    for (let y = 0; y < 5; y++) for (let x = 0; x < 5; x++) { const d = Math.max(Math.abs(x - 2), Math.abs(y - 2)); if (m[y + 2][x + 2] !== (tile[y][x] === '.' ? 0 : [third, second, main][d])) middle = false; }
    check(m.length === 9 && m.every((r) => r.length === 9) && middle, `medallion ${level}/${bright}: the middle is the tile of the note, in its colours from the outside in`);
    check(inked(m, (d) => d === 3) === [0, 4, 12, 24][level] && inked(m, (d, ink) => d === 3 && ink !== second) === 0, `medallion ${level}/${bright}: the ring grows with the loudness`, inked(m, (d) => d === 3));
    check(inked(m, (d) => d === 4) === [0, 4, 8][bright] && inked(m, (d, ink) => d === 4 && ink !== main) === 0, `medallion ${level}/${bright}: the points grow with the brightness`, inked(m, (d) => d === 4));
    // it looks the same turned and mirrored
    check(m.every((r, y) => r.every((ink, x) => ink === m[x][y] && ink === m[8 - y][x] && ink === m[y][8 - x])), `medallion ${level}/${bright}: the same turned and mirrored`);
  }
  for (let sign = 0; sign < 3; sign++) {
    const m = medallion({ kind: 'noise', sign, db: -20, index: 0 }, 3), picture = SIGNS[NOISE_SIGNS[sign]];
    check(m.every((r) => r.every((ink) => ink === 0 || ink === 1)) && picture.every((line, y) => [...line].every((c, x) => (m[y + 2][x + 2] === 1) === (c !== '.'))) && inked(m, (d) => d === 4) === 0 && inked(m, (d) => d === 3) === 24,
      `a noise has a black middle, the picture of its sign, a ring and no points (${NOISE_SIGNS[sign]})`);
  }
}

// ---- the drawing
for (const width of [40, 60, 80, 120]) {
  const p = drawSound(slices, { width }), levels = levelsOf(slices);
  const sounds = p.boxes.filter((b) => b.glyph === 'sound'), stars = p.boxes.filter((b) => b.glyph === 'phrase' && !b.band), bands = p.boxes.filter((b) => b.band);
  check(p.w === width && p.cells.length === p.w * p.h && JSON.stringify(p.stats) === JSON.stringify({ slices: 28, phrases: 2, notes: 3, noises: 1, lowest: 57, highest: 69 }), `${width}: size and counts`, p.stats);
  check(String(p.levels) === String(levels), `${width}: the drawing says how loud each slice was`);
  check(sounds.length === 14 && sounds.every((b) => slices[b.at].kind !== 'quiet') && new Set(sounds.map((b) => b.at)).size === 14, `${width}: one box for every slice with sound in it`, sounds.length);
  const firsts = sounds.filter((b) => b.w === 9), beads = sounds.filter((b) => b.w === 3);
  check(firsts.length === 4 && String(firsts.map((b) => b.at)) === '0,6,18,22' && beads.length === 10, `${width}: a medallion where each sound starts, a bead for each slice it goes on`, firsts.map((b) => b.at));
  check(p.boxes.every((b) => b.x >= 1 && b.y >= 1 && b.x + b.w <= width - 1 && b.y + b.h <= p.h) && sounds.every((b) => b.x >= 4 && b.x + b.w <= width - 4), `${width}: everything lies inside its frame`);
  for (const b of firsts) {
    const want = medallion(slices[b.at], levels[b.at]);
    check(want.every((r, dy) => r.every((ink, dx) => p.cells[(b.y + dy) * p.w + b.x + dx] === ink)), `${width}: the medallion of slice ${b.at} is drawn as it should be`);
  }
  for (const b of beads) {
    let n = 0, ink = 0;
    for (let dy = 0; dy < b.h; dy++) for (let dx = 0; dx < b.w; dx++) { const c = p.cells[(b.y + dy) * p.w + b.x + dx]; if (c) { n++; ink = c; } }
    const s = slices[b.at];
    check(n === [1, 5, 8, 9][levels[b.at]] && ink === (s.kind === 'note' ? noteColours(s.note)[0] : 1), `${width}: the bead of slice ${b.at} has the size of its loudness and the colour of its sound`, [n, ink]);
  }
  check(stars.length === 2 && bands.length === 2 && stars.every((b, i) => b.at === -1 - i && b.w === 9 && bands[i].at === b.at && bands[i].from === b.from), `${width}: each phrase has a star and a frame`);
  stars.forEach((b, i) => {
    const key = noteColours([57, 69][i]), star = glyphGrid('fn', key);
    let same = true;
    for (let dy = 0; dy < 9; dy++) for (let dx = 0; dx < 9; dx++) if (p.cells[(b.y + dy) * p.w + b.x + dx] !== star.cells[(dy + 1) * 11 + dx + 1]) same = false;
    const band = bands[i], at = (x, y) => p.cells[y * p.w + x];
    check(same, `${width}: the star of phrase ${i + 1} is in the colours of the note heard most`);
    check(at(band.x, band.y) === 1 && at(band.x + band.w - 1, band.y + band.h - 1) === 1 && at(band.x + 7, band.y) === 1 && at(band.x, band.y + 5) === 1, `${width}: phrase ${i + 1} has a black frame`);
    check(at(band.x + 1, band.y + 1) === key[0] && at(band.x + 10, band.y + 1) === key[0] && at(band.x + 1, band.y + 2) === key[1] && at(band.x + 2, band.y + 2) === 0, `${width}: its rail is in those colours, dotted for two notes or fewer`);
  });
}
{
  // the rail grows teeth with the number of different notes: dotted to 2, small teeth to 7, large beyond
  const phrase = (count) => drawSound(readSound(join(...Array.from({ length: count }, (_, k) => tone(hzOf(60 + k), 0.125))), RATE), { width: 120 });
  const teeth = (p) => { let rows = 0; while (p.cells[(2 + rows) * p.w + 3] || p.cells[(2 + rows) * p.w + 4] || p.cells[(2 + rows) * p.w + 5]) rows++; return rows; };
  check(teeth(phrase(2)) === 2 && teeth(phrase(3)) === 3 && teeth(phrase(7)) === 3 && teeth(phrase(8)) === 4, 'the rail grows teeth with the number of different notes', [2, 3, 7, 8].map((n) => teeth(phrase(n))));
}
{
  // the line of the tune: highest note on its top row, lowest on its bottom row, joined where the note changes
  const p = drawSound(readSound(join(tone(hzOf(60), 0.25), tone(hzOf(64), 0.25), tone(hzOf(67), 0.25), tone(hzOf(60), 0.125)), RATE), { width: 120 });
  const medals = p.boxes.filter((b) => b.glyph === 'sound' && b.w === 9), rowOf = (b) => { for (let r = 0; r < 5; r++) if (p.cells[(b.y + 10 + r) * p.w + b.x + 4]) return r; return -1; };
  check(String(medals.map(rowOf)) === '4,2,0,4', 'the line under the notes rises and falls with them', medals.map(rowOf));
  const second = medals[1], join2 = [0, 1, 2, 3, 4].map((r) => (p.cells[(second.y + 10 + r) * p.w + second.x] ? 1 : 0)).join('');
  check(join2 === '00111', 'where the note changes the line steps from one height to the other', join2);
  check(p.cells[(second.y + 12) * p.w + second.x + 4] === noteColours(64)[1], 'the line has the second colour of its note');
  const one = drawSound(readSound(tone(220, 0.5), RATE), { width: 80 }), only = one.boxes.find((b) => b.w === 9 && b.glyph === 'sound');
  check(one.cells[(only.y + 12) * one.w + only.x + 4] !== 0 && one.cells[(only.y + 10) * one.w + only.x + 4] === 0, 'a phrase of one note has its line in the middle');
}
{
  // beads sit a row higher when the note is sung sharp and a row lower when flat
  const sung = [220, 226, 214, 220].map((hz, index) => ({ kind: 'note', note: 57, hz, db: -20, bright: 0, index }));
  const p = drawSound(sung, { width: 120 }), beads = p.boxes.filter((b) => b.w === 3);
  const topOf = (b) => { for (let dy = 0; dy < b.h; dy++) for (let dx = 0; dx < 3; dx++) if (p.cells[(b.y + dy) * p.w + b.x + dx]) return dy; return -1; };
  check(String(beads.map((b) => b.at)) === '1,2,3' && String(beads.map(topOf)) === '0,2,1', 'a sharp bead sits higher, a flat one lower', [beads.map((b) => b.at), beads.map(topOf)]);
  // silence leaves a place empty for each eighth of a second
  const gap = [{ kind: 'note', note: 57, hz: 220, db: -20, bright: 0 }, { kind: 'note', note: 57, hz: 220, db: -20, bright: 0 }, { kind: 'quiet' }, { kind: 'quiet' }, { kind: 'noise', sign: 1, db: -20 }].map((one, index) => ({ ...one, index }));
  const g = drawSound(gap, { width: 120 }), [medal, bead, clap] = g.boxes.filter((b) => b.glyph === 'sound');
  check(bead.x - medal.x === 10 && clap.x - bead.x === 12, 'tiles keep time: a medallion, a bead, two empty places, the next medallion', [medal.x, bead.x, clap.x]);
  const empty = drawSound([], { width: 54 });
  check(empty.boxes.length === 0 && empty.w === 54 && empty.h >= 10 && empty.cells.every((c) => c === 0), 'no sound, an empty page');
  // a long held note runs on to the next line
  const long = drawSound(readSound(tone(220, 4), RATE), { width: 40 });
  check(long.boxes.filter((b) => b.glyph === 'sound').length === 32 && new Set(long.boxes.filter((b) => b.w === 3).map((b) => b.y)).size > 1, 'a long note carries on to the next line');
}
{
  const levels = levelsOf(slices);
  check(saySlice(slices[0], levels[0]).join(' | ') === 'The note A3 | About 220 Hz, loud, a dark sound. 0 seconds in.' && saySlice(slices[22], levels[22])[1] === 'A hiss, strong. 2.8 seconds in.' && saySlice(slices[5], -1)[0] === 'Silence',
    'a slice in words', [saySlice(slices[0], levels[0]), saySlice(slices[22], levels[22])]);
}

console.log(fails ? `sound: ${fails} FAILED` : 'sound: all passed');
process.exit(fails ? 1 : 0);
