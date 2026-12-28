"""Pictures of the Utah look test: python3 prototype/utah/shoot.py OUT name=query [name=query…] (Vite must run)."""
import sys, time
from playwright.sync_api import sync_playwright

out = sys.argv[1]
with sync_playwright() as p:
    for shot in sys.argv[2:]:
        name, query = shot.split('=', 1)
        t = time.time()
        b = p.chromium.launch(args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
        page = b.new_page(viewport={'width': 1280, 'height': 720})
        page.on('console', lambda m: print(name, m.text[:900]) if m.type in ('error', 'info') else None)
        page.on('pageerror', lambda e: print(name, 'ERROR', e))
        page.goto('http://localhost:5173/prototype/utah/index.html?' + query)
        try:
            page.wait_for_selector("html[data-ready='1']", state='attached', timeout=100000)
            page.screenshot(path=f'{out}/{name}.png', timeout=60000)
        except Exception as e:
            print(name, 'FAILED', str(e)[:200])
        print(name, round(time.time() - t), 's')
        b.close()
