// The time, for everything that moves on the stage. It is the browser's own, except while a film is made (film.js): then
// it stands still, and goes on by one picture at a time, however long each of them takes to draw.

let held = null;
/** The time in milliseconds, as performance.now() counts it. */
export const now = () => held ?? performance.now();
/** Hold it at this moment; null: it goes by itself again. */
export const hold = (at) => { held = at; };
/** Whether it is held. */
export const isHeld = () => held !== null;
