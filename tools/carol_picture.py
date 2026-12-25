"""Takes the picture that messengers show when somebody shares a link to the song that comes with the page: site/carol.jpg.

It is the stage itself, as the link opens it, seen from outside and without its buttons. Needs Python with playwright, and Chrome
or Chromium. A-Frame is loaded from the network, as on the page. Run from the repository root after changing how that looks:

    python3 tools/carol_picture.py

A turn of the view in degrees can be given, and another file to write to. Set CHROME to the browser's path if playwright does not find one.
"""
import functools
import http.server
import os
import pathlib
import sys
import threading

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parents[1]
TURN = float(sys.argv[1]) if len(sys.argv) > 1 else 0
FILE = pathlib.Path(sys.argv[2]) if len(sys.argv) > 2 else ROOT / "site" / "carol.jpg"
EYE, PAINTING = "document.querySelector('[slop-eye]').components['slop-eye']", "document.querySelector('[slop-painting]').components['slop-painting']"


class Site(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Site, directory=str(ROOT / "site")))
threading.Thread(target=server.serve_forever, daemon=True).start()
with sync_playwright() as pw:
    chrome = os.environ.get("CHROME") or next((p for p in ["/opt/pw-browsers/chromium", "/usr/bin/google-chrome", "/usr/bin/chromium"] if os.path.isfile(p)), None)
    browser = pw.chromium.launch(**({"executable_path": chrome} if chrome else {}), args=["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"])
    page = browser.new_page(viewport={"width": 1200, "height": 630})      # the shape that such pictures have
    page.goto(f"http://127.0.0.1:{server.server_address[1]}/#carol")
    page.wait_for_selector("#stage-example:visible", timeout=90000)
    page.wait_for_function(f"() => !{PAINTING}.waiting.length", timeout=60000)
    page.add_style_tag(content="#stage-doors,#stage-say,#stage-close{display:none!important}")
    page.evaluate(f"(turn) => {{ const o = {EYE}.orbit; o.spin = false; o.round += turn * Math.PI / 180; o.far *= 0.86; }}", TURN)
    page.wait_for_timeout(4000)
    page.screenshot(path=str(FILE), type="jpeg", quality=88)
    browser.close()
print(FILE, FILE.stat().st_size, "bytes")
