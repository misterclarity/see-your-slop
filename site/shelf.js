// The shelf: what was painted and sung on this page, kept in this browser.
//
// Each painting has a place of its own in the browser's storage, under its number: the letters of its link (painting.js),
// when it was painted, how long it is, and a small picture of it. Nothing is sent anywhere, and there is no sound in it.
// Where a page is given no storage, such as inside another one, the shelf lasts until the page is closed. A browser may
// also clear away what a page keeps, for instance when nobody has been there for some time; the page says so.
//
//   { at, letters, seconds, strokes, laid, picture, songs, cues }
//   at        when it was last painted on, in milliseconds since 1970
//   letters   the painting, as packPainting makes it
//   seconds   how long it is, and `strokes` how many it has
//   laid      nobody painted it: it was sung to be drawn flat, or is a sound file, and is laid around whoever looks at it in 3D
//   picture   a data URL, or "" if there is none
//   songs     the sound files it was made with, [{ id, name, from }], which are kept in songs.js, `from` being the link that one was
//             opened from, if it was; and `cues`: which part of it is from where in them (cuesOf in tape.js). Only if there are any

const PLACE = "see-your-slop:painting:v1:", STAGE = "see-your-slop:on-stage:v1";

const own = () => { try { return globalThis.localStorage || null; } catch { return null; } };
const isKept = (e) => !!e && typeof e === "object" && typeof e.letters === "string" && e.letters !== "" && Number.isFinite(e.at);
const songsIn = ({ songs, cues }) => (Array.isArray(songs) && Array.isArray(cues) && songs.length && cues.length && songs.every((s) => s && typeof s.id === "string" && typeof s.name === "string") && cues.every((c) => Array.isArray(c) && c.length === 4 && c.every((v) => Number.isInteger(v) && v >= 0)) ? { songs: songs.map(({ id, name, from }) => ({ id, name, ...(typeof from === "string" && from && { from }) })), cues } : {});
const tidy = (e) => ({ ...songsIn(e), at: e.at, letters: e.letters, seconds: +e.seconds || 0, strokes: +e.strokes || 0, laid: !!e.laid, picture: typeof e.picture === "string" && e.picture.startsWith("data:image/") ? e.picture : "" });

/** Open the shelf. `store` keeps strings under names, as localStorage does; null for none. */
export function openShelf(store = own()) {
  const all = new Map();                               // number -> what is kept there
  let on = null, lasting = false, full = false;
  const set = (name, text) => { try { store.setItem(name, text); return true; } catch { return false; } };
  const unset = (name) => { try { store.removeItem(name); } catch { /* it is gone from here all the same */ } };
  const write = (id) => set(PLACE + id, JSON.stringify(all.get(id)));

  /** Read it again: another window may have painted something. */
  function read() {
    if (!store) return;
    try {
      const names = Array.from({ length: store.length }, (_, k) => store.key(k)).filter((name) => typeof name === "string" && name.startsWith(PLACE)), found = new Map();
      for (const name of names) { try { const e = JSON.parse(store.getItem(name)); if (isKept(e)) found.set(name.slice(PLACE.length), tidy(e)); } catch { /* not one of ours, or broken: it is left where it is */ } }
      all.clear(); for (const [id, e] of found) all.set(id, e);
      on = store.getItem(STAGE);
    } catch { store = null; }
  }
  read();
  if (store) { lasting = all.size > 0 || set(PLACE + "try", ""); unset(PLACE + "try"); }

  return {
    read,
    /** Whether what is put here is still there when the page is opened again. */
    get lasting() { return lasting; },
    /** Whether the last one found no room. */
    get full() { return full; },
    /** All of them, the newest first: [{ id, at, letters, ... }]. */
    list: () => [...all].map(([id, e]) => ({ id, ...e })).sort((a, b) => b.at - a.at || (a.id < b.id ? 1 : -1)),
    get: (id) => all.get(id) || null,
    /** A number that nothing here has yet. */
    fresh() { let n = Date.now(); while (all.has(n.toString(36))) n++; return n.toString(36); },
    /**
     * Put a painting in its place, or, with `id` of one that is there, what has changed of it. Where there is no more
     * room the oldest pictures go first: a painting without one can still be opened. No painting is ever removed to make
     * room. Returns whether it will be there when the page is opened again.
     */
    keep(id, e) {
      all.set(id, tidy({ ...all.get(id), ...e }));
      if (!store || !lasting) return false;
      full = false;
      if (write(id)) return true;
      const old = [...all].filter(([other, one]) => other !== id && one.picture).sort((a, b) => a[1].at - b[1].at);
      for (const [other, one] of old) { one.picture = ""; if (write(other) && write(id)) return true; }
      all.get(id).picture = "";
      full = !write(id);
      return !full;
    },
    /** Take one away. Returns what was there, to be put back with keep. */
    drop(id) { const e = all.get(id) || null; all.delete(id); full = false; if (store) unset(PLACE + id); return e; },
    /** What was last on the stage: its number, "" if the stage was cleared, null if nothing ever was. */
    get on() { return on; },
    set on(id) { on = id; if (store) set(STAGE, id); },
    /** Whether a name in the browser's storage is one of these: for its "storage" event. */
    mine: (name) => name === null || name.startsWith(PLACE),
  };
}
