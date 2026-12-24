// A program as music (site/tune.js and site/band.js): its names play the notes of their colours, in the order the program
// is read; loops come round, blocks lie higher; the chords go with the tune; and what is played can be heard as it was meant.
// Run from the repository root.
import { readFileSync } from "node:fs";
import { parser as python } from "@lezer/python";
import { parser as javascript } from "@lezer/javascript";
import { buildPattern, strandsOf, toIR } from "../site/pattern.js";
import { hang } from "../site/strand.js";
import { SLICE, noteColours, noteName, noteOf, readSound } from "../site/sound.js";
import { BAR, BEAT, LONGEST, harmonyOf, tuneOf } from "../site/tune.js";
import { BAND_RATE, soundOf, voicedBy } from "../site/band.js";
import { SAMPLES } from "../site/samples.js";

let fails = 0;
const check = (ok, what, got) => { if (!ok) { fails++; console.log("FAIL", what, got === undefined ? "" : `\n   got ${JSON.stringify(got)?.slice(0, 700)}`); } };
const irOf = ([code, lang]) => toIR((lang === "python" ? python : javascript).parse(code), code, lang);
const site = (name) => [readFileSync(new URL("../site/" + name, import.meta.url), "utf8"), "javascript"];
const strands = (code) => strandsOf(irOf([code, "python"])).strands;
const play = (code) => tuneOf(strands(code));
/** The notes in short: when, which voice, how long; and what a comment and the ticks of a star are. */
const short = (tune) => tune.notes.map((n) => `${n.t}${n.kind === "note" ? n.voice : n.kind}${n.n}`).join(" ");

// ---- colours and notes: the same twelve as in sound to draw
for (let n = 0; n < 12; n++) check(noteOf(noteColours(60 + n)) === n && noteOf(noteColours(48 + n)) === n, `the colours of ${noteName(60 + n)} are that note in code too`, noteOf(noteColours(60 + n)));

// ---- one statement after another
{
  const t = play("total = 1\nother = 2\ntotal = 3\nprint(total)\n");
  check(short(t) === "0wood2 2wood2 4wood2 6bell2", "two statements to a beat; what is assigned is struck wood, a call is a bell", short(t));
  check(t.notes[0].note === t.notes[2].note && t.notes[0].note !== t.notes[1].note, "the same name is the same note, and another name another", t.notes.map((n) => n.note));
  check(t.long === BAR * 2 && t.places.join() === "0,2,4,6" && t.parts.length === 1, "it lasts a whole number of bars, and the last note has time to ring", [t.long, t.places, t.parts]);
}
// ---- a function: a gong on the bar, and a tick for each parameter
{
  const t = play("x = 1\ndef one():\n    return x\ndef three(a, b, c):\n    return a\n"), stars = t.notes.filter((n) => n.voice === "star");
  check(stars.length === 2 && stars.every((s) => s.t % BAR === 0 && s.note < 60 && s.level === 3), "a function begins with a gong, on a bar", stars);
  check(t.notes.filter((n) => n.kind === "tick" && n.k === stars[0].k).length === 0 && t.notes.filter((n) => n.kind === "tick" && n.k === stars[1].k).length === 3, "it ticks once for each parameter", short(t));
  check(t.notes.filter((n) => n.voice === "close").every((n) => n.n === BEAT && n.low), "a return closes: it lasts a beat, with the octave below");
  check(t.parts.length === 3 && t.parts.every((p) => p.to > p.from), "loose code and two functions are three parts", t.parts);
}
// ---- loops and blocks
{
  const once = play("a = 1\nfor row in rows:\n    b = 2\n    c = 3\nd = 4\n"), of = (code) => play(code).notes.length;
  const loop = once.notes.map((n) => n.k);
  check(String(loop) === "0,1,2,3,2,3,4", "a loop comes round twice", [loop, short(once)]);
  check(once.notes.filter((n) => n.k === 2).every((n) => n.t % BEAT === 0) && once.places[2] === once.notes[2].t, "each round begins on a beat, and the first one is where the sign has its place", short(once));
  const odd = play("for row in rows:\n    b = 2\n    c = 3\n    d = 4\n").notes.filter((n) => n.k === 1).map((n) => n.t);
  check(String(odd) === "4,12", "also when there is an odd number of signs in it", odd);
  check(once.notes[2].note >= 72 && once.notes[1].note < 72, "in the block it is an octave higher", once.notes.map((n) => n.note));
  check(of("for a in b:\n    for c in d:\n        e = 1\n") === 1 + 2 * (1 + 2), "a loop in a loop comes round in each round", of("for a in b:\n    for c in d:\n        e = 1\n"));
  check(of("for a in b:\n" + "    c = 1\n".repeat(30)) === 31, "a long loop is played once");
  const deep = play("if a:\n    if b:\n        if c:\n            if d:\n                e = 1\n"), top = Math.max(...deep.notes.map((n) => n.note));
  check(top < 60 + 12 * 3 && deep.notes[4].depth === 4, "however deep, it does not get shrill", deep.notes.map((n) => n.note));
}
// ---- a tune can begin with any function: for what comes after the five minutes that are played at the most
{
  const list = strands("import os\ndef one(a):\n    x = a\ndef two(b):\n    for y in b:\n        print(y)\n    return b\n"), all = tuneOf(list), later = tuneOf(list, { from: 2 });
  check(later.notes[0].t === 0 && later.parts.length === 1 && later.parts[0].of === 2 && String(later.notes.map((n) => [n.k, n.at, n.note])) === String(all.notes.filter((n) => n.of === 2).map((n) => [n.k, n.at, n.note])), "begun with a later function it has the same notes and numbers from there on", later.notes.map((n) => [n.k, n.t]));
  check(later.places[0] === undefined && later.places[all.notes.find((n) => n.of === 2).k] === 0 && later.long < all.long, "and what comes before is not played", later.places);
  const slow = (name) => `def ${name}():\n` + ["a", "b", "c", "d", "e"].map((v, i) => `${"    ".repeat(i + 1)}for ${v} in ${v}0:\n`).join("") + `${"    ".repeat(6)}step(${name})\n`.repeat(20), long = strands(`${slow("first")}${slow("second")}${slow("third")}def last(x):\n    return x\n`), cut = tuneOf(long);
  // six functions of exactly fifty seconds, and one after them
  const exact = play(["a", "b", "c", "d", "e", "f"].map((n, i) => `def ${n}():\n${"    x = 1\n".repeat(i < 5 ? 196 : 198)}`).join("") + "def g():\n    x = 1\n");
  check(exact.cut && exact.parts.length === 6 && exact.long >= LONGEST, "what is left out after a function that ends with the five minutes is told as well", [exact.cut, exact.parts.length, exact.long]);
  check(cut.cut && cut.long >= LONGEST && !cut.parts.some((p) => p.of === 3) && tuneOf(long, { from: 3 }).notes.length === 3, "so the end of a very long one can be heard too", [cut.long, cut.parts.map((p) => p.of)]);
}
// ---- the small things
{
  const t = play("import os\nimport sys\n# a remark\nx = 1\n");
  check(/^0sprig1 1sprig1 2breath2 4wood2$/.test(short(t)), "imports are quick, and a comment is a breath", short(t));
  check(t.notes[0].note >= 72, "and an import is high");
  const twice = play(`def a(x):\n    ${"y = x + 1\n    z = y * 2\n    print(z)\n    return z"}\ndef b(x):\n    ${"y = x + 1\n    z = y * 2\n    print(z)\n    return z"}\n`), low = twice.notes.filter((n) => n.low && n.voice !== "close").length;
  check(low > 0 && play("a = 1\nb = 2\n").notes.every((n) => !n.low), "what is there more than once is doubled below", low);
  check(play("").notes.length === 0 && play("").long === 0 && soundOf(play("")).length === 0, "nothing sounds like nothing");
}

// ---- real programs
const FILES = { ...Object.fromEntries(Object.entries(SAMPLES).map(([name, s]) => [name, [s.code, s.lang]])), "brush.js": site("brush.js"), "github.js": site("github.js"), "stage.js": site("stage.js"), "sound.js": site("sound.js") };
for (const [name, file] of Object.entries(FILES)) {
  const ir = irOf(file), program = strandsOf(ir), h = hang(program), tune = tuneOf(program.strands, { signs: h.signs.length }), whole = tuneOf(program.strands), flat = buildPattern(ir, { style: "detail", width: 80 });
  check(tune.notes.every((n) => h.signs[n.k]?.item.at === n.at), `${name}: a note belongs to the sign that hangs at its place in 3D`, tune.notes.find((n) => h.signs[n.k]?.item.at !== n.at));
  check(tune.notes.every((n) => n.kind === "breath" || (n.note - noteOf(h.signs[n.k].item.cw)) % 12 === 0), `${name}: and has the colours of that sign`);
  check(tune.cut || tune.places.filter((t) => t !== undefined).length === h.signs.length, `${name}: every sign is played`, [tune.places.length, h.signs.length]);
  const boxes = new Set(flat.boxes.map((b) => b.at));
  check(whole.notes.every((n) => boxes.has(n.at)), `${name}: and has its place in the flat drawing`, whole.notes.find((n) => !boxes.has(n.at)));
  check(whole.notes.every((n, i) => i === 0 || n.kind === "tick" || whole.notes[i - 1].kind === "tick" || n.t >= whole.notes[i - 1].t) && whole.notes.every((n) => Number.isInteger(n.t) && n.t + n.n <= whole.long), `${name}: the notes come one after another`);
  check(whole.long % BAR === 0 && whole.long <= LONGEST + 64 && whole.cut === (whole.long >= LONGEST), `${name}: it ends within five minutes, and says so if it is not whole`, [whole.long * SLICE, whole.cut]);

  // the chords: one for each bar, and most of the tune lies in them
  const chords = harmonyOf(whole), notes = whole.notes.filter((n) => n.kind === "note"), inIt = notes.filter((n) => chords[Math.floor(n.t / BAR)].tones.includes(n.note % 12)).length / notes.length;
  check(chords.length === whole.long / BAR && chords.every((c, i) => c.t === i * BAR && c.tones[0] === c.root), `${name}: a chord for every bar`);
  check(inIt > 0.8 && new Set(chords.map((c) => String(c.tones))).size > 1, `${name}: the chords go with the tune`, inIt);
  check(voicedBy(chords).every((c) => c.every((n) => n >= 50 && n < 70)), `${name}: and lie below it, close together`);
}

// ---- the sound
for (const name of ["tidy-python", "sloppy-python", "brush.js"]) {
  const tune = tuneOf(strandsOf(irOf(FILES[name])).strands), sound = soundOf(tune);
  let most = 0, sum = 0, bad = 0;
  for (const v of sound) { if (!Number.isFinite(v)) bad++; most = Math.max(most, Math.abs(v)); sum += v * v; }
  const loud = 10 * Math.log10(sum / sound.length);
  check(sound.length === tune.long * SLICE * BAND_RATE && !bad, `${name}: it sounds as long as it is`, [sound.length, tune.long, bad]);
  check(most < 0.97 && loud > -22 && loud < -11, `${name}: loud enough, and nothing is cut off`, [most, loud]);
  check(Math.abs(sound[sound.length - 1]) < 1e-3 && Math.abs(sound[0]) < 0.1, `${name}: it begins with no more than the tap of the drum, and fades out`, [sound[0], sound[sound.length - 1]]);
  check(soundOf(tune, { from: BAR * 2 }).length === sound.length - BAR * 2 * SLICE * BAND_RATE, `${name}: it can begin with any bar`);
  const again = soundOf(tune);
  check(again.every((v, i) => v === sound[i]), `${name}: and is the same every time`);

  // played alone, the page's own listener (sound to draw) hears the notes of the tune
  const hears = readSound(soundOf(tune, { alone: true }), BAND_RATE, 1e9);
  let right = 0, all = 0;
  for (const n of tune.notes) if (n.kind === "note") { all++; if ([hears[n.t], hears[n.t + 1]].some((s) => s?.kind === "note" && [s.note, ...(s.also || [])].some((v) => v % 12 === n.note % 12))) right++; }
  check(right / all > 0.85, `${name}: what is heard are the notes that the colours say`, right / all);
}

console.log(fails ? `tune: ${fails} FAILED` : "tune: all passed");
process.exit(fails ? 1 : 0);
