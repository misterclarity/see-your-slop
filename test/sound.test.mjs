// Sound to draw: made-up tones, noise and pauses are read into the right notes,
// and the drawing puts each thing about the sound where the reading guide says.
// Run from the repository root.
import { ALPHABET, letterRows, glyphGrid } from '../site/pattern.js';
import { SIGNS } from '../site/inside.js';
import { SoundReader, readSound, drawSound, phrasesOf, eventsOf, levelsOf, medallion, saySlice, noteName, noteLetter, noteColours,
  SLICE, LOW_NOTE, HIGH_NOTE, PHRASE_GAP, NOISE_SIGNS, MAX_SLICES, LAYOUT, LAYOUTS } from '../site/sound.js';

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

// ---- layout: teeth all round, alignment, line spacing, space between phrases, margins
{
  // slices written out by hand: four phrases, with 4, 6, 1 and 8 different notes
  const N = (note, n = 1, cents = 0) => Array.from({ length: n }, () => ({ kind: 'note', note, hz: hzOf(note + cents / 100), db: -20, bright: 1 }));
  const Q = (n) => Array.from({ length: n }, () => ({ kind: 'quiet' })), X = (sign, n = 1) => Array.from({ length: n }, () => ({ kind: 'noise', sign, db: -22 }));
  const made = (...parts) => parts.flat().map((one, index) => ({ ...one, index }));
  const piece = made(N(57, 4), N(60, 2), N(62), N(64, 6), Q(2), N(62, 3), N(60, 3), N(57, 8), Q(8),
    N(50), N(52), N(55, 2), N(53), X(1), N(52, 2), N(48, 3), Q(1), N(55), N(57, 4), Q(9),
    X(2, 2), Q(2), X(1), Q(2), X(0, 4), N(69, 6), Q(8),
    N(60), N(61), N(62), N(63, 2), N(64), N(65), N(66, 3), N(67));
  const DEEP = [2, 2, 1, 3];                               // rows of teeth for 4, 6, 1 and 8 different notes
  const linesOf = (p, band) => {                           // the boxes of one phrase, line by line, left to right
    const by = new Map();
    for (const b of p.boxes) if (!b.band && b.y > band.y && b.y < band.y + band.h) { const ly = b.h === 9 ? b.y : b.y - 2; if (!by.has(ly)) by.set(ly, []); by.get(ly).push(b); }
    return [...by].sort((a, b) => a[0] - b[0]).map(([ly, list]) => ({ ly, list: list.sort((a, b) => a.x - b.x) }));
  };
  const order = (p) => p.boxes.filter((b) => b.band).flatMap((band) => linesOf(p, band).flatMap((l) => l.list.map((b) => b.at)));
  const drawnRight = (p) => p.boxes.every((b) => {
    if (b.glyph !== 'sound' || b.w !== 9) return true;
    const want = medallion(piece[b.at], p.levels[b.at]);
    return want.every((r, dy) => r.every((ink, dx) => p.cells[(b.y + dy) * p.w + b.x + dx] === ink));
  });

  check(JSON.stringify(LAYOUT) === JSON.stringify({ teeth: 'top', align: 'left', spacing: 1, between: 2, margin: 0 }) && Object.keys(LAYOUTS).every((k) => LAYOUTS[k][0] === LAYOUT[k]), 'the first value offered for each part of the layout is the one a drawing has when nothing is asked for');
  for (const width of [40, 60, 80, 120]) {
    const plain = drawSound(piece, { width }), same = drawSound(piece, { width, ...LAYOUT });
    check(String(plain.cells) === String(same.cells) && JSON.stringify(plain.boxes) === JSON.stringify(same.boxes), `${width}: nothing asked for is the layout of before`);
    const bands = plain.boxes.filter((b) => b.band), at = (p, x, y) => p.cells[y * p.w + x];
    check(bands.length === 4 && plain.stats.phrases === 4, `${width}: four phrases`, bands.length);

    // a line of the tune ends with its last piece
    {
      const last = linesOf(plain, bands[0])[0].list.at(-1);
      let past = 0;
      for (let r = 0; r < 5; r++) past += at(plain, last.x + last.w, linesOf(plain, bands[0])[0].ly + 10 + r) ? 1 : 0;
      check(piece[last.at].kind === 'note' && past === 0, `${width}: the line of the tune does not run past the last piece of a line`);
    }

    // ---- teeth all round
    {
      const p = drawSound(piece, { width, teeth: 'around' }), frames = p.boxes.filter((b) => b.band);
      check(String(order(p)) === String(order(drawSound(piece, { width: width + 6 }))), `${width}: with teeth all round the sounds are the same, in the same order, on lines six cells shorter`);
      check(p.boxes.every((b) => b.band || (b.x >= 7 && b.x + b.w <= width - 7)) && drawnRight(p), `${width}: teeth all round leave what is in the frame whole and clear of the teeth`);
      frames.forEach((f, i) => {
        const deep = DEEP[i], x0 = f.x, x1 = f.x + f.w - 1, y0 = f.y, y1 = f.y + f.h - 1, c = (x, y) => at(p, x, y);
        const key = c(x0 + 1, y0 + 1);
        let rail = true, mirrored = true, turned = true, clear = true, depthTop = 0, depthSide = 0;
        for (let x = x0 + 1; x < x1; x++) if (c(x, y0 + 1) !== key || c(x, y1 - 1) !== key) rail = false;
        for (let y = y0 + 1; y < y1; y++) if (c(x0 + 1, y) !== key || c(x1 - 1, y) !== key) rail = false;
        // the four sides are mirror images: left and right, top and bottom, and each corner about its diagonal
        for (let y = y0; y <= y1; y++) for (let d = 0; d <= 5; d++) if (c(x0 + d, y) !== c(x1 - d, y)) mirrored = false;
        for (let x = x0; x <= x1; x++) for (let d = 0; d <= deep + 1; d++) if (c(x, y0 + d) !== c(x, y1 - d)) mirrored = false;
        for (let a = 0; a <= 5; a++) for (let b = 0; b <= 5; b++) if (c(x0 + a, y0 + b) !== c(x0 + b, y0 + a)) turned = false;
        // how far the teeth reach in from the rail, along the top and down the left side
        const inkedRow = (y) => { for (let x = x0 + 8; x < x1 - 8; x++) if (c(x, y)) return true; return false; };
        const inkedColumn = (x) => { for (let y = y0 + 8; y < y1 - 8; y++) if (c(x, y)) return true; return false; };
        while (inkedRow(y0 + 2 + depthTop)) depthTop++;
        while (inkedColumn(x0 + 2 + depthSide)) depthSide++;
        // the column next to the teeth of the biggest rail stays empty on both sides
        for (let y = y0 + 1; y < y1; y++) if (c(x0 + 5, y) && y > y0 + 1 + deep && y < y1 - 1 - deep) clear = false;
        check(rail && key > 1, `${width}: phrase ${i + 1} has a rail in one colour along all four sides`);
        check(mirrored && turned, `${width}: phrase ${i + 1}: the four sides and the four corners of the rail match`);
        check(depthTop === deep && depthSide === deep, `${width}: phrase ${i + 1}: the teeth are as deep on every side as on top`, [depthTop, depthSide, deep]);
        check(clear, `${width}: phrase ${i + 1}: an empty column between the teeth and what is in the frame`);
        const lines = linesOf(p, f);
        check(lines[0].ly === y0 + 3 + deep && y1 === lines.at(-1).ly + 15 + deep + 2, `${width}: phrase ${i + 1}: the frame is as far from the last line as from the first`, [lines[0].ly - y0, y1 - lines.at(-1).ly]);
      });
    }

    // ---- alignment
    for (const teeth of LAYOUTS.teeth) for (const margin of [0, 3]) {
      const left = (teeth === 'around' ? 7 : 4) + margin, right = width - left, base = String(order(drawSound(piece, { width, teeth, margin })));
      for (const align of LAYOUTS.align) {
        const p = drawSound(piece, { width, teeth, margin, align }), leftOf = drawSound(piece, { width, teeth, margin }), what = `${width} ${teeth} ${margin} ${align}`;
        check(String(order(p)) === base && drawnRight(p), `${what}: the same sounds on the same lines, each drawn whole`);
        check(p.boxes.every((b) => b.band || (b.x >= left && b.x + b.w <= right)), `${what}: nothing leaves the margins`);
        let ok = true, kept = true, joined = true;
        p.boxes.filter((b) => b.band).forEach((band) => {
          const lines = linesOf(p, band);
          lines.forEach(({ ly, list }, n) => {
            const a = list[0].x - left, b = right - (list.at(-1).x + list.at(-1).w), last = n === lines.length - 1;
            if (align === 'right' && b !== 0) ok = false;
            if (align === 'centre' && Math.abs(a - b) > 1) ok = false;
            // justified: a line with a place between two sounds reaches both margins; the last line of a phrase is left as it was
            const between = list.some((one, i) => i && one.w === 9);
            if (align === 'justify' && !last && (a !== 0 || (between && b !== 0))) ok = false;
            if (align === 'justify' && last && String(list.map((one) => one.x)) !== String(linesOf(leftOf, leftOf.boxes.find((f) => f.band && f.at === band.at)).at(-1).list.map((one) => one.x))) ok = false;
            // a stretched line gives way between sounds only: a bead stays next to what it follows
            list.forEach((one, i) => { if (i && one.w === 3 && one.x !== list[i - 1].x + list[i - 1].w + 1) kept = false; });
            // the line of the tune has no hole where one note piece follows another
            list.forEach((one, i) => {
              const prev = list[i - 1];
              if (!prev || prev.glyph !== 'sound' || piece[prev.at].kind !== 'note' || piece[one.at].kind !== 'note' || one.at !== prev.at + 1) return;
              for (let x = prev.x; x < one.x; x++) { let ink = 0; for (let r = 0; r < 5; r++) ink += p.cells[(ly + 10 + r) * p.w + x] ? 1 : 0; if (!ink) joined = false; }
            });
          });
        });
        check(ok, `${what}: every line sits where the alignment says`);
        check(kept && joined, `${what}: beads stay with their medallion and the line of the tune is unbroken`);
      }
    }

    // ---- line spacing, space between phrases, margins
    for (const spacing of LAYOUTS.spacing) {
      const p = drawSound(piece, { width, spacing }), pitch = Math.round(17 * spacing);
      const ok = p.boxes.filter((b) => b.band).every((band) => { const lines = linesOf(p, band); return lines.every((l, n) => l.ly === lines[0].ly + n * pitch) && band.y + band.h - 1 === lines.at(-1).ly + 16; });
      check(ok && String(order(p)) === String(order(plain)), `${width}: line spacing ${spacing} puts lines ${pitch} rows apart and adds nothing under the last`);
    }
    for (const between of LAYOUTS.between) {
      const p = drawSound(piece, { width, between }), frames = p.boxes.filter((b) => b.band);
      check(frames.every((f, i) => !i || f.y - (frames[i - 1].y + frames[i - 1].h) === between) && p.h === frames.at(-1).y + frames.at(-1).h + 1, `${width}: ${between} empty rows between phrases, and none more after the last`);
    }
    for (const margin of LAYOUTS.margin) {
      const p = drawSound(piece, { width, margin });
      const ok = p.boxes.filter((b) => b.band).every((band, i) => { const lines = linesOf(p, band); return lines[0].list[0].x === 4 + margin && lines[0].ly === band.y + 3 + DEEP[i] + margin && band.y + band.h - 1 === lines.at(-1).ly + 16 + margin; });
      check(ok && p.boxes.every((b) => b.band || b.x + b.w <= width - 4 - margin), `${width}: a margin of ${margin} more cells on all four sides`);
    }
  }
  // every mix of the options: boxes stay inside their frame and never touch
  let mixes = 0, wrong = 0;
  for (const teeth of LAYOUTS.teeth) for (const align of LAYOUTS.align) for (const spacing of LAYOUTS.spacing) for (const between of LAYOUTS.between) for (const margin of LAYOUTS.margin) for (const width of [40, 60, 80, 120]) {
    const p = drawSound(piece, { width, teeth, align, spacing, between, margin }); mixes++;
    p.boxes.filter((b) => b.band).forEach((band) => linesOf(p, band).forEach(({ list }) => list.forEach((b, i) => {
      if (b.x < band.x + 3 || b.x + b.w > band.x + band.w - 3 || b.y + b.h > band.y + band.h - 1 || (i && b.x < list[i - 1].x + list[i - 1].w + 1)) wrong++;
    })));
    if (p.boxes.filter((b) => b.glyph === 'sound').length !== piece.filter((one) => one.kind !== 'quiet').length) wrong++;
  }
  check(mixes === 864 && wrong === 0, 'every mix of the layout options keeps every sound, inside its frame, touching no other', [mixes, wrong]);
  // a narrow page gives up margin before it gives up room for a medallion
  const tight = drawSound(piece, { width: 40, teeth: 'around', margin: 6 });
  check(tight.boxes.every((b) => b.band || (b.x >= 7 && b.x + b.w <= 33)) && tight.boxes.find((b) => !b.band).x === 13, 'a wide margin on a narrow page still leaves room for a medallion and a bead', tight.boxes.find((b) => !b.band).x);
}
{
  const levels = levelsOf(slices);
  check(saySlice(slices[0], levels[0]).join(' | ') === 'The note A3 | About 220 Hz, loud, a dark sound. 0 seconds in.' && saySlice(slices[22], levels[22])[1] === 'A hiss, strong. 2.8 seconds in.' && saySlice(slices[5], -1)[0] === 'Silence',
    'a slice in words', [saySlice(slices[0], levels[0]), saySlice(slices[22], levels[22])]);
}

console.log(fails ? `sound: ${fails} FAILED` : 'sound: all passed');
process.exit(fails ? 1 : 0);
