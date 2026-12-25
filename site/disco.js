// Disco: every symbol of the painting turns and pulses, and throws light in its own colours.
//
//   STEPS      the steps of the dance, for every shader that takes part: how far a symbol has turned at this moment, how
//              large it is, and how bright.
//   crowdOf    a table on the graphics chip with every symbol in it: where its middle is and what it turns round. The
//              corners of its blocks know its number (`slot` in solid.js). So nothing is built again for the disco, and
//              what turns the blocks also turns the light. It has room for as many slices as are shown at a time; in a song
//              that is longer, one that comes takes the place of one that has gone.
//   lightsOf   the light: beams that leave a symbol, as many of each colour as its share of the stitches; and in the room
//              of chart paper pictures on the walls, where a symbol throws its own pattern, a square for each stitch.
//
// Time is counted in beats. Every symbol keeps its own place in the rhythm it was sung in: two notes that were sung a beat
// apart pulse together, one that came between them pulses between, and along a note that was held the pulse runs from
// bead to bead. Played back, a symbol pulses as it is heard. The signs of a program have their places in its tune (tune.js).
//
// With music in the room (live.js) they fall into step: all of them pulse on its beat, and each shines as its own note sounds.
// So they do on the beat of a song that was opened as a file, and there each shines when it is heard.
//
// Flashing light can bring on a seizure. The web's rules for safe pages draw the line at three flashes a second (WCAG
// 2.3.1). Here nothing pulses more than twice a second, or 2.2 times with live music: where the beat is faster, every second one is left out. Light
// swells and fades and is never switched, and any one place on a beam brightens once with each beat.

import { MAX_SLICES, SLOTS } from "./sound.js";
import { EYE, STITCH } from "./brush.js";

const PERIOD = 4.5, SHORTEST = 4;             // slices from one beat to the next where the painting has no beat of its own, about 107 beats a minute; and the fewest there may be, two beats a second
/** The time the disco keeps for a painting whose beats are so many slices apart (beatOf in sound.js), or that has none: as many as that, or twice as many. */
export const timeOf = (period) => { let slices = period > 0 ? period : PERIOD; while (slices < SHORTEST) slices *= 2; return slices; };
/** Time is counted up to this many beats and then from the start again. All that turns has then come round. */
export const BAR = 64;
const LIGHT_TURNS = 3;                        // how often the light goes round in that time
const WIDE = 256, TEXELS = 3;                 // columns of the table, and how many of its places one symbol takes

/**
 * What the shaders share. In `dials`:
 *   disco   how far the disco is on, 0 to 1: the light, and what steps back for it
 *   dance   the same for all that moves. It stays 0 for someone who asks their device for less motion
 *   beat    the time, in beats, and `since` what it was when the disco was last turned on or off
 *   lag     how much later in beats a symbol pulses than the one a slice before it
 *   now     the slice that is being heard
 *   lap     when a painting is played over and over: how many slices a round has, from the second one on; otherwise 0.
 *           What is still to come in this round was then heard in the last one
 *   score   1 if it is a program that is shown. A slice is then the number of a sign, and `struck` says of each when it was
 *           played last and when it is played first, in slices: a loop comes round again, so they are not played in a row
 *   live    how far the light goes by the music in the room, 0 to 1, and `tones` how much there is in that of each of the
 *           twelve notes, and of what has no note
 *   tight   how far all of them have fallen into step with it, and `swing` how much they pulse: less where it is quiet
 */
export const STEPS = `
uniform float disco, dance, beat, since, lag, now, lap, score, live, tight, swing, tones[13]; uniform highp sampler2D crowd, struck;
vec2 played(float slice) { return texelFetch(struck, ivec2(int(slice + 0.5), 0), 0).rg; }
float ageOf(float slice) { return score > 0.5 ? now - played(slice).r : now - slice + (now < slice ? lap : 0.0); }      // how many slices ago it was heard; below 0 if it was not
float placeOf(float slice) { float b = (score > 0.5 ? played(slice).g : slice) * lag; return mix(b, floor(b + 0.5), tight); }      // its place in the rhythm, in beats
vec4 crowded(float slice, int slot, int which) { int n = (int(slice + 0.5) % ${MAX_SLICES} * ${SLOTS} + slot - 1) * ${TEXELS} + which; return texelFetch(crowd, ivec2(n % ${WIDE}, n / ${WIDE}), 0); }
vec3 turned(vec3 v, vec3 axis, float by) { float c = cos(by), s = sin(by); return v * c + cross(axis, v) * s + axis * dot(axis, v) * (1.0 - c); }
float quarters(float b) { float n = floor(b), f = b - n; return (n + mix(f, f * f * (3.0 - 2.0 * f), 0.7)) * 1.5707963; }      // a quarter turn for each, lingering where the stitches are upright
float turnAt(float slice, float spin) { float at = placeOf(slice), was = quarters((since - at) * abs(spin)); return (quarters((beat - at) * abs(spin)) - (1.0 - dance) * (was - 6.2831853 * floor(was / 6.2831853 + 0.5))) * sign(spin); }
float hit(float slice) { float b = beat - placeOf(slice) + 0.12, f = fract(b); return mix(0.5, (f < 0.12 ? smoothstep(0.0, 0.12, f) : 1.0 - smoothstep(0.12, 0.9, f)) * (mod(floor(b), 2.0) < 0.5 ? 1.0 : 0.62), dance * swing); }      // up at once, slowly down; every second one is weaker
float heard(float slice) { float age = ageOf(slice); return age < 0.0 ? 0.0 : exp(-age * 0.3); }
float ringing(float slice, float name) { return mix(heard(slice), tones[int(name + 0.5)], live); }      // how much a symbol sounds: when it is played, or in the room
float lightTurn(float b, float spin) { return b * ${(LIGHT_TURNS * 2 * Math.PI / BAR).toFixed(7)} * sign(spin); }
`;

// How fast the symbols turn, in quarter turns a beat. Neighbours turn against each other, like wheels.
const SPIN = { star: 0.5, medal: 0.5, chord: 0.5, bead: 1 };

/** The table, as { dials, fill }. */
export function crowdOf(T) {
  const rows = new Float32Array(Math.ceil(MAX_SLICES * SLOTS * TEXELS / WIDE) * WIDE * 4), table = new T.DataTexture(rows, WIDE, rows.length / WIDE / 4, T.RGBAFormat, T.FloatType);
  const times = new Float32Array(MAX_SLICES * 2), struck = new T.DataTexture(times, MAX_SLICES, 1, T.RGFormat, T.FloatType), score = { value: 0 };
  table.needsUpdate = struck.needsUpdate = true;
  return {
    dials: {
      disco: { value: 0 }, dance: { value: 0 }, beat: { value: 0 }, since: { value: 0 }, lag: { value: 1 / PERIOD }, lap: { value: 0 }, crowd: { value: table }, struck: { value: struck }, score,
      live: { value: 0 }, tight: { value: 0 }, swing: { value: 1 }, tones: { value: new Float32Array(13) },
    },
    /** Put these symbols in it, as solid.js tells of them. Each has a place of its own there, so that the others stay. */
    fill(crowd) {
      for (const one of crowd) rows.set([...one.at, one.flat ? -one.size : one.size, ...one.axis, SPIN[one.kind] * ((one.slice + one.slot) % 2 ? -1 : 1), one.name ?? 12, 0, 0, 0], (one.slice % MAX_SLICES * SLOTS + one.slot - 1) * TEXELS * 4);      // its size is below 0 if it lies on cloth, from which it is lifted to turn
      table.needsUpdate = true;
    },
    /** What is shown is a program, whose signs are played at these times, in slices (tuneOf in tune.js); or, with null, a painting. */
    score(places) {
      score.value = places ? 1 : 0;
      if (!places) return;
      for (let k = 0; k < MAX_SLICES; k++) { times[k * 2] = -1e6; times[k * 2 + 1] = places[k] ?? 0; }
      struck.needsUpdate = true;
    },
    /** A sign of it is played, at this time. */
    strike(k, t) { times[k * 2] = t; struck.needsUpdate = true; },
  };
}

// ------------------------------------------------------------- the light
/** The inks of so many beams, from the stitches of a symbol: as many beams of each as its share, and one at least while there are enough. Beams of one ink are spread among the others. */
export function shareOut(rows, many) {
  const there = [1, 2, 3, 4, 5].map((ink) => ({ ink, n: rows.reduce((sum, row) => sum + [...row].filter((i) => i === ink).length, 0), beams: 1 })).filter((one) => one.n).sort((a, b) => b.n - a.n).slice(0, many);
  for (let left = there.length ? many - there.length : 0; left > 0; left--) there.reduce((most, one) => (one.n / one.beams > most.n / most.beams ? one : most)).beams++;
  return there.flatMap(({ ink, beams }, k) => Array.from({ length: beams }, (_, i) => ({ ink, place: (i + 0.5) / beams + k * 1e-3 }))).sort((a, b) => a.place - b.place).map((one) => one.ink);
}
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };
// How many beams leave a symbol, for a quiet, soft, strong and loud sound, and how far they reach, in metres.
const BEAMS = { star: [8, 8, 8, 8], medal: [4, 5, 6, 8], chord: [3, 3, 4, 4], bead: [1, 1, 2, 2] }, REACH = { star: 2, medal: 1.9, chord: 1.2, bead: 0.8 }, LOUDER = [0.6, 0.8, 1, 1.3];
const MOST = 2400, PICTURES = 480, SEEN = 84;      // the most beams and pictures there are, and about how many pictures are on the walls at a time
// Directions from a symbol: from a flat one out over the cloth, from a solid all round.
function waysOf(one, many) {
  const u = unit(cross(Math.abs(one.axis[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], one.axis)), v = cross(one.axis, u);
  return Array.from({ length: many }, (_, i) => {
    const high = one.round ? 1 - 2 * (i + 0.5) / many : [0.2, 0.62, 0.4, 0.8][i % 4], round = one.round ? i * 2.399963 + one.slice : (i + (one.slice % 7) / 7) / many * 2 * Math.PI, wide = Math.sqrt(1 - high * high);
    return [0, 1, 2].map((q) => (u[q] * Math.cos(round) + v[q] * Math.sin(round)) * wide + one.axis[q] * high);
  });
}
const beamsIn = (one, share) => Math.max(1, Math.round(BEAMS[one.kind][one.level] * share));
/** The beams of a symbol: [{ way, ink, far }]. `share`: how much of them there is, where there are too many symbols for all. */
export function beamsOf(one, share = 1) {
  const inks = shareOut(one.rows, beamsIn(one, share));
  return waysOf(one, inks.length).map((way, i) => ({ way, ink: inks[i], far: REACH[one.kind] * LOUDER[one.level] }));
}
/** How much of its beams each symbol can have, so that there are enough for all of them. */
export function shareFor(crowd, most = MOST) { let share = 10; while (share > 0 && crowd.reduce((sum, one) => sum + beamsIn(one, share / 10), 0) > most) share--; return share / 10; }
/** Of a list that is too long, as many as there may be, from all over it. */
export const evenly = (list, most) => (list.length > most ? Array.from({ length: most }, (_, i) => list[Math.floor((i + 0.5) * list.length / most)]) : list);

/**
 * The light, as { beams, pictures, dials, show, straight }: two things to draw, and a function that takes the symbols it comes from.
 *   shared   the dials of the wool (woolOf in night.js), with those of the crowd among them
 *   paper    the chart paper on the walls, a texture of ten squares by ten
 *   square   how wide a square is, in metres
 *   half     how many squares there are from the middle of a wall to its edge
 */
export function lightsOf(T, shared, { paper, square, half }) {
  const tiles = new T.DataTexture(new Uint8Array(81 * PICTURES), 81, PICTURES, T.RedFormat, T.UnsignedByteType), dials = { ...shared, upTo: { value: 1e6 }, seldom: { value: 1 }, paper: { value: paper }, tiles: { value: tiles }, own: { value: null }, strong: { value: 1 } };
  tiles.unpackAlignment = 1; tiles.needsUpdate = true;
  const drawn = (sheet, most, material) => {
    const g = new T.InstancedBufferGeometry(), m = new T.Mesh(g, new T.ShaderMaterial({ uniforms: dials, transparent: true, depthWrite: false, side: T.DoubleSide, ...material }));
    g.index = sheet.index; g.setAttribute("position", sheet.attributes.position); g.instanceCount = 0;
    g.setAttribute("who", new T.InstancedBufferAttribute(new Float32Array(most * 4), 4)); g.setAttribute("way", new T.InstancedBufferAttribute(new Float32Array(most * 3), 3));
    m.frustumCulled = false; m.visible = false;
    return m;
  };
  const from = `
uniform float upTo, apart, whose; attribute vec4 who; attribute vec3 way;      // who: slice, slot, and two more numbers
vec4 hub, axis;
void find() { int slot = int(who.y + 0.5); hub = crowded(who.x, slot, 0); axis = crowded(who.x, slot, 1); if (hub.w < 0.0) hub.xyz += axis.xyz * ${STITCH.toFixed(3)}; }
float shown() { return disco * (1.0 - 0.85 * apart * step(0.5, abs(who.x - whose))) * step(who.x, upTo + 0.5); }
`;
  const strip = new T.PlaneGeometry(2, 1, 1, 8); strip.translate(0, 0.5, 0);
  const beams = drawn(strip, MOST, {
    blending: T.AdditiveBlending, blendSrc: T.OneFactor, blendDst: T.OneMinusSrcColorFactor,
    vertexShader: `${STEPS}${from}uniform vec3 inks[12]; varying vec3 vLight; varying vec2 vPlace; varying float vWave, vFar;
void main() {
  find();
  vWave = fract(beat - placeOf(who.x));      // with every beat light runs out along the beam; less of it with live music, in which the notes brighten the beam as well
  float rings = ringing(who.x, crowded(who.x, int(who.y + 0.5), 2).x), size = abs(hub.w), far = size + who.w * (0.95 + 0.8 * rings);
  vec3 dir = turned(way, axis.xyz, lightTurn(beat, axis.w)), at = hub.xyz + dir * far * position.y, side = cross(dir, cameraPosition - at);
  vLight = inks[int(who.z + 0.5) + 6] * mix(0.32 + 0.8 * rings, 0.08 + 1.2 * rings, live) * shown() * smoothstep(0.3, 0.85, distance(at, cameraPosition) / distance(hub.xyz, cameraPosition));      // what comes towards the eye dies away, or it would flood the view as it sweeps over
  at += side / max(length(side), 1e-4) * position.x * (size * 0.3 + far * position.y * 0.05);
  vPlace = position.xy; vFar = distance(at, cameraPosition);
  gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.0);
}`,
    fragmentShader: `uniform float dance, strong, live; uniform sampler2D own; varying vec3 vLight; varying vec2 vPlace; varying float vWave, vFar;
void main() {
  float beside = 1.0 - vPlace.x * vPlace.x, left = 1.0 - vPlace.y, wave = (vPlace.y - vWave * 1.2) * 5.0;
  ivec2 size = textureSize(own, 0);      // in a headset there is no small picture to say what is behind
  float room = size.x > 1 ? smoothstep(0.0, 0.35, texelFetch(own, ivec2(gl_FragCoord.xy), 0).a - vFar) : 1.0;
  gl_FragColor = vec4(vLight * strong * room * beside * beside * left * (left + 1.1 * (1.0 - 0.6 * live) * dance * exp(-wave * wave)), 1.0);
  #include <colorspace_fragment>
}`,
  });
  // A picture is there for two beats and fades, and the next one is where the light has turned to by then. It stands upright in one of the
  // blocks of ten by ten squares that chart paper is ruled in, so that two either share a block or do not touch.
  const pictures = drawn(new T.PlaneGeometry(1, 1), PICTURES, {
    blending: T.CustomBlending, blendEquation: T.MaxEquation, blendSrc: T.OneFactor, blendDst: T.OneFactor,
    vertexShader: `${STEPS}${from}uniform float seldom; varying vec2 vCell, vPaper; varying float vLit; flat varying int vTile;
void main() {
  find();
  float b = (beat - placeOf(who.x)) * 0.5 + 0.06, n = floor(b), f = b - n;
  float chance = fract(sin(dot(vec3(who.xz, mod(n, ${(BAR / 2).toFixed(1)})), vec3(12.9898, 78.233, 37.719))) * 43758.5453);
  vLit = mix(0.6, smoothstep(0.0, 0.07, f) * (1.0 - smoothstep(0.3, 1.0, f)), dance) * mix(1.0, 0.1 + ringing(who.x, crowded(who.x, int(who.y + 0.5), 2).x), live) * shown() * step(chance, seldom);
  vec3 dir = turned(way, axis.xyz, lightTurn(n * 2.0, axis.w)), side = step(0.0, dir) * 2.0 - 1.0, start = hub.xyz - vec3(${EYE}), to = abs((side * ${(half * square).toFixed(3)} - start) / (abs(dir) + 1e-5));      // to: how far it is to the wall on that side, left or right, up or down, ahead or behind
  vec3 wall = to.x < to.y && to.x < to.z ? vec3(side.x, 0, 0) : to.y < to.z ? vec3(0, side.y, 0) : vec3(0, 0, side.z), up = wall.y == 0.0 ? vec3(0, 1, 0) : vec3(0, 0, wall.y), right = cross(wall, up);
  vec3 at = (start + dir * min(to.x, min(to.y, to.z))) / ${(square * 10).toFixed(6)};
  vec2 here = clamp(floor(vec2(dot(at, right), dot(at, up))), ${(-half / 10).toFixed(1)}, ${(half / 10 - 1).toFixed(1)}) * 10.0 + 4.5 + position.xy * 9.0;      // nine squares of the ten: the last is left between it and the next
  vCell = vec2(position.x + 0.5, 0.5 - position.y) * 9.0; vPaper = here / 10.0; vTile = int(who.z + 0.5);
  gl_Position = vLit < 0.004 ? vec4(0.0, 0.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4((wall * ${(half * 0.999).toFixed(4)} + right * here.x + up * here.y) * ${square.toFixed(6)} + vec3(${EYE}), 1.0);
}`,
    fragmentShader: `uniform sampler2D paper, tiles; uniform vec3 inks[12]; varying vec2 vCell, vPaper; varying float vLit; flat varying int vTile;
void main() {
  ivec2 cell = clamp(ivec2(vCell), 0, 8);
  int ink = int(texelFetch(tiles, ivec2(cell.y * 9 + cell.x, vTile), 0).r * 255.0 + 0.5);
  if (ink == 0) discard;
  gl_FragColor = vec4(inks[ink + 6] * texture2D(paper, vPaper).rgb * vLit * 0.28, 1.0);
  #include <colorspace_fragment>
}`,
  });
  const kept = new WeakMap();
  let full = 1;                                        // the more beams there are, the fainter each, so that it stays dark between them
  return {
    beams, pictures, dials,
    /** Whether the beams are drawn straight into the view, as in a headset, and not in the small picture of Glow (night.js). Light adds up sooner there, so there is less of it. */
    straight(on) { beams.visible = on; beams.material.blending = on ? T.CustomBlending : T.AdditiveBlending; dials.strong.value = on ? 0.3 * full : full; },
    show(crowd) {
      // What has been worked out for a symbol is kept: while someone paints, this is called eight times a second.
      const beamsFor = (one, share) => { const had = kept.get(one); if (had && had.share === share) return had.beams; const beams = beamsOf(one, share); kept.set(one, { share, beams }); return beams; };
      const put = (mesh, n, who, way) => { mesh.geometry.attributes.who.array.set(who, n * 4); mesh.geometry.attributes.way.array.set(way, n * 3); }, done = (mesh, n) => { mesh.geometry.attributes.who.needsUpdate = mesh.geometry.attributes.way.needsUpdate = true; mesh.geometry.instanceCount = n; };
      const share = shareFor(crowd);
      let n = 0;
      for (const one of evenly(crowd, MOST)) for (const { way, ink, far } of beamsFor(one, share)) if (n < MOST) put(beams, n++, [one.slice, one.slot, ink, far], way);
      done(beams, n); full = Math.min(1, Math.sqrt(600 / Math.max(1, n)));
      // Beads throw none: they only say how long. Of a few symbols each throws several, of many each throws one now and then.
      const show = evenly(crowd.filter((one) => one.kind !== "bead"), PICTURES), each = Math.max(1, Math.min(4, Math.floor(SEEN / Math.max(1, show.length))));
      n = 0;
      for (const one of show) for (const way of waysOf(one, each)) {
        if (n === PICTURES) break;
        const edge = (9 - one.rows.length) / 2;
        for (let y = 0; y < 9; y++) for (let x = 0; x < 9; x++) tiles.image.data[n * 81 + y * 9 + x] = one.rows[y - edge]?.[x - edge] || 0;
        put(pictures, n, [one.slice, one.slot, n, 0], way); n++;
      }
      done(pictures, n); tiles.needsUpdate = true; dials.seldom.value = SEEN / Math.max(SEEN, n);
    },
  };
}
