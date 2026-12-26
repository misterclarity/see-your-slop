"""The same page in WebKit, the engine that Safari is built on: does it start, does it draw in 3D, can a motif be opened, does the
song that comes with it play, can the sound of a video be opened, and are its films right?

The other walk-throughs use Chrome. This one starts WebKitGTK's own little browser through its WebDriver, which is as near
as one comes to an iPad on Linux. What Apple builds around the engine is not in it: the encoders for films are others, and
there is no finger and no sensor. On Ubuntu or Debian it needs these packages, besides ffmpeg:

    apt install webkit2gtk-driver xvfb gstreamer1.0-plugins-good gstreamer1.0-plugins-bad gstreamer1.0-plugins-ugly gstreamer1.0-libav

Run from the repository root:

    python3 test/browser/webkit_walkthrough.py

Screenshots and films go to out/.
"""
import base64
import functools
import glob
import http.server
import json
import os
import pathlib
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from films import MADE, RATE, about, apart, judge, pictures, sound

ROOT = pathlib.Path(__file__).resolve().parents[2]
OUT = ROOT / "out"
OUT.mkdir(exist_ok=True)
BROWSER = os.environ.get("MINIBROWSER") or next(iter(glob.glob("/usr/lib/*/webkit2gtk-4.1/MiniBrowser")), None)
if not BROWSER or not shutil.which("WebKitWebDriver") or not shutil.which("Xvfb"):
    sys.exit("This needs WebKitGTK with its WebDriver, and Xvfb. See the top of this file.")
fails = []


def check(ok, what, got=None):
    if not ok:
        fails.append(what)
        print("FAIL", what, "" if got is None else f"\n   got {got!r}"[:900])


# ---- the site, with small films, and a way for the page to hand back a file
W, H, FPS = 320, 180, 10
source = (ROOT / "site" / "filmbox.js").read_text(); old = "{ wide: [1920, 1080], upright: [1080, 1920], square: [1080, 1080] }, FPS = 30"
assert source.count(old) == 1
OTHER = {"/filmbox.js": ("text/javascript", source.replace(old, f"{{ wide: [{W}, {H}], upright: [{H}, {W}], square: [{H}, {H}] }}, FPS = {FPS}")), "/lab.html": ("text/html", "<!doctype html><meta charset=utf-8><title>film</title><body>")}
handed = {}
# a video with a song in it, as a phone makes them
VIDEO = pathlib.Path(tempfile.mkdtemp(prefix="video-")) / "phone.mp4"; subprocess.run(["node", str(ROOT / "test" / "band.mjs"), str(VIDEO.with_suffix(".wav")), "1", "120"], check=True, capture_output=True)
subprocess.run(["ffmpeg", "-v", "error", "-y", "-nostdin", "-f", "lavfi", "-i", "testsrc=size=640x360:rate=25", "-i", str(VIDEO.with_suffix(".wav")), "-shortest", "-c:v", "mpeg4", "-b:v", "4M", "-c:a", "aac", "-b:a", "192k", str(VIDEO)], check=True)
OTHER["/phone.mp4"] = ("video/mp4", VIDEO.read_bytes())


class Site(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        if self.path not in OTHER:
            return super().do_GET()
        kind, body = OTHER[self.path]; body = body if isinstance(body, bytes) else body.encode()
        self.send_response(200); self.send_header("Content-Type", kind); self.send_header("Content-Length", str(len(body))); self.end_headers(); self.wfile.write(body)

    def do_POST(self):
        handed[self.path] = self.rfile.read(int(self.headers["Content-Length"]))
        self.send_response(204); self.end_headers()


server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Site, directory=str(ROOT / "site")))
threading.Thread(target=server.serve_forever, daemon=True).start()
HOME = f"http://127.0.0.1:{server.server_address[1]}"

# ---- the browser, on a screen that nobody sees
SCREEN, PORT = f":{90 + os.getpid() % 100}", 4400 + os.getpid() % 100
work = tempfile.mkdtemp(prefix="webkit-"); quiet = {"stdout": subprocess.DEVNULL, "stderr": subprocess.DEVNULL}
screen = subprocess.Popen(["Xvfb", SCREEN, "-screen", "0", "1400x1100x24"], **quiet); time.sleep(1.5)
driver = subprocess.Popen(["WebKitWebDriver", f"--port={PORT}"], env={**os.environ, "DISPLAY": SCREEN, "GDK_BACKEND": "x11", "LIBGL_ALWAYS_SOFTWARE": "1", "XDG_RUNTIME_DIR": work}, **quiet); time.sleep(1.5)
straight = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def ask(how, path, body=None):
    request = urllib.request.Request(f"http://127.0.0.1:{PORT}{path}", method=how, data=None if body is None else json.dumps(body).encode(), headers={"Content-Type": "application/json"})
    try:
        return json.loads(straight.open(request, timeout=1300).read())["value"]
    except urllib.error.HTTPError as e:
        raise RuntimeError(e.read().decode()[:900]) from None


session = "/session/" + ask("POST", "/session", {"capabilities": {"alwaysMatch": {"browserName": "MiniBrowser", "webkitgtk:browserOptions": {"binary": BROWSER, "args": ["--automation"]}}}})["sessionId"]
ask("POST", session + "/timeouts", {"script": 1200000, "pageLoad": 120000}); ask("POST", session + "/window/rect", {"width": 900, "height": 760})


def go(address):
    ask("POST", session + "/url", {"url": HOME + address})


def js(body):
    """The body of an async function, run in the page."""
    got = ask("POST", session + "/execute/async", {"script": f"const done = arguments[arguments.length - 1]; (async () => {{ {body} }})().then((v) => done({{ v }}), (e) => done({{ e: `${{e}} ${{e && e.stack}}` }}));", "args": []})
    if "e" in got:
        raise RuntimeError(got["e"])
    return got.get("v")


def wait(what, seconds=60):
    end = time.time() + seconds
    while time.time() < end:
        if js(f"return !!({what});"):
            return True
        time.sleep(0.3)
    return False


def press(css):
    """A click by the browser itself: only after one does it let a page make a sound."""
    [found] = ask("POST", session + "/element", {"using": "css selector", "value": css}).values()
    ask("POST", f"{session}/element/{found}/click", {})


def look(name):
    (OUT / name).write_bytes(base64.b64decode(ask("GET", session + "/screenshot")))


try:
    # ---- the film maker by itself, with each way of packing that there is
    HANDED = MADE.replace("data: btoa(s)", "bytes: await fetch('/film', { method: 'POST', body: made.film }).then(() => b.length)")
    ONLY = "const was = {0}.isConfigSupported.bind({0}); {0}.isConfigSupported = async (c) => (c.codec.startsWith('{1}') ? was(c) : {{ supported: false }});"
    for what, before, kinds in [("as it is", "", ["H.264", "AAC"]), ("with Opus", ONLY.format("AudioEncoder", "opus"), ["H.264", "Opus"]), ("with VP9", ONLY.format("VideoEncoder", "vp09"), ["VP9", "AAC"]), ("without an encoder for the sound", "window.AudioEncoder = undefined;", ["H.264", "uncompressed sound"])]:
        go("/lab.html"); js(before); got = js(f"return await ({HANDED})({{}});")
        if got.pop("bytes", 0):
            got["path"] = OUT / f"webkit film - {what}.{got['name']}"; got["path"].write_bytes(handed.pop("/film"))
        judge(check, f"WebKit, {what}", got, kinds, seen=("good", "unknown"))      # here the browser does not always say which picture it shows

    # ---- the page: a flat film and one in 3D, made in the Save box
    FILM = "() => !document.getElementById('film-done').hidden || (!document.getElementById('film-ask').hidden && document.getElementById('film-note').textContent)"
    def film(name):
        js("document.getElementById('film-wide').click(); document.getElementById('film-go').click();")
        check(wait(f"({FILM})()", 600) and js("return !document.getElementById('film-done').hidden"), f"WebKit, {name}: a film is made", js("return document.getElementById('save-film').textContent"))
        js("await fetch('/page', { method: 'POST', body: await (await fetch(document.getElementById('film-seen').src)).blob() });"); path = OUT / f"webkit {name}.mp4"; path.write_bytes(handed.pop("/page")); wait("document.getElementById('film-seen').readyState >= 1", 10); look(f"webkit {name}.png")
        seen = js("const v = document.getElementById('film-seen'); return [v.videoWidth, v.videoHeight, v.hidden, !!v.error];"); check(seen == [W, H, False, False], f"WebKit, {name}: the box shows it", seen)
        return path, about(path)
    go("/index.html"); check(wait("window.slopLoaded && !document.getElementById('play').disabled", 40), "WebKit: the page starts, and draws the sample"); js("window.wrong = []; addEventListener('error', (e) => wrong.push(e.message)); addEventListener('unhandledrejection', (e) => wrong.push(String(e.reason)));")
    js("document.getElementById('save').click();"); path, (video, audio, wrong) = film("flat"); seen = pictures(path)
    check(not wrong and int(video["nb_frames"]) == 175 and abs(float(audio["duration"]) - 17.5) < 0.03 and apart(seen[10], seen[60]) > 4, "WebKit, flat: the pattern goes past while the tune plays", [wrong, video, audio])
    js("document.getElementById('save-close').click(); document.getElementById('code-solid').click();")
    check(wait("window.AFRAME && document.querySelector('#stage-view a-scene canvas') && document.getElementById('stage-say').textContent !== 'Loading the 3D stage.'", 60), "WebKit: the stage opens", js("return document.getElementById('stage-say').textContent")); js("document.getElementById('stage-view').scrollIntoView();"); time.sleep(2)
    js("document.getElementById('save').click(); document.getElementById('film-inside').click();"); path, (video, audio, wrong) = film("in 3D"); seen = pictures(path); heard = sound(path)
    check(not wrong and int(video["nb_frames"]) == 177 and max(seen[0]) > 90 and all(apart(seen[a], seen[a + 10]) > 0.4 for a in range(10, 150, 10)), "WebKit, in 3D: there is something in every picture, and it moves", [wrong, video, max(seen[0]), [round(apart(seen[a], seen[a + 10]), 2) for a in range(10, 150, 10)]])
    check(max(map(abs, heard[:RATE // 2 - 600])) < 0.003 and max(map(abs, heard[RATE // 2:RATE // 2 + 4800])) > 0.03, "WebKit, in 3D: the first note comes with the first sign")
    js("document.getElementById('save-close').click();"); before = js("return document.querySelector('[slop-eye]').components['slop-eye'].orbit.round;"); time.sleep(1.5)
    check(js("return document.querySelector('[slop-eye]').components['slop-eye'].orbit.round;") > before and js("return getComputedStyle(document.querySelector('a-scene canvas')).visibility;") == "visible", "WebKit, in 3D: afterwards the stage goes on")
    # ---- a motif is opened with two taps, and its statement hangs there until one goes back
    EYE, PAINTING = (f"document.querySelector('[{name}]').components['{name}']" for name in ("slop-eye", "slop-painting")); STILL = f"!{EYE}.move && !{PAINTING}.waiting.length && {PAINTING}.upTo === null"
    TAP = "const hand = document.getElementById('stage-hand'), tap = (x, y) => { for (const type of ['pointerdown', 'pointerup']) hand.dispatchEvent(new PointerEvent(type, { pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, bubbles: true, cancelable: true })); };"
    CROWD = f"[...{PAINTING}.parts.values()].flatMap((m) => m.userData.crowd)"
    js("document.getElementById('stage-open').click();"); check(wait(f"{EYE}.inside && {STILL}"), "WebKit: the stage takes the window"); time.sleep(0.5)
    js(TAP + f"const r = hand.getBoundingClientRect(), v = new AFRAME.THREE.Vector3(...{CROWD}.find((o) => o.slice === 6).at).project({EYE}.el.sceneEl.camera); tap(r.left + (v.x + 1) / 2 * r.width, r.top + (1 - v.y) / 2 * r.height);"); wait(f"{EYE}.around && {STILL}"); time.sleep(0.8); held = js(f"return {EYE}.around && {EYE}.around.slice;")
    js(TAP + "tap(innerWidth / 2, innerHeight / 2);"); check(wait(f"!{EYE}.around && {STILL}"), "WebKit: a motif opens"); time.sleep(1); look("webkit inside a motif.png"); tiles, told = js(f"return {CROWD}.length;"), js("return document.getElementById('stage-say').textContent;")
    js("document.getElementById('st-out').click();"); wait(STILL); back = js(f"return {EYE}.around && {EYE}.around.slice;"); js("document.getElementById('stage-close').click();")
    check([held, tiles, back] == [6, 27, 6] and told.startswith("Line 10, opened"), "WebKit: a statement hangs in the air, a tile for every character, and one comes back out", [held, tiles, back, told])
    # ---- a value is changed by its pieces, and a number painted as its square
    PIECES = "const at = (f) => document.querySelector(`#editor li.step.sel [data-field='${f}']`).closest('.field'), tap = (f, words) => { const b = [...at(f).querySelectorAll('button')].find((b) => b.textContent === words && b.offsetParent); if (!b) throw new Error('nothing says ' + words); b.click(); };"
    js("document.querySelector(\"label[for='mode-write']\").click(); document.getElementById('ed-classes').click(); document.querySelector(\"#editor li.step[data-id='n13'] > .step-head\").click();"); check(wait("document.querySelectorAll('#editor li.step.sel .strip .piece').length === 5"), "WebKit: a step opens with the pieces of its values")
    got = js(PIECES + """tap("value", "3"); tap("value", "4"); const c = at("value").querySelector("canvas.square"), r = c.getBoundingClientRect(); c.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }));
      const painted = at("value").querySelector("input").value; tap("value", "+"); tap("value", "len(…)"); tap("value", "Text"); const spell = at("value").querySelector(".spell"), ready = document.activeElement === spell; spell.value = "wool"; spell.dispatchEvent(new InputEvent("input", { bubbles: true }));
      const colours = [...at("value").querySelectorAll(".strip canvas")].map((c) => new Set(new Uint32Array(c.getContext("2d").getImageData(0, 0, c.width, c.height).data.buffer)).size); at("value").scrollIntoView();
      return { painted, want: String((await import("./pattern.js")).repaintNumber(34n, 4, 4)), value: at("value").querySelector("input").value, ready, colours, code: document.getElementById("written").textContent.split("\\n").find((l) => l.startsWith("shelf =")), wide: document.documentElement.scrollWidth - innerWidth };""")
    look("webkit pieces.png"); check(got["painted"] == f"Shelf({got['want']})" and got["value"] == f"Shelf({got['want']} + len(\"wool\"))" and got["ready"] and min(got["colours"]) > 1 and got["code"] == "shelf = " + got["value"] and got["wide"] <= 0, "WebKit: a number is painted and a value goes on by taps", got)
    # ---- the song that comes with the page, and the sound of a video
    js("document.querySelector(\"label[for='mode-sound']\").click();"); check(wait("document.getElementById('stage-example').textContent === 'Play Carol of the Bells' && document.getElementById('stage-example').offsetParent", 30), "WebKit: a song is there for whoever comes for the first time"); js("document.getElementById('stage-view').scrollIntoView();"); press("#stage-example")
    check(wait("/^0:(0[3-9]|[1-4])/.test(document.getElementById('st-time').textContent)", 90) and js("return document.getElementById('st-play').textContent;") == "Stop" and js("return document.getElementById('song-stays').textContent;") == "", "WebKit: it is fetched and played", js("return [document.getElementById('st-time').textContent, document.getElementById('stage-say').textContent, document.getElementById('song-stays').textContent];")); look("webkit example.png")
    js("document.getElementById('st-play').click(); document.getElementById('stage-close').click(); document.querySelector(\"label[for='draw-flat']\").click();")
    got = js("const file = new File([await (await fetch('/phone.mp4')).blob()], 'phone.mp4', { type: 'video/mp4' }), { openSoundFile } = await import('./audio.js'), tape = await openSoundFile(file); return [tape.file.type, file.size > tape.file.size * 3, tape.seconds, tape.channels];")
    check(got[0] == "audio/aac" and got[1] and abs(got[2] - 8.3) < 0.3 and got[3] == 2, "WebKit: the sound of a video can be unpacked by itself", got)
    js("const file = new File([await (await fetch('/phone.mp4')).blob()], 'phone.mp4', { type: 'video/mp4' }), input = document.getElementById('sound-file'); Object.defineProperty(input, 'files', { configurable: true, get: () => [file] }); input.dispatchEvent(new Event('change')); delete input.files;")
    check(wait("document.getElementById('sound-status').textContent.startsWith('phone.mp4 is open.')", 60) and "120beats a minute" in js("return [...document.querySelectorAll('#stats li')].map((li) => li.textContent);"), "WebKit: and is drawn", js("return [document.getElementById('sound-status').textContent, document.getElementById('stats').textContent];"))
    check(js("return wrong;") == [], "WebKit: the page logged no errors", js("return wrong;"))
    # ---- a link to that song: it fills the window, and one click plays it
    go("/lab.html"); go("/index.html#carol"); js("window.wrong = []; addEventListener('error', (e) => wrong.push(e.message)); addEventListener('unhandledrejection', (e) => wrong.push(String(e.reason)));")
    check(wait("document.querySelector('.poster') && document.getElementById('stage-example').offsetParent && document.activeElement.id === 'stage-example'", 60) and js(f"return !{EYE}.inside && document.getElementById('stage-view').getBoundingClientRect().height === innerHeight;"), "WebKit: a link to the song opens it over the window", js("return [document.getElementById('stage-say').textContent, document.activeElement.id];")); time.sleep(2); look("webkit poster.png"); press("#stage-example")
    check(wait("/^0:(0[3-9]|[1-4])/.test(document.getElementById('st-time').textContent)", 90) and js(f"return {EYE}.inside;") and js("return document.getElementById('st-play').textContent;") == "Stop" and js("return wrong;") == [], "WebKit: and one click plays it", js("return [document.getElementById('st-time').textContent, document.getElementById('stage-say').textContent, wrong];"))
    # ---- a song from a link: it is fetched piece by piece, read, and then there like that one
    go("/lab.html"); go("/index.html#song=" + js("return encodeURIComponent(location.origin + '/shchedryk.mp3');") + "&as=music&in=stitches,night"); js("window.wrong = []; addEventListener('error', (e) => wrong.push(e.message)); addEventListener('unhandledrejection', (e) => wrong.push(String(e.reason)));")
    check(wait("document.querySelector('.poster') && document.getElementById('stage-example').textContent === 'Play shchedryk.mp3' && document.activeElement.id === 'stage-example'", 120) and js("return [document.querySelector('input[name=solid]:checked').value, document.querySelector('input[name=sky]:checked').value, document.title];") == ["stitches", "night", "shchedryk.mp3 · See Your Slop"], "WebKit: a song from a link opens over the window, in the look that was sent", js("return [document.getElementById('sound-status').textContent, document.getElementById('stage-example').textContent, document.activeElement.id, document.title, wrong];")); press("#stage-example")
    check(wait("/^0:(0[3-9]|[1-4])/.test(document.getElementById('st-time').textContent)", 90) and js("return wrong;") == [], "WebKit: and one click plays that one", js("return [document.getElementById('st-time').textContent, document.getElementById('stage-say').textContent, wrong];"))
finally:
    try:
        ask("DELETE", session)
    except Exception:
        pass
    driver.terminate(); screen.terminate(); server.shutdown()
print(f"webkit: {len(fails)} FAILED" if fails else "webkit: all passed")
sys.exit(1 if fails else 0)
