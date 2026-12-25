// Sound to draw: made-up tones, noise and pauses are read into the right notes,
// and the drawing puts each thing about the sound where the reading guide says.
// Run from the repository root.
import { ALPHABET, letterRows, glyphGrid } from '../site/pattern.js';
import { SIGNS } from '../site/inside.js';
import { SoundReader, readSound, drawSound, phrasesOf, eventsOf, levelsOf, medallion, sayAt, soundAround, withoutTaps, beatOf, noteName, noteLetter, noteColours,
  SLICE, LOW_NOTE, HIGH_NOTE, PHRASE_GAP, NOISE_SIGNS, SNAP, MAX_SLICES, LAYOUT, LAYOUTS, LOOKS, synth, wavOf, packSound, unpackSound, PLAY_RATE, notesIn, withConsonants, OVER, roundOf, rounds } from '../site/sound.js';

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
  // a snap: a high sound that is over after one slice has a sign of its own, which nothing else has
  const middle = (m) => Array.from({ length: 5 }, (_, y) => Array.from({ length: 5 }, (_, x) => (m[y + 2][x + 2] ? '#' : '.')).join('')), hiss = { kind: 'noise', sign: 2, db: -20, index: 0 };
  check(String(middle(medallion(hiss, 2, true))) === String(SNAP) && String(middle(medallion(hiss, 2))) !== String(SNAP) && !Object.values(SIGNS).some((rows) => String(rows.map((r) => r.replace(/[^.]/g, '#'))) === String(SNAP)) && inked(medallion(hiss, 2, true), (d, ink) => ink > 1 || d === 4) === 0, 'a snap has a sign of its own, in black');
  check([{ ...hiss, sign: 0 }, { ...hiss, sign: 1 }, note].every((one) => String(medallion(one, 2, true)) === String(medallion(one, 2))), 'only a snap has it');
  const says = (list, look) => { const p = drawSound(list.map((one, index) => ({ ...one, index })), { width: 60, look }), b = p.boxes.find((one) => one.glyph === 'sound' && one.h === 9); return Array.from({ length: 5 }, (_, y) => Array.from({ length: 5 }, (_, x) => (p.cells[(b.y + 2 + y) * p.w + b.x + 2 + x] ? '#' : '.')).join('')).join(); };
  check(LOOKS.every((look) => says([hiss], look) === String(SNAP) && says([hiss, hiss], look) !== String(SNAP)), 'drawn flat, a snap has its sign in every look, and a hiss that goes on has its own', LOOKS.map((look) => says([hiss], look)));
}

// ---- the drawing
for (const width of [40, 60, 80, 120]) {
  const p = drawSound(slices, { width }), levels = levelsOf(slices);
  const sounds = p.boxes.filter((b) => b.glyph === 'sound'), stars = p.boxes.filter((b) => b.glyph === 'phrase' && !b.band), bands = p.boxes.filter((b) => b.band);
  check(p.w === width && p.cells.length === p.w * p.h && JSON.stringify(p.stats) === JSON.stringify({ slices: 28, phrases: 2, notes: 3, noises: 1, chords: 0, lowest: 57, highest: 69 }), `${width}: size and counts`, p.stats);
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
// slices written out by hand: four phrases, with 4, 6, 1 and 8 different notes
const written = {};
{
  const N = (note, n = 1, cents = 0) => Array.from({ length: n }, () => ({ kind: 'note', note, hz: hzOf(note + cents / 100), db: -20, bright: 1 }));
  const Q = (n) => Array.from({ length: n }, () => ({ kind: 'quiet' })), X = (sign, n = 1) => Array.from({ length: n }, () => ({ kind: 'noise', sign, db: -22 }));
  const made = (...parts) => parts.flat().map((one, index) => ({ ...one, index }));
  const piece = made(N(57, 4), N(60, 2), N(62), N(64, 6), Q(2), N(62, 3), N(60, 3), N(57, 8), Q(8),
    N(50), N(52), N(55, 2), N(53), X(1), N(52, 2), N(48, 3), Q(1), N(55), N(57, 4), Q(9),
    X(2, 2), Q(2), X(1), Q(2), X(0, 4), N(69, 6), Q(8),
    N(60), N(61), N(62), N(63, 2), N(64), N(65), N(66, 3), N(67));
  const DEEP = [2, 2, 1, 3];                               // rows of teeth for 4, 6, 1 and 8 different notes
  Object.assign(written, { piece, N, Q, X, made, DEEP });
  const linesOf = (p, band) => {                           // the boxes of one phrase, line by line, left to right
    const by = new Map();
    for (const b of p.boxes) if (!b.band && b.y > band.y && b.y < band.y + band.h) { const ly = b.glyph === 'chord' ? b.y + 1 : b.h === 9 ? b.y : b.y - 2; if (!by.has(ly)) by.set(ly, []); by.get(ly).push(b); }
    return [...by].sort((a, b) => a[0] - b[0]).map(([ly, list]) => ({ ly, list: list.sort((a, b) => a.x - b.x) }));
  };
  written.linesOf = linesOf;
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
// ---- the woven look: the same sounds on a filled ground, the tune as the shape of the paper around them
{
  const { piece, linesOf, DEEP, N, Q, X, made } = written;
  check(String(LOOKS) === 'line,woven,ribbon', 'three looks, the line look first');
  const order = (p) => p.boxes.filter((b) => b.band).flatMap((band) => linesOf(p, band).flatMap((l) => l.list.map((b) => b.at)));
  const events = phrasesOf(piece).map((phrase) => eventsOf(piece, phrase));
  for (const width of [40, 60, 80, 120]) {
    const line = drawSound(piece, { width }), same = drawSound(piece, { width, look: 'line' });
    check(String(line.cells) === String(same.cells), `${width}: the line look is what a drawing has when no look is asked for`);
    for (const teeth of LAYOUTS.teeth) {
      const p = drawSound(piece, { width, look: 'woven', teeth }), what = `${width} woven ${teeth}`, at = (x, y) => p.cells[y * p.w + x];
      const frames = p.boxes.filter((b) => b.band);
      check(JSON.stringify(p.stats) === JSON.stringify(line.stats) && String(p.levels) === String(line.levels) && String(order(p).filter((a) => a >= 0)) === String(order(line).filter((a) => a >= 0)), `${what}: the same sounds in the same order`);
      // every medallion is whole, on paper: its empty cells are empty here too
      const whole = p.boxes.every((b) => {
        if (b.glyph !== 'sound' || b.w !== 9) return true;
        return medallion(piece[b.at], p.levels[b.at]).every((r, dy) => r.every((ink, dx) => at(b.x + dx, b.y + dy) === ink));
      });
      const beads = p.boxes.filter((b) => b.glyph === 'sound' && b.w === 3).every((b) => {
        let n = 0; for (let dy = 0; dy < b.h; dy++) for (let dx = 0; dx < 3; dx++) if (at(b.x + dx, b.y + dy)) n++;
        return n === [1, 5, 8, 9][p.levels[b.at]];
      });
      check(whole && beads, `${what}: medallions and beads lie whole on paper`);
      frames.forEach((f, i) => {
        const deep = DEEP[i], lines = linesOf(p, f), x0 = f.x, x1 = f.x + f.w - 1, y1 = f.y + f.h - 1;
        const notes = events[i].filter((e) => e.kind === 'note').map((e) => e.note), low = Math.min(...notes), high = Math.max(...notes);
        const stepOf = (note) => (high > low ? Math.round((high - note) / (high - low) * 4) : 2);
        const key = at(x0 + 1, f.y + 1), inks = new Set(), field = teeth === 'around' ? [x0 + 4 + deep, f.y + 4 + deep, x1 - 4 - deep, y1 - 4 - deep] : [x0 + 1, f.y + 4 + deep, x1 - 1, y1 - 1];
        // the ground: under a black line that closes the rail, every cell of the field is filled or is paper with a black edge
        let closed = true, filled = 0, empty = 0;
        for (let x = field[0]; x <= field[2]; x++) if (at(x, field[1] - 1) !== 1) closed = false;
        if (teeth === 'around') for (let y = field[1]; y <= field[3]; y++) if (at(field[0] - 1, y) !== 1 || at(field[2] + 1, y) !== 1) closed = false;
        for (let y = field[1]; y <= field[3]; y++) for (let x = field[0]; x <= field[2]; x++) { if (at(x, y)) filled++; else empty++; }
        // the corners of the field and the cells beside its edge are ground: one of the three colours of the phrase
        for (const [x, y] of [[field[0], field[1]], [field[2], field[1]], [field[0], field[3]], [field[2], field[3]]]) inks.add(at(x, y));
        for (let x = field[0]; x <= field[2]; x++) { inks.add(at(x, field[1])); inks.add(at(x, field[3])); }
        check(closed && filled > empty * 0.6 && key > 1 && [...inks].every((ink) => ink > 1) && inks.size >= 2, `${what}: phrase ${i + 1} has a ground in the colours of the phrase, closed off from the rail`, [closed, filled, empty, [...inks]]);
        let reached = true, tight = true, lined = true, mirrored = true, square = true;
        lines.forEach(({ ly, list }) => {
          // above and below a medallion the paper runs as far as its note asks: two rows for the highest note of the phrase, six for the lowest
          const above = (x) => { let r = 0; while (at(x, ly - 1 - r) !== 1 && r < 9) r++; return r; };
          const below = (x) => { let r = 0; while (at(x, ly + 9 + r) !== 1 && r < 9) r++; return r; };
          for (const b of list) {
            if (b.glyph === 'phrase') { for (let dx = 0; dx < 9; dx++) if (above(b.x + dx) !== 1 || below(b.x + dx) !== 1) square = false; continue; }
            if (b.w !== 9) continue;
            const one = piece[b.at], cols = Array.from({ length: 9 }, (_, dx) => b.x + dx);
            if (one.kind === 'noise') { if (!cols.every((x) => above(x) === 0 && below(x) === 0)) tight = false; continue; }
            const want = stepOf(one.note) + 2, far = Math.max(...cols.map(above)), x = cols.find((c) => above(c) === far);
            if (far !== want || Math.max(...cols.map(below)) !== want) reached = false;
            if (at(x, ly - far) !== noteColours(one.note)[1] || at(x, ly + 8 + far) !== noteColours(one.note)[1] || at(x, ly - far + 1) !== 0) lined = false;
          }
          // the paper and its edge are the same above the medallions as below them
          for (let x = field[0]; x <= field[2]; x++) for (let k = 0; k < 8; k++) if ((at(x, ly - 1 - k) === 1) !== (at(x, ly + 9 + k) === 1) || (at(x, ly - 1 - k) === 0) !== (at(x, ly + 9 + k) === 0)) mirrored = false;
        });
        check(reached, `${what}: phrase ${i + 1}: the paper reaches as far from each medallion as its note is low`);
        check(tight && square, `${what}: phrase ${i + 1}: the paper is tight around a sound with no note, and a square around the star`);
        check(lined, `${what}: phrase ${i + 1}: inside the edge runs a line in the second colour of the note`);
        check(mirrored, `${what}: phrase ${i + 1}: each line is the same above its medallions as below`);
      });
    }
  }
  // the edge of the paper moves one row for each column
  {
    const p = drawSound(piece, { width: 120, look: 'woven' }), band = p.boxes.find((b) => b.band), { ly } = linesOf(p, band)[0];
    // how many rows of paper lie above the medallions in a column; -1 where there is no paper around a note
    const top = (x) => { if (p.cells[(ly - 1) * p.w + x] !== 0) return -1; let r = 0; while (p.cells[(ly - 1 - r) * p.w + x] !== 1 && r < 9) r++; return r < 2 ? -1 : r; };
    let steps = 0, jumps = 0;
    for (let x = band.x + 14; x < band.x + band.w - 3; x++) { const a = top(x), b = top(x + 1); if (a > 0 && b > 0) { if (Math.abs(a - b) === 1) steps++; if (Math.abs(a - b) > 1) jumps++; } }
    check(steps > 4 && jumps === 0, 'woven: around notes the edge of the paper steps one row at a time', [steps, jumps]);
  }
  // every mix of look and layout keeps every sound inside its frame
  let mixes = 0, wrong = 0;
  for (const teeth of LAYOUTS.teeth) for (const align of LAYOUTS.align) for (const spacing of LAYOUTS.spacing) for (const between of LAYOUTS.between) for (const margin of LAYOUTS.margin) for (const width of [40, 60, 80, 120]) {
    const p = drawSound(piece, { width, look: 'woven', teeth, align, spacing, between, margin }); mixes++;
    p.boxes.filter((b) => b.band).forEach((band) => linesOf(p, band).forEach(({ list }) => list.forEach((b, i) => {
      if (b.x < band.x + 4 || b.x + b.w > band.x + band.w - 4 || b.y + b.h > band.y + band.h - 1 || (i && b.x < list[i - 1].x + list[i - 1].w + 1)) wrong++;
    })));
    if (p.boxes.filter((b) => b.glyph === 'sound').length !== piece.filter((one) => one.kind !== 'quiet').length) wrong++;
  }
  check(mixes === 864 && wrong === 0, 'woven: every mix of the layout options keeps every sound, inside its frame, touching no other', [mixes, wrong]);
  // a phrase with no note in it has a black ground
  const claps = drawSound(made(X(1), Q(2), X(1), X(2, 3)), { width: 60, look: 'woven' });
  check(claps.cells[11 * 60 + 2] === 1 && claps.boxes.filter((b) => b.glyph === 'sound').length === 5, 'woven: a phrase with no note in it is drawn on black');

  // ---- a drawing packed into a link
  for (const look of LOOKS) for (const teeth of LAYOUTS.teeth) for (const align of LAYOUTS.align) {
    const how = { look, teeth, align, spacing: LAYOUTS.spacing[LAYOUTS.align.indexOf(align) % 3], between: LAYOUTS.between[(LAYOUTS.align.indexOf(align) + 1) % 3], margin: LAYOUTS.margin[LAYOUTS.align.indexOf(align) % 3] };
    const text = packSound(piece, how), back = unpackSound(text), { slices: got, ...kept } = back || {};
    const a = drawSound(piece, { width: 80, ...how }), b = back ? drawSound(got, { width: 80, ...kept }) : { cells: [], boxes: [] };
    check(back && JSON.stringify(kept) === JSON.stringify(how) && String(a.cells) === String(b.cells) && JSON.stringify(a.boxes) === JSON.stringify(b.boxes) && JSON.stringify(a.stats) === JSON.stringify(b.stats),
      `packed ${look} ${teeth} ${align}: the unpacked drawing is the same picture, with the same look and layout`);
    check(back && packSound(got, kept) === text && /^[A-Za-z0-9_-]+$/.test(text), `packed ${look} ${teeth} ${align}: packing it again gives the same letters, all of them safe in a link`);
  }
  {
    const text = packSound(piece), back = unpackSound(text);
    check(text.length <= piece.length * 3 + 5 && back.slices.length === piece.length, 'packed: at most three letters a slice', [text.length, piece.length]);
    check(back.slices.every((one, i) => one.kind === piece[i].kind && one.index === i && (one.kind !== 'note' || (one.note === piece[i].note && one.bright === piece[i].bright && Math.abs(1200 * Math.log2(one.hz / piece[i].hz)) < 1.1)) && (one.kind !== 'noise' || one.sign === piece[i].sign)),
      'packed: each slice comes back as the same sound, its pitch within a hundredth of a semitone');
    // a little sharp or flat stays on its side of the line that lifts a bead
    const edge = [19.6, 20.4, -19.6, -20.4, 49, -49, 0].map((cents, index) => ({ kind: 'note', note: 60, hz: hzOf(60 + cents / 100), db: -20, bright: 1, index }));
    const lifted = (list) => drawSound(list, { width: 80 }).boxes.filter((b) => b.w === 3).map((b) => b.y).join();
    check(lifted(unpackSound(packSound(edge)).slices) === lifted(edge), 'packed: a bead that sat higher or lower still does');
    const long = Array.from({ length: MAX_SLICES + 40 }, (_, index) => ({ kind: 'note', note: 40 + index % 50, hz: hzOf(40 + index % 50), db: -20 - index % 9, bright: index % 3, index }));
    check(packSound(long).length <= 2900 && unpackSound(packSound(long)).slices.length === MAX_SLICES, 'packed: two minutes fit in a link of under three thousand letters', packSound(long).length);
    // the most that two minutes can take: a chord of three notes in every slice, and something marked on each
    const most = Array.from({ length: MAX_SLICES }, (_, index) => ({ kind: 'note', index, note: 60 + index % 12, hz: 440 * 2 ** ((60 + index % 12 - 69) / 12), db: -10 - index % 20, bright: 2, also: [72, 80], ...(index % 5 ? { again: index % 2 === 1 } : { beat: true }) })), full = unpackSound(packSound(most));
    check(packSound(most).length > 5000 && full && full.slices.length === MAX_SLICES && full.slices.every((s, k) => s.note === most[k].note && String(s.also) === '72,80' && !!s.beat === !!most[k].beat), 'packed: two minutes of nothing but chords can be opened again', packSound(most).length);
    check(unpackSound('') === null && unpackSound(null) === null && unpackSound('not a drawing!') === null && unpackSound(text.slice(0, text.length >> 1)) === null && unpackSound('U' + text.slice(1)) === null
      && unpackSound('A'.repeat(9000)) === null && unpackSound(packSound([])).slices.length === 0, 'packed: a string that is not a whole drawing unpacks to nothing');
    // made-up letters never throw, and whatever unpacks can be drawn
    let seed2 = 3, drawn = 0;
    for (let t = 0; t < 400; t++) {
      let junk = 'EIMQ'[t % 4];                        // the first letter says which of the four versions it is
      for (let k = 0; k < 4 + t % 60; k++) { seed2 = (Math.imul(seed2, 1103515245) + 12345) & 0x7fffffff; junk += 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'[seed2 >> 8 & 63]; }
      const got = unpackSound(junk);
      if (got) { drawSound(got.slices, { width: 60, look: got.look }); synth(got.slices); drawn++; }
    }
    check(drawn >= 0, 'packed: made-up letters are refused or drawn, never an error');
  }

  // ---- playing back: the sound made from slices is read as the same slices
  {
    const levels = levelsOf(piece), sound = synth(piece), per = PLAY_RATE * SLICE;
    check(PLAY_RATE * SLICE === Math.round(PLAY_RATE * SLICE) && sound.length === piece.length * per, 'played: an eighth of a second of sound for every slice', sound.length);
    let peak = 0, leak = 0;
    piece.forEach((one, i) => { for (let k = 0; k < per; k++) { const v = Math.abs(sound[i * per + k]); peak = Math.max(peak, v); if (one.kind === 'quiet' && v) leak++; } });
    check(peak > 0.2 && peak <= 1 && leak === 0, 'played: silence is silent and nothing is louder than a loudspeaker takes', [peak, leak]);
    const heard = readSound(sound, PLAY_RATE);
    const same = (a, b) => a && b && a.kind === b.kind && (a.kind === 'quiet' || (a.kind === 'note' ? a.note === b.note : a.sign === b.sign));
    const off = piece.filter((one, i) => !same(one, heard[i])).length;
    check(heard.length === piece.length && off <= 1, 'played: listening to it gives the same notes, noises and silences', [heard.length, off]);
    // a part of a drawing sounds as it does in the whole
    // a part of a drawing sounds as it does in the whole: as loud slice by slice, and silent where the whole is silent
    const part = synth(piece, { from: 16, to: 40 }), strength = (x, at) => { let sum = 0; for (let i = at * per; i < (at + 1) * per; i++) sum += x[i] * x[i]; return Math.sqrt(sum / per); };
    const alike = Array.from({ length: 22 }, (_, k) => k + 1).every((k) => Math.abs(strength(part, k) - strength(sound, 16 + k)) < 0.002);
    check(part.length === 24 * per && alike && strength(part, 15) === 0 && strength(part, 5) > 0.1, 'played: a part of a drawing sounds as it does in the whole', [strength(part, 5), strength(sound, 21)]);
    check(synth([]).length === 0 && synth(piece, { from: 5, to: 5 }).length === 0, 'played: no slices, no sound');

    // loudness: what was heard, measured against the whole sound, so a faint recording plays like a strong one
    const held = (db, n = 6) => Array.from({ length: n }, () => ({ kind: 'note', note: 57, hz: 220, db, bright: 1 }));
    const swell = [...held(-20), ...held(-26), ...held(-32), ...held(-20, 30)].map((one, index) => ({ ...one, index }));
    const rms = (x, at) => { let sum = 0; for (let i = (at + 0.25) * per; i < (at + 0.75) * per; i++) sum += x[i] * x[i]; return 10 * Math.log10(sum / (per / 2)); };
    const loud = synth(swell), faint = synth(swell.map((one) => ({ ...one, db: one.db - 30 })));
    check(Math.abs(rms(loud, 3) - rms(loud, 9) - 6) < 0.5 && Math.abs(rms(loud, 9) - rms(loud, 15) - 6) < 0.5 && Math.abs(rms(loud, 3) - rms(loud, 30)) < 0.2, 'played: a note 6 decibels fainter is played 6 decibels fainter', [rms(loud, 3), rms(loud, 9), rms(loud, 15)]);
    check(loud.every((v, i) => Math.abs(v - faint[i]) < 1e-6), 'played: a recording 30 decibels fainter plays the same');
    check(Math.abs(rms(loud, 3) - 20 * Math.log10(0.25)) < 0.5, 'played: a loud note has a quarter of full strength', rms(loud, 3));
    // from one loudness to the next there is no step: no sample differs from its neighbour by more than the wave itself asks
    let jump = 0; for (let i = 1; i < loud.length; i++) jump = Math.max(jump, Math.abs(loud[i] - loud[i - 1]));
    check(jump < 0.05, 'played: the sound has no steps or clicks in it', jump);

    // pitch: what was heard, a wavering note included; from note to note in one breath
    const wavy = [0, 30, -30, 30, -30, 0].map((cents, index) => ({ kind: 'note', note: 57, hz: hzOf(57 + cents / 100), db: -20, bright: 0, index }));
    const back = readSound(synth(wavy), PLAY_RATE);
    check(back.length === 6 && back.every((one) => one.kind === 'note' && one.note === 57) && 1200 * Math.log2(back[1].hz / back[2].hz) > 30, 'played: a note that wavered is played wavering', back.map((one) => Math.round(one.hz)));
    const tune2 = made(N(57, 3), N(60, 3), N(64, 3)), sung = synth(tune2);
    let quietest = Infinity; for (let at = 2.5 * per; at < 6.5 * per; at += 240) { let sum = 0; for (let i = 0; i < 480; i++) sum += sung[at + i] ** 2; quietest = Math.min(quietest, Math.sqrt(sum / 480)); }
    check(quietest > 0.2, 'played: notes that follow each other are sung in one breath, with no gap between them', quietest);
    check(String(readSound(sung, PLAY_RATE).map((one) => one.note)) === '57,57,57,60,60,60,64,64,64', 'played: and each is still heard as its own note');
    // a bright note has more overtones than a dark one
    const tilt = (bright) => { const x = synth([0, 1].map((index) => ({ kind: 'note', note: 57, hz: 220, db: -20, bright, index }))); let a = 0, b = 0; for (let i = 2000; i < 10000; i++) { a += x[i] * x[i + 1]; b += x[i] * x[i]; } return Math.acos(a / b); };
    check(tilt(0) < tilt(1) && tilt(1) < tilt(2), 'played: a bright sound is played brighter than a dark one', [tilt(0), tilt(1), tilt(2)]);

    // noise: softer than a note as loud; a single one dies away, one that goes on is held
    const mixed = made(N(57, 4), Q(2), X(1), Q(2), X(2, 4)), m = synth(mixed);
    const power = (x, from, to) => { let sum = 0; for (let i = Math.round(from * per); i < to * per; i++) sum += x[i] * x[i]; return 10 * Math.log10(sum / ((to - from) * per) + 1e-12); };
    check(power(m, 9.25, 12.75) < power(m, 0.5, 3.5) - 6, 'played: a sound with no note is played softer than a note', [power(m, 0.5, 3.5), power(m, 9.25, 12.75)]);
    check(power(m, 6, 6.2) > power(m, 6.6, 7) + 12 && Math.abs(power(m, 9.5, 10.5) - power(m, 11, 12)) < 2, 'played: one tap dies away; a noise that goes on is held', [power(m, 6, 6.2), power(m, 6.6, 7), power(m, 9.5, 10.5), power(m, 11, 12)]);
    check(String(readSound(m, PLAY_RATE).map((one) => (one.kind === 'noise' ? '=*#'[one.sign] : one.kind[0]))) === 'n,n,n,n,q,q,*,q,q,#,#,#,#', 'played: each noise is heard as its own kind', readSound(m, PLAY_RATE).map((one) => one.kind + (one.sign ?? '')));

    // many made-up sounds: every note comes back as itself, and silence stays silent
    let seed3 = 5; const count = { notes: 0, other: 0, quiet: 0, filled: 0, noise: 0, lost: 0 };
    const rnd = (n) => { seed3 = (Math.imul(seed3, 1103515245) + 12345) & 0x7fffffff; return seed3 % n; };
    for (let t = 0; t < 40; t++) {
      const list = [];
      while (list.length < 60) { const kind = rnd(10), len = 1 + rnd(kind < 2 ? 9 : 6), note = 40 + rnd(50), sign = rnd(3), db = -40 + rnd(30), bright = rnd(3), cents = rnd(61) - 30;
        for (let k = 0; k < len; k++) list.push(kind < 2 ? { kind: 'quiet' } : kind < 4 ? { kind: 'noise', sign, db: db + rnd(6) } : { kind: 'note', note, hz: hzOf(note + (cents + rnd(21) - 10) / 100), db: db + rnd(10), bright }); }
      const made2 = list.slice(0, 60).map((one, index) => ({ ...one, index })), l2 = levelsOf(made2), h2 = readSound(synth(made2), PLAY_RATE);
      made2.forEach((one, i) => {
        if (one.kind === 'note') { count.notes++; if (!same(one, h2[i])) count.other++; }
        else if (one.kind === 'quiet') { count.quiet++; if (h2[i] && h2[i].kind !== 'quiet') count.filled++; }
        else if (l2[i] >= 2) { count.noise++; if (!same(one, h2[i])) count.lost++; }
      });
    }
    check(count.other <= count.notes * 0.002 && count.filled <= count.quiet * 0.01 && count.lost <= count.noise * 0.03, 'played: of 2,400 made-up slices nearly every note is heard as itself, silence stays silent, and a strong noise keeps its kind', count);

    // the sound as a file for the browser's own player
    const file = new DataView(wavOf(sound)), word = (at) => String.fromCharCode(file.getUint8(at), file.getUint8(at + 1), file.getUint8(at + 2), file.getUint8(at + 3));
    check(file.byteLength === 44 + sound.length * 2 && word(0) === 'RIFF' && word(8) === 'WAVE' && word(36) === 'data' && file.getUint32(24, true) === PLAY_RATE && file.getUint16(22, true) === 1 && file.getUint16(34, true) === 16
      && file.getUint32(40, true) === sound.length * 2 && file.getUint32(4, true) === file.byteLength - 8, 'played: the sound file is a 16-bit WAV of one channel at the rate the sound was made at');
    const at = 3 * per + 777;
    check(file.getInt16(44 + at * 2, true) === Math.round(sound[at] * 32767) && wavOf(new Float32Array([2, -2])).byteLength === 48 && new DataView(wavOf(new Float32Array([2, -2]))).getInt16(44, true) === 32767, 'played: its samples are the sound, kept within what the file can hold');
  }
}
// ---- a held sound is one thing: a string, words that say which part was asked about, and what a short noise is called
{
  const { made, N, Q, X, linesOf } = written;
  const list = made(N(57, 4), Q(1), X(2), Q(1), X(2, 3), Q(1), X(0), X(1), N(60, 1), N(62, 2, 30)), levels = levelsOf(list);
  const said = (at) => sayAt(list, at, levels).join(' | ');
  check(String(soundAround(list, 2)) === '0,4' && String(soundAround(list, 5)) === '5,6' && String(soundAround(list, 8)) === '7,10' && String(soundAround(list, 11)) === '11,12' && String(soundAround(list, 15)) === '14,16',
    'the slices of one sound: a note that is held, or a noise of one kind that goes on');
  check(said(0) === 'The note A3, held 0.5 seconds: its start | About 220 Hz, loud, a middle sound. 0 seconds in.', 'words: a medallion is where a held note starts', said(0));
  check(said(2) === 'The note A3, held 0.5 seconds: bead 2 of 3 | About 220 Hz, loud. 0.3 seconds in.', 'words: a bead is the same note going on, and says which bead', said(2));
  check(said(13) === 'The note C4 | About 262 Hz, loud, a middle sound. 1.6 seconds in.', 'words: a note of one slice is just the note', said(13));
  check(said(15) === 'The note D4, held 0.25 seconds: bead 1 of 1 | About 299 Hz, a little sharp, loud. 1.9 seconds in.', 'words: a bead above the string says the note was a little sharp', said(15));
  check(said(5) === 'A snap or a click | A short sound with no note in it, loud. 0.6 seconds in.' && said(12).startsWith('A clap or a tap | A short sound') && said(11).startsWith('A thump | A short sound'),
    'words: a short sound with no note is a thump, a clap or a snap, by how high it lies', [said(5), said(11), said(12)]);
  check(said(7) === 'A hiss, held 0.38 seconds: its start | A sound with no note in it, loud. 0.9 seconds in.' && said(8) === 'A hiss, held 0.38 seconds: bead 1 of 2 | A sound with no note in it, loud. 1 second in.',
    'words: a high sound with no note is a hiss only when it goes on', [said(7), said(8)]);
  check(sayAt(list, 4, levels)[0] === 'Silence', 'words: silence');
  {
    const levels2 = levelsOf(slices), first = sayAt(slices, 0, levels2), bead = sayAt(slices, 1, levels2);
    check(/^The note A3, held [\d.]+ seconds: its start$/.test(first[0]) && first[1] === 'About 220 Hz, loud, a dark sound. 0 seconds in.' && /^The note A3, held [\d.]+ seconds: bead 1 of \d+$/.test(bead[0]), 'words: the made-up sound starts with a held A3', [first, bead]);
  }
  // the string: from a medallion through its beads, in the colour of the sound, and nowhere else
  for (const look of LOOKS) {
    const p = drawSound(list, { width: 120, look }), at = (x, y) => p.cells[y * p.w + x], boxOf = (i) => p.boxes.find((b) => b.glyph === 'sound' && b.at === i);
    const between = (i, j) => { const a = boxOf(i), b = boxOf(j), ly = a.h === 9 ? a.y : a.y - 2, inks = []; for (let x = a.x + a.w; x < b.x; x++) inks.push(at(x, ly + 4)); return inks.join(); };
    const red = String(noteColours(57)[0]);
    check(between(0, 1) === red && between(1, 2) === red && between(2, 3) === red, `${look}: a held note is on one string, in its colour`, [between(0, 1), between(1, 2)]);
    check(between(7, 8) === '1' && between(8, 9) === '1', `${look}: a held noise is on a black string`);
    check(between(11, 12) === '0', `${look}: two noises of different kinds are not on one string`, between(11, 12));
    const lone = boxOf(13), next = boxOf(14), ly = lone.y, gap = []; for (let x = lone.x + 9; x < next.x; x++) gap.push(at(x, ly + 4));
    check(gap.every((ink) => ink === 0), `${look}: two sounds that follow each other are not on one string`, gap);
    const last = boxOf(3); check(at(last.x + 3, last.y + 2) === 0, `${look}: the string ends with the last bead`);
  }
  {
    // a held note that runs on to the next line: the string starts again with the first bead there
    const long = made(N(57, 12)), p = drawSound(long, { width: 40 }), band = p.boxes.find((b) => b.band), lines = linesOf(p, band), second = lines[1].list;
    const at = (x, y) => p.cells[y * p.w + x];
    check(lines.length > 1 && at(second[0].x - 1, lines[1].ly + 4) === 0 && at(second[0].x + 3, lines[1].ly + 4) === noteColours(57)[0], 'the string of a note that runs on starts again on the next line');
  }
  // ---- the taps on Start and Stop are left out of a microphone recording
  const kinds = (given) => given.map((one) => (one.kind === 'note' ? 'n' : one.kind === 'noise' ? '=*#'[one.sign] : '.')).join('');
  const tapped = made(X(0), N(57, 4), Q(2), X(1), Q(1));
  check(kinds(withoutTaps(tapped)) === '.nnnn....' && kinds(tapped) === '=nnnn..*.' && withoutTaps(tapped).every((one, i) => one.index === i), 'taps: a thump at the very start and a tap at the very end become silence, and the recording itself is left as it was', kinds(withoutTaps(tapped)));
  check(kinds(withoutTaps(made(Q(1), X(1, 2), N(57, 3)))) === '...nnn' && kinds(withoutTaps(made(Q(2), X(1), N(57, 3), Q(4)))) === '..*nnn....', 'taps: a short noise that begins in the first quarter second is left out; one that begins later is kept');
  check(kinds(withoutTaps(made(X(2, 3), N(57, 3), Q(4)))) === '###nnn....' && kinds(withoutTaps(made(N(57, 3), Q(1), X(2, 4)))) === 'nnn.####', 'taps: a noise that goes on for longer than a quarter second is kept, at the start and at the end');
  check(kinds(withoutTaps(made(N(57, 3), Q(1), X(1), Q(2)))) === 'nnn....' && kinds(withoutTaps(made(N(57, 3), X(1), Q(3)))) === 'nnn*...' && kinds(withoutTaps(made(Q(3), N(57, 3), X(0), X(2)))) === '...nnn..',
    'taps: a short noise that ends in the last three slices is left out; one that ended earlier is kept');
  check(kinds(withoutTaps(tapped, { end: false })) === '.nnnn..*.' && kinds(withoutTaps(tapped, { start: false })) === '=nnnn....', 'taps: the start alone, or the end alone');
  check(kinds(withoutTaps(made(N(57, 3), Q(3), X(1), Q(5)), { at: [6] })) === 'nnn.........' && kinds(withoutTaps(made(N(57, 3), Q(3), X(1), Q(5)), { at: [5] })) === 'nnn...*.....' && kinds(withoutTaps(made(N(57, 3), X(1), N(57, 3), Q(4)), { at: [3] })) === 'nnnnnnn....' && kinds(withoutTaps(made(N(57, 3), Q(3), X(1, 3), Q(5)), { at: [7] })) === 'nnn...***.....', 'taps: a finger known to have come down is left out wherever it is, and is no gap in a note; a noise that goes on is none',
    [kinds(withoutTaps(made(N(57, 3), Q(3), X(1), Q(5)), { at: [6] })), kinds(withoutTaps(made(N(57, 3), X(1), N(57, 3), Q(4)), { at: [3] }))]);
  check(kinds(withoutTaps(made(N(57, 2), Q(3), N(60, 2)))) === 'nn...nn' && kinds(withoutTaps([])) === '' && kinds(withoutTaps(made(X(1)))) === '.', 'taps: notes at the start and at the end are kept');
  check(drawSound(withoutTaps(tapped), { width: 80 }).stats.noises === 0 && drawSound(tapped, { width: 80 }).stats.noises === 2, 'taps: without them, no black medallion is drawn');
}

// ---- the beat: found from where sounds start, and marked under the drawing
{
  const { linesOf } = written;
  let seed4 = 7; const rnd = (n) => { seed4 = (Math.imul(seed4, 1103515245) + 12345) & 0x7fffffff; return seed4 % n; };
  // sounds that start at the given times, in slices (they need not be whole); each is held `hold` of the way to the next
  const from = (times, hold = 0.6) => {
    const list = Array.from({ length: Math.ceil(times.at(-1)) + 4 }, () => ({ kind: 'quiet' }));
    times.forEach((t, i) => { const a = Math.floor(t), b = i + 1 < times.length ? Math.floor(times[i + 1]) : a + 2, n = Math.max(1, Math.round((b - a) * hold)), note = 55 + (i * 5) % 12; for (let k = 0; k < n && a + k < b; k++) list[a + k] = { kind: 'note', note, hz: hzOf(note), db: -20, bright: 1 }; });
    return list.map((one, index) => ({ ...one, index }));
  };
  const every = (period, n, start = 2) => Array.from({ length: n }, (_, i) => start + i * period);
  for (const [period, bpm] of [[4, 120], [5, 96], [6, 80], [8, 60], [4.8, 100], [3.43, 140], [6.86, 70]]) {
    const times = every(period, 12), b = beatOf(from(times));
    check(b && Math.abs(b.bpm - bpm) <= 1 && b.beats.length === 12 && b.beats.every((at, i) => Math.abs(at - times[i]) <= 1), `beat: a sound every ${period} slices is ${bpm} beats a minute, with a beat where each starts`, b);
  }
  {
    const fast = beatOf(from(every(2, 16))), long = beatOf(from(Array.from({ length: 8 }, (_, i) => [2 + i * 8, 6 + i * 8, 8 + i * 8]).flat()));
    check(fast && fast.bpm === 120 && fast.period === 4, 'beat: sounds four times a second are the notes between the beats: 120 a minute, not 240', fast);
    check(long && long.bpm === 120 && long.beats.includes(2) && long.beats.includes(10) && !long.beats.includes(8), 'beat: long, short, short: the beat is where the long sounds start', long && long.beats.slice(0, 6));
  }
  check(beatOf(from(every(4, 5))) === null && beatOf(from(every(4, 7))) !== null && beatOf([]) === null && beatOf(from([3])) === null, 'beat: five sounds are too few to call a beat, seven that keep time are enough');
  {
    // starts at random: no beat; steady with small slips and a start missing now and then: a beat
    let found = 0, kept = 0;
    for (let t = 0; t < 300; t++) { const times = [], many = 7 + rnd(20); let at = 2; for (let i = 0; i < many; i++) { times.push(at); at += 1 + rnd(9); } if (beatOf(from(times))) found++; }
    for (let t = 0; t < 150; t++) { const period = 4 + rnd(30) / 10, b = beatOf(from(every(period, 14).map((v) => v + (rnd(100) / 100 - 0.5) * 0.6).filter(() => rnd(10) > 0))); if (b && Math.abs(b.period - period) < 0.25) kept++; }
    check(found <= 6 && kept >= 135, 'beat: sounds at random have no beat, and a beat survives small slips and a missing sound', [found, kept]);
    check(beatOf(slices) === null, 'beat: the made-up sound of the reading tests keeps no beat');
  }
  // the marks: a dash under whatever a beat falls on, in both looks with frames, and nowhere else. For the ribbon see below
  const steady = from(every(4, 12), 0.5), b = beatOf(steady);
  for (const look of ['line', 'woven']) for (const width of [40, 80]) {
    const p = drawSound(steady, { width, look }), plain = drawSound(steady.map((one, i) => (i > 20 ? { kind: 'quiet', index: i } : one)), { width, look });
    check(p.beat && p.beat.bpm === 120 && String(p.beat.beats) === String(b.beats) && plain.beat === null, `${look} ${width}: a drawing knows its beat, and has none when there are too few sounds`);
    let under = 0, elsewhere = 0;
    p.boxes.filter((f) => f.band).forEach((band) => linesOf(p, band).forEach(({ ly, list }) => {
      const row = look === 'woven' ? ly + 16 : ly + 15, ink = look === 'woven' ? 0 : 1, marked = new Set();
      for (const piece of list) if (piece.glyph === 'sound' && b.beats.includes(piece.at)) { const cx = piece.x + (piece.w >> 1); if ([-1, 0, 1].every((dx) => p.cells[row * p.w + cx + dx] === ink)) under++; [-1, 0, 1].forEach((dx) => marked.add(cx + dx)); }
      for (let x = band.x + 2; x < band.x + band.w - 2; x++) if (!marked.has(x) && (look === 'woven' ? p.cells[row * p.w + x] === 0 : p.cells[row * p.w + x] !== 0)) elsewhere++;
    }));
    check(under === 12 && elsewhere === 0, `${look} ${width}: a dash under each of the twelve sounds that start on a beat, and nowhere else`, [under, elsewhere]);
  }
  {
    // a beat in a silence is marked too: the dash sits under the empty place
    const gapped = from([2, 6, 10, 14, 22, 26, 30, 34, 38], 0.5), bb = beatOf(gapped), p = drawSound(gapped, { width: 120 }), band = p.boxes.find((f) => f.band);
    let alone = 0;
    linesOf(p, band).forEach(({ ly, list }) => { for (let x = band.x + 2; x < band.x + band.w - 2; x++) if (p.cells[(ly + 15) * p.w + x] === 1 && !list.some((piece) => x >= piece.x && x < piece.x + piece.w)) alone++; });
    check(bb && bb.beats.includes(18) && gapped[18].kind === 'quiet' && alone === 3, 'beat: a beat that falls in a silence is marked under the empty place', [bb && bb.beats, alone]);
  }
}

// ---- chords: more than one note at a time
{
  const RICH = [1, 0.5, 0.33, 0.25, 0.2];
  // notes sounding together, each with its overtones, faded in and out so that the joins do not click
  const sung = (notes, secs, harmonics = RICH, amp = 0.25, rate = RATE, wobble = 0) => {
    const n = Math.round(secs * rate), out = new Float32Array(n);
    notes.forEach((m, j) => { let turn = j; for (let i = 0; i < n; i++) { turn += 2 * Math.PI * hzOf(m) * (1 + wobble * Math.sin(2 * Math.PI * 5.5 * i / rate)) / rate; const edge = Math.min(1, i / (rate / 100), (n - i) / (rate / 50)); for (let h = 0; h < harmonics.length; h++) out[i] += amp * edge * harmonics[h] * Math.sin((h + 1) * turn) / notes.length; } });
    return out;
  };
  const names = (list) => list.map((s) => (s.kind === 'note' ? [s.note, ...(s.also || [])].sort((a, b) => a - b).map(noteName).join('+') : s.kind === 'noise' ? NOISE_SIGNS[s.sign] : '.')).join(' ');
  const heard = (notes, how = {}) => names(readSound(join(quiet(0.25), sung(notes, 0.75, how.harmonics, how.amp, how.rate, how.wobble), quiet(0.25)), how.rate || RATE));
  const six = (name) => `. . ${Array(6).fill(name).join(' ')} . .`;

  // reading
  const triad = readSound(join(quiet(0.25), sung([60, 64, 67], 0.75), quiet(0.25)), RATE);
  check(names(triad) === six('C4+E4+G4') && triad.slice(2, 8).every((s) => s.note === 60 && String(s.also) === '64,67'), 'chord: C, E and G together are read as those three notes, the lowest leading', names(triad));
  for (const [notes, name] of [[[60, 67], 'C4+G4'], [[57, 60], 'A3+C4'], [[60, 65], 'C4+F4'], [[60, 66], 'C4+F♯4'], [[55, 64], 'G3+E4'], [[52, 56, 59], 'E3+G♯3+B3'], [[72, 76, 79], 'C5+E5+G5'], [[65, 69, 72], 'F4+A4+C5']])
    check(heard(notes) === six(name), `chord: ${name} is heard as itself`, heard(notes));
  check(heard([72, 76], { harmonics: [1] }) === six('C5+E5') && heard([60, 64, 67], { rate: 44100 }).split(' ').filter((one) => one === 'C4+E4+G4').length >= 5 && heard([60, 67], { amp: 0.02 }) === six('C4+G4'),
    'chord: plain tones with no overtones, another sample rate and a quiet chord are heard too', [heard([72, 76], { harmonics: [1] }), heard([60, 64, 67], { rate: 44100 }), heard([60, 67], { amp: 0.02 })]);
  check(heard([60, 72]) === six('C4') && heard([60, 79]) === six('C4'), 'chord: a note an octave, or an octave and a fifth, above another is not told apart from its overtones', [heard([60, 72]), heard([60, 79])]);
  // one note at a time stays one note
  const voice = Array.from({ length: 20 }, (_, k) => Math.exp(-((((k + 1) * 220 - 800) / 180) ** 2)) + 0.6 * Math.exp(-((((k + 1) * 220 - 1200) / 250) ** 2)) + 0.05 / (k + 1));
  const single = {
    plain: heard([57], { harmonics: [1] }), rich: heard([57], { harmonics: [1, 0.8, 0.6, 0.5, 0.3, 0.2] }), 'weak lowest part': heard([45], { harmonics: [0.2, 1, 0.8, 0.6] }), 'with a wobble': heard([57], { wobble: 0.02 }),
    'voice-like': heard([57], { harmonics: voice }), 'voice-like with a wobble': heard([57], { harmonics: voice, wobble: 0.015 }), high: heard([84]), low: heard([40]),
  };
  check(Object.entries(single).every(([, got]) => !got.includes('+')) && single.plain === six('A3') && single['voice-like'] === six('A3') && single['weak lowest part'] === six('A2'), 'chord: one note at a time has no other note beside it, whatever its overtones', single);
  {
    const tune = names(readSound(join(quiet(0.25), sung([57], 0.375), sung([60], 0.375), sung([64], 0.375), sung([69], 0.125), sung([67], 0.125), sung([64], 0.25), quiet(0.25)), RATE));
    const slide = new Float32Array(RATE); let turn = 0;
    for (let i = 0; i < RATE; i++) { turn += 2 * Math.PI * hzOf(57 + 7 * i / RATE) / RATE; RICH.forEach((a, h) => { slide[i] += 0.2 * a * Math.sin((h + 1) * turn); }); }
    const slid = names(readSound(slide, RATE));
    check(!tune.includes('+') && tune.startsWith('. . A3 A3 A3 C4 C4 C4 E4 E4 E4 A4 G4 E4 E4') && !slid.includes('+'), 'chord: a tune of joined notes and a slide have no chords: where one note turns into the next, both are heard only for a moment', [tune, slid]);
    check(slices.every((s) => !s.also) && [150, 1000, 6000].every((hz) => readSound(noise(hz, 1), RATE).every((s) => s.kind === 'noise' && !s.also)) && readSound(join(tone(220, 0.5), noise(1000, 0.5, 0.1)), RATE).every((s) => !s.also),
      'chord: a noise is no chord, and neither are the sounds of the reading tests');
  }
  {
    const flat = new Float32Array(3000); let s3 = 5;
    for (let i = 0; i < flat.length; i++) { s3 = (Math.imul(s3, 1103515245) + 12345) & 0x7fffffff; flat[i] = s3 / 0x7fffffff - 0.5; }
    const inNoise = notesIn(flat, 24000), inChord = notesIn(sung([60, 64, 67], 0.125, RICH, 0.25, 24000), 24000), inOne = notesIn(sung([57], 0.125, RICH, 0.25, 24000), 24000);
    check(inNoise.clear < 0.4 && inChord.clear > 0.9 && String(inChord.map((f) => f.note).sort()) === '60,64,67' && inOne.length === 1 && inOne[0].note === 57 && inOne.clear > 0.9 && notesIn(new Float32Array(3000), 24000).length === 0,
      'chord: the spectrum of a slice tells notes from noise, and finds the notes', [inNoise.clear, inChord.clear, inChord.map((f) => f.note), inOne.map((f) => f.note)]);
  }
  {
    // played by the page and heard again, whichever of its notes leads; also notes a tone and a minor third apart
    const again = [[[72, 74], 74], [[60, 62], 60], [[57, 60], 60], [[55, 65], 55], [[64, 67, 71], 67], [[53, 57, 60], 60]].map(([notes, lead]) => {
      const part = Array.from({ length: 6 }, (_, index) => (index === 0 || index === 5 ? { kind: 'quiet', index } : { kind: 'note', note: lead, hz: hzOf(lead), db: -15, bright: 1, also: notes.filter((n) => n !== lead), index }));
      return [names(readSound(synth(part), PLAY_RATE)), `. ${Array(4).fill(notes.map(noteName).join('+')).join(' ')} .`];
    });
    check(again.every(([got, want]) => got === want), 'chord: notes a tone, a minor third or a seventh apart are told apart, whichever of them the medallion shows', again);
  }
  // a second note that joins, a chord that changes, and one too short to count
  const joins = names(readSound(join(quiet(0.25), sung([57], 0.5), sung([57, 64], 0.5), quiet(0.25)), RATE));
  const moves = readSound(join(quiet(0.25), sung([60, 64, 67], 0.5), sung([57, 60, 64], 0.5), sung([55, 59, 62], 0.5), quiet(0.25)), RATE);
  check(joins === '. . A3 A3 A3 A3 A3+E4 A3+E4 A3+E4 A3+E4 . .', 'chord: a second note that joins a held one is drawn from where it joins', joins);
  check(names(moves) === `. . ${Array(4).fill('C4+E4+G4').join(' ')} ${Array(4).fill('A3+C4+E4').join(' ')} ${Array(4).fill('G3+B3+D4').join(' ')} . .` && moves.slice(2, 10).every((s) => s.note === 60) && moves[10].note === 55,
    'chord: when the chord changes, a note that goes on keeps the medallion, and where none goes on the lowest takes it', [names(moves), moves.map((s) => s.note)]);
  check(names(readSound(join(quiet(0.25), sung([60, 64, 67], 0.125), quiet(0.25)), RATE)) === '. . C4 . .', 'chord: notes together for a single slice are not called a chord');
  {
    // fed in small pieces, as the microphone does it, the slices are the same
    const sound = join(quiet(0.25), sung([60, 64, 67], 0.5), sung([57], 0.25), sung([57, 64], 0.5), quiet(0.25)), reader = new SoundReader(RATE), got = [];
    for (let at = 0; at < sound.length; at += 1000) got.push(...reader.push(sound.subarray(at, at + 1000)));
    got.push(...reader.finish());
    check(JSON.stringify(got) === JSON.stringify(readSound(sound, RATE)) && names(got).includes('C4+E4+G4') && names(got).includes('A3+E4') && got.every((s, i) => s.index === i && !('heard' in s)), 'chord: fed in small pieces the reader gives the same slices, in order', names(got));
  }

  // sounds, words
  const C = (note, also, n = 1) => Array.from({ length: n }, () => ({ kind: 'note', note, hz: hzOf(note), db: -20, bright: 1, ...(also ? { also } : {}) }));
  const made = (...parts) => parts.flat().map((one, index) => ({ ...one, index }));
  const list = made(C(60, [64, 67], 4), C(60, [57, 64], 4), [{ kind: 'quiet' }, { kind: 'quiet' }], C(60, [67], 3), C(60, null, 3), C(72, [76], 2));
  const events = eventsOf(list, { from: 0, to: list.length }).map((e) => [e.kind, e.at, e.n]);
  check(JSON.stringify(events) === '[["note",0,4],["note",4,4],["quiet",8,2],["note",10,3],["note",13,3],["note",16,2]]' && String(soundAround(list, 5)) === '4,8' && String(soundAround(list, 14)) === '13,16',
    'chord: the same note with other notes beside it is another sound', events);
  {
    const levels = levelsOf(list), say = (at) => sayAt(list, at, levels);
    check(say(0)[0] === 'The notes C4, E4 and G4 together, held 0.5 seconds: its start' && say(5)[0] === 'The notes A3, C4 and E4 together, held 0.5 seconds: bead 1 of 3' && say(10)[0] === 'The notes C4 and G4 together, held 0.38 seconds: its start'
      && say(13)[0] === 'The note C4, held 0.38 seconds: its start' && say(0)[1].startsWith('The medallion is C4, about 262 Hz, ') && say(13)[1].startsWith('About 262 Hz'), 'chord: the words name every note, from the lowest up', [say(0), say(5), say(10), say(13)]);
  }

  // drawing
  const tileOf = (note) => medallion({ kind: 'note', note, bright: 0 }, 0).slice(2, 7).map((row) => row.slice(2, 7));
  for (const look of LOOKS) {
    const p = drawSound(list, { width: 120, look }), chords = p.boxes.filter((b) => b.glyph === 'chord'), medals = p.boxes.filter((b) => b.glyph === 'sound' && b.h === 9);
    const cell = (x, y) => p.cells[y * p.w + x], paper = 0;
    let wrong = 0;
    for (const c of chords) {
      const s = list[c.at], medal = medals.find((m) => m.at === c.at), high = s.also.slice().sort((a, b) => b - a);
      if (!medal || c.x !== medal.x + 10 || c.y !== medal.y - 1 || c.w !== 5 || c.h !== 11) { wrong++; continue; }
      const tops = high.length === 1 ? [3] : [0, 6];
      high.forEach((note, n) => tileOf(note).forEach((row, dy) => row.forEach((ink, dx) => { if (cell(c.x + dx, c.y + tops[n] + dy) !== ink) wrong++; })));
      // the string runs between two tiles, in the first colour of the medallion's note, and from the medallion to the tiles
      if (high.length === 2) for (let dx = -1; dx < 5; dx++) if (cell(c.x + dx, c.y + 5) !== noteColours(s.note)[0]) wrong++;
      if (high.length === 1) for (const dy of [0, 1, 2, 8, 9, 10]) for (let dx = 0; dx < 5; dx++) if (cell(c.x + dx, c.y + dy) !== paper) wrong++;
    }
    const without = drawSound(list.map(({ also, ...rest }) => rest), { width: 120, look });
    check(p.stats.chords === 4 && p.stats.notes === 5 && p.stats.lowest === 57 && p.stats.highest === 76 && without.stats.chords === 0 && without.stats.lowest === 60 && without.stats.highest === 72, `chord ${look}: the drawing counts its chords, and its lowest and highest notes take in every note of a chord`, [p.stats, without.stats]);
    check(chords.length === 4 && String(chords.map((c) => c.at)) === '0,4,10,16' && wrong === 0 && medals.length === 5, `chord ${look}: after the medallion, the tile of each other note in its own colours, the higher above; one tile sits on the string`, [chords, wrong]);
    check(without.boxes.every((b) => b.glyph !== 'chord') && without.boxes.filter((b) => b.glyph === 'sound' && b.h === 9).length === 3 && p.boxes.filter((b) => b.glyph === 'sound').length === list.filter((s) => s.kind === 'note').length,
      `chord ${look}: every slice still has its medallion or bead, and without the other notes there are no tiles`);
  }
  {
    // every layout: the tiles stay on the line of their medallion, inside the frame, touching nothing
    let mixes = 0, apart = 0, wrong = 0;
    const busy = made(...Array.from({ length: 14 }, (_, r) => [C(55 + r, r % 3 === 2 ? null : r % 2 ? [59 + r, 62 + r] : [62 + r], 1 + r % 3), r % 5 === 4 ? [{ kind: 'quiet' }] : []]).flat());
    for (const width of [60, 80, 120]) for (const look of LOOKS) for (const teeth of LAYOUTS.teeth) for (const align of LAYOUTS.align) for (const margin of LAYOUTS.margin) {
      const p = drawSound(busy, { width, look, teeth, align, margin });
      mixes++;
      p.boxes.filter((b) => b.band).forEach((band) => written.linesOf(p, band).forEach(({ list: line }) => line.forEach((b, i) => {
        if (b.glyph === 'chord' && !(i && line[i - 1].at === b.at && line[i - 1].h === 9 && line[i - 1].x === b.x - 10)) apart++;
        if (b.x < band.x + 3 || b.x + b.w > band.x + band.w - 3 || (i && b.x < line[i - 1].x + line[i - 1].w + 1)) wrong++;
      })));
      if (p.boxes.filter((b) => b.glyph === 'chord').length !== eventsOf(busy, { from: 0, to: busy.length }).filter((e) => e.also).length) wrong++;
    }
    check(mixes === 216 && apart === 0 && wrong === 0, 'chord: in every mix of the layout options the tiles follow their medallion on the same line, inside the frame', [mixes, apart, wrong]);
    const narrow = drawSound(busy, { width: 40, look: 'woven', teeth: 'around', margin: 6 });
    check(narrow.boxes.filter((b) => b.glyph === 'chord').every((b) => b.x >= 0 && b.x + b.w <= narrow.w), 'chord: where a line is too narrow for both, the tiles go to the next line and stay inside');
  }
  {
    // a beat of chords: the dash sits under the medallion, not under the tiles
    const steady = made(...Array.from({ length: 12 }, (_, i) => [C(60 + (i % 4), [67 + (i % 4)], 2), [{ kind: 'quiet' }, { kind: 'quiet' }]]).flat()), p = drawSound(steady, { width: 120 });
    let under = 0, below = 0;
    for (const b of p.boxes) { if (b.glyph === 'sound' && b.h === 9 && [-1, 0, 1].every((dx) => p.cells[(b.y + 15) * p.w + b.x + 4 + dx] === 1)) under++; if (b.glyph === 'chord') for (let dx = 1; dx < 5; dx++) if (p.cells[(b.y + 16) * p.w + b.x + dx] === 1) below++; }
    check(p.beat && p.beat.bpm === 120 && under === 12 && below === 0, 'chord: chords that keep time have their beat, marked under the medallion', [p.beat && p.beat.bpm, under, below]);
  }

  // playing
  {
    const sound = synth(list), back = readSound(sound, PLAY_RATE), per = PLAY_RATE * SLICE;
    const strength = (at) => { let sum = 0; for (let i = at * per; i < (at + 1) * per; i++) sum += sound[i] * sound[i]; return 10 * Math.log10(sum / per); };
    let peak = 0; for (const v of sound) peak = Math.max(peak, Math.abs(v));
    check(names(back) === names(list), 'chord, played: listening to it gives the same notes together', [names(back), names(list)]);
    check(peak < 0.9 && Math.abs(strength(1) - strength(14)) < 2 && Math.abs(strength(11) - strength(14)) < 2, 'chord, played: a chord is about as loud as one note of the same strength, and nothing is cut off', [peak, strength(1), strength(11), strength(14)]);
    const part = synth(list, { from: 4, to: 8 });
    check(part.length === 4 * per && names(readSound(part, PLAY_RATE)) === Array(4).fill('A3+C4+E4').join(' '), 'chord, played: a part of it sounds as its notes', names(readSound(part, PLAY_RATE)));
  }

  // links
  {
    const how = { look: 'woven', teeth: 'around', align: 'centre', spacing: 1.5, between: 6, margin: 3 };
    const text = packSound(list, how), back = unpackSound(text), { slices: got, ...kept } = back || {};
    check(back && JSON.stringify(kept) === JSON.stringify(how) && got.every((one, i) => one.kind === list[i].kind && one.note === list[i].note && String(one.also || '') === String(list[i].also || '')) && packSound(got, kept) === text && /^[A-Za-z0-9_-]+$/.test(text),
      'chord, packed: the other notes come back from a link, and packing again gives the same letters', text);
    const a = drawSound(list, { width: 80, ...how }), b = back ? drawSound(got, { width: 80, ...kept }) : { cells: [], boxes: [] };
    check(String(a.cells) === String(b.cells) && JSON.stringify(a.boxes) === JSON.stringify(b.boxes), 'chord, packed: the unpacked drawing is the same picture');
    check(text.length <= list.length * 6 + 5 && packSound(made(C(98, [36, 98], 3))).length <= 3 * 6 + 5 && String(unpackSound(packSound(made(C(98, [36, 98], 3)))).slices[2].also) === '36,98', 'chord, packed: at most six letters a slice, the lowest and highest notes included', text.length);
    // links made before there were chords still open, and a drawing without chords still makes the same link as before
    const old = [[57, -6, 1, 0], [57, -6, 1, 0], [60, -12, 0, 12], [64, -3, 2, -30], null, null, ['noise', 2, -9], [69, -20, 1, 0]].map((one, index) => (one === null ? { kind: 'quiet', index } : one[0] === 'noise' ? { kind: 'noise', sign: one[1], db: one[2], index } : { kind: 'note', note: one[0], hz: hzOf(one[0] + one[3] / 100), db: one[1], bright: one[2], index }));
    const first = unpackSound('HVQIq7Aq7AsRMuciAW8KwA'), second = unpackSound('EAAIq7Aq7AsRMuciAW8KwA');
    check(packSound(old, how) === 'HVQIq7Aq7AsRMuciAW8KwA' && packSound(old, {}) === 'EAAIq7Aq7AsRMuciAW8KwA', 'chord, packed: a drawing with no chord makes the same link as it did before', [packSound(old, how), packSound(old, {})]);
    check(first && second && first.look === 'woven' && first.teeth === 'around' && second.look === 'line' && [first, second].every((one) => one.slices.length === 8 && one.slices.every((s, i) => s.kind === old[i].kind && s.note === old[i].note && s.sign === old[i].sign && !s.also)),
      'chord, packed: a link made before there were chords opens as it did');
    check(text[0] !== 'H' && unpackSound(text.slice(0, -2)) === null, 'chord, packed: a link with chords says so in its first letter, and half a link is refused');
  }
}

// ---- consonants and breaths in a sung line: a short noise that touches a note is the edge of that note
{
  let seed = 7;
  const rnd = () => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return seed / 0x40000000 - 1; };
  // a voice-like vowel: overtones shaped by formants, with a slow wobble
  const vowel = (midi, secs, amp = 0.2) => {
    const n = Math.round(secs * RATE), out = new Float32Array(n); let turn = 0;
    for (let i = 0; i < n; i++) {
      const hz = hzOf(midi) * (1 + 0.006 * Math.sin(2 * Math.PI * 5.5 * i / RATE)), edge = Math.min(1, i / 480, (n - i) / 960);
      turn += 2 * Math.PI * hz / RATE;
      for (let k = 1; k * hz < 6000; k++) { const f = k * hz; out[i] += amp * edge * (Math.exp(-(((f - 700) / 220) ** 2)) + 0.5 * Math.exp(-(((f - 1200) / 300) ** 2)) + 0.12 * Math.exp(-(((f - 2700) / 400) ** 2)) + 0.03 / k) * Math.sin(k * turn); }
    }
    return out;
  };
  const strength = (x) => Math.sqrt(x.reduce((sum, v) => sum + v * v, 0) / x.length), V = strength(vowel(64, 0.3));
  // noise around a centre: steady, as an s or a sh is, or (with `tail`, in seconds) a strike that dies away, as a clap in a room does
  const hiss = (centre, secs, amp, tail = 0) => {
    const n = Math.round(secs * RATE), out = new Float32Array(n), w = 2 * Math.PI * centre / RATE, r = 0.9; let y1 = 0, y2 = 0;
    for (let i = 0; i < n; i++) { const y = rnd() + 2 * r * Math.cos(w) * y1 - r * r * y2; y2 = y1; y1 = y; out[i] = y; }
    const first = tail ? Math.round(0.005 * RATE) : n, level = strength(out.subarray(0, first));
    for (let i = 0; i < n; i++) out[i] *= amp / level * (tail ? Math.exp(-i / RATE / tail) : Math.min(1, i / 240, (n - i) / 240));
    return out;
  };
  const names = (list) => list.map((s) => (s.kind === 'note' ? noteName(s.note) : s.kind === 'noise' ? NOISE_SIGNS[s.sign] : '.')).join(' ');
  const lead = () => join(quiet(0.25), vowel(67, 0.25), vowel(64, 0.25));

  // what the reader hears, and what is made of it
  const sung = readSound(join(lead(), hiss(3200, 0.1, V), vowel(60, 0.375), quiet(0.25)), RATE), mended = withConsonants(sung);
  check(names(sung).replace(/[=*#]/, 'x') === '. . G4 G4 E4 E4 x C4 C4 C4 . .' && sung[6].kind === 'noise', 'consonant: a sh as strong as the voice, between two sung notes, is read as a noise with no note', names(sung));
  check(names(mended) === '. . G4 G4 E4 E4 C4 C4 C4 C4 . .' && mended[6].note === 60 && mended[6].index === 6 && mended[6].db === sung[7].db && mended[6].hz === sung[7].hz && mended[6].bright === sung[7].bright,
    'consonant: it is taken as the start of the note after it, with that note\'s pitch and strength', names(mended));
  {
    let read = 0, left = 0;
    for (const centre of [6500, 3200, 1800]) for (const ms of [60, 90, 120, 150]) for (const rel of [-12, -6, 0, 3]) {
      const raw = readSound(join(lead(), hiss(centre, ms / 1000, V * 10 ** (rel / 20)), vowel(60, 0.375), quiet(0.25)), RATE);
      if (raw.some((one) => one.kind === 'noise')) { read++; if (withConsonants(raw).some((one) => one.kind === 'noise')) left++; }
    }
    check(read >= 20 && left === 0, 'consonant: an s, a sh or a breath, short or long, soft or as strong as the voice: none is left as a noise in the tune', [read, left]);
    const ends = readSound(join(quiet(0.25), hiss(6500, 0.1, V * 0.7), vowel(64, 0.375), quiet(0.25), vowel(62, 0.3), hiss(4000, 0.11, V * 0.6), quiet(0.25)), RATE);
    check(names(ends).replace(/[=*#]/g, 'x') === '. . x E4 E4 E4 . . D4 D4 x . .' && names(withConsonants(ends)) === '. . E4 E4 E4 E4 . . D4 D4 D4 . .', 'consonant: one before the first note is its start, one after the last note is its end', [names(ends), names(withConsonants(ends))]);
    // what stays a noise
    const clap = readSound(join(lead(), hiss(2500, 0.125, V * 10, 0.06), vowel(60, 0.375), quiet(0.25)), RATE), long = readSound(join(lead(), hiss(3200, 0.3, V * 0.7), vowel(60, 0.375), quiet(0.25)), RATE);
    const alone = readSound(join(quiet(0.25), hiss(3200, 0.1, V), quiet(0.5), vowel(60, 0.375), quiet(0.25)), RATE);
    check(clap[6].kind === 'noise' && clap[6].db >= clap[5].db + OVER && names(withConsonants(clap)) === names(clap), 'consonant: a clap that stands well over the voice stays a noise', [names(clap), clap[5].db, clap[6].db]);
    check(long.filter((one) => one.kind === 'noise').length === 2 && names(withConsonants(long)) === names(long) && alone[2].kind === 'noise' && names(withConsonants(alone)) === names(alone), 'consonant: a noise that lasts longer, or stands alone in silence, stays a noise', [names(long), names(alone)]);
  }
  // the rule itself, on made-up slices
  const N = (note, db = -20, more = {}) => ({ kind: 'note', note, hz: hzOf(note), db, bright: 1, ...more }), X = (db = -20, sign = 1) => ({ kind: 'noise', sign, db }), Q = () => ({ kind: 'quiet' });
  const made = (...list) => list.map((one, index) => ({ ...one, index })), after = (...list) => withConsonants(made(...list));
  const told = (list) => list.map((s) => (s.kind === 'note' ? `${s.note}${s.also ? '+' + s.also : ''}` : s.kind === 'noise' ? 'x' : '.')).join(' ');
  check(told(after(N(64), X(), N(60))) === '64 60 60' && told(after(N(64), X(), Q())) === '64 64 .' && told(after(Q(), X(), N(60))) === '. 60 60' && told(after(X(), N(60))) === '60 60' && told(after(N(60), X())) === '60 60',
    'consonant, the rule: the note after it takes it, and where none follows the note before it');
  check(told(after(Q(), X(), Q())) === '. x .' && told(after(N(64), X(), X(), N(60))) === '64 x x 60' && told(after(X(), X(), N(60))) === 'x x 60' && told(after(X())) === 'x' && told(after()) === '',
    'consonant, the rule: a noise alone in silence and a noise of two slices are left as they are');
  check(told(after(N(64, -20), X(-20 + OVER), N(60, -30))) === '64 x 60' && told(after(N(64, -20), X(-20 + OVER - 0.1), N(60, -30))) === '64 60 60' && told(after(N(64, -30), X(-20), N(60, -24.5))) === '64 60 60' && told(after(N(64, -30), X(-20), Q())) === '64 x .',
    `consonant, the rule: a noise ${OVER} decibels over the louder of the notes it touches stays a noise`);
  {
    const list = made(N(64), X(-22, 2), N(60, -18, { also: [64, 67], bright: 2 }), X(), N(62), Q(), X()), copy = JSON.stringify(list), out = withConsonants(list);
    check(JSON.stringify(list) === copy && out[0] === list[0] && out[2] === list[2] && out[5] === list[5] && out[6] === list[6], 'consonant, the rule: the slices given are not changed, and every other slice is passed on as it is');
    check(JSON.stringify(out[1]) === JSON.stringify({ kind: 'note', index: 1, note: 60, hz: hzOf(60), db: -18, bright: 2, also: [64, 67] }) && out[1].also !== list[2].also && told(out) === '64 60+64,67 60+64,67 62 62 . x' && out.every((one, i) => one.index === i),
      'consonant, the rule: it takes all of its note, a chord included, and keeps its own place', told(out));
    check(JSON.stringify(withConsonants(out)) === JSON.stringify(out) && JSON.stringify(withConsonants(slices)) === JSON.stringify(slices), 'consonant, the rule: done twice it changes nothing more, and the tune of the reading tests is left as it is');
    const p = drawSound(out, { width: 120 }), q = drawSound(list, { width: 120 });
    check(p.stats.noises === 1 && q.stats.noises === 3 && eventsOf(out, { from: 0, to: 5 }).length === 3, 'consonant, the rule: in the drawing the consonant is the medallion of its note', [p.stats, q.stats]);
  }
}

// ---- the ribbon look: the ribbon of the 3D painting, laid flat
{
  const { piece, N, Q, X, made } = written, pads = (width, margin) => Math.max(0, Math.min(margin, (width - 25) >> 1));
  const middles = (p) => [...new Set(p.boxes.filter((b) => !b.band).map((b) => b.y + (b.h - 1) / 2))].sort((a, b) => a - b), cell = (p, x, y) => p.cells[y * p.w + x];
  const sounds = piece.filter((s) => s.kind !== 'quiet').length;
  let mixes = 0, lost = 0, outside = 0, touching = 0, close = 0;
  for (const width of [40, 60, 80, 120]) for (const align of LAYOUTS.align) for (const spacing of LAYOUTS.spacing) for (const between of LAYOUTS.between) for (const margin of LAYOUTS.margin) {
    const p = drawSound(piece, { width, look: 'ribbon', align, spacing, between, margin }), pad = pads(width, margin), list = p.boxes.filter((b) => b.glyph === 'sound');
    mixes++;
    if (list.length !== sounds || !list.every((b, i) => piece[b.at].kind !== 'quiet' && (!i || b.at > list[i - 1].at))) lost++;
    for (const b of p.boxes) if (!b.band && (b.x < 1 + pad + 4 || b.x + b.w > width - 1 - pad - 4)) outside++;
    for (let x = 0; x <= pad; x++) for (let y = 0; y < p.h; y++) if (cell(p, x, y) || cell(p, width - 1 - x, y)) { outside++; }
    const rows = middles(p);
    for (const m of rows) { const line = p.boxes.filter((b) => !b.band && b.y + (b.h - 1) / 2 === m).sort((a, b) => a.x - b.x); line.forEach((b, i) => { if (i && b.x < line[i - 1].x + line[i - 1].w + 1) touching++; }); }
    // between two lines there is at least one row that is empty from edge to edge
    rows.forEach((m, i) => { if (!i) return; let empty = 0; for (let y = rows[i - 1] + 5; y < m - 5; y++) { let any = 0; for (let x = 0; x < width; x++) any |= cell(p, x, y); if (!any) empty++; } if (!empty) close++; });
  }
  check(mixes === 432 && lost === 0 && outside === 0 && touching === 0 && close === 0, 'ribbon: every mix of the layout options keeps every sound in order, inside the margins, and the lines apart', [mixes, lost, outside, touching, close]);
  check(String(drawSound(piece, { width: 80, look: 'ribbon', teeth: 'top' }).cells) === String(drawSound(piece, { width: 80, look: 'ribbon', teeth: 'around' }).cells), 'ribbon: its teeth are its own');

  // its shape: a point at either end, the paper as wide as the sound is loud
  const tuneOf = (...levels) => made(...levels.map((level, k) => N([57, 60, 64, 67][k % 4], 4).map((s) => ({ ...s, hz: hzOf(s.note), db: [-40, -22, -16, -10][level] }))));
  const one = tuneOf(3, 0, 1, 2), p = drawSound(one, { width: 120, look: 'ribbon' }), [m] = middles(p), star = p.boxes.find((b) => b.at < 0 && !b.band), key = noteColours(57);
  const tall = (x) => { let n = 0; for (let y = 0; y < p.h; y++) if (cell(p, x, y)) n++; return n; }, edgeAt = (x) => { let r = 5; while (r < 16 && cell(p, x, m - r) !== 1) r++; return r; };
  check(middles(p).length === 1 && tall(star.x - 5) === 0 && [4, 3, 2].map((d) => tall(star.x - d)).join() === '7,11,15' && cell(p, star.x - 4, m) !== 0, 'ribbon: it starts with a point, in front of its star', [4, 3, 2].map((d) => tall(star.x - d)));
  const lastBox = p.boxes.filter((b) => b.glyph === 'sound').at(-1), endX = lastBox.x + lastBox.w + 4;
  check(tall(endX) === 7 && tall(endX + 1) === 0, 'ribbon: and it ends in one', [tall(endX), tall(endX + 1)]);
  const levelsSeen = levelsOf(one), edges = p.boxes.filter((b) => b.glyph === 'sound' && b.at % 4 === 2).map((b) => [levelsSeen[b.at], edgeAt(b.x + 1)]);      // at the second of three beads: from the last one the edge may be on its way to the next sound
  check(edges.length === 4 && new Set(edges.map(([level]) => level)).size === 4 && edges.every(([level, r]) => r === 4 + (level + 1) + 1), 'ribbon: the louder a sound, the wider its paper', edges);
  check([1, 2, 3].every((r) => cell(p, star.x + 4, m - 4 - 2 - r) !== 1) && cell(p, star.x + 4, m) === noteColours(57)[2], 'ribbon: the star and the ground have the colours of the first note');

  // over the end of a line: what is held is held, paper goes on, and a silence is ground
  const at = (p, x, y) => cell(p, x, y), long = made(N(57, 14).map((s) => ({ ...s, db: -20 }))), h = drawSound(long, { width: 40, look: 'ribbon' }), hm = middles(h);
  check(hm.length === 3 && at(h, 38, hm[0]) === noteColours(57)[0] && at(h, 1, hm[1]) === noteColours(57)[0] && at(h, 38, hm[1]) === noteColours(57)[0] && at(h, 39, hm[0]) === 0 && at(h, 0, hm[1]) === 0, 'ribbon: a held note runs to the edge of the page and on from the other', hm);
  check([1, 2, 3, 4].every((r) => at(h, 38, hm[0] - r) === 0 && at(h, 1, hm[1] - r) === 0) && at(h, 38, hm[0] - 9) === 1 && at(h, 1, hm[1] + 9) === 1, 'ribbon: its paper and the black edges go on as well');
  const turn = made(N(57, 3).map((s) => ({ ...s, db: -20 })), N(60, 6).map((s) => ({ ...s, db: -20 }))), t = drawSound(turn, { width: 40, look: 'ribbon' }), tm = middles(t);
  check(tm.length === 2 && at(t, 38, tm[0]) === 0 && at(t, 1, tm[1]) === 0 && at(t, 38, tm[0] - 9) === 1 && at(t, 1, tm[1] - 9) === 1, 'ribbon: from one note to the next the paper goes on, and no string', [tm, at(t, 38, tm[0]), at(t, 1, tm[1])]);
  const rest = made(N(57, 2), Q(3), N(60, 4)), r = drawSound(rest, { width: 40, look: 'ribbon' }), rm = middles(r);
  check(rm.length === 2 && noteColours(57).includes(at(r, 38, rm[0])) && noteColours(57).includes(at(r, 38, rm[0] - 3)), 'ribbon: where a silence meets the edge of the page there is ground', [at(r, 38, rm[0]), at(r, 38, rm[0] - 3)]);

  // the beat: a dash in the colour of paper in the ground below
  const steady = made(...Array.from({ length: 12 }, () => [N(57, 2).map((s) => ({ ...s, db: -20 })), Q(2)]).flat()), d = drawSound(steady, { width: 80, look: 'ribbon' });
  let dashes = 0, others = 0;
  for (const b of d.boxes) if (b.glyph === 'sound') { const x = b.x + (b.w >> 1), my = b.y + (b.h - 1) / 2; let q = 5; while (at(d, x, my + q) !== 1) q++; const dash = [-1, 0, 1].every((dx) => at(d, x + dx, my + q + 2) === 0) && at(d, x - 2, my + q + 2) !== 0; if (b.h === 9) dashes += dash; else others += dash; }
  check(d.beat && d.beat.bpm === 120 && dashes === 12 && others === 0, 'ribbon: a dash below each sound that starts on a beat', [dashes, others]);

  // a phrase with no note in it, and drawings that hold nothing
  const claps = drawSound(made(X(1), Q(2), X(1)), { width: 60, look: 'ribbon' }), none = drawSound(made(Q(9)), { width: 40, look: 'ribbon' });
  check(claps.boxes.filter((b) => b.glyph === 'sound').length === 2 && new Set(claps.cells).size === 2 && none.h === 12 && none.boxes.length === 0, 'ribbon: a phrase with no note in it is black, and silence is an empty page');

  // links: the ribbon has versions of its own, and those of the other looks are as before
  const letter = (how, list = piece) => packSound(list, how)[0], chord = made(N(57, 2).map((s) => ({ ...s, also: [64] })));
  check(letter({}) === letter({ look: 'woven' }).replace('G', 'E') && [letter({ look: 'ribbon' }), letter({ look: 'ribbon' }, chord), letter({}, chord)].map((l) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.indexOf(l) >> 2).join() === '3,4,2', 'ribbon: a link says so in its version', [letter({}), letter({ look: 'woven' }), letter({ look: 'ribbon' })]);
}

{ // over and over: a round ends at the bar line after the last sound, so that the next one comes in on the beat
  const sing = (n, rest = 0) => [...Array(n).fill({ kind: 'note' }), ...Array(rest).fill({ kind: 'quiet' })];
  check([[32, 4], [31, 4], [33, 4], [30, 5], [41, 5], [1, 4]].map(([n, period]) => roundOf(sing(n), period)).join() === '32,32,48,40,60,16', 'rounds: whole bars of four beats, and none is left empty', [[32, 4], [31, 4], [33, 4], [30, 5], [41, 5], [1, 4]].map(([n, period]) => roundOf(sing(n), period)));
  check(roundOf(sing(32, 9), 4) === 32 && roundOf(sing(32), 4, 6) === 48 && roundOf([], 4) === 16 && Math.abs(roundOf(sing(20), 4.5, 6) - 36) < 1e-9, 'rounds: silence at the end is not part of the tune, and a breath can be asked for');
  const three = rounds(Float32Array.of(1, 2, 3), 5, 3), cut = rounds(Float32Array.of(1, 2, 3), 2, 2);
  check([...three].join('') === '123001230012300' && [...cut].join('') === '1212', 'rounds: the samples again and again, each round as long as it should be', [[...three], [...cut]]);
}

{ // the marks of music (music.js): what is struck again, a new part without a pause, and the beat
  const one = (note, n, marks = {}) => Array.from({ length: n }, (_, k) => ({ kind: 'note', note, hz: 440 * 2 ** ((note - 69) / 12), db: -14, bright: 1, ...(k ? {} : marks) })), still = (n) => Array.from({ length: n }, () => ({ kind: 'quiet' })), list = (...parts) => parts.flat().map((s, index) => ({ ...s, index }));
  const song = list(one(60, 4, { beat: true }), one(60, 4, { again: true, beat: true }), one(64, 4), still(2), one(64, 2), one(67, 4, { opens: true, beat: true }), one(67, 4), still(6), one(60, 2)), events = eventsOf(song, { from: 0, to: 12 });
  check(events.map((e) => `${e.note}x${e.n}`).join(' ') === '60x4 60x4 64x4', 'marks: a note that is struck again is another sound', events);
  check(phrasesOf(song).map((p) => `${p.from}-${p.to}`).join(' ') === '0-16 16-24 30-32', 'marks: a new part is a phrase of its own, without a pause before it', phrasesOf(song));
  check(String(soundAround(song, 2)) === '0,4' && String(soundAround(song, 6)) === '4,8' && String(soundAround(song, 18)) === '16,24' && String(soundAround(song, 14)) === '14,16', 'marks: a sound goes from where it is struck to where it is struck again', [2, 6, 18, 14].map((k) => soundAround(song, k)));
  const long = list(...Array.from({ length: 24 }, (_, k) => [...one(60 + k % 5, 1, { beat: true }), ...one(60 + k % 5, k % 2 ? 3 : 4)])), beat = beatOf(long);
  check(beat && beat.beats.length === 24 && beat.beats.every((k) => long[k].beat) && beat.bpm === 106 && beat.steady === 1, 'marks: a beat that was found in the recording is the beat', beat && [beat.bpm, beat.period, beat.beats.length]);
  check(beatOf(list(one(60, 1, { beat: true }), one(62, 3), one(64, 2, { beat: true }))) === null, 'marks: two beats are none');
  const drawn = drawSound(song, { width: 60 });
  check(drawn.boxes.filter((b) => b.glyph === 'sound' && b.h === 9).length === 6 && drawn.stats.phrases === 3, 'marks: and so it is drawn', [drawn.boxes.filter((b) => b.glyph === 'sound' && b.h === 9).length, drawn.stats.phrases]);
  // as a link: each look has a version with marks, with chords and without
  const read = (l) => l.map((s) => `${s.kind[0]}${s.note ?? ''}${s.again ? 'a' : ''}${s.opens ? 'o' : ''}${s.beat ? 'b' : ''}${(s.also || []).join('+')}`).join(' '), rich = song.map((s, k) => (s.kind === 'note' && k % 3 === 0 ? { ...s, also: [s.note + 7] } : s)), firsts = [];
  for (const [l, look] of [[song, 'line'], [song, 'woven'], [rich, 'line'], [song, 'ribbon'], [rich, 'ribbon']]) { const text = packSound(l, { look }), back = unpackSound(text); firsts.push('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'.indexOf(text[0]) >> 2); check(back && back.look === look && read(back.slices) === read(l) && packSound(back.slices, { look }) === text, `marks: they are in a link too, ${look}`, back && read(back.slices)); }
  check(firsts.join() === '5,5,6,7,8' && unpackSound('k' + packSound(song).slice(1)) === null, 'marks: and it says so in its version', firsts);
  const noisy = list([{ kind: 'noise', sign: 0, db: -10, beat: true, again: true }], one(60, 3)), back = unpackSound(packSound(noisy)).slices;
  check(back[0].beat && back[0].again && !back[0].opens && !back[1].beat, 'marks: a drum can have them', back[0]);
  const late = Array.from({ length: 700 }, (_, index) => ({ ...one(60, 1)[0], index }));
  check(sayAt(late, 480, levelsOf(late))[1].endsWith('1:00 minutes in.') && sayAt(late, 580, levelsOf(late))[1].endsWith('1:12 minutes in.') && sayAt(late, 472, levelsOf(late))[1].endsWith('59 seconds in.'), 'words: after a minute, the minutes are said', [480, 580, 472].map((k) => sayAt(late, k, levelsOf(late))[1]));
}

console.log(fails ? `sound: ${fails} FAILED` : 'sound: all passed');
process.exit(fails ? 1 : 0);
