// The tape that keeps a sound file: what is played of it is what was in the file, sample for sample.
// Run: node test/tape.test.mjs
import { LONGEST, TAPE_RATE, Tape, halved, placeOn, recorded, recordedIn, recordingOf, tapeOf } from "../site/tape.js";
import { SLICE, synth } from "../site/sound.js";

let failed = 0;
const check = (ok, what, got) => { if (!ok) { failed++; console.log("FAIL", what, got === undefined ? "" : `\n   got ${JSON.stringify(got).slice(0, 400)}`); } };
const PER = TAPE_RATE * SLICE;
/** What a browser hands out when it has decoded a file: `channels` functions of the sample's number. */
const audio = (length, ...channels) => { const all = channels.map((f) => Float32Array.from({ length }, (_, i) => f(i))); return { length, numberOfChannels: all.length, sampleRate: TAPE_RATE, getChannelData: (c) => all[c] }; };
const saw = (k) => (i) => ((i * k) % 2000) / 2000 - 0.5;      // every sample can be told from its neighbours
const from = (tape, a, b) => Array.from({ length: b - a }, (_, k) => ({ kind: "note", index: k, note: 60, hz: 261.6, db: -12, bright: 1, tape, cue: a + k }));
const quiet = (n) => Array.from({ length: n }, () => ({ kind: "quiet" })), sung = (n, note = 69) => Array.from({ length: n }, () => ({ kind: "note", note, hz: 440 * 2 ** ((note - 69) / 12), db: -12, bright: 0 }));
/** A WAV taken apart: { channels, rate, samples }. */
async function open(file) {
  const b = new DataView(await file.arrayBuffer()), word = (at) => String.fromCharCode(...[0, 1, 2, 3].map((i) => b.getUint8(at + i)));
  const said = b.getUint32(40, true);
  return { ok: word(0) === "RIFF" && word(8) === "WAVE" && word(12) === "fmt " && word(36) === "data" && b.getUint32(4, true) === b.byteLength - 8 && said === b.byteLength - 44 && b.getUint16(34, true) === 16 && b.getUint32(28, true) === b.getUint32(24, true) * b.getUint16(32, true), channels: b.getUint16(22, true), rate: b.getUint32(24, true), samples: new Int16Array(b.buffer.slice(44)) };
}
const same = (a, b, slack = 0) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) <= slack);

// ---- onto the tape
{
  const tape = await tapeOf(audio(PER * 3 + 100, saw(7), saw(11)), { name: "two.wav" });
  check(tape.count === 4 && tape.channels === 2 && tape.samples.length === PER * 4 * 2 && !tape.cut && tape.name === "two.wav" && tape.seconds === 0.5, "tape: a file is kept with both its channels, and its last slice is filled up", [tape.count, tape.channels, tape.samples.length, tape.seconds]);
  check([0, 5, 4000, PER * 3 + 99].every((i) => Math.abs(tape.samples[i * 2] / 32768 - saw(7)(i)) < 1e-4 && Math.abs(tape.samples[i * 2 + 1] / 32768 - saw(11)(i)) < 1e-4) && tape.samples.subarray((PER * 3 + 100) * 2).every((v) => v === 0), "tape: every sample is where it was");
  const one = await tapeOf(audio(PER, saw(7)));
  check(one.channels === 1 && one.samples.length === PER, "tape: a file with one channel has one here too");
  const exact = [-32768, -20001, -1, 0, 1, 77, 32767], again = await tapeOf(audio(exact.length, (i) => exact[i] / 32768));
  check(exact.every((v, i) => again.samples[i] === v), "tape: a file of 16 bits is the same again, to the last bit", [...again.samples.subarray(0, 7)]);
  const loud = await tapeOf(audio(PER, (i) => 1.25 * Math.sin(i / 9)));
  check(Math.max(...loud.samples) > 32000 && Math.abs(loud.samples[100] / 32768 - Math.sin(100 / 9)) < 2e-3, "tape: what comes out a little louder than it can be is turned down as a whole, not cut off", Math.max(...loud.samples));
  const film = await tapeOf(audio(PER, () => 0.5, () => 0, () => 0.2, () => 0.9, () => 0.1, () => 0.3)), [left, right] = film.samples;
  check(film.channels === 2 && left > right && right > 0 && left / right > 1.2, "tape: of six channels both sides keep what is theirs, and share what is in the middle", [left, right]);
  let rests = 0;
  const long = await tapeOf(audio(PER * 12, saw(3)), { most: 10, rest: () => { rests++; } });
  check(long.count === 10 && long.cut && rests > 0 && LONGEST * SLICE === 600, "tape: a longer file is cut, and says so", [long.count, long.cut]);
  const none = await tapeOf(audio(0, saw(3)));
  check(none.count === 0, "tape: nothing makes an empty one");
  const mono = tape.mono(PER, 4);
  check([0, 1, 2, 3].every((i) => Math.abs(mono[i] - (saw(7)(PER + i) + saw(11)(PER + i)) / 2) < 1e-4) && tape.mono(-3, 5)[0] === 0 && tape.mono(PER * 4 - 1, 4)[3] === 0, "tape: as one channel it is the mean of both, and silence beyond its ends");
}
// ---- half as many samples, to read music from
{
  const wave = (hz) => audio(PER * 4, (i) => 0.5 * Math.sin(2 * Math.PI * hz * i / TAPE_RATE)), power = (a) => Math.sqrt(a.subarray(2000, a.length - 2000).reduce((s, v) => s + v * v, 0) / (a.length - 4000));
  const [low, mid, high, over] = await Promise.all([200, 5000, 16500, 20000].map(async (hz) => power(await halved(await tapeOf(wave(hz))))));
  check(Math.abs(low - 0.3535) < 0.004 && Math.abs(mid - 0.3535) < 0.01, "half: what a tune is made of is as loud as before", [low, mid]);
  check(high < 0.015 && over < 0.004, "half: what would come back as a wrong note is gone", [high, over]);
  const h = await halved(await tapeOf(wave(200)));
  check(h.length === PER * 2 && Math.abs(h[3000] - 0.5 * Math.sin(2 * Math.PI * 200 * 6000 / TAPE_RATE)) < 2e-3, "half: and nothing is moved", h.length);
}
// ---- what is played
{
  const tape = await tapeOf(audio(PER * 8, saw(7), saw(11))), all = from(tape, 0, 8), whole = recordingOf(all), wav = await open(whole.file);
  check(wav.ok && wav.channels === 2 && wav.rate === 48000 && whole.seconds === 1 && same(wav.samples, tape.samples), "play: all of a file is the file itself, sample for sample", [wav.ok, wav.channels, whole.seconds]);
  check(whole.file.type === "audio/wav" && recordingOf(sung(4)) === null && recordingOf(all, { from: 3, to: 3 }) === null, "play: what was not in a file has no recording");
  const part = await open(recordingOf(all, { from: 2, to: 5 }).file), there = tape.samples.subarray(PER * 2 * 2, PER * 5 * 2), edge = 192 * 2;
  check(part.samples.length === PER * 3 * 2 && same(part.samples.subarray(edge, -edge), there.subarray(edge, -edge)), "play: a part of it is that part");
  check(Math.abs(part.samples[0]) <= Math.abs(there[0]) / 50 && Math.abs(part.samples[4]) < Math.abs(there[4]) * 0.05 && Math.abs(part.samples.at(-1)) <= Math.abs(there.at(-1)) / 50, "play: it begins and ends softly, so that nothing clicks", [part.samples[0], there[0]]);
  // painted now and then: what lies between two strokes is silence, and each stroke is what was heard then
  const some = [...from(tape, 1, 3), ...quiet(6), ...from(tape, 6, 8)], played = await open(recordingOf(some).file);
  check(played.samples.length === PER * 10 * 2 && played.samples.subarray(PER * 2 * 2, PER * 8 * 2).every((v) => v === 0) && same(played.samples.subarray(PER * 8 * 2 + edge), tape.samples.subarray(PER * 6 * 2 + edge)), "play: a painting with rests plays its pieces of the file where they belong");
  // a long rest that was cut short, or a brush that was lifted for a moment: the file is left at one place and goes on at another
  const jump = await open(recordingOf([...from(tape, 0, 2), ...from(tape, 5, 7)]).file);
  check(jump.samples.length === PER * 4 * 2 && same(jump.samples.subarray(PER * 2 * 2 + edge, PER * 4 * 2 - edge), tape.samples.subarray(PER * 5 * 2 + edge, PER * 7 * 2 - edge)) && Math.abs(jump.samples[PER * 2 * 2]) <= 1, "play: where a piece is left out, the next one follows, and softly", jump.samples.length / PER / 2);
  // the silence that was recorded is played as it was
  const soft = from(tape, 0, 8).map((s, k) => (k > 2 && k < 5 ? { kind: "quiet", index: k, tape, cue: k } : s));
  check(same((await open(recordingOf(soft).file)).samples, tape.samples), "play: where the file is quiet, it is played all the same");
  // over and over
  const round = recordingOf(from(tape, 0, 4), { round: 5.5, times: 3 }), over = await open(round.file), each = PER * 5.5 * 2;
  check(over.ok && round.seconds === 5.5 * 3 / 8 && over.samples.length === each * 3 && same(over.samples.subarray(0, each), over.samples.subarray(each, each * 2)) && over.samples.subarray(PER * 4 * 2, each).every((v) => v === 0), "play: over and over, each round is as long as it is to be", [round.seconds, over.samples.length]);
  const short = await open(recordingOf(all, { round: 3 }).file);
  check(short.samples.length === PER * 3 * 2 && same(short.samples.subarray(0, 100), tape.samples.subarray(0, 100)), "play: a round can also be shorter than that");
  // two files, and a voice between them
  const other = await tapeOf(audio(PER * 3, saw(5))), mixed = [...from(tape, 0, 2), ...quiet(2), ...sung(3), ...quiet(1), ...from(other, 0, 3)].map((s, index) => ({ ...s, index })), both = await open(recordingOf(mixed).file), voice = synth(mixed, { from: 4, to: 7 });
  check(both.channels === 2 && both.samples.length === PER * 11 * 2, "play: a painting can have two files in it, and a voice", both.samples.length);
  check([0, 1].every((c) => voice.every((v, i) => Math.abs(both.samples[(PER * 4 + i) * 2 + c] - v * 32767) <= 1)), "play: the voice is sung from its notes");
  check(other.samples.every((v, i) => both.samples[(PER * 8 + i) * 2] === v && both.samples[(PER * 8 + i) * 2 + 1] === v), "play: a file with one channel sounds on both sides");
  const alone = await open(recordingOf(from(other, 0, 3)).file);
  check(alone.channels === 1 && same(alone.samples, other.samples), "play: by itself it stays as it is");
  // the end of a file that goes on
  const cut = await tapeOf(audio(PER * 40, () => 0.5), { most: 30 }), last = (await open(recordingOf(from(cut, 0, 30)).file)).samples;
  check(last[0] > 16000 && last[PER * 17] > 16000 && last[PER * 24] < 9000 && last[PER * 24] > 6000 && last.at(-1) < 5, "play: a file that is cut dies away there", [last[0], last[PER * 17], last[PER * 24], last.at(-1)]);
}
// ---- as samples, for a film
{
  const tape = await tapeOf(audio(PER * 4, saw(7), saw(11))), [left, right, ...more] = recordedIn(from(tape, 0, 4)), one = recordedIn(from(await tapeOf(audio(PER * 2, saw(5))), 0, 2));
  check(!more.length && left.length === PER * 4 && Math.abs(left[5000] - saw(7)(5000)) < 1e-4 && Math.abs(right[5000] - saw(11)(5000)) < 1e-4, "film: both channels of the file, as they are");
  check(one.length === 1 && recordedIn(sung(3)) === null, "film: one channel is one, and none is none");
  check(recorded(from(tape, 0, 1)) && !recorded(sung(2)) && !recorded([]), "what is from a file can be told");
  const list = [...from(tape, 2, 4), ...quiet(2)], at = placeOn(list, 1.5);
  check(at.tape === tape && Math.abs(at.at - 3.5 * SLICE) < 1e-9 && placeOn(list, 2.2) === null && placeOn(list, 9) === null, "where on the tape something is heard", at && at.at);
  check(new Tape({ samples: new Int16Array(0) }).seconds === 0, "an empty tape has no length");
  const theirs = new Tape({ name: "a song", id: "1" }), ours = Object.assign(new Tape({ name: "a song", id: "2" }), { url: "there" });
  check(theirs.asleep && theirs.gone.includes("not in this browser any more") && theirs.gone.includes("Open the file again") && ours.gone === "a song could not be fetched, so its notes are played.", "what is said when a file is gone depends on where it was", [theirs.gone, ours.gone]);
}

if (failed) { console.log(`tape: ${failed} FAILED`); process.exit(1); }
console.log("tape: all passed");
