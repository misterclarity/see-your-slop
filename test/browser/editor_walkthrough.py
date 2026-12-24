"""Walk through the page in a phone-sized browser and check what it shows.

Reads code and taps motifs, builds and edits a program in the motif editor, and
follows GitHub links. GitHub is not called: its answers are made up here.
Then loads the copy that is served (tools/stamp.mjs), and that copy with one
script swapped for an older one or missing. Last, Sound to draw, flat: a second
browser whose microphone is a stand-in that plays a made-up tune. Sound in 3D has
a walk-through of its own, stage_walkthrough.py.
Needs Python with playwright, Node, and Chrome or Chromium. Run from the repository root:

    python3 test/browser/editor_walkthrough.py

Set CHROME to the browser's path if playwright does not find one.
Screenshots go to out/. The page loads its parsers and fonts from the network.
"""
import functools
import http.server
import json
import os
import math
import pathlib
import random
import re
import shutil
import struct
import subprocess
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

STATE = """() => ({
  mode: document.querySelector('input[name=mode]:checked').value,
  steps: document.querySelectorAll('#editor li.step').length,
  flagged: document.querySelectorAll('#editor li.step.bad').length,
  note: document.getElementById('note').textContent,
  code: document.getElementById('written').textContent,
  tapped: document.getElementById('tapped').hidden ? null : document.getElementById('tapped-text').textContent,
  what: document.getElementById('tapped').hidden ? null : document.getElementById('tapped-what').textContent,
  marks: document.querySelectorAll('#pattern .mark').length,
  open: document.querySelector('#editor li.step.sel')?.dataset.id || null,
  overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth })"""

def write_tune(path, thump=False):
    """A made-up tune as a WAV file: notes loud and soft, pauses, a hiss, then silence. With `thump`, it starts with a short low knock, like a finger on the glass."""
    rate = 48000
    def tone(midi, secs, amp):
        hz = 440 * 2 ** ((midi - 69) / 12)
        return [amp * (math.sin(2 * math.pi * hz * i / rate) + 0.5 * math.sin(4 * math.pi * hz * i / rate) + 0.3 * math.sin(6 * math.pi * hz * i / rate)) / 1.8 for i in range(int(secs * rate))]
    def quiet(secs):
        return [0.0] * int(secs * rate)
    def hiss(secs):
        rnd, out, prev = random.Random(3), [], 0.0
        for _ in range(int(secs * rate)):
            x = rnd.uniform(-1, 1); out.append(0.1 * (x - prev)); prev = x
        return out
    samples = quiet(0.5) + tone(57, 0.5, 0.3) + tone(60, 0.25, 0.3) + tone(64, 0.25, 0.3) + tone(69, 0.75, 0.3) + quiet(0.25) + tone(67, 0.5, 0.12) + tone(64, 0.5, 0.05)
    samples += quiet(1.0) + hiss(0.25) + quiet(0.125) + hiss(0.125) + tone(57, 0.75, 0.3) + quiet(3.0)
    if thump:
        rnd, kept = random.Random(9), 0.0
        for i in range(int(0.04 * rate)):
            kept = 0.9 * kept + rnd.uniform(-1, 1); samples[i] = max(-1.0, min(1.0, 0.12 * kept))
    with wave.open(str(path), "wb") as out:
        out.setnchannels(1); out.setsampwidth(2); out.setframerate(rate)
        out.writeframes(b"".join(struct.pack("<h", int(max(-1.0, min(1.0, v)) * 32767)) for v in samples))


def write_chords(path):
    """Chords that keep time as a WAV file: eight of them, two a second, three notes and then two; then one note alone."""
    rate = 48000
    def tone(notes, secs, amp=0.25):
        n = int(secs * rate); out = [0.0] * n
        for midi in notes:
            hz = 440 * 2 ** ((midi - 69) / 12)
            for i in range(n):
                edge = min(1.0, i / 480, (n - i) / 1440)
                out[i] += amp * edge * (math.sin(2 * math.pi * hz * i / rate) + 0.5 * math.sin(4 * math.pi * hz * i / rate) + 0.3 * math.sin(6 * math.pi * hz * i / rate)) / len(notes)
        return out
    samples = [0.0] * int(0.25 * rate)
    for notes in ([60, 64, 67], [57, 60, 64], [53, 57, 60], [55, 59, 62], [60, 67], [57, 64], [53, 60], [55, 62]):
        samples += tone(notes, 0.375) + [0.0] * int(0.125 * rate)
    samples += tone([72], 0.5) + [0.0] * int(0.5 * rate)
    with wave.open(str(path), "wb") as out:
        out.setnchannels(1); out.setsampwidth(2); out.setframerate(rate)
        out.writeframes(b"".join(struct.pack("<h", int(max(-1.0, min(1.0, v)) * 32767)) for v in samples))

def look_inside(page):
    """Wait for the Look inside box and its picture, and say what it shows."""
    page.wait_for_selector("#inside-box[open]", timeout=5000)
    page.wait_for_function("() => { const i = [...document.querySelectorAll('#inside-picture img')]; return i.length > 0 && i.every((x) => x.complete && x.naturalWidth > 0); }", timeout=15000)
    return page.evaluate("""() => { const d = document.getElementById('inside-box'), r = d.getBoundingClientRect(), i = document.querySelector('#inside-picture img');
      return { code: document.getElementById('inside-code').textContent, what: document.getElementById('inside-what').textContent, hint: document.getElementById('inside-tile').textContent,
        modal: d.matches(':modal'), fits: r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight, wide: i.naturalWidth } }""")


def tap_first_tile(page, cells):
    """Tap the first tile of the picture: it sits lower when its row holds a number square."""
    hint = page.inner_text("#inside-tile")
    pic = page.locator("#inside-picture img").first.bounding_box()
    cell = pic["width"] / cells
    for row in (4.5, 10.5):
        page.mouse.click(pic["x"] + cell * 4.5, pic["y"] + cell * row)
        if page.inner_text("#inside-tile") != hint:
            break
    return page.inner_text("#inside-tile")


with sync_playwright() as pw:
    chrome = os.environ.get("CHROME") or next((p for p in ("/usr/bin/google-chrome", "/usr/bin/chromium") if os.path.exists(p)), None)
    browser = pw.chromium.launch(executable_path=chrome, args=["--no-sandbox"])
    context = browser.new_context(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True, device_scale_factor=2, accept_downloads=True, permissions=["clipboard-read", "clipboard-write"])
    page = context.new_page()
    errors = []
    page.on("console", lambda m: m.type == "error" and "favicon" not in (m.location.get("url") or "") and errors.append(m.text[:300]))
    page.on("pageerror", lambda e: errors.append("uncaught: " + str(e)[:300]))

    def settle():
        page.wait_for_timeout(600)
        page.wait_for_function("() => [...document.querySelectorAll('#pattern img')].every(i => i.complete && i.naturalWidth > 0)", timeout=30000)

    def state():
        return page.evaluate(STATE)

    def lines_with(text):
        return [line for line in state()["code"].split("\n") if text in line]

    page.goto(URL)
    page.wait_for_function("() => document.querySelectorAll('#pattern img').length > 0", timeout=30000)
    settle()

    # ---- on a phone the code box starts folded, and its text is large enough that iPhones do not zoom
    check(page.evaluate("() => !document.getElementById('code-box').open"), "phone: the code box starts folded")
    lines = len(page.input_value("#code").rstrip("\n").split("\n"))
    check(page.inner_text("#code-count") == f"The code: {lines} lines", "phone: the folded box says how much code it holds", page.inner_text("#code-count"))
    check(float(page.evaluate("() => parseFloat(getComputedStyle(document.getElementById('code')).fontSize)")) >= 16, "phone: the code text is at least 16px")
    picture = page.evaluate("() => document.getElementById('pattern').getBoundingClientRect().top + scrollY")
    check(picture < 1450, "phone: the picture starts within about a screen and three quarters", picture)

    # ---- reading: tap motifs and see the lines they were drawn from
    page.evaluate("() => document.getElementById('pattern').scrollIntoView()")
    box = page.locator("#pattern img").first.bounding_box()
    width = int(page.evaluate("() => +document.querySelector('input[name=width]:checked').value"))
    cell = box["width"] / width
    seen = set()
    for row in range(6, int((700 - box["y"]) / cell), 5):        # above the bar at the bottom, which comes with the first tap and has buttons of its own
        for col in (6, 12, 20, 30):
            page.mouse.click(box["x"] + cell * (col + .5), box["y"] + cell * (row + .5))
            if state()["tapped"]:
                seen.add(state()["tapped"])
    check(len(seen) >= 5, "read: tapping motifs shows their lines", sorted(seen))
    check(state()["marks"] >= 1, "read: the tapped motif is marked")
    bar = page.locator("#tapped").bounding_box()
    check(bar["y"] > 500 and bar["y"] + bar["height"] <= 844, "read: the line shows in a bar at the bottom of the screen", bar)
    check(": " in (state()["what"] or ""), "read: the bar says what the motif stands for", state()["what"])
    page.evaluate("() => scrollTo(0, document.documentElement.scrollHeight)")
    page.wait_for_function("() => !document.getElementById('to-top').hidden", timeout=5000)
    up, bar = page.locator("#to-top").bounding_box(), page.locator("#tapped").bounding_box()
    check(up["y"] + up["height"] <= bar["y"], "read: Back to top sits above the bar, not under it", [up, bar])
    page.click("#tapped-close")
    check(state()["tapped"] is None and state()["marks"] == 0, "read: closing the bar removes the mark")
    page.evaluate("() => document.getElementById('pattern').scrollIntoView()")
    page.mouse.click(box["x"] + cell * 6.5, box["y"] + cell * 6.5)
    for row in range(6, 60, 5):
        if state()["tapped"]:
            break
        page.mouse.click(box["x"] + cell * 12.5, box["y"] + cell * (row + .5))
    check(state()["tapped"] is not None, "read: a motif is tapped again")

    # ---- look inside the tapped motif: its statement, drawn character by character
    line = state()["tapped"]
    check(page.is_visible("#tapped-inside") and not page.is_visible("#tapped-edit"), "inside: the bar offers Look inside")
    page.click("#tapped-inside")
    inside = look_inside(page)
    check(inside["code"] and inside["code"].split("\n")[0].strip() in line, "inside: the box shows the statement of the tapped motif", [line, inside["code"]])
    check("Nothing is left out" in inside["what"] and inside["modal"] and inside["fits"], "inside: the box says nothing is left out, and fits the screen", inside)
    check(inside["wide"] == 54 * 14 + 1, "inside: on a phone the picture is 54 cells wide", inside["wide"])
    said = tap_first_tile(page, 54)
    check(said != inside["hint"] and inside["code"].strip()[0] in said and page.locator("#inside-picture .mark").count() == 1, "inside: tapping a tile says which character it is, and marks it", said)
    page.keyboard.press("Escape")
    try:        # the picture is cleared when the box reports that it has closed, a moment after the key
        page.wait_for_function("() => !document.getElementById('inside-box').open && !document.querySelector('#inside-picture img')", timeout=3000)
    except Exception:
        pass
    check(not page.is_visible("#inside-box") and page.locator("#inside-picture img").count() == 0, "inside: Escape closes the box")
    check(state()["tapped"] == line, "inside: the bar is still there after the box closes")
    page.evaluate("() => scrollTo(0, 0)")
    page.click("#code-box summary")
    page.fill("#code", "def f(x):\n    return x\n")
    settle()
    check(state()["tapped"] is None and state()["marks"] == 0, "read: the mark goes when the code changes")
    check(page.inner_text("#code-count") == "The code: 2 lines", "read: the line count follows the code", page.inner_text("#code-count"))

    # ---- back to top: hidden at the top, shown far down, and it returns to the top
    def top_button(view):
        page.evaluate("() => scrollTo(0, 0)")
        page.wait_for_function("() => document.getElementById('to-top').hidden", timeout=5000)
        page.evaluate("() => scrollTo(0, document.documentElement.scrollHeight)")
        page.wait_for_function("() => !document.getElementById('to-top').hidden", timeout=5000)
        spot = page.locator("#to-top").bounding_box()
        check(spot["x"] + spot["width"] <= 390 and spot["y"] + spot["height"] <= 844, f"top ({view}): the button sits inside the screen", spot)
        page.click("#to-top")
        page.wait_for_function("() => scrollY === 0 && document.getElementById('to-top').hidden", timeout=8000)
        check(page.evaluate("() => document.activeElement.id") == "page-top", f"top ({view}): the keyboard is moved to the top too")

    top_button("reading")

    # ---- the jump list: shown while the pattern is on screen, and it scrolls to the chosen function
    page.evaluate("() => scrollTo(0, 0)")
    check(page.evaluate("() => document.getElementById('jump').hidden"), "jump: no list for code with a single function")
    page.click("button[data-sample='tidy-python']")
    settle()
    page.wait_for_function("() => document.getElementById('jump').hidden", timeout=5000)
    page.evaluate("() => document.getElementById('pattern').scrollIntoView()")
    page.wait_for_function("() => !document.getElementById('jump').hidden", timeout=5000)
    names = page.evaluate("() => [...document.querySelectorAll('#jump option')].map(o => o.textContent)")
    check(names == ["Jump to…", "load_items", "total_value", "low_stock", "report"], "jump: the list names the functions in order", names)
    page.select_option("#jump", label="report")
    page.wait_for_function("() => document.querySelectorAll('#pattern .mark').length === 1", timeout=5000)
    page.wait_for_timeout(900)
    mark = page.locator("#pattern .mark").bounding_box()
    check(0 <= mark["y"] < 844, "jump: the chosen function is scrolled into view", mark)
    check(state()["tapped"] == "Line 33: def report(path):", "jump: the bar shows the function's line", state()["tapped"])
    check(page.input_value("#jump") == "", "jump: the list is ready for the next choice")
    page.click("#tapped-close")

    # ---- the reading guide can be put away and comes back
    check(page.is_visible("#legend"), "guide: shown to begin with")
    page.click("#guide-toggle")
    check(not page.is_visible("#legend") and page.inner_text("#guide-toggle") == "Show the reading guide", "guide: hidden on request")
    page.click("#guide-toggle")
    check(page.is_visible("#legend") and page.get_attribute("#guide-toggle", "aria-expanded") == "true", "guide: shown again")

    # ---- hear your code: Play on the drawing. A frame goes from motif to motif, and the bar says which function that is and has a Stop
    HEARD = """() => { const m = document.querySelector('#pattern .now'), r = m && m.getBoundingClientRect(), hidden = document.getElementById('tapped').hidden, words = (id) => document.getElementById(id).textContent;
      return { at: m && m.offsetLeft + ' ' + m.offsetTop, seen: !!r && r.top >= 0 && r.bottom <= innerHeight, frames: document.querySelectorAll('#pattern .now').length, what: hidden ? null : words('tapped-what'), line: words('tapped-text'), stop: words('tapped-play'), play: words('play') }; }"""
    page.evaluate("() => scrollTo(0, 0)"); page.click("#play"); heard = []
    for _ in range(9):
        page.wait_for_timeout(500); heard.append(page.evaluate(HEARD))
    named = [h["what"] for h in heard if h["what"]]
    check(all(h["frames"] == 1 and h["play"] == "Stop" and h["stop"] == "Stop" for h in heard) and len({h["at"] for h in heard}) >= 6 and heard[-1]["seen"], "hear your code: while it plays a frame goes from motif to motif, and the page goes along", heard)
    check(named[0] == "Outside any function" and "load_items" in named and "total_value" in named and heard[-1]["line"] == "Line 16: def total_value(items):", "hear your code: the bar says which function is heard, and its line", named + [heard[-1]["line"]])
    page.click("#tapped-play"); page.wait_for_timeout(200); quiet = page.evaluate(HEARD)
    check(quiet["frames"] == 0 and quiet["what"] is None and quiet["play"] == "Play", "hear your code: Stop in the bar ends it, and the bar goes", quiet)
    page.select_option("#jump", label="report"); page.wait_for_timeout(900); check(page.inner_text("#tapped-play") == "Play from here", "hear your code: a tapped motif offers to play from there")
    page.click("#tapped-play"); page.wait_for_timeout(900); there = page.evaluate(HEARD); page.click("#tapped-play")
    check(there["what"] == "report" and there["line"] == "Line 33: def report(path):" and there["frames"] == 1, "hear your code: it begins with the function that was tapped", there)
    # loops in loops can take longer than the five minutes that are played: what comes after them can still be played from
    if not page.evaluate("() => document.getElementById('code-box').open"):
        page.click("#code-box summary")
    page.fill("#code", "".join(f"def {name}():\n" + "".join("    " * (i + 1) + f"for {v} in {v}0:\n" for i, v in enumerate("abcde")) + ("    " * 6 + f"step({name})\n") * 20 for name in ("first", "second", "third")) + "def last(x):\n    return x\n"); settle()
    page.click("#play"); page.wait_for_timeout(600); told = page.inner_text("#note"); page.click("#play"); page.evaluate("() => document.getElementById('pattern').scrollIntoView()"); page.wait_for_function("() => !document.getElementById('jump').hidden", timeout=5000); page.select_option("#jump", label="last"); page.wait_for_timeout(900); page.click("#tapped-play"); page.wait_for_timeout(900); there = page.evaluate(HEARD); page.click("#tapped-play")
    check(told.startswith("The first five minutes of its tune are played.") and there["what"] == "last" and there["frames"] == 1, "hear your code: of a very long tune five minutes are played, and what comes after them from its own function on", [told, there])
    page.click("button[data-sample='tidy-python']"); settle()
    # in the other two styles the motifs lie elsewhere; other code ends the tune; and without code there is nothing to play
    for style, halves in (("detail", 1), ("chart", 2)):      # the chart look draws every motif twice, face to face
        page.click(f"label[for='style-{style}']"); settle(); page.click("#play"); page.wait_for_timeout(1500); there = page.evaluate(HEARD); page.click("#play")
        check(there["frames"] == halves and there["what"], f"hear your code: the frame finds its motif in the {style} style too", there)
    page.click("label[for='style-plain']"); settle(); page.click("#play"); page.wait_for_timeout(400)
    if not page.evaluate("() => document.getElementById('code-box').open"):
        page.click("#code-box summary")
    page.fill("#code", "x = 1\n"); page.wait_for_timeout(1500); quiet = page.evaluate(HEARD)
    check(quiet["frames"] == 0 and quiet["what"] is None and quiet["play"] == "Play", "hear your code: when the code changes the tune ends", quiet)
    page.fill("#code", ""); page.wait_for_function("() => document.getElementById('play').disabled", timeout=5000); check(True, "hear your code: without code there is nothing to play")
    page.fill("#code", "x = 1\n"); settle(); page.click("#play"); page.wait_for_function("() => document.getElementById('play').textContent === 'Play'", timeout=9000)
    check(page.evaluate(HEARD)["frames"] == 0, "hear your code: at its end it stops by itself")
    page.click("button[data-sample='tidy-python']"); settle(); page.evaluate("() => scrollTo(0, 0)")

    # ---- outside Claude: the picture downloads, and the hint about sending Claude a link is not shown
    check(page.evaluate("() => getComputedStyle(document.getElementById('guide-toggle')).backgroundColor") == "rgb(233, 196, 56)", "guide: its button is coloured")
    check(page.is_visible("#save"), "save: the button shows outside Claude")
    # Save first asks for a donation; the picture it then saves is drawn larger than the one on screen.
    on_screen = page.evaluate("() => { const i = document.querySelector('#pattern img'); return { width: i.naturalWidth, cells: +getComputedStyle(i).getPropertyValue('--cells') }; }")
    page.click("#save")
    page.wait_for_selector("#save-box[open]", timeout=5000)
    box = page.evaluate("""() => { const d = document.getElementById('save-box'), a = d.querySelector('a'), r = d.getBoundingClientRect();
      return { href: a.href, target: a.target, rel: a.rel, modal: d.matches(':modal'),
        order: [...d.querySelectorAll('a, button')].filter((e) => e.getClientRects().length).map((e) => e.textContent.trim()),
        what: document.getElementById('save-what').textContent, words: d.innerText,
        inside: r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight } }""")
    check(box["href"] == "https://ko-fi.com/misterclarity" and box["target"] == "_blank" and "noopener" in box["rel"], "save: the request links to the Ko-fi page", box)
    check(box["order"] == ["Donate on Ko-fi", "Save the image", "Make the film", "Save a chart to stitch", "Close"] and "donation" in box["words"], "save: the donation request comes before the save buttons", box["order"])
    check(box["modal"] and box["inside"], "save: the box is a dialog that fits the screen", box)
    with page.expect_download(timeout=20000) as got:
        page.click("#save-parts button")
    saved = got.value
    check(saved.suggested_filename == "code-pattern.png", "save: the picture downloads", saved.suggested_filename)
    with open(saved.path(), "rb") as f:
        png = f.read(24)
    check(png[:8] == b"\x89PNG\r\n\x1a\n", "save: the download is a PNG file")
    wide_px, tall_px = struct.unpack(">II", png[16:24])
    check(wide_px == on_screen["cells"] * 40 + 3 and wide_px > on_screen["width"], "save: the saved picture has 40 pixels a cell, more than on screen", [wide_px, on_screen])
    check(f"{wide_px:,} by {tall_px:,} pixels" in box["what"], "save: the box says how large the picture is", box["what"])
    page.wait_for_function("() => !document.getElementById('save-box').open", timeout=5000)
    check(not page.is_visible("#save-box"), "save: the box closes once the picture is saved")
    page.click("#save")
    page.wait_for_selector("#save-box[open]", timeout=5000)
    # the same pattern as a chart to stitch: a PDF, and the box stays open
    about = page.inner_text("#save-chart-what")
    with page.expect_download(timeout=30000) as got_chart:
        page.click("#save-chart")
    chart_file = got_chart.value
    chart_bytes = pathlib.Path(chart_file.path()).read_bytes()
    check(chart_file.suggested_filename == "code-pattern-chart.pdf" and chart_bytes[:8] == b"%PDF-1.4" and chart_bytes.rstrip().endswith(b"%%EOF") and chart_bytes.count(b"/Type /Page ") >= 2,
          "chart: the save box offers the pattern as a PDF chart to stitch", [chart_file.suggested_filename, len(chart_bytes)])
    page.wait_for_function("() => document.getElementById('save-chart').textContent === 'Save a chart to stitch: saved'", timeout=5000)
    check("PDF of " in about and "stitches." in about and page.is_visible("#save-box"), "chart: the box says how many pages and stitches, and stays open", about)
    page.click("#save-close")
    check(not page.is_visible("#save-box"), "save: Close shuts the box without saving")
    check(page.is_visible("#linked button") and not page.is_visible("#linked-hint"), "links: files show without the Claude hint")

    # ---- writing: the example
    page.click("label[for='mode-write']")
    settle()
    s = state()
    check(s["mode"] == "write" and s["steps"] == 20 and s["flagged"] == 0, "write: the example has 20 steps, none flagged", s)
    check(s["note"].startswith("Drawn from your program."), "write: the pattern is drawn from the program", s["note"])
    check("def total_value(items):" in s["code"], "write: Python is written")
    check(s["overflow"] == 0, "write: nothing is wider than the screen", s["overflow"])
    page.evaluate("() => document.getElementById('h-write').scrollIntoView()")
    page.screenshot(path=str(OUT / "editor-outline.png"))
    top_button("writing")
    page.evaluate("() => document.getElementById('h-write').scrollIntoView()")

    # ---- edit a value, break it, undo
    page.click("#editor li.step[data-id='n4'] > .step-head")
    page.fill("#f-n4-value", "10")
    settle()
    s = state()
    check(lines_with("total =") == ["    total = 10"], "edit: the code follows the field", lines_with("total ="))
    check(s["tapped"] is None and s["marks"] == 1, "edit: the open step is marked on the pattern, with no bar while editing", s)
    page.fill("#f-n4-value", "10 +")
    settle()
    check(state()["flagged"] == 1 and page.inner_text("#e-n4-value") != "", "edit: a value that cannot be read is flagged")
    page.click("#undo")
    settle()
    check(lines_with("total =") == ["    total = 0"] and state()["flagged"] == 0, "undo: the field is back", lines_with("total ="))
    page.evaluate("() => document.querySelector('#editor li.step').scrollIntoView()")

    # ---- add steps
    page.click("#editor > ol > li.slot > button.add")
    top = page.evaluate("() => [...document.querySelectorAll('.palette button')].map(b => b.textContent)")
    check(top == ["Set", "Call", "If", "Loop", "Note", "Function", "Cancel"], "add: the top level offers Function and no Return", top)
    page.click(".palette button[data-kind='call']")
    field = page.evaluate("() => document.activeElement?.id")
    check(field.endswith("-fn"), "add: the new step's first field has the focus", field)
    page.keyboard.type("print")
    page.fill("#" + field.replace("-fn", "-args"), '"Done", len(stock)')
    settle()
    check(state()["steps"] == 21 and state()["code"].strip().split("\n")[-1] == 'print("Done", len(stock))', "add: a call is written")
    page.click("#editor li.step[data-id='n3'] > ol > li.slot > button.add")
    inside = page.evaluate("() => [...document.querySelectorAll('.palette button')].map(b => b.textContent)")
    check("Return" in inside and "Function" not in inside, "add: inside a function the palette offers Return and no Function", inside)
    page.click(".palette [data-act='cancel']")

    # ---- loop kinds, otherwise, moving
    page.click("#editor li.step[data-id='n5'] > .step-head")
    page.click("label[for='f-n5-kind-2']")
    settle()
    fields = page.evaluate("() => [...document.querySelectorAll('#editor li.step.sel > .step-form input[type=text]')].map(i => i.id)")
    check(fields == ["f-n5-count", "f-n5-item"], "loop: Repeat asks for a count and a counter", fields)
    page.click("#undo")
    page.click("#editor li.step[data-id='n11'] > .step-head")
    page.click("#editor li.step[data-id='n11'] [data-act='else-add']")
    arms = page.evaluate("() => [...document.querySelectorAll('#editor li.step[data-id=n11] > p.arm')].map(p => p.textContent)")
    check(arms == ["then", "otherwise"], "if: an otherwise arm can be added", arms)
    page.click("#undo")
    page.click("#editor li.step[data-id='n2'] > .step-head")
    page.click("#editor li.step[data-id='n2'] [data-act='down']")
    order = page.evaluate("() => [...document.querySelectorAll('#editor > ol > li.step')].slice(0, 3).map(l => l.dataset.id)")
    check(order == ["n1", "n3", "n2"], "move: a step moves down", order)
    page.click("#undo")
    settle()

    # ---- the other language
    page.click("label[for='out-javascript']")
    js = state()["code"]
    check('console.log("Done", stock.length);' in js and "let total = 0;" in js, "javascript: built-ins and declarations are translated")
    page.click("label[for='out-python']")

    # ---- tap a motif in the pattern to open its step; chart look marks both halves
    page.evaluate("() => document.getElementById('pattern').scrollIntoView()")
    box = page.locator("#pattern img").first.bounding_box()
    cell = box["width"] / int(page.evaluate("() => +document.querySelector('input[name=width]:checked').value"))
    page.mouse.click(box["x"] + cell * 8, box["y"] + cell * 30)
    settle()
    s = state()
    check(s["open"] is not None and s["marks"] == 1 and s["tapped"], "pattern: tapping a motif opens its step", s)
    check(s["tapped"].startswith("Function: total_value") and s["what"] == "Star: a function starts", "pattern: the bar names the step and its motif", [s["what"], s["tapped"]])
    # in the editor the bar offers both: look inside the motif, or edit its step
    check(page.is_visible("#tapped-inside") and page.is_visible("#tapped-edit"), "pattern: the bar offers Look inside and Edit this step")
    page.click("#tapped-inside")
    inside = look_inside(page)
    check(inside["code"] == "def total_value(items):\n    …", "pattern: looking inside shows the code that was written for the step", inside["code"])
    said = tap_first_tile(page, 54)
    check(said == "The character d, in the word def", "pattern: its first tile is the d of def", said)
    page.click("#inside-close")
    check(not page.is_visible("#inside-box"), "pattern: Close shuts the box")
    page.screenshot(path=str(OUT / "editor-pattern.png"))
    page.click("#tapped-edit")
    page.wait_for_function("() => document.getElementById('tapped').hidden", timeout=5000)
    form = page.locator("#editor li.step.sel > .step-form").bounding_box()
    check(form is not None and 0 <= form["y"] < 844, "pattern: Edit this step brings the step's form into view", form)
    page.evaluate("() => document.getElementById('pattern').scrollIntoView()")
    page.click("label[for='style-chart']")
    settle()
    check(state()["marks"] == 2, "pattern: chart look marks the motif on both sides", state()["marks"])
    page.click("label[for='style-plain']")
    settle()

    # ---- the draft survives a reload
    page.reload()
    page.wait_for_function("() => document.querySelectorAll('#pattern img').length > 0", timeout=30000)
    settle()
    s = state()
    check(s["mode"] == "write" and s["steps"] == 21, "draft: the program is still there after a reload", s)

    # ---- from an empty page
    page.click("#ed-empty")
    settle()
    s = state()
    check(s["steps"] == 0 and s["code"] == "" and s["note"] == "Add a step above to see its pattern.", "empty: nothing is written", s)
    page.click("#editor button.add")
    page.click(".palette button[data-kind='set']")
    page.keyboard.type("x")
    page.fill("#" + page.evaluate("() => document.activeElement.id").replace("-target", "-value"), "-12")
    page.click("#editor > ol > li.slot > button.add")
    page.click(".palette button[data-kind='if']")
    page.keyboard.type("x < 0")
    branch = page.evaluate("() => document.activeElement.id").split("-")[1]
    page.click(f"#editor li.step[data-id='{branch}'] > ol > li.slot > button.add")
    page.click(".palette button[data-kind='call']")
    page.keyboard.type("print")
    page.fill("#" + page.evaluate("() => document.activeElement.id").replace("-fn", "-args"), '"below zero"')
    settle()
    check(state()["code"] == 'x = -12\nif x < 0:\n    print("below zero")\n', "empty: a program built from nothing is written", state()["code"])
    page.evaluate("() => document.getElementById('h-write').scrollIntoView()")
    page.screenshot(path=str(OUT / "editor-built.png"))

    # ---- a GitHub link, with GitHub's answers made up from this repository's own files
    files = ["site/emit.js", "site/expr.js", "site/pattern.js", "tools/render.mjs", "test/browser/editor_walkthrough.py"]
    typescript = "interface Item { name: string; count: number }\nexport function low(items: Item[], limit: number = 5): string[] {\n  const names: string[] = [];\n  for (const item of items) { if (item.count < limit) names.push(item.name); }\n  return names;\n}\n"
    tree = [{"path": f, "type": "blob", "size": (ROOT / f).stat().st_size} for f in files]
    tree += [{"path": "types/stock.ts", "type": "blob", "size": len(typescript)}, {"path": "README.md", "type": "blob", "size": 10},
             {"path": "node_modules/x/index.js", "type": "blob", "size": 20}, {"path": "huge/generated.js", "type": "blob", "size": 900000}]
    cors = {"access-control-allow-origin": "*", "access-control-expose-headers": "X-RateLimit-Remaining, X-RateLimit-Reset"}
    asked = []

    def api(route):
        url = route.request.url
        asked.append(url)
        if "/repos/demo/code/git/trees/HEAD" in url:
            route.fulfill(status=200, headers={**cors, "content-type": "application/json"}, body=json.dumps({"sha": "abc", "truncated": False, "tree": tree}))
        elif "/repos/demo/limited/" in url:
            route.fulfill(status=403, headers={**cors, "x-ratelimit-remaining": "0", "x-ratelimit-reset": str(int(time.time()) + 600)}, body="{}")
        else:
            route.fulfill(status=404, headers=cors, body="{}")

    def raw(route):
        path = route.request.url.split("raw.githubusercontent.com/demo/code/", 1)[-1].split("/", 1)[-1]
        if path == "types/stock.ts":
            route.fulfill(status=200, headers={**cors, "content-type": "text/plain; charset=utf-8"}, body=typescript)
        elif path in files:
            route.fulfill(status=200, headers={**cors, "content-type": "text/plain; charset=utf-8"}, body=(ROOT / path).read_text())
        else:
            route.fulfill(status=404, headers=cors, body="404: Not Found")

    context.route("https://api.github.com/**", api)
    context.route("https://raw.githubusercontent.com/**", raw)
    page = context.new_page()
    page.on("console", lambda m: m.type == "error" and "favicon" not in (m.location.get("url") or "") and "status of 40" not in m.text and errors.append(m.text[:300]))
    page.on("pageerror", lambda e: errors.append("uncaught: " + str(e)[:300]))
    page.goto(URL + "#read")              # the draft from above would otherwise open the editor
    page.wait_for_function("() => document.querySelectorAll('#pattern img').length > 0", timeout=30000)
    said = lambda: page.inner_text("#gh-status")
    check(page.is_visible("#gh-form"), "github: the link box shows outside Claude")
    page.fill("#gh-link", "hello")
    page.click("#gh-go")
    check("does not look like a GitHub link" in said(), "github: a wrong link is explained", said())
    page.fill("#gh-link", "https://github.com/demo/limited")
    page.click("#gh-go")
    page.wait_for_function("() => document.getElementById('gh-status').textContent.includes('used up')", timeout=10000)
    check("about 10 minutes" in said(), "github: the limit says when to come back", said())
    page.fill("#gh-link", "https://github.com/demo/code")
    page.click("#gh-go")
    page.wait_for_function("() => document.querySelectorAll('#gh-files .file').length > 0", timeout=10000)
    check(said().startswith("demo/code: 7 code files."), "github: the repository's code files are counted", said())
    names = page.evaluate("() => [...document.querySelectorAll('#gh-files .fname')].map(n => n.textContent)")
    check(names == ["generated.js", "emit.js", "expr.js", "pattern.js", "editor_walkthrough.py", "render.mjs", "stock.ts"], "github: one card a file, in path order", names)
    check(page.inner_text("#gh-borrowed") == "Also show 1 installed or built file", "github: installed code is left out and counted", page.inner_text("#gh-borrowed"))
    page.wait_for_function("() => [...document.querySelectorAll('#gh-files .fmeta')].filter(m => /statement/.test(m.textContent)).length === 6", timeout=30000)
    metas = page.evaluate("() => [...document.querySelectorAll('#gh-files .fmeta')].map(n => n.textContent)")
    check(metas[0].startswith("Large file (900 kB)"), "github: a very large file waits until it is asked for", metas[0])
    sizes = page.evaluate("() => [...document.querySelectorAll('#gh-files canvas')].slice(1).map(c => [c.width, c.height])")
    check(all(w <= 140 and h <= 240 for w, h in sizes) and len(set(map(tuple, sizes))) > 2, "github: each thumbnail is the whole file, fitted to its card", sizes)
    check("first" not in " ".join(metas), "github: no thumbnail is cut short here", metas)
    check(page.inner_text("#gh-busy") == "", "github: the count of thumbnails still to draw is gone when they are done", page.inner_text("#gh-busy"))
    check(page.title() == "demo/code · See Your Slop", "github: the page title names the repository", page.title())
    check(len([u for u in asked if "/demo/code/" in u]) == 1, "github: one request listed the repository", asked)
    page.evaluate("() => document.getElementById('gh-form').scrollIntoView()")
    page.screenshot(path=str(OUT / "github-gallery.png"))
    page.click("#gh-files .file >> nth=1")
    settle()
    check(page.input_value("#code") == (ROOT / "site/emit.js").read_text(), "github: tapping a card puts the file in the code box")
    check(page.inner_text("#note").startswith("Read as JavaScript."), "github: the file is read as its own language", page.inner_text("#note"))
    check("link=https%3A%2F%2Fgithub.com%2Fdemo%2Fcode" in page.url and "file=site%2Femit.js" in page.url, "github: the address leads back to this view", page.url)
    page.click("#gh-files .file >> nth=6")
    settle()
    check(page.inner_text("#note").startswith("Read as TypeScript."), "github: TypeScript is read as TypeScript", page.inner_text("#note"))
    before = page.evaluate("() => [...document.querySelectorAll('#gh-files canvas')].map(c => c.width + 'x' + c.height).join(' ')")
    page.click("label[for='style-chart']")
    for card in range(7):                 # thumbnails are drawn as their cards come into view
        page.locator("#gh-files .file").nth(card).scroll_into_view_if_needed()
    page.wait_for_function("() => [...document.querySelectorAll('#gh-files .fmeta')].filter(m => /statement/.test(m.textContent)).length === 6", timeout=30000)
    after = page.evaluate("() => [...document.querySelectorAll('#gh-files canvas')].map(c => c.width + 'x' + c.height).join(' ')")
    check(after != before, "github: thumbnails are redrawn in the chosen style", [before, after])
    check(page.get_attribute("#gh-files .file >> nth=6", "aria-pressed") == "true", "github: the open file stays marked when the style changes")
    page.click("label[for='style-plain']")
    page.wait_for_function("() => [...document.querySelectorAll('#gh-files .fmeta')].filter(m => /statement/.test(m.textContent)).length >= 1", timeout=30000)

    # ---- order, filter and sharing
    page.evaluate("() => document.getElementById('gh-form').scrollIntoView()")
    page.click("label[for='gh-sort-size']")
    names = page.evaluate("() => [...document.querySelectorAll('#gh-files .fname')].map(n => n.textContent)")
    by_size = [t["path"].split("/")[-1] for t in sorted(tree, key=lambda t: -t["size"]) if t["path"].split("/")[-1] in names]      # this file is one of them, and it grows
    check(names[0] == "generated.js" and names == by_size, "github: largest first puts the biggest files at the front", [names, by_size])
    page.fill("#gh-filter", "EMIT")
    names = page.evaluate("() => [...document.querySelectorAll('#gh-files .fname')].map(n => n.textContent)")
    check(names == ["emit.js"] and "1 has “emit” in the name." in said(), "github: the filter narrows the cards by name", [names, said()])
    page.fill("#gh-filter", "")
    check(page.locator("#gh-files .file").count() == 7, "github: clearing the filter brings every card back")
    page.click("label[for='gh-sort-path']")
    page.click("#gh-share")
    page.wait_for_function("() => document.getElementById('gh-shared').textContent !== ''", timeout=5000)
    check(page.inner_text("#gh-shared") == "Link copied." and page.evaluate("() => navigator.clipboard.readText()") == page.url, "github: Share copies the address of this view", page.inner_text("#gh-shared"))
    page.fill("#gh-link", "https://github.com/demo/code/blob/main/tools/render.mjs")
    page.click("#gh-go")
    page.wait_for_function("() => document.getElementById('gh-status').textContent.startsWith('Showing')", timeout=10000)
    check(page.input_value("#code") == (ROOT / "tools/render.mjs").read_text() and page.locator("#gh-files .file").count() == 0, "github: a link to one file shows that file")
    page.goto(URL + "?link=https://github.com/demo/code&file=site/expr.js#write")
    page.wait_for_function("() => document.querySelectorAll('#gh-files .file').length > 0", timeout=30000)
    settle()
    check(page.input_value("#code") == (ROOT / "site/expr.js").read_text() and page.evaluate("() => document.querySelector('input[name=mode]:checked').value") == "write", "github: a shared address opens the same file; a named view is kept")

    # ---- on a wide screen the code box starts open
    wide = browser.new_context(viewport={"width": 1280, "height": 900}).new_page()
    wide.goto(URL + "#read")
    wide.wait_for_function("() => document.querySelectorAll('#pattern img').length > 0", timeout=30000)
    check(wide.evaluate("() => document.getElementById('code-box').open") and wide.is_visible("#code"), "wide: the code box starts open")
    wide.wait_for_timeout(600)
    width = lambda: wide.evaluate("() => document.querySelector('#pattern img').getBoundingClientRect().width")
    narrow = width()
    wide.click("#guide-toggle")
    full = width()
    frame = wide.evaluate("() => document.getElementById('pattern').clientWidth")
    check(full > narrow + 250 and abs(full - frame) <= 2, "wide: with the guide hidden the picture takes the whole width", [narrow, full, frame])
    wide.reload()
    wide.wait_for_function("() => document.querySelectorAll('#pattern img').length > 0", timeout=30000)
    check(not wide.is_visible("#legend"), "wide: the hidden guide is remembered")
    check(not wide.evaluate("() => !document.getElementById('drawing').hidden"), "wide: no drawing notice is left behind")
    for name in ("icon.png", "social.png"):
        check(wide.request.get(URL.replace("index.html", name)).status == 200, f"wide: {name} is served")

    # ---- a long pattern is saved as several images, each sharp enough to zoom into
    wide.click("#linked button")
    wide.wait_for_function("() => /5\\d\\d\\s*statements/.test(document.getElementById('stats').textContent)", timeout=30000)
    # A long pattern is drawn in several sections; wait until all of them are up, or Save would still offer the picture before it.
    wide.wait_for_function("() => document.querySelectorAll('#pattern img').length > 1 && document.getElementById('drawing').hidden", timeout=60000)
    wide.click("#save")
    wide.wait_for_selector("#save-box[open]", timeout=5000)
    parts = wide.evaluate("() => [...document.querySelectorAll('#save-parts button')].map((b) => [b.textContent, b.getAttribute('aria-label')])")
    what = wide.inner_text("#save-what")
    check(len(parts) > 1 and parts[1] == ["Part 2", f"Save part 2 of {len(parts)}"] and f"{len(parts)} PNG images" in what, "long: the box offers the picture in parts", [parts, what])
    with wide.expect_download(timeout=30000) as got:
        wide.click("#save-parts button >> nth=1")
    part = got.value
    check(part.suggested_filename == f"code-pattern-part-2-of-{len(parts)}.png", "long: a part downloads under its own name", part.suggested_filename)
    with open(part.path(), "rb") as f:
        png = f.read(24)
    wide_px, tall_px = struct.unpack(">II", png[16:24])
    check(wide_px == 80 * 16 + 1 and wide_px * tall_px <= 36.4e6 and tall_px <= 30016, "long: a part has 16 pixels a cell and is not too large to open", [wide_px, tall_px])
    wide.wait_for_function("() => document.querySelectorAll('#save-parts button')[1].textContent === 'Part 2: saved'", timeout=5000)
    check(wide.is_visible("#save-box"), "long: the box stays open for the other parts")
    wide.mouse.click(8, 8)
    check(not wide.is_visible("#save-box"), "long: a click beside the box closes it")

    # ---- inside Claude the picture goes to the host's own saving, and the Ko-fi link is a plain one
    hosted = browser.new_context(viewport={"width": 390, "height": 844}).new_page()
    hosted.add_init_script("""window.claude = { use: async (name) => name === 'downloads'
      ? { save: async (o) => { window.savedVia = { filename: o.filename, type: o.data.type, size: o.data.size }; } } : null };""")
    hosted.on("pageerror", lambda e: errors.append("uncaught: " + str(e)[:300]))
    hosted.goto(URL + "#read")
    hosted.wait_for_function("() => document.querySelectorAll('#pattern img').length > 0 && !document.getElementById('save').hidden", timeout=30000)
    hosted.click("#save")
    hosted.wait_for_selector("#save-box[open]", timeout=5000)
    check(hosted.evaluate("() => { const a = document.getElementById('kofi'); return a.href === 'https://ko-fi.com/misterclarity' && !a.hasAttribute('target'); }"), "inside Claude: the Ko-fi link is a plain link")
    hosted.click("#save-parts button")
    hosted.wait_for_function("() => window.savedVia && !document.getElementById('save-box').open", timeout=20000)
    via = hosted.evaluate("() => window.savedVia")
    check(via["filename"] == "code-pattern.png" and via["type"] == "image/png" and via["size"] > 20000, "inside Claude: the picture is handed to the host to save", via)
    hosted.context.close()

    # ---- the served copy: every own script is asked for with the build's id
    served = pathlib.Path(tempfile.mkdtemp(prefix="served-"))
    subprocess.run(["node", str(ROOT / "tools" / "stamp.mjs"), str(ROOT / "site"), str(served)], check=True, stdout=subprocess.DEVNULL)
    server2 = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(served)))
    threading.Thread(target=server2.serve_forever, daemon=True).start()
    SERVED = f"http://127.0.0.1:{server2.server_address[1]}/"
    AT_START = "document.addEventListener('DOMContentLoaded', () => { window.atStart = !!window.slopLoaded; }, true)"

    stamped = browser.new_context(viewport={"width": 1180, "height": 820}).new_page()
    stamped.add_init_script(AT_START)
    stamped.on("pageerror", lambda e: errors.append("uncaught: " + str(e)[:300]))
    asked = []
    stamped.on("request", lambda r: r.url.startswith(SERVED) and asked.append(r.url[len(SERVED):]))
    stamped.goto(SERVED + "index.html#read")
    stamped.wait_for_function("() => document.querySelectorAll('#pattern img').length > 0", timeout=30000)
    build = stamped.evaluate("() => document.documentElement.dataset.build")
    scripts = [a for a in asked if a.split("?")[0].endswith(".js")]
    check(bool(build) and len(scripts) >= 7 and all(a.endswith(".js?v=" + build) for a in scripts), "served: every own script is asked for with the build's id", [build, scripts])
    check(stamped.evaluate("() => window.atStart === true"), "served: the script has started by the time the page checks for it")
    check(not stamped.is_visible("#load-failed"), "served: no load message when all is well")
    check(stamped.evaluate("() => [...document.querySelectorAll('#legend canvas')].every(c => c.hasAttribute('width'))"), "served: every motif in the guide is drawn")

    # ---- a script left over from an older version, or one that does not arrive: a plain message
    OLDER = "export const buildPattern = 1;"       # lacks most of what the page asks it for
    for what, handle in (("an older script", lambda route: route.fulfill(status=200, content_type="text/javascript", body=OLDER)),
                         ("a missing script", lambda route: route.abort())):
        broken = browser.new_context(viewport={"width": 1180, "height": 820}).new_page()
        broken.route("**/pattern.js*", handle)
        broken.goto(SERVED + "index.html#read")
        broken.wait_for_selector("#load-failed", state="visible", timeout=15000)
        seen = broken.evaluate("""() => ({
          words: document.getElementById('load-failed').innerText,
          left: ['#read', '.result', '#legend', '#strip', '.mode', '#dock'].filter((q) => { const e = document.querySelector(q); return e && e.getClientRects().length > 0; }),
          title: !!document.querySelector('.masthead h1')?.getClientRects().length,
          overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth })""")
        check("did not load completely" in seen["words"] and "Reload the page" in seen["words"], f"{what}: the page says it did not load and offers to reload", seen["words"])
        check(seen["left"] == [] and seen["title"] and seen["overflow"] <= 0, f"{what}: nothing that would not work is left on show", seen)
        if what == "an older script":
            broken.screenshot(path=str(OUT / "load-failed.png"))
            # Before the script runs the guide's motifs have no drawing yet; they must keep their small size.
            sizes = broken.evaluate("""() => { document.documentElement.classList.remove('load-failed');
              return [...document.querySelectorAll('#legend canvas')].map((c) => Math.round(c.getBoundingClientRect().width)); }""")
            check(len(sizes) > 20 and max(sizes) <= 40, "before the script runs the guide keeps its shape", sorted(set(sizes)))
            broken.unroute("**/pattern.js*")
            broken.click("#load-failed button")
            broken.wait_for_function("() => document.querySelectorAll('#pattern img').length > 0", timeout=30000)
            check(not broken.is_visible("#load-failed"), "an older script: reloading brings the page back")
        broken.context.close()
    server2.shutdown()
    shutil.rmtree(served, ignore_errors=True)

    check(not errors, "the page logged no errors", errors)
    browser.close()

    # ---- sound to draw: a stand-in microphone that plays a made-up tune once, then the same tune as a file
    tune = pathlib.Path(tempfile.mkdtemp(prefix="tune-")) / "tune.wav"
    write_tune(tune)
    listener = pw.chromium.launch(**({"executable_path": chrome} if chrome else {}), args=["--no-sandbox", "--use-fake-ui-for-media-stream",
        "--use-fake-device-for-media-stream", f"--use-file-for-fake-audio-capture={tune}%noloop"])
    sound_errors = []
    ear = listener.new_context(viewport={"width": 390, "height": 844}, permissions=["microphone", "clipboard-read", "clipboard-write"]).new_page()
    ear.on("pageerror", lambda e: sound_errors.append("uncaught: " + str(e)[:300]))
    ear.on("console", lambda m: m.type == "error" and sound_errors.append("console: " + m.text[:300]))
    # count how the page plays sound: through the browser's own player, or through Web Audio
    COUNT = """(() => { window.__player = { asked: 0, started: 0, kinds: [], sources: 0 };
      const play = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function () { window.__player.asked++; if (window.__refuse) return Promise.reject(new DOMException('refused', 'NotSupportedError'));
        const p = play.call(this); p.then(() => { window.__player.started++; fetch(this.src).then((r) => r.blob()).then((b) => window.__player.kinds.push(b.type + ' ' + b.size)); }, () => {}); return p; };
      for (const C of [window.AudioContext, window.webkitAudioContext]) if (C) { const make = C.prototype.createBufferSource; C.prototype.createBufferSource = function () { window.__player.sources++; return make.call(this); }; }
    })()"""
    ear.context.add_init_script(COUNT)
    FLAT = "(() => { try { if (!localStorage.getItem('see-your-slop:draft:v1')) localStorage.setItem('see-your-slop:draft:v1', JSON.stringify({ v: 1, mode: 'sound', space: { draw: 'flat' } })); if (localStorage.getItem('see-your-slop:on-stage:v1') === null) localStorage.setItem('see-your-slop:on-stage:v1', ''); } catch { /* no storage here */ } })()"      # as left by someone who chose Flat before, and left the stage empty
    ear.context.add_init_script(FLAT)
    ear.goto(URL + "#sound")
    ear.wait_for_selector("#sound:not([hidden])", timeout=15000)
    shown = ear.evaluate("""() => ({ mode: document.querySelector('input[name=mode]:checked').value, read: document.getElementById('read').hidden, style: document.getElementById('opt-style').hidden,
      guide: !document.getElementById('legend-sound').hidden && document.getElementById('legend-code').hidden, notes: document.querySelectorAll('#notes li').length + document.querySelectorAll('#names li').length,
      note: document.getElementById('note').textContent, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      layout: !document.getElementById('opt-layout').hidden && !document.getElementById('opt-layout').open,
      look: !document.getElementById('opt-look').hidden, play: !document.getElementById('play').hidden && document.getElementById('play').disabled && document.getElementById('sound-share').disabled })""")
    check(shown == {"mode": "sound", "read": True, "style": True, "guide": True, "notes": 75, "note": "Make a sound above to see its pattern.", "overflow": 0, "layout": True, "look": True, "play": True}, "sound: the page opens on Sound to draw, with its own reading guide and, folded on a phone, its layout", shown)
    ear.click("#mic-start")
    ear.wait_for_selector("#mic-stop:not([hidden])", timeout=15000)
    ear.wait_for_function("() => /Listening, \\d/.test(document.getElementById('sound-status').textContent)", timeout=15000)
    check(ear.is_visible("#live-canvas") and not ear.is_visible("#mic-start"), "sound: while listening, the newest tiles show and Stop takes the place of Start")
    ear.wait_for_function("() => { const m = /Listening, ([\\d.]+) seconds/.exec(document.getElementById('sound-status').textContent); return m && +m[1] >= 7.5; }", timeout=30000)
    ear.click("#mic-stop")
    ear.wait_for_function("() => document.querySelectorAll('#pattern img').length > 0 && document.getElementById('drawing').hidden", timeout=20000)
    heard = ear.evaluate("() => ({ status: document.getElementById('sound-status').textContent, stats: [...document.querySelectorAll('#stats li')].map((li) => li.textContent), live: document.getElementById('live').hidden, start: !document.getElementById('mic-start').hidden })")
    check(heard["status"].startswith("Heard ") and heard["live"] and heard["start"], "sound: Stop ends the listening and draws the pattern", heard)
    check(heard["stats"][1:] == ["2phrases", "7notes", "A3 to A4lowest and highest note"], "sound: the tune from the microphone is read as its notes", heard["stats"])
    # tap the first medallion, beside the star that opens the phrase: the first note of the tune
    ear.evaluate("() => document.getElementById('pattern').scrollIntoView({ block: 'start' })")
    img = ear.locator("#pattern img").first.bounding_box(); cell = img["width"] / 40
    ear.mouse.click(img["x"] + cell * 18.5, img["y"] + cell * 10.5)
    bar = ear.evaluate("() => ({ what: document.getElementById('tapped-what').textContent, text: document.getElementById('tapped-text').textContent, inside: !document.getElementById('tapped-inside').hidden, marks: document.querySelectorAll('#pattern .mark').length })")
    check(bar["what"] == "The note A3, held 0.5 seconds: its start" and "220 Hz" in bar["text"] and "loud" in bar["text"] and not bar["inside"] and bar["marks"] == 1, "sound: tapping a medallion names its note, says that it is where a held note starts, and how loud it is", bar)
    whole = ear.evaluate("() => { const m = document.querySelector('#pattern .mark'); return [parseFloat(m.style.left), parseFloat(m.style.width), parseFloat(m.style.height)]; }")
    check(abs(whole[1] - (21 * cell + 6)) < 2 and abs(whole[2] - (9 * cell + 6)) < 2, "sound: the frame goes round the whole held note, from its medallion to its last bead", [whole, cell])
    ear.mouse.click(img["x"] + cell * 29.5, img["y"] + cell * 10.5)
    bead = ear.evaluate("() => ({ what: document.getElementById('tapped-what').textContent, text: document.getElementById('tapped-text').textContent, marks: document.querySelectorAll('#pattern .mark').length, at: (() => { const m = document.querySelector('#pattern .mark'); return [parseFloat(m.style.left), parseFloat(m.style.width)]; })() })")
    check(bead["what"] == "The note A3, held 0.5 seconds: bead 2 of 3" and bead["marks"] == 1 and bead["at"] == whole[:2] and "sound." not in bead["text"], "sound: tapping a bead says it is the same note going on, and marks the same whole note", bead)
    ear.mouse.click(img["x"] + cell * 8.5, img["y"] + cell * 10.5)
    check(ear.inner_text("#tapped-what") == "A phrase", "sound: tapping the star says how long the phrase is", ear.inner_text("#tapped-text"))
    ear.click("#tapped-close")
    ear.click("#save")
    ear.wait_for_selector("#save-box[open]", timeout=5000)
    with ear.expect_download(timeout=20000) as got:
        ear.click("#save-parts button")
    check(got.value.suggested_filename == "sound-pattern.png", "sound: the picture is saved under its own name", got.value.suggested_filename)
    # leaving for another way in stops the microphone
    ear.click("#mic-start")
    ear.wait_for_selector("#mic-stop:not([hidden])", timeout=15000)
    ear.click("label[for='mode-read']")
    ear.wait_for_function("() => document.querySelectorAll('#pattern img').length > 0 && !document.getElementById('legend-code').hidden", timeout=20000)
    check(not ear.is_visible("#opt-layout") and not ear.is_visible("#opt-look") and not ear.is_visible("#sound-share") and ear.is_visible("#opt-style") and ear.is_enabled("#play"), "sound: the look, the layout and Share link are not offered for code, and Play is")
    ear.click("label[for='mode-sound']")
    check(ear.is_visible("#mic-start") and not ear.is_visible("#mic-stop") and not ear.is_visible("#live"), "sound: switching to code stops the listening")
    # the same tune as a file gives the same notes, every time
    ear.set_input_files("#sound-file", str(tune))
    ear.wait_for_function("() => document.getElementById('sound-status').textContent.startsWith('Read ')", timeout=30000)
    ear.wait_for_function("() => document.querySelectorAll('#pattern img').length > 0 && document.getElementById('drawing').hidden", timeout=20000)
    filed = ear.evaluate("() => ({ status: document.getElementById('sound-status').textContent, stats: [...document.querySelectorAll('#stats li')].map((li) => li.textContent), clear: !document.getElementById('sound-clear').hidden })")
    check(filed["status"] == "Read 8.8 seconds from tune.wav." and filed["stats"] == ["8.8seconds", "2phrases", "7notes", "A3 to A4lowest and highest note"] and filed["clear"], "sound: a sound file is read into the same notes", filed)
    # the layout: each choice redraws the pattern, the first choices give the plain one back, and the choices are kept
    SEEN = """async () => {
      await new Promise((done) => setTimeout(done, 150));
      while (!document.getElementById('drawing').hidden) await new Promise((done) => setTimeout(done, 50));
      const c = document.createElement('canvas'), g = c.getContext('2d'); let h = 0, height = 0;
      for (const img of document.querySelectorAll('#pattern img')) {
        await img.decode(); c.width = img.naturalWidth; c.height = img.naturalHeight; g.drawImage(img, 0, 0); height += c.height;
        const d = g.getImageData(0, 0, c.width, c.height).data;
        for (let i = 0; i < d.length; i += 4) h = (Math.imul(h, 31) + d[i] + d[i + 1] * 3 + d[i + 2] * 7) >>> 0;
      }
      return { hash: h, height, cells: document.getElementById('note').textContent, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth };
    }"""
    plain = ear.evaluate(SEEN)
    ear.click("#opt-layout summary")
    check(ear.is_visible("#opt-layout .options") and ear.get_by_role("radio", name="Justified").count() == 1 and ear.get_by_role("radio", name="All round").count() == 1, "layout: the box opens, and its choices have names")
    looks = {}
    for name, choice in [("teeth", "teeth-around"), ("align", "align-centre"), ("align", "align-right"), ("align", "align-justify"), ("spacing", "spacing-2"), ("between", "between-2"), ("margin", "margin-2")]:
        ear.click(f"label[for='{choice}']")
        looks[choice] = ear.evaluate(SEEN)
        first = {"teeth": "teeth-top", "align": "align-left", "spacing": "spacing-0", "between": "between-0", "margin": "margin-0"}[name]
        ear.click(f"label[for='{first}']")
    back = ear.evaluate(SEEN)
    check(all(look["hash"] != plain["hash"] for look in looks.values()) and len({look["hash"] for look in looks.values()}) == len(looks), "layout: every choice gives a picture of its own", {k: v["cells"] for k, v in looks.items()})
    check(all(looks[k]["height"] > plain["height"] for k in ["teeth-around", "spacing-2", "between-2", "margin-2"]) and all(looks[k]["height"] == plain["height"] for k in ["align-centre", "align-right"]),
          "layout: teeth, spacing and margins make the picture longer, alignment does not", [plain["height"]] + [v["height"] for v in looks.values()])
    check(back["hash"] == plain["hash"] and back["cells"] == plain["cells"], "layout: the first choices give the plain picture back")
    check(all(look["overflow"] == 0 for look in looks.values()), "layout: the open box fits the width of a phone")
    ear.click("label[for='teeth-around']"); ear.click("label[for='align-justify']"); ear.click("label[for='spacing-1']")
    dressed = ear.evaluate(SEEN)
    ear.reload()
    ear.wait_for_selector("#sound:not([hidden])", timeout=15000)
    kept = ear.evaluate("() => ['teeth', 'align', 'spacing', 'between', 'margin'].map((name) => document.querySelector(`input[name=${name}]:checked`).value).join(' ')")
    check(kept == "around justify 1.5 2 0", "layout: the choices are still there after the page is loaded again", kept)
    ear.set_input_files("#sound-file", str(tune))
    ear.wait_for_function("() => document.getElementById('sound-status').textContent.startsWith('Read ')", timeout=30000)
    ear.wait_for_function("() => document.querySelectorAll('#pattern img').length > 0", timeout=20000)
    again = ear.evaluate(SEEN)
    check(again["hash"] == dressed["hash"], "layout: the same sound with the same choices gives the same picture")
    ear.click("#opt-layout summary")
    for first in ["teeth-top", "align-left", "spacing-0"]:
        ear.click(f"label[for='{first}']")
    plain = ear.evaluate(SEEN)

    # the woven look: another picture of the same sound, longer, and the line look comes back
    ear.click("label[for='look-woven']")
    woven = ear.evaluate(SEEN)
    check(woven["hash"] != plain["hash"] and woven["height"] > plain["height"] and woven["overflow"] == 0, "woven: the look redraws the same sound as a longer picture", [plain["cells"], woven["cells"]])
    img = ear.locator("#pattern img").first.bounding_box(); cell = img["width"] / 40
    ear.evaluate("() => document.getElementById('pattern').scrollIntoView({ block: 'start' })")
    img = ear.locator("#pattern img").first.bounding_box()
    ear.mouse.click(img["x"] + cell * 21.5, img["y"] + cell * 18.5)
    check(ear.inner_text("#tapped-what").startswith("The note A3, held"), "woven: tapping a medallion still names its note", ear.inner_text("#tapped-what"))

    # playing back: Play turns into Stop, a frame follows the sound, and a tapped sound plays by itself
    check(ear.is_visible("#tapped-play") and ear.inner_text("#tapped-play") == "Play this" and ear.is_enabled("#play"), "play: a drawing can be played, and so can the sound that was tapped")
    ear.click("#tapped-play")
    ear.wait_for_selector("#pattern .mark.now", timeout=5000)
    part = ear.evaluate("() => ({ label: document.getElementById('tapped-play').textContent, whole: document.getElementById('play').textContent, marks: document.querySelectorAll('#pattern .mark.now').length, tapped: document.querySelectorAll('#pattern .mark:not(.now)').length })")
    # in the woven look on a page 40 cells wide this note runs on to a second line, so the tapped note has a frame on each
    check(part == {"label": "Stop", "whole": "Play", "marks": 1, "tapped": 2}, "play: the tapped sound plays, with a frame of its own beside those of the tapped note", part)
    ear.wait_for_function("() => window.__player.kinds.length > 0", timeout=5000)
    how = ear.evaluate("() => window.__player")
    check(how["asked"] == 1 and how["started"] == 1 and how["sources"] == 0 and how["kinds"][0].startswith("audio/wav ") and int(how["kinds"][0].split()[1]) == 44 + 4 * 6000 * 2,
          "play: the sound goes out as a sound file through the browser's own player, half a second for a note four slices long", how)
    ear.wait_for_function("() => document.getElementById('tapped-play').textContent === 'Play this' && !document.querySelector('#pattern .mark.now')", timeout=8000)
    ear.click("#tapped-close")
    ear.click("#play")
    ear.wait_for_selector("#pattern .mark.now", timeout=5000)
    first_at = ear.evaluate("() => document.querySelector('#pattern .mark.now').style.left")
    ear.wait_for_function("(was) => { const m = document.querySelector('#pattern .mark.now'); return m && m.style.left !== was; }", arg=first_at, timeout=8000)
    check(ear.inner_text("#play") == "Stop", "play: while the whole drawing plays the button says Stop, and the frame moves along")
    ear.click("#play")
    check(ear.inner_text("#play") == "Play" and ear.locator("#pattern .mark.now").count() == 0, "play: Stop ends it and takes the frame away")
    ear.click("#play")
    ear.wait_for_selector("#pattern .mark.now", timeout=5000)
    ear.click("label[for='look-line']")
    ear.wait_for_function("() => document.getElementById('play').textContent === 'Play'", timeout=5000)
    check(ear.locator("#pattern .mark.now").count() == 0, "play: a new drawing stops the sound")
    back = ear.evaluate(SEEN)
    check(back["hash"] == plain["hash"], "woven: the line look gives the first picture back")

    # the ribbon look: the ribbon of the 3D painting, laid flat. It has teeth of its own, so there is nothing to choose about them
    ear.click("label[for='look-ribbon']")
    band = ear.evaluate(SEEN)
    check(band["hash"] not in (plain["hash"], woven["hash"]) and band["overflow"] == 0 and not ear.is_visible("#opt-teeth") and ear.is_visible("label[for='align-centre']") and ear.text_content("#layout-what").strip() == "· alignment, spacing, margins",
          "ribbon: the same sound as a ribbon, and no choice of teeth", [band["cells"], ear.text_content("#layout-what")])
    ear.evaluate("() => document.getElementById('pattern').scrollIntoView({ block: 'start' })")
    img = ear.locator("#pattern img").first.bounding_box(); cell = img["width"] / 40
    ear.mouse.click(img["x"] + cell * 21.5, img["y"] + cell * 16.5)
    check(ear.inner_text("#tapped-what").startswith("The note A3, held"), "ribbon: tapping a medallion names its note", ear.inner_text("#tapped-what"))
    ear.mouse.click(img["x"] + cell * 9.5, img["y"] + cell * 16.5)
    check(ear.inner_text("#tapped-what") == "A phrase", "ribbon: tapping the star says how long the phrase is", ear.inner_text("#tapped-what"))
    ear.click("#tapped-close")
    ear.click("label[for='align-justify']"); spread = ear.evaluate(SEEN)
    check(spread["hash"] != band["hash"] and spread["height"] == band["height"], "ribbon: its lines can be laid out like the others")
    ear.click("label[for='align-left']")
    ear.click("#sound-share"); ear.wait_for_timeout(200)
    friend = ear.context.new_page(); friend.goto(ear.evaluate("() => navigator.clipboard.readText()"))
    friend.wait_for_function("() => document.querySelectorAll('#pattern img').length > 0 && document.getElementById('drawing').hidden", timeout=20000)
    check(friend.evaluate(SEEN)["hash"] == band["hash"] and friend.is_checked("#look-ribbon"), "ribbon: its link opens as the same picture")
    friend.close()
    ear.click("label[for='look-line']")
    check(ear.is_visible("#opt-teeth"), "ribbon: the teeth can be chosen again for a look with frames")

    # sharing: the link holds the drawing; opened in another page it draws the same picture with the same look
    ear.click("label[for='look-woven']"); ear.click("label[for='align-centre']")
    dressed = ear.evaluate(SEEN)
    ear.click("#sound-share")
    ear.wait_for_function("() => !document.getElementById('sound-shared').hidden", timeout=5000)
    link = ear.evaluate("() => navigator.clipboard.readText()")
    check(ear.inner_text("#sound-shared").startswith("Link copied.") and link.startswith(URL + "#sound=") and 20 < len(link) - len(URL) < 400, "share: the link is copied, and it is short", [ear.inner_text("#sound-shared"), len(link)])
    # the tune has a long hiss, a pause, and then a short hiss that runs straight into its last note: the long one is drawn as a noise,
    # the short one is taken as the start of that note, as a consonant is
    kinds = ear.evaluate("async (text) => { const { unpackSound } = await import('./sound.js'); return unpackSound(text).slices.map((s) => (s.kind === 'note' ? s.note : s.kind === 'noise' ? 'x' : '.')).join(' '); }", link.split("#sound=")[1])
    check(kinds.count("x") == 2 and "x x . 57 57 57 57 57 57 57 ." in kinds, "sound: a short noise that runs into a sung note is drawn as the start of the note, and a longer one as a noise", kinds)
    guest = ear.context.new_page()
    guest.on("pageerror", lambda e: sound_errors.append("uncaught: " + str(e)[:300]))
    guest.goto(link)
    guest.wait_for_function("() => document.querySelectorAll('#pattern img').length > 0 && document.getElementById('drawing').hidden", timeout=20000)
    opened = guest.evaluate(SEEN)
    told = guest.evaluate("() => ({ status: document.getElementById('sound-status').textContent, mode: document.querySelector('input[name=mode]:checked').value, look: document.querySelector('input[name=look]:checked').value, align: document.querySelector('input[name=align]:checked').value, stats: [...document.querySelectorAll('#stats li')].map((li) => li.textContent) })")
    check(opened["hash"] == dressed["hash"] and told["mode"] == "sound" and told["look"] == "woven" and told["align"] == "centre" and told["status"].startswith("Opened a shared drawing, 8.8 seconds long.") and told["stats"][1:] == ["2phrases", "7notes", "A3 to A4lowest and highest note"],
          "share: the link opens as the same picture, with its look and layout, and says no sound came with it", told)
    guest.click("#play")
    guest.wait_for_selector("#pattern .mark.now", timeout=5000)
    guest.click("#play")
    check(guest.locator("#pattern .mark.now").count() == 0, "share: a drawing opened from a link can be played")
    # a browser whose player will not take the file: the sound goes out through Web Audio
    guest.evaluate("() => { window.__refuse = true; window.__player.sources = 0; }")
    guest.click("#play")
    guest.wait_for_selector("#pattern .mark.now", timeout=5000)
    first_at = guest.evaluate("() => document.querySelector('#pattern .mark.now').style.left")
    guest.wait_for_function("(was) => { const m = document.querySelector('#pattern .mark.now'); return m && m.style.left !== was; }", arg=first_at, timeout=8000)
    check(guest.evaluate("() => window.__player.sources") == 1 and guest.inner_text("#play") == "Stop", "play: where the player refuses the file, Web Audio plays it and the frame still moves")
    guest.click("#play")
    check(guest.inner_text("#play") == "Play" and guest.locator("#pattern .mark.now").count() == 0, "play: and Stop ends that too")
    guest.evaluate("() => { window.__refuse = false; }")
    guest.set_input_files("#sound-file", str(tune))
    guest.wait_for_function("() => document.getElementById('sound-status').textContent.startsWith('Read ')", timeout=30000)
    check(guest.evaluate("() => location.hash") == "#sound", "share: once another sound is drawn, the address no longer holds the shared one")
    guest.goto(URL + "#sound=AAAA")
    guest.reload()
    guest.wait_for_selector("#sound:not([hidden])", timeout=15000)
    check("does not hold a drawing" in guest.inner_text("#sound-status") and guest.locator("#pattern img").count() == 0, "share: a link that is not a drawing says so", guest.inner_text("#sound-status"))
    guest.close()
    ear.click("label[for='look-line']"); ear.click("label[for='align-left']")
    ear.click("#sound-clear")
    check(ear.inner_text("#note") == "Make a sound above to see its pattern." and ear.locator("#pattern img").count() == 0, "sound: Clear empties the pattern")
    ear.set_input_files("#sound-file", {"name": "notes.txt", "mimeType": "text/plain", "buffer": b"not a sound"})
    ear.wait_for_function("() => document.getElementById('sound-status').textContent.includes('could not be read as sound')", timeout=15000)
    ear.context.close()

    # inside Claude a page is not given the microphone: no Start button, and a sound file still works
    hosted = listener.new_context(viewport={"width": 390, "height": 844}).new_page()
    hosted.add_init_script(FLAT + "; window.claude = { use: async () => null };")
    hosted.on("pageerror", lambda e: sound_errors.append("uncaught: " + str(e)[:300]))
    hosted.goto(URL + "#sound")
    hosted.wait_for_selector("#sound:not([hidden])", timeout=15000)
    check(not hosted.is_visible("#mic-start") and "cannot use the microphone" in hosted.inner_text("#sound-status"), "inside Claude: no microphone button, and the page says why", hosted.inner_text("#sound-status"))
    hosted.set_input_files("#sound-file", str(tune))
    hosted.wait_for_function("() => document.querySelectorAll('#pattern img').length > 0 && document.getElementById('sound-status').textContent.startsWith('Read ')", timeout=30000)
    check(hosted.locator("#stats li").nth(2).inner_text().replace("\n", "") == "7notes", "inside Claude: a sound file is drawn", hosted.inner_text("#stats"))
    hosted.evaluate("() => { navigator.clipboard.writeText = () => Promise.reject(new Error('not here')); }")
    hosted.click("#sound-share")
    hosted.wait_for_selector("#sound-link:not([hidden])", timeout=5000)
    check(hosted.input_value("#sound-link").startswith("https://misterclarity.github.io/see-your-slop/#sound=") and hosted.inner_text("#sound-shared").startswith("Copy this link."), "inside Claude: where a link cannot be copied it is shown, and it leads to the public site", hosted.input_value("#sound-link")[:80])
    check(not sound_errors, "sound: the page logged no errors", sound_errors)
    listener.close()

    # ---- the tap on Start is not part of the sound: a knock at the very start of what the microphone hears is left out
    knocked = tune.with_name("knocked.wav")
    write_tune(knocked, thump=True)
    tapper = pw.chromium.launch(**({"executable_path": chrome} if chrome else {}), args=["--no-sandbox", "--use-fake-ui-for-media-stream",
        "--use-fake-device-for-media-stream", f"--use-file-for-fake-audio-capture={knocked}%noloop"])
    knock = tapper.new_context(viewport={"width": 390, "height": 844}, permissions=["microphone"]).new_page()
    knock.context.add_init_script(FLAT)
    knock.on("pageerror", lambda e: sound_errors.append("uncaught: " + str(e)[:300]))
    knock.goto(URL + "#sound")
    knock.wait_for_selector("#sound:not([hidden])", timeout=15000)
    def first_sound(page):
        page.wait_for_function("() => document.querySelectorAll('#pattern img').length > 0 && document.getElementById('drawing').hidden", timeout=20000)
        page.evaluate("() => document.getElementById('pattern').scrollIntoView({ block: 'start' })")
        box = page.locator("#pattern img").first.bounding_box(); cell = box["width"] / 40
        page.mouse.click(box["x"] + cell * 18.5, box["y"] + cell * 10.5)
        what = page.inner_text("#tapped-what")
        page.click("#tapped-close")
        return what
    knock.click("#mic-start")
    knock.wait_for_function("() => { const m = /Listening, ([\\d.]+) seconds/.exec(document.getElementById('sound-status').textContent); return m && +m[1] >= 3; }", timeout=30000)
    knock.click("#mic-stop")
    heard_first = first_sound(knock)
    knock.set_input_files("#sound-file", str(knocked))
    knock.wait_for_function("() => document.getElementById('sound-status').textContent.startsWith('Read ')", timeout=30000)
    knock.wait_for_timeout(400)
    filed_first = first_sound(knock)
    check(heard_first.startswith("The note A3") and filed_first in ("A thump", "A clap or a tap", "A snap or a click"),
          "taps: a knock at the very start is left out of a microphone recording, and kept when the same sound comes from a file", [heard_first, filed_first])

    # ---- chords and the beat: notes that sound together are drawn as small tiles after the medallion, named when tapped, counted, and kept in a link
    chords = tune.with_name("chords.wav")
    write_chords(chords)
    knock.set_input_files("#sound-file", str(chords))
    knock.wait_for_function("() => document.getElementById('sound-status').textContent.startsWith('Read 5.3 seconds')", timeout=30000)
    knock.wait_for_timeout(400)
    knock.wait_for_function("() => document.querySelectorAll('#pattern img').length > 0 && document.getElementById('drawing').hidden", timeout=20000)
    stats = knock.evaluate("() => [...document.querySelectorAll('#stats li')].map((li) => li.textContent)")
    check(stats == ["5.3seconds", "1phrase", "9notes", "F3 to C5lowest and highest note", "8chords", "120beats a minute"], "chords: the drawing counts its chords and its beat, and its lowest and highest notes take in every note", stats)
    knock.evaluate("() => document.getElementById('pattern').scrollIntoView({ block: 'start' })")
    box = knock.locator("#pattern img").first.bounding_box(); cell = box["width"] / 40
    knock.mouse.click(box["x"] + cell * 26.5, box["y"] + cell * 7.5)        # the upper of the two small tiles after the first medallion
    tile = knock.evaluate("() => ({ what: document.getElementById('tapped-what').textContent, text: document.getElementById('tapped-text').textContent, marks: [...document.querySelectorAll('#pattern .mark:not(.now)')].map((m) => [m.offsetWidth, m.offsetHeight]) })")
    check(tile["what"] == "The notes C4, E4 and G4 together, held 0.38 seconds: its start" and tile["text"].startswith("The medallion is C4, about 262 Hz, ") and not tile["text"].endswith("…")
          and len(tile["marks"]) == 2 and abs(tile["marks"][0][0] / cell - 19) < 1.5 and abs(tile["marks"][0][1] / cell - 11) < 1.5 and abs(tile["marks"][1][0] / cell - 3) < 1.5 and abs(tile["marks"][1][1] / cell - 9) < 1.5,
          "chords: a tap on a small tile names all the notes, and the frame takes in the medallion, the tiles and the beads, on each line they are on", tile)
    knock.click("#tapped-close")
    knock.click("#play")
    knock.wait_for_function("() => document.querySelector('#pattern .mark.now')", timeout=5000)
    # the page follows the sound down the picture, and lets go as soon as the listener scrolls by hand: Stop stays within reach
    knock.wait_for_function("() => scrollY > 300", timeout=5000)
    knock.mouse.wheel(0, -200)
    knock.evaluate("() => scrollTo(0, 0)")
    knock.wait_for_timeout(700)
    let_go = knock.evaluate("() => [scrollY, !!document.querySelector('#pattern .mark.now'), document.getElementById('play').textContent]")
    # (a smooth scroll that was under way when the wheel turned may still move the page a little; pulled back, it would be past 1,000)
    check(let_go[0] < 200 and let_go[2] == "Stop", "play: once the listener scrolls, the page no longer pulls the view back to the sound that is playing", let_go)
    knock.click("#play")
    stopped = [knock.inner_text("#play"), knock.locator("#pattern .mark.now").count()]
    check(stopped == ["Play", 0], "chords: a drawing with chords can be played and stopped", stopped)
    knock.context.grant_permissions(["clipboard-read", "clipboard-write"])
    before = knock.evaluate(SEEN)
    knock.click("#sound-share")
    knock.wait_for_function("() => !document.getElementById('sound-shared').hidden", timeout=5000)
    chord_link = knock.evaluate("() => navigator.clipboard.readText()")
    visitor = knock.context.new_page()
    visitor.on("pageerror", lambda e: sound_errors.append("uncaught: " + str(e)[:300]))
    visitor.goto(chord_link)
    visitor.wait_for_function("() => document.querySelectorAll('#pattern img').length > 0 && document.getElementById('drawing').hidden", timeout=20000)
    after = visitor.evaluate(SEEN)
    visitor_stats = visitor.evaluate("() => [...document.querySelectorAll('#stats li')].map((li) => li.textContent)")
    check(chord_link.startswith(URL + "#sound=") and after["hash"] == before["hash"] and visitor_stats[1:] == stats[1:], "chords: a link keeps the chords: opened elsewhere it is the same picture", [len(chord_link) - len(URL), visitor_stats])
    guide = visitor.evaluate("() => ['chord', 'beat'].map((name) => { const c = document.querySelector(`canvas[data-sound=${name}]`); return c ? [c.width, c.height, c.closest('li').textContent.trim().slice(0, 40)] : null; })")
    check(guide[0] and guide[1] and guide[0][0] > 0 and guide[1][0] > 0, "chords: the reading guide shows a chord and the beat mark", guide)
    visitor.close()
    tapper.close()
    shutil.rmtree(tune.parent, ignore_errors=True)

server.shutdown()
print(f"browser: {len(fails)} FAILED" if fails else "browser: all passed")
sys.exit(1 if fails else 0)
