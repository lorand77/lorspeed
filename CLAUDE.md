# LorSpeed

A single-player arcade rally game in the browser: point-to-point asphalt stages through generated
landscapes, timed, with ghosts and leaderboards. TypeScript + Vite + Three.js + Rapier in the
browser; Node 24 + Express 5 + `node:sqlite` on the server. The same author's LorChess and
LorConquest (github.com/Lorand77) are the model for conventions and for the account and server code.

## Working with Lorand

- **LorSpeed is a learning project:** his first 3D, real-time game, after LorChess and LorConquest.
  When a new 3D or game concept comes up (quaternions, fixed timestep, raycast suspension,
  instancing, LOD…), explain it briefly in plain words.
- **Simplest setup possible:** the fewest runtimes, tools and dependencies; reuse what is already
  installed. Production is Node 24 + pm2 + Caddy only.
- **Never install system software** (apt, pip, global npm) or probe `sudo` without asking first:
  say what, why, and the command, and let him decide. For project npm packages, ask before adding
  one. The 7-day rule below always applies.
- **Choices come as a table:** the options, scored on a few criteria (1–5), a total, and a
  recommendation. He picks or combines.
- **Visual choices come as pictures, not words:** a few quick questions first, then render 4–6
  variants (Playwright screenshots of the real scene, or HTML mockups) and let him pick and combine,
  usually over one or two rounds. This is how the Tuscany look and the HUD were chosen; do the same
  for the menus (milestone 2) and every new region.
- He tests on real devices (Xbox Series S, M4 MacBook, iPhone, Android phone, iPad); ask him to try
  things there when it matters.

## Read first

- [docs/design.md](docs/design.md): every product and technical decision and why. When a decision
  changes, change it there in the same commit.
- [docs/plan.md](docs/plan.md): the milestones. Work on the current one; tick its "done when" list.
- [docs/look.md](docs/look.md): the visual target. Any change to how the game looks is checked
  against it with a screenshot.
- [TODO.md](TODO.md): later items, numbered for good. Finishing one deletes it in the same commit;
  a new request takes the next free number.

## Rules

- **`src/sim/` never imports rendering, audio, DOM or input code.** It runs unchanged in the browser
  and in Node (tests, tools, the server). Three.js math classes are fine; scene objects are not.
- **Fixed 60 Hz simulation tick**, rendering interpolates between ticks. Random numbers come only
  from the seeded generator, never `Math.random()` in `src/sim/`.
- Habit in `src/sim/`: prefer `+ − × ÷ sqrt` over `Math.sin/cos/exp/pow`. Those differ between
  browsers in the last digit and would break replay checking, which may be switched on later.
- **The input format is the only way into the car**:
  `{ steer: -1..1, throttle: 0..1, brake: 0..1, handbrake: boolean }`. Devices are adapters.
- **Every screen works with a controller alone** (Xbox has no mouse or keyboard). Mouse and
  keyboard work too on PC. Button prompts follow the device used last.
- **Assets:** glTF/GLB only, licence CC0 or CC-BY (credited in `assets/CREDITS.md` in the same
  commit), no real brands or logos, about ≤ 20,000 triangles for a car and ≤ 3,000 for a tree.
- Plain HTML/CSS for UI; no UI framework. TypeScript `strict` and `erasableSyntaxOnly` (no `enum`,
  no `namespace`), so Node runs the same `.ts` files without a build.
- **Packages: never install anything published less than 7 days ago, and never work around that
  rule** (no `--min-release-age=0`, `--before`, `min-release-age-exclude`, env overrides, git/tarball
  installs; for pip no `--uploaded-prior-to`, `--no-binary` or `PIP_*` overrides). npm
  (`min-release-age=7`) and pip (`uploaded-prior-to = P7D`) enforce it. apt packages are exempt.
  Versions are pinned exactly; `package-lock.json` is committed; production installs with `npm ci --ignore-scripts`, never `npm install`.
  **No JavaScript loaded from CDNs at runtime**: the game bundles everything from npm. Ask before adding a dependency. Install scripts are off; if a
  package needs its script, stop and ask. Use `npx` only for tools already in `node_modules`. See
  docs/setup.md.

## Checking your work

- `npm test` (node --test, simulation and server) and `npx tsc --noEmit` before calling anything done.
- Python is only for development tools (`tools/shot.py`). Anything that runs on the production
  server (Daily Stage job, stage generator, later replay checking) is TypeScript: production has
  no Python.
- **Look at it.** For anything visual, take a screenshot (`npm run shot`, made in milestone 0;
  it uses the server's Python Playwright, run with `python3`, not `python3 -I`) and compare it
  with docs/look.md. Headless screenshots use software rendering: they show the look, not the speed.
- **Performance is judged on the Xbox Series S, the M4 MacBook and mid-range phones**, never on
  the gaming PC (too strong). Targets: 60 fps on medium on Series S and MacBook; ≥ 30 fps on low
  on phones.
- The Linux VM's Firefox has no real GPU: use it only to check that things display correctly.

## Commands

Filled in by milestone 0 (`npm run dev`, `npm test`, `npm run shot`, `npm run build`, tools).

## Layout

Created by milestone 0. Intended:

```
src/sim/      car physics, stage data, timing, checkpoints (no rendering)
src/render/   Three.js scene, camera, effects, scenery
src/input/    gamepad, keyboard (later touch, tilt) → the input format
src/audio/    engine and environment sounds
src/ui/       HUD, menus, finish screen (HTML/CSS)
server/       Express, accounts, saves, runs, leaderboards, daily stage
tools/        stage generator, screenshot runner, asset optimiser, (later) AI driver
test/         node --test
assets/       cars, models, textures, sky (see assets/CREDITS.md)
prototype/    the look-test scene and HUD mockup from the planning phase (reference only)
```
