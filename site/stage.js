// The stage: the 3D painting as it is seen and painted, in A-Frame.
//
// A-Frame (aframe.io) is loaded from the network the first time a stage is asked for, at one fixed version. The scene
// is made of a few entities, each with a component written here:
//
//   slop-eye        the camera. From inside, the painter's eye: turned by the sensors of a phone or tablet, by the
//                   mouse, a finger or the arrow keys, or by a headset, and moved the way it looks by two fingers, the
//                   wheel or the + and - keys. While it holds on to one symbol, all that turns it takes it round that.
//                   From outside, a camera that goes round the painting.
//   slop-painting   the strokes: one mesh for each second of sound. The shapes come from solid.js.
//   slop-needle     the ring in the middle of the view, where the next stitch goes, and the thread that follows it.
//   slop-room       a room of chart paper, and a small rug where the painter stands.
//   slop-night      the other background: a starry sky in place of the room, and wool that glows in it (night.js).
//   slop-disco      the symbols turn, pulse and throw light, in the sky or in the room with its lamps turned down (disco.js).
//
// What the painting is, and when it grows, is decided in studio.js.

import { PALETTE, glyphGrid } from "./pattern.js";
import { EYE, FAR, ROAM, STITCH, aim, eyeOf, standOf } from "./brush.js";
import { Shape } from "./solid.js";
import { Glow, NIGHT, NO_SLICE, skyOf, woolOf } from "./night.js";
import { BAR, lightsOf, timeOf } from "./disco.js";
import * as clock from "./clock.js";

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
 * whether it may; a computer without sensors says yes and then sends nothing. With `ask` false nobody is asked, and where that
 * would be needed the answer is no.
 */
export async function askSensors({ ask = true } = {}) {
  if (!("DeviceOrientationEvent" in window) || !window.isSecureContext || !allows("accelerometer") || !allows("gyroscope")) return false;
  try { return !DeviceOrientationEvent.requestPermission || (ask && await DeviceOrientationEvent.requestPermission() === "granted"); } catch { return false; }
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

const calm = () => !clock.isHeld() && matchMedia("(prefers-reduced-motion: reduce)").matches;      // a film is for whoever plays it, and is not seen while it is made
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const ease = (t) => t * t * (3 - 2 * t);
const HIGHEST = Math.PI / 2 - 0.02;
const STRIDE = 2;                             // two fingers brought twice as far apart take the painter this many metres forward

// ------------------------------------------------------------- the components
let made = false;
function components(AFRAME) {
  if (made) return;
  made = true;
  const T = AFRAME.THREE, wool = woolOf(T), woollen = [];      // woollen: all that is made of it, the painting and the rug
  let worn = wool.plain;
  const wear = (kind) => { if (kind === worn) return; worn = kind; for (const one of woollen) one.traverse((m) => { if (m.isMesh) m.material = kind; }); };
  // A shape (see Shape in solid.js) as the wool wants it. `marks`: how many triangles there are up to the end of each slice; `from`: the number of the first.
  const knit = ({ at, ink, seam, slot, faces }, { marks = [Infinity], from = 0 } = {}) => {
    const g = new T.BufferGeometry(), mark = new Uint8Array(ink.length * 4);
    for (let i = 0; i < ink.length; i++) { mark[i * 4] = ink[i]; mark[i * 4 + 1] = seam[i] | slot[i] << 3; }
    for (let k = 0, s = 0; k < faces.length; k++) { while (k >= marks[s] * 3) s++; const c = faces[k] * 4; mark[c + 2] = from + s & 255; mark[c + 3] = from + s >> 8; }
    g.setAttribute("position", new T.BufferAttribute(at, 3)); g.setAttribute("mark", new T.BufferAttribute(mark, 4)); g.setIndex(new T.BufferAttribute(faces, 1));
    g.computeBoundingSphere();
    return g;
  };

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
      this.tilt = 0; this.led = -1e9;                  // while the view is led along with something that is played: how much higher it looks than the device does, and when it was led last
      this.orbit = { round: 0.5, high: 0.3, far: 8, middle: new T.Vector3(...EYE), spin: true };
      this.move = null;                                // on the way from one place to look from to another
      this.around = null;                              // what the view goes round from inside, if it holds on to something: { at, size, slice, far, since }
      this.loose = () => {};                           // called when it has let go
      this.trail = [];                                 // where the eye looked in the last seconds, and from where
      this.going = null;                               // the point it looks at while it goes along with something that is played (ride)
      this.keys = new Set();
      this.handled = -1e9;                             // when the view was last turned or moved by hand
      this.lean = 0.3;                                 // how far from above the view from outside begins, in radians
      this.a = new T.Vector3(); this.b = new T.Vector3(); this.q = new T.Quaternion(); this.e = new T.Euler(); this.m = new T.Matrix4(); this.r = new T.Quaternion();
      const scene = this.el.sceneEl, o = this.el.object3D;
      // In a headset the pose of the head is the camera's: nothing may be added to it. So the painter is back at the start, and walks on their own feet.
      scene.addEventListener("enter-vr", () => { if (!scene.checkHeadsetConnected()) return; this.stand([0, 0, 0]); o.position.set(0, 0, 0); o.quaternion.identity(); o.matrixAutoUpdate = false; o.updateMatrix(); this.home = null; this.worn = true; this.trail.length = 0; });
      scene.addEventListener("exit-vr", () => { o.matrixAutoUpdate = true; this.worn = false; this.trail.length = 0; });
    },
    /** A reading of the sensors, as the browser gives it. */
    sense(e) { if (e.alpha === null && e.beta === null && e.gamma === null) return; this.sensed = { alpha: e.alpha || 0, beta: e.beta || 0, gamma: e.gamma || 0 }; },
    // The way the back of the device points, from the angles it reports and the way the page is shown on it.
    device(out) {
      const d = Math.PI / 180, { alpha, beta, gamma } = this.sensed;
      out.setFromEuler(this.e.set(beta * d, alpha * d, -gamma * d, "YXZ")).multiply(this.r.set(-Math.SQRT1_2, 0, 0, Math.SQRT1_2));
      const says = saysOfScreen(), now = clock.now();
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
        if (this.byTurning) {
          this.device(q);
          this.b.set(0, 0, -1).applyQuaternion(q);
          const heading = Math.atan2(this.b.x, -this.b.z);
          if (this.zero === null) { this.zero = this.yaw - heading; this.held.copy(q); }
          this.held.slerp(q, calm() ? 1 : clamp(dt / 40, 0.2, 1));
          q.copy(this.r.setFromAxisAngle(this.up, -this.zero)).multiply(this.held);
          if (this.tilt) {
            if (clock.now() - this.led > 150) this.tilt = Math.abs(this.tilt) < 0.004 ? 0 : this.tilt * Math.exp(-dt / 350);      // then it looks as high as the device again
            this.e.setFromQuaternion(q, "YXZ"); this.e.x = clamp(this.e.x + this.tilt, -HIGHEST, HIGHEST); q.setFromEuler(this.e);
          }
          this.b.set(0, 0, -1).applyQuaternion(q);
          this.yaw = this.want.yaw = Math.atan2(this.b.x, -this.b.z); this.pitch = this.want.pitch = Math.asin(clamp(this.b.y, -1, 1));
        } else {
          const near = clamp(dt / 55, 0, 1);
          this.yaw += (this.want.yaw - this.yaw) * near; this.pitch += (this.want.pitch - this.pitch) * near;
          q.setFromEuler(this.e.set(this.pitch, -this.yaw, 0, "YXZ"));
        }
        if (this.around) { this.eye.set(0, 0, 1).applyQuaternion(q).multiplyScalar(this.around.far).add(this.around.at); this.goal.copy(this.eye); }      // wherever the view points, there it is
        p.copy(this.eye);
        return;
      }
      this.outside(p, q);
    },
    outside(p, q) {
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
      // what the view holds on to stands out from the rest (see woolOf in night.js)
      const { item, whose, apart } = wool.dials;
      if (this.around) { item.value.set(this.around.at.x, this.around.at.y, this.around.at.z, this.around.size); whose.value = this.around.slice; }
      apart.value += ((this.around ? 1 : 0) - apart.value) * clamp(dt / 170, 0, 1);
      if (!this.around && apart.value < 0.01) apart.value = 0;
      wear(apart.value ? wool.cut : wool.plain);
      if (camera && (this.inside || this.worn) && !this.move) {
        // where the eye meets the sphere that is painted on. In a headset the head may have moved away from its middle.
        camera.getWorldDirection(this.b); camera.getWorldPosition(this.a).sub(this.eye);
        if (this.worn) { const along = this.a.dot(this.b), c = this.a.lengthSq() - FAR * FAR; if (c < 0) this.b.multiplyScalar(-along + Math.sqrt(along * along - c)).add(this.a).normalize(); }
        this.trail.push({ t: clock.now(), way: this.b.toArray(), at: this.eye.toArray() });
        while (this.trail.length > 2 && this.trail[0].t < clock.now() - 6000) this.trail.shift();
      }
    },
    /** Turn the view, or go round the painting. */
    turn(x, y) {
      if (x || y) this.handled = clock.now();
      if (this.inside) {
        if (this.byTurning) { this.zero += x; return; }
        this.want.yaw += x; this.want.pitch = clamp(this.want.pitch + y, -HIGHEST, HIGHEST);
      } else if (x || y) { this.orbit.round += x; this.orbit.high = clamp(this.orbit.high + y, -1.35, 1.35); this.orbit.spin = false; }
    },
    /** Come nearer (`by` below 1) or go further: from outside to the painting, from inside through the space, the way the view points. */
    zoom(by) {
      this.handled = clock.now();
      if (!this.inside) { this.orbit.far = clamp(this.orbit.far * by, 1.2, 60); this.orbit.spin = false; return; }
      this.release();
      if (this.worn || this.move) return;
      this.goal.addScaledVector(this.b.set(0, 0, -1).applyQuaternion(this.el.object3D.quaternion), -STRIDE * Math.log2(by));
      // Not out of the room. Holding on to something can have taken the painter a little further; from there they can only come back.
      EYE.forEach((start, q) => { const most = Math.max(ROAM * STITCH, Math.abs(this.eye.getComponent(q) - start)); this.goal.setComponent(q, start + clamp(this.goal.getComponent(q) - start, -most, most)); });
    },
    /** Hold on to something: it stays in the middle of the view, which goes round it. `at` its middle, `size` how far it reaches from there, in metres, and the slice it belongs to. `front`: from outside, go in to the side of it that is seen from the start. `room`: how many times as much room there is around it as usual. */
    hold({ at, size, slice, front = false, room = 1 }) {
      if (this.worn) return;
      const o = this.el.object3D, camera = this.el.sceneEl.camera, wide = Math.tan(camera.fov * Math.PI / 360) * Math.min(1, camera.aspect), from = o.position.distanceTo(this.a.set(...at));
      if (!this.inside) {                              // from outside: in to where it is, looking the same way
        const way = front ? this.b.set(at[0] - EYE[0], at[1] - EYE[1], at[2] - EYE[2]).normalize() : this.b.set(0, 0, -1).applyQuaternion(o.quaternion);
        this.yaw = this.want.yaw = Math.atan2(way.x, -way.z); this.pitch = this.want.pitch = Math.asin(clamp(way.y, -1, 1));
        this.go(true);
      }
      this.around = { at: new T.Vector3(...at), size, slice, far: Math.min(size * room / wide * 2, Math.max(from, size * 1.6)), since: clock.now() };      // half as high as the view, unless one was nearer already
      this.move = calm() ? null : { p: o.position.clone(), q: o.quaternion.clone(), t: 0, takes: 900 };
    },
    /** Let go of it. The view stays where it is, and can be moved again. */
    release() { if (!this.around) return; this.around = this.move = null; this.eye.copy(this.el.object3D.position); this.goal.copy(this.eye); this.loose(); },
    /** Where the painter is and which way they look, for backTo(). */
    where() { return { eye: this.goal.clone(), yaw: this.yaw, pitch: this.pitch, inside: this.inside, far: this.around ? this.around.far : 0 }; },
    // Look this way from now on. The sensors say how high a device looks, and what is ahead of it now is this way.
    look(yaw, pitch) { if (this.byTurning && this.zero !== null) this.zero += yaw - this.yaw; this.yaw = this.want.yaw = yaw; if (!this.byTurning) this.pitch = this.want.pitch = pitch; },
    /** Be somewhere else all at once, as through a door: before something that hangs `far` metres from the start, `yaw` to the right of straight ahead, and `back` metres behind the start. The view draws back from it, if it is to go `slowly`. */
    arrive({ yaw, far, back = 0, slowly = true }) {
      this.release();
      if (this.worn) return;
      const way = this.b.set(Math.sin(yaw), 0, -Math.cos(yaw));
      this.inside = true; this.trail.length = 0; this.look(yaw, 0);
      this.eye.set(...EYE).addScaledVector(way, -back); this.goal.copy(this.eye);
      this.move = !slowly || calm() ? null : { p: this.eye.clone().addScaledVector(way, (far + back) * 0.6), q: new T.Quaternion().setFromEuler(this.e.set(0, -yaw, 0, "YXZ")), t: 0, takes: 1100 };
    },
    /** Be back where where() was. `thing`, what the view held there, is held again, and the view draws back from it. */
    backTo(was, thing) {
      this.release();
      if (this.worn) return;
      this.inside = was.inside; this.trail.length = 0; this.look(was.yaw, was.pitch);
      this.eye.copy(was.eye); this.goal.copy(was.eye); this.move = null;
      if (!thing || !was.far) return;
      const at = new T.Vector3(...thing.at), q = new T.Quaternion().setFromEuler(this.e.set(this.pitch, -this.yaw, 0, "YXZ"));
      this.around = { at, size: thing.size, slice: thing.slice, far: was.far, since: clock.now() };
      if (!calm()) this.move = { p: new T.Vector3(0, 0, was.far * 0.35).applyQuaternion(q).add(at), q, t: 0, takes: 700 };
    },
    /** Stand at a place, kept as brush.js keeps it: so many stitches to the right of the start, above it and behind it. */
    stand(place, slowly) {
      this.release();
      const to = this.a.set(...place).multiplyScalar(STITCH);
      to.set(to.x + EYE[0], to.y + EYE[1], to.z + EYE[2]);
      if (this.worn) { this.jump(to); return; }
      if (slowly && this.inside && this.eye.distanceToSquared(to) > 1e-4) this.glide(clamp(this.eye.distanceTo(to) * 170, 900, 2400));
      this.eye.copy(to); this.goal.copy(to);
    },
    // In a headset one is there all at once: gliding would make people sick. What is moved is the place that the headset counts from.
    jump(to) {
      const { xr } = this.el.sceneEl.renderer, home = this.home ??= xr.getReferenceSpace();
      if (!home || !home.getOffsetReferenceSpace || this.eye.distanceToSquared(to) < 1e-4) return;
      xr.setReferenceSpace(home.getOffsetReferenceSpace(new XRRigidTransform({ x: EYE[0] - to.x, y: EYE[1] - to.y, z: EYE[2] - to.z })));
      this.eye.copy(to); this.goal.copy(to); this.trail.length = 0;
    },
    /** Whatever the view is told next, it goes there from where it is now, in so many milliseconds. */
    glide(takes) { if (this.worn || calm()) return; const o = this.el.object3D; this.move = { p: o.position.clone(), q: o.quaternion.clone(), t: 0, takes }; },
    /** Stand before something, so many metres from it on the side of the start and as high as it is, and look at it. */
    face(at, far) {
      if (this.worn) return;
      const x = at[0] - EYE[0], z = at[2] - EYE[2], long = Math.hypot(x, z) || 1, yaw = Math.atan2(x, -z);
      this.stand([x - x / long * far, at[1] - EYE[1], z - z / long * far].map((v) => v / STITCH), true);
      this.look(yaw, 0);
    },
    /** Go inside or outside. `at`: the painting, as whole() of slop-painting tells it, to have in view from outside. */
    go(inside, at, slowly) {
      const o = this.el.object3D;
      this.release();
      if (slowly && !calm() && !this.worn) this.move = { p: o.position.clone(), q: o.quaternion.clone(), t: 0, takes: 900 }; else this.move = null;
      if (inside && !this.inside) { this.zero = null; this.trail.length = 0; }
      this.inside = inside; this.eye.copy(this.goal);
      if (!inside && at) this.frame(at, true);
    },
    frame({ middle, balls }, home) {
      const o = this.orbit, camera = this.el.sceneEl.camera, tall = Math.tan(camera.fov * Math.PI / 360), wide = tall * camera.aspect;
      if (home) { const x = this.eye.x - middle.x, z = this.eye.z - middle.z; o.round = (Math.hypot(x, z) > 0.8 ? Math.atan2(x, z) : 0) + 0.45; o.high = this.lean; o.spin = true; }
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
    /** Go along with what is played of a program: stay so far before it, on the side of the start and as high as it is, and look at it. Call it for every frame; `dt` is how long that takes, in milliseconds. Null: no longer. */
    ride(at, far = 3.6, dt = 16) {
      if (!at || this.worn || this.byTurning || this.move || calm()) { this.going = null; return; }
      const to = this.a.set(...at), goes = this.going ??= this.b.set(0, 0, -1).applyQuaternion(this.el.object3D.quaternion).multiplyScalar(far).add(this.eye).clone(), off = goes.distanceTo(to);
      if (off > 1e-4) goes.lerp(to, Math.min(1 - Math.exp(-dt / 700), dt * 0.006 / off));      // softly after it, and never faster than six metres a second
      const x = goes.x - EYE[0], z = goes.z - EYE[2], out = Math.max(0.01, Math.hypot(x, z)), near = Math.max(0, out - far) / out;
      this.goal.set(EYE[0] + x * near, goes.y, EYE[2] + z * near);
      const way = this.b.copy(goes).sub(this.eye).normalize();
      this.follow(Math.atan2(way.x, -way.z), Math.asin(clamp(way.y, -1, 1)), 1 - Math.exp(-dt / 160));
    },
    /**
     * Look this way, slowly: the view follows the brush while a painting is played. A device that turns the view does so by
     * itself. But with `led` it is also taken along: what is played comes to the middle however the device is held, and
     * whoever turns it looks to the side of that for a moment.
     */
    follow(yaw, pitch, near, led = false) {
      if (this.worn || (this.byTurning && (!led || this.zero === null))) return;
      const round = Math.PI * 2, by = ((yaw - this.want.yaw) % round + round * 1.5) % round - Math.PI, up = clamp(pitch, -HIGHEST, HIGHEST) - this.want.pitch;
      if (this.byTurning) { this.zero += by * near; this.tilt = clamp(this.tilt + up * near, -Math.PI, Math.PI); this.led = clock.now(); return; }
      this.want.yaw += by * near; this.want.pitch += up * near;
    },
  });

  AFRAME.registerComponent("slop-painting", {
    init() {
      this.group = new T.Group(); this.el.setObject3D("mesh", this.group); woollen.push(this.group);
      this.parts = new Map(); this.waiting = []; this.upTo = null; this.crowded = false;      // whether there is light from all the symbols there are (slop-disco)
      this.heard = null; this.since = 0;               // the slice that was heard last, and when. In the dark it shines, and fades (see woolOf in night.js)
      this.past = 0;                                   // slices in the rounds before this one, when it is played over and over
      this.places = null;                              // of a program: when each of its signs is played (tuneOf in tune.js)
      Object.defineProperty(this, "time", { get: () => this.heard + (clock.now() - this.since) / 125 });      // the slice that is being heard, as it goes on between two
    },
    /** What is shown is a program, and these are the times of its signs, or null for a painting. */
    score(places) { if (String(places) === String(this.places)) return; this.places = places; wool.crowd.score(places); },
    /** A sign of the program is played, at this time of its tune. */
    strike(k, t) { wool.crowd.strike(k, this.past + t); },
    /** Show these parts (see partsOf in solid.js) and no others. A part that has not changed is left as it is; the rest are built in the frames that follow. */
    show(parts) {
      const wanted = new Map(parts.map((p) => [`${p.nth} ${p.from}`, p]));
      for (const [id, mesh] of this.parts) if (!wanted.has(id)) { this.drop(mesh); this.parts.delete(id); }
      this.waiting = [];
      for (const [id, part] of wanted) { const mesh = this.parts.get(id); if (!mesh || mesh.userData.key !== part.key) this.waiting.push([id, part]); }
      this.reveal(this.upTo);
    },
    drop(mesh) { this.group.remove(mesh); mesh.geometry.dispose(); this.crowded = false; },
    /** Put what is shown out of sight as it is, to show something else for a while. `false`: take that away, and bring back what was there. */
    aside(on) {
      if (on === !!this.kept) return;
      if (on) { this.kept = [this.parts, this.waiting, this.upTo]; for (const mesh of this.parts.values()) mesh.visible = false; this.parts = new Map(); this.waiting = []; this.upTo = null; }
      else {
        for (const mesh of this.parts.values()) this.drop(mesh);
        [this.parts, this.waiting, this.upTo] = this.kept; this.kept = null;
        for (const mesh of this.parts.values()) { wool.crowd.fill(mesh.userData.crowd); this.clip(mesh); }      // others have had their places in the table
      }
      this.crowded = false;
    },
    build(id, part) {
      const shape = part.build(), mesh = new T.Mesh(knit(shape, { marks: shape.marks, from: part.from }), worn), old = this.parts.get(id);
      wool.crowd.fill(shape.crowd);
      mesh.userData = { key: part.key, from: part.from, to: part.to, marks: shape.marks, crowd: shape.crowd, ball: mesh.geometry.boundingSphere.clone() };
      mesh.geometry.boundingSphere.radius += 0.2;      // a symbol that pulses reaches a little further
      if (old) this.drop(old);
      this.group.add(mesh); this.parts.set(id, mesh); this.crowded = false;
      this.clip(mesh);
    },
    /** Show the painting only up to this slice, as it was when that was heard; null shows all of it. */
    reveal(slice) {
      this.upTo = slice; for (const mesh of this.parts.values()) this.clip(mesh);
      if (slice !== null) this.hear(slice); else if ([...this.parts.values()].some((m) => m.userData.to > this.heard + 4)) this.hear(null);      // broken off: what comes next will not be heard
    },
    /** This slice is being heard now; null: nothing is, and nothing was lately. When it is played over and over: how many times it was before, and how many slices a round has. */
    hear(slice, times = 0, round = 0) { if (slice !== this.heard || times * round !== this.past) { this.heard = slice; this.since = clock.now(); this.past = times * round; wool.dials.lap.value = times ? round : 0; } },
    /** Show nothing of it. */
    empty() { this.upTo = -1; for (const mesh of this.parts.values()) this.clip(mesh); },
    clip(mesh) {
      const { from, to, marks } = mesh.userData, up = this.upTo;
      mesh.visible = up === null || up >= from;
      mesh.geometry.setDrawRange(0, up === null || up >= to - 1 ? Infinity : up < from ? 0 : marks[up - from] * 3);
    },
    tick() {
      wool.dials.now.value = this.heard === null || calm() ? 1e6 : this.time + (this.places ? this.past : 0);
      const until = performance.now() + (this.waiting.length > 40 ? 14 : 7);
      while (this.waiting.length) { const [id, part] = this.waiting.shift(); this.build(id, part); if (performance.now() > until) break; }
    },
    finish() { while (this.waiting.length) this.build(...this.waiting.shift()); },
    /** All of it: its middle, and the balls that hold its parts. Null if there is nothing. */
    whole() {
      this.finish();
      const box = new T.Box3(), balls = [...this.parts.values()].map((m) => m.userData.ball);
      for (const b of balls) box.expandByPoint(b.center);
      return balls.length ? { middle: box.getCenter(new T.Vector3()), balls } : null;
    },
    remove() { this.aside(false); for (const mesh of this.parts.values()) this.drop(mesh); },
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
      const on = !!(this.shown && last && (eye.inside || eye.worn) && !eye.around), down = this.down && !eye.walking;      // nothing is laid while the painter walks
      this.group.visible = on; this.thread.count = 0;
      if (!on) return;
      const dark = wool.dials.night.value > 0.5, colour = this.c.setRGB(...(dark ? NIGHT : PALETTE)[this.ink].map((v) => v / 255), T.SRGBColorSpace);
      this.halo.material.color.setHex(dark ? 0x060914 : 0xfffdf8); this.thread.material.emissive.copy(colour).multiplyScalar(dark ? 0.8 : 0);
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
      const walls = this.walls = new T.Mesh(new T.BoxGeometry(40, 40, 40), new T.MeshBasicMaterial({ map: paper, side: T.BackSide })), group = new T.Group();
      walls.position.set(...EYE);
      // the rug the painter stands on: the star that opens a stroke
      const star = glyphGrid("fn", [2, 5, 3]), shape = new Shape(968, 1452), size = 0.09;
      for (let y = 0; y < 11; y++) for (let x = 0; x < 11; x++) {
        const rim = x % 10 === 0 || y % 10 === 0, i = rim ? 1 : star.cells[y * star.w + x], high = i && !rim ? 0.05 : 0.03, half = size * 0.47, k = shape.corners;
        for (const h of [0, high]) for (const [a, b] of [[-1, 1], [1, 1], [1, -1], [-1, -1]]) shape.corner((x - 5) * size + a * half, h, (y - 5) * size + b * half, i | 9 << 3);
        shape.block(k);
      }
      group.add(walls, this.rug = new T.Mesh(knit(shape.done(), { from: NO_SLICE }), worn)); woollen.push(this.rug);
      this.el.setObject3D("mesh", group);
    },
  });

  AFRAME.registerComponent("slop-night", {
    init() {
      this.on = false; this.much = 0;                  // whether it is to be night, and how far it has fallen
      this.low = 0;                                    // how far the lamps are turned down for the disco. It is then as dark as at night, with or without the sky
      this.lamps = [];                                 // the lamps of the room: [light, how strong by day, how strong at night]
      this.walls = this.glow = this.beams = null; this.things = [];      // the room, and what glows; beams: those of the disco, while it is on
      const { group, dials } = skyOf(T);
      this.sky = group; this.dials = dials; this.wools = wool; this.wear = wear; this.el.setObject3D("mesh", group);
    },
    /** Let night fall, or day come. */
    fall(on, slowly) { this.on = on; if (!slowly || calm()) this.much = on ? 1 : 0; this.set(); },
    set() {
      const m = this.much, dark = this.dark = Math.max(m, this.low), left = 1 - 0.98 * this.low;
      wool.dials.night.value = dark; this.dials.shown.value = m; this.dials.paper.value = left; this.sky.visible = m > 0; this.walls.visible = m === 0;
      this.walls.material.color.setRGB(left, left, left + 0.012 * this.low); this.el.sceneEl.object3D.background.setHex(0xf3efe6).multiplyScalar(left);
      for (const [lamp, day, night] of this.lamps) lamp.intensity = day + (night - day) * dark;
    },
    tick(time, dt) {
      const to = this.on ? 1 : 0;
      if (this.much !== to) { this.much = clamp(this.much + Math.sign(to - this.much) * Math.min(dt, 100) / 900, 0, 1); this.set(); }
      if (this.much && !calm()) this.dials.time.value = time / 1000;
    },
    tock() { this.shine(); },
    /** Lay the light that spills over onto the view, which has just been drawn. In a headset the wool glows, and nothing spills over. */
    shine() {
      const { renderer, camera } = this.el.sceneEl;
      if (!this.dark || renderer.xr.isPresenting) return;
      (this.glow ??= new Glow(T)).draw(renderer, camera, this.things, wool.dials, { beams: this.beams, lit: this.walls.visible ? 0.6 : 1 });      // in the room the walls catch the light, and the air less of it
    },
  });

  AFRAME.registerComponent("slop-disco", {
    init() {
      this.on = false; this.much = 0;                  // whether it is to be on, and how far it is
      this.period = timeOf(null); this.beat = 0;       // slices from one beat to the next, and the time in beats
      this.lights = this.painting = this.night = null;
      this.music = null;                               // what is heard of the music in the room, or of a song that is played (live.js)
    },
    /** Go by the music in the room or of a file, or, with null, by its own time again. */
    listen(music) { this.music = music; if (music) music.beat = this.beat; },
    /** Turn it on or off. */
    turn(on, slowly) {
      if (on !== this.on) wool.dials.since.value = this.beat;
      this.on = on; if (!slowly || calm()) this.much = on ? 1 : 0;
      this.set();
    },
    /** Keep the time of a painting: so many slices from one beat to the next, or null for its own. */
    keep(period) { this.period = timeOf(period); wool.dials.lag.value = 1 / this.period; },
    set() {
      const m = ease(this.much), { beams, pictures } = this.lights;
      wool.dials.disco.value = m; wool.dials.dance.value = calm() ? 0 : m;
      this.night.low = m; this.night.set(); this.night.beams = m > 0 ? beams : null; pictures.visible = m > 0 && this.night.walls.visible;
    },
    /** Give each symbol its light, once all of them are there. */
    gather() { const { painting } = this; if (painting.crowded || painting.waiting.length) return; this.lights.show([...painting.parts.values()].flatMap((m) => m.userData.crowd)); painting.crowded = true; },
    tick(time, dt) {
      const to = this.on ? 1 : 0, { painting } = this;
      if (this.much !== to) { this.much = clamp(this.much + Math.sign(to - this.much) * Math.min(dt, 100) / 900, 0, 1); this.set(); }
      if (!this.much) return;
      this.gather();
      this.lights.dials.upTo.value = painting.upTo ?? 1e6; this.lights.pictures.visible = this.night.walls.visible;
      this.lights.straight(this.el.sceneEl.renderer.xr.isPresenting);      // otherwise they are drawn with the light that spills over (Glow in night.js)
      const { live, tight, swing, tones } = wool.dials, hears = this.music && this.music.frame(clock.now() / 1000, Math.min(dt, 1000) / 1000), near = (takes) => 1 - Math.exp(-Math.min(dt, 100) / takes);
      live.value += ((hears && hears.tones ? 1 : 0) - live.value) * near(300); tight.value += ((hears ? 1 : 0) - tight.value) * near(700); swing.value += ((hears ? hears.swing : 1) - swing.value) * near(120);
      if (hears && hears.tones) tones.value.set(hears.tones); else if (live.value < 0.005) live.value = 0;
      if (!hears && tight.value < 0.005) tight.value = 0;
      if (this.on && !calm() && hears) this.beat = (hears.beat % BAR + BAR) % BAR;
      else if (this.on && !calm()) {
        // The time goes on by itself, and keeps to the sound while there is one.
        this.beat += Math.min(dt, 1000) / 125 / this.period;
        if (painting.heard !== null) { const off = (((painting.past + painting.time) / this.period - this.beat) % BAR + BAR * 1.5) % BAR - BAR / 2; this.beat += Math.abs(off) > 0.5 ? off : off * clamp(dt / 250, 0, 1); }
        this.beat = (this.beat % BAR + BAR) % BAR;
      }
      wool.dials.beat.value = this.beat;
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
 *   tap(ray)        a tap or a click. ray: { from, way, wide }, the line of sight there, and how far beside it still
 *                   counts, as a share of the distance. Returns whether something was taken hold of, true or false, or
 *                   null if the tap meant nothing
 *   deeper()        what the view holds was taken once more, by a mouse that steers or with Enter. Returns whether that
 *                   opened it. If it did not, it is let go
 *   loose()         the view has let go of what it went round
 * Fails if A-Frame cannot be loaded, or, with `cannot` on the error, if the browser has no WebGL.
 */
export async function createStage(box, hand, { frame = () => {}, press = () => {}, undo = () => {}, steered = () => {}, worn = () => {}, tap = () => null, deeper = () => false, loose = () => {} } = {}) {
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
  const lamps = [make(scene, "a-entity", { light: "type: hemisphere; color: #ffffff; groundColor: #cdbfa8; intensity: 1.75" }), make(scene, "a-entity", { light: "type: directional; color: #fff4e0; intensity: 2.1", position: "-3 6 4" })];
  make(scene, "a-entity", { "slop-room": "" });
  make(scene, "a-entity", { "slop-night": "" });
  make(scene, "a-entity", { "slop-painting": "" });
  make(scene, "a-entity", { "slop-disco": "" });
  make(scene, "a-entity", { "slop-needle": "" });
  const ready = new Promise((ok) => scene.addEventListener("renderstart", ok, { once: true }));
  box.prepend(scene);
  await ready;
  const part = (name) => scene.querySelector(`[${name}]`).components[name], eye = part("slop-eye"), painting = part("slop-painting"), needle = part("slop-needle"), room = part("slop-room"), night = part("slop-night"), disco = part("slop-disco");
  const camera = () => scene.camera;
  night.walls = room.walls; night.things = [painting.group, room.rug]; night.lamps = lamps.map((e, i) => { const lamp = e.getObject3D("light"); return [lamp, lamp.intensity, [0.16, 0.3][i]]; });
  disco.night = night; disco.painting = painting; disco.lights = lightsOf(AFRAME.THREE, night.wools.dials, { paper: room.walls.material.map, square: 40 / 60, half: 30 }); scene.object3D.add(disco.lights.beams, disco.lights.pictures);

  // the size of the view. A phone held upright sees more up and down, so that it still sees enough to either side.
  const dense = () => { const many = Math.min(window.devicePixelRatio || 1, 2); scene.renderer.setPixelRatio(many); night.dials.dense.value = many; };
  const high = (w, h) => (w >= h ? 60 : clamp(60 + (h / w - 1) * 22, 60, 80));
  let film = null;                                     // while one is made: whether the stage is to rest when it is done
  const fit = () => { if (film || scene.is("vr-mode")) return; const w = box.clientWidth, h = box.clientHeight; if (!w || !h) return; camera().fov = high(w, h); scene.resize(); };
  dense(); fit();
  // Both kinds of wool are made ready now, so that neither the first stroke nor the first tap on a symbol has to wait for it.
  for (const kind of [night.wools.cut, night.wools.plain]) { room.rug.material = kind; scene.renderer.compile(scene.object3D, camera()); }
  const watch = new ResizeObserver(fit); watch.observe(box);

  // every frame
  AFRAME.components["slop-tick"] || AFRAME.registerComponent("slop-tick", { init() { this.call = () => {}; }, tick() { this.call(clock.now()); } });
  scene.setAttribute("slop-tick", ""); scene.components["slop-tick"].call = (now) => frame(now);

  // ---- the hand: pointers and keys
  let full = false, presses = [], isDown = false, locked = false, letGo = -1e9;
  const pointers = new Map();
  const down = (on) => { if (on === isDown) return; isDown = on; const now = clock.now(); if (on) presses.push([now, Infinity]); else if (presses.length) presses[presses.length - 1][1] = now; if (presses.length > 60) presses = presses.slice(-30); press(on); };
  const perPixel = () => camera().fov * Math.PI / 180 / Math.max(1, box.clientHeight);
  // Two fingers come nearer and go further. A hand is never quite still, so they have to move a little before they are
  // taken to mean it. Of more than two it is the last two: a thumb that holds the tablet may lie on the glass.
  let pinch = null;                                    // how far apart they were a moment ago, in pixels, and whether they mean it
  const apart = () => { const [a, b] = [...pointers.values()].slice(-2); return Math.max(40, Math.hypot(a.x - b.x, a.y - b.y)); };
  // The first finger of a pinch comes down like one that presses the brush. When the second follows at once, it was none.
  const unpress = () => { if (!isDown || clock.now() - presses[presses.length - 1][0] > 400) return; presses.pop(); isDown = false; press(false); };
  hand.addEventListener("pointerdown", (e) => {
    if (e.button) return;
    if (!locked) try { hand.setPointerCapture(e.pointerId); } catch { /* it has gone already */ }
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, went: 0, at: e.timeStamp, spent: false });
    if (pointers.size > 1) { pinch = { was: apart(), meant: false }; unpress(); } else if (full && eye.inside) down(true);
  });
  hand.addEventListener("pointermove", (e) => {
    if (locked) { const k = eye.around ? 0.0035 : perPixel(); if (Math.hypot(e.movementX, e.movementY) < 300) eye.turn(e.movementX * k, -e.movementY * k); return; }      // now and then a browser reports a jump that no hand made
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
    else if (eye.around) eye.turn(dx * 0.006, -dy * 0.006);      // and so is what the view holds on to
    else if (e.pointerType === "mouse") eye.turn(dx * k, -dy * k);
    else if (!(eye.byTurning && api.holding)) eye.turn(-dx * k, dy * k);
  });
  // The line of sight at a place on the screen, or in the middle of the view, and how far beside it a tap still counts.
  const sight = (e, pixels) => {
    const V = AFRAME.THREE.Vector3, r = hand.getBoundingClientRect(), from = camera().getWorldPosition(new V()), to = e ? new V((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2, 0.5) : new V(0, 0, 0.5);
    return { from: from.toArray(), way: to.unproject(camera()).sub(from).normalize().toArray(), wide: Math.tan(pixels * perPixel()) };
  };
  // In the middle of the view, where a mouse that steers points: what is there is taken. What is held there already is opened, if it can be, and otherwise let go.
  const tapAhead = () => { if (!eye.around) return tap(sight(null, 12)); if (deeper()) return true; eye.release(); return false; };
  const twice = () => !!eye.around && clock.now() - eye.around.since < 700;      // the second half of a double tap, which means no more than the first
  const lock = () => { if (locked || !hand.requestPointerLock) return; try { const asked = hand.requestPointerLock(); if (asked && asked.catch) asked.catch(() => {}); } catch { /* not here */ } };
  const up = (e) => {
    const p = pointers.get(e.pointerId), mouse = e.pointerType === "mouse", lone = pointers.size === 1;
    if (!p) return;
    pointers.delete(e.pointerId);
    if (pointers.size > 1) pinch = { was: apart(), meant: false };
    else if (pinch) { for (const left of pointers.values()) left.spent = pinch.meant; pinch = null; }      // the finger that stays a moment longer does not turn the view
    if (!pointers.size) down(false);
    // a tap or a click: brief, and without moving
    if (e.type !== "pointerup" || !full || !lone || p.spent || p.went >= (mouse ? 5 : 14) || e.timeStamp - p.at > (mouse ? 350 : 500) || (locked && api.holding) || twice()) return;
    const took = locked ? tapAhead() : tap(sight(e, mouse ? 8 : 22));
    // A click on a symbol, or beside all of them, also hands the mouse over to the view, which then goes along without a button held. Another one beside them, or Escape, gives it back.
    if (!mouse || !eye.inside || took === false) return;
    if (!locked) lock(); else if (took === null) document.exitPointerLock();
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
  addEventListener("pointerdown", (e) => { if (e.pointerType === "mouse") return; landings.push(clock.now()); if (landings.length > 40) landings.shift(); }, true);
  const onLock = () => { const was = locked; locked = document.pointerLockElement === hand; if (was !== locked) { if (!locked) { letGo = clock.now(); pointers.clear(); pinch = null; down(false); } steered(locked); } };
  document.addEventListener("pointerlockchange", onLock);
  const KEYS = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "+", "=", "-"]);
  const typing = (e) => e.target.closest && e.target.closest("button, input, select, textarea, a, summary, dialog");
  const onKey = (e) => {
    if (!full || e.ctrlKey || e.metaKey || e.altKey || typing(e)) return;
    if (e.type === "keyup" && "+=-_".includes(e.key)) for (const k of ["+", "=", "-"]) eye.keys.delete(k);      // the key has another name if Shift was let go first
    if (KEYS.has(e.key)) { if (e.type === "keydown") eye.keys.add(e.key); else eye.keys.delete(e.key); e.preventDefault(); }
    else if (e.key === " " && eye.inside) { if (!e.repeat) down(e.type === "keydown"); e.preventDefault(); }
    else if (e.key === "Enter") { if (e.type === "keydown" && !e.repeat && !twice()) tapAhead(); e.preventDefault(); }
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

  eye.loose = loose;
  let resting = false;                                 // whether it stands still, because nobody sees it
  const api = {
    scene, eye, painting, needle, version: AFRAME.version,
    /** Go round one thing (see hold in slop-eye), and let go of it. */
    hold(thing) { eye.hold(thing); },
    letGo() { eye.release(); },
    /** Stand before something and look at it. */
    face(at, far = 3) { eye.face(at, far); },
    /** Go along with something (see ride in slop-eye). */
    ride(at, far, dt) { eye.ride(at, far, dt); },
    /** Go through a door and come back (see arrive and backTo in slop-eye): where() says where that is. */
    where() { return eye.where(); },
    arrive(to) { eye.arrive(to); },
    backTo(was, thing) { eye.backTo(was, thing); },
    /** Which way the view looks, in radians to the right of straight ahead; and how far it reaches to the side and up, one metre from the eye, in metres. In a headset nobody can say how far, but this much is seen without turning the head. */
    get heading() { if (!eye.worn) return eye.yaw; const way = camera().getWorldDirection(new AFRAME.THREE.Vector3()); return Math.atan2(way.x, -way.z); },
    get reach() { const high = Math.tan(camera().fov * Math.PI / 360); return eye.worn ? { wide: 0.75, high: 0.6 } : { wide: high * camera().aspect, high }; },
    /** The line of sight straight ahead, as tap is given it: what the trigger of a headset points at. */
    get ahead() { const V = AFRAME.THREE.Vector3; return { from: camera().getWorldPosition(new V()).toArray(), way: camera().getWorldDirection(new V()).toArray(), wide: 0.05 }; },
    /** Whether the rug is there, which lies where the painter begins. */
    set rug(on) { room.rug.visible = on; },
    /** How far from above the view from outside begins, in radians. */
    set lean(high) { eye.lean = high; },
    /** Night, or day. */
    night(on, { slowly = true } = {}) { night.fall(on, slowly); },
    /** The disco, on or off; and the time it keeps, in slices from beat to beat (beatOf in sound.js), or null for its own. */
    disco(on, { slowly = true } = {}) { disco.turn(on, slowly); },
    keepTime(period) { disco.keep(period); },
    /** Let the disco go by music: a LiveMusic, which is given its samples by the clock of performance.now(), in seconds, or a KnownMusic. Null: no longer. */
    listen(music) { disco.listen(music); },
    /** Whether the brush is held down to paint: a finger then does not turn the view as well when the sensors do. */
    holding: false,
    /** Whether the mouse steers the view, or did a moment ago: an Escape was then meant for that. */
    get steers() { return locked || clock.now() - letGo < 400; },
    /** Whether the brush is held down at this moment. */
    get pressed() { return isDown; },
    /** Take the whole window, where the view can be painted in, or sit in the page. */
    open(on) {
      full = on; eye.turning = on;
      eye.stand([0, 0, 0]); eye.yaw = eye.pitch = eye.want.yaw = eye.want.pitch = 0; eye.zero = null;      // one steps in at the start, looking ahead
      if (!on) { eye.keys.clear(); down(false); if (locked) document.exitPointerLock(); }
      fit();
    },
    get inside() { return eye.inside; },
    get wearing() { return eye.worn; },
    view(inside, { slowly = true } = {}) { eye.go(inside, inside ? null : painting.whole() || { middle: new AFRAME.THREE.Vector3(...EYE), balls: [{ center: new AFRAME.THREE.Vector3(...EYE), radius: 4 }] }, slowly); if (inside) return; if (locked) document.exitPointerLock(); down(false); },
    /** How large the painting is, in metres: [across, high, deep]. */
    size() { painting.finish(); const box = new AFRAME.THREE.Box3(); for (const m of painting.parts.values()) { m.geometry.computeBoundingBox(); box.union(m.geometry.boundingBox); } return box.isEmpty() ? [0, 0, 0] : box.getSize(new AFRAME.THREE.Vector3()).toArray(); },
    /** The painting has changed: seen from outside, it is brought into view again, all at once or `slowly`. */
    reframe({ slowly = false } = {}) { const whole = painting.whole(); if (whole && !eye.inside) { if (slowly) eye.glide(2400); eye.frame(whole, false); } },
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
    /** Get ready to paint: nothing is held, and the painter stands where a painting can be made from. */
    steady() { eye.release(); const at = eye.goal.toArray().map((v, q) => (v - EYE[q]) / STITCH); if (at.some((v) => Math.abs(v) > ROAM)) eye.stand(at.map((v) => clamp(v, -ROAM, ROAM)), true); },
    /** For what share of the time between two moments the brush was held down, 0 to 1. */
    downAt(from, to) { let sum = 0; for (const [a, b] of presses) sum += Math.max(0, Math.min(b, to) - Math.max(a, from)); return sum / (to - from); },
    /** Turn the view towards a direction kept in half degrees, a little at a time. `dt`: how many milliseconds have gone by since the last time. `led`: also if it is a device that turns it. */
    follow(kept, dt = 16, { led = false } = {}) { const d = aim(kept); eye.follow(Math.atan2(d[0], -d[2]), Math.asin(clamp(d[1], -1, 1)), 1 - Math.exp(-dt / 270), led); },
    /** The view as it is, drawn again as a picture `long` pixels along its longer side. */
    picture(long = 3200) {
      const r = scene.renderer, most = Math.min(long, r.capabilities.maxTextureSize || 4096), w = box.clientWidth, h = box.clientHeight, k = most / Math.max(w, h);
      const width = Math.round(w * k), height = Math.round(h * k), canvas = document.createElement("canvas"), marks = needle.group.visible, thread = needle.thread.count;
      canvas.width = width; canvas.height = height;
      needle.group.visible = false; needle.thread.count = 0; painting.finish();
      r.setPixelRatio(1); r.setSize(width, height, false); night.dials.dense.value = k; r.render(scene.object3D, camera()); night.shine();
      canvas.getContext("2d").drawImage(r.domElement, 0, 0);
      needle.group.visible = marks; needle.thread.count = thread;
      dense(); fit(); r.render(scene.object3D, camera()); night.shine();
      return new Promise((ok, no) => canvas.toBlob((blob) => (blob ? ok(blob) : no(new Error("no picture"))), "image/png"));
    },
    /** A small picture of the whole painting as it is seen from outside, as a data URL, or "" if there is nothing to see. The view stays as it is. */
    snap(width, height) {
      const r = scene.renderer, cam = camera(), o = eye.el.object3D, whole = painting.whole(), { dials } = night.wools;
      if (!whole || r.xr.isPresenting) return "";
      const seen = [o.position.clone(), o.quaternion.clone(), cam.fov, cam.aspect, eye.orbit, eye.inside], was = [night.much, disco.much, dials.apart.value, dials.now.value, painting.upTo], marks = needle.group.visible, thread = needle.thread.count, canvas = document.createElement("canvas");
      const show = ([much, dance, apart, now, upTo]) => {
        night.much = much; disco.much = dance; if (dance) disco.gather();
        night.set(); disco.set(); dials.apart.value = apart; dials.now.value = now; night.wear(apart ? night.wools.cut : night.wools.plain);
        painting.upTo = upTo; for (const mesh of painting.parts.values()) painting.clip(mesh);
        disco.lights.dials.upTo.value = upTo ?? 1e6; disco.lights.pictures.visible = dance > 0 && room.walls.visible; disco.lights.straight(false);
      };
      canvas.width = width; canvas.height = height;
      eye.orbit = { ...eye.orbit, middle: eye.orbit.middle.clone() }; eye.inside = false; cam.fov = 52; cam.aspect = width / height; cam.updateProjectionMatrix();
      needle.group.visible = false; needle.thread.count = 0;
      show([night.on ? 1 : 0, disco.on ? 1 : 0, 0, 1e6, null]);
      eye.frame(whole, true); eye.orbit.far *= 0.92; eye.outside(o.position, o.quaternion);
      r.setPixelRatio(1); r.setSize(width * 2, height * 2, false); night.dials.dense.value = 1; r.render(scene.object3D, cam); night.shine();      // twice as large as it will be: made smaller again it is smoother
      const g = canvas.getContext("2d"); g.imageSmoothingQuality = "high"; g.drawImage(r.domElement, 0, 0, width, height);
      [cam.fov, cam.aspect, eye.orbit, eye.inside] = seen.slice(2); o.position.copy(seen[0]); o.quaternion.copy(seen[1]); cam.updateProjectionMatrix();
      show(was); needle.group.visible = marks; needle.thread.count = thread;
      dense(); fit(); r.render(scene.object3D, cam); night.shine();
      return canvas.toDataURL("image/jpeg", 0.8);
    },
    /**
     * Get ready for a film (film.js): from now on the stage is drawn by hand, a picture at a time, in this size, and time
     * stands still in between (clock.js). From inside it is seen from the start, from outside the way it is seen now. Returns:
     *   step(ms, seen)   let so many milliseconds go by, and draw the picture, unless it is not to be seen
     *   canvas           where it is drawn. It has to be taken from there at once
     *   lead(slices)     how long it is until the first sound, for the beat of the disco
     *   go()             that sound begins: until then nothing turns that is seen from outside
     *   end()            everything is as it was before
     */
    filming({ width, height, inside }) {
      const r = scene.renderer, cam = camera(), o = eye.el.object3D, at = clock.now(), beat = disco.beat, whole = painting.whole(), home = eye.inside;
      eye.release();
      const kept = ["yaw", "pitch", "inside", "turning", "zero", "move", "going", "handled", "orbit", "trail"], was = kept.map((k) => eye[k]), stood = [eye.want, eye.eye.clone(), eye.goal.clone(), o.position.clone(), o.quaternion.clone()], marks = needle.shown;
      let gone = 0;
      film = { rests: resting }; scene.renderer.setAnimationLoop(null); clock.hold(at); box.classList.add("filming");
      needle.shown = false; night.fall(night.on, false); disco.turn(disco.on, false);
      eye.turning = false; eye.move = eye.going = null; eye.trail = []; eye.handled = -1e9;
      eye.stand([0, 0, 0]); eye.yaw = eye.pitch = 0; eye.want = { yaw: 0, pitch: 0 }; eye.orbit = { ...eye.orbit, middle: eye.orbit.middle.clone() }; eye.inside = inside;
      let near = 1;                                    // against how far off it is when all of it is in view: somebody may have come nearer
      if (whole && !inside && !home) { near = eye.orbit.far; eye.frame(whole, false); near = clamp(near / eye.orbit.far, 0.2, 3); }
      cam.aspect = width / height; cam.fov = high(width, height);
      if (whole && !inside) { eye.frame(whole, home); eye.orbit.far *= near; }
      const spins = eye.orbit.spin;
      eye.orbit.spin = false;
      return {
        canvas: r.domElement,
        go() { eye.orbit.spin = spins; },
        lead(slices) { disco.beat = (BAR - slices / disco.period % BAR) % BAR; },
        step(ms, seen = true) {
          gone += ms; clock.hold(at + gone);
          if (r.domElement.width !== width || r.domElement.height !== height || cam.aspect !== width / height) {      // at the first picture, and if the window has changed meanwhile
            r.setPixelRatio(1); r.setSize(width, height, false); night.dials.dense.value = Math.min(width, height) / 720; cam.aspect = width / height; cam.fov = high(width, height); cam.updateProjectionMatrix();
          }
          scene.tick(scene.time + gone, ms);
          if (!seen) return;
          if (r.getContext().isContextLost()) throw new Error("the browser has taken the 3D away");      // it does so with pages that were put aside for a while, and what is drawn then is empty
          r.render(scene.object3D, cam); scene.tock(scene.time + gone, ms, cam);
        },
        end() {
          const { rests } = film;
          film = null; clock.hold(null); box.classList.remove("filming");
          kept.forEach((k, i) => { eye[k] = was[i]; }); eye.want = stood[0]; eye.eye.copy(stood[1]); eye.goal.copy(stood[2]); o.position.copy(stood[3]); o.quaternion.copy(stood[4]);
          needle.shown = marks; disco.beat = beat; painting.hear(null);
          dense(); fit(); r.render(scene.object3D, cam); night.shine(); api.rest(rests);
        },
      };
    },
    /** When the view was last turned or moved by hand. */
    get handled() { return eye.handled; },
    /** Stop drawing while nobody sees it, and start again. */
    rest(on) { resting = on; if (film) { film.rests = on; return; } if (scene.is("vr-mode")) return; scene.renderer.setAnimationLoop(on ? null : scene.render); },
  };
  return api;
}
