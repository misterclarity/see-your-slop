// Music in the room, for the disco: where its beat falls and which notes sound, while it plays. No DOM and no Web Audio:
// LiveMusic takes the samples that the microphone gives, and is asked in every frame what to do with the light.
//
// The beat, in three steps, some ninety times a second for the first and twice a second for the others:
//   1. How much starts at this moment. The spectrum of the last 43 thousandths of a second is put into bands, and what has
//      grown in each since a moment ago is added up. A drum, a plucked string and a new chord all make a peak.
//   2. The tempo: the time after which those peaks fall on themselves again, looked for in the last seven seconds. Twice
//      and four times that long they have to do so too. Where one tempo and its double do as well, the one nearer to 115 is taken.
//   3. Where the beat falls: a comb with teeth so far apart is moved over the last peaks until it holds the most of them.
//      The beats to come are then known before they are played, so the light is on time, though listening takes a while.
// The notes: the peaks of a longer spectrum, twelve times a second, each counted for its name, from C to B, whatever the
// octave. A held tone makes a narrow peak; a drum and a hiss make broad ones or a crowd, and these hardly count.
//
// Nothing of the sound is kept but the peaks of the last seconds.

import { spectrum } from "./sound.js";

const HOP = 256, SHORT = 1024, LONG = 4096;   // samples, at half the rate of the microphone: from one look to the next, and the two windows
const KEEP = 640;                             // so many looks back is the tempo looked for: seven seconds
const LATE = 4;                               // looks from when a sound starts until the window shows it, and until the next picture is on the screen
const SLOWEST = 56, FASTEST = 200, USUAL = 115;      // beats a minute
/** The light pulses no more often than this in a second. Three flashes a second are the most that is safe (WCAG 2.3.1); where the beat is faster, every second one is left out. */
export const PULSES = 2.2;
const REST = 480;                             // a note that has begun to shine does not do so again for so many milliseconds, for the same reason
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

/**
 * The same for a recording that is played here (tape.js). Where its beats fall is known, and each symbol shines when it is
 * heard, so there is less to work out. `here()` says what is heard at this moment: { beats, at, loud }: where the beats of
 * the recording fall, in seconds, and what second of it that is; and how loud, 0 to 1. Null in a rest.
 */
export class KnownMusic {
  constructor(here) { this.here = here; this.beat = 0; this.of = null; this.gap = 0.56; this.every = 1; this.loud = 1; }
  /** As for LiveMusic, but with no notes: what shines is known. */
  frame(now, dt) {
    const got = this.here(), near = (tau) => 1 - Math.exp(-dt / tau);
    if (got && got.beats !== this.of) {
      const beats = this.of = got.beats, gaps = beats.slice(1).map((t, i) => t - beats[i]).sort((a, b) => a - b);
      this.gap = gaps[gaps.length >> 1]; this.every = this.gap < 1 / PULSES ? 2 : 1;
    }
    this.loud += ((got ? clamp(got.loud, 0.3, 1) : 0.5) - this.loud) * near(0.4);
    const usual = dt / this.gap / this.every;
    let step = usual;
    if (got) { const ahead = beatAt(got.beats, got.at, this.gap) / this.every - this.beat - usual; step += (ahead - Math.round(ahead)) * near(0.12); }      // how far it would be beside the beat if it just went on
    this.beat += clamp(step, usual * 0.3, Math.max(usual, 2.8 * dt));
    return { beat: this.beat, tones: null, swing: this.loud, sure: 1 };
  }
}
/** Which beat it is at one moment, with what has gone by of it: 3.5 is halfway from the third to the fourth, counted from 0. Before the first and after the last they go on in the same time. */
export function beatAt(beats, t, gap) {
  const last = beats.length - 1;
  if (t <= beats[0]) return (t - beats[0]) / gap;
  if (t >= beats[last]) return last + (t - beats[last]) / gap;
  let lo = 0, hi = last;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (beats[mid] <= t) lo = mid; else hi = mid; }
  return lo + (t - beats[lo]) / (beats[hi] - beats[lo]);
}

export class LiveMusic {
  constructor(sampleRate) {
    this.step = sampleRate >= 32000 ? 2 : 1; this.rate = sampleRate / this.step; this.given = sampleRate;
    this.came = 0; this.began = this.before = Infinity; this.turn = 0;      // how many samples came in all; and when the first was heard, as far as the pieces of the last one or two seconds tell, and those before them
    this.tape = new Float32Array(LONG); this.fill = 0;      // the last samples, and how many have come since the last look
    this.looks = 0;                            // how many looks there were,
    this.since = 0; this.still = 0;            // the first one of this music, and for how many there has been nothing to hear
    this.odd = null;                           // a sample waiting for its neighbour, when only every second one is kept
    const edges = [40, 90, 160, 280, 480, 820, 1400, 2400, 4000, 7000, Math.min(11000, this.rate * 0.46)], bin = this.rate / SHORT;
    this.bands = edges.slice(1).map((hz, i) => [Math.max(1, Math.round(edges[i] / bin)), Math.max(2, Math.round(hz / bin))]);
    this.was = [new Float64Array(this.bands.length), new Float64Array(this.bands.length)];      // the bands of the last two looks
    this.peak = 1e-7;                          // the loudest of the last while, as energy
    this.level = -90;                          // how loud it is now, in decibels below full scale
    this.starts = new Float64Array(KEEP);      // how much started at each of the last looks, round and round
    this.mean = 0;
    this.period = 0;                           // looks from one beat to the next; 0 while there is none
    this.last = 0; this.count = 0;             // the look a beat fell on, and the number of that beat
    this.sure = 0;                             // how clear the beat is, 0 to 1
    this.rival = 0; this.doubts = 0;           // another tempo that does better, and how often it did
    this.heard = new Float32Array(13);         // how much of each note there is at this moment, and of what has none
    this.top = 1e-6;
    this.shine = new Float32Array(13); this.goal = new Float32Array(13); this.rose = new Float64Array(13).fill(-1e9);
    this.loud = 0; this.beat = 0; this.pace = 0;
    this.every = 1;                            // 2 where only every second beat is taken
  }

  /** So many looks fit in a second. */
  get speed() { return this.rate / HOP; }
  /** Beats a minute, or 0 while there is no beat. */
  get bpm() { return this.period && this.sure > 0.3 ? 60 * this.speed / this.period : 0; }
  /** Whether something sounds that is more than the quiet of the room. */
  get sounds() { return this.level > -62 && this.level > 10 * Math.log10(this.peak) - 34; }

  /**
   * Take more samples, one channel, as they come. `now`: the time, in seconds, by the same clock as frame() is asked by.
   * It is worked out from it when the first sample was heard: a piece can come late but never early, so the earliest that
   * any piece speaks for is taken. But only of those of the last seconds. Now and then a device loses some samples; the
   * time would then run ahead of the music, and stay there.
   */
  push(samples, now) {
    this.came += samples.length;
    if (now - this.turn > 1.5) { this.turn = now; this.before = this.began; this.began = Infinity; }
    this.began = Math.min(this.began, now - this.came / this.given);
    for (let i = 0; i < samples.length; i++) {
      let v = samples[i];
      if (this.step === 2) { if (this.odd === null) { this.odd = v; continue; } v = (v + this.odd) / 2; this.odd = null; }
      this.tape[this.fill++ + LONG - HOP] = v;
      if (this.fill === HOP) { this.look(); this.tape.copyWithin(0, HOP); this.fill = 0; }
    }
  }

  look() {
    const mags = spectrum(this.tape.subarray(LONG - SHORT), SHORT), now = new Float64Array(this.bands.length), n = this.looks++;
    let all = 0, high = 0;
    this.bands.forEach(([from, to], b) => { let sum = 0; for (let k = from; k < to; k++) sum += mags[k] * mags[k]; now[b] = sum; all += sum; });
    const energy = all / (SHORT * SHORT * 0.19);      // about the mean square of the samples
    this.level = 10 * Math.log10(energy + 1e-10);
    this.peak = Math.max(energy, this.peak * 0.9993, 1e-7);      // it is forgotten in some fifteen seconds
    // what has grown, on a scale on which twice as loud is one step anywhere, but noise far below the music is nothing
    const still = this.peak * SHORT * SHORT * 0.19 * 1e-3, was = this.was[n % 2];
    let grown = 0;
    now.forEach((e, b) => { const up = Math.log2((e + still) / (was[b] + still)); if (up > 0) { grown += up * (b < 2 ? 1.6 : 1); if (b > 6) high += up; } was[b] = e; });
    this.mean += (grown - this.mean) * 0.012;
    if (this.sounds) this.still = 0; else if (++this.still === 120) { this.starts.fill(0); this.period = this.last = this.sure = this.doubts = 0; }      // after more than a second of quiet, what comes next has a beat of its own
    if (this.still >= 120) this.since = n;
    this.starts[n % KEEP] = this.sounds ? Math.max(0, grown - this.mean * 1.1) : 0;
    this.heard[12] = this.sounds ? clamp((high - 1.5) / 6, 0, 1) : 0;
    if (n % 8 === 7) this.notes();
    if (n % 47 === 46 && n - this.since > 180) this.tempo();
  }

  // Which notes there are.
  notes() {
    const mags = spectrum(this.tape, LONG), bin = this.rate / LONG, from = Math.ceil(62 / bin), to = Math.floor(2400 / bin), sums = new Float64Array(12), peaks = [];
    let most = 0, all = 0, held = 0;
    for (let k = from; k < to; k++) { most = Math.max(most, mags[k]); all += mags[k] * mags[k]; }
    for (let k = from; k < to; k++) if (mags[k] > most * 0.06 && mags[k] > mags[k - 1] && mags[k] >= mags[k + 1]) {
      const a = mags[k - 1], b = mags[k], c = mags[k + 1], bend = a - 2 * b + c, narrow = Math.max(mags[k - 3] || 0, mags[k + 3]) < 0.35 * b;
      peaks.push({ hz: (k + (bend < 0 ? (a - c) / (2 * bend) : 0)) * bin, strong: b, narrow });
      if (narrow) held += a * a + b * b + c * c;
    }
    const clear = clamp((held / (all + 1e-12) - 0.2) / 0.3, 0, 1);      // how much of all that sounds is held tones
    for (const one of peaks) {
      const under = peaks.some((o) => o.strong > one.strong * 0.5 && [3, 5, 6, 7].some((n) => Math.abs(one.hz / o.hz / n - 1) < 0.012));      // an overtone of something lower has another name than that, and says little
      const note = 69 + 12 * Math.log2(one.hz / 440), near = 1 - 2 * Math.abs(note - Math.round(note)) * 0.8;
      sums[((Math.round(note) % 12) + 12) % 12] += Math.sqrt(one.strong) * near * (under ? 0.25 : 1) * (one.narrow ? 1 : 0.1);
    }
    const best = Math.max(...sums);
    this.top = Math.max(best, this.top * 0.985);
    for (let v = 0; v < 12; v++) this.heard[v] = this.sounds && best > 0 ? (sums[v] / best) ** 2 * clamp(best / this.top * 1.3, 0, 1) * clear : 0;
  }

  // The tempo, and where the beat falls.
  tempo() {
    const { starts, looks } = this, many = Math.min(KEEP, looks), at = (back) => starts[(looks - 1 - back + KEEP * 4) % KEEP];      // `back` looks ago
    const list = new Float64Array(many); for (let i = 0; i < many; i++) list[i] = Math.sqrt(at(i));
    let all = 0; for (const v of list) all += v; const mean = all / many; for (let i = 0; i < many; i++) list[i] -= mean;
    let power = 0; for (const v of list) power += v * v; power /= many;
    if (!(power > 1e-6)) { this.sure *= 0.5; return; }
    const alike = (lag) => { if (lag >= many - 40) return 0; let sum = 0; for (let i = 0; i + lag < many; i++) sum += list[i] * list[i + lag]; return sum / (many - lag) / power; };
    const kept = new Map(), like = (lag) => { const a = Math.floor(lag), f = lag - a, get = (k) => { if (!kept.has(k)) kept.set(k, alike(k)); return kept.get(k); }; return get(a) * (1 - f) + (f ? get(a + 1) * f : 0); };
    const fit = (lag) => (like(lag) + like(2 * lag) + 0.6 * like(3 * lag) + 0.9 * like(4 * lag)) / 3.5 * Math.exp(-0.5 * (Math.log2(60 * this.speed / lag / USUAL) / 0.95) ** 2);
    let best = 0, score = -1;
    for (let lag = 60 * this.speed / FASTEST; lag <= 60 * this.speed / SLOWEST; lag *= 1.006) { const v = fit(lag); if (v > score) { score = v; best = lag; } }
    const mine = this.period ? fit(this.period) : -1, near = this.period && Math.abs(best / this.period - 1) < 0.04;
    if (!this.period || near) { this.period = near ? this.period + (best - this.period) * 0.35 : best; this.doubts = 0; }
    else if (score > mine * 1.12 + 0.01) {              // another tempo does better: it has to do so three times running
      this.doubts = Math.abs(best / (this.rival || 1) - 1) < 0.04 ? this.doubts + 1 : 1; this.rival = best;
      if (this.doubts >= 3) { this.period = best; this.doubts = 0; this.last = 0; }
    } else this.doubts = 0;
    // the comb: its teeth weigh less the longer ago they are
    const P = this.period, raw = (back) => { const a = Math.floor(back), f = back - a; return a + 1 < many ? at(a) * (1 - f) + at(a + 1) * f : 0; };
    let top = -1, where = 0, sum = 0, count = 0;
    for (let off = 0; off < P; off += 0.5) {
      let held = 0;
      for (let k = 0, back = off; back < many - 1; k++, back += P) held += Math.max(raw(back), 0.8 * raw(back + 1), 0.8 * raw(Math.max(0, back - 1))) * 0.85 ** k;
      sum += held; count++;
      if (held > top) { top = held; where = off; }
    }
    const beat = looks - 1 - where - LATE, clear = clamp((top / (sum / count + 1e-9) - 1.7) / 1.8, 0, 1) * clamp((this.period === best || near ? score : mine) * 4, 0, 1);
    this.sure += (clear - this.sure) * 0.4;
    if (!this.last) { this.last = beat; return; }
    const round = Math.round((beat - this.last) / P), off = beat - this.last - round * P;
    this.last += round * P + off * (Math.abs(off) > P * 0.22 ? 0.5 : 0.35); this.count += round;
  }

  /**
   * What to do with the light now, in seconds by the clock, and `dt` seconds after this was asked last. Returns { beat, tones, swing, sure }: the time in beats, never faster than PULSES a second; how much
   * each of the twelve notes shines, and what has no note; and how much there is to dance to, 0 to 1.
   */
  frame(now, dt) {
    const seconds = this.came ? now - Math.min(this.began, this.before) : 0;      // since the first sample was heard
    const P = this.sure > 0.15 && this.period ? this.period : 60 * this.speed / 107, sounds = this.sounds, near = (tau) => 1 - Math.exp(-dt / tau);
    if (P / this.speed < 1 / PULSES) this.every = 2; else if (P / this.speed > 1.04 / PULSES) this.every = 1;      // in between it stays as it is, or it would go to and fro
    this.loud += ((sounds ? clamp((this.level - 10 * Math.log10(this.peak) + 26) / 20, 0.25, 1) : 0) - this.loud) * near(!sounds ? 0.6 : this.level - 10 * Math.log10(this.peak) > this.loud * 20 - 26 ? 0.1 : 1.5);      // how loud this passage is, not each stroke in it
    this.pace += ((sounds ? 1 : 0) - this.pace) * near(0.5);      // when it is quiet they come to rest
    const usual = dt * this.speed / P / this.every * this.pace;
    let step = usual;
    if (sounds && this.last && this.sure > 0.15) { const want = ((seconds * this.speed - this.last) / P + this.count) / this.every, ahead = want - this.beat - usual, off = ahead - Math.round(ahead); step += off * near(0.35); }      // off: how far it would be beside the beat if it just went on
    this.beat += clamp(step, usual * 0.3, Math.max(usual, 2.8 * dt));      // it catches up, but never goes back, nor so fast that it would flash
    for (let v = 0; v < 13; v++) {
      const there = this.heard[v] * (0.45 + 0.55 * this.loud), ms = now * 1000;
      if (there > this.shine[v] + 0.1 && ms - this.rose[v] > REST) { this.rose[v] = ms; this.goal[v] = there; }
      if (ms - this.rose[v] < 140) this.shine[v] += (this.goal[v] - this.shine[v]) * near(0.045);      // up, softly but soon
      else if (there < this.shine[v]) this.shine[v] += (there - this.shine[v]) * near(0.5);              // and slowly down
    }
    return { beat: this.beat, tones: this.shine, swing: this.loud * (0.4 + 0.6 * this.sure), sure: this.sure };
  }
}
