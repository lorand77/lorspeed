import sys, json
from playwright.sync_api import sync_playwright
out = sys.argv[1]; jobs = json.loads(sys.argv[2])   # {name: querystring}
with sync_playwright() as p:
    b = p.chromium.launch(args=["--use-angle=swiftshader","--enable-unsafe-swiftshader","--ignore-gpu-blocklist"])
    pg = b.new_page(viewport={"width":1280,"height":720})
    pg.on("console", lambda m: print("console:", m.text) if m.type in ("error","warning") else None)
    pg.on("pageerror", lambda e: print("pageerror:", e))
    for name, qs in jobs.items():
        pg.goto(f"http://127.0.0.1:8766/prototype/look-test/index.html?{qs}")
        pg.wait_for_function("document.title === 'done'", timeout=240000)
        pg.screenshot(path=f"{out}/{name}.png"); print("shot", name)
    b.close()
