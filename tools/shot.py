"""Screenshots of LorSpeed pages, so Claude (and you) can see the result.

    npm run shot                          # the start page -> shots/index.png
    npm run shot -- "/?x=1" /other.html   # several pages
    npm run shot -- --size 1920x1080 --out /tmp/shots /

Uses the server's Python Playwright with headless Chromium and software WebGL (SwiftShader):
right look, slow speed. Paths go to the Vite dev server (http://localhost:5173); if it isn't
running, the script starts it for the run. Full URLs are shot as they are. Waits until the page sets <html data-ready="1">, and prints the page's console errors.
Exits with 1 if a page failed or never got ready.

Run with python3, not python3 -I (Playwright is a user install).
"""

import argparse
import re
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

from playwright.sync_api import TimeoutError as PlaywrightTimeout
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
BASE = "http://localhost:5173"


def answers(url: str) -> bool:
    try:
        with urllib.request.urlopen(url, timeout=2):
            return True
    except OSError:
        return False


def start_dev_server() -> subprocess.Popen:
    print("Starting the Vite dev server for this run…")
    proc = subprocess.Popen(
        ["node", "node_modules/vite/bin/vite.js", "--port", "5173", "--strictPort"],
        cwd=ROOT,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.PIPE,
    )
    deadline = time.time() + 60
    while time.time() < deadline:
        if answers(BASE):
            return proc
        if proc.poll() is not None:
            sys.exit("Vite stopped: " + proc.stderr.read().decode(errors="replace"))
        time.sleep(0.5)
    proc.terminate()
    sys.exit("Vite did not start within 60 s")


def file_name(page: str) -> str:
    path = re.sub(r"^https?://[^/]+", "", page).strip("/")
    name = re.sub(r"[^A-Za-z0-9=._-]+", "_", path).strip("_")
    return (name or "index").removesuffix(".html") + ".png"


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("pages", nargs="*", default=["/"], help='paths like "/?x=1", or full URLs')
    parser.add_argument("--out", default=str(ROOT / "shots"), help="folder for the PNGs (default shots/)")
    parser.add_argument("--size", default="1280x720", help="viewport, WIDTHxHEIGHT (default 1280x720)")
    parser.add_argument("--timeout", type=float, default=90, help="seconds to wait for each page")
    args = parser.parse_args()

    width, height = (int(n) for n in args.size.lower().split("x"))
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)

    needs_dev_server = any(not p.startswith("http") for p in args.pages)
    server = start_dev_server() if needs_dev_server and not answers(BASE) else None
    failed = False
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
            for page_path in args.pages:
                url = page_path if page_path.startswith("http") else BASE + "/" + page_path.lstrip("/")
                page = browser.new_page(viewport={"width": width, "height": height})
                problems: list[str] = []
                page.on("console", lambda m: problems.append(f"console.{m.type}: {m.text}") if m.type in ("error", "warning") else None)
                page.on("pageerror", lambda e: problems.append(f"page error: {e}"))

                started = time.time()
                page.goto(url, wait_until="load")
                try:
                    # A selector, not a script: the server's security rules (CSP) forbid evaluating strings.
                    page.wait_for_selector("html[data-ready]", state="attached", timeout=args.timeout * 1000)
                    state = page.get_attribute("html", "data-ready")
                except PlaywrightTimeout:
                    state = "timeout"

                target = out / file_name(page_path)
                page.screenshot(path=str(target))
                ok = state == "1"
                failed |= not ok
                print(f"{'ok  ' if ok else 'FAIL'} {target}  ({url}, {time.time() - started:.1f} s{'' if ok else ', ready=' + state})")
                for line in problems:
                    print("     " + line)
                page.close()
            browser.close()
    finally:
        if server:
            server.terminate()
            server.wait()
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
