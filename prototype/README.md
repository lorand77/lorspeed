# Prototype (planning phase, reference only)

Quick throwaway code from the planning chat, kept because it produced the pictures in
`docs/look.md` and holds working settings. Not part of the game: milestone 0 starts fresh in
`src/`; reuse ideas and numbers from here.

## look-test/

A single Three.js r170 page (loaded from jsDelivr) that generates a Tuscan landscape: hills,
warped-Voronoi field patchwork, a spline road flattened into the terrain with painted lines,
roadside posts, cypresses, olive groves, grass tufts, vineyards, houses, a hill town, and the
car. Rendered headless with Playwright and SwiftShader.

```sh
# from the repo root
python3 -m http.server 8766 &
python3 prototype/look-test/shoot.py /tmp/shots '{"tuscany":"bg=hdr&fogNear=120&fogFar=1000&env=0.7&palette=warm&sun=fff0d6&sunI=2.4&textured=1&density=2&models=1&cam=high"}'
```

That query string is the chosen look. Other options: `cam=wide` (overview), `cam=higher`,
`palette=natural`, `textured=0`, `density=1`, `models=0` (code-only trees), `car=<hex colour>`.
Houses are code-built boxes in this copy (the Quaternius town house used in the planning
renders is not included).

## hud-mockup.html

HTML/CSS mockups of the HUD and finish screens over a render (`hud-mockup-bg.png`).
`?v=c2` is the chosen driving HUD (`&split=0` hides the checkpoint panel), `?v=res` the finish
screen, `?v=guest` the guest's free-run finish screen. Fonts load from Google Fonts.
