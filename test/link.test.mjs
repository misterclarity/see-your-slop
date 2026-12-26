// Songs from a link (site/link.js): what a pasted address leads to, and fetching the file. The other sites are stood in for:
// what they answer here is what they answered when this was written. Run: node test/link.test.mjs
import assert from "node:assert/strict";
import { SOUND, addressIn, fetchSong, siteOf, songAt } from "../site/link.js";
import { Tape, cuesOf, onTapes } from "../site/tape.js";
import { openShelf } from "../site/shelf.js";
import { openSongs } from "../site/songs.js";

const fails = async (what, words) => { let e = null; try { await what(); } catch (x) { e = x; } assert.ok(e && e.shown, `it fails with words to show: ${e}`); assert.match(e.message, words); };
const at = (text) => addressIn(text).href, json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

// ---- what was pasted
assert.equal(at(" <https://example.org/a%20song.mp3> "), "https://example.org/a%20song.mp3"); assert.equal(at("example.org/a.mp3"), "https://example.org/a.mp3"); assert.equal(at("example.org:8443/a.mp3"), "https://example.org:8443/a.mp3");
assert.equal(at("http://example.org/a.mp3"), "https://example.org/a.mp3", "a page that came over a safe connection is given nothing over another one");
assert.equal(addressIn("http://example.org/a.mp3", { safe: false }).href, "http://example.org/a.mp3"); assert.equal(at("http://localhost:80/a.mp3"), "http://localhost/a.mp3");
await fails(() => at("  "), /^Paste a link/);
for (const none of ["white christmas", "a.mp3 b.mp3", "song", "file:///home/a.mp3", "javascript:alert(1)", "data:audio/wav;base64,AAAA", "https://", "mailto:a@example.org"]) await fails(() => at(none), /does not look like a link/);
assert.equal(siteOf("https://www.example.org/x"), "example.org");
assert.ok(["a.mp3", "A.WAV", "b.oga", "c.m4a", "d.webm"].every((name) => SOUND.test(name)) && !["a.mid", "mp3", "a.mp3.txt"].some((name) => SOUND.test(name)));

// ---- a file, and pages that are none
const nobody = () => { throw new Error("nobody is asked"); }, lead = (text, fetch = nobody) => songAt(addressIn(text), { fetch });
assert.deepEqual(await lead("https://example.org/some/My%20Song.mp3?x=1"), { url: "https://example.org/some/My%20Song.mp3?x=1", name: "My Song.mp3", from: "https://example.org/some/My%20Song.mp3?x=1" });
assert.equal((await lead("https://example.org/")).name, "example.org");
for (const [address, name] of [["https://www.youtube.com/watch?v=x", "YouTube"], ["https://youtu.be/x", "YouTube"], ["https://open.spotify.com/track/x", "Spotify"], ["https://soundcloud.com/a/b", "SoundCloud"], ["https://music.apple.com/x", "Apple Music"]]) await fails(() => lead(address), new RegExp(`^${name} plays its songs only`));
assert.equal((await lead("https://notyoutube.com/a.mp3")).name, "a.mp3");

// ---- GitHub: the page of a file, in every way it is linked
const RAW = "https://raw.githubusercontent.com/o/r/main/some/a%20song.mp3";
for (const page of ["blob", "raw", "blame"]) assert.deepEqual(await lead(`https://github.com/o/r/${page}/main/some/a%20song.mp3`), { url: RAW, name: "a song.mp3", from: `https://github.com/o/r/${page}/main/some/a%20song.mp3` });
assert.equal((await lead("https://github.com/o/r/raw/refs/heads/main/a.mp3")).url, "https://raw.githubusercontent.com/o/r/refs/heads/main/a.mp3");
await fails(() => lead("https://github.com/o/r"), /page of a repository/); await fails(() => lead("https://github.com/o/r/tree/main/songs"), /page of a repository/);
assert.deepEqual(await lead("https://www.dropbox.com/scl/fi/x/a.mp3?rlkey=k&dl=0"), { url: "https://dl.dropboxusercontent.com/scl/fi/x/a.mp3?rlkey=k", name: "a.mp3", from: "https://www.dropbox.com/scl/fi/x/a.mp3?rlkey=k&dl=0" });

// ---- the Internet Archive: a page with one recording, or several, each in several kinds of files
const files = (...result) => async (address) => { asked.push(address); return json({ result }); }; let asked = [];
const one = [{ name: "__ia_thumb.jpg", source: "original" }, { name: "take.flac", source: "original", size: "9000", length: "12.42", title: "A Take" }, { name: "take.ogg", source: "derivative", original: "take.flac", size: "100" }, { name: "take_64kb.mp3", source: "derivative", original: "take.flac", size: "200" }, { name: "take.mp3", source: "derivative", original: "take.flac", size: "400" }, { name: "take.png", source: "derivative", original: "take.flac" }];
assert.deepEqual(await lead("https://archive.org/details/an_item", files(...one)), { url: "https://archive.org/download/an_item/take.mp3", name: "A Take", seconds: 12.42, from: "https://archive.org/details/an_item/take.mp3" }, "of one recording the best MP3 is taken");
assert.deepEqual(asked, ["https://archive.org/metadata/an_item/files"]);
const two = [...one, { name: "disc 1/b side.mp3", source: "original", size: "300", length: "3:25", track: "1" }, { name: "take.txt", source: "original" }];
const list = (await lead("archive.org/details/an_item/", files(...two))).list;
assert.deepEqual(list.map(({ name, seconds, from }) => [name, seconds, from]), [["A Take", 12.42, "https://archive.org/details/an_item/take.mp3"], ["b side.mp3", 205, "https://archive.org/details/an_item/disc%201/b%20side.mp3"]]);
for (const { from } of list) assert.equal((await lead(from, files(...two))).from, from, "each of them has an address of its own");
assert.equal((await lead("https://archive.org/details/an_item/take.flac", files(...two))).url, "https://archive.org/download/an_item/take.mp3", "the page of one of its files is that recording");
assert.deepEqual((await lead("https://archive.org/details/an_item", files({ name: "b.mp3", source: "original", track: "2/9" }, { name: "a.mp3", source: "original", track: "10" }, { name: "c.mp3", source: "original", track: "1" }))).list.map((s) => s.name), ["c.mp3", "b.mp3", "a.mp3"], "they come in the order of the record");
assert.equal((await lead("https://archive.org/details/film", files({ name: "f.mpeg", source: "original", size: "9" }, { name: "f.mp4", original: "f.mpeg", size: "900" }, { name: "f_512kb.mp4", original: "f.mpeg", size: "90" }))).url, "https://archive.org/download/film/f_512kb.mp4", "of a film the smallest will do");
assert.equal((await lead("https://archive.org/download/an_item/disc%201/b%20side.mp3")).name, "b side.mp3", "a file needs no question");
await fails(() => lead("https://archive.org/details/words", files({ name: "a.pdf", source: "original" })), /no sound file on that page/);
for (const odd of [async () => json({}), async () => json({ error: "x" }), async () => json("x", 503), async () => { throw new TypeError("no"); }, async () => new Response("<html>")]) await fails(() => lead("https://archive.org/details/nothing", odd), /did not say what is on that page/);

// ---- Wikimedia Commons and the Wikipedias
const info = (videoinfo, more = {}) => async (address) => { asked.push(address); return json({ query: { pages: [videoinfo ? { title: "File:x", videoinfo: [videoinfo], ...more } : { missing: true, ...more }] } }); };
const ogg = { url: "https://upload.wikimedia.org/wikipedia/commons/c/c8/Example_one.ogg?utm_source=commons.wikimedia.org&utm_content=original", mime: "application/ogg", derivatives: [{ src: "https://upload.wikimedia.org/t/Example_one.ogg.mp3", type: "audio/mpeg", bandwidth: 180336 }] };
asked = [];
for (const page of ["https://commons.wikimedia.org/wiki/File:Example_one.ogg", "https://commons.m.wikimedia.org/wiki/File:Example_one.ogg", "https://commons.wikimedia.org/w/index.php?title=File:Example_one.ogg", "https://commons.wikimedia.org/wiki/Main_Page#/media/File:Example_one.ogg"]) assert.deepEqual(await lead(page, info(ogg)), { url: ogg.derivatives[0].src, name: "Example one.ogg", from: "https://commons.wikimedia.org/wiki/File%3AExample_one.ogg" }, page);
assert.ok(asked.every((address) => address.startsWith("https://commons.wikimedia.org/w/api.php?") && new URL(address).searchParams.get("titles") === "File:Example_one.ogg" && new URL(address).searchParams.get("origin") === "*"), "it may only answer a page that says where it is from");
assert.equal((await lead("https://uk.wikipedia.org/wiki/Файл:Щедрик.mp3", info({ url: "https://upload.wikimedia.org/a/Щедрик.mp3", mime: "audio/mpeg", derivatives: [{ src: "https://upload.wikimedia.org/a.ogg", type: "audio/ogg" }] }))).url, "https://upload.wikimedia.org/a/Щедрик.mp3", "one that is an MP3 is taken as it is");
assert.equal((await lead("https://commons.wikimedia.org/wiki/File:A.webm", info({ url: "https://upload.wikimedia.org/A.webm", mime: "video/webm", derivatives: [{ src: "https://upload.wikimedia.org/A.720p.webm", type: "video/webm", bandwidth: 9 }, { src: "https://upload.wikimedia.org/A.120p.webm", type: "video/webm", bandwidth: 2 }] }))).url, "https://upload.wikimedia.org/A.120p.webm");
assert.equal((await lead("https://upload.wikimedia.org/wikipedia/commons/c/c8/Example.ogg")).name, "Example.ogg", "and the file itself needs no question");
await fails(() => lead("https://en.wikipedia.org/wiki/Shchedryk"), /page, not a sound file/); await fails(() => lead("https://commons.wikimedia.org/wiki/File:A.jpg"), /page, not a sound file/);
await fails(() => lead("https://commons.wikimedia.org/wiki/File:Nothing.ogg", info(null)), /no such file on commons\.wikimedia\.org/); await fails(() => lead("https://commons.wikimedia.org/wiki/File:A.ogg", async () => new Response("slow down", { status: 429 })), /did not answer/);

// ---- fetching a file
const song = { url: "https://www.example.org/files/a.mp3", name: "A Song" }, bytes = Uint8Array.from({ length: 1000 }, (_, i) => i * 7), pieces = (n, { broken = false } = {}) => new ReadableStream({ start(c) { for (let i = 0; i < n; i++) c.enqueue(bytes.slice(i * 100, i * 100 + 100)); if (broken) c.error(new TypeError("gone")); else c.close(); } });
const gives = (body, headers = {}, status = 200) => async () => new Response(body, { status, headers });
{
  const told = [], file = await fetchSong(song, { fetch: gives(pieces(10), { "content-type": "audio/mpeg", "content-length": "1000" }), progress: (part) => told.push(part) });
  assert.deepEqual([file.name, file.type, file.size], ["A Song", "audio/mpeg", 1000]); assert.deepEqual(new Uint8Array(await file.arrayBuffer()), bytes); assert.equal(told[0], 0); assert.equal(told.at(-1), 1); assert.ok(told.length === 11 && told.every((part, i) => !i || part >= told[i - 1]), "it says how far it is");
}
{ const told = [], file = await fetchSong(song, { fetch: gives(pieces(3)), progress: (part) => told.push(part) }); assert.ok(file.size === 300 && told.every((part) => part === null), "nobody knows how large it is"); assert.equal(file.type, "audio/mpeg", "its kind is seen from its name"); }
assert.equal((await fetchSong({ url: "https://example.org/x?file=1", name: "b.flac" }, { fetch: gives("abc", { "content-type": "application/octet-stream" }) })).type, "audio/flac"); assert.equal((await fetchSong({ url: "https://example.org/x", name: "Vol.2" }, { fetch: gives("abc", { "content-type": "application/ogg" }) })).type, "application/ogg");
{ const file = await fetchSong(song, { fetch: async () => ({ ok: true, headers: new Headers(), body: null, arrayBuffer: async () => bytes.buffer }) }); assert.equal(file.size, 1000, "a browser that gives no pieces gives the whole"); }
await fails(() => fetchSong(song, { fetch: async () => { throw new TypeError("Failed to fetch"); } }), /^example\.org did not give the file to this page\. .* choose Open a sound file\.$/);
for (const [status, words] of [[404, /^There is no file at that address on example\.org/], [410, /no file at that address/], [403, /does not give this file to everybody/], [500, /answered with an error \(500\)/]]) await fails(() => fetchSong(song, { fetch: gives("", {}, status) }), words);
await fails(() => fetchSong(song, { fetch: gives("<html>", { "content-type": "text/html; charset=utf-8" }) }), /leads to a page, not to a sound file/);
await fails(() => fetchSong(song, { fetch: gives(pieces(10, { broken: true })) }), /did not come through to the end/);
{ let read = 0; const long = new ReadableStream({ pull(c) { read++; c.enqueue(new Uint8Array(1000)); } }); await fails(() => fetchSong(song, { fetch: gives(long), most: 5000 }), /too large to open here/); assert.ok(read < 20, "it stops where it has become too large"); }
await fails(() => fetchSong(song, { fetch: gives("abc", { "content-length": "2000000" }), most: 1e6 }), /Choose one under 1 megabytes/);
{ const stop = new AbortController(), way = fetchSong(song, { signal: stop.signal, fetch: async (_, { signal }) => new Response(new ReadableStream({ start(c) { signal.addEventListener("abort", () => c.error(signal.reason)); } })) }); setTimeout(() => stop.abort(), 10); await assert.rejects(way, (e) => e.name === "AbortError" && !e.shown); }

// ---- a song keeps the link that it is from
{
  const from = "https://example.org/a.mp3", linked = new Tape({ id: "a", name: "a.mp3", from }), file = new Tape({ id: "b", name: "b.mp3" }), slices = [linked, linked, file].map((tape, cue) => ({ kind: "note", note: 60, tape, cue })), kept = cuesOf(slices);
  assert.deepEqual(kept.songs, [{ id: "a", name: "a.mp3", from }, { id: "b", name: "b.mp3" }]);
  const all = new Map(), store = { get length() { return all.size; }, key: (n) => [...all.keys()][n], getItem: (k) => all.get(k) ?? null, setItem: (k, v) => all.set(k, v), removeItem: (k) => all.delete(k) }, shelf = openShelf(store);
  shelf.keep("x", { at: 1, letters: "AAAB", ...kept }); const again = openShelf(store).get("x"); assert.deepEqual(again.songs, kept.songs);
  shelf.keep("y", { at: 2, letters: "AAAB", songs: [{ id: "a", name: "a.mp3", from: 5 }], cues: [[0, 0, 0, 1]] }); assert.deepEqual(shelf.get("y").songs, [{ id: "a", name: "a.mp3" }]);
  const songs = openSongs(null), tape = songs.tape(again.songs[0]); assert.equal(tape.from, from); assert.equal(onTapes([{ kind: "note" }], [tape], [[0, 0, 0, 1]])[0].tape.from, from);
  await tape.told; assert.ok(tape.lost); assert.match(tape.gone, /Open its link again to hear it/); const other = songs.tape(again.songs[1]); await other.told; assert.match(other.gone, /Open the file again to hear it/);
}
console.log("link: all passed");
