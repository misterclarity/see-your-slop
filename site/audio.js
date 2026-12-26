// Sound into the page and out of it: the microphone, sound files and the loudspeaker. Nothing here leaves the page.
// What a voice sings is worked out in sound.js, what a band plays in music.js, and tape.js keeps a file to be played again.

import { PLAY_RATE, SLICE, SoundReader, wavOf, withConsonants } from "./sound.js";
import { LONGEST, TAPE_RATE, halved, tapeOf, tapesOf } from "./tape.js";
import { isVoice, readMusic } from "./music.js";
import { songId } from "./songs.js";
import { trackOf } from "./track.js";

/** What kind of sound the page is making, for iPads and iPhones: "playback" is heard on a silent device, and "auto" is what listening starts from. */
export function audioSession(type) { try { if (navigator.audioSession) navigator.audioSession.type = type; } catch { /* not every browser has it */ } }

// An error whose words can be shown as they are.
const say = (words) => Object.assign(new Error(words), { shown: true });

/**
 * Open the microphone. `take` is given the samples, piece by piece, as they are heard. Call it in the tap itself: some
 * browsers only let sound start from a tap. Resolves to { rate, start, close }; fails with words that can be shown.
 * `file`: whether a sound file would do as well, which is then said.
 */
export async function openEar(take, { file = true } = {}) {
  audioSession("auto");                                  // back to what the browser picks by itself, which lets the microphone in
  const Context = window.AudioContext || window.webkitAudioContext, media = navigator.mediaDevices;
  const or = file ? " Open a sound file instead." : "";
  if (!Context || !media || !media.getUserMedia) throw say(`This browser cannot give a page the microphone.${or}`);
  const context = new Context();
  context.resume().catch(() => {});
  let stream;
  try {
    // as the microphone hears it: no filter that would remove what is not speech, no levelling of loud and quiet
    stream = await media.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
  } catch (e) {
    context.close().catch(() => {});
    throw say(e && (e.name === "NotAllowedError" || e.name === "SecurityError") ? `The microphone was not allowed. Allow it for this page in the browser's settings${file ? ", or open a sound file instead" : ""}.`
      : e && e.name === "NotFoundError" ? `No microphone was found.${or}` : `The microphone could not be opened.${or}`);
  }
  const source = context.createMediaStreamSource(stream), mute = context.createGain();
  mute.gain.value = 0;                                  // the page listens; it plays nothing back
  let node, open = true;
  try {
    await context.audioWorklet.addModule("./listen.js");
    node = new AudioWorkletNode(context, "listen", { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] });
    node.port.onmessage = (e) => { if (open) take(e.data); };
  } catch {                                             // an older browser: the same samples, taken on the page's own thread
    node = context.createScriptProcessor(2048, 1, 1);
    node.onaudioprocess = (e) => { if (open) take(new Float32Array(e.inputBuffer.getChannelData(0))); };
  }
  return {
    rate: context.sampleRate,
    /** Let the sound in. Before this, nothing is taken. */
    start() { source.connect(node); node.connect(mute); mute.connect(context.destination); },
    close() {
      if (!open) return;
      open = false;
      for (const track of stream.getTracks()) track.stop();
      try { node.disconnect(); if (node.port) node.port.onmessage = null; else node.onaudioprocess = null; } catch { /* already gone */ }
      context.close().catch(() => {});
    },
  };
}

// ------------------------------------------------------------- sound files
// The page has a turn of its own twenty times a second, so that it stays awake. Timers would not do for that: in a window that is not in front they come once a second.
let turned = 0;
const turn = async () => { if (performance.now() - turned < 50) return; await new Promise((go) => { const { port1, port2 } = new MessageChannel(); port1.onmessage = () => { port1.close(); go(); }; port2.postMessage(0); }); turned = performance.now(); };
/** The largest file that is opened, in bytes. */
export const HEAVIEST = 160e6;
const LONG = LONGEST * SLICE;      // and the longest, in seconds. What it unpacks to takes 23 megabytes a minute

/** How long a sound file is, in seconds, as the browser's player says. NaN if it does not say. */
function lengthOf(file) {
  return new Promise((ok) => {
    const player = new Audio(), url = URL.createObjectURL(file), done = () => { clearTimeout(timer); const { duration } = player; player.onloadedmetadata = player.onerror = null; player.removeAttribute("src"); player.load(); URL.revokeObjectURL(url); ok(duration); }, timer = setTimeout(done, 2500);
    player.preload = "metadata"; player.onloadedmetadata = player.onerror = done; player.src = url;
  });
}
const decoded = (Offline, data) => new Promise((ok, no) => { const p = new Offline(1, 1, TAPE_RATE).decodeAudioData(data, ok, no); if (p && p.catch) p.catch(no); });

/**
 * Open a sound file, and put it on a tape (tape.js): the first ten minutes of it, if there are more. Any kind that this
 * browser can play will do, and a video as well, of which only the sound is taken. Fails with words that can be shown.
 */
export async function openSoundFile(file) {
  const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext, no = () => say("That file could not be read as sound. Try a WAV, MP3 or M4A file.");
  if (!Offline) throw no();
  const long = await lengthOf(file), much = long > LONG * 1.1, track = await trackOf(file).catch(() => null);
  if (track && track.film && track.take === null) throw say("There is no sound in that video.");
  // Of a file that is much longer only the first part is unpacked: with all of it the browser could run out of memory. Most kinds can be cut anywhere. Of an MP4 the sound itself is taken out (track.js), as from any video.
  const alone = track && track.take && (track.film || much) ? await track.take(LONG + 15).catch(() => null) : null, open = async (some) => {
    if (some.size > HEAVIEST) throw say(`That file is too large to open here. Choose one under ${HEAVIEST / 1e6} megabytes.`);
    const data = await some.arrayBuffer(), id = await songId(data);
    return { some, id, audio: await decoded(Offline, data) };
  };
  let got = alone && await open(alone).catch(() => null);
  if (!got) try { got = await open(much ? file.slice(0, Math.ceil(file.size * (LONG + 15) / long)) : file); }
  catch (e) { throw e.shown ? e : much ? say(`That file is ${Math.round(long / 60)} minutes long, and one of its kind can only be opened up to ${LONG / 60} minutes. Choose a shorter one, or save it as an MP3.`) : no(); }
  const { some, id, audio } = got;
  if (!(audio.length > TAPE_RATE / 100)) throw say("There is no sound in that file.");
  const tape = await tapeOf(audio, { name: file.name || "", rest: turn });
  if (much) tape.cut = true;
  tape.id = id; tape.file = new File([some], tape.name, { type: some.type || file.type });
  return tape;
}
// The one that came with the page is fetched from where the page is.
const broughtAlong = async ({ url, name }) => { const got = await fetch(url); if (!got.ok) throw new Error(`${got.status}`); return new File([await got.blob()], name, { type: "audio/mpeg" }); };
/** Bring the samples of a tape that is asleep. `find` gives its file by its number, or null: the tape is then lost. */
export function wakeTape(tape, find) {
  return tape.waking ??= (async () => {
    await tape.told;
    if (tape.asleep) {
      try {
        const fresh = await openSoundFile(tape.file ||= await (tape.url ? broughtAlong(tape) : find(tape.id))), long = tape.count * TAPE_RATE * SLICE * fresh.channels;
        if (fresh.samples.length < long) { const more = new Int16Array(long); more.set(fresh.samples); fresh.samples = more; }      // another decoder can make it a little shorter
        tape.channels = fresh.channels; tape.samples = fresh.samples.subarray(0, long);
      } catch { tape.lost = true; tape.tried = performance.now(); }
    }
    tape.waking = null;
  })();
}
/** The same for all that these slices are from, one after the other. Null if none of them is asleep. What came with the page and could not be fetched is asked for again, a while later. */
export function wakeAll(slices, find) {
  for (const { tape } of slices) if (tape && tape.lost && tape.url && performance.now() - tape.tried > 2000) tape.lost = false;
  const some = tapesOf(slices).filter((tape) => tape.asleep);
  return some.length ? some.reduce((before, tape) => before.then(() => wakeTape(tape, find)), Promise.resolve()) : null;
}

/**
 * Read a tape: what is heard in each eighth of a second of it. `voice`: whether it is read as one voice (SoundReader in
 * sound.js) or as music (music.js); null leaves that to be found out. What it was read as, and its beat, is then noted on the
 * tape. `progress` is told how far it is, in percent.
 */
export async function readTape(tape, { voice = null, progress = () => {} } = {}) {
  const many = tape.count * TAPE_RATE * SLICE, piece = TAPE_RATE * 2, got = [];
  tape.voice = voice ?? await isVoice((at, n) => tape.mono(at, n), { rate: TAPE_RATE, length: many, rest: turn });
  tape.beats = [];
  if (tape.voice) {
    const reader = new SoundReader(TAPE_RATE);
    for (let at = 0; at < many; at += piece) {          // two seconds at a time
      got.push(...reader.push(tape.mono(at, Math.min(piece, many - at))));
      progress(Math.round(Math.min(many, at + piece) / many * 100));
      await turn();
    }
    got.push(...reader.finish());
  } else {
    const { slices, beats } = await readMusic(await halved(tape, { rest: turn }), { progress: (part) => progress(Math.round(part * 100)), rest: turn });
    got.push(...slices); tape.beats = beats;
  }
  return (tape.voice ? withConsonants(got.slice(0, tape.count)) : got).map((s, index) => ({ ...s, index, tape, cue: index }));           // a consonant is part of its note
}

// The sound goes out as a sound file through the browser's own player (an audio element). On an iPad or iPhone that
// is the way that is heard on the loudspeaker when the device is set to silent: sound made with Web Audio is treated
// there like the sounds of a game and is muted, though it still reaches headphones. Web Audio is kept as the second
// way, for a browser that will not play the file.
const speaker = new Audio();
let voice = null;         // Web Audio's way out, made only if the player fails

// A twentieth of a second of silence.
const SILENCE = new Blob([wavOf(new Float32Array(2400))], { type: "audio/wav" });
/** Call this in a tap after which something is to be played, but not at once: a browser that lets sound begin only in a tap then lets it begin later. */
export function prime() { audioSession("playback"); try { const url = URL.createObjectURL(SILENCE); speaker.onended = speaker.onerror = null; speaker.loop = false; speaker.src = url; const p = speaker.play(); if (p && p.catch) p.catch(() => {}); setTimeout(() => URL.revokeObjectURL(url), 2000); } catch { /* then it may not play, and says so */ } }

/**
 * Play samples, `rate` a second, or a sound file (`file`, so many `seconds` long). Call it in a tap. `ended` is called when it is over by
 * itself, `failed` when it cannot be played here. With `loop` it is played over and over until it is
 * stopped. Returns { clock, stop }: the seconds played so far, every time through counted, and the way to end it.
 */
export function playSound({ samples = null, rate = PLAY_RATE, file = null, seconds = samples ? samples.length / rate : 0, loop = false, ended = () => {}, failed = () => {} }) {
  audioSession("playback");
  let over = false;
  const mine = { clock: () => 0, stop() { if (over) return; over = true; halt(); } };
  let halt = () => {};
  const finish = (how) => { if (over) return; over = true; halt(); how(); };
  const byWebAudio = async () => {
    if (over) return;
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) { finish(failed); return; }
    try {
      voice = voice || new Context();
      if (voice.state === "suspended") voice.resume();
      let buffer;
      if (file) { const data = await file.arrayBuffer(); buffer = await new Promise((ok, no) => { const p = voice.decodeAudioData(data, ok, no); if (p && p.catch) p.catch(no); }); if (over) return; }
      else { buffer = voice.createBuffer(1, samples.length, rate); buffer.getChannelData(0).set(samples); }
      const source = voice.createBufferSource(), began = voice.currentTime + 0.06;
      source.buffer = buffer; source.loop = loop; source.connect(voice.destination); source.start(began);
      source.onended = () => finish(ended);
      mine.clock = () => voice.currentTime - began;
      halt = () => { source.onended = null; try { source.stop(); } catch { /* it had ended by itself */ } };
    } catch { finish(failed); }
  };
  try {
    const url = URL.createObjectURL(file || new Blob([wavOf(samples, rate)], { type: "audio/wav" })), long = loop ? seconds : 0;
    let moved = false, times = 0, was = 0;
    const drop = () => { speaker.onended = speaker.onerror = null; speaker.pause(); URL.revokeObjectURL(url); };
    const other = () => { if (moved || over) return; moved = true; drop(); byWebAudio(); };       // the player would not take it
    halt = drop;
    speaker.onended = () => finish(ended);
    speaker.onerror = other;
    speaker.loop = loop;
    speaker.src = url;
    mine.clock = () => { const now = speaker.currentTime; if (now < was - long / 2) times++; was = now; return times * long + now; };      // back at the start of the file: that was another time through
    const started = speaker.play();
    if (started && started.catch) started.catch((e) => { if (!over && !(e && e.name === "AbortError")) other(); });
  } catch { byWebAudio(); }
  return mine;
}
