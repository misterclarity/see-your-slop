// The stage: the 3D painting as it is seen and painted, in A-Frame.
//
// A-Frame (aframe.io) is loaded from the network the first time a stage is asked for, at one fixed version. The scene
// is made of a few entities, each with a component written here:
//
//   slop-eye        the camera. From inside, the painter's eye: turned by the sensors of a phone or tablet, by the
//                   mouse, a finger or the arrow keys, or by a headset, and moved the way it looks by two fingers, the
//                   wheel or the + and - keys. From outside, a camera that goes round the painting.
//   slop-painting   the strokes: one mesh for each second of sound. The shapes come from solid.js.
//   slop-needle     the ring in the middle of the view, where the next stitch goes, and the thread that follows it.
//   slop-room       a room of chart paper, and a small rug where the painter stands.
//
// What the painting is, and when it grows, is decided in studio.js.

import { PALETTE, glyphGrid } from "./pattern.js";
import { EYE, FAR, ROAM, STITCH, aim, eyeOf, standOf } from "./brush.js";

export const AFRAME = "1.8.0";
const ADDRESS = `https://cdn.jsdelivr.net/npm/aframe@${AFRAME}/dist/aframe-v${AFRAME}.min.js`;
const SUM = "sha384-d2HJ2eWTxYenz2Vcmsy7gDZW7G2Gq51k1M15G7vv2O/S60nSNYZVjtgGzPnd3sG+";      // of that file, so that nothing else is run in its place

/** Whether this browser can draw in 3D at all. */
function canDraw() {
  try { const gl = document.createElement("canvas").getContext("webgl2"); if (!gl) return false; const lose = gl.getExtension("WEBGL_lose_context"); if (lose) lose.loseContext(); return true; } catch { return false; }
}
let loading = null;
/** Load A-Frame, once. */
export function loadAFrame() {
  if (window.AFRAME) return Promise.resolve(window.AFRAME);
  return loading ??= new Promise((ok, no) => {
    const script = document.createElement("script"), fail = () => { loading = null; script.remove(); no(new Error("A-Frame could not be loaded.")); };
    script.src = ADDRESS; script.integrity = SUM; script.crossOrigin = "anonymous";
    script.onload = () => (window.AFRAME ? ok(window.AFRAME) : fail());
    script.onerror = fail;
    document.head.append(script);
  });
}

/** Whether this page may use something at all. A page shown inside another site may be refused it from the start; asking would only fail. */
export function allows(name) { const policy = document.permissionsPolicy || document.featurePolicy; return !policy || !policy.allowsFeature || policy.allowsFeature(name); }
/**
 * Ask whether the page may feel the device turn. Call it in a tap: iPads and iPhones ask the person first. Resolves to
 * whether it may; a computer without sensors says yes and then sends nothing.
 */
export async function askSensors() {
  if (!("DeviceOrientationEvent" in window) || !window.isSecureContext || !allows("accelerometer") || !allows("gyroscope")) return false;
  try { return !DeviceOrientationEvent.requestPermission || await DeviceOrientationEvent.requestPermission() === "granted"; } catch { return false; }
}

// How the page is shown turned on the device, as the sensors count it: in quarter turns to the left from the way the device
// is held for its sensors to read zero. Browsers say it in two ways, and neither can be relied on everywhere.
//
//   window.orientation   counts as the sensors do, but is old, and may be missing
//   screen.orientation   Its angle counts from the way the browser thinks natural for the device. For an iPad Safari takes
//                        that to be landscape, while the sensors of an iPad count from portrait: a quarter turn off. So on
//                        Apple's devices its name for the orientation is used, which leaves the two landscapes apart to doubt.
//
// Where the two agree, that is it. Where they do not, or there is only one, `down` settles it: what the sensors say
// themselves of which side of the screen is up. The browser turns the page so that it is upright for whoever holds it.
const QUARTERS = { "portrait-primary": 0, "landscape-primary": 1, "portrait-secondary": 2, "landscape-secondary": 3 };
const quarter = (degrees) => ((Math.round(degrees / 90) % 4) + 4) % 4;
function shownTurned(down) {
  const { type, angle } = screen.orientation || {}, apple = /apple/i.test(navigator.vendor || "");
  const old = typeof window.orientation === "number" ? quarter(window.orientation) : null, now = apple ? QUARTERS[type] ?? null : typeof angle === "number" ? quarter(angle) : null;
  if (old !== null && old === now) return { turn: old, sure: true, agreed: true };
  return down === null ? { turn: old ?? now ?? 0, sure: false } : { turn: down, sure: true };
}
const saysOfScreen = () => `${window.orientation} ${screen.orientation && screen.orientation.type} ${screen.orientation && screen.orientation.angle}`;

const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const ease = (t) => t * t * (3 - 2 * t);
const HIGHEST = Math.PI / 2 - 0.02;
const STRIDE = 2;                             // two fingers brought twice as far apart take the painter this many metres forward

// The inks as light, for each of the sixteen shades a stitch can have.
const linear = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const TONES = Array.from({ length: 128 }, (_, n) => (PALETTE[n & 7] || PALETTE[0]).map((v) => Math.round(clamp(linear(v) * (0.9 + (n >> 3) / 15 * 0.16), 0, 1) * 255)));

// ------------------------------------------------------------- the components
let made = false;
function components(AFRAME) {
  if (made) return;
  made = true;
  const T = AFRAME.THREE;

  AFRAME.registerComponent("slop-eye", {
    init() {
      this.eye = new T.Vector3(...EYE); this.goal = this.eye.clone();      // where the painter is, and where they are going
      Object.defineProperty(this, "walking", { get: () => this.eye.distanceToSquared(this.goal) > 1e-4 });
      this.up = new T.Vector3(0, 1, 0);
      this.yaw = this.pitch = 0;                       // where the painter looks: to the right and up, in radians
      this.want = { yaw: 0, pitch: 0 };                // where that is going: the view is a little behind the hand
      this.inside = this.worn = false;                 // from inside the painting, or through a headset
      this.turning = false;                            // whether the sensors may turn the view
      Object.defineProperty(this, "byTurning", { get: () => this.turning && !!this.sensed });      // here, because A-Frame copies the value of a getter and not the getter
      this.said = null; this.settled = false; this.shown = 0;      // what the browser last said of how the page is shown on the device, whether it is clear what to make of it, and that in quarter turns
      this.sensed = null; this.zero = null; this.held = new T.Quaternion();      // the last reading of the sensors, and which way was ahead when they began
      this.orbit = { round: 0.5, high: 0.3, far: 8, middle: new T.Vector3(...EYE), spin: true };
      this.move = null;                                // on the way from one place to look from to another
      this.trail = [];                                 // where the eye looked in the last seconds, and from where
      this.keys = new Set();
      this.a = new T.Vector3(); this.b = new T.Vector3(); this.q = new T.Quaternion(); this.e = new T.Euler(); this.m = new T.Matrix4(); this.r = new T.Quaternion();
      const scene = this.el.sceneEl, o = this.el.object3D;
      // In a headset the pose of the head is the camera's: nothing may be added to it. So the painter is back at the start, and walks on their own feet.
      scene.addEventListener("enter-vr", () => { if (!scene.checkHeadsetConnected()) return; this.stand([0, 0, 0]); o.position.set(0, 0, 0); o.quaternion.identity(); o.matrixAutoUpdate = false; o.updateMatrix(); this.worn = true; this.trail.length = 0; });
      scene.addEventListener("exit-vr", () => { o.matrixAutoUpdate = true; this.worn = false; this.trail.length = 0; });
    },
    /** A reading of the sensors, as the browser gives it. */
    sense(e) { if (e.alpha === null && e.beta === null && e.gamma === null) return; this.sensed = { alpha: e.alpha || 0, beta: e.beta || 0, gamma: e.gamma || 0 }; },
    // The way the back of the device points, from the angles it reports and the way the page is shown on it.
    device(out) {
      const d = Math.PI / 180, { alpha, beta, gamma } = this.sensed;
      out.setFromEuler(this.e.set(beta * d, alpha * d, -gamma * d, "YXZ")).multiply(this.r.set(-Math.SQRT1_2, 0, 0, Math.SQRT1_2));
      const says = saysOfScreen(), now = performance.now();
      if (says !== this.said) { this.said = says; this.settled = false; this.asked = now; }      // the page was turned, or this is the first reading
      if (!this.settled) {                             // once it is sure how the page is shown, it stays so until the page is turned again
        const side = this.a.set(1, 0, 0).applyQuaternion(out).y, top = this.a.set(0, 1, 0).applyQuaternion(out).y, up = Math.atan2(side, top) * 2 / Math.PI;      // how much the device's right side and its top point up
        const clear = Math.hypot(side, top) > 0.35 && Math.abs(up - Math.round(up)) < 0.35;      // not lying flat, nor half way between two sides
        const { turn, sure, agreed } = shownTurned(clear ? ((Math.round(up) % 4) + 4) % 4 : null);
        this.shown = turn;
        this.settled = sure && (agreed || now - this.asked > 800);      // the page can say so a moment before the sensors do
      }
      return out.multiply(this.r.setFromAxisAngle(this.a.set(0, 0, 1), -this.shown * Math.PI / 2));
    },
    pose(p, q, dt) {
      if (this.inside) {
        this.eye.lerp(this.goal, clamp(dt / 55, 0, 1));
        if (this.eye.distanceToSquared(this.goal) < 1e-6) this.eye.copy(this.goal);
        p.copy(this.eye);
        if (this.byTurning) {
          this.device(q);
          this.b.set(0, 0, -1).applyQuaternion(q);
          const heading = Math.atan2(this.b.x, -this.b.z);
          if (this.zero === null) { this.zero = this.yaw - heading; this.held.copy(q); }
          this.held.slerp(q, calm() ? 1 : clamp(dt / 40, 0.2, 1));
          q.copy(this.r.setFromAxisAngle(this.up, -this.zero)).multiply(this.held);
          this.b.set(0, 0, -1).applyQuaternion(q);
          this.yaw = this.want.yaw = Math.atan2(this.b.x, -this.b.z); this.pitch = this.want.pitch = Math.asin(clamp(this.b.y, -1, 1));
        } else {
          const near = clamp(dt / 55, 0, 1);
          this.yaw += (this.want.yaw - this.yaw) * near; this.pitch += (this.want.pitch - this.pitch) * near;
          q.setFromEuler(this.e.set(this.pitch, -this.yaw, 0, "YXZ"));
        }
        return;
      }
      const o = this.orbit;
      p.set(Math.sin(o.round) * Math.cos(o.high), Math.sin(o.high), Math.cos(o.round) * Math.cos(o.high)).multiplyScalar(o.far).add(o.middle);
      q.setFromRotationMatrix(this.m.lookAt(p, o.middle, this.up));
    },
    tick(time, dt) {
      const o = this.el.object3D, camera = this.el.sceneEl.camera;
      dt = Math.min(dt, 100);
      if (!this.worn) {
        if (this.keys.size) {
          const by = dt / 1000 * 1.1, x = this.keys.has("ArrowRight") - this.keys.has("ArrowLeft"), y = this.keys.has("ArrowUp") - this.keys.has("ArrowDown");
          this.turn(x * by, y * by);
          if (this.keys.has("+") || this.keys.has("=")) this.zoom(1 - by); else if (this.keys.has("-")) this.zoom(1 + by);
        }
        if (!this.inside && this.orbit.spin && !calm()) this.orbit.round += dt * 0.00012;
        const p = this.pp ??= new T.Vector3(), q = this.pq ??= new T.Quaternion();
        this.pose(p, q, dt);
        if (this.move) {
          this.move.t += dt / this.move.takes;
          if (this.move.t >= 1) this.move = null; else { const s = ease(this.move.t); p.lerpVectors(this.move.p, p, s); q.slerpQuaternions(this.move.q, q, s); }
        }
        o.position.copy(p); o.quaternion.copy(q);
      }
      if (camera && (this.inside || this.worn) && !this.move) {
        // where the eye meets the sphere that is painted on. In a headset the head may have moved away from its middle.
        camera.getWorldDirection(this.b); camera.getWorldPosition(this.a).sub(this.eye);
        if (this.worn) { const along = this.a.dot(this.b), c = this.a.lengthSq() - FAR * FAR; if (c < 0) this.b.multiplyScalar(-along + Math.sqrt(along * along - c)).add(this.a).normalize(); }
        this.trail.push({ t: performance.now(), way: this.b.toArray(), at: this.eye.toArray() });
        while (this.trail.length > 2 && this.trail[0].t < performance.now() - 6000) this.trail.shift();
      }
    },
    /** Turn the view, or go round the painting. */
    turn(x, y) {
      if (this.inside) {
        if (this.byTurning) { this.zero += x; return; }
        this.want.yaw += x; this.want.pitch = clamp(this.want.pitch + y, -HIGHEST, HIGHEST);
      } else if (x || y) { this.orbit.round += x; this.orbit.high = clamp(this.orbit.high + y, -1.35, 1.35); this.orbit.spin = false; }
    },
    /** Come nearer (`by` below 1) or go further: from outside to the painting, from inside through the space, the way the view points. */
    zoom(by) {
      if (!this.inside) { this.orbit.far = clamp(this.orbit.far * by, 1.2, 60); this.orbit.spin = false; return; }
      if (this.worn || this.move) return;
      this.goal.addScaledVector(this.b.set(0, 0, -1).applyQuaternion(this.el.object3D.quaternion), -STRIDE * Math.log2(by));
      const most = ROAM * STITCH, middle = this.a.set(...EYE);
      this.goal.sub(middle).clampScalar(-most, most).add(middle);
    },
    /** Stand at a place, kept as brush.js keeps it: so many stitches to the right of the start, above it and behind it. */
    stand(place, slowly) {
      if (this.worn) return;
      const to = this.a.set(...place).multiplyScalar(STITCH), o = this.el.object3D;
      to.set(to.x + EYE[0], to.y + EYE[1], to.z + EYE[2]);
      if (slowly && this.inside && !this.worn && !calm() && this.eye.distanceToSquared(to) > 1e-4) this.move = { p: o.position.clone(), q: o.quaternion.clone(), t: 0, takes: 900 };
      this.eye.copy(to); this.goal.copy(to);
    },
    /** Go inside or outside. `at`: the painting, as whole() of slop-painting tells it, to have in view from outside. */
    go(inside, at, slowly) {
      const o = this.el.object3D;
      if (slowly && !calm() && !this.worn) this.move = { p: o.position.clone(), q: o.quaternion.clone(), t: 0, takes: 900 }; else this.move = null;
      if (inside && !this.inside) { this.zero = null; this.trail.length = 0; }
      this.inside = inside; this.eye.copy(this.goal);
      if (!inside && at) this.frame(at, true);
    },
    frame({ middle, balls }, home) {
      const o = this.orbit, camera = this.el.sceneEl.camera, tall = Math.tan(camera.fov * Math.PI / 360), wide = tall * camera.aspect;
      if (home) { const x = this.eye.x - middle.x, z = this.eye.z - middle.z; o.round = (Math.hypot(x, z) > 0.8 ? Math.atan2(x, z) : 0) + 0.45; o.high = 0.3; o.spin = true; }
      // As near as it can be while all of it stays in view, from whichever side it is seen as it goes round.
      const c = Math.cos(o.high), s = Math.sin(o.high);
      let far = 0;
      for (const { center, radius } of balls) {
        const y = center.y - middle.y, out = Math.hypot(center.x - middle.x, center.z - middle.z);
        far = Math.max(far, y * s + out * Math.hypot(c, 1 / wide) + radius / wide);
        for (const side of [-out, out]) far = Math.max(far, y * s + side * c + (Math.abs(y * c - side * s) + radius) / tall);
      }
      o.middle.copy(middle); o.far = clamp(far * 1.04, 1.6, 60);
    },
    /** Look this way, slowly: the view follows the brush while a painting is played. */
    follow(yaw, pitch, near) { if (this.byTurning || this.worn) return; const round = Math.PI * 2, by = ((yaw - this.want.yaw) % round + round * 1.5) % round - Math.PI; this.want.yaw += by * near; this.want.pitch += (clamp(pitch, -HIGHEST, HIGHEST) - this.want.pitch) * near; },
  });

  AFRAME.registerComponent("slop-painting", {
    init() {
      this.group = new T.Group(); this.el.setObject3D("mesh", this.group);
      this.parts = new Map(); this.waiting = []; this.upTo = null;
      this.material = new T.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: T.DoubleSide });
      // The seams between the stitches of the cloth are drawn by the material: a thin darker line around each, which fades where the stitches get too small to have one.
      this.material.onBeforeCompile = (s) => {
        s.vertexShader = "attribute float seam;\nvarying vec2 vSeam;\n" + s.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\nvSeam = seam < 0.5 ? vec2(0.5) : vec2(seam > 1.5 && seam < 3.5 ? 1.0 : 0.0, seam > 2.5 ? 1.0 : 0.0);");
        s.fragmentShader = "varying vec2 vSeam;\n" + s.fragmentShader.replace("#include <color_fragment>", `#include <color_fragment>
{ vec2 w = fwidth(vSeam), l = smoothstep(vec2(0.45) - w, vec2(0.45) + w * 0.5, abs(vSeam - 0.5)) * (1.0 - smoothstep(0.12, 0.4, w)); diffuseColor.rgb *= 1.0 - 0.26 * max(l.x, l.y); }`);
      };
      // something to make the material ready with when the stage is built (see compile below), so that the first stroke does not have to wait for it
      const g = new T.BufferGeometry(), first = new T.Mesh(g, this.material);
      g.setAttribute("position", new T.BufferAttribute(new Float32Array(9), 3)); g.setAttribute("color", new T.BufferAttribute(new Uint8Array(9), 3, true)); g.setAttribute("seam", new T.BufferAttribute(new Uint8Array(3), 1));
      first.visible = false; this.group.add(first);
    },
    /** Show these parts (see partsOf in solid.js) and no others. A part that has not changed is left as it is; the rest are built in the frames that follow. */
    show(parts) {
      const wanted = new Map(parts.map((p) => [`${p.nth} ${p.from}`, p]));
      for (const [id, mesh] of this.parts) if (!wanted.has(id)) { this.drop(mesh); this.parts.delete(id); }
      this.waiting = [];
      for (const [id, part] of wanted) { const mesh = this.parts.get(id); if (!mesh || mesh.userData.key !== part.key) this.waiting.push([id, part]); }
      this.reveal(this.upTo);
    },
    drop(mesh) { this.group.remove(mesh); mesh.geometry.dispose(); },
    build(id, part) {
      const { at, ink, seam, faces, marks } = part.build(), g = new T.BufferGeometry(), colour = new Uint8Array(ink.length * 3);
      for (let i = 0; i < ink.length; i++) { const tone = TONES[ink[i]]; colour[i * 3] = tone[0]; colour[i * 3 + 1] = tone[1]; colour[i * 3 + 2] = tone[2]; }
      g.setAttribute("position", new T.BufferAttribute(at, 3)); g.setAttribute("color", new T.BufferAttribute(colour, 3, true)); g.setAttribute("seam", new T.BufferAttribute(seam, 1));
      g.setIndex(new T.BufferAttribute(faces, 1));
      g.computeBoundingSphere();
      const mesh = new T.Mesh(g, this.material), old = this.parts.get(id);
      mesh.userData = { key: part.key, from: part.from, to: part.to, marks };
      if (old) this.drop(old);
      this.group.add(mesh); this.parts.set(id, mesh);
      this.clip(mesh);
    },
    /** Show the painting only up to this slice, as it was when that was heard; null shows all of it. */
    reveal(slice) { this.upTo = slice; for (const mesh of this.parts.values()) this.clip(mesh); },
    clip(mesh) {
      const { from, to, marks } = mesh.userData, up = this.upTo;
      mesh.visible = up === null || up >= from;
      mesh.geometry.setDrawRange(0, up === null || up >= to - 1 ? Infinity : up < from ? 0 : marks[up - from] * 3);
    },
    tick() {
      const until = performance.now() + (this.waiting.length > 40 ? 14 : 7);
      while (this.waiting.length) { const [id, part] = this.waiting.shift(); this.build(id, part); if (performance.now() > until) break; }
    },
    finish() { while (this.waiting.length) this.build(...this.waiting.shift()); },
    /** All of it: its middle, and the balls that hold its parts. Null if there is nothing. */
    whole() {
      this.finish();
      const box = new T.Box3(), balls = [...this.parts.values()].map((m) => m.geometry.boundingSphere);
      for (const b of balls) box.expandByPoint(b.center);
      return balls.length ? { middle: box.getCenter(new T.Vector3()), balls } : null;
    },
    remove() { for (const mesh of this.parts.values()) this.drop(mesh); this.material.dispose(); },
  });

  AFRAME.registerComponent("slop-needle", {
    init() {
      const top = (m) => { m.depthTest = false; m.depthWrite = false; m.transparent = true; return m; };
      this.ring = new T.Mesh(new T.TorusGeometry(0.085, 0.011, 8, 28), top(new T.MeshBasicMaterial({ color: 0x282628 })));
      this.halo = new T.Mesh(new T.TorusGeometry(0.085, 0.022, 8, 28), top(new T.MeshBasicMaterial({ color: 0xfffdf8, opacity: 0.85 })));
      this.dot = new T.Mesh(new T.CircleGeometry(0.02, 16), top(new T.MeshBasicMaterial({ color: 0x282628 })));
      this.thread = new T.InstancedMesh(new T.BoxGeometry(0.03, 0.03, 0.03), new T.MeshLambertMaterial({ color: 0xffffff }), 40);
      this.thread.count = 0; this.thread.frustumCulled = false;
      this.halo.renderOrder = 8; this.ring.renderOrder = 9; this.dot.renderOrder = 10;
      const g = this.group = new T.Group(); g.add(this.halo, this.ring, this.dot); g.visible = false;
      this.el.setObject3D("mesh", g); this.el.sceneEl.object3D.add(this.thread);
      this.loud = 0; this.size = 1; this.ink = 1; this.down = true; this.shown = false; this.from = null;
      this.m = new T.Matrix4(); this.v = new T.Vector3(); this.c = new T.Color();
    },
    tick(time, dt) {
      const eye = this.el.sceneEl.querySelector("[slop-eye]").components["slop-eye"], last = eye.trail[eye.trail.length - 1];
      const on = !!(this.shown && last && (eye.inside || eye.worn)), down = this.down && !eye.walking;      // nothing is laid while the painter walks
      this.group.visible = on; this.thread.count = 0;
      if (!on) return;
      const colour = this.c.setRGB(...PALETTE[this.ink].map((v) => v / 255), T.SRGBColorSpace);
      this.ring.material.color.copy(colour); this.dot.material.color.copy(colour);
      this.dot.visible = down;
      this.ring.material.opacity = down ? 1 : 0.55;
      this.size += ((down ? 1 + this.loud * 0.9 : 0.8) - this.size) * clamp(dt / 60, 0, 1);
      this.group.position.fromArray(last.way).multiplyScalar(3).add(eye.eye);
      this.group.scale.setScalar(this.size); this.group.lookAt(eye.eye);
      // the thread: from the last stitch to the needle, along the way the eye has gone since
      if (!this.from || !down) return;
      const way = eye.trail.filter((p) => p.t >= this.from.t), many = Math.min(40, way.length);
      for (let i = 0; i < many; i++) {
        const p = way[Math.floor(i * way.length / many)], far = this.from.far;
        this.thread.setMatrixAt(i, this.m.makeTranslation(eye.eye.x + p.way[0] * far, eye.eye.y + p.way[1] * far, eye.eye.z + p.way[2] * far));
      }
      this.thread.count = many; this.thread.material.color.copy(colour); this.thread.instanceMatrix.needsUpdate = true;
    },
  });

  AFRAME.registerComponent("slop-room", {
    init() {
      // chart paper: a square of ten by ten, over and over. The room holds what is painted from as far off as the painter can go.
      const c = document.createElement("canvas"), n = 960, g = c.getContext("2d");
      c.width = c.height = n;
      g.fillStyle = "#f8f6f1"; g.fillRect(0, 0, n, n);
      g.fillStyle = "#e6e1d8"; for (let i = 1; i < 10; i++) { g.fillRect(i * 96 - 1, 0, 2, n); g.fillRect(0, i * 96 - 1, n, 2); }
      g.fillStyle = "#c9c3b9"; for (const at of [0, n - 2]) { g.fillRect(at, 0, 2, n); g.fillRect(0, at, n, 2); }
      const paper = new T.CanvasTexture(c);
      paper.wrapS = paper.wrapT = T.RepeatWrapping; paper.repeat.set(6, 6); paper.colorSpace = T.SRGBColorSpace; paper.anisotropy = Math.min(8, this.el.sceneEl.renderer.capabilities.getMaxAnisotropy());
      const walls = new T.Mesh(new T.BoxGeometry(40, 40, 40), new T.MeshBasicMaterial({ map: paper, side: T.BackSide })), group = new T.Group();
      walls.position.set(...EYE);
      group.add(walls);
      // the rug the painter stands on: the star that opens a stroke
      const star = glyphGrid("fn", [2, 5, 3]), rug = new T.InstancedMesh(new T.BoxGeometry(1, 1, 1), new T.MeshLambertMaterial(), 121), m = new T.Matrix4(), ink = new T.Color(), size = 0.09;
      let k = 0;
      for (let y = 0; y < 11; y++) for (let x = 0; x < 11; x++) {
        const rim = x % 10 === 0 || y % 10 === 0, i = rim ? 1 : star.cells[y * star.w + x], high = i && !rim ? 0.05 : 0.03;
        rug.setMatrixAt(k, m.makeScale(size * 0.94, high, size * 0.94).setPosition((x - 5) * size, high / 2, (y - 5) * size));
        rug.setColorAt(k++, ink.setRGB(...PALETTE[i].map((v) => v / 255), T.SRGBColorSpace));
      }
      group.add(rug);
      this.el.setObject3D("mesh", group);
    },
  });
}

// ------------------------------------------------------------- the stage
/**
 * Build the stage in `box`. `hand` is the element over it that takes the pointers and keys.
 *   frame(now)      called for every frame
 *   press(down)     the brush was pressed or let go: a finger, the mouse button, the space bar or a headset's trigger
 *   undo()          a headset's grip was squeezed
 *   steered(on)     the mouse steers without being held, or no longer does
 *   worn(on)        a headset was put on or taken off
 * Fails if A-Frame cannot be loaded, or, with `cannot` on the error, if the browser has no WebGL.
 */
export async function createStage(box, hand, { frame = () => {}, press = () => {}, undo = () => {}, steered = () => {}, worn = () => {} } = {}) {
  if (!canDraw()) throw Object.assign(new Error("This browser cannot draw in 3D."), { cannot: true });
  const AFRAME = await loadAFrame();
  components(AFRAME);
  const make = (parent, tag, attributes) => { const e = document.createElement(tag); for (const [name, value] of Object.entries(attributes)) e.setAttribute(name, value); parent.append(e); return e; };
  const scene = document.createElement("a-scene");
  for (const [name, value] of Object.entries({
    embedded: "", "xr-mode-ui": "enabled: false", "device-orientation-permission-ui": "enabled: false", "loading-screen": "enabled: false", "keyboard-shortcuts": "enterVR: false; exitVR: false",
    background: "color: #f3efe6", light: "defaultLightsEnabled: false", renderer: "antialias: true; alpha: false", "aria-hidden": "true",
  })) scene.setAttribute(name, value);
  make(scene, "a-entity", { camera: "fov: 62; near: 0.05; far: 120; active: true", "slop-eye": "" });
  make(scene, "a-entity", { light: "type: hemisphere; color: #ffffff; groundColor: #cdbfa8; intensity: 1.75" });
  make(scene, "a-entity", { light: "type: directional; color: #fff4e0; intensity: 2.1", position: "-3 6 4" });
  make(scene, "a-entity", { "slop-room": "" });
  make(scene, "a-entity", { "slop-painting": "" });
  make(scene, "a-entity", { "slop-needle": "" });
  const ready = new Promise((ok) => scene.addEventListener("renderstart", ok, { once: true }));
  box.prepend(scene);
  await ready;
  const part = (name) => scene.querySelector(`[${name}]`).components[name], eye = part("slop-eye"), painting = part("slop-painting"), needle = part("slop-needle");
  const camera = () => scene.camera;

  // the size of the view. A phone held upright sees more up and down, so that it still sees enough to either side.
  const dense = () => scene.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  const fit = () => { if (scene.is("vr-mode")) return; const w = box.clientWidth, h = box.clientHeight; if (!w || !h) return; camera().fov = w >= h ? 60 : clamp(60 + (h / w - 1) * 22, 60, 80); scene.resize(); };
  dense(); fit();
  scene.renderer.compile(scene.object3D, camera());
  const watch = new ResizeObserver(fit); watch.observe(box);

  // every frame
  AFRAME.components["slop-tick"] || AFRAME.registerComponent("slop-tick", { init() { this.call = () => {}; }, tick() { this.call(performance.now()); } });
  scene.setAttribute("slop-tick", ""); scene.components["slop-tick"].call = (now) => frame(now);

  // ---- the hand: pointers and keys
  let full = false, presses = [], isDown = false, locked = false, letGo = -1e9;
  const pointers = new Map();
  const down = (on) => { if (on === isDown) return; isDown = on; const now = performance.now(); if (on) presses.push([now, Infinity]); else if (presses.length) presses[presses.length - 1][1] = now; if (presses.length > 60) presses = presses.slice(-30); press(on); };
  const perPixel = () => camera().fov * Math.PI / 180 / Math.max(1, box.clientHeight);
  // Two fingers come nearer and go further. A hand is never quite still, so they have to move a little before they are
  // taken to mean it. Of more than two it is the last two: a thumb that holds the tablet may lie on the glass.
  let pinch = null;                                    // how far apart they were a moment ago, in pixels, and whether they mean it
  const apart = () => { const [a, b] = [...pointers.values()].slice(-2); return Math.max(40, Math.hypot(a.x - b.x, a.y - b.y)); };
  // The first finger of a pinch comes down like one that presses the brush. When the second follows at once, it was none.
  const unpress = () => { if (!isDown || performance.now() - presses[presses.length - 1][0] > 400) return; presses.pop(); isDown = false; press(false); };
  hand.addEventListener("pointerdown", (e) => {
    if (e.button) return;
    if (!locked) try { hand.setPointerCapture(e.pointerId); } catch { /* it has gone already */ }
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, went: 0, at: performance.now(), spent: false });
    if (pointers.size > 1) { pinch = { was: apart(), meant: false }; unpress(); } else if (full && eye.inside) down(true);
  });
  hand.addEventListener("pointermove", (e) => {
    if (locked) { if (Math.hypot(e.movementX, e.movementY) < 300) eye.turn(e.movementX * perPixel(), -e.movementY * perPixel()); return; }      // now and then a browser reports a jump that no hand made
    const p = pointers.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y, k = perPixel();
    p.x = e.clientX; p.y = e.clientY; p.went += Math.abs(dx) + Math.abs(dy);
    if (pinch) {
      const now = apart();
      if (pinch.meant) eye.zoom(pinch.was / now); else if (Math.abs(now - pinch.was) > 10) { pinch.meant = true; down(false); } else return;
      pinch.was = now;
      return;
    }
    if (p.spent) return;
    // From outside, the painting is turned by hand. From inside the mouse pushes the view the way it goes, and a finger pulls it, as in other 3D views.
    if (!eye.inside) eye.turn(-dx * 0.006, full ? dy * 0.006 : 0);
    else if (e.pointerType === "mouse") eye.turn(dx * k, -dy * k);
    else if (!(eye.byTurning && api.holding)) eye.turn(-dx * k, dy * k);
  });
  const up = (e) => {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    pointers.delete(e.pointerId);
    if (pointers.size > 1) pinch = { was: apart(), meant: false };
    else if (pinch) { for (const left of pointers.values()) left.spent = pinch.meant; pinch = null; }      // the finger that stays a moment longer does not turn the view
    if (!pointers.size) down(false);
    // a click, without moving, hands the mouse over to the view; another one, or Escape, gives it back
    if (e.type === "pointerup" && e.pointerType === "mouse" && full && eye.inside && p.went < 5 && performance.now() - p.at < 350 && !(locked && api.holding)) { if (locked) document.exitPointerLock(); else if (hand.requestPointerLock) { try { const asked = hand.requestPointerLock(); if (asked && asked.catch) asked.catch(() => {}); } catch { /* not here */ } } }
  };
  hand.addEventListener("pointerup", up); hand.addEventListener("pointercancel", up);
  // A pinch on a trackpad comes as a wheel with Ctrl held that turns by very little: a hundredth for each hundredth that the fingers have moved apart.
  hand.addEventListener("wheel", (e) => { if (!full) return; e.preventDefault(); eye.zoom(Math.exp(clamp(e.deltaY, -120, 120) * (e.ctrlKey && Math.abs(e.deltaY) < 40 ? 0.01 : 0.0016))); }, { passive: false });
  // Safari has events of its own for a pinch, on a trackpad and on the glass. On the glass the fingers above have seen to it. Here the page is kept from growing, wherever the fingers lie.
  let grown = 1;
  const onGesture = (e) => { if (!full) return; e.preventDefault(); const now = e.scale || 1; if (e.type === "gesturechange" && !pointers.size) eye.zoom(grown / now); grown = now; };
  for (const type of ["gesturestart", "gesturechange"]) document.addEventListener(type, onGesture, { passive: false });
  hand.addEventListener("contextmenu", (e) => { if (full) e.preventDefault(); });
  // When a finger came down on the glass, on the view or on a button. The microphone hears it.
  const landings = [];
  addEventListener("pointerdown", (e) => { if (e.pointerType === "mouse") return; landings.push(performance.now()); if (landings.length > 40) landings.shift(); }, true);
  const onLock = () => { const was = locked; locked = document.pointerLockElement === hand; if (was !== locked) { if (!locked) { letGo = performance.now(); pointers.clear(); pinch = null; down(false); } steered(locked); } };
  document.addEventListener("pointerlockchange", onLock);
  const KEYS = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "+", "=", "-"]);
  const typing = (e) => e.target.closest && e.target.closest("button, input, select, textarea, a, summary, dialog");
  const onKey = (e) => {
    if (!full || e.ctrlKey || e.metaKey || e.altKey || typing(e)) return;
    if (e.type === "keyup" && "+=-_".includes(e.key)) for (const k of ["+", "=", "-"]) eye.keys.delete(k);      // the key has another name if Shift was let go first
    if (KEYS.has(e.key)) { if (e.type === "keydown") eye.keys.add(e.key); else eye.keys.delete(e.key); e.preventDefault(); }
    else if (e.key === " " && eye.inside) { if (!e.repeat) down(e.type === "keydown"); e.preventDefault(); }
  };
  addEventListener("keydown", onKey); addEventListener("keyup", onKey);
  addEventListener("blur", () => { eye.keys.clear(); down(false); });

  // What the trail of the eye says of one moment: `what` is "way" or "at". A slow device draws only now and then, so it is worked out from the frames on either side.
  const then = (t, what) => {
    const { trail } = eye;
    let k = trail.length - 1;
    while (k > 0 && trail[k].t > t) k--;
    const a = trail[k], b = trail[Math.min(k + 1, trail.length - 1)], f = b.t > a.t ? clamp((t - a.t) / (b.t - a.t), 0, 1) : 0;
    return a[what].map((v, q) => v + (b[what][q] - v) * f);
  };

  // ---- the sensors of a phone or a tablet
  let sensing = false;
  const onTurn = (e) => eye.sense(e);
  // ---- a headset
  const session = () => {
    const s = scene.xrSession;
    if (!s) return;
    s.addEventListener("selectstart", () => down(true)); s.addEventListener("selectend", () => down(false)); s.addEventListener("squeezestart", undo);
  };
  scene.addEventListener("enter-vr", () => { if (scene.checkHeadsetConnected()) { session(); worn(true); } });
  scene.addEventListener("exit-vr", () => { dense(); fit(); down(false); worn(false); });

  const api = {
    scene, eye, painting, needle, version: AFRAME.version,
    /** Whether the brush is held down to paint: a finger then does not turn the view as well when the sensors do. */
    holding: false,
    /** Whether the mouse steers the view, or did a moment ago: an Escape was then meant for that. */
    get steers() { return locked || performance.now() - letGo < 400; },
    /** Whether the brush is held down at this moment. */
    get pressed() { return isDown; },
    /** Take the whole window, where the view can be painted in, or sit in the page. */
    open(on) {
      full = on; eye.turning = on;
      eye.stand([0, 0, 0]);                            // one steps in at the start
      if (!on) { eye.keys.clear(); down(false); if (locked) document.exitPointerLock(); }
      fit();
    },
    get inside() { return eye.inside; },
    get wearing() { return eye.worn; },
    view(inside, { slowly = true } = {}) { eye.go(inside, inside ? null : painting.whole() || { middle: new AFRAME.THREE.Vector3(...EYE), balls: [{ center: new AFRAME.THREE.Vector3(...EYE), radius: 4 }] }, slowly); if (inside) return; if (locked) document.exitPointerLock(); down(false); },
    /** How large the painting is, in metres: [across, high, deep]. */
    size() { painting.finish(); const box = new AFRAME.THREE.Box3(); for (const m of painting.parts.values()) { m.geometry.computeBoundingBox(); box.union(m.geometry.boundingBox); } return box.isEmpty() ? [0, 0, 0] : box.getSize(new AFRAME.THREE.Vector3()).toArray(); },
    /** The painting has changed: seen from outside, it is brought into view again. */
    reframe() { const whole = painting.whole(); if (whole && !eye.inside) eye.frame(whole, false); },
    /** Let the sensors turn the view, once askSensors has said they may. */
    sense() { if (!sensing) { sensing = true; addEventListener("deviceorientation", onTurn); } },
    get byTurning() { return eye.byTurning; },
    /** Whether a headset can be used from here. */
    async headset() { try { return !!(navigator.xr && await navigator.xr.isSessionSupported("immersive-vr")); } catch { return false; } },
    putOn() { return scene.enterVR(); },
    takeOff() { return scene.exitVR(); },
    /** Where the eye looked between two moments, and from where, as brush.js keeps it: [yaw, pitch], or [yaw, pitch, x, y, z] away from the start. */
    eyeAt(from, to) {
      const none = !eye.trail.length, at = none ? eye.eye.toArray() : then(to, "at"), place = at.map((v, q) => clamp(Math.round((v - EYE[q]) / STITCH), -ROAM, ROAM));
      let way = [Math.sin(eye.yaw) * Math.cos(eye.pitch), Math.sin(eye.pitch), -Math.cos(eye.yaw) * Math.cos(eye.pitch)];      // on the way in from outside
      if (!none) {                                     // the middle of a few moments in between
        const some = [0, 1, 2, 3, 4].map((i) => then(from + (to - from) * (i + 0.5) / 5, "way")), sum = [0, 1, 2].map((q) => some.reduce((s, v) => s + v[q], 0));
        way = Math.hypot(...sum) > 0.1 ? sum : some[0];
      }
      return [...eyeOf(way), ...(place.some((v) => v !== 0) ? place : [])];
    },
    /** Whether the painter walked between two moments. The brush is up meanwhile. */
    walkedIn(from, to) { if (!eye.trail.length) return false; const a = then(from, "at"), b = then(to, "at"); return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) > 0.01; },
    /** Whether a finger came down on the glass just before or between two moments, so that it is heard between them: sound reaches the page a little late. */
    touchedIn(from, to) { return landings.some((t) => t > from - 90 && t < to + 20); },
    /** Go and stand where the painter stood, from what is kept with a slice. */
    standAt(kept) { eye.stand(standOf(kept), true); },
    /** For what share of the time between two moments the brush was held down, 0 to 1. */
    downAt(from, to) { let sum = 0; for (const [a, b] of presses) sum += Math.max(0, Math.min(b, to) - Math.max(a, from)); return sum / (to - from); },
    /** Turn the view towards a direction kept in half degrees, a little at a time. */
    follow(kept, near = 0.06) { const d = aim(kept); eye.follow(Math.atan2(d[0], -d[2]), Math.asin(clamp(d[1], -1, 1)), near); },
    /** The view as it is, drawn again as a picture `long` pixels along its longer side. */
    picture(long = 3200) {
      const r = scene.renderer, most = Math.min(long, r.capabilities.maxTextureSize || 4096), w = box.clientWidth, h = box.clientHeight, k = most / Math.max(w, h);
      const width = Math.round(w * k), height = Math.round(h * k), canvas = document.createElement("canvas"), marks = needle.group.visible, thread = needle.thread.count;
      canvas.width = width; canvas.height = height;
      needle.group.visible = false; needle.thread.count = 0; painting.finish();
      r.setPixelRatio(1); r.setSize(width, height, false); r.render(scene.object3D, camera());
      canvas.getContext("2d").drawImage(r.domElement, 0, 0);
      needle.group.visible = marks; needle.thread.count = thread;
      dense(); fit(); r.render(scene.object3D, camera());
      return new Promise((ok, no) => canvas.toBlob((blob) => (blob ? ok(blob) : no(new Error("no picture"))), "image/png"));
    },
    /** Stop drawing while nobody sees it, and start again. */
    rest(on) { if (scene.is("vr-mode")) return; scene.renderer.setAnimationLoop(on ? null : scene.render); },
  };
  return api;
}
