// The part of the Save box that makes a film with sound of what Play shows (film.js). It asks for a shape and a length,
// says how far it has come, and then has the film itself: to look at, to save and to share.

import { canFilm, makeFilm, makesMov } from "./film.js";
import { allows } from "./stage.js";

const SHAPES = { wide: [1920, 1080], upright: [1080, 1920], square: [1080, 1080] }, FPS = 30;
const LONG = 75;                              // of what plays for more seconds than this, a part can be filmed as well

const short = (seconds) => { const n = Math.round(seconds); return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, "0")}`; };
const some = (n, what) => `${n} ${what}${n === 1 ? "" : "s"}`;
/** So many seconds in words: 1 minute 12 seconds. */
const spoken = (seconds) => { const n = Math.max(1, Math.round(seconds)), m = Math.floor(n / 60); return [m ? some(m, "minute") : "", n % 60 || !m ? some(n % 60, "second") : ""].filter(Boolean).join(" "); };

/**
 * How much of it can be filmed: { list: [{ seconds, words }], first }, and which of these is chosen to begin with. Infinity is
 * all of it, once. What goes `round` and round, as in the disco, can also be filmed so many times over, up to about a minute.
 * `cut`: it is longer than what is played.
 */
export function lengthsOf(lasts, round, cut = false) {
  const all = { seconds: Infinity, words: `${cut ? "All that is played" : "All of it"} · ${short(lasts)}` };
  if (lasts > LONG) return { list: [{ seconds: 30, words: "The first 30 seconds" }, { seconds: 60, words: "The first minute" }, all], first: 1 };
  if (!round) return { list: [all], first: 0 };
  const times = [...new Set([1, Math.max(1, Math.round(30 / lasts)), Math.max(1, Math.round(60 / lasts))])], off = times.map((n) => Math.abs(n * lasts - 30));
  return { list: times.map((n) => ({ seconds: n === 1 ? Infinity : n * lasts, words: `${["", "Once", "Twice"][n] || `${n} times`} · ${short(n * lasts)}` })), first: off.indexOf(Math.min(...off)) };
}

/**
 *   $         finds an element of the page by its id
 *   save      (blob, name): save a file, the way it is done here. A promise, which fails with the code "declined" if somebody thought better of it
 *   making    is told true when a film is begun, and false when it is over: nothing else can be made meanwhile
 *   picked    is told the shape that was chosen
 *   home      where the page is, outside Claude
 */
export function createFilmBox({ $, save, making = () => {}, picked = () => {}, home }) {
  const box = $("save-film"), video = $("film-seen"), peek = $("film-peek"), say = (words) => { $("film-note").textContent = words; };
  let subject = null, film = null, stop = null, lengths = null, shape = "";
  const chosen = (name) => { const r = box.querySelector(`input[name="${name}"]:checked`); return r ? r.value : ""; };
  const part = (name) => { for (const one of ["ask", "doing", "done"]) $(`film-${one}`).hidden = one !== name; };
  const drop = () => { if (!film) return; video.pause(); video.removeAttribute("src"); video.load(); URL.revokeObjectURL(film.url); film = null; };
  for (const r of box.querySelectorAll('input[name="film-shape"]')) r.addEventListener("change", () => { shape = r.value; picked(shape); });

  // The choices, for what is there now.
  async function ask() {
    part("ask");
    const of = subject, { lasts, round, cut, inside, what } = of;
    if (!shape) $(`film-${innerWidth > innerHeight * 1.15 ? "wide" : innerHeight > innerWidth * 1.15 ? "upright" : "square"}`).checked = true;      // the way the window is
    $("film-side").hidden = inside === null;
    if (inside !== null) $(inside ? "film-inside" : "film-outside").checked = true;
    lengths = lengthsOf(lasts, round, cut);
    $("film-length").hidden = lengths.list.length < 2;
    $("film-lengths").replaceChildren(...lengths.list.flatMap(({ words }, i) => {
      const r = document.createElement("input"), l = document.createElement("label");
      r.type = "radio"; r.name = "film-long"; r.id = l.htmlFor = `film-long-${i}`; r.value = i; r.checked = i === lengths.first; l.textContent = words;
      return [r, l];
    }));
    let cannot = canFilm() ? "" : "This browser cannot make a film. A current Safari, Chrome, Edge or Firefox can.";
    if (!cannot && window.claude && await makesMov()) cannot = "Inside Claude a film can only be saved as an MP4, and this browser cannot make one with sound in it. The page itself can:";      // it would be a MOV, which is not let through there
    if (subject !== of) return;
    $("film-what").textContent = cannot || `Or a film with sound: ${what}${lengths.list.length < 2 ? `, ${spoken(lasts)} long` : ""}.`;
    $("film-home").hidden = !cannot || !canFilm(); $("film-home").href = home;
    $("film-choices").hidden = $("film-go").hidden = !!cannot;
  }

  // A device that is not touched for a while goes dark, and stops working.
  let lock = null;
  const awake = () => { if (stop && !document.hidden && navigator.wakeLock && allows("screen-wake-lock")) navigator.wakeLock.request("screen").then((got) => { if (stop) lock = got; else got.release(); }).catch(() => {}); };
  document.addEventListener("visibilitychange", awake);

  async function make() {
    if (stop) return;
    const of = subject, [width, height] = SHAPES[chosen("film-shape")] || SHAPES.wide, inside = chosen("film-side") === "inside", { seconds } = lengths.list[+chosen("film-long") || 0], mine = stop = new AbortController();
    drop(); say(""); part("doing"); making(true); awake();
    peek.width = Math.round(width / 3); peek.height = Math.round(height / 3); box.style.setProperty("--wide", width / height);
    $("film-bar").value = 0; $("film-say").textContent = "Preparing."; $("film-stop").focus({ preventScroll: true }); box.scrollIntoView({ block: "nearest" });
    await new Promise((go) => setTimeout(go, 60));     // the words are shown before the work begins
    const g = peek.getContext("2d");
    let peeked = -1e9, poster = null, times = 0;
    try {
      await of.fetch();
      const made = await makeFilm({
        open: () => { times++; return of.reel({ width, height, fps: FPS, inside, seconds }); }, width, height, signal: mine.signal,
        progress(done, left) {
          const n = left === null ? null : left > 20 ? Math.ceil(left / 5) * 5 : Math.ceil(left);
          $("film-bar").value = done;
          $("film-say").textContent = `${times > 1 ? "It did not come out right, so it is made again in another way. " : ""}${done >= 1 ? "Looking it over." : `${Math.floor(done * 100)} percent drawn.${n === null ? "" : ` About ${spoken(n)} left.`}`}`;
          if (!poster && done > 0.3) poster = peek.toDataURL("image/jpeg", 0.8);
        },
        // Now and then a picture of it, and no more often than that: at this speed the disco would flicker.
        peek(canvas) { const now = performance.now(); if (now - peeked < 1200) return; peeked = now; g.drawImage(canvas, 0, 0, peek.width, peek.height); },
      });
      film = { ...made, of: of.of, name: `${of.name}.${made.name}`, url: URL.createObjectURL(made.film), poster: poster || peek.toDataURL("image/jpeg", 0.8) };
    } catch (e) {
      if (e.code !== "stopped") say({ cannot: "This browser cannot make a film of this size. Another shape may work." }[e.code] || "The film could not be made here. A shorter one may work.");
    }
    stop = null; making(false);
    if (lock) { lock.release().catch(() => {}); lock = null; }
    if (subject !== of) return;                        // the box was closed, or is about something else by now
    if (film) { show(); say(film.seen === "wrong" ? "Look at the film before you save it: this browser may have put other pictures into it than the ones that were drawn." : "The film is ready."); $("film-save").focus({ preventScroll: true }); box.scrollIntoView({ block: "nearest" }); } else { part("ask"); $("film-go").focus({ preventScroll: true }); }
  }

  // It is ready: here it is.
  function show() {
    const { film: file, name, url, poster, seconds, width, height, kinds } = film, mov = name.endsWith("mov");
    part("done");
    video.hidden = false; video.poster = poster; video.src = url; box.style.setProperty("--wide", width / height);
    $("film-facts").textContent = `${spoken(Math.floor(seconds))}, ${width} by ${height}, ${file.size < 1e7 ? (file.size / 1e6).toFixed(1) : Math.round(file.size / 1e6)} MB. ${mov ? `A MOV file with ${kinds[0]} and ${kinds[1]}, because this browser cannot make an MP4 with sound.` : `An MP4 file with ${kinds.join(" and ")}.`}`;
    $("film-save").textContent = "Save the film"; $("film-save").disabled = false;
    let can = false;
    try { can = !window.claude && !!navigator.canShare && navigator.canShare({ files: [asFile()] }); } catch { /* then not */ }
    $("film-share").hidden = !can;
    $("film-photos").hidden = !can || !/apple/i.test(navigator.vendor || "") || !navigator.maxTouchPoints;
  }
  const asFile = () => new File([film.film], film.name, { type: film.film.type });
  video.addEventListener("error", () => { if (film && video.getAttribute("src")) video.hidden = true; });      // it cannot be played here, but it can be saved

  $("film-go").addEventListener("click", make);
  $("film-stop").addEventListener("click", () => { if (stop) stop.abort(); });
  $("film-again").addEventListener("click", () => { drop(); say(""); ask(); });
  $("film-save").addEventListener("click", async () => {
    const b = $("film-save");
    b.disabled = true; say("");
    try { await save(film.film, film.name); b.textContent = "Save the film: saved"; }
    catch (e) { if (!(e && e.code === "declined")) say("The film could not be saved from here."); }
    b.disabled = false;
  });
  $("film-share").addEventListener("click", async () => {
    try { await navigator.share({ files: [asFile()] }); }
    catch (e) { if (!(e && e.name === "AbortError")) say("The film could not be shared from here. Save it instead."); }
  });

  return {
    /** Whether a film is being made. */
    get busy() { return !!stop; },
    /** The shape that was chosen here, or was the last time. */
    get shape() { return shape; },
    set shape(name) { if (SHAPES[name]) { shape = name; $(`film-${name}`).checked = true; } },
    /**
     * The box is opened. `next`: what there is to film, or null:
     *   of         what it is of, as a list. If a film of the very same was made before, it is still there
     *   what       in words
     *   name       what the file is to be called, without its ending
     *   lasts      how many seconds it plays; round: whether it then begins again; cut: whether there would be more to play
     *   inside     whether it is seen from inside now; null if there is no inside
     *   fetch      fetches what is needed for it first: a promise, or null if it is all there
 *   reel       gives the reel of the film: ({ width, height, fps, inside, seconds })
     */
    open(next) {
      subject = next; say(""); box.hidden = !next;
      if (!next) { drop(); return; }
      if (film && film.of.length === next.of.length && film.of.every((one, i) => one === next.of[i])) show(); else { drop(); ask(); }
    },
    /** The box is closed. A film that is not finished is given up, one that is finished is kept for a while. */
    close() { subject = null; video.pause(); if (stop) stop.abort(); },
  };
}
