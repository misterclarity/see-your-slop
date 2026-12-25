// The example: a song that is there before anybody has opened one, so that there is something to see, to hear and to paint
// with. It is Shchedryk, the Ukrainian New Year's song by Mykola Leontovych that is known as Carol of the Bells, recorded for
// this page (tools/shchedryk.mjs). It is there as if somebody had opened it as a file. But what the page reads from the
// recording is written down already (shchedryk.js), so the song is drawn at once, and the recording itself, a megabyte,
// is only fetched when somebody plays it.

import { phrasesOf, unpackSound } from "./sound.js";
import { climb } from "./brush.js";
import { SOLIDS } from "./solid.js";
import { Tape } from "./tape.js";
import { laidAround } from "./painting.js";
import { BEATS, READ } from "./shchedryk.js";

/** What it is called, and what is said of it. */
export const NAME = "Carol of the Bells";
export const ABOUT = "Shchedryk, a Ukrainian New Year's song by Mykola Leontovych, known as Carol of the Bells, and recorded for this page";
const ID = "shchedryk";                       // its number among the songs. The files that somebody opened have other ones (songId in songs.js)
const LOOKS = ["ornaments", "stitches", "ribbon", "stitches", "ornaments"];      // a pattern for each of its five strokes: the ribbon where it is loudest

let song = null;                              // { tape, slices }, once it is wanted
function open() {
  if (song) return song;
  const tape = new Tape({ name: NAME, id: ID }), slices = unpackSound(READ).slices.map((slice, cue) => ({ ...slice, tape, cue }));
  tape.url = new URL("./shchedryk.mp3", import.meta.url).href;
  tape.count = slices.length; tape.beats = BEATS.map((t) => t / 1000); tape.told = Promise.resolve(slices);
  return song = { tape, slices };
}
/** The tape it is on, if this is its number, or null: a painting that somebody made with it finds it again so. */
export const tapeOfExample = (id) => (id === ID ? open().tape : null);

/** The example: { painting, slices }. As a painting, as painting.js describes one, in all three patterns; and all its slices, to paint with. */
export function example() {
  const { slices } = open(), painting = laidAround(slices, { song: true, way: climb });
  phrasesOf(painting.slices).forEach(({ from, to }, n) => painting.looks.fill(SOLIDS.indexOf(LOOKS[n % LOOKS.length]), from, to));
  return { painting, slices };
}
