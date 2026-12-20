"""Regression check for Design Mode's picker script: with Select off the page must work normally (clicks reach buttons, no outline),
with Select on a click is swallowed and reported. Run: python e2e/picker.py [--chrome /usr/bin/google-chrome]"""
import sys, pathlib
from playwright.sync_api import sync_playwright

root = pathlib.Path(__file__).resolve().parents[2]
src = (root / "src/main/resources/design/picker.js").read_text()
chrome = sys.argv[sys.argv.index("--chrome") + 1] if "--chrome" in sys.argv else None
fails = []
def ok(name, cond):
    print(("ok   " if cond else "FAIL ") + name)
    if not cond: fails.append(name)

def script(enabled): return src.replace("__BRIDGE__", "(window.msgs=window.msgs||[]).push(msg);").replace("__ENABLED__", enabled)

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=chrome, args=["--no-sandbox"]) if chrome else p.chromium.launch()
    page = b.new_page()
    page.set_content("<button id=b onclick=\"window.clicked=(window.clicked||0)+1\">Go</button><a id=a href='#next'>link</a>")
    page.evaluate(script("true"))
    page.hover("#b"); page.click("#b")
    ok("select on: click is swallowed", page.evaluate("window.clicked||0") == 0)
    ok("select on: click is reported", len(page.evaluate("window.msgs||[]")) == 1)
    ok("select on: hover outlines", "solid" in page.evaluate("document.getElementById('b').style.outline"))
    page.evaluate("window.__pickerSetEnabled(false)")
    ok("select off: outline removed", page.evaluate("document.getElementById('b').style.outline") == "")
    page.hover("#a"); page.click("#b"); page.click("#a")
    ok("select off: button click reaches the page", page.evaluate("window.clicked||0") == 1)
    ok("select off: link navigates", page.evaluate("location.hash") == "#next")
    ok("select off: nothing is reported", len(page.evaluate("window.msgs||[]")) == 1)
    ok("select off: no outline on hover", page.evaluate("document.getElementById('a').style.outline") == "")
    page.evaluate("window.__pickerSetEnabled(true)"); page.click("#b")
    ok("select back on: swallowed again", page.evaluate("window.clicked||0") == 1 and len(page.evaluate("window.msgs")) == 2)
    p2 = b.new_page(); p2.set_content("<button id=b onclick=\"window.clicked=1\">Go</button>"); p2.evaluate(script("false")); p2.click("#b")
    ok("page loaded with select off starts off", p2.evaluate("window.clicked||0") == 1)
    b.close()
print("all passed" if not fails else "FAILED: " + ", ".join(fails)); sys.exit(1 if fails else 0)
