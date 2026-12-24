// Sound into the page and out of it: the microphone, sound files and the loudspeaker. Nothing here leaves the page.
// What is heard is worked out in sound.js.

import { MAX_SLICES, PLAY_RATE, SLICE, SoundReader, wavOf, withConsonants } from "./sound.js";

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
  const or = file ? " Choose a sound file instead." : "";
  if (!Context || !media || !media.getUserMedia) throw say(`This browser cannot give a page the microphone.${or}`);
  const context = new Context();
  context.resume().catch(() => {});
  let stream;
  try {
    // as the microphone hears it: no filter that would remove what is not speech, no levelling of loud and quiet
    stream = await media.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
  } catch (e) {
    context.close().catch(() => {});
    throw say(e && (e.name === "NotAllowedError" || e.name === "SecurityError") ? `The microphone was not allowed. Allow it for this page in the browser's settings${file ? ", or choose a sound file instead" : ""}.`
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

/**
 * Read a sound file. `progress` is told how far it is, in percent. Resolves to { slices, cut }: `cut` says whether
 * there was more than two minutes of it. Fails with words that can be shown.
 */
export async function readSoundFile(file, progress = () => {}) {
  const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  if (file.size > 60e6) throw say("That file is too large to open here. Choose one under 60 megabytes.");
  try {
    if (!Offline) throw new Error("no decoder");
    const data = await file.arrayBuffer();
    const audio = await new Promise((ok, no) => { const p = new Offline(1, 1, 44100).decodeAudioData(data, ok, no); if (p && p.catch) p.catch(no); });
    const most = Math.ceil(audio.sampleRate * MAX_SLICES * SLICE), n = Math.min(audio.length, most), mono = new Float32Array(n);
    for (let c = 0; c < audio.numberOfChannels; c++) { const from = audio.getChannelData(c); for (let i = 0; i < n; i++) mono[i] += from[i] / audio.numberOfChannels; }
    const reader = new SoundReader(audio.sampleRate), got = [], piece = audio.sampleRate * 2;
    for (let at = 0; at < n; at += piece) {             // two seconds at a time, so the page stays awake
      got.push(...reader.push(mono.subarray(at, at + piece)));
      progress(Math.round(Math.min(n, at + piece) / n * 100));
      await new Promise((go) => setTimeout(go));
    }
    got.push(...reader.finish());
    return { slices: withConsonants(got.slice(0, MAX_SLICES)), cut: audio.length > most };           // a consonant is part of its note
  } catch { throw say("That file could not be read as sound. Try a WAV, MP3 or M4A file."); }
}

// The sound goes out as a sound file through the browser's own player (an audio element). On an iPad or iPhone that
// is the way that is heard on the loudspeaker when the device is set to silent: sound made with Web Audio is treated
// there like the sounds of a game and is muted, though it still reaches headphones. Web Audio is kept as the second
// way, for a browser that will not play the file.
const speaker = new Audio();
let voice = null;         // Web Audio's way out, made only if the player fails

/**
 * Play samples, `rate` a second, or a sound file as it is (`file`). Call it in a tap. `ended` is called when it is over by
 * itself, `failed` when it cannot be played here. With `loop` the samples are played over and over until they are
 * stopped. Returns { clock, stop }: the seconds played so far, every time through counted, and the way to end it.
 */
export function playSound({ samples = null, rate = PLAY_RATE, file = null, loop = false, ended = () => {}, failed = () => {} }) {
  audioSession("playback");
  let over = false;
  const mine = { clock: () => 0, stop() { if (over) return; over = true; halt(); } };
  let halt = () => {};
  const finish = (how) => { if (over) return; over = true; halt(); how(); };
  const byWebAudio = () => {
    if (over) return;
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context || !samples) { finish(failed); return; }
    try {
      voice = voice || new Context();
      if (voice.state === "suspended") voice.resume();
      const buffer = voice.createBuffer(1, samples.length, rate);
      buffer.getChannelData(0).set(samples);
      const source = voice.createBufferSource(), began = voice.currentTime + 0.06;
      source.buffer = buffer; source.loop = loop; source.connect(voice.destination); source.start(began);
      source.onended = () => finish(ended);
      mine.clock = () => voice.currentTime - began;
      halt = () => { source.onended = null; try { source.stop(); } catch { /* it had ended by itself */ } };
    } catch { finish(failed); }
  };
  try {
    const url = URL.createObjectURL(file || new Blob([wavOf(samples, rate)], { type: "audio/wav" })), long = loop ? samples.length / rate : 0;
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
