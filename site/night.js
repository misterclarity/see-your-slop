// Night on the stage: the room of chart paper makes way for a starry sky, and the wool glows in the dark.
//
//   woolOf   the material of all blocks and cloth, by day and by night. One material does both, so that changing from
//            one to the other builds nothing again, and can be gradual.
//   skyOf    a dark dome with the haze of the Milky Way in it, and stars. It is endlessly far away: it turns with the
//            view and does not come nearer when the painter walks. A few specks of dust hang in the room, so that one
//            sees oneself move.
//   Glow     the light that spills over from what glows. What is seen is drawn once more, small, blurred twice, and laid
//            over the view. It costs little, because the small picture has the same size on every screen.
//
// Nothing here knows of the painting or of A-Frame's entities; stage.js puts it together.

import { PALETTE } from "./pattern.js";
import { STEPS, crowdOf } from "./disco.js";
import { STITCH } from "./brush.js";

/**
 * The inks in the dark, in the order of PALETTE. They keep their hues, since those say which note it is. Black would be
 * lost against the sky, and paper would outshine everything else: here black is pale, and paper is nearly dark.
 */
export const NIGHT = [
  [20, 27, 58],     // 0 ground (paper)
  [172, 192, 255],  // 1 black
  [255, 38, 58],    // 2 red
  [255, 222, 60],   // 3 yellow
  [24, 240, 120],   // 4 green
  [255, 122, 18],   // 5 orange
];
/** A colour as light, the way it is reckoned with in 3D. */
export const lightOf = (rgb) => rgb.map((v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });

// ------------------------------------------------------------- the wool
/** The slice that what is not of the painting is marked with, such as the rug. At night it only glimmers. */
export const NO_SLICE = 65535;
/**
 * The material. Each corner has a `mark` of four small numbers: its ink and shade (see Shape in solid.js), which corner
 * of a flat stitch it is and which symbol of its slice it belongs to, and the number of the slice in two bytes. What can
 * be set, in `dials`:
 *
 *   night   0 by day, 1 at night
 *   now     the slice that is being heard. What was just laid shines brighter, and fades like a phosphorescent paint
 *   item    what the view goes round: its middle and its size
 *   whose   the slice it belongs to
 *   apart   how much the rest steps back behind it, 0 to 1
 *   far     whether it says with each point how far away that is, in place of how opaque: for the small picture of Glow
 *   and those of the disco: see STEPS in disco.js
 *
 * It comes in two: `plain`, and `cut` for while the view goes round something. Whatever stands in front of that is then
 * cut away. A material that can leave points out is slower on phones and tablets, so it is worn only then. With it comes
 * `crowd`, the table of the symbols for the disco (crowdOf in disco.js).
 */
export function woolOf(T) {
  const crowd = crowdOf(T), dials = { ...crowd.dials, night: { value: 0 }, now: { value: 1e6 }, item: { value: new T.Vector4() }, whose: { value: 0 }, apart: { value: 0 }, far: { value: 0 }, inks: { value: [...PALETTE, ...NIGHT].map((rgb) => new T.Vector3(...lightOf(rgb))) } };
  const spin = (s) => {
    Object.assign(s.uniforms, dials);
    s.vertexShader = `attribute vec4 mark;
uniform float night; uniform vec3 inks[12];
varying vec3 vInk, vAt; varying vec2 vSeam; varying float vGlow; flat varying float vSlice;
${STEPS}
vec3 inkOf(int ink, float shade) { return mix(inks[ink] * (0.9 + shade * 0.16), inks[ink + 6] * (0.72 + shade * 0.4), night); }
` + s.vertexShader.replace("#include <begin_vertex>", `#include <begin_vertex>
vSlice = mark.z + mark.w * 256.0;
int look = int(mark.x + 0.5), place = int(mark.y + 0.5), seam = place & 7, slot = place >> 3; float shade = float(look >> 3) / 15.0, age = ageOf(vSlice);
vInk = inkOf(look & 7, shade);
vGlow = night * (vSlice > 65534.0 ? 0.42 : 0.86 + (age < 0.0 ? 0.0 : 1.5 * exp(-age * 0.11)));
vSeam = seam == 0 ? vec2(0.5) : vec2(seam == 2 || seam == 3 ? 1.0 : 0.0, seam > 2 ? 1.0 : 0.0);
if (disco > 0.0 && vSlice > 65534.0) {      // the rug is the dance floor: four colours in rings, which move out by one with every beat
  float b = beat + 0.12; int ring = int(max(abs(position.x), abs(position.z)) / 0.09 + 0.5) - int(floor(b));
  vInk = mix(vInk, mix(inkOf(2 + ((ring + 1) & 3), shade), inkOf(2 + (ring & 3), shade), smoothstep(0.0, 0.35, fract(b))), disco);
} else if (disco > 0.0) {
  float up = hit(vSlice);
  if (slot == 0) vGlow *= mix(1.0, 0.4 + mix(0.3, 0.15, live) * up, disco);      // the cloth and the string step back, and a wave of light runs along them
  else if (seam > 0) vInk = mix(vInk, inkOf(0, shade), disco);      // the place on the cloth that a symbol has risen from is paper
  else {
    vec4 hub = crowded(vSlice, slot, 0), axis = crowded(vSlice, slot, 1); float rings = ringing(vSlice, crowded(vSlice, slot, 2).x);
    transformed = hub.xyz + turned(transformed - hub.xyz, axis.xyz, turnAt(vSlice, axis.w)) * mix(1.0, 0.8 + 0.3 * up + 0.4 * rings, dance) + axis.xyz * (hub.w < 0.0 ? disco * ${STITCH.toFixed(3)} : 0.0);
    vGlow *= mix(1.0, mix(0.85 + 0.35 * up, 0.55 + 1.5 * rings, live), disco);
  }
} else if (score > 0.5 && slot > 0 && seam == 0) {      // a program that is played without the disco: each sign swells as it is heard
  vec3 hub = crowded(vSlice, slot, 0).xyz;
  transformed = hub + (transformed - hub) * (1.0 + 0.5 * heard(vSlice));
}
vAt = (modelMatrix * vec4(transformed, 1.0)).xyz;`);
    // The seams between the stitches of the cloth: a thin darker line around each, which fades where the stitches get too small to have one.
    s.fragmentShader = `uniform float night, apart, whose, far; uniform vec4 item;
varying vec3 vInk, vAt; varying vec2 vSeam; varying float vGlow; flat varying float vSlice;
` + s.fragmentShader.replace("#include <color_fragment>", `float rest = 0.0;
#ifdef CUT
{
  vec3 to = item.xyz - cameraPosition, here = vAt - cameraPosition; float off = length(to), along = dot(here, to) / off;
  float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  if (along < off - item.w && length(here - to * (along / off)) < apart * item.w * (along / off) * (1.0 + 0.5 * grain)) discard;
  rest = apart * (abs(vSlice - whose) > 0.5 ? 1.0 : smoothstep(item.w * 1.3, item.w * 1.6, distance(vAt, item.xyz)));
}
#endif
diffuseColor.rgb = vInk;
{ vec2 w = fwidth(vSeam), l = smoothstep(vec2(0.45) - w, vec2(0.45) + w * 0.5, abs(vSeam - 0.5)) * (1.0 - smoothstep(0.12, 0.4, w)); diffuseColor.rgb *= 1.0 - (0.26 + 0.3 * night) * max(l.x, l.y); }
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.93, 0.91, 0.87), 0.62 * rest * (1.0 - night)) * (1.0 - 0.6 * rest * night);`)
      // What glows has no shadows. For the sides of a block to be told apart, the upper ones and those on the left shine more, as seen by whoever looks.
      .replace("#include <emissivemap_fragment>", `float side = 0.4 * abs(dot(normal, normalize(vViewPosition))) + 0.6 * max(0.0, dot(normal, vec3(-0.40, 0.73, 0.55)));
totalEmissiveRadiance += diffuseColor.rgb * vGlow * (1.0 - 0.45 * rest) * (0.1 + 0.95 * pow(side, 1.25));`)
      .replace("#include <dithering_fragment>", "#include <dithering_fragment>\nif (far > 0.5) gl_FragColor.a = distance(vAt, cameraPosition);");
  };
  const [plain, cut] = [{}, { CUT: "" }].map((defines) => Object.assign(new T.MeshLambertMaterial({ flatShading: true, side: T.DoubleSide }), { defines, onBeforeCompile: spin }));
  return { plain, cut, dials, crowd };
}

// ------------------------------------------------------------- the sky
// The same sky every time: numbers that look random, from 0 to 1.
const chance = (seed) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const POLE = [0.42, 0.62, -0.66];             // of the Milky Way: it lies in a ring round this

/** The sky, as { group, dials }. dials: `shown`, how far night has fallen, 0 to 1; `paper`, how light the room is that it takes the place of; `time` in seconds, for the twinkling; `dense`, pixels of the screen for one of the page. */
export function skyOf(T) {
  const dials = { shown: { value: 0 }, paper: { value: 1 }, time: { value: 0 }, dense: { value: 1 } }, random = chance(20261222), group = new T.Group();
  const far = "gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0); gl_Position.z = gl_Position.w * 0.99999;";      // behind everything, however far away that is
  const dome = new T.Mesh(new T.SphereGeometry(1, 160, 100), new T.ShaderMaterial({
    side: T.BackSide, depthWrite: false, uniforms: dials,
    vertexShader: `uniform float shown, paper; varying vec3 vSky;
float dot3(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
float cloud(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(dot3(i), dot3(i + vec3(1, 0, 0)), f.x), mix(dot3(i + vec3(0, 1, 0)), dot3(i + vec3(1, 1, 0)), f.x), f.y), mix(mix(dot3(i + vec3(0, 0, 1)), dot3(i + vec3(1, 0, 1)), f.x), mix(dot3(i + vec3(0, 1, 1)), dot3(i + vec3(1, 1, 1)), f.x), f.y), f.z); }
void main() { ${far}
  vec3 d = normalize(position); float b = dot(d, normalize(vec3(${POLE}))), n = cloud(d * 3.0 + 7.0) * 0.6 + cloud(d * 7.0) * 0.4;
  float haze = exp(-b * b * 14.0) * smoothstep(0.25, 0.85, n) + 0.35 * exp(-b * b * 40.0) * n;
  vec3 dark = mix(vec3(0.0050, 0.0072, 0.022), vec3(0.0016, 0.0020, 0.0085), smoothstep(-0.2, 0.8, d.y)) + haze * vec3(0.020, 0.022, 0.050);
  vSky = mix(vec3(0.90, 0.86, 0.78) * paper, dark, smoothstep(0.0, 0.7, shown)); }`,
    fragmentShader: `varying vec3 vSky;
void main() { gl_FragColor = vec4(vSky, 1.0);
  #include <colorspace_fragment>
  gl_FragColor.rgb += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0; }`,      // a grain finer than one step of the screen, so that no bands are seen
  }));
  dome.frustumCulled = false; dome.renderOrder = -10;
  // the stars: many small ones, most of them near the Milky Way, and a few large ones with four points, as a stitch would have it
  const many = 6400, large = 84, at = new Float32Array(many * 3), tint = new Float32Array(many * 3), star = new Float32Array(many * 2), l = Math.hypot(...POLE);
  for (let k = 0; k < many; k++) {
    let x, y, z, r;
    do { x = random() * 2 - 1; y = random() * 2 - 1; z = random() * 2 - 1; r = Math.hypot(x, y, z); } while (r > 1 || r < 0.1 || (k >= large && random() > 0.34 + Math.exp(-(((x * POLE[0] + y * POLE[1] + z * POLE[2]) / r / l) ** 2) * 14)));
    at.set([x / r, y / r, z / r], k * 3);
    const warm = random(), bright = k < large ? 0.75 + random() * 0.25 : 0.16 + 0.84 * random() ** 2.4;
    tint.set((warm < 0.18 ? [1, 0.8, 0.6] : warm < 0.5 ? [1, 0.97, 0.92] : [0.72, 0.82, 1]).map((v) => v * bright), k * 3);
    star.set([k < large ? 9 + random() * 7 : 1.5 + random() ** 3 * 2.2, random()], k * 2);
  }
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.BufferAttribute(at, 3)); g.setAttribute("tint", new T.BufferAttribute(tint, 3)); g.setAttribute("star", new T.BufferAttribute(star, 2));
  const stars = new T.Points(g, new T.ShaderMaterial({
    transparent: true, depthWrite: false, blending: T.AdditiveBlending, uniforms: dials,
    vertexShader: `uniform float shown, time, dense; attribute vec3 tint; attribute vec2 star; varying vec3 vTint; varying float vLarge;
void main() { ${far} gl_PointSize = star.x * dense; vLarge = step(6.0, star.x);
  vTint = tint * (0.74 + 0.26 * sin(time * (0.5 + 1.6 * fract(star.y * 7.0)) + star.y * 6.2832)) * smoothstep(0.45, 1.0, shown); }`,
    fragmentShader: `varying vec3 vTint; varying float vLarge;
void main() { vec2 p = gl_PointCoord; float a;
  if (vLarge > 0.5) { vec2 c = abs(floor(p * 5.0) - 2.0); a = min(c.x, c.y) > 0.5 ? 0.0 : 1.0 - 0.36 * max(c.x, c.y); } else a = smoothstep(1.0, 0.3, length(p - 0.5) * 2.0);
  if (a < 0.01) discard;
  gl_FragColor = vec4(vTint * a, 1.0);
  #include <colorspace_fragment>
}`,
  }));
  stars.frustumCulled = false; stars.renderOrder = -9;
  // the dust: in a box round the start, as wide as the painter can go
  const specks = 420, where = new Float32Array(specks * 3).map(() => (random() - 0.5) * 34), dust = new T.Points(new T.BufferGeometry().setAttribute("position", new T.BufferAttribute(where, 3)), new T.ShaderMaterial({
    transparent: true, depthWrite: false, blending: T.AdditiveBlending, uniforms: dials,
    vertexShader: `uniform float shown, dense; varying float vFaint;
void main() { vec4 at = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * at; float far = -at.z; gl_PointSize = dense * clamp(11.0 / far, 1.0, 5.0); vFaint = shown * 0.32 * smoothstep(0.3, 1.5, far) * smoothstep(22.0, 6.0, far); }`,
    fragmentShader: `varying float vFaint; void main() { float a = vFaint * smoothstep(1.0, 0.1, length(gl_PointCoord - 0.5) * 2.0); if (a < 0.004) discard; gl_FragColor = vec4(vec3(0.62, 0.74, 1.0) * a, 1.0);
  #include <colorspace_fragment>
}`,
  }));
  group.add(dome, stars, dust); group.visible = false;
  return { group, dials, dust };
}

// ------------------------------------------------------------- the light that spills over
const TALL = 320;                             // the small picture is this many pixels high, whatever the size of the view
export class Glow {
  constructor(T) {
    const paper = (w = 1, h = 1, more = {}) => new T.WebGLRenderTarget(w, h, { type: T.HalfFloatType, depthBuffer: false, ...more });
    this.seen = paper(1, 1, { depthBuffer: true, samples: 4 }); this.own = paper(); this.close = [paper(), paper()]; this.wide = [paper(), paper()];
    this.eye = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1); this.sheet = new T.Mesh(new T.PlaneGeometry(2, 2)); this.sheet.frustumCulled = false; this.size = new T.Vector2(); this.black = new T.Color(0); this.was = new T.Color();
    const flat = "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }", plain = { vertexShader: flat, depthTest: false, depthWrite: false };
    this.blur = new T.ShaderMaterial({ ...plain, uniforms: { from: { value: null }, by: { value: new T.Vector2() } }, fragmentShader: `uniform sampler2D from; uniform vec2 by; varying vec2 vUv;
void main() { vec3 c = texture2D(from, vUv).rgb * 0.1964, o = vec3(1.4118, 3.2941, 5.1765), k = vec3(0.2969, 0.0945, 0.0104);
  for (int i = 0; i < 3; i++) c += (texture2D(from, vUv + by * o[i]).rgb + texture2D(from, vUv - by * o[i]).rgb) * k[i];
  gl_FragColor = vec4(c, 1.0); }` });
    this.copy = new T.ShaderMaterial({ ...plain, uniforms: { from: { value: this.seen.texture } }, fragmentShader: "uniform sampler2D from; varying vec2 vUv; void main() { gl_FragColor = texture2D(from, vUv); }" });
    // Laid over the view the way light adds up in the eye: what is bright already gets little brighter. On the wool itself there is less of it, or its colours would wash out.
    this.lay = new T.ShaderMaterial({ ...plain, transparent: true, blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneMinusSrcColorFactor, uniforms: { own: { value: null }, close: { value: this.close[0].texture }, wide: { value: this.wide[0].texture }, rays: { value: this.seen.texture }, much: { value: 1 }, lit: { value: 0 } }, fragmentShader: `uniform sampler2D own, close, wide, rays; uniform float much, lit; varying vec2 vUv;
vec3 smoothly(sampler2D t) {          // enlarged with a cubic spline, out of four samples: enlarged plainly, the few points of the small picture would show as streaks
  vec2 n = vec2(textureSize(t, 0)), p = vUv * n - 0.5, f = fract(p), g = 1.0 - f, w0 = g * g * g / 6.0, w1 = 2.0 / 3.0 - f * f + f * f * f * 0.5, w3 = f * f * f / 6.0, w2 = 1.0 - w0 - w1 - w3, s = w0 + w1, r = w2 + w3;
  p -= f; vec2 a = (p - 0.5 + w1 / s) / n, b = (p + 1.5 + w3 / r) / n;
  return (texture2D(t, a).rgb * s.x + texture2D(t, vec2(b.x, a.y)).rgb * r.x) * s.y + (texture2D(t, vec2(a.x, b.y)).rgb * s.x + texture2D(t, b).rgb * r.x) * r.y;
}
void main() { vec3 wool = texture2D(own, vUv).rgb;
  gl_FragColor = vec4((smoothly(close) * 0.5 + smoothly(wide) * 0.6) * much * (1.0 - 0.75 * smoothstep(0.1, 0.5, max(wool.r, max(wool.g, wool.b)))) + (lit > 0.0 ? smoothly(rays) : vec3(0.0)), 1.0);
  #include <colorspace_fragment>
  gl_FragColor.rgb += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0; }` });
  }
  /**
   * Lay the light of `things` over what `renderer` has just drawn through `camera`, and with it the beams of the disco, if
   * there are any, as strong as `lit` says. `dials`: those of the wool.
   */
  draw(renderer, camera, things, dials, { beams = null, lit = 1 } = {}) {
    const { width, height } = renderer.getDrawingBufferSize(this.size), w = Math.max(1, Math.round(TALL * width / height));
    if (this.seen.width !== w) { this.seen.setSize(w, TALL); this.own.setSize(w, TALL); for (const p of this.close) p.setSize(w >> 1, TALL >> 1); for (const p of this.wide) p.setSize(w >> 2, TALL >> 2); }
    const clears = renderer.autoClear, alpha = renderer.getClearAlpha();
    renderer.getClearColor(this.was);
    renderer.setRenderTarget(this.seen); renderer.setClearColor(this.black, 100); renderer.clear(); renderer.autoClear = false; dials.far.value = 1;      // where nothing is, it is 100 metres to it
    for (const one of things) if (one.visible) renderer.render(one, camera);
    dials.far.value = 0;
    this.soften(renderer, this.seen, this.close, 1); this.soften(renderer, this.close[0], this.wide, 1); this.soften(renderer, this.wide[0], this.wide, 1.6);
    if (beams) {                                       // the small picture is put by, and the beams are drawn in its place: the wool hides what is behind it, and where a beam meets it the light dies away
      this.sheet.material = this.copy; renderer.setRenderTarget(this.own); renderer.render(this.sheet, this.eye);
      beams.material.uniforms.own.value = this.own.texture;
      renderer.setRenderTarget(this.seen); renderer.clear(true, false, false); beams.visible = true; renderer.render(beams, camera); beams.visible = false;
      beams.material.uniforms.own.value = null;
    }
    this.lay.uniforms.own.value = (beams ? this.own : this.seen).texture; this.lay.uniforms.lit.value = beams ? lit : 0;
    this.lay.uniforms.much.value = dials.night.value; this.sheet.material = this.lay;
    renderer.setRenderTarget(null); renderer.render(this.sheet, this.eye);
    renderer.autoClear = clears; renderer.setClearColor(this.was, alpha);
  }
  soften(renderer, from, [a, b], step) {
    this.sheet.material = this.blur;
    const { uniforms } = this.blur;
    uniforms.from.value = from.texture; uniforms.by.value.set(step / a.width, 0); renderer.setRenderTarget(b); renderer.render(this.sheet, this.eye);
    uniforms.from.value = b.texture; uniforms.by.value.set(0, step / a.height); renderer.setRenderTarget(a); renderer.render(this.sheet, this.eye);
  }
}
