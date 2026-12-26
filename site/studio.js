// The studio: painting in 3D, from the first tap to the finished painting.
//
// It listens, asks the stage where the eye was at each eighth of a second, and lays the sound there (painting.js,
// brush.js, solid.js); the stage shows it (stage.js). While the painter walks the brush is up, so that each stroke is
// painted from one place. What is painted goes on the shelf by itself (shelf.js). The page around it is index.html: it
// has the buttons, reads sound files, shows what is on the shelf, and says what to do with the painting: draw it flat,
// count what is in it, share it, save it.
//
// A sound file is laid around the painter as it is, and can be painted with. Until somebody opens one, or paints, a song that
// came with the page is there in the same way (example.js). What comes from a file is played from the file (tape.js), what was
// sung here from its notes. A song can be longer than what the stage can show at a time. Then the part of it that is heard is
// on the stage, with a minute and a half of what came before.
//
// The same stage shows programs (strand.js), in the same patterns, by day, by night and in the disco. A program can be
// looked at and heard (tune.js, band.js), and each of its motifs can be opened, so that its statement hangs there, character
// by character (unfold.js). What is painted waits meanwhile, and comes back when the page turns to sound again.

import { PHRASE_GAP, PLAY_RATE, SLICE, SoundReader, beatOf, levelsOf, loudOf, noteColours, roundOf, rounds, sayAt, soundAround, synth } from "./sound.js";
import { cuesOf, onTapes, placeOn, recordedIn, recordingOf, taped, tapesOf } from "./tape.js";
import { openEar, playSound, prime, wakeAll } from "./audio.js";
import { BAR, BEAT } from "./tune.js";
import { BAND_RATE, soundOf } from "./band.js";
import { KnownMusic, LiveMusic } from "./live.js";
import { EYE, Path, standOf, strokesOf } from "./brush.js";
import { SOLIDS, TOGETHER, partsOf, symbolsOf } from "./solid.js";
import { partsOf as garlandOf } from "./strand.js";
import { Go, LONGEST, MOST, blank, inLook, join, laidAround, packPainting, takeBack, trimmed, unpackPainting } from "./painting.js";
import { allows, askSensors, createStage } from "./stage.js";
import { timeOf } from "./disco.js";
import { ABOUT, NAME, example, tapeOfExample } from "./example.js";
import { glbOf, stlOf } from "./model.js";
import { RATE, dieAway, twice } from "./film.js";
import { caption, fade } from "./scroll.js";
import * as clock from "./clock.js";

/**
 *   $                finds an element of the page by its id
 *   shelf            where paintings are kept (shelf.js)
 *   songs            and the sound files that they were made with (songs.js)
 *   changed(why)     there is another painting, or none. why: "painted" here, "taken" from a sound, from a "link",
 *                    "kept" on the shelf, the "example", "cleared", or brought "back" by Undo
 *   kept()           something on the shelf has changed
 *   busy(what)       "ear" and "file" while painting, "play" while playing, "open" while the sound for that is fetched, "live" while the disco goes by the music in the room, "" when nothing goes on
 */
export function createStudio({ $, shelf, songs, changed = () => {}, kept = () => {}, busy = () => {} }) {
  let base = blank(), guest = "";                  // what is painted and finished. guest: nobody painted it here, it is a "sound" laid around the painter, or the "example"
  let id = null, floor = 0, known = "";            // its number on the shelf, or null; how many strokes it had when it was taken from there; and what is there, as far as this page knows
  let away = null;                                 // what was on the stage before that was cleared, or made room for a new painting (`made`)
  let own = null;                                  // while the example is there, which brings a look of its own: the look that was chosen here
  let source = null;                               // a sound to paint with: { name, slices, at }. at: how much of a song has been painted with already
  let laid = null, shown0 = 0, start = 0;          // the painting as it was laid out last (redraw); the slice from which on it is on the stage; and the one that Play begins with
  let doing = null;                                // what is going on: { kind: "ear" | "file" | "play" | "open" | "live", ... }
  let stage = null, coming = null, full = false, shown = false, awake = null, turning = false;
  let chosen = null;                               // the symbol the view goes round, one of symbols()
  let filming = false;                             // whether the stage is being drawn for a film (reel)
  let poster = "";                                 // what is said of a song that fills the window and waits for its Play button, as it does for whoever follows a link to it (see present)
  let program = null, other = null;                // a program that is shown in place of the painting (see weave), and the look of the side that is not shown
  let within = null;                               // a motif of the program that was opened: its statement hangs there now, as if it were a program (see enter)
  const paths = [], area = $("stage"), view = $("stage-view"), hand = $("stage-hand");
  const picked = (name) => document.querySelector(`input[name="${name}"]:checked`).value;
  const look = () => Math.max(0, SOLIDS.indexOf(picked("solid"))), byPress = () => picked("brush") === "press", thread = () => $("st-thread").checked, night = () => picked("sky") === "night", disco = () => $("st-disco").getAttribute("aria-pressed") === "true";
  // The black thread is there only in stitches and ornaments: whether any stroke is in one of these, or the next would be.
  const threads = () => look() !== 0 || (!program && base.looks.some((n, k) => n !== 0 && base.slices[k].kind !== "quiet"));
  const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  let fading = 0;
  const say = (words, { passing = false } = {}) => {
    clearTimeout(fading);
    $("stage-say").textContent = words; $("stage-say").hidden = !words;
    if (passing) fading = setTimeout(() => { $("stage-say").hidden = true; }, 7000);      // nothing lies over the view while someone paints
  };
  const empty = () => (program ? !program.hung.signs.length : !base.slices.length), painting = () => !!doing && (doing.kind === "ear" || doing.kind === "file"), dancing = () => !!doing && doing.kind === "live", how = () => ({ thread: thread(), night: night(), disco: disco() });

  // ------------------------------------------------------------- showing
  const AHEAD = 240;                                // so much of what is still to come is on the stage already when a long one plays: half a minute
  // Which part of a long painting is on the stage: MOST slices of it, with those before and after this one. Returns whether that is another part than before.
  function near(at) {
    const over = laid.many - MOST, to = over <= 0 ? 0 : Math.max(0, Math.min(Math.ceil(over / TOGETHER), Math.floor((at + AHEAD - MOST) / TOGETHER))) * TOGETHER;
    if (to === shown0) return false;
    shown0 = to;
    return true;
  }
  const inPart = ({ from, to }) => from >= shown0 && to <= shown0 + MOST;
  // Hand the parts of it to the stage. Those of a stroke are worked out when it comes on.
  function putUp() {
    const { strokes, levels, beats } = laid;
    stage.painting.show(strokes.flatMap((s) => (s.to <= shown0 || s.from >= shown0 + MOST ? [] : (s.parts ??= partsOf(s, levels, { beats, closed: s.closed, path: pathOf(s), thread: thread() })).filter(inPart))));
  }
  const pathOf = (s) => (paths[s.nth] ??= new Path(s.nth)).lay(s.slices, s.eyes, { closed: s.closed ?? true, on: s.on });
  // Lay out the painting as it is now, and hand its parts to the stage. While it is being painted this happens eight
  // times a second; what has not changed is not worked out again (Path in brush.js, the keys in solid.js).
  function redraw() {
    const go = doing && doing.go, all = go ? trimmed(join(base, go.painted())) : base;
    if (!stage) return all;
    stage.painting.score(program ? program.tune.places : null);
    if (program) { stage.keepTime(within ? null : BEAT); stage.painting.show(garlandOf(program.hung, { look: look(), black: thread() })); return all; }
    const levels = levelsOf(all.slices), beat = go ? null : beatOf(all.slices), beats = new Set(beat ? beat.beats : []), strokes = strokesOf(all);
    if (!go) stage.keepTime(beat && beat.period);          // while it is being painted, the disco keeps the time it has
    const last = strokes[strokes.length - 1], growing = !!go && !go.up && !!last && last.from >= base.slices.length && all.slices.length - last.to < PHRASE_GAP;
    if (go) doing.closed = strokes.length - (growing ? 1 : 0);
    paths.length = Math.min(paths.length, strokes.length);
    for (const s of strokes) s.closed = !(growing && s === last);
    laid = { strokes, levels, beats, many: all.slices.length };
    if (!go) near(shown0 + MOST - AHEAD);                   // it stays where it is, if there is that much
    else if (near(all.slices.length) && !doing.told) { doing.told = true; say("The stage shows two minutes at a time. What came before is still in the painting.", { passing: true }); }
    putUp();
    if (growing) stage.painting.hear(all.slices.length - 1);
    // the thread runs from the end of what is laid to the needle
    if (growing) { const p = pathOf(last), n = p.n * 3; stage.needle.from = { t: doing.start + doing.count * SLICE * 1000, far: Math.hypot(p.at[n] - EYE[0], p.at[n + 1] - EYE[1], p.at[n + 2] - EYE[2]) }; } else stage.needle.from = null;
    return all;
  }
  function settled(why) {
    if (stage) { stage.letGo(); if (why !== "painted") stage.painting.hear(null); }
    redraw(); dress(); if (why === "painted") keep(); changed(why);
    if (stage && !stage.inside) stage.reframe();
  }

  // ------------------------------------------------------------- what is kept
  // What is painted goes on the shelf by itself: with every stroke that is finished or taken back. More strokes go to
  // the same place there. But what is there never gets smaller than it was when it was taken from there: if that much
  // is taken back, what is left gets a place of its own. So it does if another window has gone on with the same painting.
  function keep(p = base) {
    if (guest) return;
    const many = strokesOf(p).length;
    if (many < floor || !ours()) { id = null; floor = 0; }
    if (!many) { if (id) shelf.drop(id); id = null; shelf.on = ""; kept(); return; }
    const letters = packPainting(p, { ...how(), whole: true });
    if (id && letters === known) { shelf.on = id; return; }
    id ??= shelf.fresh(); known = letters;
    shelf.keep(id, { at: Date.now(), letters, seconds: p.slices.length * SLICE, strokes: many, laid: false, ...cuesOf(p.slices) });
    shelf.on = id; kept(); snap();
  }
  const ours = () => { const there = id && shelf.get(id); return !!there && there.letters === known; };
  // It is given another look. The painting is the same, and so is the time it was painted.
  function relook() { if (program || painting() || !ours()) return; known = packPainting(base, { ...how(), whole: true }); shelf.keep(id, { letters: known }); snap(1200); }
  // Its picture for the shelf is made a moment later, when nothing else goes on.
  let soon = 0, stale = false;
  function snap(wait = 400) {
    clearTimeout(soon); stale = true;
    soon = setTimeout(() => {
      if (!stale || !id || !stage || program || empty() || doing || filming || stage.wearing) return;      // stop() asks again, and so do weave() and a film when it is done
      stale = false; const picture = stage.snap(288, 216);
      if (picture) { shelf.keep(id, { picture }); kept(); }
    }, wait);
  }
  /** Show the stage so: with or without the thread, by day or by night, in the disco or not. */
  function light(so) { $("st-thread").checked = so.thread; document.querySelector(`input[name="sky"][value="${so.night ? "night" : "paper"}"]`).checked = true; dance(so.disco); }
  const whole = () => ({ ...how(), solid: picked("solid"), mix: $("st-mix").checked });      // and in which pattern
  /** Show a painting as it was left. */
  function wear(got) {
    const looks = got.looks.filter((_, k) => got.slices[k].kind !== "quiet");
    if (looks.length) { document.querySelector(`input[name="solid"][value="${SOLIDS[looks[0]]}"]`).checked = true; $("st-mix").checked = looks.some((n) => n !== looks[0]); }
    light(got);
    return looks.length > 0;
  }
  // Something else comes on the stage: a painting, or none. The example takes the look that it brought along with it.
  function stand(got, { from = "", at = null, sound = null } = {}) {
    if (own) { light(own); own = null; }
    if (from === "example") own = how();
    base = got ? { slices: got.slices, eyes: got.eyes, looks: got.looks } : blank(); guest = from; id = at; source = sound; shown0 = start = 0;
    floor = at ? strokesOf(base).length : 0; known = at ? shelf.get(at).letters : "";
  }
  /** One from the shelf. Returns whether it could be opened. */
  function bring(which) {
    const one = shelf.get(which), got = one && unpackPainting(one.letters);
    if (!got || !got.slices.length) return false;
    stop();
    const here = tapesOf([base, away && away.base, source].flatMap((of) => (of ? of.slices : []))), tapes = (one.songs || []).map((song) => here.find((tape) => tape.id === song.id) || tapeOfExample(song.id) || songs.tape(song));
    if (tapes.length) got.slices = onTapes(got.slices, tapes, one.cues);
    away = null;
    stand(got, { from: one.laid ? "sound" : "", at: which, sound: one.laid ? { name: tapes.length ? tapes[0].short : "what you sang", slices: got.slices } : null });
    wear(got); shelf.on = which;
    settled("kept"); hint(); idle();
    if (!one.picture) snap();
    if (tapes.length) recall(tapes, one);
    return true;
  }
  // What is known of the songs that a painting was made with comes a moment later: how long they are, and their beat. With
  // the last of them it can then be painted on, from where that was stopped.
  async function recall(tapes, { laid, cues }) {
    const which = id, [last, , cue, n] = cues.at(-1), read = await Promise.all(tapes.map((tape) => tape.told)), slices = read[last];
    if (id !== which) return;
    if (!laid && !source && slices) source = { name: tapes[last].short, slices, at: cue + n < slices.length - 8 ? cue + n : 0 };
    dress(); if (!doing) { hint(); idle(); } kept();
  }
  /** The example: a song, to be played or painted with. It is nobody's, so it is not kept, and makes room for the first stroke. */
  function lend() {
    stop(); if (!guest) away = null;
    const { painting, slices } = example();
    stand(painting, { from: "example", sound: { name: NAME, slices } }); light({ thread: true, night: true, disco: true });
    settled("example"); hint(); idle();
  }
  /** Step into what is there, or, if nothing is, into the example, and play it. Call it in a tap. */
  function tour() {
    if (!stage) return;
    if (!program && empty()) lend();
    if (poster) { poster = ""; feel({ ask: false }); stage.view(true); hand.focus({ preventScroll: true }); } else open();
    play();
  }
  /**
   * A song by itself, over the whole window and seen from outside, with a button that plays it: for whoever follows a link to
   * it. It is the one on the stage, of which `words` are said, or without any the example. Its file is fetched meanwhile, so
   * that it begins at once. Resolves to whether it is there.
   */
  async function present(words = "") {
    close(); if (!words) lend(); poster = words || `${ABOUT}.`;
    wakeAll(base.slices, songs.file);
    await open();
    if (!stage) close();
    return !!stage;
  }
  /** What the stage shows when the page is opened: what was there when it was left, and for someone who is here for the first time the example. `letters`: a painting to fall back on. */
  function begin(letters = "") {
    if (shelf.on && bring(shelf.on)) return;
    if (letters && fromLink(letters)) return;
    if (shelf.on === null) lend();
  }
  /**
   * Show a program in place of the painting: { hung, tune, later, tell, name }, from hang in strand.js and tuneOf in tune.js;
   * later(sign), its tune from the function of this sign on; tell(sign), what is said of a sign that was tapped; name(nth),
   * what a strand is called; and open(sign), what is inside a sign, for enter(). Null shows the painting again. `anew`: it is another program, and not the last one with a change in it.
   * Programs and paintings each have a look of their own, and find it again.
   */
  function weave(next, { anew = true } = {}) {
    const turned = !!next !== !!program;
    stop(); leave({ quietly: true });
    if (turned) {
      const now = whole(), so = other || { solid: SOLIDS[0], thread: true, night: true, disco: false, mix: false };      // the first time, a ribbon that glows in the dark
      document.querySelector(`input[name="solid"][value="${so.solid}"]`).checked = true; $("st-mix").checked = so.mix; light(so); other = now;
    }
    program = next;
    if (stage) {
      stage.letGo(); stage.painting.hear(null); stage.lean = program ? 0.52 : 0.3; redraw();
      if (turned || anew) stage.view(stage.inside, { slowly: false }); else stage.reframe();
      if (full && (turned || anew)) stage.standAt(null);
      if (!program && stale) snap();
    }
    dress(); hint(); idle();
  }
  /** Go to a sign of the program: step in and stand before it, with what follows it to the right. Call it in a tap. */
  async function visit(sign) {
    if (!program) return;
    await open();
    const { signs } = program.hung, next = signs[signs.indexOf(sign) + 1];
    if (!stage || !full || !signs.includes(sign)) return;
    stage.letGo(); stage.face(next ? sign.at.map((v, q) => (v + next.at[q]) / 2) : sign.at); dress();
    say(program.tell(sign.item), { passing: true });
  }
  // ------------------------------------------------------------- inside a motif
  const STILL = { notes: [], places: null, parts: [], long: 0 };      // nothing is played there; and its tiles are lit like the slices of a painting, one after the other
  /**
   * Open a motif of the program, the one that the view goes round if none is named: in place of the program its statement
   * hangs there, a tile for every character, where the view is turned to. It unrolls from left to right. leave() shows the
   * program again. Everything else works as before, with a tile in place of a motif. Returns whether there is anything in it.
   */
  function enter(sign = chosen) {
    const found = sign && program && !within && program.open ? program.open(sign.item) : null;
    if (!found || !stage) return false;
    if (!dancing()) stop();
    const over = stage.wearing ? [0.1, 0.1] : [90, $("st-set").getClientRects().length ? 132 : 72].map((n) => n / view.clientHeight);      // the words, and one row of buttons or two
    const set = { yaw: stage.heading, ...stage.reach, above: over[0], below: over[1] };      // where it hangs, and how much of it the view can hold
    within = { outer: program, sign, held: !!chosen, was: stage.where(), set, found, since: still() ? null : clock.now() };
    stage.painting.hear(null); stage.painting.aside(true); stage.rug = false;
    unfolded(); stage.painting.reveal(still() ? null : -1); redraw();
    stage.arrive({ ...set, ...program.hung });
    hint(); dress();
    return true;
  }
  // Its statement, hung up for the pattern that is chosen.
  const unfolded = () => { const { found, set } = within; program = { hung: found.lay({ ...set, woven: look() === 0 }), tune: STILL, tell: found.tell, name: () => "", shared: false }; };
  // It unrolls: all of it within a second and a half.
  function unroll(now) {
    const many = program.hung.signs.length, k = Math.floor((now - within.since) / Math.min(1500, 400 + many * 12) * many);
    if (k < many) stage.painting.reveal(k); else { stage.painting.reveal(null); within.since = null; }
  }
  /** Go back out to the program, to the motif that was opened. `quietly`: something else will be shown at once. */
  function leave({ quietly = false } = {}) {
    if (!within) return;
    const { outer, sign, held, was } = within;
    if (!dancing()) stop();
    within = null; program = outer; stage.painting.reveal(null); stage.painting.hear(null); stage.letGo(); stage.painting.aside(false); stage.rug = true;
    if (quietly) return;
    redraw();
    if (held) chosen = sign;
    stage.backTo(was, held ? sign : null);
    hint(); dress();
  }

  // What clear() or room() took away comes back.
  function again() {
    const was = away; away = null;
    own = was.guest === "example" ? how() : null;
    ({ base, guest, id, floor, known, source } = was); light(was.so);
    if (id && !shelf.get(id)) keep(); else if (id) shelf.on = id;
    settled("back"); hint(); idle();
  }
  const state = () => ({ base, guest, id, floor, known, source, so: how() });

  // The first time it is wanted: load A-Frame and build the stage.
  function ready() {
    return coming ??= (async () => {
      say(poster && source ? `Loading ${source.name}.` : "Loading the 3D stage.");
      try { stage = await createStage(view, hand, { frame, press: pressed, undo: back, steered: hint, worn: (on) => { if (!on && within) stage.arrive({ ...within.set, ...program.hung, slowly: false }); hint(); dress(); }, tap: tapped, deeper: () => enter(), loose: () => { chosen = null; hint(); dress(); } }); }
      catch (e) {
        coming = null;
        say(e.cannot ? "This browser cannot draw in 3D. Choose Flat instead." : "The 3D stage could not be loaded. Check the connection and reload the page, or choose Flat.");
        throw e;
      }
      stage.headset().then((yes) => { $("st-headset").hidden = !yes; });
      stage.night(night(), { slowly: false }); stage.disco(disco(), { slowly: false });
      redraw(); stage.view(false, { slowly: false });
      rest(); idle(); dress(); if (stale) snap();
    })();
  }
  // The stage in the page stands still while it is out of sight.
  let inSight = true, held = false;
  const rest = () => { if (stage) stage.rest(!shown || held || (!full && !inSight)); };
  if ("IntersectionObserver" in window) new IntersectionObserver((all) => { inSight = all[all.length - 1].isIntersecting; if (!inSight && !full && dancing()) stop(); rest(); }).observe(view);      // nor does the page listen to the room for what is not seen
  const idle = () => { if (!full && !dancing()) say(program ? "" : empty() ? "Nothing is painted yet." : guest === "example" ? `An example: ${NAME}. What you open or paint takes its place.` : ""); };

  // ------------------------------------------------------------- the whole window
  // While the stage takes the window, the rest of the page is out of reach.
  function aside(on) {
    for (let e = area; e !== document.body; e = e.parentElement) for (const other of e.parentElement.children) if (other !== e && !/^(DIALOG|SCRIPT|STYLE)$/.test(other.tagName)) other.inert = on;
    document.documentElement.style.overflow = on ? "hidden" : "";
  }
  async function wake() {
    try {
      if (!full || awake || !navigator.wakeLock || !allows("screen-wake-lock")) return;
      const lock = await navigator.wakeLock.request("screen");
      if (!full) { lock.release(); return; }
      awake = lock; lock.addEventListener("release", () => { if (awake === lock) awake = null; });
    } catch { /* the screen may go dark; nothing else depends on it */ }
  }
  /** Open it over the whole window. Call it in a tap: iPads and iPhones then ask whether the page may feel the device turn. */
  async function open() {
    if (full) return;
    const sensors = askSensors({ ask: !poster });
    full = true; area.classList.add("full"); hand.tabIndex = 0; aside(true); wake(); dress();
    try { await ready(); } catch { return; }       // the words that say so stay up, with the way back
    if (!full) return;
    stage.open(true); rest();
    if (poster) stage.view(false, { slowly: false }); else { sensors.then((may) => { if (may) stage.sense(); }); stage.view(true); }
    hint(); dress(); if (!poster) hand.focus({ preventScroll: true });
  }
  // From now on the view turns with the device, if it may. Whoever came to hear the example is not asked for that (`ask`); it waits until they paint.
  const feel = (how) => askSensors(how).then((may) => { if (may) stage.sense(); });
  function close() {
    if (!full) return;
    stop();
    if (within) { leave({ quietly: true }); redraw(); }
    if (stage && stage.wearing) stage.takeOff();
    full = false; poster = ""; area.classList.remove("full"); more(false); hand.tabIndex = -1; aside(false);
    if (awake) awake.release().catch(() => {});
    if (stage) { stage.open(false); stage.view(false, { slowly: false }); rest(); idle(); }
    dress(); kept();
    view.scrollIntoView({ block: "nearest" });
    $($("stage-open").hidden ? "stage-example" : "stage-open").focus({ preventScroll: true });
  }
  const more = (on) => { $("stage-bar").classList.toggle("open", on); $("st-more").setAttribute("aria-expanded", String(on)); $("st-more").textContent = on ? "Less" : "More"; };

  // An iPad pauses its own music while a page listens, so that has to come from somewhere else.
  const listens = () => `Listening to the room. ${still() ? "This device asks for less motion, so nothing moves, but" : "Play music on another device, or make some: everything falls into step with the beat, and"} each symbol shines when its own note sounds.`;
  // What to do next, in words.
  function hint() {
    if (!stage || !full || (doing && doing.kind === "open")) return;
    if (poster) { say(`${poster} Each symbol is one of its notes, and lights up when it is heard.`); return; }
    const touch = matchMedia("(pointer: coarse)").matches, steers = document.pointerLockElement === hand, one = `${touch ? "Tap" : "Click"} a symbol to go round it.`;
    if (program) {
      const looking = !stage.inside ? `Drag to go round the program, ${touch ? "pinch" : "scroll"} to go nearer or further.` : `${stage.byTurning ? "Turn to look around." : steers ? "The mouse steers. Escape lets it go." : touch ? "Drag to look around." : "Drag to look around, or click once and the mouse steers."} ${touch ? "Pinch" : "Scroll"} to go forward or back.`, deeper = within ? "" : ` ${touch ? "Tap it again" : steers ? "Click" : "Click it again"} to look inside.`;
      say(chosen ? `${program.tell(chosen.item)}${deeper} ${stage.byTurning ? "Turn" : steers ? "Move the mouse" : "Drag"} to go round it, ${touch ? "pinch" : "scroll"} to move on.` : dancing() ? listens() : doing ? "" : empty() ? looking
        : within ? `${within.found.about(program.hung)} ${touch ? "Tap" : "Click"} one to see what it stands for.` : `${looking} ${one}`);
      return;
    }
    if (chosen) { say(`${chosen.kind === "star" ? "The star that opens a stroke" : sayAt(base.slices, chosen.slice, levelsOf(base.slices))[0]}. ${stage.byTurning ? "Turn" : steers ? "Move the mouse" : "Drag"} to go round it, ${touch ? "pinch" : "scroll"} to move on.`); return; }
    if (dancing()) { say(listens(), { passing: true }); return; }
    if (!stage.inside) { say(`Drag to go round the painting, ${touch ? "pinch" : "scroll"} to go nearer or further.${empty() ? "" : ` ${one}`}`); return; }
    if (doing && doing.kind === "play") { if (guest === "example") say(`${ABOUT}.`, { passing: true }); else say(""); return; }
    const looking = `${stage.byTurning ? "Turn to look around." : steers ? "The mouse steers. Escape lets it go." : touch ? "Drag to look around." : "Drag to look around, or click once and the mouse steers."} ${touch ? "Pinch" : "Scroll"} to go forward or back.`;
    if (!doing) { say(guest === "example" && !window.claude ? `${looking} Press Play to hear it. Or paint, with this song or with your own voice: each sound is laid where you look.` : guest && source ? `${looking} Press Play to hear it, or paint with it to lay it where you look.` : !empty() && !guest ? `${looking} ${one}` : window.claude && !source ? `${looking} To paint, press Done and open a sound file.` : `${looking} Then start painting.`); return; }
    say(`${byPress() ? (touch ? "Hold a finger down to paint." : "Hold the mouse button or the space bar to paint.") : doing.kind === "ear" ? "Listening. Each sound is laid where you look." : "The sound is laid where you look."} ${looking}`, { passing: true });
  }
  // The buttons, as they fit what is going on.
  function dress() {
    const kind = doing ? doing.kind : "", at = painting(), none = empty(), lent = guest === "example" && !program, song = !none && !at && longOne(), door = program || song;
    for (const name of ["st-back", "st-clear", "st-brush", "st-mix-tick"]) $(name).hidden = !!program;      // these are for painting
    hand.setAttribute("aria-label", `The 3D ${within ? "statement" : program ? "program" : "painting"}. The arrow keys look around, plus and minus go forward and back, Enter takes hold of the symbol ahead to go round it${within ? ", and Escape goes back to the program" : program ? " and, pressed again, looks inside it" : ", and the space bar presses the brush"}.`);
    area.classList.toggle("painting", at); area.classList.toggle("program", !!program); area.classList.toggle("song", song); area.classList.toggle("laid", song && given()); area.classList.toggle("lent", lent); area.classList.toggle("poster", !!poster); area.classList.toggle("playing", kind === "play"); area.classList.toggle("dancing", kind === "live");
    $("st-go").textContent = at ? "Stop" : "Start painting";
    $("st-go").hidden = !!program || (!at && !!window.claude);   // inside Claude a page is not given the microphone
    $("st-with").hidden = !!program || at || !source; $("st-with").textContent = source ? `${source.at && !none ? "Paint on" : "Paint"} with ${source.name}` : "";
    $("st-view").textContent = stage && !stage.inside ? "From inside" : "From outside";
    $("st-play").textContent = kind === "play" || kind === "open" ? "Stop" : chosen && !at ? "Play from here" : "Play";
    $("st-song").hidden = !song || !stage; if (song) { $("st-seek").max = base.slices.length - 1; tellTime(kind === "play" ? Math.max(0, doing.at) : start); }
    $("st-play").disabled = none || at; $("st-play").hidden = !!within;
    $("st-inside").hidden = !program || !!within || !chosen; $("st-out").hidden = !within; area.classList.toggle("holding", !$("st-inside").hidden);
    $("st-live").hidden = !!window.claude || !stage || (!!program && none); $("st-live").setAttribute("aria-pressed", String(kind === "live"));
    $("st-back").disabled = none ? !at && !away : given() && !program;
    $("st-clear").disabled = none && !source;
    $("st-share").disabled = $("st-save").disabled = none;
    $("st-share").hidden = !!program && !program.shared;         // only code that lies on GitHub has a link
    $("stage-open").textContent = program || !(none || lent) ? "Step inside" : "Paint in 3D";
    $("stage-open").hidden = program ? none : !!window.claude && (none || lent) && !source;      // there is then nothing to do inside
    $("stage-example").hidden = !stage || (door ? none || kind === "play" : !(none || lent)); $("stage-example").textContent = door && !lent ? (poster && source ? `Play ${source.name}` : "Play it") : `Play ${NAME}`; $("stage-close").textContent = poster ? "See the page" : "Done";
    $("st-thread-tick").hidden = !threads();
    if (stage) {
      stage.holding = at && byPress();
      stage.needle.shown = full && (!program || (stage.wearing && !within)) && (!kind || at);      // in a headset it says which motif the trigger would open
      stage.needle.down = !at || !byPress() || stage.pressed;
    }
    busy(kind);
  }

  // The sound of these slices is needed. Returns whether it is there. If a file that they are from is asleep it is fetched, and `then` called, unless that was stopped in between. Call it in a tap.
  function fetched(slices, then) {
    const soon = wakeAll(slices, songs.file);
    if (!soon) return true;
    const mine = doing = { kind: "open" }, tape = tapesOf(slices).find((one) => one.asleep);
    prime(); say(`Opening ${tape.name}.`); dress();
    soon.then(() => { if (doing !== mine) return; doing = null; idle(); then(); const gone = slices.find((s) => s.tape && s.tape.lost); if (gone) say(gone.tape.gone, { passing: true }); kept(); });
    return false;
  }

  // ------------------------------------------------------------- painting
  // What nobody painted makes room for the first stroke that somebody does.
  function room() { if (guest) { away = { ...state(), made: true }; stand(null, { sound: source }); } stage.steady(); if (!stage.inside && !stage.wearing) stage.view(true); }
  /** Paint with what the microphone hears. Call it in a tap. */
  async function byEar() {
    if (doing || !stage) return;
    const mine = doing = { kind: "ear", go: null, count: 0, start: Infinity, heard: 0, peak: -40 };
    say("Asking for the microphone."); dress();
    let ear, reader;
    const take = (samples) => {
      if (doing !== mine) return;
      // When the first sample was heard. A piece can come late but never early, so the earliest that any piece speaks for is taken.
      mine.heard += samples.length;
      mine.start = Math.min(mine.start, performance.now() - mine.heard / ear.rate * 1000);
      let sum = 0;
      for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
      loudness(mine, 10 * Math.log10(sum / samples.length + 1e-10));
      hear(mine, reader.push(samples));
    };
    try { ear = await openEar(take); } catch (e) { if (doing === mine) { doing = null; dress(); say(e.message); } return; }
    if (doing !== mine) { ear.close(); return; }
    room();
    reader = new SoundReader(ear.rate); mine.go = new Go({ byEar: true }); mine.end = () => { ear.close(); return reader.finish(); };
    ear.start();
    redraw(); hint(); dress();
  }
  /** Paint with a sound file, or with a sound drawn before: it plays, and is laid where the eye is as it goes. A song goes on where it was stopped. Call it in a tap. */
  function withSource() {
    if (doing || !source || !stage || !fetched(source.slices, withSource)) return;
    const from = source.at || 0, slices = source.slices.slice(from), mine = doing = { kind: "file", go: new Go({ byEar: false }), of: source, from, slices, count: 0, start: performance.now(), peak: -40, end: () => [] };
    room();
    const over = () => { if (doing !== mine) return; hear(mine, slices.slice(mine.count, Math.ceil(mine.clock / SLICE + 1))); if (doing === mine) stop(); };
    mine.clock = 0;
    mine.sound = playSound({ ...soundIn(slices), ended: over, failed: () => { if (doing === mine) { stop(); say("The sound could not be played here."); } } });
    redraw(); hint(); dress();
  }
  // Some more slices were heard: lay each where the eye was in its eighth of a second.
  function hear(mine, fresh) {
    if (!fresh.length) return;
    for (const slice of fresh) {
      put(mine, slice);
      if (slice.kind === "note") stage.needle.ink = noteColours(slice.note)[0]; else if (slice.kind === "noise") stage.needle.ink = 1;
    }
    if (doing !== mine) return;
    const all = redraw(), before = mine.saved ?? strokesOf(base).length;
    if (mine.closed > before) keep(all);                   // a stroke is finished: should the browser give up the page, no more is lost than the next one
    mine.saved = mine.closed;
    if (all.slices.length >= LONGEST) { stop(); say(`The painting is full: it holds ${LONGEST * SLICE / 60} minutes of sound.`); }
  }
  function put(mine, slice) {
    const from = mine.start + mine.count++ * SLICE * 1000, to = from + SLICE * 1000;
    mine.go.add(slice, stage.eyeAt(from, to), { down: (!byPress() || stage.downAt(from, to) >= 0.5) && !stage.walkedIn(from, to), look: look(), touched: stage.touchedIn(from, to) });
  }
  // How loud it is at this moment, for the needle: against the loudest of the last while.
  function loudness(mine, db) { mine.peak = Math.max(db, mine.peak - 0.15); stage.needle.loud = db > -58 ? Math.max(0, Math.min(1, 1 + (db - mine.peak) / 26)) : 0; }

  /** End whatever is going on. */
  function stop() {
    const mine = doing;
    if (!mine) return;
    if (mine.kind === "open") { doing = null; dress(); hint(); idle(); if (stale) snap(); return; }
    if (mine.kind === "live") { doing = null; if (mine.end) mine.end(); stage.listen(null); dress(); hint(); idle(); if (stale) snap(); return; }
    if (mine.kind === "play") {
      doing = null; clearInterval(mine.watch); if (mine.sound) mine.sound.stop();
      if (mine.tune) stage.ride(null); else { if (mine.music) stage.listen(null); stage.painting.reveal(null); start = !mine.film && mine.at < base.slices.length - 8 ? Math.max(0, mine.at) : 0; }
      dress(); hint(); idle(); if (stale) snap();
      return;
    }
    if (mine.go) {
      for (const slice of mine.end()) put(mine, slice);
      if (mine.sound) mine.sound.stop();
      mine.go.stop(); base = trimmed(join(base, mine.go.painted())); start = 0;
      if (mine.of && taped(mine.slices)) mine.of.at = mine.count < mine.slices.length - 8 ? mine.from + mine.count : 0;
    }
    doing = null;
    stage.needle.loud = 0; stage.needle.from = null; stage.needle.ink = 1;
    if (empty() && away && away.made) { again(); return; }      // nothing was painted, so what made room comes back
    settled("painted"); hint(); idle();
  }
  /** Take the last stroke back. While painting, what has been painted so far is kept first, and painting goes on. When nothing is painted any more, what was cleared comes back. */
  function back() {
    if (within) { leave(); return; }                       // the grip of a headset comes here too
    if (program || given()) return;
    if (doing && doing.kind === "play") stop();
    if (empty() && !doing) { if (away) again(); return; }
    if (doing && doing.go) { doing.go.stop(); base = trimmed(join(base, doing.go.painted())); doing.go = new Go({ byEar: doing.kind === "ear" }); }
    base = takeBack(base);
    if (doing) doing.saved = strokesOf(base).length;
    if (empty()) guest = "";
    settled("painted"); hint(); idle();
  }
  // Whether what is there is as it was given: the example, or a file that nobody has painted with.
  const given = () => guest === "example" || (guest === "sound" && taped(base.slices));
  /** Take all of it off the stage. If it was painted here it is still on the shelf, and Undo brings it back. */
  function clear() {
    stop();
    if (!empty()) away = state();
    stand(null, { sound: !empty() && guest !== "example" && source && taped(source.slices) ? { ...source, at: 0 } : null }); shelf.on = "";      // a file stays, to paint with, until it is cleared as well
    if (stage) stage.standAt(null);
    settled("cleared"); hint(); idle();
    if (full && away) say("Cleared. Undo brings it back.", { passing: true });
  }
  /** One was taken off the shelf for good: if it is on the stage, it goes from there as well. */
  function gone(which) { if (id !== which) return; stop(); stand(null); shelf.on = ""; if (stage) stage.standAt(null); settled("cleared"); hint(); idle(); }

  // ------------------------------------------------------------- playing it again
  // What is heard of these slices, as playSound takes it: the recording they were read from, or, if they are from none, their notes.
  const soundIn = (slices, { from = 0, to = slices.length, round = to - from, times = 1 } = {}) => recordingOf(slices, { from, to, round, times }) || { samples: rounds(synth(slices, { from, to }), Math.round(round * SLICE * PLAY_RATE), times) };
  /**
   * Play the painting, and let it grow as it was painted. Call it in a tap. It begins with the symbol that the view goes
   * round; that of a song otherwise with where it was stopped. In the disco the music goes on: at the end it
   * comes in again on the beat, now with all of the painting there, until it is stopped or the disco is turned off.
   * `film`: something that only tells the time, { clock, stop }, in place of a sound: it is then drawn for a film (reel).
   * `from`: the slice to begin with, also while it plays.
   */
  function play(film = null, { from = null } = {}) {
    if (within) return;
    if (dancing() || (from !== null && doing && doing.kind === "play")) stop();
    if (doing) { if (doing.kind === "play" || doing.kind === "open") stop(); return; }
    if (empty() || !stage) return;
    if (program) { perform(film); return; }
    if (!film && !fetched(base.slices, () => play(null, { from }))) return;
    const { slices } = base, round = turnOf(), song = beating(), loudest = loudOf(slices);
    const mine = doing = { kind: "play", film: !!film, began: clock.now(), round, first: film ? 0 : from ?? (chosen ? soundAround(slices, chosen.slice)[0] : longOne() ? start : 0), at: -1, times: -1, before: 0, free: false };
    if (song) {                                            // the disco then goes by the beat of the recording
      mine.music = new KnownMusic(() => {
        const at = heardAt(mine) % round, on = placeOn(slices, at), s = slices[Math.floor(at)];
        return on && on.tape.beats.length ? { beats: on.tape.beats, at: on.at, loud: s.kind === "quiet" ? 0 : 1 + (s.db - loudest) / 24 } : null;
      });
      stage.listen(mine.music);
    }
    stage.letGo(); if (near(mine.first)) { putUp(); if (!stage.inside) stage.reframe({ slowly: true }); }
    stage.painting.finish(); stage.painting.reveal(mine.first);
    // Over and over, there is a minute of rounds in the sound: a player can leave a small gap where it starts the same sound again.
    const begin = (over) => {
      mine.sound = film || playSound({
        ...soundIn(slices, over ? { round, times: Math.max(1, Math.ceil(60 / (round * SLICE))) } : { from: mine.first, round: (disco() ? round : slices.length) - mine.first }), loop: over,
        ended: () => { if (doing !== mine) return; if (disco()) { mine.first = 0; mine.before++; begin(true); } else { mine.at = Infinity; stop(); } },
        failed: () => { if (doing === mine) { stop(); say("The sound could not be played here."); } },
      });
    };
    begin(disco() && !mine.first);
    if (doing !== mine) return;
    if (!film) mine.watch = setInterval(() => { if (doing === mine) where(mine); }, 50);      // the stage may stand still, out of sight, while the sound goes on
    hint(); dress();
  }
  // Whether it is played like a song: it can be gone through with the slider, and goes on where it was stopped.
  const longOne = () => !program && (taped(base.slices) || base.slices.length > MOST);
  // The first of its slices that is played from a recording with a beat that is known, or undefined.
  const beating = () => base.slices.find((s) => s.tape && !s.tape.lost && s.tape.beats.length);
  // How many slices were heard, with those before the one it began with.
  const heardAt = (mine) => mine.first + Math.max(0, mine.sound.clock()) / SLICE;
  // How long one round of the painting is when it is played over and over, in slices. A song comes in again where its next beat would be the first one.
  function turnOf() {
    const { slices } = base, beat = beatOf(slices);
    if (!beat || !beating()) return roundOf(slices, beat ? beat.period : timeOf(null), beat ? 0 : 6);
    const exact = (k) => { const { tape, cue } = slices[k], t = tape && tape.beats.find((b) => b >= cue * SLICE && b < (cue + 1) * SLICE); return t === undefined || !tape ? k : k + t / SLICE - cue; };
    let round = exact(beat.beats.at(-1)) - exact(beat.beats[0]) + beat.period;
    while (round < slices.length) round += beat.period;
    return round;
  }
  /**
   * Play the program. It begins with the sign that the view goes round, or at the start. Each sign lights up when its note
   * is heard, and from inside the view goes along, until somebody turns it by hand. In the disco it goes on, round after round.
   */
  function perform(film = null) {
    let { tune } = program;
    if (chosen && tune.places[chosen.slice] === undefined) tune = program.later(chosen);      // it comes after the five minutes that are played at the most
    stage.painting.score(tune.places);
    const { long, notes } = tune, all = film ? null : soundOf(tune), per = SLICE * BAND_RATE, first = chosen ? Math.floor((tune.places[chosen.slice] ?? 0) / BAR) * BAR : 0;
    // from: how many slices were heard before this sound began, counted from the start of the first round
    const mine = doing = { kind: "play", tune, began: clock.now(), from: first, times: 0, next: Math.max(0, notes.findIndex((one) => one.t >= first)), k: chosen ? chosen.slice : 0, part: null, free: false };
    stage.letGo(); stage.painting.finish();
    const start = (over) => {
      if (film) { mine.sound = film; return; }
      const at = mine.from % long, many = over ? Math.max(1, Math.ceil(60 / (long * SLICE))) : 1, sound = new Float32Array((over ? long * many : long - at) * per);
      for (let to = -at * per; to < sound.length; to += all.length) if (to < 0) sound.set(all.subarray(-to)); else sound.set(all.subarray(0, sound.length - to), to);
      mine.sound = playSound({
        samples: sound, rate: BAND_RATE, loop: over,
        ended: () => { if (doing !== mine) return; if (disco()) { mine.from = (Math.floor(mine.from / long) + 1) * long; start(true); } else stop(); },
        failed: () => { if (doing === mine) { stop(); say("The sound could not be played here."); } },
      });
    };
    start(disco());
    if (doing !== mine) return;
    if (!film) mine.watch = setInterval(() => { if (doing === mine) whereIn(mine); }, 50);
    hint(); dress();
  }
  // How far the tune has come, in slices, and how many times it was played before. Without the disco it is over at the end of a round.
  function whereIn(mine) {
    const { long } = mine.tune, heard = mine.from + Math.max(0, mine.sound.clock()) / SLICE, times = Math.floor(heard / long);
    if (!disco() && times > mine.times) { stop(); return null; }
    return { t: heard - times * long, times };
  }
  function along(mine, now) {
    const got = whereIn(mine), dt = Math.min(100, now - (mine.was ?? now));
    if (!got) return;
    const { t, times } = got, { notes, long, parts } = mine.tune;
    mine.was = now;
    if (times !== mine.times) { mine.times = times; mine.next = 0; }
    stage.painting.hear(Math.floor(t), times, long);
    while (mine.next < notes.length && notes[mine.next].t <= t) { const { k, t: at } = notes[mine.next++]; stage.painting.strike(k, at); mine.k = k; }
    const part = parts.findLast((one) => one.from <= t);
    if (part && part !== mine.part) { mine.part = part; const name = program.name(part.of); if (full && name && !chosen) say(name, { passing: true }); }
    if (stage.handled > mine.began) mine.free = true;
    const sign = program.hung.signs[mine.k];
    stage.ride(sign && stage.inside && !chosen && !mine.free ? sign.at : null, 3.6, dt);
  }

  // ---- the slider of a song: how far it is, and a way to go to another place in it
  const clockAt = (k) => { const n = Math.floor(k * SLICE); return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, "0")}`; };
  let sought = false;                                  // whether somebody has hold of it
  function tellTime(at) {
    const slider = $("st-seek");
    if ($("st-song").hidden) return;
    if (!sought) slider.value = at;
    const words = `${clockAt(+slider.value)} of ${clockAt(base.slices.length)}`;
    if ($("st-time").textContent !== words) { $("st-time").textContent = words; slider.setAttribute("aria-valuetext", words); }
  }
  /** Go to this slice of a song: it is played from there, or, while nothing plays, shown. */
  function seek(k) {
    if (!longOne() || empty() || painting() || within) return;
    k = Math.max(0, Math.min(base.slices.length - 1, k));
    if (doing && doing.kind === "play") { play(null, { from: k }); return; }
    start = k; tellTime(k);
    if (!stage) return;
    stage.letGo(); if (near(k)) { putUp(); if (!stage.inside) stage.reframe({ slowly: true }); }
    if (stage.inside) { stage.standAt(base.eyes[k]); stage.follow(base.eyes[k], 1e5, { led: true }); }
  }

  // Which slice is sounding, and how many times the painting has been played before. Without the disco it is over once it has all been heard. There may be no rest after it, and then that is when the next round begins.
  function where(mine) {
    const slice = heardAt(mine), round = Math.floor(slice / mine.round), at = Math.floor(slice - round * mine.round), times = mine.before + round, next = times > (mine.last ?? 0);
    mine.last = times;
    if (!disco() && (next || at >= base.slices.length)) { mine.at = Infinity; stop(); return null; }
    return { at, times };
  }

  // ------------------------------------------------------------- as a film
  /** How long it plays, in seconds: once through, or, in the disco, one round. 0 if there is nothing. */
  const lasts = () => (empty() ? 0 : program ? program.tune.long * SLICE : (disco() ? turnOf() : base.slices.length) * SLICE);
  /**
   * What is on the stage as the reel of a film (film.js), in the look that it has: the first so many `seconds` of it, or
   * one round, seen from `inside`, with the view that goes along, or from outside. Until its end() the stage is drawn by
   * hand, by a time of its own (clock.js). A film of a painting opens with all of it, for a moment, and then lets it grow.
   */
  function reel({ width, height, fps, inside = true, seconds = Infinity }) {
    stop(); clearTimeout(soon);
    if (empty()) throw new Error("there is nothing to film");
    filming = true;
    const round = lasts(), long = seconds === Infinity ? round : disco() ? seconds : Math.min(seconds, round), whole = Math.abs(long / round - Math.round(long / round)) < 1e-3, LEAD = program ? 0.5 : 1.1, REST = whole ? 1.2 : 0, OPEN = 0.45;
    // the sound: silence while the film opens, then round after round. That of a file can have two channels
    const all = program ? [twice(soundOf(program.tune))] : recordedIn(base.slices) || [synth(base.slices, { rate: RATE })], per = Math.round(round * RATE), many = Math.round((LEAD + long + REST) * fps);
    const sound = all.map((one) => {
      const out = new Float32Array(Math.round((LEAD + long + REST) * RATE)), from = Math.round(LEAD * RATE), until = Math.min(out.length, from + Math.round(long * RATE));
      for (let at = from; at < until; at += per) out.set(one.subarray(0, Math.min(per, until - at)), at);
      if (!whole) dieAway(out, until);
      return out;
    });
    const set = stage.filming({ width, height, inside }), dark = night() || disco(), font = getComputedStyle(document.documentElement).getPropertyValue("--mono") || "monospace", step = 1000 / fps;
    let t = 0, going = false, opening = null;
    const by = { clock: () => Math.max(0, t), stop() {} }, end = () => { stop(); if (!program) stage.painting.reveal(null); set.end(); filming = false; dress(); hint(); idle(); if (stale) snap(); };
    // When the film begins the view is already where the first sound is: it goes there unseen.
    try { if (inside) { play(by); for (let i = 0; i < 80; i++) set.step(25, false); stop(); } } catch (e) { end(); throw e; }
    set.lead(LEAD / SLICE);
    return {
      many, fps, sound,
      draw(k, g) {
        t = k / fps - LEAD;
        if (!program && !opening && t >= -OPEN) {      // what was seen last stands still and gives way to the start
          opening = document.createElement("canvas"); opening.width = width; opening.height = height;
          opening.getContext("2d").drawImage(g.canvas, 0, 0); stage.painting.empty();
        }
        if (!going && t >= 0) { going = true; set.go(); play(by); }
        if (going && doing && t >= long) stop();
        set.step(step);
        g.drawImage(set.canvas, 0, 0, width, height);
        if (opening && t < 0) { g.save(); g.globalAlpha = Math.min(1, -t / OPEN); g.drawImage(opening, 0, 0); g.restore(); }
        const part = program && doing && doing.part;
        caption(g, part ? program.name(part.of) || "" : "", { dark, font });
        if (!whole) fade(g, (t - long + 0.8) / 0.8, dark ? "#03050d" : "#f3efe6");
      },
      end,
    };
  }

  // ------------------------------------------------------------- dancing to music
  /**
   * Let the disco go by the music that the microphone hears: everything falls into step with its beat, and each symbol
   * shines when its own note sounds. Call it in a tap. Where nothing is painted yet, it is the example that dances.
   */
  async function toMusic() {
    if (dancing()) { stop(); return; }
    stop();
    if (!stage) return;
    if (empty()) { if (program) return; lend(); }
    if (!disco()) { dance(true); mean("disco"); relook(); }
    const mine = doing = { kind: "live", told: 0, last: 0 };
    say("Asking for the microphone."); dress();
    let ear;
    const take = (samples) => { if (doing === mine) mine.music.push(samples, performance.now() / 1000); };
    try { ear = await openEar(take, { file: false }); } catch (e) { if (doing === mine) { doing = null; dress(); say(e.message); } return; }
    if (doing !== mine) { ear.close(); return; }
    mine.music = new LiveMusic(ear.rate); mine.end = () => ear.close();
    ear.start(); stage.listen(mine.music);
    say(listens(), { passing: true }); dress();
  }
  // When the beat is found, and when it changes, it is said how fast it is.
  function inStep(mine, now) {
    const { music } = mine, beats = music ? Math.round(music.bpm) : 0;
    if (!beats || music.sure < 0.5 || now - mine.last < 9000 || Math.abs(beats / (mine.told || 1) - 1) < 0.05) return;
    mine.told = beats; mine.last = now;
    if (!chosen) say(`In step: ${beats} beats a minute.`, { passing: true });
  }

  // ------------------------------------------------------------- one symbol by itself
  // All there is to point at: every star, medallion, chord and bead that is shown.
  function symbols() {
    if (program) return program.hung.signs;
    const { strokes, levels } = laid, end = shown0 + MOST, to = Math.min(end - 1, stage.painting.upTo ?? Infinity);
    return strokes.filter((s) => s.to > shown0 && s.from <= to).flatMap((s) => symbolsOf(s, levels, pathOf(s))).filter((one) => one.slice >= shown0 && one.slice <= to);
  }
  // The symbol on a line of sight, or null. A finger is wide, and some symbols are small or have gaps, so each counts as a
  // ball round its middle, and a near miss is a hit. Of several on the line it is the nearest to the eye; of several that
  // were only just missed, the one missed least.
  function aimedAt({ from, way, wide }) {
    let best = null;
    for (const one of symbols()) {
      const d = one.at.map((v, q) => v - from[q]), along = d[0] * way[0] + d[1] * way[1] + d[2] * way[2], off = Math.hypot(d[0] - way[0] * along, d[1] - way[1] * along, d[2] - way[2] * along) - one.size * 0.72;
      if (along < 0.05 || off > wide * along) continue;
      const rank = off <= 0 ? along : 1000 + off / along;
      if (!best || rank < best.rank) best = { rank, one };
    }
    return best && best.one;
  }
  // The view takes hold of a symbol. Of a tile inside a motif, what is written beside it stays in view.
  const holdOn = (one) => { stage.hold({ ...one, front: !!program, room: within ? 2 : 1 }); chosen = one; };
  /** A tap or a click on the stage: on a symbol, the view takes hold of it; on the one it holds, a motif is opened; beside them, it lets go. */
  function tapped(ray) {
    if (painting() || empty() || stage.wearing || poster) return null;
    const one = aimedAt(ray);
    if (one) { if (!chosen || String(one.at) !== String(chosen.at)) { holdOn(one); hint(); dress(); } else enter(); return true; }
    if (!chosen) return null;
    stage.letGo();
    return false;
  }
  // The brush went down or up. In a headset, where the trigger is the brush, it opens the motif straight ahead in a program, and goes back out.
  function pressed(on) {
    if (on && program && stage.wearing) { if (within) leave(); else enter(aimedAt(stage.ahead)); }
    dress();
  }

  // Every frame of the stage.
  function frame(now) {
    if (turning !== stage.byTurning) { turning = stage.byTurning; hint(); }
    if (within && within.since !== null) unroll(now);
    const mine = doing;
    if (!mine) return;
    if (mine.tune) { along(mine, now); return; }
    if (mine.kind === "live") { inStep(mine, now); return; }
    if (mine.kind === "play") {
      const now = where(mine);
      if (!now) return;
      const { at, times } = now, dt = Math.min(100, clock.now() - (mine.was ?? clock.now() - 16));
      mine.was = clock.now();
      if (at !== mine.at || times !== mine.times) {
        if (near(at)) { putUp(); if (filming) stage.painting.finish(); }      // a long one: what is to come goes up, and what was heard a while ago comes down
        tellTime(at);
        if (!times) stage.painting.reveal(at); else { if (times !== mine.times) stage.painting.reveal(null); stage.painting.hear(at, times, mine.round); }
        mine.at = at; mine.times = times;
      }
      // The view goes along with the brush, until somebody turns it by hand. In the rest before a stroke it goes to where that was painted from.
      if (stage.handled > mine.began) mine.free = true;
      let next = at;
      if (mine.music && at + 6 < base.slices.length) next += 6;      // a song may go on elsewhere without a rest: it is better to be on the way then
      while (base.slices[next] && base.slices[next].kind === "quiet") next++;
      if (!base.slices[next]) next = 0;                    // the next one is the first of the next round
      if (chosen || mine.free || !base.slices[next]) return;
      const stand = standOf(base.eyes[next]).join(), other = stand !== mine.stand;
      if (!stage.inside) { if (other && mine.stand !== undefined && longOne()) stage.reframe({ slowly: true }); mine.stand = stand; return; }      // from outside it is kept in view
      if (other) { mine.stand = stand; stage.standAt(base.eyes[next]); }
      if (base.slices[at] && base.slices[at].kind !== "quiet") stage.follow(base.eyes[at], dt, { led: longOne() && given() });      // nobody can turn round and round with a song that goes by itself
      return;
    }
    if (mine.kind === "file" && mine.sound) {
      mine.clock = Math.max(mine.clock, mine.sound.clock());
      const done = Math.min(mine.slices.length, Math.floor(mine.clock / SLICE)), s = mine.slices[done];
      if (mine.sound.clock() > 0) mine.start = now - mine.sound.clock() * 1000;
      loudness(mine, !s || s.kind === "quiet" ? -90 : s.db);
      if (done > mine.count) hear(mine, mine.slices.slice(mine.count, done));
    }
    if (doing === mine && byPress()) stage.needle.down = stage.pressed;
  }

  // ------------------------------------------------------------- sounds from elsewhere
  const SONGS = 5;                                     // so many files that nobody has painted with are kept
  /**
   * A sound that was not painted, such as that of a flat drawing or of a file: it can be painted with. It is laid around the
   * painter; but one that was sung only if nothing is painted yet. With `picture`, a small one of the flat drawing, it goes on
   * the shelf: what was sung here, or a file, which is then kept with it.
   */
  function take(slices, { name = "this sound", picture = null } = {}) {
    stop();
    const sound = slices.some((s) => s.kind !== "quiet") ? { name, slices } : null, [tape] = tapesOf(slices), song = !!tape;
    if (song) tape.told = Promise.resolve(slices);
    let at = null;
    const around = laidAround(slices, { look: look(), song });
    if (sound && picture !== null) {
      const lies = (one) => one.laid && one.songs;           // a file that nobody has painted with. The same one has one place, however it was read
      at = song && shelf.list().find((one) => lies(one) && one.songs[0].id === tape.id)?.id || shelf.fresh();
      shelf.keep(at, { at: Date.now(), letters: packPainting(around, { ...how(), whole: song }), seconds: around.slices.length * SLICE, strokes: strokesOf(around).length, laid: true, picture, ...cuesOf(around.slices) }); shelf.on = at;
      if (song) { for (const old of shelf.list().filter(lies).slice(SONGS)) shelf.drop(old.id); songs.keep(tape, slices).then((stays) => { tape.stays = stays; kept(); }); }
      kept();
    }
    if (!empty() && !guest && !song) { source = sound; dress(); hint(); return false; }
    away = null; stand(around, { from: sound ? "sound" : "", at, sound });
    settled("taken"); hint(); idle();
    if (at && !picture) snap();
    return guest === "sound";
  }
  /** A painting from a link. Returns whether the letters held one. */
  function fromLink(text) {
    if (program) weave(null);                              // the look that comes with it is for the painting
    stop(); away = null;
    const got = unpackPainting(text);
    stand(got); const some = !!got && wear(got);           // as the painter left it
    settled("link"); hint(); idle();
    return some;
  }

  // ------------------------------------------------------------- the controls of the stage
  const tap = (id, f) => $(id).addEventListener("click", f);
  tap("stage-open", open);
  tap("stage-example", tour);
  tap("stage-close", close);
  tap("st-go", () => { if (painting()) { stop(); return; } stop(); more(false); feel(); byEar(); hand.focus({ preventScroll: true }); });      // the space bar then belongs to the brush
  tap("st-with", () => { stop(); more(false); feel(); withSource(); hand.focus({ preventScroll: true }); });
  tap("st-play", () => { more(false); play(); });            // what More opened would cover the painting
  $("st-seek").addEventListener("input", () => { sought = true; tellTime(0); if (!doing) seek(+$("st-seek").value); });
  $("st-seek").addEventListener("change", () => { sought = false; seek(+$("st-seek").value); });
  tap("st-inside", () => { more(false); if (enter()) $("st-out").focus({ preventScroll: true }); });
  tap("st-out", () => { more(false); leave(); (chosen ? $("st-inside") : hand).focus({ preventScroll: true }); });
  tap("st-back", back);
  tap("st-clear", clear);
  tap("st-view", () => { if (painting()) return; more(false); stage.view(!stage.inside); hint(); dress(); });
  tap("st-more", () => more(!$("stage-bar").classList.contains("open")));
  tap("st-headset", async () => {
    if (!doing && !window.claude && !program) await byEar();      // the browser asks for the microphone here: from within the headset it could not
    try { await stage.putOn(); } catch { say("Tap Headset once more to go in."); }
  });
  for (const r of document.querySelectorAll('input[name="solid"]')) r.addEventListener("change", () => {
    if ($("st-mix").checked && !program) return;          // each stroke keeps the pattern it was begun in: this one is for those to come
    if (!program) base = inLook(base, look());
    if (doing && doing.go) for (const run of doing.go.runs) run.looks.fill(look());
    if (within) unfolded();                                // without cloth its rows are closer together
    redraw();
    if (within && !chosen) { if (stage.inside) stage.arrive({ ...within.set, ...program.hung, slowly: false }); else stage.reframe(); }
    const same = chosen && symbols().find((one) => one.slice === chosen.slice && one.kind === chosen.kind);      // what the view goes round stays the same symbol in the other pattern
    if (same) holdOn(same);
    relook();
  });
  for (const r of document.querySelectorAll('input[name="solid"]')) r.addEventListener("change", dress);
  // What is chosen while the example is there is a choice of one's own, and stays when it goes.
  const mean = (what) => { if (own && !program) own[what] = how()[what]; };
  $("st-thread").addEventListener("change", () => { mean("thread"); redraw(); relook(); });
  const sky = () => { area.classList.toggle("dark", night() || disco()); if (stage) { stage.night(night()); stage.disco(disco()); } };
  for (const r of document.querySelectorAll('input[name="sky"]')) r.addEventListener("change", () => { mean("night"); sky(); relook(); });
  const dance = (on) => { $("st-disco").setAttribute("aria-pressed", String(on)); sky(); };
  tap("st-live", () => { more(false); toMusic(); });
  tap("st-disco", () => {
    dance(!disco()); mean("disco"); relook();
    if (!disco() && dancing()) stop();
    if (disco()) more(false);                              // what More opened would cover it
    if (painting()) hand.focus({ preventScroll: true });      // the space bar still belongs to the brush
    if (disco() && still()) say("This device asks for less motion, so the disco stands still.", { passing: true });
    else { hint(); idle(); }
  });
  for (const r of document.querySelectorAll('input[name="brush"]')) r.addEventListener("change", () => { dress(); hint(); });
  addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || !full || document.querySelector("dialog[open]") || (stage && stage.steers)) return;      // Escape also takes the mouse back from the view, and closes a box
    e.preventDefault(); if (chosen) stage.letGo(); else if (within) leave(); else close();
  });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) wake(); else if (doing && !filming && !(stage && stage.wearing)) { stop(); say("Stopped when the page was put away."); } });

  return {
    /** Whether the painting is what the page shows. The stage is loaded the first time it is. */
    show(on) {
      if (!on) { close(); stop(); }
      shown = on; area.hidden = !on; rest(); dress(); sky();
      if (on) ready().catch(() => {});                    // it has said so itself
    },
    /** The stage stands still while the page has work to do, such as reading a song, or goes on again. */
    hold(on) { held = on; rest(); },
    open, close, stop, play, back, clear, take, fromLink, bring, gone, lend, present, begin, weave, visit, enter, leave, say,
    /** The program that is shown in place of the painting, or null. */
    get program() { return program; },
    /** Whether that is the inside of a motif at the moment. */
    get within() { return !!within; },
    get slices() { return base.slices; },
    /** Fetch the sound that Play plays, if it is not there yet. */
    fetch: () => (program ? null : wakeAll(base.slices, songs.file)),
    /** The looks that were chosen, for paintings and for programs: { solid, thread, night, disco } each, or null if there is none yet. The example's own is not among them. */
    get looks() { const here = whole(); return { painting: { ...(program ? other : here), ...own }, program: program ? here : other }; },
    /** Show the painting in this look: { solid, thread, night, disco }, as `seen` gives it. */
    wear(so) { if (program || !SOLIDS.includes(so.solid)) return; document.querySelector(`input[name="solid"][value="${so.solid}"]`).checked = true; $("st-mix").checked = false; light(so); base = inLook(base, look()); redraw(); dress(); relook(); },
    /** The look that programs had when somebody was here before. */
    remember(so) { if (!program && so && SOLIDS.includes(so.solid)) other = { solid: so.solid, thread: so.thread !== false, night: !!so.night, disco: !!so.disco, mix: false }; },
    /** Its number on the shelf, or null if it is not there. */
    get id() { return id; },
    /** Whether nobody painted it, and it is a sound laid around the painter. */
    get laid() { return guest === "sound"; },
    /** Whether it is the example. */
    get lent() { return guest === "example"; },
    /** Whether Undo would bring back what was cleared. */
    get cleared() { return empty() && !!away && !away.made; },
    get holds() { return !empty() || !!source; },
    /** Whether there is something to paint with: inside Claude a page is not given the microphone. */
    get able() { return !window.claude || !!source; },
    get doing() { return doing ? doing.kind : ""; },
    get stage() { return stage; },
    get full() { return full; },
    get shown() { return shown; },
    get strokes() { return strokesOf(base).length; },
    /** The painting as letters for a link. */
    link: () => packPainting(base, how()),
    /** Whether there would be a black thread in it, and it is hidden. */
    get unthreaded() { return threads() && !thread(); },
    /** Whether there are ornaments in it. */
    get ornate() { return base.looks.some((n, k) => SOLIDS[n] === "ornaments" && base.slices[k].kind !== "quiet"); },
    // ---- the painting as files: the view of it as a picture, the painting in its colours, and solid for a printer
    picture: (long) => stage.picture(long),
    /** How what is on the stage looks at the moment: { solid, thread, night, disco }. */
    get seen() { return { solid: picked("solid"), ...how() }; },
    /** How long a film of it would be, in seconds, and the film's reel. */
    get lasts() { return lasts(); },
    reel,
    model: () => glbOf(shapes("build")),
    print: () => stlOf(shapes("cast")),
  };
  function shapes(how) {
    if (program) return garlandOf(program.hung, { look: look(), black: thread() }).map((p) => p[how]());
    const levels = levelsOf(base.slices), beat = beatOf(base.slices), beats = new Set(beat ? beat.beats : []);
    return strokesOf(base).flatMap((s) => partsOf(s, levels, { beats, thread: thread() })).map((p) => p[how]());
  }
}
