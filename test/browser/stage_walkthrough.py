"""Paint in 3D in a real browser and check what comes of it.

The microphone, the turning tablet and the headset are stand-ins: a made-up tune, angles worked out from the web's own
definition of them, and the WebXR emulator iwer (npm ci installs it). A-Frame is loaded from the network, as on the page.
Needs Python with playwright, Node, and Chrome or Chromium. Run from the repository root:

    python3 test/browser/stage_walkthrough.py

Set CHROME to the browser's path if playwright does not find one. Screenshots go to out/. Without a graphics card the
3D is worked out by the processor, which is slow, so the windows here are small.
"""
import base64
import functools
import http.server
import json
import math
import os
import pathlib
import re
import struct
import sys
import tempfile
import threading
import time
import wave

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parents[2]
OUT = ROOT / "out"
OUT.mkdir(exist_ok=True)
fails = []


def check(ok, what, got=None):
    if not ok:
        fails.append(what)
        print("FAIL", what, "" if got is None else f"\n   got {got!r}")


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(ROOT / "site")))
threading.Thread(target=server.serve_forever, daemon=True).start()
URL = f"http://127.0.0.1:{server.server_address[1]}/index.html"
WORK = pathlib.Path(tempfile.mkdtemp(prefix="stage-"))

# ---- a tune: a second of silence, eight notes of half a second with a quarter between them, and silence after
RATE, TUNE = 48000, (57, 60, 64, 67, 69, 64, 60, 57)
def tone(midi, secs):
    hz, n = 440 * 2 ** ((midi - 69) / 12), int(secs * RATE)
    return [0.45 * min(1, i / 400, (n - i) / 400) * (math.sin(2 * math.pi * hz * i / RATE) + 0.4 * math.sin(4 * math.pi * hz * i / RATE)) for i in range(n)]
samples = [0.0] * RATE
for midi in TUNE:
    samples += tone(midi, 0.5) + [0.0] * (RATE // 4)
samples += [0.0] * RATE * 3
SONG = WORK / "eight-notes.wav"
with wave.open(str(SONG), "wb") as out:
    out.setparams((1, 2, RATE, 0, "NONE", ""))
    out.writeframes(b"".join(struct.pack("<h", int(v * 32767)) for v in samples))


# ---- a tablet: the angles it would report, from R = Z(alpha) X(beta) Y(gamma) as the web defines them
def angles(heading, pitch, screen, roll=0):
    """For a device whose back points `heading` degrees to the right of north and `pitch` up, while the page is shown turned by `screen` degrees."""
    h, p, t = (math.radians(v) for v in (heading, pitch + 0.01, screen + roll + 0.01))      # exactly upright, the three angles have no single answer
    f = (math.sin(h) * math.cos(p), math.cos(h) * math.cos(p), math.sin(p)); u = (-math.sin(h) * math.sin(p), -math.cos(h) * math.sin(p), math.cos(p))
    r = (f[1] * u[2] - f[2] * u[1], f[2] * u[0] - f[0] * u[2], f[0] * u[1] - f[1] * u[0])
    x = [r[i] * math.cos(t) + u[i] * math.sin(t) for i in range(3)]; y = [-r[i] * math.sin(t) + u[i] * math.cos(t) for i in range(3)]; z = [-v for v in f]
    if z[2] > 0:
        a, b, g = math.atan2(-y[0], y[1]), math.asin(max(-1, min(1, y[2]))), math.atan2(-x[2], z[2])
    else:
        a, b, g = math.atan2(y[0], -y[1]), -math.asin(max(-1, min(1, y[2]))), math.atan2(x[2], -z[2])
        b += math.pi if b < 0 else -math.pi
    a, b, g = math.degrees(a) % 360, math.degrees(b), math.degrees(g)
    return {"alpha": a if a < 360 else 0, "beta": b - 360 if b >= 180 else b, "gamma": min(g, 89.9999)}


class Tablet:
    def __init__(self, context, page, width, height, screen):
        self.cdp, self.screen = context.new_cdp_session(page), screen
        kind = {0: "portraitPrimary", 90: "landscapePrimary", 270: "landscapeSecondary"}[screen]
        self.cdp.send("Emulation.setDeviceMetricsOverride", {"width": width, "height": height, "deviceScaleFactor": 1, "mobile": True, "screenOrientation": {"type": kind, "angle": screen}})

    def turn(self, heading, pitch=0, roll=0):
        self.cdp.send("DeviceOrientation.setDeviceOrientationOverride", angles(heading, pitch, self.screen, roll))

    def fingers(self, kind, *points):
        """Fingers come down, move or are lifted: [(which, x, y), ...]. touchEnd lifts the ones it names, or all."""
        self.cdp.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": [{"x": x, "y": y, "id": n} for n, x, y in points]})

    def pinch(self, start, end, at=(190, 260), rest=()):
        """Two fingers come down one after the other, `start` pixels apart, move until they are `end` apart, and are lifted. `rest`: fingers that lie on the glass meanwhile."""
        pair = lambda d: (*rest, (1, at[0] - d / 2, at[1]), (2, at[0] + d / 2, at[1]))
        self.fingers("touchStart", *pair(start)[:-1]); time.sleep(0.04); self.fingers("touchStart", *pair(start))
        for n in range(1, 13):
            self.fingers("touchMove", *pair(start + (end - start) * n / 12)); time.sleep(0.016)
        first, second = pair(end)[-2:]; self.fingers("touchEnd", second); time.sleep(0.02)
        slipped = (1, first[1] - 12, first[2] + 9); self.fingers("touchMove", *rest, slipped); self.fingers("touchEnd", slipped)      # the last finger slips a little as it is lifted


EYE = "document.querySelector('[slop-eye]').components['slop-eye']"
PAINTING = "document.querySelector('[slop-painting]').components['slop-painting']"
VIEW = f"""() => {{ const e = {EYE}, T = AFRAME.THREE, v = new T.Vector3(); e.el.sceneEl.camera.getWorldDirection(v); const q = e.el.object3D.quaternion, right = new T.Vector3(1, 0, 0).applyQuaternion(q), up = new T.Vector3(0, 1, 0).applyQuaternion(q);
  return [Math.atan2(v.x, -v.z) * 180 / Math.PI, Math.asin(v.y) * 180 / Math.PI, Math.atan2(right.y, up.y) * 180 / Math.PI]; }}"""      # to the right, up, and how far the picture is tilted""
PLACE = f"() => {{ const e = {EYE}, v = new AFRAME.THREE.Vector3(); e.el.sceneEl.camera.getWorldPosition(v); return [v.x, v.y - 1.6, v.z]; }}"      # where the view is seen from: so far to the right of the start, above it and behind it
SHAPES = f"() => {{ const p = {PAINTING}; p.finish(); return [...p.parts.entries()].map(([id, m]) => id + ' ' + m.userData.key).sort().join('|'); }}"
READ = """async (text) => { const { unpackPainting } = await import('./painting.js'), { strokesOf } = await import('./brush.js'); const p = unpackPainting(text); if (!p) return null;
  return { notes: p.slices.map((s) => (s.kind === 'note' ? s.note : s.kind === 'noise' ? 'x' : '.')), yaw: p.eyes.map((e) => e[0] / 2), pitch: p.eyes.map((e) => e[1] / 2), strokes: strokesOf(p).map((s) => [s.from, s.to]), looks: strokesOf(p).map((s) => s.look), stands: strokesOf(p).map((s) => s.stand.map((v) => v / 20)) }; }"""
# a small painting made on the page: G4 held, C4 held and E4, from the left to the right; and where its symbols are on the screen
FIVE = """async (how) => { const { packPainting } = await import('./painting.js'); const slices = [67, 67, 67, 60, 60, 64].map((note, index) => ({ kind: 'note', note, hz: 440 * 2 ** ((note - 69) / 12), db: -20, bright: 1, index }));
  return packPainting({ slices, eyes: slices.map((_, k) => [(690 + k * 14) % 720, 0]), looks: slices.map(() => 2) }, how); }"""
WHERE = f"""async (text) => {{ const {{ unpackPainting }} = await import('./painting.js'), {{ strokesOf }} = await import('./brush.js'), {{ symbolsOf }} = await import('./solid.js'), {{ levelsOf }} = await import('./sound.js');
  const p = unpackPainting(text), levels = levelsOf(p.slices), camera = {EYE}.el.sceneEl.camera, r = document.getElementById('stage-hand').getBoundingClientRect();
  return Object.fromEntries(strokesOf(p).flatMap((s) => symbolsOf(s, levels)).map((o) => {{ const v = new AFRAME.THREE.Vector3(...o.at).project(camera); return [o.kind + ' ' + o.slice, [r.left + (v.x + 1) / 2 * r.width, r.top + (1 - v.y) / 2 * r.height]]; }})); }}"""
HELD = f"() => {{ const e = {EYE}, a = e.around, v = new AFRAME.THREE.Vector3(); e.el.sceneEl.camera.getWorldPosition(v); return a && {{ slice: a.slice, off: Math.hypot(...a.at.clone().project(e.el.sceneEl.camera).toArray().slice(0, 2)), far: v.distanceTo(a.at), size: a.size }}; }}"      # what the view goes round: which slice, how far from the middle of the view, from how far away
# the disco: a steady tune in stitches, a loud note every half second; and drawing the stage as it is at any beat, to compare one moment with another
STEADY = """async () => { const { packPainting } = await import('./painting.js'); const slices = Array.from({ length: 56 }, (_, k) => (k % 4 === 3 ? { kind: 'quiet', index: k } : { kind: 'note', note: [64, 60, 67, 64][(k >> 2) % 4], hz: 440 * 2 ** (([64, 60, 67, 64][(k >> 2) % 4] - 69) / 12), db: -8, bright: 0, index: k }));
  return packPainting({ slices, eyes: slices.map((_, k) => [(720 + k * 9 - 20) % 720, 0]), looks: slices.map(() => 1) }, { disco: true }); }"""
DISCO, DARK = "document.querySelector('[slop-disco]').components['slop-disco']", "document.querySelector('[slop-night]').components['slop-night']"
SEE = f"""() => {{ const seen = {{}}; window.see = (name, beat, {{ beams = true, pictures = true }} = {{}}) => {{
    const d = {DISCO}, n = {DARK}, s = n.el.sceneEl, r = s.renderer, gl = r.getContext(), had = n.beams, shown = d.lights.pictures.visible, w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
    d.lights.dials.beat.value = beat; if (!beams) n.beams = null; if (!pictures) d.lights.pictures.visible = false;
    r.render(s.object3D, s.camera); n.shine(); seen[name] = {{ px: new Uint8Array(w * h * 4), w, h }}; gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, seen[name].px);
    n.beams = had; d.lights.pictures.visible = shown; }};
  window.apart = (a, b) => {{ const p = seen[a].px, q = seen[b].px; let n = 0; for (let k = 0; k < p.length; k += 4) if (Math.abs(p[k] - q[k]) + Math.abs(p[k + 1] - q[k + 1]) + Math.abs(p[k + 2] - q[k + 2]) > 45) n++; return n * 400 / p.length; }};      // how many hundredths of the view differ
  window.bright = (name) => {{ const p = seen[name].px; let sum = 0; for (let k = 0; k < p.length; k += 4) sum += Math.max(p[k], p[k + 1], p[k + 2]); return sum * 4 / p.length; }};
  window.outline = (name) => {{ const {{ px, w, h }} = seen[name]; let n = 0, x0 = w, x1 = 0, y0 = h, y1 = 0; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {{ const k = (y * w + x) * 4; if (Math.hypot(x - w / 2, y - h / 2) > h * 0.42 || Math.max(px[k], px[k + 1], px[k + 2]) < 190) continue; n++; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }} return {{ many: n, box: (x1 - x0) * (y1 - y0) / n }}; }}; }}"""      # of the bright thing in the middle: how many points it has, and how large the box around it is for that
# a program on the stage: where its signs are on the screen, and which of them was played last, and when
SIGNS = """() => { const camera = %s.el.sceneEl.camera, r = document.getElementById('stage-hand').getBoundingClientRect(), v = new AFRAME.THREE.Vector3(), c = camera.getWorldPosition(new AFRAME.THREE.Vector3());
  return [...%s.parts.values()].flatMap((m) => m.userData.crowd).sort((a, b) => a.slice - b.slice).map((o) => { v.set(...o.at); const far = v.distanceTo(c); v.project(camera); return { slice: o.slice, kind: o.kind, x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height, far, ahead: v.z < 1 && Math.abs(v.x) < 1 && Math.abs(v.y) < 1 }; }); }""" % (EYE, PAINTING)
SIGN = f"""() => {{ const {{ struck }} = {DISCO}.lights.dials, times = struck.value.image.data, p = {PAINTING}; let k = -1, last = -1e5; for (let i = 0; i * 2 < times.length; i++) if (times[i * 2] > last) {{ last = times[i * 2]; k = i; }} return {{ k, last, heard: p.heard, past: p.past, first: times[k * 2 + 1] }}; }}"""      # which sign was played last, and when
FIRST = "window.navigator.share = undefined;"                   # so that Share link copies the link, on every kind of browser
MAKER = FIRST + "try { if (localStorage.getItem('see-your-slop:on-stage:v1') === null) localStorage.setItem('see-your-slop:on-stage:v1', ''); } catch { }"      # someone who has been here before, and left the stage empty: otherwise the example would be on it
# what the stage looks like: day or night, the disco and how far it is on, how many parts are there; and the painting as it is played
LOOK = f"() => [document.querySelector('input[name=sky]:checked').value, document.getElementById('st-disco').getAttribute('aria-pressed') === 'true', {DISCO}.much, {PAINTING}.parts.size]"
HEARS = f"() => {{ const p = {PAINTING}; return [p.heard, p.past, p.upTo]; }}"
PLAYS = "(word) => document.getElementById('st-play').textContent === word"
# a microphone that is made here: the page's own thump() and sing() are heard by it
MIC = """navigator.mediaDevices.getUserMedia = async () => { const c = new AudioContext(), out = c.createMediaStreamDestination(), play = (secs, f) => { const n = Math.round(secs * c.sampleRate), b = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0), s = c.createBufferSource(); for (let i = 0; i < n; i++) d[i] = f(i / c.sampleRate, i / n); s.buffer = b; s.connect(out); s.start(); };
  window.thump = () => play(0.07, (t) => (Math.random() * 2 - 1) * 0.6 * Math.exp(-t / 0.03)); window.sing = () => play(0.6, (t, u) => 0.4 * Math.min(1, u * 20, (1 - u) * 20) * (Math.sin(2 * Math.PI * 220 * t) + 0.4 * Math.sin(4 * Math.PI * 220 * t))); await c.resume(); return out.stream; };"""
# and one in a room with a small band: a drum on every beat, 116 a minute, and an A minor chord that sounds on and on
BAND = """navigator.mediaDevices.getUserMedia = async () => { const c = new AudioContext(), out = c.createMediaStreamDestination(), R = c.sampleRate, beat = 60 / 116, n = Math.round(R * beat * 8), b = c.createBuffer(1, n, R), d = b.getChannelData(0), s = c.createBufferSource();
  for (let k = 0; k < 8; k++) { const a = Math.round(k * beat * R); let p = 0; for (let i = 0; i < 0.2 * R; i++) { const t = i / R; p += 2 * Math.PI * (50 + 130 * Math.exp(-t / 0.025)) / R; d[(a + i) % n] += 0.5 * Math.sin(p) * Math.exp(-t / 0.07); } if (k % 4 === 0) for (const m of [57, 60, 64]) for (let i = 0; i < beat * 3.9 * R; i++) { const t = i / R, f = 440 * 2 ** ((m - 69) / 12); d[(a + i) % n] += 0.09 * (Math.sin(6.28318 * f * t) + 0.4 * Math.sin(12.56637 * f * t)) * Math.exp(-t / 1.6) * Math.min(1, t / 0.01); } }
  s.buffer = b; s.loop = true; s.connect(out); await c.resume(); s.start(); window.band = { began: performance.now(), stream: out.stream }; return out.stream; };"""
stats = lambda page: page.evaluate("[...document.querySelectorAll('#stats li')].map((li) => li.textContent)")
words = lambda page: page.evaluate("document.getElementById('stage-say').hidden ? '' : document.getElementById('stage-say').textContent")


def ready(page):
    page.wait_for_selector("#stage-view a-scene canvas", timeout=30000)
    page.wait_for_function("() => document.getElementById('stage-say').textContent !== 'Loading the 3D stage.'", timeout=15000)


def painted(page, button="#st-share"):
    """What was painted, read back from the link that Share link copies."""
    if not page.is_visible(button):
        page.click("#st-more")
    page.click(button)
    page.wait_for_timeout(350)
    link = page.evaluate("navigator.clipboard.readText()")
    return link, page.evaluate(READ, link.split("#painting=")[1]) if "#painting=" in link else None


def runs(notes):
    """The notes in a row, each once."""
    return [n for i, n in enumerate(notes) if n != "." and (i == 0 or notes[i - 1] != n)]


with sync_playwright() as pw:
    chrome = os.environ.get("CHROME") or next((p for p in ["/opt/pw-browsers/chromium", "/usr/bin/google-chrome", "/usr/bin/chromium"] if os.path.isfile(p)), None)
    where = {"executable_path": chrome} if chrome else {}
    drawn = ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
    browser = pw.chromium.launch(**where, args=drawn + ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", f"--use-file-for-fake-audio-capture={SONG}%noloop"])
    ALLOWED = ["microphone", "clipboard-read", "clipboard-write", "accelerometer", "gyroscope", "magnetometer"]
    errors = []

    def new(width, height, touch=False, script=MAKER, permissions=ALLOWED, watched=True, **more):
        context = browser.new_context(viewport={"width": width, "height": height}, has_touch=touch, is_mobile=touch, permissions=permissions, accept_downloads=True, **more)
        context.add_init_script(script)
        page = context.new_page()
        if watched:
            page.on("pageerror", lambda e: errors.append("uncaught: " + (e.stack or str(e))[:500]))
            page.on("console", lambda m: m.type == "error" and errors.append("console: " + m.text[:300]))
        return context, page

    # ---- a phone: Sound to draw opens in 3D
    context, phone = new(390, 700, touch=True, script=FIRST)
    phone.goto(URL + "#sound"); ready(phone)
    first = phone.evaluate("""async () => { const { AFRAME: wanted } = await import('./stage.js'); return { version: AFRAME.version === wanted, say: document.getElementById('stage-say').textContent, open: document.getElementById('stage-open').textContent,
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth, colours: [...document.querySelectorAll('meta[name=theme-color]')].map((m) => m.content), hidden: ['pattern', 'opt-all', 'mic-start', 'sound-hint-flat', 'st-headset'].every((id) => document.getElementById(id).getClientRects().length === 0),
      guide: !document.getElementById('legend-solid').hidden && !document.getElementById('legend-sound').hidden, example: document.getElementById('stage-example').textContent, strip: document.getElementById('kept').hidden }; }""")
    check(first == {"version": True, "say": "An example. What you paint takes its place.", "open": "Paint in 3D", "overflow": 0, "colours": ["#f8f6f1", "#1c1a1b"], "hidden": True, "guide": True, "example": "Play the example", "strip": True}, "a sound is drawn in 3D unless Flat is chosen, and the example is there until something is painted", first)

    phone.set_viewport_size({"width": 320, "height": 560}); phone.wait_for_timeout(200)
    check(phone.evaluate("document.documentElement.scrollWidth") == 320, "the page fits the narrowest phone", phone.evaluate("document.documentElement.scrollWidth"))
    # on its side, More has room for everything
    phone.set_viewport_size({"width": 780, "height": 360}); phone.click("#stage-open"); phone.wait_for_function(f"() => {EYE}.inside && !{EYE}.move", timeout=15000); phone.click("#st-more")
    phone.click("label[for='solid-stitches']"); check(phone.is_visible("#st-thread-tick"), "the black thread: stitches have one, so the switch for it is there")
    cut = phone.evaluate("() => { const over = (e) => { const r = e.getBoundingClientRect(); return !r.width || r.left < 0 || r.right > innerWidth || r.top < 56 || r.bottom > innerHeight; }, set = document.getElementById('st-set'); return [[...document.querySelectorAll('#st-main > button:not([hidden]), #st-set > .row')].filter(over).map((e) => e.id || e.textContent.trim().slice(0, 20)), set.scrollHeight - set.clientHeight]; }")
    check(cut == [[], 0], "a phone on its side: More shows all of the controls", cut)

    # ---- a tablet that is turned: the view goes where it points, whichever way it is held
    phone.close(); context.close()
    for name, width, height, screen in [("upright", 380, 520, 0), ("on its left side", 520, 380, 90), ("on its right side", 520, 380, 270)]:
        context, page = new(width, height, touch=True)
        tablet = Tablet(context, page, width, height, screen); tablet.turn(200)
        page.goto(URL + "#sound"); ready(page)
        page.click("#stage-open")
        page.wait_for_function(f"() => {EYE}.byTurning && !{EYE}.move", timeout=15000); page.wait_for_timeout(300)
        check(words(page) == "Turn to look around. Pinch to go forward or back. Then start painting.", f"tablet {name}: it says how to look around and to move", words(page))
        for turned, pitch, roll in [(0, 0, 0), (75, 0, 0), (-40, 35, 0), (160, -30, 0), (20, 10, 15)]:
            tablet.turn(200 + turned, pitch, roll); page.wait_for_timeout(700)
            yaw, up, tilt = page.evaluate(VIEW)
            check(abs((yaw - turned + 540) % 360 - 180) < 1.5 and abs(up - pitch) < 1.5 and abs(tilt - roll) < 1.5, f"tablet {name}: turned {turned} to the right, {pitch} up and tilted {roll}, the view goes along", [yaw, up, tilt])
        if screen == 0:
            # two fingers: forward and back, the way the view points
            tablet.turn(230, 20); page.wait_for_timeout(700); view = page.evaluate(VIEW)
            away = lambda: (page.wait_for_timeout(600), page.evaluate(PLACE))[1]
            ahead = lambda v: v[0] * math.sin(math.radians(30)) * math.cos(math.radians(20)) + v[1] * math.sin(math.radians(20)) - v[2] * math.cos(math.radians(30)) * math.cos(math.radians(20))
            tablet.pinch(100, 220); there = away(); after = page.evaluate(VIEW)
            check(abs(ahead(there) - 1.95) < 0.12 and math.hypot(*there) - ahead(there) < 0.03, "two fingers: twice as far apart, they take the painter two metres forward, the way the view points", there)
            check(max(abs(a - b) for a, b in zip(view, after)) < 0.6, "two fingers: they do not turn the view, nor does the one that is lifted last", [view, after])
            tablet.pinch(220, 100); back = away()
            check(math.hypot(*back) < 0.35, "two fingers: brought together again, they take the painter back", back)
            tablet.fingers("touchStart", (1, 100, 260)); tablet.fingers("touchStart", (1, 100, 260), (2, 200, 260)); [(tablet.fingers("touchMove", (1, 100 + 8 * n, 260 - 5 * n), (2, 200 + 8 * n, 260 - 5 * n)), time.sleep(0.016)) for n in range(12)]; tablet.fingers("touchEnd"); same = away()
            check(max(abs(a - b) for a, b in zip(back, same)) < 0.02, "two fingers: moved side by side they change nothing", [back, same])
            tablet.fingers("touchStart", (7, 6, 400)); tablet.pinch(100, 220, rest=((7, 6, 400),)); tablet.fingers("touchEnd", (7, 6, 400)); held = away()
            check(abs(ahead(held) - ahead(same) - 1.95) < 0.12, "two fingers: a thumb that lies on the glass does not disturb them", [same, held])
            for _ in range(3):
                tablet.pinch(360, 45)
            edge = away()
            check(abs(max(abs(v) for v in edge) - 12.75) < 0.01, "two fingers: the painter stays in the room", edge)
            # paint, walk, and go on painting: the sound goes on, the brush is up on the way
            page.click("#stage-close"); page.wait_for_timeout(300); tablet.turn(200); page.click("#stage-open"); page.wait_for_function(f"() => {EYE}.byTurning && {EYE}.inside && !{EYE}.move", timeout=15000)
            check(math.hypot(*page.evaluate(PLACE)) < 0.01, "stepping in again begins at the start", page.evaluate(PLACE))
            page.click("#st-go"); page.wait_for_function("() => document.getElementById('stage-say').textContent.startsWith('Listening')", timeout=15000); began = time.time()
            while time.time() - began < 3.1:
                tablet.turn(200 + 9 * (time.time() - began)); time.sleep(0.02)
            tablet.pinch(80, 320); walked = time.time() - began
            while time.time() - began < 7.6:
                tablet.turn(200 + 9 * (time.time() - began)); time.sleep(0.02)
            needle = page.evaluate(f"() => {{ const v = document.querySelector('[slop-needle]').components['slop-needle'].group.position.clone().project({EYE}.el.sceneEl.camera); return [v.x, v.y]; }}")
            check(max(abs(v) for v in needle) < 0.02, "the needle stays in the middle of the view wherever the painter is", needle)
            page.click("#st-go"); page.wait_for_timeout(500); place = page.evaluate(PLACE)
            link, got = painted(page)
            check(got and len(got["strokes"]) == 2 and got["stands"][0] == [0, 0, 0] and max(abs(a - b) for a, b in zip(got["stands"][1], place)) < 0.03 and math.hypot(*place) > 3, "whoever walks while painting: the stroke ends, and the next one is painted from the new place", got and [got["strokes"], got["stands"], place])
            check(got and runs(got["notes"])[:3] == list(TUNE[:3]) and runs(got["notes"])[-3:] == list(TUNE[-3:]), "whoever walks while painting: what is heard before and after is painted", got and got["notes"])
            FROM = f"(stands) => {{ const p = {PAINTING}; p.finish(); return stands.map((s, n) => [...p.parts.entries()].filter(([id]) => id.startsWith(n + ' ')).map(([, m]) => {{ const c = m.geometry.boundingSphere.center; return Math.hypot(c.x - s[0], c.y - 1.6 - s[1], c.z - s[2]); }})); }}"
            far = page.evaluate(FROM, got["stands"]) if got else []
            check(far and all(3.8 < d < 6 for one in far for d in one), "whoever walks while painting: each stroke lies around the place it was painted from", far)
            here = page.evaluate(SHAPES); shared, friend = new(400, 360); friend.goto(link); ready(friend); friend.wait_for_timeout(300)
            check(friend.evaluate(SHAPES) == here and here.count(" from ") >= 1, "a painting made from two places: its link opens the same painting", here)
            shared.close()
            # played again, the view goes where each stroke was painted from
            page.click("#st-more") if not page.is_visible("#st-play") else None
            page.click("#st-play"); page.wait_for_timeout(1500); first = page.evaluate(PLACE)
            page.wait_for_function(f"(at) => {PAINTING}.upTo > at", arg=got["strokes"][1][0] + 1, timeout=15000); page.wait_for_timeout(300); then = page.evaluate(PLACE)
            check(math.hypot(*first) < 0.05 and max(abs(a - b) for a, b in zip(then, got["stands"][1])) < 0.05, "Play: the view stands where each stroke was painted from", [first, then])
            page.wait_for_function("() => document.getElementById('st-play').textContent === 'Play'", timeout=15000)
            # the first finger of a pinch does not press the brush
            page.click("#st-more") if not page.is_visible("label[for='brush-press']") else None
            page.click("label[for='brush-press']"); page.click("#st-more"); page.click("#st-go"); page.wait_for_function("() => document.getElementById('stage-say').textContent.startsWith('Hold a finger down to paint.')", timeout=15000)
            page.wait_for_timeout(1700); tablet.pinch(80, 200); tablet.pinch(200, 80); page.wait_for_timeout(500); page.click("#st-go"); page.wait_for_timeout(300); _, still = painted(page)
            check(still and still["strokes"] == got["strokes"], "Press to paint: a pinch does not paint", still and still["strokes"])
        if screen == 270:
            # painting by ear while it turns steadily, 22 degrees a second
            tablet.turn(200); page.wait_for_timeout(500)
            page.click("#st-go")
            page.wait_for_function("() => document.getElementById('stage-say').textContent.startsWith('Listening')", timeout=15000)
            began = time.time()
            while time.time() - began < 8.4:
                t = time.time() - began
                tablet.turn(200 + 22 * t, 14 * math.sin(t * 1.3)); time.sleep(0.02)
            check(page.inner_text("#st-go") == "Stop" and not page.is_visible("#st-play") and words(page) == "", "painting: Stop takes the place of Start, and the words make way for the view", [page.inner_text("#st-go"), words(page)])
            page.screenshot(path=str(OUT / "stage-painting.png"))
            page.click("#st-go"); page.wait_for_timeout(500)
            link, got = painted(page)
            check(got and runs(got["notes"]) == list(TUNE) and len(got["strokes"]) == 1, "painting by ear: every note of the tune is in the painting, in one stroke", got and got["notes"])
            steps = [(b - a + 540) % 360 - 180 for a, b in zip(got["yaw"], got["yaw"][1:])]
            check(abs(sum(steps) / len(steps) - 2.75) < 0.35 and min(steps) > -2, "painting by ear: each sound lies where the tablet pointed when it was heard", [round(s, 1) for s in steps])
            check(12 < got["yaw"][0] < 32 and max(got["pitch"]) > 11 and min(got["pitch"]) < -10, "painting by ear: from where it pointed when the first note began, up and down as it went", [got["yaw"][0], max(got["pitch"]), min(got["pitch"])])
            check(len(link) - len(URL) < 330 and words(page).startswith("Link copied."), "painting: its link is short", [len(link) - len(URL), words(page)])
            # back in the page: the painting stands there, seen from outside
            page.click("#stage-close"); page.wait_for_timeout(500)
            check(stats(page)[1:4] == ["1stroke", "8notes", "A3 to A4lowest and highest note"] and page.inner_text("#stage-open") == "Step inside" and not page.evaluate("document.querySelector('main > header').inert") and page.inner_text("#note").startswith("Painted in 3D."), "Done: the page has the painting and counts what is in it", [stats(page), page.inner_text("#note")])
            # a finger as the brush: held down twice, and wandering over the glass, while the tablet turns
            tablet.turn(200); page.click("#stage-open"); page.wait_for_function(f"() => {EYE}.byTurning && {EYE}.inside && !{EYE}.move", timeout=15000)
            page.click("#st-more"); page.click("label[for='brush-press']"); page.click("#st-more"); page.click("#st-go")
            page.wait_for_function("() => document.getElementById('stage-say').textContent.startsWith('Hold a finger down to paint.')", timeout=15000)
            touch = lambda kind, x=0, y=0: tablet.cdp.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": [] if kind == "touchEnd" else [{"x": x, "y": y}]})
            began, down = time.time(), False
            while time.time() - began < 6.4:
                t = time.time() - began; want = 1.3 < t < 3 or 4.2 < t < 5.7
                tablet.turn(200 + 20 * t)
                if want != down:
                    touch("touchStart", 300, 200) if want else touch("touchEnd"); down = want
                elif want:
                    touch("touchMove", 300 - 60 * (t % 1.5), 200)
                time.sleep(0.03)
            if down:
                touch("touchEnd")
            page.click("#st-go"); page.wait_for_timeout(400); _, both = painted(page)
            fresh = both["strokes"][1:] if both else []
            check(len(fresh) == 2 and all(3 <= b - a <= 16 for a, b in fresh), "a finger as the brush: held down twice, it adds two strokes", fresh)
            if len(fresh) == 2:
                turned = [(both["yaw"][b - 1] - both["yaw"][a]) / max(1, b - a - 1) for a, b in fresh]
                apart = both["yaw"][fresh[1][0]] - both["yaw"][fresh[0][0]]
                check(all(1.3 < v < 3.8 for v in turned) and 35 < apart < 85, "a finger as the brush: the paint goes where the tablet points, not where the finger slides", [turned, apart])
        page.close(); context.close()

    # ---- an iPad and an iPhone as Safari describes them. Its sensors count from portrait; the angle Safari gives for the screen
    # of an iPad counts from landscape, and one of the values may be missing. The picture must stand upright all the same.
    TYPES = {0: "portrait-primary", 90: "landscape-primary", 180: "portrait-secondary", 270: "landscape-secondary"}
    swapped = {0: 0, 90: 270, 180: 180, 270: 90}                      # iOS 16.4 named the two landscapes the other way round
    SAFARI = {      # what is said of a device that is really held this many degrees to the left: window.orientation, and the type and angle of screen.orientation
        "an iPad": lambda held: [held - 360 if held > 180 else held, TYPES[held], {0: 90, 90: 0, 180: 270, 270: 180}[held]],
        "an iPad that leaves out window.orientation": lambda held: [None, TYPES[held], {0: 90, 90: 0, 180: 270, 270: 180}[held]],
        "an iPhone with iOS 16.4": lambda held: [held - 360 if held > 180 else held, TYPES[swapped[held]], swapped[held]],
    }
    APPLE = MAKER + """window.says = [0, 'portrait-primary', 90]; Object.defineProperty(window, 'orientation', { get: () => (says[0] === null ? undefined : says[0]), configurable: true });
      Object.defineProperty(ScreenOrientation.prototype, 'type', { get: () => says[1] }); Object.defineProperty(ScreenOrientation.prototype, 'angle', { get: () => says[2] });
      Object.defineProperty(Navigator.prototype, 'vendor', { get: () => 'Apple Computer, Inc.' });"""
    context, page = new(400, 400, touch=True, script=APPLE); tablet = Tablet(context, page, 400, 400, 0); tablet.turn(0)
    page.goto(URL + "#sound"); ready(page); page.click("#stage-open"); page.wait_for_function(f"() => {EYE}.byTurning && !{EYE}.move", timeout=15000)
    for name, says in SAFARI.items():
        for held in (0, 90, 270, 180):
            tablet.screen = held; tablet.turn(0); page.evaluate("(s) => { window.says = s; }", says(held)); page.wait_for_timeout(1000)
            tablet.turn(50, 20); page.wait_for_timeout(500)
            yaw, up, tilt = page.evaluate(VIEW)
            check(abs(yaw - 50) < 1.5 and abs(up - 20) < 1.5 and abs(tilt) < 1.5, f"{name}, held {held} degrees to the left: the view goes where it points and stands upright", [round(v, 1) for v in (yaw, up, tilt)])
    # a tilt of the hand is a tilt of the view: once it is known how the page is shown, it is not worked out anew
    tablet.turn(0, 0, 70); page.wait_for_timeout(500); tilt = page.evaluate(VIEW)[2]
    check(abs(tilt - 70) < 2, "a tablet tilted far, while the page is not turned: the view tilts and does not jump", tilt)
    page.close(); context.close()

    # ---- the microphone hears a finger that comes down on the glass. The microphone is made here, so that the two come together.
    context, page = new(380, 520, touch=True, script=MAKER + MIC); tablet = Tablet(context, page, 380, 520, 0); tablet.turn(0)
    page.goto(URL + "#sound"); ready(page); page.click("#stage-open"); page.wait_for_function(f"() => {EYE}.byTurning && !{EYE}.move", timeout=15000)
    page.click("#st-go"); page.wait_for_function("() => document.getElementById('stage-say').textContent.startsWith('Listening') && window.thump", timeout=15000); page.wait_for_timeout(700)
    page.evaluate("thump()"); page.wait_for_timeout(1500)
    page.evaluate("thump()"); tablet.fingers("touchStart", (1, 200, 300)); page.wait_for_timeout(150); tablet.fingers("touchEnd"); page.wait_for_timeout(1500)
    page.evaluate("sing()"); page.wait_for_timeout(1500)
    page.evaluate("thump()"); tablet.pinch(100, 180); page.wait_for_timeout(1500)
    page.evaluate("sing()"); page.wait_for_timeout(1500)
    page.click("#st-go"); page.wait_for_timeout(400); _, got = painted(page)
    check(got and [set(got["notes"][a:b]) for a, b in got["strokes"]] == [{"x"}, {57}, {57}] and got["strokes"][0][1] <= 2 and got["stands"][1] == [0, 0, 0] and got["stands"][2][2] < -1, "a finger that comes down on the glass is not painted, whether it moves the painter or not; another tap is", got and [got["notes"], got["strokes"], got["stands"]])
    page.close(); context.close()

    # ---- the first visit: one tap plays the example in the disco, round after round, and it leaves nothing behind when it goes
    context, page = new(380, 520, touch=True, script=FIRST + MIC)
    page.goto(URL + "#sound"); ready(page); shown = page.evaluate(SHAPES)
    check(page.evaluate(LOOK)[:3] == ["night", True, 1] and page.is_visible("#stage-example") and not page.is_visible("#sound-clear") and stats(page)[:2] == ["14.5seconds", "3strokes"], "the first visit: the example is on the stage, by night and in the disco", [page.evaluate(LOOK), stats(page)])
    page.click("#stage-example"); page.wait_for_function(f"() => {EYE}.inside && {PAINTING}.upTo > 1", timeout=20000)
    check(page.evaluate(PLAYS, "Stop") and words(page) == "This is an example. What you paint takes its place." and page.is_disabled("#st-back"), "the first visit: one tap steps in and plays it", words(page))
    page.click("#st-go"); page.wait_for_function("() => document.getElementById('stage-say').textContent.startsWith('Listening')", timeout=15000)
    check(page.evaluate(LOOK)[:2] == ["paper", False] and page.evaluate(LOOK)[3] == 0, "the example makes room for whoever starts to paint, and takes its night and its disco along", page.evaluate(LOOK))
    page.wait_for_timeout(900); page.click("#st-go"); page.wait_for_timeout(500)
    check(page.evaluate(SHAPES) == shown and page.evaluate(LOOK)[:2] == ["night", True] and page.evaluate("Object.keys(localStorage).filter((k) => k.includes('painting')).length") == 0, "nothing was painted: the example comes back, and nothing is kept", page.evaluate(LOOK))
    page.click("#stage-close"); page.click("label[for='draw-flat']"); page.wait_for_function("() => document.querySelectorAll('#pattern img').length > 0", timeout=20000)
    check(page.inner_text("#note").startswith("An example. What you sing takes its place.") and stats(page)[1:3] == ["3phrases", "27notes"] and page.is_enabled("#play") and not page.is_visible("#sound-clear"), "the example can be seen flat as well", [page.inner_text("#note"), stats(page)])
    page.close(); context.close()

    # ---- played in the disco the music goes on, in time, until it is stopped or the disco is; without the disco a painting is played once
    context, page = new(420, 760)
    page.goto(URL + "#sound"); short = page.evaluate("""async () => { const { example } = await import('./example.js'), { packPainting } = await import('./painting.js'); const { slices, eyes, looks } = example(); return packPainting({ slices: slices.slice(40, 72), eyes: eyes.slice(40, 72), looks: looks.slice(40, 72) }, { disco: true }); }""")
    page.goto("about:blank"); page.goto(URL + "#painting=" + short); ready(page); page.click("#stage-open"); page.wait_for_function(f"() => {EYE}.inside && !{EYE}.move", timeout=15000)
    page.click("#st-more"); page.click("#st-play"); page.wait_for_function(f"() => {PAINTING}.upTo > 3", timeout=15000); began = page.evaluate(VIEW)[0]
    # turned by hand, the view is no longer led along
    page.mouse.move(200, 300); page.mouse.down(); page.mouse.move(320, 300, steps=6); page.mouse.up(); page.wait_for_timeout(300); turned = page.evaluate(VIEW)[0]
    page.wait_for_function(f"() => {PAINTING}.past === 32 && {PAINTING}.heard >= 2", timeout=15000); now = page.evaluate(HEARS); later = page.evaluate(VIEW)[0]
    beat = page.evaluate(f"() => {{ const d = {DISCO}, off = (({PAINTING}.past + d.night.wools.dials.now.value) / d.period - d.beat) % 64; return Math.min(Math.abs(off), 64 - Math.abs(off)); }}")
    check(now[2] is None and page.evaluate(PLAYS, "Stop") and beat < 0.5 and page.evaluate(f"{DISCO}.night.wools.dials.lap.value") == 32, "in the disco it comes in again after its eight beats, with all of the painting there and the beat running on", [now, beat])
    check(abs(turned - began) > 10 and abs(later - turned) < 1.5, "a view that was turned by hand while it plays stays where it is", [began, turned, later])
    page.click("#st-more"); page.click("#st-disco"); page.wait_for_function(PLAYS, arg="Play", timeout=9000); check(True, "the disco is turned off: it ends with the round")
    page.click("#st-more") if not page.is_visible("#st-play") else None
    page.click("#st-play"); page.wait_for_function(f"() => {PAINTING}.heard >= 20", timeout=15000); page.wait_for_function(PLAYS, arg="Play", timeout=6000)
    check(page.evaluate(HEARS)[1] == 0, "without the disco it is played once", page.evaluate(HEARS))
    page.click("#st-more"); page.click("#st-play"); page.wait_for_function(f"() => {PAINTING}.heard >= 3 && {PAINTING}.upTo !== null", timeout=15000); page.evaluate("document.getElementById('st-disco').click()"); page.wait_for_function(f"() => {PAINTING}.past === 32 && {PAINTING}.heard >= 2", timeout=15000)
    check(page.evaluate(PLAYS, "Stop"), "the disco is turned on while it plays: it goes on after the end")
    page.close(); context.close()

    # ---- what is kept: every painting, in this browser, until it is deleted; and Clear can be undone
    KEPT = "() => Object.keys(localStorage).filter((k) => k.startsWith('see-your-slop:painting:v1:')).sort().map((k) => { const e = JSON.parse(localStorage[k]); return [e.strokes, e.laid, e.picture.slice(0, 15), e.letters]; })"
    STRIP = "() => [...document.querySelectorAll('#kept-list li')].map((li) => li.querySelector('small').textContent.split(' · ')[1])"
    context, page = new(380, 620, touch=True, script=FIRST + MIC)
    def step_in():
        page.click("#stage-open"); page.wait_for_function(f"() => {EYE}.inside && !{EYE}.move", timeout=15000)
    def strokes(many):
        page.click("#st-go"); page.wait_for_function("() => document.getElementById('stage-say').textContent.startsWith('Listening') && window.sing", timeout=15000); page.wait_for_timeout(500)
        for _ in range(many):
            page.evaluate("sing()"); page.wait_for_timeout(1700)
    page.goto(URL + "#sound"); ready(page); step_in(); strokes(2); early = page.evaluate(KEPT)
    check([e[0] for e in early] == [2] or [e[0] for e in early] == [1], "a stroke is kept as soon as it is finished, while painting goes on", early)
    page.click("#st-go"); page.wait_for_timeout(900); one = page.evaluate(KEPT); two = page.evaluate(SHAPES)
    check(len(one) == 1 and one[0][:3] == [2, False, "data:image/jpeg"], "a painting is kept by itself, with a small picture", [e[:3] for e in one])
    page.click("#stage-close"); page.wait_for_timeout(300); check(page.evaluate(STRIP) == ["shown now"] and page.is_visible("#kept"), "it shows in the strip under the stage", page.evaluate(STRIP))
    page.reload(); ready(page); page.wait_for_timeout(300)
    check(page.evaluate(SHAPES) == two and page.evaluate(STRIP) == ["shown now"] and page.inner_text("#stage-open") == "Step inside", "the page is opened again: the painting is on the stage", page.evaluate(STRIP))
    page.click("#sound-clear"); page.wait_for_timeout(300); gone = [page.evaluate(SHAPES), page.evaluate(STRIP), page.inner_text("#sound-status"), words(page), page.is_visible("#stage-example")]
    page.click("#sound-back"); page.wait_for_timeout(300)
    check(gone == ["", ["2 strokes"], "Cleared.", "Nothing is painted yet.", True] and page.evaluate(SHAPES) == two and page.evaluate(STRIP) == ["shown now"] and not page.is_visible("#sound-back"), "Clear empties the stage and not the strip, and Undo brings the painting back", gone)
    step_in(); page.click("#st-more"); page.click("#st-clear"); page.wait_for_timeout(300); said = words(page); page.click("#st-back"); page.wait_for_timeout(300)
    check(said == "Cleared. Undo brings it back." and page.evaluate(SHAPES) == two, "on the open stage too", said)
    page.click("#st-more"); strokes(1); page.click("#st-go"); page.wait_for_timeout(900); more = page.evaluate(KEPT)
    check([e[0] for e in more] == [3] and more[0][3] != one[0][3], "one more stroke goes to the same place", [e[:2] for e in more])
    page.click("#st-back"); page.wait_for_timeout(200); same = page.evaluate(KEPT); page.click("#st-back"); page.wait_for_timeout(900); less = page.evaluate(KEPT)
    check([e[0] for e in same] == [2] and [e[0] for e in less] == [2, 1] and page.evaluate(KEPT)[0][3] == one[0][3], "Undo never makes a painting smaller than it was when the page was opened: the rest gets a place of its own", [[e[0] for e in same], [e[0] for e in less]])
    page.click("#stage-close"); page.wait_for_timeout(300); page.locator("#kept-list .kept-open").nth(1).click(); page.wait_for_timeout(400)
    check(page.evaluate(SHAPES) == two and page.evaluate(STRIP) == ["1 stroke", "shown now"], "a tap in the strip puts that painting on the stage", page.evaluate(STRIP))
    page.locator("#kept-list .kept-drop").nth(1).click(); page.wait_for_timeout(300); after = [page.evaluate(STRIP), page.evaluate(SHAPES), len(page.evaluate(KEPT)), page.is_visible("#kept-back")]
    page.click("#kept-back"); page.wait_for_timeout(400)
    check(after == [["1 stroke"], "", 1, True] and page.evaluate(STRIP) == ["1 stroke", "shown now"] and page.evaluate(SHAPES) == two and page.evaluate(KEPT)[0][3] == one[0][3] and not page.is_visible("#kept-gone"), "one that is deleted goes from the stage as well, and can be brought back", after)
    page.click("label[for='sky-night']"); page.wait_for_timeout(1900); night = page.evaluate(KEPT); page.click("#kept-example"); page.wait_for_timeout(300); example = [page.evaluate(STRIP), page.is_checked("#sky-night"), stats(page)[1]]
    page.reload(); ready(page); page.wait_for_timeout(300)
    check(example == [["1 stroke", "2 strokes"], True, "3strokes"] and page.evaluate(SHAPES) == two and page.is_checked("#sky-night") and night[0][3] != one[0][3] and night[0][0] == 2, "the example is only visiting: opened again the page has the painting, in the look it was given last", example)
    # another window with the same painting: what is painted in one does not take the place of what is painted in the other
    twin = context.new_page(); twin.goto(URL + "#sound"); ready(twin); twin.click("label[for='solid-stitches']"); twin.wait_for_timeout(400); page.click("label[for='solid-ornaments']"); page.wait_for_timeout(1900); both = page.evaluate(KEPT); told = page.evaluate(STRIP); twin.close()
    check([e[0] for e in both] == [2, 1] and "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_".index(both[0][3][0]) >> 2 == 2 and told == ["1 stroke", "shown now"], "two windows: the one that comes later leaves what the other has kept", [[e[0] for e in both], told])
    # what is sung to be drawn flat is kept too, and is shown above the drawing
    page.click("label[for='draw-flat']"); page.click("#mic-start"); page.wait_for_function("() => document.getElementById('sound-status').textContent.startsWith('Listening') && window.sing", timeout=15000); page.wait_for_timeout(400); page.evaluate("sing()"); page.wait_for_timeout(1300); page.click("#mic-stop"); page.wait_for_timeout(500)
    flat = page.evaluate(KEPT)[-1]; drawn = page.evaluate("document.querySelector('#pattern img').alt"); above = page.evaluate("document.getElementById('kept').getBoundingClientRect().bottom < document.getElementById('pattern').getBoundingClientRect().top"); page.reload(); page.wait_for_function("() => document.querySelectorAll('#pattern img').length > 0", timeout=20000)
    check(flat[:3] == [1, True, "data:image/png;"] and page.evaluate(STRIP)[0] == "shown now" and page.evaluate("document.querySelector('#pattern img').alt") == drawn and above, "a flat drawing of what was sung is kept as well", [flat[:3], page.evaluate(STRIP), above])
    page.close(); context.close()
    # a browser that gives a page no storage
    context, page = new(380, 620, touch=True, script=FIRST + MIC + "Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('denied', 'SecurityError'); } });")
    page.goto(URL + "#sound"); ready(page); step_in(); strokes(1); page.click("#st-go"); page.wait_for_timeout(900); page.click("#stage-close"); page.wait_for_timeout(300)
    check(page.evaluate(STRIP) == ["shown now"] and page.inner_text("#kept-hint").endswith("so these last until it is closed."), "without storage the strip lasts as long as the page, and says so", page.inner_text("#kept-hint"))
    page.close(); context.close()

    # ---- one symbol by itself: a tap takes hold of it, and the view goes round it until two fingers let it go
    context, page = new(380, 520, touch=True); tablet = Tablet(context, page, 380, 520, 0); tablet.turn(200)
    page.goto(URL + "#sound"); five = page.evaluate(FIVE, {}); page.goto("about:blank"); page.goto(URL + "#painting=" + five); ready(page)
    page.click("#stage-open"); page.wait_for_function(f"() => {EYE}.byTurning && !{EYE}.move", timeout=15000); page.wait_for_timeout(400); shapes = page.evaluate(SHAPES)
    def tap(*places):
        for x, y in places:
            tablet.fingers("touchStart", (1, x, y)); time.sleep(0.04); tablet.fingers("touchEnd"); time.sleep(0.1)
        page.wait_for_timeout(1500)
    check("Tap a symbol to go round it." in words(page), "one symbol: it says that a tap takes hold of one", words(page))
    spots = page.evaluate(WHERE, five); tap(spots["medal 0"]); held = page.evaluate(HELD)
    check(held and held["slice"] == 0 and held["off"] < 0.02 and held["size"] * 2 < held["far"] < 1.6 and words(page) == "The note G4, held 0.38 seconds: its start. Turn to go round it, pinch to move on.", "one symbol: tapped, it is in the middle of the view and near, and it says what it is", [held, words(page), spots])
    for turned, pitch in [(50, 0), (120, 25), (-70, -40)]:
        tablet.turn(200 + turned, pitch); page.wait_for_timeout(700); yaw, up, _ = page.evaluate(VIEW); now = page.evaluate(HELD)
        check(abs((yaw - turned + 540) % 360 - 180) < 1.5 and abs(up - pitch) < 1.5 and now and now["off"] < 0.03 and abs(now["far"] - held["far"]) < 0.01, f"one symbol: turned {turned} to the right and {pitch} up, the view goes round it", [yaw, up, now])
    tablet.turn(200); page.wait_for_timeout(700); before = page.evaluate(VIEW)[0]
    tablet.fingers("touchStart", (1, 120, 300)); [(tablet.fingers("touchMove", (1, 120 + 10 * n, 300)), time.sleep(0.016)) for n in range(1, 11)]; tablet.fingers("touchEnd"); page.wait_for_timeout(500); after, now = page.evaluate(VIEW)[0], page.evaluate(HELD)
    check(abs(after - before - 34.4) < 4 and now and now["off"] < 0.03, "one symbol: a finger turns it too, the way it goes", [before, after, now])
    here = page.evaluate(PLACE); tablet.pinch(100, 200); page.wait_for_timeout(500); there, way = page.evaluate(PLACE), page.evaluate(VIEW)
    ahead = [math.sin(math.radians(way[0])) * math.cos(math.radians(way[1])), math.sin(math.radians(way[1])), -math.cos(math.radians(way[0])) * math.cos(math.radians(way[1]))]; went = sum((b - a) * c for a, b, c in zip(here, there, ahead))
    check(page.evaluate(HELD) is None and abs(went - 1.75) < 0.2 and math.dist(here, there) - went < 0.05 and "Tap a symbol" in words(page), "one symbol: a pinch lets it go and moves on from there", [went, words(page)])
    page.click("#stage-close"); page.wait_for_timeout(300); page.click("#stage-open"); page.wait_for_function(f"() => {EYE}.byTurning && {EYE}.inside && !{EYE}.move", timeout=15000); page.wait_for_timeout(400)
    spots = page.evaluate(WHERE, five); tap(spots["bead 2"]); first = page.evaluate(HELD); place = page.evaluate(PLACE); tap((40, 120)); second = page.evaluate(HELD)
    check(first and first["slice"] == 2 and first["far"] < held["far"] and second is None and math.dist(place, page.evaluate(PLACE)) < 0.01, "one symbol: a bead can be taken too, and a tap beside it lets go without moving", [first, second])
    # by the second tap of a double tap the symbol has moved away from under the finger: that must not let it go again
    page.evaluate(f"{EYE}.stand([0, 0, 0])"); page.wait_for_timeout(400); spots = page.evaluate(WHERE, five); tap(spots["medal 5"], (40, 120)); now = page.evaluate(HELD); check(now and now["slice"] == 5, "one symbol: a second tap right after the first changes nothing", [spots["medal 5"], now])
    # from outside, and a painter who starts to paint
    page.click("#st-more"); page.click("#st-view"); page.wait_for_function(f"() => !{EYE}.inside && !{EYE}.move", timeout=10000); page.wait_for_timeout(500)
    spots = page.evaluate(WHERE, five); tap(spots["medal 5"]); page.wait_for_timeout(300); now = page.evaluate(HELD)
    check(now and now["slice"] == 5 and now["off"] < 0.03 and page.evaluate(f"{EYE}.inside"), "one symbol: a tap from outside goes in to it", [now, spots["medal 5"]])
    page.click("#st-go"); page.wait_for_function("() => document.getElementById('stage-say').textContent.startsWith('Listening')", timeout=15000); check(page.evaluate(HELD) is None, "one symbol: whoever starts to paint lets it go"); page.click("#st-go"); page.wait_for_timeout(300)
    check(page.evaluate(SHAPES).startswith(shapes), "one symbol: looking changes nothing in the painting")

    # ---- the starry night: chosen on the stage, kept in this browser and in the link, and in the picture
    def light(shot):          # how bright a picture is, and how much of it is bright: from a PNG
        return page.evaluate("""async (b) => { const i = new Image(); i.src = 'data:image/png;base64,' + b; await i.decode(); const c = document.createElement('canvas'), g = c.getContext('2d'); c.width = i.width; c.height = i.height; g.drawImage(i, 0, 0); const d = g.getImageData(0, 0, c.width, c.height).data; let sum = 0, high = 0; for (let k = 0; k < d.length; k += 4) { const m = Math.max(d[k], d[k + 1], d[k + 2]); sum += m; if (m > 150) high++; } return [Math.round(sum * 4 / d.length), high * 400 / d.length]; }""", base64.b64encode(shot).decode())
    page.goto("about:blank"); page.goto(URL + "#painting=" + five); ready(page); page.wait_for_timeout(400); day = light(page.locator("#stage-view").screenshot())
    page.click("label[for='sky-night']"); page.wait_for_function("() => document.querySelector('[slop-night]').components['slop-night'].much === 1", timeout=15000); page.wait_for_timeout(500); dark = light(page.locator("#stage-view").screenshot())
    check(day[0] > 200 and dark[0] < 95 and 0.2 < dark[1] < 30, "the starry night: dark, with bright things in it", [day, dark])
    without = page.evaluate("""() => { const n = document.querySelector('[slop-night]').components['slop-night'], s = n.el.sceneEl, r = s.renderer, gl = r.getContext(), px = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4), sum = () => { gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, px); let t = 0; for (let k = 0; k < px.length; k += 4) t += px[k] + px[k + 1] + px[k + 2]; return t / px.length; }; r.render(s.object3D, s.camera); const a = sum(); n.shine(); return [a, sum()]; }""")
    check(without[1] > without[0] * 1.03, "the starry night: light spills over from what glows", without)
    _, got = painted(page, "#sound-share"); link = page.evaluate("navigator.clipboard.readText()"); other, guest = new(380, 420, touch=True); guest.goto(link); ready(guest); guest.wait_for_timeout(300)
    check(guest.is_checked("#sky-night") and guest.evaluate("document.querySelector('[slop-night]').components['slop-night'].much") == 1 and guest.evaluate(SHAPES) == page.evaluate(SHAPES), "the starry night: a link opens the painting by night")
    guest.goto("about:blank"); guest.goto(URL + "#sound"); ready(guest); check(guest.is_checked("#sky-night"), "the starry night: the choice is kept in this browser"); other.close()
    page.click("#save"); page.wait_for_selector("#save-box[open]", timeout=5000)
    with page.expect_download(timeout=60000) as got_file:
        page.click("#save-parts button")
    seen = pathlib.Path(got_file.value.path()).read_bytes(); shot = light(seen); page.click("#save-close")
    check(max(struct.unpack(">II", seen[16:24])) == 3200 and abs(shot[0] - dark[0]) < 25 and shot[1] > 0.2, "the starry night: the saved picture has it, stars and glow", [shot, dark])
    page.click("label[for='sky-paper']"); page.wait_for_function("() => document.querySelector('[slop-night]').components['slop-night'].much === 0", timeout=15000); page.wait_for_timeout(400); again = light(page.locator("#stage-view").screenshot())
    check(abs(again[0] - day[0]) < 6, "Paper: the day comes back", [day, again])

    # ---- the disco: in the room and by night the symbols turn, pulse and throw light, and at the end they stand where they stood
    FULLY = f"(on) => {DISCO}.much === (on ? 1 : 0)"
    page.evaluate(SEE); page.click("#st-disco"); page.wait_for_function(FULLY, arg=True, timeout=20000); page.wait_for_timeout(400); low = light(page.locator("#stage-view").screenshot())
    check(page.get_attribute("#st-disco", "aria-pressed") == "true" and low[0] < 110 and day[0] - low[0] > 100, "the disco: the lamps of the room go down", [day, low])
    lit = page.evaluate("() => { const out = { air: 9, walls: 0, round: 0 }; for (const b of [0, 2.5, 5, 7.5, 21]) { see('all', b); see('no beams', b, { beams: false }); see('no pictures', b, { pictures: false }); see('later', b + 64); out.air = Math.min(out.air, apart('all', 'no beams')); out.walls = Math.max(out.walls, apart('all', 'no pictures')); out.round = Math.max(out.round, apart('all', 'later')); } return out; }")
    check(lit["air"] > 1.5 and lit["walls"] > 0.4, "the disco: beams light up the air, and patterns the walls", lit)
    check(lit["round"] < 0.05, "the disco: after 64 beats all has come round, and the time can start again", lit)
    page.click("label[for='sky-night']"); page.wait_for_function(f"() => {DARK}.much === 1", timeout=20000); page.wait_for_timeout(300)
    check(page.evaluate(f"!{DISCO}.lights.pictures.visible && {DARK}.sky.visible") and page.evaluate("() => { see('all', 3); see('no beams', 3, { beams: false }); return apart('all', 'no beams'); }") > 1.5, "the disco: under the stars there are beams and no walls")
    _, got = painted(page, "#sound-share"); link = page.evaluate("navigator.clipboard.readText()"); other, guest = new(380, 420, touch=True); guest.goto(link); ready(guest); guest.wait_for_timeout(300)
    check(guest.get_attribute("#st-disco", "aria-pressed") == "true" and guest.is_checked("#sky-night") and guest.evaluate(f"{DISCO}.much") == 1 and guest.evaluate(SHAPES) == page.evaluate(SHAPES), "the disco: a link opens the painting in it")
    guest.goto("about:blank"); guest.goto(URL + "#sound"); ready(guest); check(guest.get_attribute("#st-disco", "aria-pressed") == "true", "the disco: the choice is kept in this browser"); other.close()
    page.click("#save"); page.wait_for_selector("#save-box[open]", timeout=5000)
    with page.expect_download(timeout=60000) as got_file:
        page.click("#save-parts button")
    seen = pathlib.Path(got_file.value.path()).read_bytes(); shot = light(seen); page.click("#save-close"); lit = page.evaluate(f"() => {{ see('with', {DISCO}.beat); see('without', {DISCO}.beat, {{ beams: false }}); return [bright('with'), bright('without')]; }}")
    check(max(struct.unpack(">II", seen[16:24])) == 3200 and lit[0] > lit[1] + 1 and abs(shot[0] - lit[0]) < (lit[0] - lit[1]) * 0.75, "the disco: the saved picture has its light", [shot, lit])
    page.click("#st-disco"); page.wait_for_function(FULLY, arg=False, timeout=20000); page.wait_for_timeout(300)
    check(page.evaluate(f"{DARK}.beams === null && {DARK}.dark === 1") and page.get_attribute("#st-disco", "aria-pressed") == "false", "the disco: turned off, the night is as it was")
    page.click("label[for='sky-paper']"); page.wait_for_function(f"() => {DARK}.much === 0", timeout=15000); page.wait_for_timeout(400); again = light(page.locator("#stage-view").screenshot())
    check(abs(again[0] - day[0]) < 6, "the disco: turned off, the lamps are up again", [day, again])
    page.close(); context.close()

    # one symbol, held in the middle of the view: a square that stands upright on the beat, on a corner a beat later, and grows with each
    context, page = new(420, 420); page.goto(URL + "#sound"); steady = page.evaluate(STEADY); page.goto("about:blank"); page.goto(URL + "#painting=" + steady); ready(page); page.evaluate(SEE)
    check(page.get_attribute("#st-disco", "aria-pressed") == "true" and page.evaluate(f"[{DISCO}.much, {DISCO}.period]") == [1, 4], "the disco: it keeps the time of the painting", page.evaluate(f"[{DISCO}.much, {DISCO}.period]"))
    page.click("#stage-open"); page.wait_for_function(f"() => {EYE}.inside && !{EYE}.move", timeout=15000); page.wait_for_timeout(500); spots = page.evaluate(WHERE, steady); page.mouse.click(*spots["medal 0"]); page.wait_for_function(f"() => {EYE}.around && !{EYE}.move && {DARK}.wools.dials.apart.value > 0.97", timeout=20000)
    shape = page.evaluate("() => Object.fromEntries([['beat', 8], ['next', 9], ['before', 7.88]].map(([name, b]) => { see(name, b, { beams: false, pictures: false }); return [name, outline(name)]; }))")
    check(shape["next"]["box"] > shape["beat"]["box"] * 1.35, "the disco: the symbols turn", shape)
    check(shape["beat"]["many"] > shape["before"]["many"] * 1.4, "the disco: the symbols pulse", shape)
    page.keyboard.press("Escape"); page.wait_for_timeout(300)
    # played, each symbol pulses as it is heard
    if page.evaluate("!!document.pointerLockElement"):
        page.evaluate("document.exitPointerLock()"); page.wait_for_timeout(500)
    page.click("#st-more"); page.click("#st-play"); late = []
    for _ in range(6):
        page.wait_for_timeout(600); late.append(page.evaluate(f"(() => {{ const d = {DISCO}; return [d.painting.heard, ((d.lights.dials.now.value / d.period - d.beat) % 64 + 96) % 64 - 32]; }})()"))
    check(late[-1][0] > late[0][0] + 12 and sum(abs(off) for _, off in late) / len(late) < 0.22, "the disco: a painting that is played pulses as it is heard", late)
    page.close(); context.close()

    # whoever asks their device for less motion gets the light without it
    context, page = new(400, 400, reduced_motion="reduce"); page.goto(URL + "#painting=" + steady); ready(page); page.evaluate(SEE); page.locator("#stage-view").scroll_into_view_if_needed(); page.wait_for_timeout(700)
    beats = [page.evaluate(f"see('one', {DISCO}.beat), {DISCO}.beat"), page.wait_for_timeout(700), page.evaluate(f"see('two', {DISCO}.beat), {DISCO}.beat")]; still = page.evaluate("() => { see('dark', 0, { beams: false, pictures: false }); return [apart('one', 'two'), apart('one', 'dark')]; }")
    page.click("#st-disco"); page.click("#st-disco"); page.wait_for_timeout(200)
    check(beats[0] == beats[2] and page.evaluate(f"{DISCO}.lights.dials.disco.value") == 1 and page.evaluate(f"{DISCO}.lights.dials.dance.value") == 0 and still[0] < 0.05 and still[1] > 2 and words(page) == "This device asks for less motion, so the disco stands still.", "the disco: it stands still where less motion is asked for, and says why", [beats, still, words(page)])
    page.close(); context.close()

    # ---- code in 3D: the program as a garland on the same stage, with its own look, its own words and a way to every function
    LONG = (ROOT / "site" / "sound.js").read_text()
    context, page = new(380, 620, touch=True)
    context.route("https://raw.githubusercontent.com/**", lambda route: route.fulfill(status=200, content_type="text/plain; charset=utf-8", headers={"access-control-allow-origin": "*"}, body=LONG))
    page.goto(URL); page.wait_for_selector("#pattern img", timeout=30000)
    before = stats(page); page.click("label[for='code-solid']"); ready(page); page.wait_for_function(f"() => {PAINTING}.parts.size > 5 && !{PAINTING}.waiting.length", timeout=20000)
    shapes = page.evaluate(SHAPES)
    check(page.is_visible("#stage") and not page.is_visible("#pattern") and not page.is_visible("#opt-all") and stats(page) == before and shapes.count("code ribbon") == shapes.count("|") + 1 and page.inner_text("#stage-open") == "Step inside" and page.inner_text("#stage-example") == "Play it" and words(page) == "", "code in 3D: the program is on the stage, and the counts stay what they were", [stats(page), before, words(page)])
    check(page.is_checked("#sky-night") and page.is_checked("#solid-ribbon") and "program" in page.get_attribute("#stage-hand", "aria-label"), "code in 3D: the first time it is a ribbon that glows in the dark")
    check(page.evaluate("JSON.parse(localStorage.getItem('see-your-slop:draft:v1')).space.code.draw") == "solid", "code in 3D: the choice is kept at once")
    check(page.evaluate("[...document.querySelectorAll('#legend > div')].filter((d) => !d.hidden).map((d) => d.id)") == ["legend-strand", "legend-code"] and page.evaluate("document.getElementById('jump').parentElement.id") == "opt-space" and page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth") == 0, "code in 3D: it has its part of the reading guide, and the list of functions stands beside the switch")
    page.click("#stage-open"); page.wait_for_function(f"() => {EYE}.inside && !{EYE}.move", timeout=15000); page.wait_for_timeout(300)
    page.click("#st-more"); shown = page.evaluate("[...document.querySelectorAll('#st-main > button, #st-brush, #st-sky, #st-mix-tick, #st-thread-tick')].filter((e) => e.getClientRects().length).map((e) => e.id)"); page.click("#st-more")
    check(shown == ["st-view", "st-play", "st-disco", "st-live", "st-save", "st-more", "st-sky"] and "Tap a symbol to go round it." in words(page) and "paint" not in words(page), "code in 3D: what belongs to painting is not offered", [shown, words(page)])
    tablet = Tablet(context, page, 380, 620, 0)
    signs = page.evaluate(SIGNS); star = next(o for o in signs if o["kind"] == "star" and o["ahead"])
    tablet.fingers("touchStart", (1, star["x"], star["y"])); time.sleep(0.04); tablet.fingers("touchEnd"); page.wait_for_timeout(1600); held = page.evaluate(HELD)
    check(held and held["slice"] == star["slice"] and held["off"] < 0.03 and (said := re.match(r"Star: a function starts\. Line (\d+), “(def \w+\(.*\):)”\. Tap it again to look inside\. Drag to go round it, pinch to move on\.", words(page))) and page.input_value("#code").split("\n")[int(said[1]) - 1] == said[2], "code in 3D: a tapped motif is in the middle, and the words say what it is and give its line", [held, star, words(page)])
    tablet.pinch(100, 160); page.wait_for_timeout(500); check(page.evaluate(HELD) is None, "code in 3D: a pinch lets it go")
    page.click("#stage-close"); page.wait_for_timeout(300)
    # every function can be reached: one then stands before it
    names = page.evaluate("[...document.getElementById('jump').options].slice(1).map((o) => o.textContent)"); page.select_option("#jump", label=names[-1]); page.wait_for_function(f"() => {EYE}.inside && !{EYE}.move", timeout=15000); page.wait_for_timeout(500)
    stars = [o for o in page.evaluate(SIGNS) if o["kind"] == "star"]; there = stars[len(names) - 1]
    check(names == ["load_items", "total_value", "low_stock", "report"] and there["ahead"] and 2.5 < there["far"] < 3.6 and abs(there["y"] - 310) < 60 and "report" in words(page), "code in 3D: Jump to stands before the function", [names, there, words(page)])
    page.click("#stage-close"); page.wait_for_timeout(300)
    # the patterns; and each side of the page has a look of its own, which is there again the next time
    page.click("label[for='solid-stitches']"); page.click("#st-thread"); page.wait_for_function(f"() => !{PAINTING}.waiting.length", timeout=15000); stitched = page.evaluate(SHAPES)
    check(stitched.count("code stitches unthreaded") == stitched.count("|") + 1 and page.is_visible("#st-thread-tick"), "code in 3D: the other patterns, with the black thread or without")
    page.click("label[for='mode-sound']"); page.wait_for_timeout(300); sound = [page.is_checked("#sky-paper"), page.is_checked("#solid-ribbon"), page.is_checked("#st-thread"), page.evaluate(SHAPES), page.is_visible("#stage"), page.inner_text("#stage-open")]
    page.click("label[for='mode-read']"); page.wait_for_function(f"() => {PAINTING}.parts.size > 5 && !{PAINTING}.waiting.length", timeout=15000); code = [page.is_checked("#sky-night"), page.is_checked("#solid-stitches"), page.evaluate(SHAPES) == stitched]
    check(sound == [True, True, True, "", True, "Paint in 3D"] and code == [True, True, True], "code and sound: each has a look of its own on the one stage", [sound[:3] + sound[4:], code])
    page.click("label[for='sky-paper']"); page.wait_for_timeout(200); page.reload(); ready(page); page.wait_for_function(f"() => {PAINTING}.parts.size > 5 && !{PAINTING}.waiting.length", timeout=20000)
    check(page.is_checked("#code-solid") and page.is_checked("#sky-paper") and page.evaluate(SHAPES) == stitched, "code in 3D: the choice and the look are kept in this browser")
    # a painting that is opened from a link meanwhile comes in its own look, and leaves the program's alone
    link = page.evaluate("async () => { const { example } = await import('./example.js'), { packPainting } = await import('./painting.js'), e = example(); return packPainting({ ...e, looks: e.looks.map(() => 2) }, { thread: false, night: true, disco: true }); }")
    page.evaluate("(letters) => { location.hash = '#painting=' + letters; }", link); page.wait_for_function(f"() => document.getElementById('mode-sound').checked && {PAINTING}.parts.size > 5 && !{PAINTING}.waiting.length", timeout=20000)
    came = [page.is_checked("#solid-ornaments"), page.is_checked("#sky-night"), page.get_attribute("#st-disco", "aria-pressed"), page.is_checked("#st-thread")]; page.click("label[for='mode-read']"); page.wait_for_function(f"() => [...{PAINTING}.parts.values()].some((m) => m.userData.key.startsWith('code')) && !{PAINTING}.waiting.length", timeout=20000)
    check(came == [True, True, "true", False] and [page.is_checked("#solid-stitches"), page.is_checked("#sky-paper"), page.get_attribute("#st-disco", "aria-pressed")] == [True, True, "false"], "code in 3D: a painting from a link comes in the look it was left in", came)
    # little code, or none: a class without methods can be reached too, one without anything in it is not offered, and an empty stage has no way in
    page.click("#code-box summary"); page.fill("#code", "import os\n\nclass Kept(Exception):\n    '''Why.'''\n\nclass Both:\n    size = 1\n    def grow(self, by):\n        self.size += by\n"); page.wait_for_function("() => document.getElementById('jump').options.length === 4", timeout=5000)
    names = page.evaluate("[...document.getElementById('jump').options].slice(1).map((o) => o.textContent)"); page.select_option("#jump", label="Kept"); page.wait_for_function(f"() => {EYE}.inside && !{EYE}.move", timeout=15000); page.wait_for_timeout(300); said = words(page); page.click("#stage-close"); page.wait_for_timeout(200)
    page.fill("#code", ""); page.wait_for_function(f"() => !{PAINTING}.parts.size", timeout=5000)
    check(names == ["Kept", "Both", "Both · grow"] and said == "Hatch: docstring. Line 4, “'''Why.'''”." and not page.is_visible("#stage-open") and page.is_disabled("#save") and not page.is_visible("#jump"), "code in 3D: classes without methods, and no code at all", [names, said])
    page.click("button[data-sample]:nth-of-type(1)"); page.wait_for_function(f"() => {PAINTING}.parts.size > 5 && !{PAINTING}.waiting.length", timeout=20000)
    # the files
    page.click("#save"); page.wait_for_selector("#save-box[open]", timeout=5000)
    with page.expect_download(timeout=60000) as got_file:
        page.click("#save-parts button")
    with page.expect_download(timeout=60000) as got_model:
        page.click("#save-model")
    with page.expect_download(timeout=60000) as got_print:
        page.click("#save-print")
    names = [g.value.suggested_filename for g in (got_file, got_model, got_print)]; model, stl = (pathlib.Path(g.value.path()).read_bytes() for g in (got_model, got_print)); gltf = json.loads(model[20:20 + struct.unpack("<I", model[12:16])[0]]); corners = sum(gltf["accessors"][q["indices"]]["count"] for m in gltf["meshes"] for q in m["primitives"])
    shown = page.evaluate(f"[...{PAINTING}.parts.values()].reduce((n, m) => n + m.geometry.index.count, 0)")
    check(names == ["code-3d.png", "code-3d.glb", "code-3d.stl"] and corners == shown > 10000 and struct.unpack("<I", stl[80:84])[0] > 3000 and "of the program" in page.inner_text("#save-what") and "Its functions do not touch" in page.inner_text("#save-print-what"), "code in 3D: it is saved as a picture, as a model and for a printer, and what is saved is the program", [names, corners, shown, struct.unpack("<I", stl[80:84])[0]]); page.click("#save-close")
    # a link to a long file on GitHub: it opens in 3D, holds what there is room for, and the rest can be reached
    page.goto(URL + "?link=https://github.com/demo/code/blob/main/long.js&in=3d"); ready(page); page.wait_for_function("() => document.getElementById('note').textContent.includes('hang here')", timeout=20000); told = page.inner_text("#note")
    page.wait_for_function(f"() => {PAINTING}.parts.size > 20 && !{PAINTING}.waiting.length", timeout=30000)
    check(re.search(r"The first \d+ statements hang here, which is all the room can hold\.", told) and page.is_checked("#code-solid"), "code in 3D: of a long file it shows what there is room for, and says so", told)
    page.click("#stage-open"); page.wait_for_function(f"() => {EYE}.inside && !{EYE}.move", timeout=15000); page.click("#st-more"); page.click("#st-share"); page.wait_for_timeout(400); link = page.evaluate("navigator.clipboard.readText()")
    check(link.endswith("?link=https%3A%2F%2Fgithub.com%2Fdemo%2Fcode%2Fblob%2Fmain%2Flong.js&in=3d") and words(page).startswith("Link copied."), "code in 3D: Share link is the address of the file", [link, words(page)])
    page.click("#stage-close"); page.wait_for_timeout(200); page.select_option("#jump", label="packSound"); page.wait_for_function("() => document.getElementById('note').textContent.startsWith('From packSound on, ')", timeout=20000); page.wait_for_function(f"() => {EYE}.inside && !{EYE}.move && !{PAINTING}.waiting.length", timeout=30000); page.wait_for_timeout(400)
    first = page.evaluate(SIGNS)[0]
    check(first["kind"] == "star" and first["ahead"] and 2.4 < first["far"] < 3.8 and "packSound" in words(page), "code in 3D: a function that found no room gets it when one jumps to it", [first, words(page)])
    page.click("#stage-close"); page.wait_for_timeout(200); page.click("label[for='code-flat']"); page.wait_for_selector("#pattern img", timeout=30000)
    check("in=3d" not in page.evaluate("location.search") and page.is_visible("#pattern") and not page.is_visible("#stage"), "Flat: the page is as it was", page.evaluate("location.search"))
    # what is written with motifs hangs there too, and grows
    page.goto(URL + "#write"); page.wait_for_selector("#editor", timeout=15000); page.click("label[for='code-solid']"); ready(page); page.wait_for_function(f"() => {PAINTING}.parts.size > 1 && !{PAINTING}.waiting.length", timeout=20000)
    check(page.evaluate(SHAPES).count("code ") > 1 and page.inner_text("#note").startswith("Drawn from your program."), "code in 3D: so does a program that is written with motifs", page.inner_text("#note"))
    page.close(); context.close()

    # ---- inside a motif: its statement hangs there, a tile for every character, until one goes back out to the program
    INSIDE = f"() => !{EYE}.move && !{PAINTING}.waiting.length && {PAINTING}.upTo === null"; SHOWN = "() => [...document.querySelectorAll('#st-main > button')].filter((e) => e.getClientRects().length).map((e) => e.id)"
    MESHES = f"() => [...{PAINTING}.parts.values()].map((m) => m.uuid).join()"; TABLE = f"() => {{ const rows = {DISCO}.lights.dials.crowd.value.image.data; return [...{PAINTING}.parts.values()].flatMap((m) => m.userData.crowd).map((o) => Array.from(rows.slice((o.slice * 4 + o.slot - 1) * 12, (o.slice * 4 + o.slot) * 12)).map((v) => v.toFixed(3)).join(' ')).join(); }}"      # what the disco knows of each sign
    LINE = "text=Path(path).read_text()"                    # sign 6 of the first sample, as its tiles are read
    def touch(x, y): page.touchscreen.tap(x, y); page.wait_for_timeout(150); page.wait_for_function(f"() => !{EYE}.move", timeout=15000); page.wait_for_timeout(300)
    LOG = f"() => {{ const p = {PAINTING}, f = p.reveal; window.rolled = []; p.reveal = function (k) {{ window.rolled.push(k); return f.call(this, k); }}; }}"
    context, page = new(560, 420, touch=True); tablet = Tablet(context, page, 560, 420, 90); tablet.turn(0)
    page.goto(URL); page.wait_for_selector("#pattern img", timeout=30000); page.click("label[for='code-solid']"); ready(page); page.wait_for_function(f"() => {PAINTING}.parts.size > 5 && !{PAINTING}.waiting.length", timeout=20000)
    page.click("#stage-open"); page.wait_for_function(f"() => {EYE}.byTurning && {EYE}.inside && !{EYE}.move", timeout=15000); page.wait_for_timeout(400)
    free, meshes, table = page.evaluate(SHOWN), page.evaluate(MESHES), page.evaluate(TABLE); one = next(o for o in page.evaluate(SIGNS) if o["slice"] == 6); touch(one["x"], one["y"]); held, before = page.evaluate(HELD), page.evaluate(SHOWN)
    check(held and held["slice"] == 6 and words(page) == "Square: assignment. Line 10, “text = Path(path).read_text()”. Tap it again to look inside. Turn to go round it, pinch to move on." and "st-inside" in before and "st-inside" not in free and "st-out" not in before and "st-disco" not in before, "inside a motif: a motif that is held can be opened", [held, words(page), before, free])
    # it unrolls, and then all of it is in view where the tablet points
    page.wait_for_timeout(700); page.evaluate(LOG); page.touchscreen.tap(280, 210); page.wait_for_function(INSIDE + " && window.rolled.length > 1", timeout=15000); page.wait_for_timeout(300)
    tiles, seen, rolled = page.evaluate(SIGNS), page.evaluate(SHOWN), page.evaluate("window.rolled")
    check(rolled[0] == -1 and rolled[-1] is None and rolled[:-1] == sorted(rolled[:-1]) and max(rolled[:-1]) < 27 and len(tiles) == len(LINE) == 27 and [t["slice"] for t in tiles] == list(range(27)) and all(t["ahead"] for t in tiles) and abs(min(t["x"] for t in tiles) + max(t["x"] for t in tiles) - 560) < 90, "inside a motif: tapped again it opens, and a tile for every character is in view", [rolled, len(tiles), [t for t in tiles if not t["ahead"]][:3]])
    check(words(page) == "Line 10, opened: a tile for every character. Tap one to see what it stands for." and "st-out" in seen and not {"st-inside", "st-play", "st-share"} & set(seen) and page.evaluate(HELD) is None and "statement" in page.get_attribute("#stage-hand", "aria-label"), "inside a motif: it says where one is, and offers the way back", [words(page), seen])
    others = page.evaluate(f"{PAINTING}.group.children.filter((m) => m.visible).length - {PAINTING}.parts.size")
    check(tiles[0]["x"] < tiles[5]["x"] and tiles[0]["y"] < tiles[26]["y"] - 40 and others == 0 and not page.evaluate("document.querySelector('[slop-room]').components['slop-room'].rug.visible"), "inside a motif: it is read like text, and nothing else is there", [tiles[0], tiles[5], tiles[26], others])
    # each tile says what it is; in another pattern it is the same one that is held
    for k, said in [(6, "The character a, in the name Path."), (9, "The sign (, which opens a bracket."), (24, "The character t, in the name read_text.")]:
        tablet.pinch(100, 104); page.evaluate(f"{EYE}.stand([0, 0, 0])"); page.wait_for_timeout(300); spot = page.evaluate(SIGNS)[k]; touch(spot["x"], spot["y"]); now = page.evaluate(HELD)
        check(now and now["slice"] == k and now["off"] < 0.03 and words(page).startswith(said) and "look inside" not in words(page), f"inside a motif: tile {k} says that it is {LINE[k]}", [now, words(page), spot])
    APART = f"() => {{ const all = [...{PAINTING}.parts.values()].flatMap((m) => m.userData.crowd), at = (k) => all.find((o) => o.slice === k).at; return at(0)[1] - at(26)[1]; }}"      # from the first row to the last
    ribbon, wide = page.evaluate(SHAPES), page.evaluate(APART); page.click("#st-more"); page.click("label[for='solid-stitches']"); page.click("#st-more"); page.wait_for_function(INSIDE, timeout=15000); page.wait_for_timeout(300); now = page.evaluate(HELD); there = page.evaluate(SIGNS)[24]; stitched, close = page.evaluate(SHAPES), page.evaluate(APART)
    check(ribbon.count("code ribbon") == ribbon.count("|") + 1 and stitched.count("code stitches") == stitched.count("|") + 1 and now and now["slice"] == 24 and now["off"] < 0.03 and abs(there["x"] - 280) < 6 and abs(there["y"] - 210) < 6 and words(page).startswith("The character t, in the name read_text"), "inside a motif: in the other patterns too, with the same tile in the middle", [now, there, words(page)])
    check(abs(close - wide) > 0.03, "inside a motif: without cloth its rows are laid out anew", [wide, close])
    page.click("#st-more"); page.click("label[for='solid-ribbon']"); page.click("#st-more"); page.wait_for_function(INSIDE, timeout=15000); tablet.pinch(100, 160); page.wait_for_timeout(400); check(page.evaluate(HELD) is None and page.evaluate(SHAPES) == ribbon and abs(page.evaluate(APART) - wide) < 1e-6 and words(page).startswith("Line 10, opened"), "inside a motif: a pinch lets it go", words(page))
    # what is saved is the statement, and there is no film of it
    page.click("#st-more"); page.click("#st-save"); page.wait_for_selector("#save-box[open]", timeout=5000); told = page.inner_text("#save-what") + page.inner_text("#save-print-what"); film = page.is_visible("#save-film")
    with page.expect_download(timeout=60000) as got_model:
        page.click("#save-model")
    model = pathlib.Path(got_model.value.path()).read_bytes(); gltf = json.loads(model[20:20 + struct.unpack("<I", model[12:16])[0]]); corners = sum(gltf["accessors"][q["indices"]]["count"] for m in gltf["meshes"] for q in m["primitives"]); page.click("#save-close"); page.click("#st-more")
    check(got_model.value.suggested_filename == "statement-3d.glb" and "of the statement" in told and "Its rows do not touch" in told and not film and corners == page.evaluate(f"[...{PAINTING}.parts.values()].reduce((n, m) => n + m.geometry.index.count, 0)"), "inside a motif: what is saved is the statement", [got_model.value.suggested_filename, told, film, corners])
    # and back out: the motif is held as it was, whichever way the tablet points by now, and the program did not have to be built again
    tablet.turn(50); page.wait_for_timeout(500); page.click("#st-out"); page.wait_for_function(f"() => !{EYE}.move", timeout=15000); page.wait_for_timeout(300); now, after = page.evaluate(HELD), page.evaluate(SHOWN)
    check(now and now["slice"] == 6 and now["off"] < 0.03 and abs(now["far"] - held["far"]) < 0.01 and page.evaluate(MESHES) == meshes and page.evaluate(TABLE) == table and after == before and words(page).startswith("Square: assignment. Line 10"), "inside a motif: out again, the same motif is in the middle, and the program is as it was", [now, held, after, page.evaluate(MESHES) == meshes, page.evaluate(TABLE) == table, words(page)])
    page.click("#st-play"); page.wait_for_function(PLAYS, arg="Stop", timeout=10000); page.wait_for_function(f"() => ({SIGN})().k === 7", timeout=15000); page.click("#st-play"); check(page.inner_text("#st-play") == "Play", "inside a motif: afterwards the program plays from there")
    # Done from inside leads to the whole program
    one = next(o for o in page.evaluate(SIGNS) if o["ahead"]); touch(one["x"], one["y"]); page.click("#st-inside"); page.wait_for_function(INSIDE, timeout=15000); inner = page.evaluate(MESHES); page.click("#stage-close"); page.wait_for_timeout(500)
    check(inner != meshes and page.evaluate(MESHES) == meshes and page.inner_text("#stage-open") == "Step inside" and page.is_visible("#stage-example") and page.evaluate("document.querySelector('[slop-room]').components['slop-room'].rug.visible") and not errors, "inside a motif: Done leads back to the page, with the whole program on it", errors[:2])
    page.close(); context.close()
    # with a mouse and keys; in the disco; from outside; and of a very long statement what there is room for
    context, page = new(700, 460); page.goto(URL); page.wait_for_selector("#pattern img", timeout=30000); page.click("label[for='code-solid']"); ready(page); page.wait_for_function(f"() => {PAINTING}.parts.size > 5 && !{PAINTING}.waiting.length", timeout=20000)
    page.click("#stage-open"); page.wait_for_function(f"() => {EYE}.inside && !{EYE}.move", timeout=15000); page.wait_for_timeout(300)
    one = next(o for o in page.evaluate(SIGNS) if o["slice"] == 7); page.mouse.click(one["x"], one["y"]); page.wait_for_function(f"() => {EYE}.around && !{EYE}.move", timeout=15000); page.wait_for_timeout(500); told = words(page); LOOKS = f"() => [{EYE}.yaw, {EYE}.pitch, {EYE}.inside]"
    page.mouse.move(350, 200, steps=4); page.wait_for_timeout(600); ahead = page.evaluate(LOOKS); page.mouse.click(350, 200); page.wait_for_function(INSIDE + f" && !{EYE}.around", timeout=15000); page.wait_for_timeout(300); tiles = page.evaluate(SIGNS)
    check("Click to look inside. Move the mouse to go round it" in told and len(tiles) == len("data=json.loads(text)") and all(t["ahead"] for t in tiles) and words(page).startswith("Line 11, opened"), "inside a motif: a second click opens it as well", [told, words(page), len(tiles)])
    page.keyboard.press("Enter"); page.wait_for_function(f"() => !{EYE}.move", timeout=15000); page.wait_for_timeout(800); near = page.evaluate(HELD)
    page.evaluate("document.exitPointerLock()"); page.wait_for_timeout(900)
    page.click("#st-disco"); page.wait_for_timeout(1500); page.wait_for_function(f"() => {DISCO}.lights.beams.geometry.instanceCount > 0 && {PAINTING}.crowded", timeout=10000); lit = page.evaluate(f"[{DISCO}.lights.beams.geometry.instanceCount, {DISCO}.much]"); page.click("#st-disco")
    page.click("#st-more"); page.click("#st-view"); page.wait_for_function(f"() => !{EYE}.inside && !{EYE}.move", timeout=15000); page.wait_for_timeout(300); out = page.evaluate(SIGNS)
    check(lit[0] >= 20 and lit[1] == 1 and all(o["ahead"] for o in out), "inside a motif: there is a disco, and a view from outside", [lit, near, [o for o in out if not o["ahead"]][:2]])
    page.focus("#stage-hand"); page.keyboard.press("Escape"); page.wait_for_function(f"() => !{EYE}.move && {PAINTING}.parts.size > 5", timeout=15000); now, again = page.evaluate(HELD), page.evaluate(LOOKS); page.keyboard.press("Escape"); page.wait_for_timeout(300); free = page.evaluate(HELD); full = page.evaluate("document.getElementById('stage').classList.contains('full')"); page.keyboard.press("Escape"); page.wait_for_timeout(400)
    check(now and now["slice"] == 7 and free is None and full and not page.evaluate("document.getElementById('stage').classList.contains('full')"), "inside a motif: Escape goes back one step at a time", [now, free, full])
    check(again[2] is True and abs(again[0] - ahead[0]) < 0.01 and abs(again[1] - ahead[1]) < 0.01 and abs(ahead[0]) + abs(ahead[1]) > 0.05, "inside a motif: one comes back out where one went in, looking the same way", [ahead, again])
    page.is_visible("#code") or page.click("#code-box summary"); page.fill("#code", "words = [" + ", ".join(f'"w{i}"' for i in range(200)) + "]\n"); page.wait_for_function(f"() => {PAINTING}.parts.size === 1", timeout=10000); page.click("#stage-open"); page.wait_for_function(f"() => {EYE}.inside && !{EYE}.move", timeout=15000); page.wait_for_timeout(300)
    one = page.evaluate(SIGNS)[0]; page.mouse.click(one["x"], one["y"]); page.wait_for_function(f"() => {EYE}.around && !{EYE}.move", timeout=15000); page.wait_for_timeout(800); page.keyboard.press("Enter"); page.wait_for_function(INSIDE + f" && !{EYE}.around", timeout=40000); page.wait_for_timeout(300); tiles = page.evaluate(SIGNS)
    check(len(tiles) == 960 and all(t["ahead"] for t in tiles) and words(page).startswith("Line 1, opened: the first 960 of its 1,297 tiles.") and not errors, "inside a motif: of a very long statement it shows what there is room for, and says so", [len(tiles), words(page), errors[:2]])
    page.close(); context.close()
    # for someone who asks for less motion it is there at once
    context, page = new(480, 360, reduced_motion="reduce"); page.goto(URL); page.wait_for_selector("#pattern img", timeout=30000); page.click("label[for='code-solid']"); ready(page); page.wait_for_function(f"() => {PAINTING}.parts.size > 5 && !{PAINTING}.waiting.length", timeout=20000); page.click("#stage-open"); page.wait_for_timeout(700)
    one = next(o for o in page.evaluate(SIGNS) if o["slice"] == 6); page.mouse.click(one["x"], one["y"]); page.wait_for_timeout(900); page.evaluate("document.exitPointerLock()"); page.evaluate(LOG); at_once = page.evaluate(f"() => {{ document.getElementById('st-inside').click(); return [{PAINTING}.upTo, {EYE}.move]; }}"); page.wait_for_timeout(600); there = page.evaluate(SIGNS); rolled = page.evaluate("window.rolled"); out = page.evaluate(f"() => {{ document.getElementById('st-out').click(); return [{PAINTING}.upTo, {EYE}.move, !!{EYE}.around]; }}")
    check(at_once == [None, None] and set(rolled) == {None} and len(there) == 27 and out == [None, None, True], "inside a motif: with less motion nothing flies or unrolls", [at_once, rolled, len(there), out])
    page.close(); context.close()

    # ---- hear your code: the program plays on the stage, each sign shines as it is heard, and the view goes along
    context, page = new(420, 560, touch=True); page.goto(URL); page.wait_for_selector("#pattern img", timeout=30000); page.click("label[for='code-solid']"); ready(page); page.wait_for_function(f"() => {PAINTING}.parts.size > 5 && !{PAINTING}.waiting.length", timeout=20000)
    page.click("#stage-example"); page.wait_for_function(f"() => {EYE}.inside && {PAINTING}.heard > 0", timeout=15000); went = []; named = set()
    for _ in range(12):
        page.wait_for_timeout(500); now = page.evaluate(SIGN); there = next((o for o in page.evaluate(SIGNS) if o["slice"] == now["k"]), None); named.add(words(page)); went.append([now["k"], now["heard"], round(now["last"]), bool(there and there["ahead"]), round(there["far"], 1) if there else None])
    check([w[0] for w in went] != sorted({w[0] for w in went}, reverse=True) and went[-1][0] > went[0][0] + 6 and all(0 <= w[1] - w[2] < 14 for w in went), "hear your code: the signs are played one after another, when they are heard", went)
    check(sum(w[3] for w in went) >= 10 and all(w[4] and 1.5 < w[4] < 7 for w in went), "hear your code: the view goes along with what is heard", went)
    check({"load_items", "total_value"} <= named and page.inner_text("#st-play") == "Stop" and page.is_visible("#st-play"), "hear your code: it says which function is heard, and Stop is within reach", sorted(named))
    page.click("#st-play"); last = page.evaluate(SIGN)["last"]; page.wait_for_timeout(1300); check(page.inner_text("#st-play") == "Play" and page.evaluate(SIGN)["last"] == last, "hear your code: Stop ends it")
    # from one sign on; and what is played shines and swells
    page.click("#stage-close"); page.wait_for_timeout(200); page.select_option("#jump", label="report"); page.wait_for_function(f"() => {EYE}.inside && !{EYE}.move", timeout=15000); page.wait_for_timeout(500); star = [o for o in page.evaluate(SIGNS) if o["kind"] == "star" and o["ahead"]][-1]
    tablet = Tablet(context, page, 420, 560, 0); tablet.fingers("touchStart", (1, star["x"], star["y"])); time.sleep(0.04); tablet.fingers("touchEnd"); page.wait_for_function(f"() => {EYE}.around && !{EYE}.move && {DARK}.wools.dials.apart.value > 0.97", timeout=20000); page.evaluate(SEE)
    lit = f"""(k) => {{ const p = {PAINTING}, d = {DISCO}.lights.dials; see('at rest', 0); p.hear(0, 0, 999); p.strike(k, 0); d.now.value = 0.1; see('played', 0); d.now.value = 40; see('long ago', 0); p.hear(null); return [outline('at rest').many, outline('played').many, outline('long ago').many, apart('at rest', 'played'), apart('at rest', 'long ago')]; }}"""
    dark = page.evaluate(lit, star["slice"]); page.evaluate("document.getElementById('sky-paper').click()"); page.wait_for_function(f"() => {DARK}.much === 0", timeout=20000); day = page.evaluate(lit, star["slice"]); page.evaluate("document.getElementById('sky-night').click()"); page.wait_for_function(f"() => {DARK}.much === 1", timeout=20000)
    check(dark[1] > dark[0] * 1.3 and abs(dark[2] - dark[0]) < dark[0] * 0.05, "hear your code: a sign shines as it is heard, and goes back", dark)
    check(day[3] > 4 and day[4] < 0.5, "hear your code: and it swells, by day as well, when nothing glows", day)
    check(page.inner_text("#st-play") == "Play from here", "hear your code: from the sign that is held it can be played on"); page.click("#st-play"); page.wait_for_timeout(700); now = page.evaluate(SIGN)
    check(now["k"] >= star["slice"] and now["heard"] >= now["first"] - 8 and page.evaluate(HELD) is None and words(page) == "report", "hear your code: it begins with that sign", [now, star, words(page)])
    page.click("#stage-close"); last = page.evaluate(SIGN)["last"]; page.wait_for_timeout(1300); check(page.evaluate(SIGN)["last"] == last and page.is_visible("#stage-example"), "hear your code: Done ends it too")
    # round after round in the disco, and once without it
    if not page.evaluate("document.getElementById('code-box').open"):
        page.click("#code-box summary")
    page.fill("#code", "a = 1\nb = 2\nc = a\n"); page.wait_for_function(f"() => {PAINTING}.parts.size === 1 && !{PAINTING}.waiting.length", timeout=15000); page.click("#st-disco"); page.click("#play"); page.wait_for_function(f"() => {PAINTING}.past >= 16", timeout=15000)
    check(page.inner_text("#play") == "Stop" and page.evaluate(SIGN)["last"] >= 16, "hear your code: in the disco it goes on, round after round", page.evaluate(SIGN))
    page.click("#st-disco"); page.wait_for_function("() => document.getElementById('play').textContent === 'Play'", timeout=12000); page.click("#play"); page.wait_for_timeout(300); one = page.inner_text("#play"); page.wait_for_function("() => document.getElementById('play').textContent === 'Play'", timeout=9000)
    check(one == "Stop" and page.evaluate(f"{PAINTING}.past") == 0, "hear your code: without the disco it is played once")
    # loops in loops can take longer than the five minutes that are played: what comes after them can still be played from
    page.fill("#code", "".join(f"def {name}():\n" + "".join("    " * (i + 1) + f"for {v} in {v}0:\n" for i, v in enumerate("abcde")) + ("    " * 6 + f"step({name})\n") * 20 for name in ("first", "second", "third")) + "def last(x):\n    y = x\n    return y\n")
    page.wait_for_function("() => document.getElementById('jump').options.length === 5", timeout=9000); page.wait_for_function(f"() => {PAINTING}.parts.size > 5 && !{PAINTING}.waiting.length", timeout=20000); page.select_option("#jump", label="last"); page.wait_for_function(f"() => {EYE}.inside && !{EYE}.move", timeout=15000); page.wait_for_timeout(500)
    star = [o for o in page.evaluate(SIGNS) if o["kind"] == "star"][-1]; tablet.fingers("touchStart", (1, star["x"], star["y"])); time.sleep(0.04); tablet.fingers("touchEnd"); page.wait_for_function(f"() => {EYE}.around", timeout=9000); page.click("#st-play"); page.wait_for_timeout(1500); now = page.evaluate(SIGN)
    check(now["k"] >= star["slice"] and now["heard"] < 20 and words(page) == "last", "hear your code: what comes after five minutes can be played from its own function on", [now, star, words(page)]); page.click("#stage-close")
    page.close(); context.close()

    # ---- live music: the disco falls into step with a band that the microphone hears, and each symbol shines with its own note
    context, page = new(420, 620, script=MAKER + BAND); page.goto(URL + "#sound"); ready(page); page.locator("#stage-view").scroll_into_view_if_needed(); page.wait_for_timeout(300)
    PRESSED = "(document.getElementById('st-live').getAttribute('aria-pressed') === 'true')"; LIVE = f"(async () => {{ await new Promise((go) => requestAnimationFrame(go)); const d = {DISCO}, m = d.music, {{ live, tones }} = d.lights.dials; return {{ on: d.on, live: live.value, tones: [...tones.value], bpm: m && m.bpm, beat: d.beat, off: window.drum ? drum(d.beat) : 0 }}; }})()"
    # Under load the sound can reach the page with short gaps in it, which shift all that follows. So the light is compared with the drum as it was heard: a low thump, after everything higher is filtered out
    DRUM = f"""() => {{ const m = {DISCO}.music, push = m.push.bind(m), late = []; let came = 0, low = 0, lower = 0, hush = 0, last = 0;
      m.push = (samples, now) => {{ push(samples, now); for (let i = 0; i < samples.length; i++) {{ low += (samples[i] - low) * 0.01; lower += (low - lower) * 0.01; if (hush > 0) hush--; else if (Math.abs(lower) > 0.08) {{ last = came + i; hush = m.given * 0.3; }} }}
        came += samples.length; late.push([now, now - came / m.given]); while (late[0][0] < now - 2) late.shift(); }};
      window.drum = (beat) => {{ const since = performance.now() / 1000 - Math.min(...late.map((v) => v[1])) - last / m.given + 0.012, off = beat - since * 116 / 60; return Math.abs(off - Math.round(off)); }}; }}"""
    page.click("#st-live"); page.wait_for_function(f"() => {DISCO}.music", timeout=9000); said = words(page); page.evaluate(DRUM)
    check(page.evaluate(PRESSED) and page.evaluate(f"{PAINTING}.parts.size") > 5 and page.is_checked("#sky-night") and page.get_attribute("#st-disco", "aria-pressed") == "true", "live music: where nothing is painted, the example dances")
    check(said.startswith("Listening to the room. Play music on another device, or make some:"), "live music: it says what to do", said)
    page.wait_for_function("() => /^In step: \\d+ beats a minute\\.$/.test(document.getElementById('stage-say').textContent)", timeout=20000); told = int(re.search(r"\d+", words(page))[0]); page.wait_for_timeout(1500)
    many = [page.evaluate(LIVE) for _ in range(12) if page.wait_for_timeout(230) is None]; off = [m["off"] for m in many]      # each was read right after a picture was made
    check(abs(told - 116) <= 2 and sum(off) / len(off) < 0.12, "live music: it finds the beat, says how fast it is, and keeps to it", [told, [round(v, 2) for v in off]])
    loud = [sum(m["tones"][n] for m in many) / len(many) for n in range(12)]
    check(min(loud[n] for n in (9, 0, 4)) > 0.2 and max(v for n, v in enumerate(loud) if n not in (9, 0, 4)) < 0.1 and many[-1]["live"] > 0.95, "live music: the notes of the chord shine, and no others", [round(v, 2) for v in loud])
    page.evaluate(SEE); lit = page.evaluate(f"""() => {{ const {{ live, tones }} = {DISCO}.lights.dials, had = [...tones.value], all = []; for (let n = -1; n < 12; n++) {{ tones.value.fill(0); if (n >= 0) tones.value[n] = 1; see('n' + n, 3); if (n >= 0) all.push(apart('n-1', 'n' + n)); }} tones.value.set(had); return all; }}""")
    names = set(page.evaluate(f"[...{PAINTING}.parts.values()].flatMap((m) => m.userData.crowd).map((o) => o.name)")) - {12}
    check(all((v > 0.15) == (n in names) for n, v in enumerate(lit)), "live music: a symbol shines when its own note sounds, and the others do not", [[round(v, 2) for v in lit], sorted(names)])
    step = page.evaluate(f"""() => {{ const {{ live, tight, swing }} = {DISCO}.lights.dials, had = [live.value, tight.value, swing.value], out = []; live.value = 0; swing.value = 1; for (const all of [0, 1]) {{ tight.value = all; for (const b of [8, 8.5]) {{ see(all + ' ' + b, b, {{ beams: false }}); out.push(bright(all + ' ' + b)); }} }} [live.value, tight.value, swing.value] = had; return [...out, ...had]; }}""")
    check(step[2] - step[3] > (step[0] - step[1]) * 1.5 and step[2] - step[3] > 1 and step[5] > 0.95, "live music: all of them pulse together on the beat, also what was sung between two", [round(v, 2) for v in step])
    # it ends when it is pressed again, with the disco, out of sight, and when the page is put away; and the microphone is given back each time
    CLOSED = f"() => {{ const ended = band.stream.getTracks().every((t) => t.readyState === 'ended'); return ended && !{DISCO}.music && !{PRESSED}; }}"
    page.click("#st-live"); page.wait_for_function(CLOSED, timeout=5000); page.wait_for_function(f"() => {DISCO}.lights.dials.live.value === 0", timeout=15000); was = page.evaluate(f"{DISCO}.beat"); page.wait_for_timeout(500)
    check(page.evaluate(f"{DISCO}.on") and page.evaluate(f"{DISCO}.beat") != was, "live music: pressed again it ends, the microphone is given back, and the disco goes on by itself")
    for what, end in [("turning the disco off", lambda: page.click("#st-disco")), ("scrolling away", lambda: page.evaluate("scrollTo(0, document.documentElement.scrollHeight)")), ("putting the page away", lambda: page.evaluate("() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); delete document.hidden; }")), ("Play", lambda: page.click("#play"))]:
        page.locator("#stage-view").scroll_into_view_if_needed(); page.wait_for_timeout(250); page.click("#st-live"); page.wait_for_function(f"() => {DISCO}.music", timeout=9000); end()
        try:
            page.wait_for_function(CLOSED, timeout=5000); ended = True
        except Exception:
            ended = False
        check(ended, f"live music: {what} ends it")
    page.click("#play")
    # for a program, in the whole window; Done ends it
    page.click("label[for='mode-read']"); page.click("label[for='code-solid']"); page.wait_for_function(f"() => [...{PAINTING}.parts.values()].some((m) => m.userData.key.startsWith('code')) && !{PAINTING}.waiting.length", timeout=20000); page.click("#stage-open"); page.wait_for_function(f"() => {EYE}.inside && !{EYE}.move", timeout=15000)
    page.click("#st-more"); page.click("#st-live"); page.wait_for_function(f"() => {DISCO}.music && {DISCO}.music.bpm > 0", timeout=15000)
    check(abs(page.evaluate(f"{DISCO}.music.bpm") - 116) < 3 and page.evaluate(PRESSED) and page.is_visible("#st-live") and not page.is_visible("#st-save") and page.get_attribute("#st-disco", "aria-pressed") == "true", "live music: a program dances to it as well, and the button that ends it stays in reach"); page.click("#stage-close"); page.wait_for_function(CLOSED, timeout=5000)
    page.close(); context.close()
    context, page = new(400, 520, reduced_motion="reduce", script=MAKER + BAND); page.goto(URL + "#sound"); ready(page); page.locator("#stage-view").scroll_into_view_if_needed(); page.wait_for_timeout(300); page.click("#st-live"); page.wait_for_function(f"() => {DISCO}.music", timeout=9000); said = words(page); page.wait_for_timeout(1500); had = page.evaluate(LIVE)
    check("asks for less motion, so nothing moves, but each symbol shines" in said and had["beat"] == 0 and max(had["tones"][:12]) > 0.3, "live music: where less motion is asked for nothing moves, and the symbols still shine", [said, had]); page.close(); context.close()

    # ---- a computer: the mouse, a sound file, the brush that is pressed
    context, desk = new(640, 480)
    desk.goto(URL + "#sound"); ready(desk)
    desk.set_input_files("#sound-file", str(SONG))
    desk.wait_for_function("() => document.getElementById('sound-status').textContent.startsWith('Read ')", timeout=20000)
    check(desk.inner_text("#sound-status").endswith("step inside and choose “Paint with eight-notes.wav”.") and stats(desk)[1:3] == ["1stroke", "8notes"] and desk.inner_text("#note").startswith("Nobody has painted this sound yet"), "a sound file: it is laid around the painter until somebody paints with it", [desk.inner_text("#sound-status"), stats(desk), desk.inner_text("#note")])
    laid = desk.evaluate(SHAPES)
    # the black thread between the sounds: only stitches and ornaments have one, and it can be taken away
    hidden = not desk.is_visible("#st-thread-tick"); desk.click("label[for='solid-stitches']"); tied = desk.evaluate(SHAPES)
    BLACK = f"() => {{ const p = {PAINTING}; p.finish(); let n = 0; for (const m of p.parts.values()) n += m.geometry.index.count / 36; return n; }}"
    offered, blocks = desk.is_visible("#st-thread-tick"), desk.evaluate(BLACK); desk.click("#st-thread"); loose, fewer = desk.evaluate(SHAPES), desk.evaluate(BLACK)
    check(hidden and offered and "unthreaded" not in tied and loose.count("unthreaded") == loose.count("|") + 1 and fewer < blocks - 20, "the black thread: the switch is there for stitches, not for the ribbon, and takes the thread away", [hidden, offered, blocks, fewer])
    desk.reload(); ready(desk)
    check(not desk.is_checked("#st-thread") and desk.is_checked("#solid-stitches"), "the black thread: the choice is kept in this browser")
    desk.set_input_files("#sound-file", str(SONG)); desk.wait_for_function("() => document.getElementById('sound-status').textContent.startsWith('Read ')", timeout=20000)
    check(desk.evaluate(SHAPES) == loose, "the black thread: a new sound is laid without it too")
    desk.click("#save"); desk.wait_for_selector("#save-box[open]", timeout=5000)
    check("holds the patterns together" in desk.inner_text("#save-print-what") and "solid middle" not in desk.inner_text("#save-print-what"), "the black thread: the box for saving says that the file for a printer has it all the same", desk.inner_text("#save-print-what"))
    desk.click("#save-close"); bare, _ = painted(desk, "#sound-share")
    elsewhere, friend = new(400, 360); friend.goto(bare); ready(friend); friend.wait_for_timeout(300)
    check(friend.evaluate(SHAPES) == loose and not friend.is_checked("#st-thread"), "the black thread: a link opens the painting without it")
    elsewhere.close(); desk.click("#st-thread"); check(desk.evaluate(SHAPES) == tied, "the black thread: and it comes back"); desk.click("label[for='solid-ribbon']")
    check(laid.count("|") >= 5 and laid.count("ribbon") == laid.count("|") + 1, "a sound file: the ribbon is on the stage", laid[:200])
    desk.click("label[for='solid-ornaments']"); solid = desk.evaluate(SHAPES)
    desk.click("#save"); desk.wait_for_selector("#save-box[open]", timeout=5000); check("solid middle" in desk.inner_text("#save-print-what"), "ornaments: the box for saving says that they are filled for a printer", desk.inner_text("#save-print-what")); desk.click("#save-close")
    desk.click("label[for='solid-stitches']"); raised = desk.evaluate(SHAPES)
    desk.click("label[for='solid-ribbon']")
    check(solid.count("ornaments") == solid.count("|") + 1 and raised.count("stitches") == raised.count("|") + 1 and desk.evaluate(SHAPES) == laid, "the three patterns: each takes the whole painting, and going back gives the first one again")
    # flat is one tap away, and back
    desk.click("label[for='draw-flat']")
    desk.wait_for_function("() => document.querySelectorAll('#pattern img').length > 0 && document.getElementById('drawing').hidden", timeout=20000)
    check(not desk.is_visible("#stage") and desk.is_visible("#opt-look") and desk.is_visible("#mic-start") and desk.inner_text("#save") == "Save" and stats(desk)[1:3] == ["1phrase", "8notes"], "Flat: the same sound as a flat drawing", stats(desk))
    desk.click("label[for='draw-solid']")
    check(desk.is_visible("#stage") and not desk.is_visible("#pattern") and desk.evaluate(SHAPES) == laid, "In 3D: and back again")
    # play: it grows as it is heard
    desk.click("#play"); desk.wait_for_timeout(1700)
    going = desk.evaluate(f"() => ({{ text: document.getElementById('play').textContent, at: {PAINTING}.upTo, seen: [...{PAINTING}.parts.values()].filter((m) => m.visible).length, all: {PAINTING}.parts.size }})")
    check(going["text"] == "Stop" and 5 <= going["at"] <= 24 and going["seen"] < going["all"], "Play: the painting grows while it is heard", going)
    desk.wait_for_function("() => document.getElementById('play').textContent === 'Play'", timeout=15000)
    check(desk.evaluate(f"{PAINTING}.upTo === null && [...{PAINTING}.parts.values()].every((m) => m.visible)"), "Play: when it is over, all of it is there")
    # the mouse turns the view; a click hands it over
    desk.click("#stage-open"); desk.wait_for_function(f"() => {EYE}.inside && !{EYE}.move", timeout=15000)
    before = desk.evaluate(f"{EYE}.want.yaw"); desk.mouse.move(300, 200); desk.mouse.down(); desk.mouse.move(400, 150, steps=4); desk.mouse.up()
    dragged = [round(math.degrees(v), 1) for v in desk.evaluate(f"[{EYE}.want.yaw, {EYE}.want.pitch]")]
    check(abs(dragged[0] - math.degrees(before) - 12.5) < 0.3 and abs(dragged[1] - 6.2) < 0.3, "the mouse: dragging it pushes the view the way it goes", dragged)
    desk.mouse.click(320, 200); desk.wait_for_function("() => document.pointerLockElement && document.pointerLockElement.id === 'stage-hand'", timeout=5000)
    desk.evaluate("() => { for (let i = 0; i < 10; i++) document.getElementById('stage-hand').dispatchEvent(new PointerEvent('pointermove', { movementX: 10, movementY: 0, pointerId: 1, pointerType: 'mouse', bubbles: true })); }")
    steered = math.degrees(desk.evaluate(f"{EYE}.want.yaw"))
    check(words(desk).startswith("The mouse steers.") and abs(steered - dragged[0] - 12.5) < 0.3, "the mouse: after a click it steers without being held", [words(desk), steered])
    desk.keyboard.press("Escape")
    check(desk.evaluate("document.getElementById('stage').classList.contains('full')"), "Escape gives the mouse back before it closes the stage")
    desk.evaluate("document.exitPointerLock()"); desk.wait_for_function("() => !document.pointerLockElement", timeout=5000)
    # the wheel and the plus and minus keys go forward and back
    at = desk.evaluate(PLACE); desk.mouse.wheel(0, -120); desk.wait_for_timeout(500); nearer = desk.evaluate(PLACE); desk.mouse.wheel(0, 120); desk.wait_for_timeout(500); again = desk.evaluate(PLACE)
    check(math.hypot(*at) < 0.01 and abs(math.hypot(*nearer) - 0.55) < 0.03 and math.hypot(*again) < 0.02, "the wheel: from inside it goes forward and back", [at, nearer, again])
    # a pinch on a trackpad: a wheel with Ctrl in most browsers, events of its own in Safari
    pinched = []
    for told in ["for (let i = 0; i < 10; i++) document.getElementById('stage-hand').dispatchEvent(new WheelEvent('wheel', { deltaY: -100 * Math.log(2) / 10, ctrlKey: true, bubbles: true, cancelable: true }))", "for (const [type, scale] of [['gesturestart', 1], ['gesturechange', 1.5], ['gesturechange', 2]]) { const e = Object.assign(new Event(type, { bubbles: true, cancelable: true }), { scale }); document.body.dispatchEvent(e); if (!e.defaultPrevented) throw new Error('the page would grow'); }"]:
        desk.evaluate(f"{EYE}.stand([0, 0, 0])"); desk.evaluate("() => { " + told + " }"); desk.wait_for_timeout(500); pinched.append(round(math.hypot(*desk.evaluate(PLACE)), 2))
    check(all(abs(v - 2) < 0.02 for v in pinched), "a pinch on a trackpad: twice as far apart is two metres, as on the glass", pinched)
    desk.evaluate(f"{EYE}.stand([0, 0, 0])"); desk.evaluate("document.getElementById('stage-hand').focus()"); desk.keyboard.down("+"); desk.wait_for_timeout(400); desk.keyboard.up("="); stopped = desk.evaluate(f"{EYE}.keys.size"); desk.wait_for_timeout(300); went = math.hypot(*desk.evaluate(PLACE)); desk.wait_for_timeout(300)
    check(stopped == 0 and went > 0.4 and abs(math.hypot(*desk.evaluate(PLACE)) - went) < 0.02, "the plus key: it goes forward until it is let go, even if Shift was let go first", [stopped, went, desk.evaluate(PLACE)])
    desk.keyboard.down("-"); desk.wait_for_timeout(300); desk.keyboard.up("-"); desk.wait_for_timeout(300); check(math.hypot(*desk.evaluate(PLACE)) < went, "the minus key goes back", desk.evaluate(PLACE))
    # a click on a symbol takes hold of it, and then the mouse goes round it without a button held. A second click lets it go, and so do the wheel and Escape
    desk.evaluate(f"() => {{ const e = {EYE}; e.stand([0, 0, 0]); e.want.yaw = e.want.pitch = 0; }}"); desk.wait_for_timeout(700)
    text = painted(desk)[0].split("#painting=")[1]; desk.click("#st-more"); spots = {name: at for name, at in desk.evaluate(WHERE, text).items() if name.startswith("medal") and 100 < at[0] < 540 and 100 < at[1] < 280}; name = min(spots, key=lambda n: spots[n][0])
    desk.mouse.click(*spots[name]); desk.wait_for_function("() => document.pointerLockElement", timeout=5000); desk.wait_for_timeout(1300); held = desk.evaluate(HELD); told = words(desk)
    check(held and name == f"medal {held['slice']}" and held["off"] < 0.02 and told.startswith("The note ") and told.endswith("Move the mouse to go round it, scroll to move on."), "a click on a symbol: the view goes to it, and the mouse steers", [name, held, told])
    desk.evaluate("() => { for (let i = 0; i < 10; i++) document.getElementById('stage-hand').dispatchEvent(new PointerEvent('pointermove', { movementX: 20, movementY: 5, pointerId: 1, pointerType: 'mouse', bubbles: true })); }"); desk.wait_for_timeout(600); round_it, (yaw, up, _) = desk.evaluate(HELD), desk.evaluate(VIEW)
    check(round_it and round_it["off"] < 0.03 and abs(round_it["far"] - held["far"]) < 0.01 and abs(yaw - 40.1) < 1 and abs(up + 10) < 1, "a click on a symbol: moving the mouse goes round it", [round_it, yaw, up])
    place = desk.evaluate(PLACE); desk.mouse.click(320, 200); desk.wait_for_timeout(300); check(desk.evaluate(HELD) is None and desk.evaluate("!!document.pointerLockElement") and math.dist(place, desk.evaluate(PLACE)) < 0.01, "a second click lets it go, and the mouse still steers")
    desk.evaluate("document.getElementById('stage-hand').focus()"); desk.keyboard.press("Enter"); desk.wait_for_timeout(1300); again = desk.evaluate(HELD); place = desk.evaluate(PLACE); desk.mouse.wheel(0, 120); desk.wait_for_timeout(500)
    check(again and desk.evaluate(HELD) is None and math.dist(place, desk.evaluate(PLACE)) > 0.3, "Enter takes hold of what is ahead, and the wheel lets it go", again)
    desk.evaluate("document.exitPointerLock()"); desk.wait_for_function("() => !document.pointerLockElement", timeout=5000); desk.wait_for_timeout(500); desk.keyboard.press("Enter"); desk.wait_for_timeout(400); again = desk.evaluate(HELD); desk.keyboard.press("Escape"); desk.wait_for_timeout(200)
    check(again and desk.evaluate(HELD) is None and desk.evaluate("document.getElementById('stage').classList.contains('full')"), "Escape lets go of a symbol before it closes the stage", again)
    desk.evaluate(f"{EYE}.stand([0, 0, 0])")
    # paint with the file, only while the button is held
    desk.click("label[for='brush-press']") if desk.is_visible("label[for='brush-press']") else (desk.click("#st-more"), desk.click("label[for='brush-press']"), desk.click("#st-more"))
    desk.click("#st-with"); began = time.time()
    check(words(desk).startswith("Hold the mouse button or the space bar to paint."), "the pressed brush: it says how", words(desk))
    down = False
    while time.time() - began < 9.2 and desk.inner_text("#st-go") == "Stop":
        t = time.time() - began; want = 1.6 < t < 3.3 or 5 < t < 6.4
        if want != down:
            desk.mouse.move(200, 200); desk.mouse.down() if want else desk.mouse.up(); down = want
        elif want:
            desk.mouse.move(200 + 90 * (t % 1.7), 200 + 20 * math.sin(3 * t))
        time.sleep(0.03)
    if down:
        desk.mouse.up()
    desk.wait_for_function("() => document.getElementById('st-go').textContent === 'Start painting'", timeout=20000)
    link, got = painted(desk)
    check(got and len(got["strokes"]) == 2 and 14 <= sum(n != "." for n in got["notes"]) + 0 <= 26 and set(got["notes"]) <= {".", *TUNE}, "the pressed brush: two presses are two strokes, and only what was heard meanwhile is laid", got and [got["strokes"], got["notes"]])
    # each stroke may keep its own pattern; undo takes one back
    if not desk.is_visible("#st-mix"):
        desk.click("#st-more")
    desk.click("#st-mix"); desk.click("label[for='solid-ornaments']")
    check("ornaments" not in desk.evaluate(SHAPES), "Only for new strokes: what is painted keeps its pattern")
    desk.click("#st-back"); desk.wait_for_timeout(200)
    _, less = painted(desk)
    check(less and less["strokes"] == got["strokes"][:1] and less["notes"] == got["notes"][:got["strokes"][0][1]], "Undo takes back the last stroke", less and less["strokes"])
    desk.click("#st-mix"); desk.click("label[for='solid-stitches']")
    # from outside, and the picture and the two 3D files
    desk.click("#st-view") if desk.is_visible("#st-view") else (desk.click("#st-more"), desk.click("#st-view"))
    desk.wait_for_function(f"() => !{EYE}.inside && !{EYE}.move", timeout=10000)
    check(desk.evaluate("document.querySelector('[slop-needle]').components['slop-needle'].group.visible === false") and words(desk) == "Drag to go round the painting, scroll to go nearer or further. Click a symbol to go round it.", "From outside: the needle is put away", words(desk))
    far = desk.evaluate(f"{EYE}.orbit.far"); desk.mouse.move(320, 200); desk.mouse.wheel(0, 240); desk.wait_for_timeout(200)
    check(desk.evaluate(f"{EYE}.orbit.far") > far * 1.1, "From outside: the wheel goes nearer and further")
    desk.screenshot(path=str(OUT / "stage-outside.png"))
    if not desk.is_visible("#st-save"):
        desk.click("#st-more")
    desk.click("#st-save"); desk.wait_for_selector("#save-box[open]", timeout=5000)
    check(desk.is_visible("#kofi") and desk.is_visible("#save-model") and desk.is_visible("#save-print") and not desk.is_visible("#save-chart"), "Save: the donation comes first, then the picture, the model and the file for a printer")
    kept = {}
    for button in ["#save-parts button", "#save-model", "#save-print"]:
        with desk.expect_download(timeout=30000) as got_file:
            desk.click(button)
        kept[got_file.value.suggested_filename] = pathlib.Path(got_file.value.path()).read_bytes()
        desk.wait_for_function("(b) => document.querySelector(b).textContent.endsWith(': saved')", arg=button, timeout=5000)
    png, glb, stl = (kept.get(n, b"") for n in ("sound-painting.png", "sound-painting.glb", "sound-painting.stl"))
    check(png[:8] == b"\x89PNG\r\n\x1a\n" and max(struct.unpack(">II", png[16:24])) == 3200, "Save: the picture is 3200 pixels along its longer side", list(kept))
    check(glb[:4] == b"glTF" and struct.unpack("<II", glb[4:12]) == (2, len(glb)) and len(stl) == 84 + 50 * struct.unpack("<I", stl[80:84])[0] > 5000, "Save: the 3D model and the file for a printer are whole", [len(glb), len(stl)])
    desk.click("#save-close")
    # Escape closes the stage, and the flat drawing has what was painted
    desk.keyboard.press("Escape"); desk.wait_for_timeout(300)
    check(not desk.evaluate("document.getElementById('stage').classList.contains('full')") and desk.evaluate("document.documentElement.style.overflow") == "", "Escape closes the stage")
    desk.click("label[for='draw-flat']")
    desk.wait_for_function("() => document.querySelectorAll('#pattern img').length > 0 && document.getElementById('drawing').hidden", timeout=20000)
    check(stats(desk)[1] == "1phrase" and float(stats(desk)[0].replace("seconds", "")) < 2.5, "Flat draws the sound that was painted with", stats(desk))
    desk.click("label[for='draw-solid']"); desk.wait_for_timeout(200)
    here = desk.evaluate(SHAPES); link, _ = painted(desk, "#sound-share")
    # the link opens the same painting elsewhere
    other, guest = new(520, 420)
    guest.goto(link); ready(guest); guest.wait_for_timeout(300)
    check(guest.evaluate(SHAPES) == here and guest.inner_text("#sound-status").startswith("Opened a shared painting") and guest.is_checked("#solid-stitches") and stats(guest) == stats(desk), "a painting's link: it opens as the same painting", [guest.inner_text("#sound-status"), stats(guest)])
    guest.click("#stage-open"); guest.wait_for_function(f"() => {EYE}.inside && !{EYE}.move", timeout=15000)
    held = guest.evaluate("location.hash").startswith("#painting="); guest.click("#st-back"); guest.wait_for_timeout(200)
    check(held and guest.evaluate("location.hash") == "#sound", "a painting's link: once the painting is changed, the address no longer holds it", guest.evaluate("location.hash"))
    guest.click("#stage-close"); check(words(guest) == "Nothing is painted yet." and stats(guest) == [], "Undo: after the only stroke there is nothing", [words(guest), stats(guest)])
    guest.goto("about:blank"); guest.goto(URL + "#painting=nothing"); ready(guest)
    check("does not hold a painting" in guest.inner_text("#sound-status") and guest.evaluate(f"{PAINTING}.parts.size") == 0, "a painting's link: one that is broken says so", guest.inner_text("#sound-status"))
    guest.goto("about:blank"); guest.goto(URL + "#sound=" + desk.evaluate("async () => { const { packSound } = await import('./sound.js'); return packSound([1, 2, 3].map(() => ({ kind: 'note', note: 60, hz: 261.6, db: -20, bright: 1 })), { look: 'line', teeth: 'top', align: 'left', spacing: 1, between: 2, margin: 0 }); }"))
    guest.wait_for_function("() => document.querySelectorAll('#pattern img').length > 0", timeout=20000)
    check(guest.is_checked("#draw-flat") and not guest.is_visible("#stage"), "a link to a flat drawing still opens flat")
    other.close(); desk.close(); context.close()

    # ---- a headset
    emulator = ROOT / "node_modules" / "iwer" / "build" / "iwer.min.js"
    if emulator.exists():
        context, worn = new(620, 400, script=MAKER + emulator.read_text() + "\n;(() => { const d = new IWER.XRDevice(IWER.metaQuest3); d.installRuntime({ forceInstall: true }); d.position.set(0, 1.55, 0); window.headset = d; })();")
        worn.goto(URL + "#sound"); ready(worn); worn.click("#stage-open"); worn.wait_for_function(f"() => {EYE}.inside && !{EYE}.move", timeout=15000)
        check(worn.is_visible("#st-headset"), "headset: where there is one, the stage offers it")
        worn.click("#st-more"); worn.click("label[for='brush-press']"); worn.click("#st-more"); worn.click("#st-headset")
        worn.wait_for_function(f"() => document.querySelector('a-scene').is('vr-mode') && {EYE}.worn", timeout=15000)
        began, down = time.time(), False
        while time.time() - began < 6.2:
            t = time.time() - began; a = math.radians(-24 * t) / 2; want = 1.4 < t < 3 or 4.2 < t < 5.8
            worn.evaluate(f"headset.quaternion.set(0, {math.sin(a)}, 0, {math.cos(a)})")
            if want != down:
                worn.evaluate("(v) => headset.controllers.right.updateButtonValue('trigger', v)", 1 if want else 0); down = want
            time.sleep(0.03)
        worn.evaluate("headset.controllers.right.updateButtonValue('trigger', 0)"); worn.wait_for_timeout(500)
        strokes = f"new Set([...{PAINTING}.parts.keys()].map((k) => k.split(' ')[0])).size"
        two = worn.evaluate(strokes)
        worn.evaluate("headset.controllers.right.updateButtonValue('squeeze', 1)"); worn.wait_for_timeout(400); worn.evaluate("headset.controllers.right.updateButtonValue('squeeze', 0)"); worn.wait_for_timeout(300)
        check(two == 2 and worn.evaluate(strokes) == 1, "headset: the trigger is the brush, and the grip takes a stroke back", [two, worn.evaluate(strokes)])
        turn = "(id) => { const r = document.getElementById(id); r.checked = true; r.dispatchEvent(new Event('change', { bubbles: true })); }"; worn.evaluate(turn, "sky-night"); worn.wait_for_timeout(2500)
        check(worn.evaluate("document.querySelector('[slop-night]').components['slop-night'].much") == 1 and worn.evaluate(f"{EYE}.worn") and not errors, "headset: night falls there too", errors[:2])
        worn.evaluate("document.getElementById('st-disco').click()"); worn.wait_for_timeout(2500)
        check(worn.evaluate(f"{DISCO}.much === 1 && {DISCO}.lights.beams.visible") and not errors, "headset: there is a disco too, with its beams", errors[:2]); worn.evaluate("document.getElementById('st-disco').click()"); worn.evaluate(turn, "sky-paper"); worn.wait_for_timeout(1500)
        worn.evaluate("(async () => { await document.querySelector('a-scene').exitVR(); })()"); worn.wait_for_function(f"() => !{EYE}.worn", timeout=10000)
        check(worn.inner_text("#st-go") == "Stop", "headset: taking it off leaves the painting going")
        worn.click("#st-go"); worn.wait_for_timeout(400); _, got = painted(worn)
        steps = [b - a for a, b in zip(got["yaw"], got["yaw"][1:])] if got else [0]
        check(got and len(got["strokes"]) == 1 and abs(sum(steps) / len(steps) - 3) < 1.2 and got["yaw"][0] > 25, "headset: it paints where the head points", got and got["yaw"])
        # a program is only looked at: no microphone, and the grip leaves alone what was painted before
        worn.click("#stage-close"); worn.click("label[for='mode-read']"); worn.click("label[for='code-solid']"); worn.wait_for_function(f"() => {PAINTING}.parts.size > 5 && !{PAINTING}.waiting.length", timeout=20000)
        worn.click("#stage-open"); worn.wait_for_function(f"() => {EYE}.inside && !{EYE}.move", timeout=15000); worn.click("#st-headset"); worn.wait_for_function(f"() => {EYE}.worn", timeout=15000)
        worn.evaluate("headset.controllers.right.updateButtonValue('squeeze', 1)"); worn.wait_for_timeout(400); worn.evaluate("headset.controllers.right.updateButtonValue('squeeze', 0)"); worn.wait_for_timeout(300)
        # the trigger opens the motif straight ahead, and its statement hangs where the head points; the trigger, or the grip, leads back out
        def press(button): worn.evaluate("(b) => headset.controllers.right.updateButtonValue(b, 1)", button); worn.wait_for_timeout(350); worn.evaluate("(b) => headset.controllers.right.updateButtonValue(b, 0)", button); worn.wait_for_timeout(350); worn.wait_for_function(f"() => !{PAINTING}.waiting.length && {PAINTING}.upTo === null", timeout=20000)
        CROWD = f"[...{PAINTING}.parts.values()].flatMap((m) => m.userData.crowd)"; whole = worn.evaluate(f"{CROWD}.length"); x, y, z = worn.evaluate(f"{CROWD}.find((o) => o.slice === 8).at"); yaw, pitch = math.atan2(x, -z), math.atan2(y - 1.55, math.hypot(x, z))
        worn.evaluate("([yaw, pitch]) => { const q = new AFRAME.THREE.Quaternion().setFromEuler(new AFRAME.THREE.Euler(pitch, -yaw, 0, 'YXZ')); headset.quaternion.set(q.x, q.y, q.z, q.w); }", [yaw, pitch]); worn.wait_for_timeout(900)
        marked = worn.evaluate("document.querySelector('[slop-needle]').components['slop-needle'].group.visible"); press("trigger"); tiles = worn.evaluate(f"{CROWD}.map((o) => o.at)"); ways = [math.atan2(p[0], -p[2]) for p in tiles]; press("trigger"); back = worn.evaluate(f"{CROWD}.length"); press("trigger"); again = worn.evaluate(f"{CROWD}.length"); press("squeeze")
        check(marked and len(tiles) == again == len('items=data["items"]') and abs(min(ways) + max(ways) - 2 * yaw) < 0.12 and max(ways) - min(ways) < 1.4 and back == whole == worn.evaluate(f"{CROWD}.length") and not errors, "headset: the trigger looks inside the motif ahead, and leads back out", [marked, len(tiles), again, [min(ways), max(ways), yaw], back, whole, errors[:2]])
        around = worn.evaluate(f"[{PAINTING}.parts.size > 5, document.getElementById('stage').classList.contains('painting')]"); worn.evaluate("(async () => { await document.querySelector('a-scene').exitVR(); })()"); worn.wait_for_function(f"() => !{EYE}.worn", timeout=10000)
        worn.click("#stage-close"); worn.click("label[for='mode-sound']"); worn.wait_for_timeout(600)
        check(around == [True, False] and worn.evaluate(strokes) == 1 and not errors, "headset: a program hangs there too, and the painting is as it was", [around, worn.evaluate(strokes), errors[:2]])
        worn.close(); context.close()
    else:
        print("left out: the headset (run npm ci to get its stand-in)")

    # ---- inside Claude: no microphone, and a model is saved in a ZIP file
    claude = MAKER + """window.saved = []; window.claude = { use: async (name) => (name === 'downloads' ? { save: async ({ filename, data }) => { saved.push([filename, data.size, data.type]); } } : null) };"""
    context, hosted = new(620, 460, script=claude)
    hosted.goto(URL + "#sound"); ready(hosted)
    check(not hosted.is_visible("#paint-start") and not hosted.is_visible("#stage-open") and hosted.inner_text("#note") == "Choose a sound file above to paint with.", "inside Claude: the stage is offered once there is a sound to paint with", hosted.inner_text("#note"))
    hosted.set_input_files("#sound-file", str(SONG)); hosted.wait_for_function("() => document.getElementById('sound-status').textContent.startsWith('Read ')", timeout=20000)
    hosted.click("#stage-open"); hosted.wait_for_function(f"() => {EYE}.inside && !{EYE}.move", timeout=15000)
    check(not hosted.is_visible("#st-go") and not hosted.evaluate("!document.getElementById('st-live').hidden") and hosted.is_visible("#st-with"), "inside Claude: no microphone, but a sound file can be painted with")
    hosted.click("#stage-close"); hosted.click("#save"); hosted.wait_for_selector("#save-box[open]", timeout=5000)
    hosted.click("#save-model"); hosted.wait_for_function("() => window.saved.length === 1", timeout=20000)
    check(hosted.evaluate("saved[0][0]") == "sound-painting-3d.zip" and "ZIP" in hosted.inner_text("#save-model-what"), "inside Claude: the 3D model is saved in a ZIP file", hosted.evaluate("saved"))
    hosted.close(); context.close()

    # ---- when something is missing
    context, silent = new(520, 420, permissions=["clipboard-read"], script=MAKER + "navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('no', 'NotAllowedError'); };")
    silent.goto(URL + "#sound"); ready(silent); silent.click("#stage-open"); silent.wait_for_function(f"() => {EYE}.inside && !{EYE}.move", timeout=15000)
    silent.click("#st-go"); silent.wait_for_function("() => document.getElementById('stage-say').textContent.includes('was not allowed')", timeout=5000)
    check(silent.inner_text("#st-go") == "Start painting", "no microphone: it says so, and Start can be tried again")
    silent.click("#st-more"); silent.click("#st-live"); silent.wait_for_function("() => document.getElementById('stage-say').textContent.endsWith(\"in the browser's settings.\")", timeout=5000)
    check(silent.get_attribute("#st-live", "aria-pressed") == "false", "no microphone: so does Live music, and speaks of no sound file")
    silent.close(); context.close()
    context, away = new(520, 420, watched=False)
    away.route("**/aframe@*/**", lambda route: route.abort())
    away.goto(URL + "#sound"); away.wait_for_function("() => document.getElementById('stage-say').textContent.includes('could not be loaded')", timeout=15000)
    away.click("#stage-open"); away.wait_for_timeout(300)
    check(away.is_visible("#stage-close"), "no A-Frame: the way back stays"); away.click("#stage-close")
    away.click("label[for='draw-flat']"); away.set_input_files("#sound-file", str(SONG)); away.wait_for_function("() => document.querySelectorAll('#pattern img').length > 0", timeout=20000)
    check(stats(away)[2] == "8notes", "no A-Frame: the flat drawing still works", stats(away))
    away.close(); context.close()
    context, plain = new(520, 420, watched=False, script=MAKER + "const get = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (kind, ...more) { return /webgl/.test(kind) ? null : get.call(this, kind, ...more); };")
    plain.goto(URL + "#sound"); plain.wait_for_function("() => document.getElementById('stage-say').textContent === 'This browser cannot draw in 3D. Choose Flat instead.'", timeout=15000)
    check(plain.evaluate("typeof AFRAME") == "undefined", "no WebGL: A-Frame is not even loaded")
    plain.close(); context.close()

    check(not errors, "the page logged no errors", errors[:5])
    browser.close()
server.shutdown()
print(f"stage: {len(fails)} FAILED" if fails else "stage: all passed")
sys.exit(1 if fails else 0)
