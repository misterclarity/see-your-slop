"""Open a sound file in a real browser, and check that what is drawn, what is heard and what lights up are the same song.

The song is made up (test/band.mjs), so every note, beat and part of it is known. What the page gives to the browser's player
is kept and compared with the file, sample for sample. Needs Python with playwright, Node, Chrome or Chromium, and ffmpeg.
A-Frame is loaded from the network, as on the page. Run from the repository root:

    python3 test/browser/song_walkthrough.py

Set CHROME to the browser's path if playwright does not find one. Screenshots go to out/. Without a graphics card the 3D is
slow, so the windows here are small.
"""
import base64
import functools
import http.server
import json
import math
import os
import pathlib
import shutil
import subprocess
import sys
import tempfile
import threading
import time

from playwright.sync_api import sync_playwright

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from films import RATE, about, late, sound
from tablet import Tablet

ROOT = pathlib.Path(__file__).resolve().parents[2]
OUT = ROOT / "out"
OUT.mkdir(exist_ok=True)
WORK = pathlib.Path(tempfile.mkdtemp(prefix="song-"))
fails = []


def check(ok, what, got=None):
    if not ok:
        fails.append(what)
        print("FAIL", what, "" if got is None else f"\n   got {got!r}"[:900])


class Server(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def translate_path(self, path):
        if path.startswith("/song/"):
            return str(WORK / path[6:])
        return str(WORK / path[1:].split("?")[0]) if path.startswith("/see-your-slop/") else super().translate_path(path)      # the copy as it is served, at an address like its own


server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Server, directory=str(ROOT / "site")))
threading.Thread(target=server.serve_forever, daemon=True).start()
URL = f"http://127.0.0.1:{server.server_address[1]}/index.html"

# ---- the songs: one of more than two minutes, a short one, and one of eleven minutes, which is silence with a note at the start
def song(name, parts, bpm):
    return json.loads(subprocess.run(["node", str(ROOT / "test" / "band.mjs"), str(WORK / name), str(parts), str(bpm)], capture_output=True, check=True).stdout)
LONG, SHORT = song("long.wav", 24, 112), song("short.wav", 1, 120)
ALL = LONG["seconds"] + 0.3; ENDS = math.ceil(ALL * 8)      # how long the first one is, in seconds and in eighths of a second
def plain(name, seconds, f, rate=8000):
    n = int(seconds * rate)
    head = b"RIFF" + (36 + n).to_bytes(4, "little") + b"WAVEfmt " + (16).to_bytes(4, "little") + b"\x01\x00\x01\x00" + rate.to_bytes(4, "little") * 2 + b"\x01\x00\x08\x00data" + n.to_bytes(4, "little")
    (WORK / name).write_bytes(head + f(n, rate))
wave = lambda n, rate, hz=220: bytes(int(128 + 90 * math.sin(2 * math.pi * hz * i / rate)) for i in range(n))
plain("eleven.wav", 660, lambda n, rate: wave(rate * 2, rate) + bytes([128]) * (n - rate * 2 - rate * 80) + (wave(rate, rate, 330) * 80))
plain("silence.wav", 3, lambda n, rate: bytes([128]) * n)
(WORK / "notes.mp3").write_bytes(b"This is not a sound, it only says so." * 40)
shutil.copy(ROOT / "site" / "shchedryk.mp3", WORK / "bells.mp3")      # the song that comes with the page
# ---- and videos of the short one: one with its samples as they are, one as phones make them, one of another kind, and one without sound
def video(name, *how, sound=True):
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-nostdin", "-f", "lavfi", "-i", "testsrc=size=640x360:rate=25", *(["-i", str(WORK / "short.wav")] if sound else []), "-t", str(SHORT["seconds"] + 0.3), *how, str(WORK / name)], check=True)
video("plain.mov", "-c:v", "mpeg4", "-b:v", "4M", "-c:a", "pcm_s16le"); video("phone.mp4", "-c:v", "mpeg4", "-b:v", "4M", "-c:a", "aac", "-b:a", "192k"); video("other.webm", "-c:v", "libvpx", "-c:a", "libopus"); video("mute.mp4", "-c:v", "mpeg4", sound=False)

# ---- another site, which has these files too. It lets other pages have what is in open/ and slow/, piece by piece, and not what is in closed/
class Elsewhere(http.server.BaseHTTPRequestHandler):
    asked = []

    def log_message(self, *args):
        pass

    def do_GET(self):
        place, name = self.path.split("?")[0].strip("/").split("/"); self.asked.append(f"{place}/{name}"); body = (WORK / name).read_bytes() if (WORK / name).is_file() else b""
        self.send_response(200 if body else 404); self.send_header("Content-Type", "text/html" if name.endswith(".html") else "application/octet-stream"); self.send_header("Content-Length", str(len(body)))
        if place != "closed":
            self.send_header("Access-Control-Allow-Origin", "*")
        self.end_headers()
        try:
            for k in range(0, len(body), 65536):
                self.wfile.write(body[k:k + 65536]); time.sleep(0.2 if place == "slow" else 0)
        except OSError:
            self.asked.append("stopped")


(WORK / "page.html").write_text("<h1>A page about a song</h1>")
elsewhere = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Elsewhere); threading.Thread(target=elsewhere.serve_forever, daemon=True).start()
THERE = f"http://127.0.0.1:{elsewhere.server_address[1]}/"

EYE, PAINTING = "document.querySelector('[slop-eye]').components['slop-eye']", "document.querySelector('[slop-painting]').components['slop-painting']"
DISCO = "document.querySelector('[slop-disco]').components['slop-disco']"
# What the page gives to the player, and the player itself. And, but for SPY alone, somebody who has been here before and left the stage empty.
SPY = """window.navigator.share = undefined;
(() => { const Was = window.Audio; window.players = []; window.Audio = class extends Was { constructor(...a) { super(...a); players.push(this); } };
  const make = URL.createObjectURL.bind(URL); window.given = []; URL.createObjectURL = (b) => { const u = make(b); if (b instanceof Blob && !(b instanceof File) && b.type === 'audio/wav') given.push({ u, b }); return u; };
  window.speaker = () => players.find((p) => p.src && given.some((g) => g.u === p.src)); })();"""
WATCH = "try { if (localStorage.getItem('see-your-slop:on-stage:v1') === null) localStorage.setItem('see-your-slop:on-stage:v1', ''); } catch { }" + SPY
# The last sound that was given to the player against the file. `at`: from which second of the file on it is, or null to look for nothing; what comes back is how far the two are apart at the most, of 32768, at a few places
HEARD = """async ({ name, places }) => {
  const last = given[given.length - 1]; if (!last) return null;
  const wav = new DataView(await last.b.arrayBuffer()), channels = wav.getUint16(22, true), rate = wav.getUint32(24, true), all = new Int16Array(wav.buffer.slice(44));
  if (!window.files) window.files = {};
  if (!files[name]) { const audio = await new OfflineAudioContext(1, 1, 48000).decodeAudioData(await (await fetch('/song/' + name)).arrayBuffer()); files[name] = Array.from({ length: audio.numberOfChannels }, (_, c) => audio.getChannelData(c)); }
  const from = files[name], off = places.map(([here, there, many = 4000]) => { let most = 0, loud = 0; for (let i = 0; i < many; i++) for (let c = 0; c < channels; c++) { const v = all[(Math.round(here * rate) + i) * channels + c], w = (from[c] || from[0])[Math.round(there * rate) + i] * 32768; most = Math.max(most, Math.abs(v - w)); loud = Math.max(loud, Math.abs(w)); } return [Math.round(most), Math.round(loud)]; });
  return { seconds: all.length / channels / rate, channels, rate, off, times: given.length };
}"""
# Which eighths of a second of the file the last sound is made of: a number for each of its own, null for silence, -1 for what is not in the file. `most`: so many of them
PIECES = """async ({ name, most = 1e9 }) => { const last = given[given.length - 1], w = new DataView(await last.b.arrayBuffer()), step = w.getUint16(22, true), all = new Int16Array(w.buffer.slice(44)), n = all.length / step, audio = await new OfflineAudioContext(1, 1, 48000).decodeAudioData(await (await fetch('/song/' + name)).arrayBuffer()), l = audio.getChannelData(0), out = [];
  for (let k = 0; k * 6000 < n && k < most; k++) { let loud = 0; for (let i = 0; i < 6000; i++) loud = Math.max(loud, Math.abs(all[(k * 6000 + i) * step])); if (!loud) { out.push(null); continue; }
    let found = -1; for (let m = 0; m * 6000 + 6000 <= l.length && found < 0; m++) { let ok = true; for (let i = 300; i < 5700 && ok; i += 9) ok = Math.abs(all[(k * 6000 + i) * step] - l[m * 6000 + i] * 32768) <= 1; if (ok) found = m; } out.push(found); }
  return out; }"""
NOTES = "async (text) => { const { unpackPainting } = await import('./painting.js'), { strokesOf } = await import('./brush.js'); const p = unpackPainting(text); return p && { notes: p.slices.map((s) => (s.kind === 'note' ? s.note : s.kind === 'noise' ? 'x' : '.')), strokes: strokesOf(p).map((s) => [s.from, s.to]), stands: strokesOf(p).map((s) => s.stand) }; }"
STAGE = f"() => {{ const p = {PAINTING}; return {{ heard: p.heard, past: p.past, upTo: p.upTo, waiting: p.waiting.length, parts: p.parts.size, from: Math.min(...[...p.parts.values()].map((m) => m.userData.from)), to: Math.max(...[...p.parts.values()].map((m) => m.userData.to)), eye: {EYE}.eye.toArray(), time: document.getElementById('st-time').textContent, player: window.speaker() ? speaker().currentTime : null, says: document.getElementById('st-play').textContent }}; }}"
ASKED = "(name) => performance.getEntriesByType('resource').filter((one) => one.name.endsWith(name)).length"      # how often a file was fetched
TOUCHY = "window.asked = 0; if (window.DeviceOrientationEvent) DeviceOrientationEvent.requestPermission = async () => { asked++; return 'granted'; };"      # as iPads and iPhones do
TAPS = """() => [...document.querySelectorAll('button, a[href], input, select, summary, label')].filter((one) => { const r = one.getBoundingClientRect(), top = r.width && document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return top && one.contains(top); }).map((one) => one.textContent.trim())"""      # what can be tapped, because nothing covers it
SOUNDS = "() => window.speaker() && !speaker().paused && speaker().currentTime > 0.6"
stats = lambda page: page.evaluate("[...document.querySelectorAll('#stats li')].map((li) => li.textContent)")
status = lambda page: page.inner_text("#sound-status")
OPENED = "() => / is open\\./.test(document.getElementById('sound-status').textContent)"
SEEK = "(k) => { const s = document.getElementById('st-seek'); s.value = k; s.dispatchEvent(new Event('input', { bubbles: true })); s.dispatchEvent(new Event('change', { bubbles: true })); }"


with sync_playwright() as pw:
    chrome = os.environ.get("CHROME") or next((p for p in ["/opt/pw-browsers/chromium", "/usr/bin/google-chrome", "/usr/bin/chromium"] if os.path.isfile(p)), None)
    browser = pw.chromium.launch(**({"executable_path": chrome} if chrome else {}), args=["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"])
    errors = []

    def new(width, height, touch=False, script=WATCH, **more):
        context = browser.new_context(viewport={"width": width, "height": height}, has_touch=touch, is_mobile=touch, permissions=["clipboard-read", "clipboard-write", "accelerometer", "gyroscope", "magnetometer"], accept_downloads=True, **more)
        context.add_init_script(script)
        page = context.new_page()
        page.on("pageerror", lambda e: errors.append("uncaught: " + (e.stack or str(e))[:500]))
        page.on("console", lambda m: m.type == "error" and errors.append("console: " + m.text[:300]))
        return context, page

    def choose(page, name):
        """As somebody would: the button opens the browser's own box, and a file is chosen there."""
        with page.expect_file_chooser() as chooser:
            page.click("#sound-open")
        chooser.value.set_files(str(WORK / name))

    def another_day(page, wait=500):
        """The page is closed and opened again."""
        page.goto("about:blank"); page.goto(URL + "#sound"); page.wait_for_function("window.slopLoaded"); page.wait_for_timeout(wait)

    def until(page, there, seconds=20):
        """Wait until this is so of what the page answers later: wait_for_function takes the promise itself for a yes."""
        for _ in range(int(seconds * 10)):
            if page.evaluate(there):
                return
            page.wait_for_timeout(100)
        raise TimeoutError(there[:200])

    # what the browser keeps of the songs, and what stands on the shelf
    BASE = """() => new Promise((go) => { const asked = indexedDB.open('see-your-slop', 1); asked.onsuccess = () => { const db = asked.result, t = db.transaction(['songs', 'files']), songs = t.objectStore('songs').getAll(), files = t.objectStore('files').getAll(); t.oncomplete = () => { db.close(); go({ songs: songs.result.map((s) => [s.name, s.count, s.voice]).sort(), files: files.result.map((f) => f.bytes.byteLength) }); }; }; })"""
    SHELF = "[...document.querySelectorAll('#kept-list li')].map((li) => li.querySelector('span').textContent + ' | ' + li.querySelector('small').textContent)"

    def plays(page, button, *places, name="long.wav"):
        """Press Play, or another such button, while the file is still asleep: what is said meanwhile, and then what is heard."""
        before = page.evaluate("given.length"); page.evaluate("(id) => document.getElementById(id).click()", button); said = [status(page), page.inner_text("#stage-say") if page.is_visible("#stage") else "", page.evaluate("(id) => document.getElementById(id).textContent", button)]
        page.wait_for_function("(n) => given.length > n + 1 && speaker() && speaker().currentTime > 0.4", arg=before, timeout=30000); return said, page.evaluate(HEARD, {"name": name, "places": list(places)}) if places else None

    # ---- flat: the file is drawn, and Play plays it
    context, flat = new(900, 760)
    flat.goto(URL + "#sound"); flat.wait_for_function("window.slopLoaded"); flat.click("label[for='draw-flat']"); flat.click("label[for='width-60']")
    check(flat.is_visible("#sound-open") and flat.is_hidden("#sound-file") and flat.is_hidden("#sound-song") and flat.get_attribute("#sound-file", "accept").startswith("audio/*"), "flat: there is a button to open a sound file")
    choose(flat, "long.wav"); flat.wait_for_function(OPENED, timeout=60000); flat.wait_for_selector("#pattern img")
    said = stats(flat)
    check(status(flat).startswith("long.wav is open. Play plays the file itself") and flat.inner_text("#song-name") == "long.wav, 3:26" and flat.is_checked("#read-music") and "Drawn from long.wav" in flat.inner_text("#note"), "flat: it says what is open, and how it was read", [status(flat), flat.inner_text("#song-name"), flat.inner_text("#note")])
    check("112beats a minute" in said and any(s.endswith("chords") for s in said) and "C2 to C6lowest and highest note" in said, "flat: its notes, chords and beat are counted", said)
    flat.evaluate("scrollTo(0, 0)"); flat.click("#play"); flat.wait_for_timeout(1300)
    got = flat.evaluate(HEARD, {"name": "long.wav", "places": [[0, 0], [1.7, 1.7], [60, 60], [205, 205]]})
    check(got and got["channels"] == 2 and abs(got["seconds"] - ALL) < 0.13 and all(off <= 1 and loud > 500 for off, loud in got["off"]), "flat: what plays is the file, sample for sample, to its end", got)
    first = flat.evaluate("() => { const m = document.querySelector('.mark.now'); return m && [m.offsetLeft, m.offsetTop, speaker().currentTime]; }"); flat.wait_for_timeout(1500); then = flat.evaluate("() => { const m = document.querySelector('.mark.now'); return m && [m.offsetLeft, m.offsetTop, speaker().currentTime]; }")
    check(first and then and first[:2] != then[:2] and 1 < then[2] - first[2] < 2.5, "flat: a frame goes along with it", [first, then])
    flat.click("#play"); check(flat.inner_text("#play") == "Play" and flat.evaluate("!document.querySelector('.mark.now') && speaker() === undefined || speaker().paused"), "flat: Stop stops it")
    # from a symbol on, and one phrase by itself
    where = flat.evaluate("""async () => { const img = document.querySelector('#pattern img'); const { drawSound } = await import('./sound.js'); return [img.clientWidth, img.clientHeight, +img.dataset.rows]; }""")
    cell = where[0] / 60
    flat.locator("#pattern img").first.click(position={"x": cell * 18, "y": cell * 8}); flat.wait_for_selector("#tapped:not([hidden])")
    what = flat.inner_text("#tapped-text"); starts = float(what.split(". ")[-1].split(" ")[0]) if "seconds in" in what else -1
    check(flat.inner_text("#tapped-play") == "Play from here" and starts >= 0, "flat: a symbol of a song is a place to play it from", [what, flat.inner_text("#tapped-play")])
    flat.click("#tapped-play"); flat.wait_for_timeout(500); at = round(starts * 8) / 8
    got = flat.evaluate(HEARD, {"name": "long.wav", "places": [[1, at + 1], [30, at + 30]]})
    check(got and abs(got["seconds"] - (ALL - at)) < 0.13 and all(off <= 1 for off, _ in got["off"]) and flat.inner_text("#play") == "Stop", "flat: and it plays from there to the end", [at, got])
    flat.click("#play"); flat.keyboard.press("Escape")
    flat.screenshot(path=str(OUT / "song-flat.png"))
    link = flat.evaluate("async () => { document.getElementById('sound-share').click(); await new Promise((go) => setTimeout(go, 300)); return [await navigator.clipboard.readText(), document.getElementById('sound-shared').textContent]; }")
    check("#sound=" in link[0] and "the notes of the first two minutes" in link[1] and "not the sound" in link[1], "flat: a link has its notes, and says for how long", link[1])
    other = context.new_page(); other.goto(link[0]); other.wait_for_function("window.slopLoaded"); other.wait_for_selector("#pattern img")
    check("Opened a shared drawing, 120 seconds long" in status(other) and "112beats a minute" in stats(other), "flat: and that link opens", [status(other), stats(other), len(link[0])]); other.close()

    # ---- the same file in 3D, without opening it again
    flat.click("label[for='draw-solid']"); flat.wait_for_selector("#stage-view a-scene canvas", timeout=30000); flat.wait_for_function(f"() => {PAINTING}.parts.size > 100 && !{PAINTING}.waiting.length", timeout=60000)
    seen = flat.evaluate(STAGE)
    check(flat.inner_text("#stage-example") == "Play it" and flat.inner_text("#stage-open") == "Step inside" and flat.is_visible("#st-seek") and " of 3:2" in seen["time"] and seen["from"] == 0 and seen["to"] <= 960, "3D: it hangs there as well, with a slider, and two minutes of it at a time", [flat.inner_text("#stage-example"), seen])
    check("long.wav hangs around the place where you would stand" in flat.inner_text("#note"), "3D: it says what that is", flat.inner_text("#note"))
    before = flat.evaluate("given.length"); flat.click("#stage-example"); flat.wait_for_function("(n) => given.length > n && speaker() && speaker().currentTime > 1", arg=before, timeout=30000)
    got = flat.evaluate(HEARD, {"name": "long.wav", "places": [[1, 1], [64, 64]]}); steps = []
    for _ in range(4):
        flat.wait_for_timeout(700); steps.append(flat.evaluate(STAGE))
    check(got and abs(got["seconds"] - ALL) < 0.3 and all(off <= 1 for off, _ in got["off"]), "3D: what plays is the file", got)
    check(all(0 <= s["player"] - s["heard"] / 8 < 0.6 and s["upTo"] == s["heard"] for s in steps) and steps[-1]["heard"] > steps[0]["heard"] and flat.inner_text("#st-play") == "Stop", "3D: and the symbols come as they are heard", [(s["player"], s["heard"]) for s in steps])
    check(flat.is_hidden("#st-go") and flat.is_hidden("#st-clear") and flat.is_visible("#st-disco") and flat.is_visible("#st-seek"), "3D: while it plays, what is for painting is out of the way")
    flat.screenshot(path=str(OUT / "song-inside.png"))
    # to another place, while it plays: the older parts have gone, new ones have come, and one stands where that part hangs
    flat.evaluate(SEEK, ENDS - 100); flat.wait_for_timeout(2500); far = flat.evaluate(STAGE); got = flat.evaluate(HEARD, {"name": "long.wav", "places": [[1, (ENDS - 100) / 8 + 1]]})
    check(got and got["off"][0][0] <= 1 and abs(got["seconds"] - (ALL - (ENDS - 100) / 8)) < 0.3 and far["heard"] >= ENDS - 100, "3D: the slider goes to another place in it", [got, far])
    check(far["to"] > ENDS - 20 and far["from"] >= ENDS - 1000 and far["to"] - far["from"] <= 960 and math.hypot(far["eye"][0], far["eye"][2]) > 12, "3D: there the last two minutes hang, and one stands in the middle of what is heard", far)
    flat.wait_for_function(f"() => !{PAINTING}.waiting.length", timeout=30000)
    crowd = flat.evaluate(f"() => {{ const rows = {DISCO}.lights.dials.crowd.value.image.data; let wrong = 0, many = 0; for (const m of {PAINTING}.parts.values()) for (const o of m.userData.crowd) {{ many++; const k = ((o.slice % 960) * 4 + o.slot - 1) * 12; if (Math.abs(rows[k] - o.at[0]) + Math.abs(rows[k + 2] - o.at[2]) > 1e-3) wrong++; }} return [many, wrong]; }}")
    check(crowd[0] > 300 and crowd[1] == 0, "3D: every symbol that hangs there has its own place in the table of the disco", crowd)
    # stopped, it goes on from there
    flat.click("#st-play"); flat.wait_for_timeout(200); stopped = flat.evaluate(STAGE); slider = flat.evaluate("+document.getElementById('st-seek').value"); flat.click("#st-play"); flat.wait_for_timeout(1500)
    got = flat.evaluate(HEARD, {"name": "long.wav", "places": [[0.5, slider / 8 + 0.5]]})
    check(stopped["says"] == "Play" and slider > ENDS - 100 and got["off"][0][0] <= 1, "3D: Stop, and Play goes on where it was", [stopped, slider, got])
    flat.evaluate(SEEK, ENDS - 20); flat.wait_for_function("() => document.getElementById('st-play').textContent === 'Play'", timeout=30000)
    check(flat.evaluate("+document.getElementById('st-seek').value") == 0, "3D: at the end it stops, and begins at the start the next time", flat.evaluate("+document.getElementById('st-seek').value"))
    # while nothing plays the slider shows that place
    flat.evaluate(SEEK, 700); flat.wait_for_timeout(3000); shown = flat.evaluate(STAGE)
    check(shown["says"] == "Play" and math.hypot(shown["eye"][0], shown["eye"][2]) > 12, "3D: while nothing plays, the slider goes and looks there", shown)
    flat.click("#stage-close"); flat.click("label[for='draw-flat']"); flat.wait_for_selector("#pattern img")
    check("Drawn from long.wav" in flat.inner_text("#note") and not errors, "back in the flat drawing it is still the same file", [flat.inner_text("#note"), errors[:3]])

    # ---- read as one voice, and as music again
    was = stats(flat); flat.click("label[for='read-voice']"); flat.wait_for_function("(was) => /is open/.test(document.getElementById('sound-status').textContent) && document.getElementById('stats').textContent !== was", arg="".join(was), timeout=60000)
    voice = stats(flat); flat.click("#play"); flat.wait_for_timeout(500); got = flat.evaluate(HEARD, {"name": "long.wav", "places": [[20, 20]]}); flat.click("#play")
    check(voice != was and flat.is_checked("#read-voice") and got["off"][0][0] <= 1, "it can be read as one voice, and is another drawing of the same file", [voice, got])
    flat.click("label[for='read-music']"); flat.wait_for_function("(was) => document.getElementById('stats').textContent === was", arg="".join(was), timeout=60000)

    # ---- what cannot be opened, and what has nothing in it
    choose(flat, "notes.mp3"); flat.wait_for_function("() => /could not be read/.test(document.getElementById('sound-status').textContent)", timeout=20000)
    check(status(flat) == "That file could not be read as sound. Try a WAV, MP3 or M4A file." and "long.wav" in flat.inner_text("#song-name") and stats(flat) == was, "a file that is no sound is refused, and what was there stays", [status(flat), flat.inner_text("#song-name")])
    choose(flat, "silence.wav"); flat.wait_for_function("() => /only silence/.test(document.getElementById('sound-status').textContent)", timeout=20000)
    check(flat.is_disabled("#play") and "nothing to draw" in flat.inner_text("#note"), "a file with nothing in it draws nothing", [status(flat), flat.inner_text("#note")])
    choose(flat, "eleven.wav"); flat.wait_for_function(OPENED, timeout=120000)
    check("longer than ten minutes, so it is drawn up to there" in status(flat) and flat.inner_text("#song-name") == "eleven.wav, 10:00", "of a longer file it is the first ten minutes", [status(flat), flat.inner_text("#song-name")])
    check(not errors, "none of this is an error", errors[:3]); context.close()

    # ---- dropped on the page, on a phone: it opens in 3D
    context, phone = new(390, 700, touch=True)
    phone.goto(URL); phone.wait_for_function("window.slopLoaded"); phone.wait_for_timeout(500)
    phone.evaluate("""async () => { const file = new File([await (await fetch('/song/short.wav')).arrayBuffer()], 'a rather long name for a short song.wav', { type: 'audio/wav' }), data = new DataTransfer(); data.items.add(file);
      const over = new DragEvent('dragover', { dataTransfer: data, bubbles: true, cancelable: true }); document.body.dispatchEvent(over); window.took = [over.defaultPrevented, document.body.classList.contains('dropping')]; document.body.dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true })); }""")
    phone.wait_for_function(OPENED, timeout=60000); phone.wait_for_function(f"() => document.querySelector('[slop-painting]') && {PAINTING}.parts.size && !{PAINTING}.waiting.length", timeout=60000)
    check(phone.evaluate("took") == [True, True] and phone.is_checked("#mode-sound") and phone.is_visible("#stage-example") and "120beats a minute" in stats(phone) and phone.evaluate("document.documentElement.scrollWidth <= innerWidth"), "a file that is dropped on the page is opened", [phone.evaluate("took"), stats(phone), status(phone)])
    phone.screenshot(path=str(OUT / "song-phone.png"))
    phone.tap("#stage-example"); phone.wait_for_function("() => speaker() && speaker().currentTime > 0.5", timeout=30000)
    check(phone.is_visible("#st-play") and phone.is_visible("#st-seek") and phone.evaluate("(() => { const r = document.getElementById('st-song').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; })()"), "on a phone Stop and the slider are at hand")
    phone.screenshot(path=str(OUT / "song-phone-plays.png"))
    phone.tap("#st-play"); phone.wait_for_timeout(300)
    check(phone.is_visible("#st-play") and phone.inner_text("#st-with") == "Paint with a rather long name for a…", "and Play, when it is stopped", phone.inner_text("#st-with"))
    # painted with: it is laid where one looks, in pieces when the brush is lifted, and played again from the file
    phone.evaluate("document.getElementById('brush-press').click()"); before = phone.evaluate("given.length"); phone.tap("#st-with")
    phone.wait_for_function("(n) => given.length > n && speaker() && speaker().currentTime > 0.2", arg=before, timeout=30000)
    box = phone.locator("#stage-hand").bounding_box(); cdp = context.new_cdp_session(phone); spot = {"x": box["width"] / 2, "y": 220, "id": 1}
    for hold, rest in ((1.6, 0.9), (1.6, 0.2)):
        cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [spot]}); phone.wait_for_timeout(int(hold * 1000)); cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []}); phone.wait_for_timeout(int(rest * 1000))
    phone.tap("#st-go"); phone.wait_for_timeout(500)
    phone.evaluate("document.getElementById('st-share').click()"); phone.wait_for_timeout(400); text = phone.evaluate("navigator.clipboard.readText()"); made = phone.evaluate(NOTES, text.split("#painting=")[1])
    check(made and len(made["strokes"]) >= 2 and "." in made["notes"], "painted with: each time the brush is down there is a stroke", made and made["strokes"])
    before = phone.evaluate("given.length"); phone.tap("#st-play"); phone.wait_for_timeout(700)
    pieces = phone.evaluate(PIECES, {"name": "short.wav"})
    runs = [p for p in pieces if p is not None]; rests = pieces.count(None)
    check(phone.evaluate("given.length") == before + 1 and len(pieces) == len(made["notes"]) and -1 not in pieces and runs == sorted(set(runs)) and rests >= 6 and runs[-1] - runs[0] + 1 > len(runs), "painted with: played again it is those pieces of the file, and silence between them", pieces)
    phone.tap("#st-play"); phone.tap("#stage-close"); kept = phone.evaluate("[...document.querySelectorAll('#kept-list small')].map((e) => e.textContent.split(' · ')[1])")
    check(kept == ["shown now", "sound file"] and phone.is_hidden("#song-as") and "a rather long name" in phone.inner_text("#song-name"), "painted with: it is kept, beside the file itself, and is not read anew", [kept, phone.inner_text("#song-name")])
    check(not errors, "on a phone nothing goes wrong", errors[:3]); context.close()

    # ---- painted with twice: a song goes on where it was stopped. Clear leaves the file, and a song comes on the stage whatever is there
    context, desk = new(620, 420); tap = lambda name: desk.evaluate("(id) => document.getElementById(id).click()", name)
    desk.goto(URL + "#sound"); desk.wait_for_function("window.slopLoaded"); desk.set_input_files("#sound-file", str(WORK / "long.wav")); desk.wait_for_function(OPENED, timeout=60000)
    desk.click("#stage-open"); desk.wait_for_function(f"() => {EYE}.inside && !{EYE}.move", timeout=30000)
    check(desk.is_disabled("#st-back") and desk.is_hidden("#st-go") and desk.is_visible("#st-with") and desk.is_visible("#st-play"), "a song that nobody has painted: it can be played or painted with, and there is nothing to undo")
    ends = []
    for turn in range(2):
        before = desk.evaluate("given.length"); desk.click("#st-with"); desk.wait_for_function("(n) => given.length > n && speaker() && speaker().currentTime > 2", arg=before, timeout=30000)
        if turn:
            ends.append(desk.evaluate(PIECES, {"name": "long.wav", "most": 3}))
        desk.click("#st-go"); desk.wait_for_timeout(400); ends.append(desk.inner_text("#st-with"))
    tap("st-play"); desk.wait_for_timeout(500); pieces = desk.evaluate(PIECES, {"name": "long.wav"}); tap("st-play"); there = [p for p in pieces if p is not None]; on = ends[1][0]
    check(ends[0] == ends[2] == "Paint on with long.wav" and on > 12 and ends[1] == [on, on + 1, on + 2], "painted with twice: the second time it goes on where it was stopped", ends)
    check(there[0] == 0 and on in there and there == sorted(set(there)) and there[-1] - there[0] - len(there) < 8 and 6 <= pieces.count(None) <= 12 and -1 not in pieces, "painted with twice: and so it is played, with a rest between", pieces)
    tap("st-clear"); desk.wait_for_timeout(300); cleared = [status(desk), desk.inner_text("#st-with"), desk.evaluate(f"{PAINTING}.parts.size"), desk.is_disabled("#st-back")]; tap("st-back"); desk.wait_for_timeout(500)
    check(cleared == ["Cleared. The file is still open, to paint with.", "Paint with long.wav", 0, False] and desk.evaluate(f"{PAINTING}.parts.size") > 0 and desk.inner_text("#st-with") == "Paint on with long.wav", "Clear leaves the file to paint with, and Undo brings the painting back", cleared)
    desk.click("#stage-close"); desk.set_input_files("#sound-file", str(WORK / "short.wav")); desk.wait_for_function("() => /short.wav is open/.test(document.getElementById('sound-status').textContent)", timeout=60000)
    there = [one.split(" · ")[1] for one in desk.evaluate("[...document.querySelectorAll('#kept-list small')].map((e) => e.textContent)")]
    check("short.wav hangs around" in desk.inner_text("#note") and desk.is_visible("#song-as") and len(there) == 3 and there[0] == "shown now" and "strokes" in there[1] and there[2] == "sound file", "another song comes on the stage in place of the painting, which is kept", [desk.inner_text("#note"), there])
    desk.click("#sound-clear"); once = status(desk); desk.click("#sound-clear")
    check(once.endswith("to paint with.") and status(desk) == "Cleared." and desk.is_hidden("#sound-clear") and desk.is_hidden("#sound-song") and not errors, "cleared twice, the file is gone as well", [once, status(desk), errors[:3]]); context.close()

    # ---- opened again another day: the file is still there, and Play plays it
    context, again = new(620, 420); tap = lambda name: again.evaluate("(id) => document.getElementById(id).click()", name)
    again.goto(URL + "#sound"); again.wait_for_function("window.slopLoaded"); again.click("label[for='draw-flat']"); again.set_input_files("#sound-file", str(WORK / "long.wav")); again.wait_for_function(OPENED, timeout=60000)
    until(again, f"async () => (await ({BASE})()).files.length === 1"); was, there = stats(again), again.evaluate(BASE)
    check(there == {"songs": [["long.wav", ENDS, False]], "files": [(WORK / "long.wav").stat().st_size]} and again.evaluate(SHELF) == ["long.wav | 3:26 · shown now"], "kept: a file that is opened is kept, and stands with what was painted", [there, again.evaluate(SHELF)])
    another_day(again); again.wait_for_selector("#pattern img")
    check(again.inner_text("#song-name") == "long.wav, 3:26" and again.is_checked("#read-music") and again.is_hidden("#song-stays") and stats(again)[1:] == was[1:] and "Drawn from long.wav" in again.inner_text("#note"), "opened again: the same drawing of the same file is there", [again.inner_text("#song-name"), was, stats(again)])
    said, got = plays(again, "play", [1, 1], [100, 100], [200, 200]); again.wait_for_timeout(300)
    check(said[0] == "Opening long.wav." and said[2] == "Stop" and all(off <= 1 and loud > 500 for off, loud in got["off"]) and got["channels"] == 2 and status(again) == "" and again.query_selector(".mark.now"), "opened again: Play fetches the file, and plays it", [said, got, status(again)])
    another_day(again); again.wait_for_selector("#pattern img"); before = again.evaluate("given.length"); again.click("#play"); again.click("#play"); again.wait_for_timeout(5000)
    check(again.inner_text("#play") == "Play" and again.evaluate("given.length") == before + 1 and again.evaluate("players.every((p) => p.paused || p.ended)"), "opened again: Stop while it is fetched, and nothing plays", again.inner_text("#play"))
    another_day(again); again.wait_for_selector("#pattern img"); again.click("label[for='read-voice']"); again.wait_for_function(OPENED, timeout=60000); voice = stats(again); until(again, f"async () => (await ({BASE})()).songs[0][2]"); another_day(again)
    check(again.is_checked("#read-voice") and voice != was and stats(again)[1:] == voice[1:] and len(again.evaluate(SHELF)) == 1, "opened again: it can still be read another way, and stays so", [voice, stats(again), again.evaluate(SHELF)])
    again.click("label[for='read-music']"); again.wait_for_function(OPENED, timeout=60000); until(again, f"async () => !(await ({BASE})()).songs[0][2]")
    # painted with, on three days
    another_day(again); again.click("label[for='draw-solid']"); again.wait_for_selector("#stage-view a-scene canvas", timeout=30000); again.click("#stage-open"); again.wait_for_function(f"() => {EYE}.inside && !{EYE}.move", timeout=30000)
    said, _ = plays(again, "st-with"); again.wait_for_function("() => speaker().currentTime > 2.2"); tap("st-go"); again.wait_for_timeout(400)
    check(said[1] == "Opening long.wav." and again.inner_text("#st-with") == "Paint on with long.wav", "opened again: it can be painted with", [said, again.inner_text("#st-with")])
    another_day(again, 1200); shelf = again.evaluate(SHELF); again.wait_for_selector("#stage-view a-scene canvas", timeout=30000); again.click("#stage-open"); again.wait_for_function(f"() => {EYE}.inside && !{EYE}.move", timeout=30000)
    check(len(shelf) == 2 and " | 0:0" in shelf[0] and shelf[1] == "long.wav | 3:26 · sound file" and again.inner_text("#st-with") == "Paint on with long.wav", "opened again: the painting is there, and the song to paint on with", [shelf, again.inner_text("#st-with")])
    before = again.evaluate("given.length"); tap("st-play"); tap("st-play"); again.wait_for_timeout(4000); check(again.inner_text("#st-play") == "Play" and again.evaluate("given.length") == before + 1, "opened again: stopped while the file is fetched, nothing plays in 3D either")
    another_day(again, 1200); again.wait_for_selector("#stage-view a-scene canvas", timeout=30000); again.click("#stage-open"); again.wait_for_function(f"() => {EYE}.inside && !{EYE}.move", timeout=30000)
    said, _ = plays(again, "st-play"); first = again.evaluate(PIECES, {"name": "long.wav"}); tap("st-play")
    check(said[1] == "Opening long.wav." and said[2] == "Stop" and len(first) > 12 and first == list(range(len(first))), "opened again: a painting is played from the file it was made with", [said, first])
    another_day(again, 1200); again.wait_for_selector("#stage-view a-scene canvas", timeout=30000); again.click("#stage-open"); again.wait_for_function(f"() => {EYE}.inside && !{EYE}.move", timeout=30000)
    plays(again, "st-with"); on = again.evaluate(PIECES, {"name": "long.wav", "most": 3}); again.wait_for_function("() => speaker().currentTime > 1.6"); tap("st-go"); again.wait_for_timeout(400); before = again.evaluate("given.length"); tap("st-play"); again.wait_for_function("(n) => given.length > n", arg=before); again.wait_for_timeout(300); both = again.evaluate(PIECES, {"name": "long.wav"}); tap("st-play")
    check(on == [len(first), len(first) + 1, len(first) + 2] and both[:len(first)] == first and on[0] in both and -1 not in both, "opened again: and it is painted on from where that was stopped", [len(first), on, both])
    # what is deleted goes for good the next time, and until then it can come back
    again.click("#stage-close"); drop = again.locator("#kept-list li", has_text="long.wav").locator(".kept-drop"); label = drop.get_attribute("aria-label"); drop.click(); gone = again.inner_text("#kept-said"); again.click("#kept-back")
    check(label == "Delete long.wav" and gone == "long.wav is deleted." and len(again.evaluate(SHELF)) == 2, "deleted: it can come back", [label, gone, again.evaluate(SHELF)])
    another_day(again, 6000); check(len(again.evaluate(BASE)["files"]) == 1, "deleted: and what is there stays there"); again.locator("#kept-list li", has_text="long.wav").locator(".kept-drop").click(); another_day(again, 6000); left = again.evaluate(BASE); again.locator("#kept-list li .kept-drop").first.click(); another_day(again, 6000)
    check(len(left["files"]) == 1 and again.evaluate(BASE) == {"songs": [], "files": []}, "deleted: a file goes with the last painting that was made with it", [left, again.evaluate(BASE)])
    # the browser has lost the file, but not the painting
    again.set_input_files("#sound-file", str(WORK / "short.wav")); again.wait_for_function(OPENED, timeout=60000); until(again, f"async () => (await ({BASE})()).files.length === 1"); again.wait_for_selector("#stage-view a-scene canvas", timeout=30000); again.click("#stage-open"); again.wait_for_function(f"() => {EYE}.inside && !{EYE}.move", timeout=30000)
    before = again.evaluate("given.length"); tap("st-with"); again.wait_for_function("(n) => given.length > n && speaker() && speaker().currentTime > 2", arg=before, timeout=30000); tap("st-go"); again.wait_for_timeout(400); again.click("#stage-close")
    again.evaluate("() => new Promise((go) => { indexedDB.deleteDatabase('see-your-slop').onsuccess = go; })"); another_day(again, 1200); lost = again.inner_text("#song-stays"); before = again.evaluate("given.length"); tap("stage-open"); again.wait_for_timeout(2500); tap("st-play"); again.wait_for_function("(n) => given.length > n && speaker() && speaker().currentTime > 0.4", arg=before, timeout=30000); notes = again.evaluate(PIECES, {"name": "short.wav"}); tap("st-play")
    check("not in this browser any more" in lost and len(notes) > 12 and set(notes) <= {None, -1}, "lost: then it is played from its notes, and that is said", [lost, notes])
    again.click("#stage-close"); again.set_input_files("#sound-file", str(WORK / "short.wav")); again.wait_for_function("() => /is back/.test(document.getElementById('sound-status').textContent)", timeout=60000); before = again.evaluate("given.length"); tap("stage-open"); again.wait_for_timeout(2500); tap("st-play"); again.wait_for_function("(n) => given.length > n && speaker() && speaker().currentTime > 0.4", arg=before, timeout=30000); back = again.evaluate(PIECES, {"name": "short.wav"}); tap("st-play")
    check(back == list(range(len(back))) and len(back) == len(notes) and again.is_hidden("#song-stays"), "lost: opened once more, the painting has it again", [status(again), back])
    again.click("#stage-close")
    # five files that nobody has painted with are kept, and no more
    for n in range(6):
        plain(f"tone {n}.wav", 1.5, lambda many, rate: wave(many, rate, 220 + 40 * n)); again.set_input_files("#sound-file", str(WORK / f"tone {n}.wav")); again.wait_for_function(f"() => /^tone {n}.wav is open/.test(document.getElementById('sound-status').textContent)", timeout=30000)
    again.wait_for_timeout(600); names = [one.split(" |")[0] for one in again.evaluate(SHELF)]; another_day(again, 6000); there = again.evaluate(BASE)
    check(names[:5] == [f"tone {n}.wav" for n in range(5, 0, -1)] and len(names) == 6 and [one[0] for one in there["songs"]] == ["short.wav"] + [f"tone {n}.wav" for n in range(1, 6)] and len(there["files"]) == 6, "kept: the last five files that were opened, and those that were painted with", [names, there])
    check(not errors, "kept: nothing goes wrong", errors[:3]); context.close()
    context, bare = new(620, 420, script=WATCH + "Object.defineProperty(window, 'indexedDB', { value: null });")
    bare.goto(URL + "#sound"); bare.wait_for_function("window.slopLoaded"); bare.set_input_files("#sound-file", str(WORK / "short.wav")); bare.wait_for_function(OPENED, timeout=60000); bare.wait_for_timeout(300); said = bare.inner_text("#song-stays"); another_day(bare, 900)
    check("no room for this file" in said and bare.inner_text("#song-name") == "short.wav" and "not in this browser any more" in bare.inner_text("#song-stays") and not errors, "a browser that keeps no files says so", [said, bare.inner_text("#sound-song"), errors[:3]]); context.close()

    # ---- the song that comes with the page: it is there for whoever comes for the first time, drawn at once, and fetched when it is played
    context, first = new(620, 420, script=SPY); tap = lambda name: first.evaluate("(id) => document.getElementById(id).click()", name)
    first.goto(URL + "#sound"); first.wait_for_function("window.slopLoaded"); first.wait_for_function(f"() => document.querySelector('[slop-painting]') && {PAINTING}.parts.size > 40 && !{PAINTING}.waiting.length", timeout=60000)
    check(first.inner_text("#stage-example") == "Play Carol of the Bells" and first.inner_text("#song-name") == "Carol of the Bells, 0:47" and first.is_hidden("#song-as") and first.is_hidden("#sound-example") and "Leontovych" in first.inner_text("#note") and first.evaluate(ASKED, "shchedryk.mp3") == 0, "the example: a song that is drawn before its file is fetched", [first.inner_text("#stage-example"), first.inner_text("#song-name"), first.inner_text("#note")])
    # what is written down of it is what the page reads from the file
    read = first.evaluate("""async () => { const [{ openSoundFile, readTape }, { packSound }, { READ, BEATS }] = await Promise.all(['./audio.js', './sound.js', './shchedryk.js'].map((one) => import(one))), tape = await openSoundFile(new File([await (await fetch('/song/bells.mp3')).blob()], 'x.mp3', { type: 'audio/mpeg' })), slices = await readTape(tape), text = packSound(slices); let same = 0; for (let i = 0; i < text.length; i++) same += text[i] === READ[i]; return [text.length, READ.length, same, tape.voice, tape.beats.length, Math.max(...tape.beats.map((t, k) => Math.abs(t - BEATS[k] / 1000)))]; }""")
    check(read[0] == read[1] and read[2] > read[0] * 0.98 and not read[3] and read[4] == 75 and read[5] < 0.03, "the example: what is written down of it is what is read from the file", read)
    before = first.evaluate("given.length"); first.click("#stage-example"); first.wait_for_function("(n) => given.length > n && speaker() && speaker().currentTime > 1", arg=before, timeout=60000)
    got = first.evaluate(HEARD, {"name": "bells.mp3", "places": [[0.5, 0.625], [20, 20.125], [40, 40.125]]}); steps = []
    for _ in range(3):
        first.wait_for_timeout(700); steps.append(first.evaluate(STAGE))
    check(got["channels"] == 2 and all(off <= 1 and loud > 300 for off, loud in got["off"]) and all(0 <= s["player"] - s["heard"] / 8 < 0.7 for s in steps) and steps[-1]["heard"] > steps[0]["heard"] and first.evaluate(ASKED, "shchedryk.mp3") == 1, "the example: Play fetches its file and plays that, and the symbols come as they are heard", [got, [(s["player"], s["heard"]) for s in steps]])
    # painted with, it is still there another day
    tap("st-play"); first.wait_for_timeout(300); label = first.inner_text("#st-with"); before = first.evaluate("given.length"); tap("st-with"); first.wait_for_function("(n) => given.length > n && speaker() && speaker().currentTime > 2.2", arg=before, timeout=30000); tap("st-go"); first.wait_for_timeout(400)
    check(label == "Paint with Carol of the Bells" and first.inner_text("#st-with") == "Paint on with Carol of the Bells" and first.evaluate(ASKED, "shchedryk.mp3") == 1, "the example: it can be painted with", [label, first.inner_text("#st-with")])
    another_day(first, 1200); kept = first.evaluate(SHELF); first.wait_for_selector("#stage-view a-scene canvas", timeout=30000); first.click("#stage-open"); first.wait_for_function(f"() => {EYE}.inside && !{EYE}.move", timeout=30000)
    said, _ = plays(first, "st-play"); pieces = first.evaluate(PIECES, {"name": "bells.mp3"}); tap("st-play")
    check(len(kept) == 1 and first.inner_text("#st-with") == "Paint on with Carol of the Bells" and said[1] == "Opening Carol of the Bells." and len(pieces) > 12 and pieces == list(range(1, 1 + len(pieces))) and first.is_hidden("#song-stays"), "the example: a painting that was made with it finds it again", [kept, said, pieces])
    # beside the button for files it is offered to whoever has none at hand; and a file that is just being opened is given up for it
    first.click("#stage-close"); first.set_input_files("#sound-file", str(WORK / "long.wav")); first.wait_for_function("() => /^(Opening|Reading) long.wav/.test(document.getElementById('sound-status').textContent)", timeout=30000); first.click("#sound-example"); first.wait_for_timeout(5000)
    check("Leontovych" in first.inner_text("#note") and first.is_hidden("#sound-example") and len(first.evaluate(SHELF)) == 1 and status(first) == "", "the example: it is one tap away, also while a file is being opened", [first.inner_text("#note"), first.evaluate(SHELF), status(first)])
    first.click("#stage-open"); first.wait_for_function(f"() => {EYE}.inside && !{EYE}.move", timeout=30000); tap("st-clear"); first.wait_for_timeout(300)
    check(status(first) == "Cleared." and first.is_hidden("#st-with") and first.evaluate(f"{PAINTING}.parts.size") == 0, "the example: Clear takes all of it away", [status(first), first.is_hidden("#st-with")])
    # without a connection its notes are played, and the next time it is asked for again: in 3D,
    another_day(first, 900); first.route("**/shchedryk.mp3", lambda route: route.abort()); first.wait_for_selector("#stage-view a-scene canvas", timeout=30000); before = first.evaluate("given.length"); first.click("#stage-example"); first.wait_for_function("(n) => given.length > n + 1 && speaker() && speaker().currentTime > 0.4", arg=before, timeout=30000)
    said = first.inner_text("#stage-say"); notes = first.evaluate(PIECES, {"name": "bells.mp3", "most": 24}); tap("st-play"); first.unroute("**/shchedryk.mp3"); first.wait_for_timeout(2100); says, _ = plays(first, "st-play"); pieces = first.evaluate(PIECES, {"name": "bells.mp3", "most": 24}); tap("st-play"); tap("stage-close")
    check(said == "Carol of the Bells could not be fetched, so its notes are played." and set(notes) == {-1} and says[1] == "Opening Carol of the Bells." and -1 not in pieces and [one for one in errors if "ERR_FAILED" not in one] == [], "the example: without a connection its notes are played in 3D, and the next tap asks for it again", [said, notes, says, pieces, errors[:3]]); errors.clear()
    # and flat
    another_day(first, 900); first.route("**/shchedryk.mp3", lambda route: route.abort()); first.click("label[for='draw-flat']"); first.click("#sound-example"); first.wait_for_selector("#pattern img")
    plays_notes = first.evaluate("given.length"); first.click("#play"); first.wait_for_function("(n) => given.length > n + 1 && speaker() && speaker().currentTime > 0.4", arg=plays_notes, timeout=30000); notes = first.evaluate(PIECES, {"name": "bells.mp3", "most": 24}); lost = first.inner_text("#song-stays"); first.click("#play")
    check(lost == "Carol of the Bells could not be fetched, so its notes are played." and set(notes) == {-1} and [one for one in errors if "ERR_FAILED" not in one] == [], "the example: without a connection its notes are played, and that is said", [lost, notes, errors[:3]])
    errors.clear(); first.unroute("**/shchedryk.mp3"); first.wait_for_timeout(2100); before = first.evaluate("given.length"); first.click("#play"); first.wait_for_function("(n) => given.length > n + 1 && speaker() && speaker().currentTime > 0.4", arg=before, timeout=30000); got = first.evaluate(HEARD, {"name": "bells.mp3", "places": [[1, 1.125], [30, 30.125]]}); first.click("#play")
    check(all(off <= 1 for off, _ in got["off"]) and first.is_hidden("#song-stays") and not errors, "the example: and with one it is played again", [got, first.inner_text("#song-stays"), errors[:3]]); context.close()

    # ---- a link to that song: a page of its own, which opens on it over the whole window. All that is left to do is to press Play
    subprocess.run(["node", str(ROOT / "tools" / "stamp.mjs"), str(ROOT / "site"), str(WORK / "see-your-slop")], check=True, capture_output=True); SITE = URL.replace("index.html", "see-your-slop/"); CAROL = SITE + "carol.html"
    def poster(page, address):
        page.goto("about:blank"); page.goto(address); page.wait_for_selector("#stage-example:visible", timeout=60000); page.wait_for_function("() => !document.documentElement.classList.contains('to-carol')", timeout=30000)
    context, phone = new(390, 700, touch=True, script=SPY + TOUCHY); fetched = []; phone.on("request", lambda one: fetched.append(one.url.split("/")[-1].split("?")[0]))
    phone.goto(CAROL, wait_until="commit"); phone.wait_for_selector("#to-carol:visible"); phone.wait_for_selector("main", state="attached"); early = phone.evaluate("[document.getElementById('to-carol').textContent, getComputedStyle(document.querySelector('main')).visibility]")
    phone.wait_for_selector("#stage-example:visible", timeout=60000); phone.wait_for_function("() => !document.documentElement.classList.contains('to-carol')", timeout=30000); phone.wait_for_timeout(700)
    where = phone.evaluate("() => { const r = document.getElementById('stage-view').getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; }"); taps = phone.evaluate(TAPS); phone.screenshot(path=str(OUT / "song-poster.png"))
    check(early == ["Carol of the Bellsis on its way", "hidden"] and where == [0, 0, 390, 700] and taps == ["Play Carol of the Bells", "Share link", "See the page"] and phone.evaluate("document.activeElement.id") == "stage-example" and phone.title() == "Carol of the Bells · See Your Slop", "the song's page: it opens on the song, and there is one thing to do", [early, where, taps, phone.evaluate("document.activeElement.id"), phone.title()])
    phone.wait_for_function(ASKED, arg="shchedryk.mp3", timeout=20000); [phone.touchscreen.tap(x, y) for x, y in ((195, 330), (160, 360), (230, 300))]; phone.wait_for_timeout(400)
    check(phone.evaluate("given.length") == 0 and phone.evaluate(f"!{EYE}.inside && !{EYE}.around") and "Each symbol is one of its notes" in phone.inner_text("#stage-say"), "the song's page: its file is there before Play is pressed, nothing plays by itself, and a tap beside the button does nothing", [phone.evaluate("given.length"), phone.evaluate(f"[{EYE}.inside, {EYE}.around]"), phone.inner_text("#stage-say")])
    phone.tap("#stage-share"); phone.wait_for_timeout(300); copied = phone.evaluate("navigator.clipboard.readText()"); said = phone.inner_text("#stage-say"); phone.evaluate("navigator.share = async (what) => { window.sheet = what; }"); phone.tap("#stage-share"); phone.wait_for_timeout(200)
    check(copied == CAROL and said == "Link copied. It opens Carol of the Bells, ready to play." and phone.evaluate("sheet") == {"title": "Carol of the Bells · See Your Slop", "url": CAROL}, "the song's page: Share link gives its address, and nothing longer", [copied, said, phone.evaluate("sheet")])
    phone.tap("#stage-example"); phone.wait_for_function(SOUNDS, timeout=60000); got = phone.evaluate(HEARD, {"name": "bells.mp3", "places": [[0.5, 0.625], [20, 20.125], [40, 40.125]]}); phone.wait_for_function(f"() => {EYE}.inside && {PAINTING}.heard > 8", timeout=30000)
    check(all(off <= 1 and loud > 300 for off, loud in got["off"]) and got["seconds"] > 46 and fetched.count("shchedryk.mp3") == 1 and phone.evaluate("asked") == 0 and phone.inner_text("#stage-close") == "Done", "the song's page: one tap, and it plays from the start, without a question", [got, fetched.count("shchedryk.mp3"), phone.evaluate("asked"), phone.inner_text("#stage-close")])
    bar = [one for one in phone.evaluate(TAPS) if one]; phone.evaluate("window.sheet = null"); phone.tap("#st-share"); phone.wait_for_timeout(200)
    check(bar == ["Done", "Stop", "Disco", "Share link", "More"] and phone.evaluate("sheet && sheet.url") == CAROL and phone.evaluate("!speaker().paused"), "the song's page: it can be sent on while it plays", [bar, phone.evaluate("sheet"), phone.evaluate("speaker().paused")])
    # whoever then wants to paint is asked whether the page may feel the device turn, and the page is all there
    phone.tap("#st-play"); phone.wait_for_timeout(300); phone.tap("#st-with"); phone.wait_for_function(SOUNDS, timeout=30000); asked = phone.evaluate("asked"); phone.tap("#st-go"); phone.wait_for_timeout(400); phone.tap("#stage-close"); phone.wait_for_timeout(300)
    check(asked == 1 and phone.url == SITE + "#sound" and phone.title() == "See Your Slop" and phone.is_visible("#sound-open") and phone.is_checked("#mode-sound") and not errors, "the song's page: painting asks for the sensors, and what is painted is not the song any more", [asked, phone.url, phone.title(), errors[:3]]); own = phone.evaluate(SHELF)
    # somebody with a painting of their own follows the link, and has it afterwards
    poster(phone, CAROL); taps = phone.evaluate(TAPS); phone.tap("#stage-close"); phone.wait_for_timeout(300); closed = [phone.url, phone.inner_text("#stage-example"), phone.inner_text("#stage-close") if phone.is_visible("#stage-close") else "", phone.is_visible("#paint-start")]; phone.goto("about:blank"); phone.goto(SITE + "#sound"); phone.wait_for_selector("#stage-open:visible", timeout=60000); phone.wait_for_timeout(500)
    check(taps[0] == "Play Carol of the Bells" and closed == [CAROL, "Play Carol of the Bells", "", True] and len(own) == 1 and phone.evaluate(SHELF) == own and "shown now" in own[0] and phone.inner_text("#stage-open") == "Step inside", "the song's page: a painting of one's own is still there afterwards", [taps, closed, own, phone.evaluate(SHELF), phone.inner_text("#stage-open")])
    # on the page itself the address follows: it is the song's once that was opened, and the page's own once something else is
    phone.click("#sound-example"); phone.wait_for_timeout(300); opened = [phone.url, phone.title()]; phone.evaluate("window.sheet = null; navigator.share = async (what) => { window.sheet = what; }"); phone.tap("#sound-share"); phone.wait_for_timeout(200); sent = phone.evaluate("sheet && sheet.url"); phone.set_input_files("#sound-file", str(WORK / "short.wav")); phone.wait_for_function(OPENED, timeout=60000); after = [phone.url, phone.title()]; phone.evaluate("window.sheet = null"); phone.tap("#sound-share"); phone.wait_for_timeout(200)
    check(opened == [CAROL, "Carol of the Bells · See Your Slop"] and sent == CAROL and after == [SITE + "#sound", "See Your Slop"] and phone.evaluate("sheet.url").startswith(SITE + "#painting="), "the song's page: the address says what is shown", [opened, sent, after, phone.evaluate("sheet.url")[:90]]); check(not errors, "the song's page: nothing goes wrong", errors[:3]); context.close()
    # flat, in the look that was sent; and in 3D where the browser has none
    context, desk = new(700, 620, script=SPY); desk.goto(CAROL + "#carol=woven"); desk.wait_for_function("window.slopLoaded"); desk.wait_for_selector("#pattern img"); desk.wait_for_function(ASKED, arg="shchedryk.mp3", timeout=20000); desk.wait_for_timeout(300)
    ready = desk.evaluate("() => { const r = document.getElementById('play').getBoundingClientRect(); return [document.activeElement.id, r.top >= 0 && r.bottom <= innerHeight, document.getElementById('draw-flat').checked, document.querySelector('input[name=look]:checked').value, document.getElementById('play').textContent]; }"); desk.click("#sound-share"); desk.wait_for_timeout(200); copied = desk.evaluate("navigator.clipboard.readText()"); desk.keyboard.press("Tab"); desk.focus("#play"); desk.keyboard.press("Enter"); desk.wait_for_function(SOUNDS, timeout=30000); got = desk.evaluate(HEARD, {"name": "bells.mp3", "places": [[1, 1.125], [30, 30.125]]}); desk.click("#play")
    check(ready == ["play", True, True, "woven", "Play"] and copied == CAROL + "#carol=woven" and all(off <= 1 for off, _ in got["off"]) and not errors, "the song's page: flat, a link has its look, and opens it with Play at hand", [ready, copied, got, errors[:3]])
    desk.evaluate("location.hash = '#read'"); desk.wait_for_timeout(300); read = [desk.is_checked("#mode-read"), desk.is_visible("#code")]; desk.evaluate("location.hash = '#carol'"); desk.wait_for_selector("#stage-example:visible", timeout=60000); taps = desk.evaluate(TAPS); desk.keyboard.press("Enter"); desk.wait_for_function(SOUNDS, timeout=60000)
    check(read == [True, True] and taps == ["Play Carol of the Bells", "Share link", "See the page"] and not errors, "the song's page: it is also there in a page that is open already, and Enter plays it", [read, taps, errors[:3]]); context.close()
    context, plain = new(620, 520, script=SPY + "const get = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (kind, ...more) { return /webgl/.test(kind) ? null : get.call(this, kind, ...more); };"); plain.goto(CAROL); plain.wait_for_selector("#pattern img", timeout=30000); plain.wait_for_function("() => !document.documentElement.classList.contains('to-carol')", timeout=30000)
    ready = plain.evaluate("() => { const r = document.getElementById('play').getBoundingClientRect(); return [document.activeElement.id, r.top >= 0 && r.bottom <= innerHeight, document.querySelector('.full') === null]; }"); plain.click("#play"); plain.wait_for_function(SOUNDS, timeout=30000)
    check(ready == ["play", True, True] and not errors, "the song's page: a browser that cannot draw in 3D shows it flat, with Play at hand", [ready, errors[:3]]); context.close()
    # unstamped, as somebody who works on it has it, and inside Claude, where the page has no address to send
    context, bare = new(620, 420, script=SPY); poster(bare, URL + "#carol"); bare.click("#stage-share"); bare.wait_for_timeout(300)
    check(bare.evaluate("navigator.clipboard.readText()") == URL + "#carol", "the song's page: without a served copy the link is the page's own", bare.evaluate("navigator.clipboard.readText()")); context.close()
    context, bare = new(620, 420, script=SPY + "window.claude = { hot: { ready: (f) => f({}) } };"); bare.goto(URL + "#sound"); bare.wait_for_selector("#stage-example:visible", timeout=60000); bare.click("#stage-example"); bare.wait_for_function(SOUNDS, timeout=60000); bare.evaluate("document.getElementById('st-share').click()"); bare.wait_for_timeout(300)
    check(bare.evaluate("navigator.clipboard.readText()") == "https://misterclarity.github.io/see-your-slop/carol.html" and bare.url == URL + "#sound" and not bare.evaluate("[...document.querySelectorAll('#songlink-form, #songlink-list')].some((one) => !one.hidden)") and not errors, "the song's page: inside Claude the link leads to it", [bare.evaluate("navigator.clipboard.readText()"), bare.url, errors[:3]]); context.close()

    # ---- a song from a link: it is fetched from the other site, opened like any file, and shared as that link
    QUOTED = lambda address: address.replace(":", "%3A").replace("/", "%2F"); IDLE = "() => document.getElementById('songlink-go').textContent === 'Open'"
    def follow(page, address, wait=OPENED, timeout=60000):
        page.fill("#songlink", address); page.press("#songlink", "Enter"); page.wait_for_function(wait, timeout=timeout)
    def forgive():
        """What the browser itself says of a file that it was not given is no fault of the page."""
        errors[:] = [one for one in errors if not ("blocked by CORS policy" in one or "Failed to load resource" in one)]
    context, page = new(620, 560); page.goto(URL + "#sound"); page.wait_for_function("window.slopLoaded"); page.click("label[for='draw-solid']"); page.wait_for_selector("#stage-open:visible", timeout=60000)
    bad = []
    for address in ("", "white christmas", THERE + "closed/short.wav", THERE + "open/none.wav", THERE + "open/page.html", THERE + "open/silence.wav", "https://youtu.be/abc", "https://github.com/a/b"):
        follow(page, address, "() => document.getElementById('sound-status').textContent && document.getElementById('songlink-go').textContent === 'Open'"); page.wait_for_function("() => !/^(Asking|Loading|Opening|Reading)/.test(document.getElementById('sound-status').textContent)", timeout=30000); bad.append(status(page))
    page.screenshot(path=str(OUT / "song-link.png")); forgive()
    check(bad == ["Paste a link to a sound file first.", "This does not look like a link. It should look like https://example.org/song.mp3.", "127.0.0.1 did not give the file to this page. Most sites do not let other pages load their files. Download the file there, then choose Open a sound file.", "There is no file at that address on 127.0.0.1.", "That link leads to a page, not to a sound file. On the page, copy the link that downloads the file.", "There is only silence in silence.wav.", "YouTube plays its songs only on its own pages, so they cannot be opened here. A sound file can, and a link to one.", "That is a page of a repository, not a sound file. Open the file there, and copy the link of its page."] and not errors, "a song from a link: what cannot be opened is said in words", [bad, errors[:3]])
    page.fill("#songlink", THERE + "slow/bells.mp3"); page.click("#songlink-go"); page.wait_for_function("() => /^Loading bells\\.mp3: [1-9]\\d?%\\.$/.test(document.getElementById('sound-status').textContent)", timeout=20000); going = page.inner_text("#songlink-go"); page.click("#songlink-go"); page.wait_for_timeout(700); stopped = [going, page.inner_text("#songlink-go"), status(page), Elsewhere.asked[-1], page.url]
    check(stopped == ["Stop", "Open", "Stopped.", "stopped", URL + "#sound"], "a song from a link: it says how far it is, and can be stopped", stopped)
    follow(page, THERE + "open/short.wav"); page.wait_for_timeout(500); BOX = f"{URL}#song={QUOTED(THERE + 'open/short.wav')}&as=music&in=ribbon"; page.click("#play"); page.wait_for_function(SOUNDS, timeout=30000); got = page.evaluate(HEARD, {"name": "short.wav", "places": [[1, 1], [5, 5]]}); page.click("#play")
    check(got and all(off <= 1 for off, _ in got["off"]) and page.url == BOX and page.title() == "short.wav · See Your Slop" and page.inner_text("#song-name").startswith("short.wav, 0:") and page.is_checked("#read-music") and "short.wav" in page.evaluate(SHELF)[0], "a song from a link: it is opened, played and kept like a file, and the address says where it is from", [got, page.url, page.title(), page.inner_text("#song-name"), page.evaluate(SHELF)])
    page.click("#sound-share"); page.wait_for_timeout(300); words = page.inner_text("#sound-shared"); copied = page.evaluate("navigator.clipboard.readText()")
    page.click("label[for='solid-ornaments']"); page.click("label[for='sky-night']"); page.click("#st-disco") if page.is_visible("#st-disco") else page.evaluate("document.getElementById('st-disco').click()"); page.wait_for_timeout(300); page.click("#sound-share"); page.wait_for_timeout(300); LINK = page.evaluate("navigator.clipboard.readText()")
    check(copied == BOX and words == "Link copied. It opens short.wav, straight from 127.0.0.1." and LINK == BOX.replace("in=ribbon", "in=ornaments,night,disco") == page.url, "a song from a link: its link is short, and has the look of the stage", [copied, words, LINK, page.url])
    page.set_input_files("#sound-file", str(WORK / "bells.mp3")); page.wait_for_function("() => /^bells\\.mp3 is open/.test(document.getElementById('sound-status').textContent)", timeout=60000); after = [page.url, page.title()]; page.click("#sound-share"); page.wait_for_timeout(300); after.append(page.evaluate("navigator.clipboard.readText()")[:len(URL) + 10]); page.click(".kept-open[aria-label^='short.wav']"); page.wait_for_timeout(700); after.append(page.url)
    check(after == [URL + "#sound", "See Your Slop", URL + "#painting=", LINK] and not errors, "a song from a link: a file from this device has none, and on the shelf the song still has its own", [after, errors[:3]]); context.close()
    # somebody else follows that link: the song is all there is, and one tap plays it
    context, phone = new(390, 700, touch=True, script=SPY + TOUCHY); phone.goto(LINK.replace("%2Fopen%2F", "%2Fslow%2F")); phone.wait_for_function("() => /^Loading short\\.wav: \\d+%/.test(document.getElementById('sound-status').textContent)", timeout=20000); near = phone.evaluate("() => { const r = document.getElementById('sound-status').getBoundingClientRect(); return [r.top > 0 && r.bottom < innerHeight, document.getElementById('songlink-go').textContent, document.getElementById('songlink').value]; }")
    phone.wait_for_selector(".poster #stage-example", timeout=60000); phone.wait_for_timeout(700); taps = phone.evaluate(TAPS); phone.screenshot(path=str(OUT / "song-link-poster.png")); shown = [phone.inner_text("#stage-say"), phone.evaluate("document.activeElement.id"), phone.evaluate("[document.querySelector('input[name=solid]:checked').value, document.querySelector('input[name=sky]:checked').value, document.getElementById('st-disco').getAttribute('aria-pressed')]"), phone.title()]
    check(near == [True, "Stop", THERE + "slow/short.wav"] and taps == ["Play short.wav", "Share link", "See the page"] and shown == ["short.wav, from 127.0.0.1. Each symbol is one of its notes, and lights up when it is heard.", "stage-example", ["ornaments", "night", "true"], "short.wav · See Your Slop"], "a song from a link: whoever gets it sees it come, and then there is one thing to do", [near, taps, shown])
    phone.tap("#stage-example"); phone.wait_for_function(SOUNDS, timeout=60000); got = phone.evaluate(HEARD, {"name": "short.wav", "places": [[0.5, 0.5], [6, 6]]}); phone.wait_for_function(f"() => {EYE}.inside", timeout=30000)
    check(got and all(off <= 1 for off, _ in got["off"]) and phone.evaluate("asked") == 0 and not errors, "a song from a link: one tap, and it plays from the start", [got, phone.evaluate("asked"), errors[:3]])
    before = len(Elsewhere.asked); phone.reload(); phone.wait_for_selector(".poster #stage-example", timeout=60000); phone.wait_for_timeout(500); again = phone.inner_text("#stage-example"); phone.tap("#stage-close"); phone.wait_for_timeout(400)
    check(len(Elsewhere.asked) == before and again == "Play short.wav" and phone.inner_text("#song-name").startswith("short.wav, 0:") and phone.is_visible("#sound-open") and len(phone.evaluate(SHELF)) == 1, "a song from a link: loaded again it is there without being fetched again, and the page is behind it", [Elsewhere.asked[before:], again, phone.inner_text("#song-name"), phone.evaluate(SHELF)])
    phone.evaluate("location.hash = '#read'"); phone.wait_for_timeout(300); phone.evaluate("(address) => { location.href = address; }", f"{URL}#song={QUOTED(THERE + 'slow/bells.mp3')}"); phone.wait_for_function("() => /^Loading bells\\.mp3: \\d+%/.test(document.getElementById('sound-status').textContent)", timeout=20000); phone.evaluate("document.querySelector('label[for=mode-write]').click()"); phone.wait_for_timeout(700)
    check(Elsewhere.asked[-1] == "stopped" and phone.is_checked("#mode-write") and phone.url == URL + "#write" and not phone.is_visible(".poster") and not errors, "a song from a link: whoever goes on to something else is not called back to it", [Elsewhere.asked[-2:], phone.url, errors[:3]]); context.close()
    # flat, with its layout, and read as somebody chose; a browser without 3D; and a link that leads nowhere
    context, desk = new(700, 620, script=SPY); desk.goto(f"{URL}#song={QUOTED(THERE + 'open/short.wav')}&as=voice&look=woven,top,centre,1.5,2,0"); desk.wait_for_function(OPENED, timeout=60000); desk.wait_for_selector("#pattern img"); desk.wait_for_timeout(400)
    ready = desk.evaluate("() => { const r = document.getElementById('play').getBoundingClientRect(); return [document.activeElement.id, r.top >= 0 && r.bottom <= innerHeight, ...['draw', 'look', 'align', 'spacing', 'read-as'].map((name) => document.querySelector(`input[name=${name}]:checked`).value)]; }"); desk.keyboard.press("Enter"); desk.wait_for_function(SOUNDS, timeout=30000); desk.click("#play"); desk.click("#sound-share"); desk.wait_for_timeout(300)
    check(ready == ["play", True, "flat", "woven", "centre", "1.5", "voice"] and "&as=voice&look=woven,top,centre,1.5,2,0" in desk.evaluate("navigator.clipboard.readText()") and not errors, "a song from a link: flat, it has its look and its layout, with Play at hand", [ready, desk.evaluate("navigator.clipboard.readText()"), errors[:3]]); context.close()
    context, plain_one = new(620, 520, script=SPY + "const get = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (kind, ...more) { return /webgl/.test(kind) ? null : get.call(this, kind, ...more); };"); plain_one.goto(LINK); plain_one.wait_for_function(OPENED, timeout=60000); plain_one.wait_for_selector("#pattern img", timeout=30000); plain_one.wait_for_timeout(300)
    check(plain_one.evaluate("[document.activeElement.id, document.querySelector('.full') === null]") == ["play", True] and not errors, "a song from a link: a browser that cannot draw in 3D shows it flat", [plain_one.evaluate("document.activeElement.id"), errors[:3]]); context.close()
    context, lost = new(620, 520, script=SPY); gone = f"{URL}#song={QUOTED(THERE + 'closed/short.wav')}&as=music&in=ribbon"; lost.goto(gone); lost.wait_for_function("() => /did not give the file/.test(document.getElementById('sound-status').textContent)", timeout=30000); lost.wait_for_selector("#stage-example:visible", timeout=60000); forgive()
    check(lost.url == gone and lost.input_value("#songlink") == THERE + "closed/short.wav" and lost.inner_text("#stage-example") == "Play Carol of the Bells" and not lost.is_visible(".poster") and not errors, "a song from a link: if it cannot be had, that is said, and the page is there as always", [lost.url, lost.input_value("#songlink"), lost.inner_text("#stage-example"), errors[:3]]); context.close()
    # a page with several songs, as the Internet Archive answers for it: one of them is chosen
    OPEN = {"Access-Control-Allow-Origin": "*"}; ITEM = {"result": [{"name": "one.mp3", "source": "original", "title": "The Bells", "length": "47.25", "track": "1"}, {"name": "two.flac", "source": "original", "title": "The Short One", "length": "0:08", "track": "2"}, {"name": "two.wav", "source": "derivative", "original": "two.flac"}]}
    context, desk = new(620, 620); desk.route("https://archive.org/metadata/**", lambda route: route.fulfill(status=200, headers=OPEN, content_type="application/json", body=json.dumps(ITEM))); desk.route("https://archive.org/download/**", lambda route: route.fulfill(status=200, headers=OPEN, content_type="audio/x-wav", body=(WORK / "short.wav").read_bytes()))
    desk.goto(URL + "#sound"); desk.wait_for_function("window.slopLoaded"); desk.click("label[for='draw-flat']"); follow(desk, "archive.org/details/some_songs", "() => !document.getElementById('songlink-list').hidden"); offered = [status(desk), desk.evaluate("[...document.querySelectorAll('#songlink-list button')].map((b) => b.textContent)")]; desk.screenshot(path=str(OUT / "song-link-list.png")); desk.click("#songlink-list li:nth-child(2) button"); desk.wait_for_function(OPENED, timeout=60000); chosen = [status(desk)[:23], desk.evaluate("document.querySelector('#songlink-list [aria-current]').textContent"), "archive.org%2Fdetails%2Fsome_songs%2Ftwo." in desk.url, desk.input_value("#songlink")]
    desk.set_input_files("#sound-file", str(WORK / "short.wav")); desk.wait_for_function("() => /^short\\.wav is open/.test(document.getElementById('sound-status').textContent)", timeout=60000)
    check(offered == ["There are 2 songs on that page. Choose one.", ["The Bells, 0:47", "The Short One, 0:08"]] and chosen == ["The Short One is open. ", "The Short One, 0:08", True, "archive.org/details/some_songs"] and not desk.is_visible("#songlink-list") and not errors, "a song from a link: of a page with several, one is chosen", [offered, chosen, desk.is_visible("#songlink-list"), errors[:3]]); context.close()

    # ---- videos: their sound is taken out, and only that is kept
    context, films = new(900, 700); films.goto(URL + "#sound"); films.wait_for_function("window.slopLoaded"); films.click("label[for='draw-flat']")
    choose(films, "short.wav"); films.wait_for_function(OPENED, timeout=60000); films.wait_for_selector("#pattern img"); as_song = stats(films); looked = []
    for name in ("plain.mov", "phone.mp4", "other.webm"):
        choose(films, name); films.wait_for_function("(name) => document.getElementById('sound-status').textContent.startsWith(name + ' is open.')", arg=name, timeout=60000); films.wait_for_selector("#pattern img"); looked.append((name, stats(films)))
        if name == "plain.mov":
            films.click("#play"); films.wait_for_function("() => speaker() && speaker().currentTime > 0.4", timeout=30000); got = films.evaluate(HEARD, {"name": "short.wav", "places": [[1, 1], [5, 5]]}); films.click("#play")
    number = lambda said, what: next((float(one.split(what)[0]) for one in said if one.endswith(what)), 0)
    check(got["channels"] == 2 and all(off <= 1 and loud > 500 for off, loud in got["off"]), "videos: what is heard is their sound, sample for sample", got)
    check(all("120beats a minute" in said and abs(number(said, "seconds") - number(as_song, "seconds")) < 0.4 and abs(number(said, "notes") - number(as_song, "notes")) <= 5 for _, said in looked), "videos: they are drawn like the song itself, whatever kind they are", [as_song, looked])
    until(films, f"async () => (await ({BASE})()).files.length === 3"); sizes = sorted(films.evaluate(BASE)["files"]); whole = {name: (WORK / name).stat().st_size for name in ("short.wav", "plain.mov", "phone.mp4", "other.webm")}
    check(sizes[-1] == whole["short.wav"] and any(0 < size < whole["phone.mp4"] / 3 for size in sizes) and whole["phone.mp4"] not in sizes, "videos: the pictures are not kept, and what sounds the same to the last bit is the same file", [sizes, whole])
    films.locator("#kept-list li", has_text="phone.mp4").locator(".kept-open").click(); another_day(films); films.wait_for_selector("#pattern img"); again_said = stats(films); said, _ = plays(films, "play"); films.click("#play")
    check(films.inner_text("#song-name").startswith("phone.mp4, 0:0") and again_said[1:] == looked[1][1][1:] and said[0] == "Opening phone.mp4." and films.is_hidden("#song-stays"), "videos: another day it is there again, and is played", [films.inner_text("#song-name"), again_said, said])
    choose(films, "mute.mp4"); films.wait_for_function("() => /no sound/.test(document.getElementById('sound-status').textContent)", timeout=30000)
    films.evaluate("""async () => { const file = new File([await (await fetch('/song/phone.mp4')).arrayBuffer()], 'dropped.mp4', { type: 'video/mp4' }), data = new DataTransfer(); data.items.add(file); document.body.dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true })); }""")
    mute = status(films); films.wait_for_function("() => document.getElementById('sound-status').textContent.startsWith('dropped.mp4 is open.')", timeout=60000)
    check("dropped.mp4" in films.inner_text("#kept-list") and "phone.mp4" not in films.inner_text("#kept-list") and not errors, "videos: one can be dropped on the page as well, and has one place whatever it is called", [mute, films.inner_text("#kept-list"), errors[:3]]); context.close()

    # ---- a tablet that is held still: the view is taken along with the song all the same, and whoever turns it looks to the side
    context, page = new(420, 560, touch=True); tablet = Tablet(context, page, 420, 560, 0); tablet.turn(40, -25)
    page.goto(URL + "#sound"); page.wait_for_function("window.slopLoaded"); page.set_input_files("#sound-file", str(WORK / "long.wav")); page.wait_for_function(OPENED, timeout=60000)
    way = f"() => {{ const v = new AFRAME.THREE.Vector3(); {EYE}.el.sceneEl.camera.getWorldDirection(v); return [Math.atan2(v.x, -v.z) * 180 / Math.PI, Math.asin(v.y) * 180 / Math.PI]; }}"; turn = lambda a, b: (a - b + 540) % 360 - 180
    page.tap("#stage-open"); tablet.turn(40, -25); page.wait_for_function(f"() => {EYE}.byTurning && !{EYE}.move", timeout=30000); page.wait_for_timeout(900); held = page.evaluate(way)
    aims = page.evaluate("""async () => { document.getElementById('st-share').click(); await new Promise((go) => setTimeout(go, 400)); const { unpackPainting } = await import('./painting.js'); return unpackPainting((await navigator.clipboard.readText()).split('#painting=')[1]).eyes.map((e) => [e[0] / 2, e[1] / 2]); }""")
    page.evaluate("document.getElementById('st-play').click()"); page.wait_for_function("() => speaker() && speaker().currentTime > 3", timeout=30000); off = []
    for _ in range(5):
        page.wait_for_timeout(700); heard, (yaw, pitch) = page.evaluate(f"() => [{PAINTING}.heard, ({way})()]"); off.append((round(turn(yaw, aims[heard][0])), round(pitch - aims[heard][1])))
    check(abs(held[1] + 25) < 2 and all(abs(a) < 35 and abs(b) < 14 for a, b in off), "a tablet that is held still is taken along with the song", [held, off])
    before = page.evaluate(way); tablet.turn(75, -25); page.wait_for_timeout(120); after = page.evaluate(way); page.wait_for_timeout(1600); heard, (yaw, _) = page.evaluate(f"() => [{PAINTING}.heard, ({way})()]")
    check(turn(after[0], before[0]) > 12 and abs(turn(yaw, aims[heard][0])) < 35, "and whoever turns it looks to the side for a moment", [before, after, yaw, aims[heard]])
    high = next(k for k in range(100, 900) if all(abs(aims[k + j][1]) > 9 and abs(aims[k + j][1] - aims[k][1]) < 11 for j in range(26)))      # where it goes round higher up or lower down for a while
    page.evaluate(SEEK, high); page.wait_for_timeout(1800); heard, (yaw, pitch) = page.evaluate(f"() => [{PAINTING}.heard, ({way})()]"); page.evaluate("document.getElementById('st-play').click()"); page.wait_for_timeout(2600); then = page.evaluate(way)
    check(abs(pitch - aims[heard][1]) < 14 and abs(aims[heard][1]) > 8 and abs(then[1] + 25) < 2, "when it stops, the view is as high as the tablet looks again", [pitch, aims[heard], then])
    check(not errors, "on a tablet nothing goes wrong", errors[:3]); context.close()

    # ---- the disco goes by the beat of the song, and the song goes on
    context, disco = new(560, 380)
    disco.goto(URL + "#sound"); disco.wait_for_function("window.slopLoaded"); disco.wait_for_selector("#stage-view a-scene canvas", timeout=30000)
    disco.set_input_files("#sound-file", str(WORK / "long.wav")); disco.wait_for_function(OPENED, timeout=60000); disco.wait_for_function(f"() => !{PAINTING}.waiting.length", timeout=60000)
    disco.click("#st-disco"); disco.click("#stage-example"); disco.wait_for_function("() => speaker() && speaker().currentTime > 3", timeout=30000)
    beats = LONG["beats"]; off, tight = [], []
    for _ in range(14):
        t, beat, step, live = disco.evaluate(f"() => new Promise((go) => requestAnimationFrame(() => requestAnimationFrame(() => {{ const d = {DISCO}, w = d.lights.dials; go([speaker().currentTime, d.beat, w.tight.value, w.live.value]); }})))")
        k = max(i for i, b in enumerate(beats) if b <= t); true = k + (t - beats[k]) / (beats[1] - beats[0]); d = (beat - true + 0.5) % 1 - 0.5; off.append(round(d, 2)); tight.append((step, live)); disco.wait_for_timeout(260)
    check(max(abs(d) for d in off) < 0.34 and sum(abs(d) for d in off) / len(off) < 0.2 and tight[-1][0] > 0.98 and tight[-1][1] == 0, "disco: everything pulses on the beat of the song", [off, tight[-1]])
    disco.screenshot(path=str(OUT / "song-disco.png"))
    disco.evaluate(SEEK, ENDS - 30); disco.wait_for_function(f"() => {PAINTING}.past > 0", timeout=40000); disco.wait_for_timeout(1500); again = disco.evaluate(STAGE); got = disco.evaluate(HEARD, {"name": "long.wav", "places": [[1, 1], [100, 100]]})
    check(got["seconds"] > ALL - 0.5 and all(o <= 1 for o, _ in got["off"]) and again["past"] >= ENDS - 8 and again["from"] == 0 and again["heard"] < 60, "disco: at the end it comes in again, and the first two minutes hang there", [got, again])
    beat = 60 / 112; whole = got["seconds"] / beat
    check(abs(whole - round(whole)) < 0.1, "disco: on the beat", whole)
    tap = lambda page, name: page.evaluate("(id) => document.getElementById(id).click()", name)      # some of them wait behind More here
    disco.click("#st-play"); tap(disco, "st-view"); disco.wait_for_timeout(1500)
    # from outside it is kept in view when it goes on elsewhere
    centre = f"() => {{ const m = {EYE}.orbit.middle; return [m.x, m.z]; }}"; first = disco.evaluate(centre); disco.evaluate(SEEK, 330); disco.click("#st-play"); disco.wait_for_timeout(500); disco.evaluate(SEEK, 1500); disco.wait_for_timeout(3500); then = disco.evaluate(centre)
    check(math.hypot(first[0] - then[0], first[1] - then[1]) > 3, "from outside, the view goes along to where the song goes on", [first, then]); disco.click("#st-play")
    # a symbol that the view goes round is where it plays from
    tap(disco, "st-disco"); disco.evaluate(SEEK, 0); tap(disco, "st-view"); disco.wait_for_timeout(1500)
    spot = disco.evaluate(f"""async () => {{ const p = {PAINTING}, c = {EYE}.el.sceneEl.camera, r = document.getElementById('stage-hand').getBoundingClientRect(); return [...p.parts.values()].flatMap((m) => m.userData.crowd).filter((o) => o.kind === 'medal').map((o) => {{ const v = new AFRAME.THREE.Vector3(...o.at).project(c); return {{ slice: o.slice, z: v.z, x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height }}; }}).filter((o) => o.z < 1 && o.x > 60 && o.x < innerWidth - 60 && o.y > 60 && o.y < innerHeight - 200).sort((a, b) => a.z - b.z)[0]; }}""")
    if spot:
        disco.mouse.click(spot["x"], spot["y"]); disco.wait_for_timeout(1300); held = disco.evaluate(f"() => {EYE}.around && {EYE}.around.slice"); label = disco.inner_text("#st-play"); tap(disco, "st-play"); disco.wait_for_timeout(900)
        got = disco.evaluate("+document.getElementById('st-seek').value"); check(held is not None and label == "Play from here" and held - 10 <= got <= held + 24, "a symbol that one goes round is where it plays from", [spot, held, label, got]); tap(disco, "st-play")
    else:
        check(False, "there is a symbol in view")
    check(not errors, "in the disco nothing goes wrong", errors[:3]); context.close()

    # ---- films have the sound of the file, on both sides
    if about.__globals__["shutil"].which("ffmpeg"):
        ONLY = """async (how) => { window.VideoEncoder && 0; const film = await import('./film.js'); return film.canFilm(); }"""
        context, film = new(640, 420)
        film.goto(URL + "#sound"); film.wait_for_function("window.slopLoaded"); film.click("label[for='draw-flat']"); film.set_input_files("#sound-file", str(WORK / "short.wav")); film.wait_for_function(OPENED, timeout=60000); film.wait_for_timeout(800); another_day(film); film.wait_for_selector("#pattern img")      # another day, so the file has to be fetched for it
        def make(page, name):
            page.click("#save"); page.wait_for_selector("#film-go:not([hidden])", timeout=20000); page.click("label[for='film-square']"); page.click("#film-go"); page.wait_for_selector("#film-save", state="visible", timeout=900000)
            with page.expect_download() as got:
                page.click("#film-save")
            path = OUT / f"{name}{pathlib.Path(got.value.suggested_filename).suffix}"; got.value.save_as(str(path)); told = page.inner_text("#film-what") + " " + page.inner_text("#film-facts"); page.click("#save-close"); return path, told
        if film.evaluate(ONLY, None):
            path, told = make(film, "song-flat-film"); video, audio, wrong = about(path)
            sides = [subprocess.run(["ffmpeg", "-v", "error", "-i", str(p), "-map", "0:a", "-af", f"pan=mono|c0=c{c}", "-ar", str(RATE), "-f", "f32le", "-"], capture_output=True).stdout for p in (path, WORK / "short.wav") for c in (0, 1)]
            import array
            left, right, file_left, file_right = (array.array("f", s[:len(s) // 4 * 4]) for s in sides); lead = RATE // 2
            pairs = [late(a, array.array("f", [0.0] * lead) + b, lead + int(s * RATE)) for a, b in ((left, file_left), (right, file_right)) for s in (1.0, 5.0)]
            check(not wrong and audio.get("channels") == 2 and all(abs(k) < 1400 and much > 0.95 for k, much in pairs) and len({k for k, _ in pairs}) == 1, "film: it has the sound of the file, the left and the right as they are", [pairs, wrong, told])
            check(late(left, array.array("f", [0.0] * lead) + file_right, lead + RATE)[1] < 0.9, "film: which are not the same", late(left, array.array("f", [0.0] * lead) + file_right, lead + RATE))
        else:
            print("left out: films, which this browser cannot make")
        check(not errors, "with films nothing goes wrong", errors[:3]); context.close()

    # ---- a headset: when the song goes on elsewhere, one is there at once
    emulator = ROOT / "node_modules" / "iwer" / "build" / "iwer.min.js"
    if emulator.is_file():
        context, worn = new(620, 400, script=WATCH + emulator.read_text() + "\n;(() => { const d = new IWER.XRDevice(IWER.metaQuest3); d.installRuntime({ forceInstall: true }); d.position.set(0, 1.55, 0); window.headset = d; })();")
        worn.goto(URL + "#sound"); worn.wait_for_function("window.slopLoaded"); worn.wait_for_selector("#stage-view a-scene canvas", timeout=30000)
        worn.set_input_files("#sound-file", str(WORK / "long.wav")); worn.wait_for_function(OPENED, timeout=60000); worn.click("#stage-open"); worn.wait_for_function(f"() => {EYE}.inside && !{EYE}.move", timeout=30000)
        worn.evaluate("document.getElementById('st-headset').click()"); worn.wait_for_function(f"() => {EYE}.worn", timeout=30000); worn.wait_for_timeout(1200)
        look = f"() => {{ const v = new AFRAME.THREE.Vector3(); {EYE}.el.sceneEl.camera.getWorldPosition(v); return [v.x, v.y, v.z]; }}"; start = worn.evaluate(look)
        worn.evaluate("document.getElementById('st-play').click()"); worn.wait_for_timeout(600); worn.evaluate(SEEK, 720); worn.wait_for_timeout(2500); there = worn.evaluate(look); stood = worn.evaluate(f"{EYE}.eye.toArray()")
        check(math.hypot(start[0], start[2]) < 0.6 and math.hypot(there[0], there[2]) > 11.5 and abs(there[1] - start[1]) < 0.1 and math.hypot(there[0] - stood[0], there[2] - stood[2]) < 0.6, "headset: one is taken along to where the song goes on", [start, there, stood])
        worn.evaluate("document.getElementById('st-play').click()"); worn.evaluate(SEEK, 0); worn.wait_for_timeout(1500); home = worn.evaluate(look)
        check(math.hypot(home[0], home[2]) < 0.6 and not errors, "headset: and back", [home, errors[:3]]); context.close()
    else:
        print("left out: the headset (run npm ci to get its stand-in)")

    # ---- inside Claude, where there is no microphone, a file is the way in
    context, inside = new(700, 600, script=WATCH + "window.claude = { hot: { ready: (f) => f({}) } };")
    inside.goto(URL + "#sound"); inside.wait_for_function("window.slopLoaded"); inside.wait_for_timeout(800)
    check(inside.is_visible("#sound-open") and inside.is_hidden("#mic-start") and inside.is_hidden("#paint-start") and "Open or record a sound file" in status(inside), "inside Claude: a file can be opened, and nothing else is offered", status(inside))
    inside.set_input_files("#sound-file", str(WORK / "short.wav")); inside.wait_for_function(OPENED, timeout=60000)
    check(inside.is_visible("#paint-start") and not errors, "inside Claude: and be painted with", errors[:3]); context.close()
    context, inside = new(700, 600, script=SPY + "window.claude = { hot: { ready: (f) => f({}) } };"); inside.goto(URL + "#sound"); inside.wait_for_function("window.slopLoaded"); inside.wait_for_selector("#stage-example:visible", timeout=60000)
    check(inside.is_visible("#paint-start") and inside.is_visible("#stage-open") and inside.is_hidden("#st-go"), "inside Claude: whoever comes for the first time can paint with the example"); context.close()

    browser.close()

print("song walk-through:", f"{len(fails)} FAILED" if fails else "all passed")
sys.exit(1 if fails else 0)
