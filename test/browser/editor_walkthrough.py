"""Walk through the page in a phone-sized browser and check what it shows.

Reads code and taps motifs, then builds and edits a program in the motif editor.
Needs Python with playwright, and Chrome or Chromium. Run from the repository root:

    python3 test/browser/editor_walkthrough.py

Set CHROME to the browser's path if playwright does not find one.
Screenshots go to out/. The page loads its parsers and fonts from the network.
"""
import functools
import http.server
import os
import pathlib
import sys
import threading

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
  marks: document.querySelectorAll('#pattern .mark').length,
  open: document.querySelector('#editor li.step.sel')?.dataset.id || null,
  overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth })"""

with sync_playwright() as pw:
    chrome = os.environ.get("CHROME") or next((p for p in ("/usr/bin/google-chrome", "/usr/bin/chromium") if os.path.exists(p)), None)
    browser = pw.chromium.launch(executable_path=chrome, args=["--no-sandbox"])
    context = browser.new_context(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True, device_scale_factor=2, accept_downloads=True)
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

    # ---- reading: tap motifs and see the lines they were drawn from
    page.evaluate("() => document.getElementById('pattern').scrollIntoView()")
    box = page.locator("#pattern img").first.bounding_box()
    width = int(page.evaluate("() => +document.querySelector('input[name=width]:checked').value"))
    cell = box["width"] / width
    seen = set()
    for row in range(6, int((844 - box["y"]) / cell) - 2, 5):
        for col in (6, 12, 20, 30):
            page.mouse.click(box["x"] + cell * (col + .5), box["y"] + cell * (row + .5))
            if state()["tapped"]:
                seen.add(state()["tapped"])
    check(len(seen) >= 5, "read: tapping motifs shows their lines", sorted(seen))
    check(state()["marks"] >= 1, "read: the tapped motif is marked")
    page.fill("#code", "def f(x):\n    return x\n")
    settle()
    check(state()["tapped"] is None and state()["marks"] == 0, "read: the mark goes when the code changes")

    # ---- outside Claude: the picture downloads, and the hint about sending Claude a link is not shown
    check(page.is_visible("#save"), "save: the button shows outside Claude")
    with page.expect_download(timeout=15000) as got:
        page.click("#save")
    saved = got.value
    check(saved.suggested_filename == "code-pattern.png", "save: the picture downloads", saved.suggested_filename)
    with open(saved.path(), "rb") as f:
        check(f.read(8) == b"\x89PNG\r\n\x1a\n", "save: the download is a PNG file")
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

    # ---- edit a value, break it, undo
    page.click("#editor li.step[data-id='n4'] > .step-head")
    page.fill("#f-n4-value", "10")
    settle()
    s = state()
    check(lines_with("total =") == ["    total = 10"], "edit: the code follows the field", lines_with("total ="))
    check(s["tapped"] == "Set: total = 10" and s["marks"] == 1, "edit: the open step is marked on the pattern", s)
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
    page.screenshot(path=str(OUT / "editor-pattern.png"))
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

    check(not errors, "the page logged no errors", errors)
    browser.close()

server.shutdown()
print(f"browser: {len(fails)} FAILED" if fails else "browser: all passed")
sys.exit(1 if fails else 0)
