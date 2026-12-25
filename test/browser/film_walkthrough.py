"""Let the page make films in a real browser, and take them apart again.

First the film maker by itself, with pictures that carry a number and a sound that is known, so that it can be told whether
every picture and every sound is where it belongs; also behind stand-ins for encoders with known faults. Then films of the
page's own: a flat drawing, a program and a painting in 3D, made in the Save box as somebody would. The films are small, and
those of the stage have ten pictures a second, because without a graphics card the 3D is slow.

Needs Python with playwright, Chrome or Chromium, and ffmpeg with ffprobe, which know nothing of how the page writes a film.
Run from the repository root:

    python3 test/browser/film_walkthrough.py

Set CHROME to the browser's path if playwright does not find one. Screenshots and films go to out/.
"""
import array
import base64
import functools
import http.server
import math
import os
import pathlib
import struct
import subprocess
import sys
import tempfile
import threading
import wave

from playwright.sync_api import sync_playwright

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from films import MADE, RATE, about, alike, apart, judge, late, pictures, sound

ROOT = pathlib.Path(__file__).resolve().parents[2]
OUT = ROOT / "out"
OUT.mkdir(exist_ok=True)
fails = []


def check(ok, what, got=None):
    if not ok:
        fails.append(what)
        print("FAIL", what, "" if got is None else f"\n   got {got!r}"[:900])


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(ROOT / "site")))
threading.Thread(target=server.serve_forever, daemon=True).start()
URL = f"http://127.0.0.1:{server.server_address[1]}/index.html"
WORK = pathlib.Path(tempfile.mkdtemp(prefix="film-"))

# ---- a sound file: four notes of half a second with a quarter between them, and silence around
def tone(midi, secs):
    hz, n = 440 * 2 ** ((midi - 69) / 12), int(secs * RATE)
    return [0.45 * min(1, i / 400, (n - i) / 400) * (math.sin(2 * math.pi * hz * i / RATE) + 0.4 * math.sin(4 * math.pi * hz * i / RATE)) for i in range(n)]
samples = [0.0] * (RATE // 2)
for midi in (57, 64, 60, 69):
    samples += tone(midi, 0.5) + [0.0] * (RATE // 4)
SONG = WORK / "four-notes.wav"
with wave.open(str(SONG), "wb") as out:
    out.setparams((1, 2, RATE, 0, "NONE", ""))
    out.writeframes(b"".join(struct.pack("<h", int(v * 32767)) for v in samples + [0.0] * RATE))


# Stand-ins for the encoders of other browsers. One packs AAC, as Safari does from version 26 on: ffmpeg does the work, the setup it hands out is wrong (WebKit bug 302253), so is the length of a packet (as in WebKitGTK), and it needs a run-up of its own length. It can also be deaf
AAC = """({ late = 0, deaf = false }) => { window.AudioEncoder = class {
  static async isConfigSupported(c) { return { supported: c.codec === "mp4a.40.2", config: c }; }
  constructor({ output }) { this.out = output; this.state = "unconfigured"; this.parts = []; this.encodeQueueSize = 0; } configure() { this.state = "configured"; } close() { this.state = "closed"; }
  encode(d) { const b = new Float32Array(d.numberOfFrames); d.copyTo(b, { planeIndex: 0, format: "f32-planar" }); this.parts.push(b); }
  async flush() {
    const all = new Float32Array(this.parts.reduce((m, b) => m + b.length, late)); let at = late, s = ""; for (const b of this.parts) { if (!deaf) all.set(b, at); at += b.length; }
    const bytes = new Uint8Array(all.buffer); for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768));
    (await window.packAac(btoa(s))).forEach((x, i) => this.out(new EncodedAudioChunk({ type: "key", timestamp: 0, duration: 500000, data: Uint8Array.from(atob(x), (c) => c.charCodeAt(0)) }), i ? {} : { decoderConfig: { codec: "mp4a.40.2", sampleRate: 48000, numberOfChannels: 2, description: new Uint8Array(39).fill(3) } }));
  } }; }"""
def pack_aac(b64):
    out = subprocess.run(["ffmpeg", "-v", "error", "-f", "f32le", "-ar", "48000", "-ac", "1", "-i", "-", "-ac", "2", "-c:a", "aac", "-b:a", "160k", "-f", "adts", "-"], input=base64.b64decode(b64), capture_output=True).stdout
    packets, at = [], 0
    while at + 7 <= len(out):
        long = (out[at + 3] & 3) << 11 | out[at + 4] << 3 | out[at + 5] >> 5
        packets.append(base64.b64encode(out[at + (7 if out[at + 1] & 1 else 9):at + long]).decode()); at += long
    return packets
# one that wraps the browser's own encoder of pictures: `hands` may change what it hands out, `takes` says which pictures it takes
WRAP = """({ hands, takes }) => { const Real = window.VideoEncoder, change = hands && eval(hands), take = takes && eval(takes); window.asked = []; window.encoders = []; window.VideoEncoder = class {
  static isConfigSupported(c) { return Real.isConfigSupported(c); }
  constructor({ output, error }) { encoders.push(this); this.n = 0; this.error = error; this.real = new Real({ error, output: (chunk, more) => output(chunk, change ? change(more, this) : more) }); }
  configure(c) { this.form = c.avc && c.avc.format; asked.push(this.form); this.real.configure(c); }
  encode(frame, how) { if (!take || take(this.n++, this)) this.real.encode(frame, how); } flush() { return this.real.flush(); } close() { this.real.close(); }
  get state() { return this.real.state; } get encodeQueueSize() { return this.real.encodeQueueSize; } }; }"""
SPOILT = "(more, me) => (me.form === 'avc' && more && more.decoderConfig ? { decoderConfig: { ...more.decoderConfig, description: Uint8Array.from([1, 100, 0, 40, 255, 225, 0, 200, 1, 2, 3, 4]) } } : more)"
STUCK = """() => { const Real = window.VideoFrame, first = document.createElement("canvas"); window.byPoints = 0; window.VideoFrame = function (from, how) { if (!(from instanceof HTMLCanvasElement)) { byPoints++; return new Real(from, how); } if (first.width !== from.width) { first.width = from.width; first.height = from.height; first.getContext("2d").drawImage(from, 0, 0); } return new Real(first, how); }; }"""      # Safari 16.4 gave the encoder the first picture over and over (WebKit bug 255869)

# ---- the page's own films
AFRAME_READY = "() => window.AFRAME && document.querySelector('[slop-eye]') && document.querySelector('[slop-painting]') && document.getElementById('stage-say').textContent !== 'Loading the 3D stage.'"
EYE = "document.querySelector('[slop-eye]').components['slop-eye']"
PAINTING = "document.querySelector('[slop-painting]').components['slop-painting']"
DISCO = "document.querySelector('[slop-disco]').components['slop-disco']"
# before the page's own script: whatever goes into a film is written down, with what the stage looks like at that moment
WATCH = """window.log = []; window.said = []; window.state = () => null; { const Real = window.VideoFrame; if (Real) window.VideoFrame = function (from, how) { if (from instanceof HTMLCanvasElement) { log.push([how.timestamp / 1e6, state()]); if (window.during) during(log.at(-1)[1]); } return new Real(from, how); };
  const fill = CanvasRenderingContext2D.prototype.fillText; CanvasRenderingContext2D.prototype.fillText = function (words, ...more) { said.push(words); return fill.call(this, words, ...more); }; }"""
STATE = f"""() => {{ window.state = () => {{ const p = {PAINTING}, e = {EYE}, times = {DISCO}.lights.dials.struck.value.image.data; let k = -1, last = -1e5; for (let i = 0; i * 2 < times.length; i++) if (times[i * 2] > last) {{ last = times[i * 2]; k = i; }}
  const o = [...p.parts.values()].flatMap((m) => m.userData.crowd || []).sort((a, b) => a.slice - b.slice)[0], v = o && new AFRAME.THREE.Vector3(...o.at).project(e.el.sceneEl.camera); return {{ first: v && v.z < 1 ? [v.x, v.y] : null, heard: p.heard, upTo: p.upTo, past: p.past, k, last, at: e.el.object3D.position.toArray(), inside: e.inside, seen: getComputedStyle(e.el.sceneEl.canvas).visibility, size: [e.el.sceneEl.canvas.width, e.el.sceneEl.canvas.height], aspect: e.el.sceneEl.camera.aspect, round: e.orbit.round }}; }}; }}"""
VIEW = f"() => {{ const e = {EYE}, c = e.el.sceneEl.canvas, o = e.el.object3D; return {{ size: [c.width, c.height], far: +e.orbit.far.toFixed(4), high: +e.orbit.high.toFixed(4), off: +o.position.distanceTo(e.orbit.middle).toFixed(3), inside: e.inside, seen: getComputedStyle(c).visibility, upTo: {PAINTING}.upTo, needle: document.querySelector('[slop-needle]').components['slop-needle'].shown, fov: e.el.sceneEl.camera.fov }}; }}"
SHORT = "def greet(name):\n    text = 'hi ' + name\n    for i in range(3):\n        print(text)\n    return text\n\n\ngreet('you')\n"
FIVE = """async (how) => { const { packPainting } = await import('./painting.js'); const slices = [67, 67, 67, 60, 60, 64].map((note, index) => ({ kind: 'note', note, hz: 440 * 2 ** ((note - 69) / 12), db: -20, bright: 1, index }));
  return packPainting({ slices, eyes: slices.map((_, k) => [(690 + k * 14) % 720, 0]), looks: slices.map(() => 2) }, how); }"""
MAKER = "try { if (localStorage.getItem('see-your-slop:on-stage:v1') === null) localStorage.setItem('see-your-slop:on-stage:v1', ''); } catch { }"      # someone who has been here before, and left the stage empty

with sync_playwright() as pw:
    chrome = os.environ.get("CHROME") or next((p for p in ["/opt/pw-browsers/chromium", "/usr/bin/google-chrome", "/usr/bin/chromium"] if os.path.isfile(p)), None)
    browser = pw.chromium.launch(**({"executable_path": chrome} if chrome else {}), args=["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"])
    errors = []

    def new(width, height, touch=False, script="", fps=30, sizes=(320, 180), **more):
        """A page in which films are small: `sizes` is the wide shape, and the others are made from it."""
        context = browser.new_context(viewport={"width": width, "height": height}, has_touch=touch, is_mobile=touch, accept_downloads=True, **more)
        context.add_init_script(MAKER + WATCH + script)
        page = context.new_page(); w, h = sizes
        page.on("pageerror", lambda e: errors.append("uncaught: " + (e.stack or str(e))[:500]))
        page.on("console", lambda m: m.type == "error" and errors.append("console: " + m.text[:300]))
        source = (ROOT / "site" / "filmbox.js").read_text()
        for old, new in [("{ wide: [1920, 1080], upright: [1080, 1920], square: [1080, 1080] }, FPS = 30", f"{{ wide: [{w}, {h}], upright: [{h}, {w}], square: [{h}, {h}] }}, FPS = {fps}")]:
            assert source.count(old) == 1, old
            source = source.replace(old, new)
        page.route("**/filmbox.js*", lambda route: route.fulfill(status=200, content_type="text/javascript", body=source))
        return context, page

    def taken(page, name):
        """The film that the box shows, as a file."""
        b64 = page.evaluate("async () => { const b = new Uint8Array(await (await fetch(document.getElementById('film-seen').src)).arrayBuffer()); let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768)); return btoa(s); }")
        path = OUT / name; path.write_bytes(base64.b64decode(b64)); return path

    def made(page, seconds=240):
        """Wait until the film is made, or not."""
        page.wait_for_function("() => !document.getElementById('film-done').hidden || (!document.getElementById('film-ask').hidden && document.getElementById('film-note').textContent)", timeout=seconds * 1000)
        return page.is_visible("#film-done")

    box = lambda page: page.evaluate("() => ({ what: document.getElementById('film-what').textContent, shape: document.querySelector('input[name=film-shape]:checked').value, side: document.getElementById('film-side').hidden ? null : document.querySelector('input[name=film-side]:checked').value, lengths: document.getElementById('film-length').hidden ? null : [...document.querySelectorAll('#film-lengths label')].map((l) => l.textContent), chosen: document.querySelector('input[name=film-long]:checked').value, go: document.getElementById('film-go').getClientRects().length > 0 })")

    # ---- the film maker by itself: every picture is the one that was drawn for its moment, and the sound is in step
    context, lab = new(640, 480)
    lab.route("**/lab.html", lambda route: route.fulfill(status=200, content_type="text/html", body="<!doctype html><meta charset=utf-8><title>film</title>"))
    lab.expose_function("packAac", pack_aac)
    def film(what, before=None, arg=None, how=None, keep=None):
        lab.goto(URL.replace("index.html", "lab.html"))
        if before: lab.evaluate(before, arg)
        got = lab.evaluate(MADE, how or {}); data = got.pop("data", None)
        if not data: return got
        path = OUT / f"film maker - {what}.{got['name']}"; path.write_bytes(base64.b64decode(data)); got["path"] = path
        return got
    right = functools.partial(judge, check)
    whole = film("as it is"); right("the film maker", whole, whole.get("kinds"))
    check(whole.get("name") == "mp4" and whole.get("type") == "video/mp4" and whole["kinds"][0] in ("H.264", "VP9") and whole["kinds"][1] in ("AAC", "Opus"), "it is an MP4, with what the browser can pack", whole.get("kinds"))
    kind = whole["kinds"][0]

    # ---- encoders with faults, and none at all
    right("no encoder for the sound", got := film("no sound encoder", "delete window.AudioEncoder"), [kind, "uncompressed sound"])
    check(got.get("name") == "mov" and got.get("type") == "video/quicktime", "without an encoder for the sound it is a MOV", got)
    for run_up in (0, 1088): right(f"AAC with a run-up of {run_up + 1024}", film(f"AAC {run_up}", AAC, {"late": run_up}), [kind, "AAC"])
    right("an encoder that packs no sound", film("deaf", AAC, {"deaf": True}), [kind, "uncompressed sound"])
    if kind == "H.264":
        right("a setup that makes no sense", film("bad setup", WRAP, {"hands": SPOILT}), [kind, whole["kinds"][1]]); check(lab.evaluate("asked") == ["avc", "annexb"], "it is then made again, and the setup taken from the pictures themselves", lab.evaluate("asked"))
    right("the same picture over and over", film("stuck", STUCK), [kind, whole["kinds"][1]]); check(lab.evaluate("byPoints") == 90, "that is noticed when the film is looked over, and it is made again point by point", lab.evaluate("byPoints"))
    got = film("shows something else", "() => { const Real = window.VideoFrame; window.VideoFrame = function (from, how) { const c = document.createElement('canvas'); c.width = 640; c.height = 360; const g = c.getContext('2d'); g.fillStyle = how.timestamp % 2e6 < 1e6 ? '#c6322b' : '#2f7d4f'; g.fillRect(how.timestamp / 1e4, 0, 200, 360); return new Real(c, how); }; }"); check((got.get("seen"), got["begun"], got["ended"]) == ("wrong", 2, 2), "a film that shows something else is made a second time, and is then handed over with a warning", {k: v for k, v in got.items() if k != "path"})
    right("a picture left out here and there", film("lost", WRAP, {"takes": "(n) => n % 60 !== 40"}), [kind, whole["kinds"][1]], missing=(40,))
    check(lab.evaluate("encoders.map((e) => e.state)") == ["closed"], "the encoder is closed when the film is done: a device has only a few", lab.evaluate("encoders.map((e) => e.state)"))
    got = film("fails", WRAP, {"takes": "(n, me) => { if (n === 20) { me.error(new DOMException('no', 'EncodingError')); } return n < 20; }"}); check(got == {"code": "failed", "begun": 1, "ended": 1}, "an encoder that gives up: no film, and what was begun is ended", got)
    got = film("stopped", how={"stopAt": 30}); check(got == {"code": "stopped", "begun": 1, "ended": 1}, "it can be stopped", got)
    got = film("cannot", "delete window.VideoEncoder"); check(got == {"code": "cannot", "begun": 0, "ended": 0}, "a browser without an encoder says so before anything is begun", got)
    lab.close(); context.close()

    # ---- a flat drawing of code: a film from the Save box, as somebody would make it
    LOCK = "window.locks = []; Object.defineProperty(navigator, 'wakeLock', { value: { request: async () => { locks.push('on'); return { release: async () => { locks.push('off'); } }; } } }); window.shared = []; navigator.canShare = (d) => !!d.files; navigator.share = async (d) => { shared.push(...d.files.map((f) => [f.name, f.type, f.size])); };"
    context, page = new(900, 760, script=LOCK, sizes=(640, 360))
    page.goto(URL); page.wait_for_function("() => !document.getElementById('play').disabled", timeout=30000)
    check(page.inner_text("#save") == "Save", "the button is called Save: there is more than an image behind it")
    page.click("#save"); got = box(page)
    check(got == {"what": "Or a film with sound: the pattern goes past while its tune plays, with a frame around what is heard, 16 seconds long.", "shape": "wide" if 900 > 760 * 1.15 else "square", "side": None, "lengths": None, "chosen": "0", "go": True}, "the box offers a film, and says what it will be", got)
    check(page.evaluate("document.activeElement.id") == "h-save" and page.is_visible("#kofi"), "the request for a donation still comes first")
    page.click("label[for='film-wide']"); page.click("#film-go"); page.wait_for_function("() => log.length > 5", timeout=20000)
    busy = page.evaluate("() => ({ others: [...document.querySelectorAll('#save-box .other')].filter((e) => e.getClientRects().length).length, donate: document.getElementById('kofi').getClientRects().length > 0, focus: document.activeElement.id, lock: locks.join() })")
    check(busy == {"others": 0, "donate": True, "focus": "film-stop", "lock": "on"}, "while it is made nothing else can be, the screen stays on, and Stop is at hand", busy)
    page.mouse.click(5, 5); page.wait_for_timeout(150); check(page.is_visible("#save-box"), "a tap beside the box does not end it")
    page.click("#film-stop"); page.wait_for_selector("#film-ask", state="visible", timeout=10000)
    check(page.evaluate("[document.getElementById('film-note').textContent, locks.join(), document.querySelectorAll('.making').length]") == ["", "on,off", 0] and page.is_visible("#save-parts button"), "Stop ends it, and everything is as before", page.evaluate("[document.getElementById('film-note').textContent, locks.join()]"))
    page.evaluate("log.length = said.length = 0"); page.click("#film-go"); check(made(page), "flat: a film is made", page.inner_text("#save-film"))
    page.wait_for_function("() => document.getElementById('film-seen').readyState >= 1", timeout=10000); page.screenshot(path=str(OUT / "film-box.png"))
    path = taken(page, "film of the flat drawing.mp4"); video, audio, wrong = about(path); long = 16 + 1.5
    check(not wrong and video["avg_frame_rate"] == "30/1" and int(video["nb_frames"]) == long * 30 and abs(float(audio["duration"]) - long) < 0.03, "flat: thirty pictures a second, for as long as the tune, with a moment before and after it", [wrong, video, audio])
    check(list(dict.fromkeys(page.evaluate("said"))) == ["load_items", "total_value", "low_stock", "report"], "flat: the names of the functions stand in it, in order", list(dict.fromkeys(page.evaluate("said"))))
    seen = pictures(path); check(len(seen) == long * 30 and all(apart(seen[a], seen[a + 60]) > 4 for a in range(30, 420, 60)), "flat: the pattern goes past", [round(apart(seen[a], seen[a + 60]), 1) for a in range(30, 420, 60)])
    band = page.evaluate("""async () => { const T = await import('./tune.js'), B = await import('./band.js'), P = await import('./pattern.js'), R = await import('./read.js'), F = await import('./film.js'), [py, js] = await Promise.all([import('https://cdn.jsdelivr.net/npm/@lezer/python@1.1.18/+esm'), import('https://cdn.jsdelivr.net/npm/@lezer/javascript@1.5.1/+esm')]);
      const all = F.twice(B.soundOf(T.tuneOf(P.strandsOf(R.readCode(R.makeParsers(py.parser, js.parser), document.getElementById('code').value).ir).strands))), b = new Uint8Array(all.buffer); let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768)); return btoa(s); }""")
    tune = array.array("f"); tune.frombytes(base64.b64decode(band)); heard = sound(path)[RATE // 2:]
    off = [late(heard, tune, round(s * RATE), long=4800, most=1200) for s in (0.02, 4.02, 9.02, 14.02)]
    check(all(abs(k) <= 2 and much > 0.95 for k, much in off) and max(map(abs, sound(path)[:RATE // 2 - 600])) < 0.002, "flat: what is heard is the tune, half a second after the film begins, and in step to its end", off)
    facts = page.inner_text("#film-facts"); check(facts.startswith("17 seconds, 640 by 360, ") and "MB. An MP4 file with " in facts, "flat: the box says what it is", facts)
    with page.expect_download() as down: page.click("#film-save")
    check(down.value.suggested_filename == "code-film.mp4" and pathlib.Path(down.value.path()).read_bytes() == path.read_bytes(), "flat: Save the film saves it", down.value.suggested_filename); page.wait_for_function("() => document.getElementById('film-save').textContent === 'Save the film: saved'", timeout=5000)
    page.click("#film-share"); page.wait_for_timeout(200); check(page.evaluate("shared") == [["code-film.mp4", "video/mp4", path.stat().st_size]], "flat: where files can be shared, so can the film", page.evaluate("shared"))
    page.click("#save-close"); page.click("#save"); check(page.is_visible("#film-done") and page.evaluate("document.getElementById('film-seen').src.startsWith('blob:')"), "the film is still there when the box is opened again")
    page.click("#save-close"); page.click("label[for='style-chart']"); page.wait_for_timeout(500); page.click("#save"); check(page.is_visible("#film-go") and not page.is_visible("#film-done") and box(page)["shape"] == "wide", "of another drawing there is no film yet; the shape stays as it was chosen", box(page))
    page.click("label[for='film-upright']")
    page.click("#film-go"); page.wait_for_function("() => log.length > 5", timeout=20000); page.keyboard.press("Escape"); page.wait_for_timeout(300); n = page.evaluate("log.length"); page.wait_for_timeout(300)
    check(not page.is_visible("#save-box") and page.evaluate("log.length") == n and page.evaluate("locks.at(-1)") == "off", "Escape closes the box, and nothing goes on behind it")
    page.reload(); page.wait_for_function("() => !document.getElementById('play').disabled", timeout=30000); page.click("#save"); check(box(page)["shape"] == "upright", "the shape is kept for the next visit", box(page)); page.click("#save-close")
    # a long program: a part of it can be filmed, and that fades out
    page.fill("#code", (ROOT / "site" / "brush.js").read_text()); page.wait_for_function("() => document.getElementById('stats').textContent.includes('statements') && document.querySelectorAll('#pattern img').length > 1", timeout=30000); page.wait_for_timeout(600); page.click("#save"); got = box(page)
    check(got["lengths"][:2] == ["The first 30 seconds", "The first minute"] and got["lengths"][2:][0].startswith("All of it · 2:") and got["chosen"] == "1", "a long tune: a part of it can be filmed", got)
    page.click("label[for='film-long-0']"); page.click("label[for='film-wide']"); page.click("#film-go"); check(made(page), "a part of a long one: a film is made", page.inner_text("#save-film")); path = taken(page, "film of a part.mp4"); seen = pictures(path); heard = sound(path)
    check(len(seen) == 30.5 * 30 and min(seen[-1]) > 215 and min(seen[-60]) < 90 and max(map(abs, heard[-2000:])) < 0.004 < max(map(abs, heard[-96000:-48000])), "it is as long as was asked, and at its end the picture and the sound fade away", [len(seen), min(seen[-1]), min(seen[-60])])
    page.close(); context.close()

    # ---- a phone: the box fits, the film is upright, and a sound that was drawn flat can be filmed as well
    context, phone = new(390, 720, touch=True)
    phone.goto(URL + "#sound"); phone.wait_for_function("() => document.getElementById('draw-flat')", timeout=20000); phone.click("label[for='draw-flat']"); phone.set_input_files("#sound-file", str(SONG)); phone.wait_for_function("() => document.querySelectorAll('#pattern img').length > 0", timeout=20000)
    phone.click("#save"); got = box(phone); check(got["shape"] == "upright" and got["side"] is None and "goes past while the file plays" in got["what"], "a phone held upright: so is the film", got)
    check(phone.evaluate("() => { const b = document.getElementById('save-box'); return b.scrollWidth <= b.clientWidth && document.documentElement.scrollWidth <= innerWidth; }"), "the box fits a phone")
    phone.click("#film-go"); check(made(phone), "a sound drawn flat: a film is made", phone.inner_text("#save-film")); phone.wait_for_function("() => document.getElementById('film-seen').readyState >= 1", timeout=10000); phone.screenshot(path=str(OUT / "film-box-phone.png"))
    path = taken(phone, "film of a sound.mp4"); video, audio, wrong = about(path); heard = sound(path); loud = [max(map(abs, heard[round((1 + 0.75 * n + 0.1) * RATE):round((1 + 0.75 * n + 0.4) * RATE)])) for n in range(4)]
    check(not wrong and (video["width"], video["height"]) == (180, 320) and min(loud) > 0.05 and phone.evaluate("document.getElementById('film-seen').getBoundingClientRect().height <= innerHeight * 0.5"), "its four notes are heard in it, one after the other", [video, loud])
    phone.close(); context.close()

    # ---- a program in 3D, from inside: the view goes along, and every sign lights up when it is heard
    context, desk = new(700, 460, fps=10)
    desk.goto(URL); desk.wait_for_function("() => !document.getElementById('play').disabled", timeout=30000); desk.fill("#code", SHORT); desk.wait_for_timeout(500); desk.click("label[for='code-solid']"); desk.wait_for_function(AFRAME_READY, timeout=40000); desk.wait_for_function(f"() => {PAINTING}.parts.size > 0 && !{PAINTING}.waiting.length", timeout=20000); desk.evaluate(STATE)
    desk.wait_for_timeout(700); desk.click("#save"); got = box(desk); check(got["side"] == "outside" and "each sign lights up when it is heard" in got["what"], "3D: seen from where it is seen now, unless something else is chosen", got)
    before = desk.evaluate(VIEW); desk.click("label[for='film-wide']"); desk.click("label[for='film-inside']"); desk.evaluate("log.length = said.length = 0"); desk.click("#film-go"); check(made(desk), "3D, a program: a film is made", desk.inner_text("#save-film"))
    log = desk.evaluate("log"); path = taken(desk, "film of a program in 3D.mp4"); video, audio, wrong = about(path); signs = desk.evaluate(f"[...{PAINTING}.parts.values()].flatMap((m) => m.userData.crowd).length"); LEAD = 0.5
    check(not wrong and (video["width"], video["height"]) == (320, 180) and int(video["nb_frames"]) == len(log) and all(s["size"] == [320, 180] and abs(s["aspect"] - 16 / 9) < 1e-6 and s["inside"] for _, s in log), "3D: every picture is drawn in the size of the film, from inside", [wrong, video, log[0]])
    check(all(s["seen"] == "hidden" for _, s in log), "3D: on the page nothing of it is seen, for it runs at another speed there")
    during = [(t - LEAD, s) for t, s in log if 0 <= t - LEAD < log[-1][0] - LEAD - 1.3]
    check(all(abs(s["heard"] - math.floor(t * 8 + 1e-6)) <= 0 and s["last"] <= t * 8 + 1e-6 for t, s in during), "3D: what lights up is what is heard at that moment", [(t, s["heard"], s["last"]) for t, s in during if s["heard"] != math.floor(t * 8 + 1e-6)][:4])
    check(sorted({s["k"] for _, s in during}) == list(range(signs)), "3D: every sign has its turn", [signs, sorted({s["k"] for _, s in during})])
    steps = [math.dist(a[1]["at"], b[1]["at"]) for a, b in zip(log, log[1:])]; first = log[0][1]["first"]; check(first and max(map(abs, first)) < 0.08 and steps[0] < 0.02 and 0.05 < max(steps) < 0.8, "3D: the view is there when the film begins, and then goes along without a jump", [first, steps[:3], max(steps)])
    check(list(dict.fromkeys(desk.evaluate("said"))) == ["greet"], "3D: the function's name stands in it", desk.evaluate("said")[:4])
    seen = pictures(path); check(len(seen) == len(log) and max(seen[0]) > 90 and all(apart(seen[a], seen[a + 5]) > 0.4 for a in range(6, len(seen) - 18, 5)), "3D: there is something in every picture, and it moves", [max(seen[0]), [round(apart(seen[a], seen[a + 5]), 2) for a in range(6, len(seen) - 18, 5)]])
    heard = sound(path); check(max(map(abs, heard[:RATE // 2 - 600])) < 0.002 and max(map(abs, heard[RATE // 2:RATE // 2 + 4800])) > 0.05, "3D: the first note comes with the first sign, after half a second")
    after = desk.evaluate(VIEW); check(after == before and after["seen"] == "visible", "3D: afterwards the stage is as it was", [before, after])
    check(not desk.evaluate("import('./clock.js').then((c) => c.isHeld())"), "3D: and time goes by again")
    desk.click("#save-close"); a = desk.evaluate(f"{EYE}.orbit.round"); desk.wait_for_timeout(600); b = desk.evaluate(f"{EYE}.orbit.round"); check(b > a, "3D: and it goes on by itself", [a, b])

    # ---- from outside: from the side to which it was turned, near as it was brought; and stopped before it is done
    desk.locator("#stage-hand").scroll_into_view_if_needed(); view = desk.locator("#stage-hand").bounding_box(); x, y = view["x"] + view["width"] / 2, view["y"] + view["height"] / 2; desk.mouse.move(x, y); desk.mouse.down(); desk.mouse.move(x + 90, y + 20, steps=6); desk.mouse.up(); desk.wait_for_timeout(300)
    mine = desk.evaluate(f"{EYE}.orbit.round"); check(not desk.evaluate(f"{EYE}.orbit.spin"), "somebody who turns it holds it"); desk.click("#save"); check(desk.is_visible("#film-done"), "turning it does not make it another program: the film is still there"); desk.click("#film-again"); desk.click("label[for='film-square']"); desk.evaluate("log.length = 0"); desk.click("#film-go"); desk.wait_for_function("() => log.length > 12", timeout=60000)
    log = desk.evaluate("log"); check(all(not s["inside"] and abs(s["round"] - mine) < 1e-6 and s["size"] == [180, 180] for _, s in log), "from outside: the side is the one that was chosen, and a view that was turned by hand stays where it is", [mine, log[0]])
    desk.click("#film-stop"); desk.wait_for_selector("#film-go", state="visible", timeout=10000); after = desk.evaluate(VIEW); check(after["size"] == before["size"] and after["seen"] == "visible" and abs(desk.evaluate(f"{EYE}.orbit.round") - mine) < 1e-6 and not desk.evaluate("document.getElementById('stage-view').classList.contains('filming')"), "stopped: the stage is as it was", after)
    desk.click("#save-close"); desk.click("#st-play") if desk.is_visible("#st-play") else desk.click("#play"); desk.wait_for_timeout(500); check(desk.evaluate(f"{PAINTING}.heard") is not None and desk.evaluate(f"{PAINTING}.heard") > 0, "and it can be played as before", desk.evaluate(f"{PAINTING}.heard")); desk.close(); context.close()

    # ---- a painting: the film opens with all of it, and then lets it grow; in the disco it goes round and round
    context, desk = new(560, 420, fps=10)
    desk.goto(URL + "#sound"); desk.wait_for_function(AFRAME_READY, timeout=40000); five = desk.evaluate(FIVE, {"night": True}); desk.goto("about:blank"); desk.goto(URL + "#painting=" + five); desk.wait_for_function(AFRAME_READY, timeout=40000); desk.wait_for_function(f"() => {PAINTING}.parts.size > 0 && !{PAINTING}.waiting.length", timeout=20000); desk.evaluate(STATE)
    desk.click("#save"); got = box(desk); check(got["lengths"] is None and got["what"].endswith("the painting plays, and grows as it is heard, 1 second long."), "a painting: once through", got); desk.click("label[for='film-wide']"); desk.click("label[for='film-inside']"); desk.click("#film-go"); check(made(desk), "a painting: a film is made", desk.inner_text("#save-film"))
    log = desk.evaluate("log"); grows = [k for i, k in enumerate(s["upTo"] for _, s in log) if not i or k != log[i - 1][1]["upTo"]]
    check(grows == [None, -1, 0, 1, 2, 3, 4, 5, None], "a painting: it is there, then goes, and grows with the sound", grows); path = taken(desk, "film of a painting.mp4"); seen = pictures(path); colour = [sum(max(p[k:k + 3]) - min(p[k:k + 3]) > 70 for k in range(0, len(p), 3)) for p in seen]
    check(colour[0] > 60 and colour[10] < colour[0] / 20 and colour[-1] > colour[0] / 2, "which can be seen: how much of the picture has a colour", colour)
    # stopped while nothing is there yet
    desk.click("#film-again"); desk.evaluate("() => { log.length = 0; window.during = (s) => { if (s.upTo === -1) document.getElementById('film-stop').click(); }; }"); desk.click("#film-go"); desk.wait_for_function("() => log.length > 3 && document.getElementById('film-go').getClientRects().length > 0", timeout=30000); desk.evaluate("window.during = null")
    check(desk.evaluate("log.at(-1)[1].upTo") == -1 and desk.evaluate(f"{PAINTING}.upTo") is None and desk.evaluate(f"[...{PAINTING}.parts.values()].every((m) => m.visible)"), "stopped while it was gone: all of it is there again", desk.evaluate(f"{PAINTING}.upTo")); desk.click("#save-close")
    # the browser takes the 3D away meanwhile, as it does with a page that was put aside
    desk.click("#save"); desk.evaluate("log.length = 0"); desk.click("#film-go"); desk.wait_for_function("() => log.length > 3", timeout=30000, polling=5); desk.evaluate(f"window.lose = {EYE}.el.sceneEl.renderer.getContext().getExtension('WEBGL_lose_context'), lose.loseContext()")
    check(not made(desk) and desk.inner_text("#film-note").startswith("The film could not be made here."), "the 3D is taken away in the middle: there is no film of nothing", desk.inner_text("#save-film")); desk.evaluate("lose.restoreContext()"); desk.wait_for_timeout(1500); desk.click("#save-close")
    # the disco
    desk.evaluate("document.getElementById('st-disco').click()"); desk.wait_for_timeout(300); desk.click("#save"); got = box(desk); check(got["go"] and "in the disco" in got["what"] and got["lengths"][0].startswith("Once") and "times" in got["lengths"][1], "the disco: so many times over", got)
    desk.click("label[for='film-long-1']"); desk.click("label[for='film-square']"); desk.click("label[for='film-outside']"); desk.evaluate("log.length = 0"); desk.click("#film-go"); check(made(desk, 400), "the disco: a film is made", desk.inner_text("#save-film")); log = desk.evaluate("log"); path = taken(desk, "film of the disco.mp4"); many = int(got["lengths"][1].split()[0]); heard = sound(path)
    turns = [s["past"] for _, s in log if s["heard"] is not None]; rounds = sorted(set(turns)); per = rounds[1] - rounds[0] if len(rounds) > 1 else 0; check(len(rounds) == many and per > 0 and len(log) == round((1.1 + many * per / 8 + 1.2) * 10), "the disco: the painting is heard as often as was asked, and the film ends with it", [many, len(rounds), per, len(log)])
    still = [s["round"] for t, s in log if t < 1.1 - 1e-6]; then = [s["round"] for t, s in log if t >= 1.1 - 1e-6]; check(len(still) == 11 and max(still) == min(still) and all(b > a for a, b in zip(then, then[1:])), "from outside: it turns from the moment the sound begins", [still[:2], still[-1:], then[:3]])
    lead = round(1.1 * RATE); one = heard[lead:lead + round(per / 8 * RATE)]; check(alike(one, heard[lead + len(one) * 3:lead + len(one) * 4]) > 0.9, "the disco: round after round it is the same", alike(one, heard[lead + len(one) * 3:lead + len(one) * 4]))
    check(min(s["seen"] == "hidden" for _, s in log) and desk.evaluate(VIEW)["seen"] == "visible", "the disco: at another speed it would flicker, so it is not seen while it is made")
    desk.close(); context.close()

    # ---- inside Claude: a film is saved as an MP4, and where only a MOV can be made, the box says where to go
    CLAUDE = "window.saved = []; window.claude = { use: async (name) => (name === 'downloads' ? { save: async ({ filename, data }) => { saved.push([filename, data.size, data.type]); } } : null) };"
    context, hosted = new(700, 560, script=CLAUDE); hosted.goto(URL); hosted.wait_for_function("() => !document.getElementById('play').disabled && !document.getElementById('save').hidden", timeout=30000); hosted.fill("#code", SHORT); hosted.wait_for_timeout(500); hosted.click("#save"); hosted.wait_for_selector("#film-go", state="visible", timeout=10000)
    hosted.click("#film-go"); check(made(hosted), "inside Claude: a film is made", hosted.inner_text("#save-film")); hosted.click("#film-save"); hosted.wait_for_function("() => saved.length === 1", timeout=5000); check(hosted.evaluate("saved[0][0] + ' ' + saved[0][2]") == "code-film.mp4 video/mp4" and not hosted.is_visible("#film-share"), "inside Claude: and saved the way it is done there", hosted.evaluate("saved")); hosted.close(); context.close()
    context, hosted = new(700, 560, script=CLAUDE + "delete window.AudioEncoder;"); hosted.goto(URL); hosted.wait_for_function("() => !document.getElementById('play').disabled && !document.getElementById('save').hidden", timeout=30000); hosted.click("#save"); hosted.wait_for_selector("#film-home", state="visible", timeout=10000)
    check(not hosted.is_visible("#film-go") and hosted.get_attribute("#film-home", "href").startswith("https://misterclarity.github.io/"), "inside Claude without an encoder for the sound: the box says where a film can be made", hosted.inner_text("#save-film")); hosted.close(); context.close()

    # ---- a browser that cannot make films, and one whose encoder gives up
    context, old = new(700, 560, script="delete window.VideoEncoder;"); old.goto(URL); old.wait_for_function("() => !document.getElementById('play').disabled", timeout=30000); old.click("#save")
    check(old.inner_text("#save-film").strip() == "This browser cannot make a film. A current Safari, Chrome, Edge or Firefox can." and old.is_visible("#save-parts button"), "a browser that cannot: it says so, and the picture can be saved all the same", old.inner_text("#save-film")); old.close(); context.close()
    context, odd = new(700, 560); odd.goto(URL); odd.wait_for_function("() => !document.getElementById('play').disabled", timeout=30000); odd.fill("#code", SHORT); odd.wait_for_timeout(500)
    odd.evaluate("() => { const Real = window.VideoFrame; window.VideoFrame = function (from, how) { const c = document.createElement('canvas'); c.width = 320; c.height = 180; const g = c.getContext('2d'); g.fillStyle = how.timestamp % 2e6 < 1e6 ? '#c6322b' : '#2f7d4f'; g.fillRect(how.timestamp / 4e4, 0, 100, 180); return new Real(c, how); }; }"); odd.click("#save"); odd.click("label[for='film-wide']"); odd.click("#film-go")
    check(made(odd) and odd.inner_text("#film-note").startswith("Look at the film before you save it"), "a browser that puts other pictures into the film: it is not thrown away, but the box says to look at it", odd.inner_text("#save-film")); odd.close(); context.close()
    context, poor = new(700, 560); poor.goto(URL); poor.wait_for_function("() => !document.getElementById('play').disabled", timeout=30000); poor.evaluate(WRAP, {"takes": "(n, me) => { if (n === 20) me.error(new DOMException('no', 'EncodingError')); return n < 20; }"}); poor.click("#save"); poor.click("#film-go")
    check(not made(poor) and poor.inner_text("#film-note") == "The film could not be made here. A shorter one may work." and poor.is_visible("#film-go"), "an encoder that gives up: it says so, and one can try again", poor.inner_text("#save-film")); poor.close(); context.close()

    check(not errors, "the page logged no errors", errors[:5])
    browser.close()
server.shutdown()
print(f"film: {len(fails)} FAILED" if fails else "film: all passed")
sys.exit(1 if fails else 0)
