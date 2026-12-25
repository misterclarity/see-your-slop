// The songs: sound files kept in the browser's database (site/songs.js), and how a painting finds the ones it was made with.
// Run: node test/songs.test.mjs
import assert from "node:assert/strict";
import { openSongs, songId } from "../site/songs.js";
import { TAPE_RATE, Tape, cuesOf, onTapes, recorded, recordingOf, taped, tapesOf } from "../site/tape.js";
import { openShelf } from "../site/shelf.js";
import { SLICE } from "../site/sound.js";

/** A database as a browser has it, as far as it is used here. `room`: so many bytes of files fit in. `opens`: whether it opens at all. cut() ends its connections, which is only noticed when they are used. */
function database({ room = Infinity, opens = true } = {}) {
  const has = {}, log = [], later = (f) => setTimeout(f, 1); let line = 0;
  const connection = (mine = line) => ({
    createObjectStore: (name) => { has[name] = new Map(); }, close() {},
    transaction(names, how) {
      if (mine !== line) throw new Error("the connection is lost");
      const t = {}, todo = [], before = Object.fromEntries(names.map((n) => [n, new Map(has[n])]));
      const ask = (f) => { const asked = {}; todo.push(() => { asked.result = f(); }); return asked; };
      t.objectStore = (name) => {
        assert.ok(names.includes(name)); const all = has[name], write = (f) => { assert.equal(how, "readwrite"); return ask(f); };
        return { get: (id) => ask(() => structuredClone(all.get(id))), count: (id) => ask(() => Number(all.has(id))), getAllKeys: () => ask(() => [...all.keys()]), delete: (id) => write(() => { all.delete(id); }),
          put: (one) => write(() => { log.push(`${name} ${one.id}`); all.set(one.id, structuredClone(one)); if ([...(has.files || [])].reduce((n, [, f]) => n + f.bytes.byteLength, 0) > room) throw new Error("full"); }) };
      };
      later(() => { try { for (const f of todo) f(); } catch (e) { for (const n of names) has[n] = before[n]; t.error = e; t.onabort(); return; } t.oncomplete(); });
      return t;
    },
  });
  return { has, log, cut() { line++; }, open() { const asked = { result: connection() }; if (opens) later(() => { if (!has.songs) asked.onupgradeneeded(); asked.onsuccess(); }); return asked; } };
}
const PER = TAPE_RATE * SLICE;
/** A tape as openSoundFile makes it, and what was read from it. */
async function opened(name, count, more = {}) {
  const bytes = new TextEncoder().encode(`${name}, as a file`), tape = new Tape({ name, samples: Int16Array.from({ length: count * PER }, (_, i) => (i * 7) % 20000), id: await songId(bytes) });
  tape.file = new File([bytes], name, { type: "audio/mpeg" }); Object.assign(tape, more);
  return { tape, slices: Array.from({ length: count }, (_, k) => ({ kind: k % 5 ? "note" : "quiet", index: k, note: 60 + (k % 9), db: -20, tape, cue: k })) };
}
const bare = (slices) => slices.map(({ tape, cue, ...s }) => s);

{ // a file has one number, by what is in it
  const text = (t) => new TextEncoder().encode(t).buffer;
  assert.equal(await songId(text("a song")), await songId(text("a song"))); assert.notEqual(await songId(text("a song")), await songId(text("a sonh"))); assert.match(await songId(text("")), /^[0-9a-f]{24}$/);
}
{ // what is kept is there again: how it was read, and the file itself, which is put there only once
  const base = database(), songs = openSongs(base), { tape, slices } = await opened("a song.mp3", 40, { beats: [0.5, 1, 1.5], cut: true });
  assert.equal(await songs.keep(tape, slices), true); tape.voice = true; assert.equal(await songs.keep(tape, slices), true);
  assert.deepEqual(base.log, [`songs ${tape.id}`, `files ${tape.id}`, `songs ${tape.id}`], "read another way, the file stays where it is");
  assert.ok(!JSON.stringify([...base.has.songs.values()]).includes("samples"), "what is known of it is small");
  const later = openSongs(base), again = later.tape({ id: tape.id, name: "a song.mp3" });
  assert.ok(again.asleep && !again.lost && again.name === "a song.mp3", "its tape is there at once, asleep");
  const read = await again.told;
  assert.deepEqual([again.count, again.voice, again.cut, again.beats, again.seconds], [40, true, true, [0.5, 1, 1.5], 5]); assert.ok(again.asleep);
  assert.deepEqual(bare(read), bare(slices)); assert.ok(read.every((s, k) => s.tape === again && s.cue === k));
  const file = await later.file(tape.id); assert.equal(await file.text(), "a song.mp3, as a file"); assert.equal(file.name, "a song.mp3"); assert.equal(file.type, "audio/mpeg");
}
{ // a connection that was cut in between is made anew
  const base = database(), songs = openSongs(base), { tape, slices } = await opened("a song.mp3", 6);
  assert.equal(await songs.keep(tape, slices), true); base.cut();
  assert.ok(await songs.file(tape.id)); base.cut(); assert.equal((await songs.tape(tape).told).length, 6); base.cut(); assert.equal(await songs.keep(tape, slices), true);
  // and what is there but cannot be read is as good as gone
  base.has.songs.get(tape.id).slices = null; const broken = songs.tape(tape); assert.equal(await broken.told, null); assert.ok(broken.lost);
}
{ // those that nobody wants any more go
  const base = database(), songs = openSongs(base), all = await Promise.all(["one", "two", "three"].map((name) => opened(name, 8)));
  for (const { tape, slices } of all) await songs.keep(tape, slices);
  await songs.tidy(() => new Set([all[1].tape.id, "another"]));
  assert.deepEqual(await Promise.all(all.map(async ({ tape }) => [!!await songs.file(tape.id), !!await songs.tape(tape).told])), [[false, false], [true, true], [false, false]]);
  assert.deepEqual([...base.has.files.keys()], [all[1].tape.id], "the files as well, which take the room");
  let wanted = []; const going = songs.tidy(() => new Set(wanted)); wanted = [all[1].tape.id]; await going;
  assert.ok(await songs.file(all[1].tape.id), "one that is wanted only just now stays");
}
{ // no room, no database, or one that never answers: nothing breaks, and it is said
  const full = database({ room: 20 }), small = await opened("small", 4), large = await opened("a much larger one", 4), songs = openSongs(full);
  assert.equal(await songs.keep(small.tape, small.slices), true); assert.equal(await songs.keep(large.tape, large.slices), false, "there is no room"); assert.deepEqual([...full.has.songs.keys()], [small.tape.id], "and nothing half of it stays");
  for (const none of [null, database({ opens: false }), { open() { throw new Error("denied"); } }]) {
    const songs = openSongs(none, { patience: 30 }), tape = songs.tape({ id: "x", name: "gone.mp3" });
    assert.equal(await songs.keep(small.tape, small.slices), false); assert.equal(await tape.told, null); assert.ok(tape.lost && !tape.asleep); assert.equal(await songs.file("x"), null); await songs.tidy(() => new Set());
  }
  assert.equal(await openSongs().keep(small.tape, small.slices), false, "nor does Node have one");
}
{ // a painting says where in which song each of its pieces is from, and finds them again
  const one = await opened("one", 60), two = await opened("two", 20), sung = { kind: "note", note: 62, db: -20 }, rest = { kind: "quiet" };
  const painting = [...one.slices.slice(10, 20), rest, rest, ...one.slices.slice(12, 15), sung, ...two.slices.slice(0, 4), ...one.slices.slice(15, 17)], kept = cuesOf(painting);
  assert.deepEqual(kept, { songs: [{ id: one.tape.id, name: "one" }, { id: two.tape.id, name: "two" }], cues: [[0, 0, 10, 10], [0, 12, 12, 3], [1, 16, 0, 4], [0, 20, 15, 2]] });
  const tapes = [one.tape, two.tape], again = onTapes(bare(painting), tapes, kept.cues);
  assert.deepEqual(again.map((s) => [s.tape, s.cue]), painting.map((s) => [s.tape, s.cue])); assert.deepEqual(tapesOf(again), tapes);
  assert.deepEqual(cuesOf([sung, rest]), { songs: [], cues: [] }); assert.ok(!taped([sung, rest]));
  assert.equal(onTapes(bare(painting).slice(0, 5), tapes, kept.cues).length, 5, "cues beyond its end are nothing");
  // one that is lost is played from its notes, but the painting still knows where it was from
  one.tape.lost = true; assert.deepEqual(cuesOf(painting), kept); assert.deepEqual(tapesOf(painting), [two.tape]); assert.ok(taped(painting) && recorded(painting) && !recorded(painting.slice(0, 12))); assert.equal(recordingOf(painting.slice(0, 12)), null);
  // and so does the shelf, which passes over what is not in order
  const has = new Map(), store = { get length() { return has.size; }, key: (n) => [...has.keys()][n] ?? null, getItem: (k) => has.get(k) ?? null, removeItem: (k) => { has.delete(k); }, setItem: (k, v) => { has.set(k, String(v)); } };
  const shelf = openShelf(store), id = shelf.fresh(); shelf.keep(id, { at: 5, letters: "AAA", ...kept });
  assert.deepEqual([openShelf(store).get(id).songs, openShelf(store).get(id).cues], [kept.songs, kept.cues]);
  shelf.keep(id, { letters: "AAAB", ...cuesOf([sung]) }); assert.ok(!("songs" in openShelf(store).get(id)), "when the last piece of a song is taken back, it is not part of it any more");
  for (const wrong of [{ songs: kept.songs }, { songs: [{ id: 5, name: "x" }], cues: kept.cues }, { songs: kept.songs, cues: [[0, 1, 2]] }, { songs: kept.songs, cues: [[0, 1, 2, -3]] }, { songs: "x", cues: "y" }]) { has.set("see-your-slop:painting:v1:w", JSON.stringify({ at: 1, letters: "A", ...wrong })); assert.ok(!("cues" in openShelf(store).get("w"))); }
}
console.log("songs: all passed");
