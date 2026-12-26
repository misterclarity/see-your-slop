// The songs: sound files kept in this browser beside the paintings that were made with them (shelf.js), so that Play still
// plays the file when the page is opened again. They are too large for the place where the paintings lie, so they have the
// browser's database (IndexedDB). Nothing is sent anywhere. Where a page is given no database, or there is no room left, a
// song lasts until the page is closed, and what was painted with it is played from its notes from then on.
//
//   songs   { id, name, type, count, cut, voice, beats, slices }: what is known of a file: how it was read, and what was heard in it (see Tape in tape.js)
//   files   { id, bytes }: the file itself

import { Tape } from "./tape.js";

const NAME = "see-your-slop", STORES = ["songs", "files"];

/** A number for a file, from what is in it: the same whenever it is opened, and wherever it lies. */
export async function songId(bytes) {
  try { return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes), 0, 12), (n) => n.toString(16).padStart(2, "0")).join(""); }
  catch { return `${Date.now().toString(36)}-${bytes.byteLength.toString(36)}`; }      // a page that did not come over a safe connection cannot do that sum
}

/** Open the songs. `base` is the browser's indexedDB; null for none. One that does not open within so many milliseconds (`patience`) is taken for none. */
export function openSongs(base = own(), { patience = 5000 } = {}) {
  let opened = null;
  const open = () => opened ??= new Promise((ok, no) => {
    // Its time runs out in ten parts: a page that is busy for long does not take that for a database that is silent.
    let left = 10, late = 0;
    const wait = () => { if (left--) late = setTimeout(wait, patience / 10); else no(new Error("no answer")); }, asked = base.open(NAME, 1);
    wait();
    asked.onupgradeneeded = () => { for (const store of STORES) asked.result.createObjectStore(store, { keyPath: "id" }); };
    asked.onsuccess = () => { clearTimeout(late); const db = asked.result; db.onversionchange = db.onclose = () => { db.close(); opened = null; }; ok(db); };
    asked.onerror = () => { clearTimeout(late); no(asked.error); };
  }).catch((e) => { opened = null; throw e; });
  // Something is asked of the database, or put there. It is done once the whole of it is. An iPad can cut the connection of a page that was out of sight for a while, and says so only when it is used: then it is asked once more over a new one.
  const ask = async (stores, how, what, last = false) => {
    const db = await open();
    try { return await new Promise((ok, no) => { const t = db.transaction(stores, how), got = what(...stores.map((name) => t.objectStore(name))); t.oncomplete = () => ok(got && got.result); t.onerror = t.onabort = () => no(t.error); }); }
    catch (e) { if (last) throw e; db.close(); opened = null; return ask(stores, how, what, true); }
  };
  const tried = async (f, or) => { try { return base ? await f() : or; } catch { return or; } };
  const known = (id) => ask(["songs"], "readonly", (songs) => songs.get(id));
  return {
    /** Keep a song: its tape, and what was read from it. The file is only put there once. Resolves to whether it is kept. */
    keep: ({ id, name, file, count, cut, voice, beats }, slices) => tried(async () => {
      const there = await ask(["files"], "readonly", (files) => files.count(id)), bytes = there ? null : await file.arrayBuffer();
      const song = { id, name, type: file.type, count, cut, voice, beats, slices: slices.map(({ tape, cue, ...slice }) => slice) };
      await ask(STORES, "readwrite", (songs, files) => { songs.put(song); if (bytes) files.put({ id, bytes }); });
      return true;
    }, false),
    /**
     * The tape of a song that is kept, by its number and its name. It is asleep: what is known of it comes a moment later,
     * and the sound itself with wakeTape in audio.js. `told` resolves to what was read from it, on this tape, or to null if it is not here any more.
     */
    tape({ id, name, from }) {
      const tape = new Tape({ id, name, from });
      tape.told = tried(() => known(id), null).then((song) => {
        if (!song) { tape.lost = true; return null; }
        Object.assign(tape, { count: song.count, cut: song.cut, voice: song.voice, beats: song.beats });
        return song.slices.map((slice, cue) => ({ ...slice, tape, cue }));
      }).catch(() => { tape.lost = true; return null; });
      return tape;
    },
    /** The file of a song, or null. */
    file: (id) => tried(async () => { const [song, got] = [await known(id), await ask(["files"], "readonly", (files) => files.get(id))]; return song && got ? new File([got.bytes], song.name, { type: song.type }) : null; }, null),
    /** Take away all songs but those whose numbers `wanted()` gives. It is asked once it is known what is there, so that a song which comes in just then is not taken for an old one. */
    tidy: (wanted) => tried(async () => {
      const there = await ask(["songs"], "readonly", (songs) => songs.getAllKeys()), stay = wanted(), gone = there.filter((id) => !stay.has(id));
      if (gone.length) await ask(STORES, "readwrite", (songs, files) => { for (const id of gone) { songs.delete(id); files.delete(id); } });
    }),
  };
}
function own() { try { return globalThis.indexedDB || null; } catch { return null; } }
