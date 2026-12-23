// The studio: painting in 3D, from the first tap to the finished painting.
//
// It listens, asks the stage where the eye was at each eighth of a second, and lays the sound there (painting.js,
// brush.js, solid.js); the stage shows it (stage.js). While the painter walks the brush is up, so that each stroke is
// painted from one place. The page around it is index.html: it has the buttons, reads sound files, and says what to do
// with the painting: draw it flat, count what is in it, share it, save it.

import { PHRASE_GAP, SLICE, SoundReader, beatOf, levelsOf, noteColours, sayAt, synth } from "./sound.js";
import { openEar, playSound } from "./audio.js";
import { EYE, Path, standOf, strokesOf, wander } from "./brush.js";
import { SOLIDS, partsOf, symbolsOf } from "./solid.js";
import { Go, MOST, blank, inLook, join, packPainting, takeBack, trimmed, unpackPainting } from "./painting.js";
import { allows, askSensors, createStage } from "./stage.js";
import { glbOf, stlOf } from "./model.js";

/**
 *   $                finds an element of the page by its id
 *   changed(why)     there is another painting, or none. why: "painted" here, "taken" from a sound, or from a "link"
 *   busy(what)       "ear" and "file" while painting, "play" while playing, "" when nothing goes on
 */
export function createStudio({ $, changed = () => {}, busy = () => {} }) {
  let base = blank(), laid = false;                // what is painted and finished. laid: nobody painted it, the sound was laid around the painter
  let source = null;                               // a sound to paint with: { name, slices, file }
  let doing = null;                                // what is going on: { kind: "ear" | "file" | "play", ... }
  let stage = null, coming = null, full = false, shown = false, awake = null, turning = false;
  let chosen = null;                               // the symbol the view goes round, one of symbols()
  const paths = [], area = $("stage"), view = $("stage-view"), hand = $("stage-hand");
  const picked = (name) => document.querySelector(`input[name="${name}"]:checked`).value;
  const look = () => Math.max(0, SOLIDS.indexOf(picked("solid"))), byPress = () => picked("brush") === "press", thread = () => $("st-thread").checked, night = () => picked("sky") === "night", disco = () => $("st-disco").getAttribute("aria-pressed") === "true";
  // The black thread is there only in stitches and ornaments: whether any stroke is in one of these, or the next would be.
  const threads = () => look() !== 0 || base.looks.some((n, k) => n !== 0 && base.slices[k].kind !== "quiet");
  let fading = 0;
  const say = (words, { passing = false } = {}) => {
    clearTimeout(fading);
    $("stage-say").textContent = words; $("stage-say").hidden = !words;
    if (passing) fading = setTimeout(() => { $("stage-say").hidden = true; }, 7000);      // nothing lies over the view while someone paints
  };
  const empty = () => !base.slices.length, painting = () => !!doing && doing.kind !== "play";

  // ------------------------------------------------------------- showing
  // Lay out the painting as it is now, and hand its parts to the stage. While it is being painted this happens eight
  // times a second; what has not changed is not worked out again (Path in brush.js, the keys in solid.js).
  function redraw() {
    const go = doing && doing.go, all = go ? trimmed(join(base, go.painted())) : base;
    if (!stage) return all;
    const levels = levelsOf(all.slices), beat = go ? null : beatOf(all.slices), beats = new Set(beat ? beat.beats : []), strokes = strokesOf(all);
    if (!go) stage.keepTime(beat && beat.period);          // while it is being painted, the disco keeps the time it has
    const last = strokes[strokes.length - 1], growing = !!go && !go.up && !!last && last.from >= base.slices.length && all.slices.length - last.to < PHRASE_GAP;
    paths.length = Math.min(paths.length, strokes.length);
    stage.painting.show(strokes.flatMap((s, i) => {
      const closed = !(growing && s === last), path = (paths[i] ??= new Path(i)).lay(s.slices, s.eyes, { closed });
      return partsOf(s, levels, { beats, closed, path, thread: thread() });
    }));
    if (growing) stage.painting.hear(all.slices.length - 1);
    // the thread runs from the end of what is laid to the needle
    if (growing) { const p = paths[strokes.length - 1], n = p.n * 3; stage.needle.from = { t: doing.start + doing.count * SLICE * 1000, far: Math.hypot(p.at[n] - EYE[0], p.at[n + 1] - EYE[1], p.at[n + 2] - EYE[2]) }; } else stage.needle.from = null;
    return all;
  }
  function settled(why) {
    if (stage) { stage.letGo(); if (why !== "painted") stage.painting.hear(null); }
    redraw(); dress(); changed(why);
    if (stage && !stage.inside) stage.reframe();
  }

  // The first time it is wanted: load A-Frame and build the stage.
  function ready() {
    return coming ??= (async () => {
      say("Loading the 3D stage.");
      try { stage = await createStage(view, hand, { frame, press: dress, undo: back, steered: hint, worn: () => { hint(); dress(); }, tap: tapped, loose: () => { chosen = null; hint(); dress(); } }); }
      catch (e) {
        coming = null;
        say(e.cannot ? "This browser cannot draw in 3D. Draw the sound flat instead." : "The 3D stage could not be loaded. Check the connection and reload the page, or draw the sound flat.");
        throw e;
      }
      stage.headset().then((yes) => { $("st-headset").hidden = !yes; });
      stage.night(night(), { slowly: false }); stage.disco(disco(), { slowly: false });
      redraw(); stage.view(false, { slowly: false });
      rest(); idle();
    })();
  }
  // The stage in the page stands still while it is out of sight.
  let inSight = true;
  const rest = () => { if (stage) stage.rest(!shown || (!full && !inSight)); };
  if ("IntersectionObserver" in window) new IntersectionObserver((all) => { inSight = all[all.length - 1].isIntersecting; rest(); }).observe(view);
  const idle = () => { if (!full) say(empty() ? "Nothing is painted yet." : ""); };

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
    const sensors = askSensors();
    full = true; area.classList.add("full"); hand.tabIndex = 0; aside(true); wake(); dress();
    try { await ready(); } catch { return; }       // the words that say so stay up, with the way back
    if (!full) return;
    stage.open(true); rest();
    sensors.then((may) => { if (may) stage.sense(); });
    stage.view(true);
    hint(); dress(); hand.focus({ preventScroll: true });
  }
  function close() {
    if (!full) return;
    stop();
    if (stage && stage.wearing) stage.takeOff();
    full = false; area.classList.remove("full"); more(false); hand.tabIndex = -1; aside(false);
    if (awake) awake.release().catch(() => {});
    if (stage) { stage.open(false); stage.view(false, { slowly: false }); rest(); idle(); }
    dress();
    view.scrollIntoView({ block: "nearest" });
    $("stage-open").focus({ preventScroll: true });
  }
  const more = (on) => { $("stage-bar").classList.toggle("open", on); $("st-more").setAttribute("aria-expanded", String(on)); $("st-more").textContent = on ? "Less" : "More"; };

  // What to do next, in words.
  function hint() {
    if (!stage || !full) return;
    const touch = matchMedia("(pointer: coarse)").matches, steers = document.pointerLockElement === hand, one = `${touch ? "Tap" : "Click"} a symbol to go round it.`;
    if (chosen) { say(`${chosen.kind === "star" ? "The star that opens a stroke" : sayAt(base.slices, chosen.slice, levelsOf(base.slices))[0]}. ${stage.byTurning ? "Turn" : steers ? "Move the mouse" : "Drag"} to go round it, ${touch ? "pinch" : "scroll"} to move on.`); return; }
    if (!stage.inside) { say(`Drag to go round the painting, ${touch ? "pinch" : "scroll"} to go nearer or further.${empty() ? "" : ` ${one}`}`); return; }
    if (doing && doing.kind === "play") { say(""); return; }
    const looking = `${stage.byTurning ? "Turn to look around." : steers ? "The mouse steers. Escape lets it go." : touch ? "Drag to look around." : "Drag to look around, or click once and the mouse steers."} ${touch ? "Pinch" : "Scroll"} to go forward or back.`;
    if (!doing) { say(!empty() && !laid ? `${looking} ${one}` : window.claude && !source ? `${looking} To paint, press Done and choose a sound file.` : `${looking} Then start painting.`); return; }
    say(`${byPress() ? (touch ? "Hold a finger down to paint." : "Hold the mouse button or the space bar to paint.") : doing.kind === "ear" ? "Listening. Each sound is laid where you look." : "The sound is laid where you look."} ${looking}`, { passing: true });
  }
  // The buttons, as they fit what is going on.
  function dress() {
    const kind = doing ? doing.kind : "", at = painting(), none = empty();
    area.classList.toggle("painting", at);
    $("st-go").textContent = at ? "Stop" : "Start painting";
    $("st-go").hidden = !at && !!window.claude;                  // inside Claude a page is not given the microphone
    $("st-with").hidden = at || !source; $("st-with").textContent = source ? `Paint with ${source.name}` : "";
    $("st-view").textContent = stage && !stage.inside ? "From inside" : "From outside";
    $("st-play").textContent = kind === "play" ? "Stop" : "Play";
    $("st-play").disabled = none || at;
    $("st-back").disabled = none && !at;
    $("st-clear").disabled = none && !source;
    $("st-share").disabled = $("st-save").disabled = none;
    $("stage-open").textContent = none ? "Paint in 3D" : "Step inside";
    $("st-thread-tick").hidden = !threads();
    $("stage-open").hidden = !!window.claude && none && !source;      // there is then nothing to do inside
    if (stage) {
      stage.holding = at && byPress();
      stage.needle.shown = full && kind !== "play";
      stage.needle.down = !at || !byPress() || stage.pressed;
    }
    busy(kind);
  }

  // ------------------------------------------------------------- painting
  // A sound that nobody painted makes room for the first one that somebody does.
  function room() { if (laid) { base = blank(); laid = false; } stage.steady(); if (!stage.inside && !stage.wearing) stage.view(true); }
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
  /** Paint with a sound file, or with a sound drawn before: it plays, and is laid where the eye is as it goes. Call it in a tap. */
  function withSource() {
    if (doing || !source || !stage) return;
    const { slices, file } = source, mine = doing = { kind: "file", go: new Go({ byEar: false }), slices, count: 0, start: performance.now(), peak: -40, end: () => [] };
    room();
    const over = () => { if (doing !== mine) return; hear(mine, slices.slice(mine.count, Math.ceil(mine.clock / SLICE + 1))); if (doing === mine) stop(); };
    const drawn = () => playSound({ samples: synth(slices), ended: over, failed: () => { if (doing === mine) { stop(); say("The sound could not be played here."); } } });
    mine.clock = 0;
    mine.sound = file ? playSound({ file, ended: over, failed: () => { if (doing === mine) mine.sound = drawn(); } }) : drawn();
    redraw(); hint(); dress();
  }
  // Some more slices were heard: lay each where the eye was in its eighth of a second.
  function hear(mine, fresh) {
    if (!fresh.length) return;
    for (const slice of fresh) {
      put(mine, slice);
      if (slice.kind === "note") stage.needle.ink = noteColours(slice.note)[0]; else if (slice.kind === "noise") stage.needle.ink = 1;
    }
    if (doing === mine && redraw().slices.length >= MOST) { stop(); say("The painting is full: it holds two minutes of sound."); }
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
    if (mine.kind === "play") { doing = null; mine.sound.stop(); stage.painting.reveal(null); dress(); hint(); idle(); return; }
    if (mine.go) {
      for (const slice of mine.end()) put(mine, slice);
      if (mine.sound) mine.sound.stop();
      mine.go.stop(); base = trimmed(join(base, mine.go.painted()));
    }
    doing = null;
    stage.needle.loud = 0; stage.needle.from = null; stage.needle.ink = 1;
    settled("painted"); hint(); idle();
  }
  /** Take the last stroke back. While painting, what has been painted so far is kept first, and painting goes on. */
  function back() {
    if (doing && doing.kind === "play") stop();
    if (doing && doing.go) { doing.go.stop(); base = trimmed(join(base, doing.go.painted())); doing.go = new Go({ byEar: doing.kind === "ear" }); }
    base = takeBack(base);
    if (empty()) laid = false;
    settled("painted"); hint(); idle();
  }
  function clear() { stop(); base = blank(); laid = false; source = null; if (stage) stage.standAt(null); settled("painted"); hint(); idle(); }

  // ------------------------------------------------------------- playing it again
  /** Play the painting, and let it grow as it was painted. Call it in a tap. */
  function play() {
    if (doing) { if (doing.kind === "play") stop(); return; }
    if (empty() || !stage) return;
    const mine = doing = { kind: "play", at: -1 };
    stage.letGo(); stage.painting.finish(); stage.painting.reveal(0);
    mine.sound = playSound({ samples: synth(base.slices), ended: () => { if (doing === mine) stop(); }, failed: () => { if (doing === mine) { stop(); say("The sound could not be played here."); } } });
    hint(); dress();
  }

  // ------------------------------------------------------------- one symbol by itself
  // All there is to point at: every star, medallion, chord and bead that is shown.
  function symbols() {
    const levels = levelsOf(base.slices), to = stage.painting.upTo;
    return strokesOf(base).flatMap((s, i) => symbolsOf(s, levels, (paths[i] ??= new Path(i)).lay(s.slices, s.eyes))).filter((one) => to === null || one.slice <= to);
  }
  /**
   * A tap or a click on the stage: on a symbol, the view takes hold of it; beside them, it lets go. A finger is wide,
   * and some symbols are small or have gaps, so each counts as a ball round its middle, and a near miss is a hit. Of
   * several on the line of sight it is the nearest to the eye; of several that were only just missed, the one missed least.
   */
  function tapped({ from, way, wide }) {
    if (painting() || empty() || stage.wearing) return null;
    let best = null;
    for (const one of symbols()) {
      const d = one.at.map((v, q) => v - from[q]), along = d[0] * way[0] + d[1] * way[1] + d[2] * way[2], off = Math.hypot(d[0] - way[0] * along, d[1] - way[1] * along, d[2] - way[2] * along) - one.size * 0.72;
      if (along < 0.05 || off > wide * along) continue;
      const rank = off <= 0 ? along : 1000 + off / along;
      if (!best || rank < best.rank) best = { rank, one };
    }
    if (best) { if (!chosen || String(best.one.at) !== String(chosen.at)) { stage.hold(best.one); chosen = best.one; hint(); dress(); } return true; }
    if (!chosen) return null;
    stage.letGo();
    return false;
  }

  // Every frame of the stage.
  function frame(now) {
    if (turning !== stage.byTurning) { turning = stage.byTurning; hint(); }
    const mine = doing;
    if (!mine) return;
    if (mine.kind === "play") {
      const at = Math.max(0, Math.floor(mine.sound.clock() / SLICE));
      if (at !== mine.at) { mine.at = at; stage.painting.reveal(at); }
      // The view goes along with the brush. In the rest before a stroke it goes to where that was painted from.
      let next = at;
      while (base.slices[next] && base.slices[next].kind === "quiet") next++;
      if (!stage.inside || chosen || !base.slices[next]) return;
      const stand = standOf(base.eyes[next]).join();
      if (stand !== mine.stand) { mine.stand = stand; stage.standAt(base.eyes[next]); }
      if (next === at) stage.follow(base.eyes[at]);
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
  /** A sound that was not painted, such as that of a flat drawing: it can be painted with. If nothing is painted yet, it is laid around the painter. */
  function take(slices, { name = "this sound", file = null } = {}) {
    stop();
    const first = slices.findIndex((s) => s.kind !== "quiet");
    source = first < 0 ? null : { name, slices, file };
    if (!empty() && !laid) { dress(); hint(); return false; }
    let to = slices.length;
    while (to > 0 && slices[to - 1].kind === "quiet") to--;
    const heard = first < 0 ? [] : slices.slice(first, to).map((s, index) => ({ ...s, index }));
    base = trimmed({ slices: heard, eyes: wander(heard), looks: heard.map(() => look()) }); laid = heard.length > 0;
    settled("taken"); hint(); idle();
    return laid;
  }
  /** A painting from a link. Returns whether the letters held one. */
  function fromLink(text) {
    stop();
    const got = unpackPainting(text), looks = got ? got.looks.filter((_, k) => got.slices[k].kind !== "quiet") : [];
    base = got ? { slices: got.slices, eyes: got.eyes, looks: got.looks } : blank(); laid = false; source = null;
    if (got) { $("st-thread").checked = got.thread; document.querySelector(`input[name="sky"][value="${got.night ? "night" : "paper"}"]`).checked = true; dance(got.disco); }      // as the painter left it
    if (looks.length) { document.querySelector(`input[name="solid"][value="${SOLIDS[looks[0]]}"]`).checked = true; $("st-mix").checked = looks.some((n) => n !== looks[0]); }
    settled("link"); hint(); idle();
    return looks.length > 0;
  }

  // ------------------------------------------------------------- the controls of the stage
  const tap = (id, f) => $(id).addEventListener("click", f);
  tap("stage-open", open);
  tap("stage-close", close);
  tap("st-go", () => { if (painting()) { stop(); return; } stop(); more(false); byEar(); hand.focus({ preventScroll: true }); });      // the space bar then belongs to the brush
  tap("st-with", () => { stop(); more(false); withSource(); hand.focus({ preventScroll: true }); });
  tap("st-play", () => { more(false); play(); });            // what More opened would cover the painting
  tap("st-back", back);
  tap("st-clear", clear);
  tap("st-view", () => { if (painting()) return; more(false); stage.view(!stage.inside); hint(); dress(); });
  tap("st-more", () => more(!$("stage-bar").classList.contains("open")));
  tap("st-headset", async () => {
    if (!doing && !window.claude) await byEar();          // the browser asks for the microphone here: from within the headset it could not
    try { await stage.putOn(); } catch { say("Tap Headset once more to go in."); }
  });
  for (const r of document.querySelectorAll('input[name="solid"]')) r.addEventListener("change", () => {
    if ($("st-mix").checked) return;                      // each stroke keeps the pattern it was begun in: this one is for those to come
    base = inLook(base, look());
    if (doing && doing.go) for (const run of doing.go.runs) run.looks.fill(look());
    redraw();
    const same = chosen && symbols().find((one) => one.slice === chosen.slice && one.kind === chosen.kind);      // what the view goes round stays the same symbol in the other pattern
    if (same) { stage.hold(same); chosen = same; }
  });
  for (const r of document.querySelectorAll('input[name="solid"]')) r.addEventListener("change", dress);
  $("st-thread").addEventListener("change", redraw);
  const sky = () => { area.classList.toggle("dark", night() || disco()); if (stage) { stage.night(night()); stage.disco(disco()); } };
  for (const r of document.querySelectorAll('input[name="sky"]')) r.addEventListener("change", sky);
  const dance = (on) => { $("st-disco").setAttribute("aria-pressed", String(on)); sky(); };
  tap("st-disco", () => {
    dance(!disco());
    if (disco()) more(false);                              // what More opened would cover it
    if (painting()) hand.focus({ preventScroll: true });      // the space bar still belongs to the brush
    if (disco() && matchMedia("(prefers-reduced-motion: reduce)").matches) say("This device asks for less motion, so the disco stands still.", { passing: true });
    else { hint(); idle(); }
  });
  for (const r of document.querySelectorAll('input[name="brush"]')) r.addEventListener("change", () => { dress(); hint(); });
  addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || !full || document.querySelector("dialog[open]") || (stage && stage.steers)) return;      // Escape also takes the mouse back from the view, and closes a box
    e.preventDefault(); if (chosen) stage.letGo(); else close();
  });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) wake(); else if (doing && !(stage && stage.wearing)) { stop(); say("Stopped when the page was put away."); } });

  return {
    /** Whether the painting is what the page shows. The stage is loaded the first time it is. */
    show(on) {
      if (!on) { close(); stop(); }
      shown = on; area.hidden = !on; rest(); dress(); sky();
      if (on) ready().catch(() => {});                    // it has said so itself
    },
    open, close, stop, play, clear, take, fromLink, say,
    get slices() { return base.slices; },
    get laid() { return laid; },
    get holds() { return !empty() || !!source; },
    get doing() { return doing ? doing.kind : ""; },
    get stage() { return stage; },
    get full() { return full; },
    get shown() { return shown; },
    get strokes() { return strokesOf(base).length; },
    /** The painting as letters for a link. */
    link: () => packPainting(base, { thread: thread(), night: night(), disco: disco() }),
    /** Whether there would be a black thread in it, and it is hidden. */
    get unthreaded() { return threads() && !thread(); },
    /** Whether there are ornaments in it. */
    get ornate() { return base.looks.some((n, k) => SOLIDS[n] === "ornaments" && base.slices[k].kind !== "quiet"); },
    // ---- the painting as files: the view of it as a picture, the painting in its colours, and solid for a printer
    picture: (long) => stage.picture(long),
    model: () => glbOf(shapes("build")),
    print: () => stlOf(shapes("cast")),
  };
  function shapes(how) {
    const levels = levelsOf(base.slices), beat = beatOf(base.slices), beats = new Set(beat ? beat.beats : []);
    return strokesOf(base).flatMap((s) => partsOf(s, levels, { beats, thread: thread() })).map((p) => p[how]());
  }
}
