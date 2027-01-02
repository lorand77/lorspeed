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
- **A change of the driving raises `HANDLING`** (`src/sim/handling.ts`), or pages left open could post times from the old car
  or an old stage (its road, land, or anything the car can hit). `test/handling.test.ts` says when; never just update its fingerprint.
- **The input format is the only way into the car**:
  `{ steer: -1..1, throttle: 0..1, brake: 0..1, handbrake: boolean, shift: -1 | 0 | 1 }`. Devices are adapters.
- **Every screen works with a controller alone** (Xbox has no mouse or keyboard). Mouse and
  keyboard work too on PC. Button prompts follow the device used last.
- **Assets:** glTF/GLB only, licence CC0 or CC-BY (credited in `assets/CREDITS.md` in the same
  commit), no real brands or logos, about ≤ 20,000 triangles for a car and ≤ 3,000 for a tree.
- **`public/privacy.html` says what is stored, who sees it, how long it is kept and what the logs hold.**
  Change any of that and the page and its date change in the same commit (`test/legal.test.ts` checks part of it).
- Plain HTML/CSS for UI; no UI framework. TypeScript `strict` and `erasableSyntaxOnly` (no `enum`,
  no `namespace`), so Node runs the same `.ts` files without a build.
- **Packages: never install anything published less than 7 days ago, and never work around that
  rule** (no `--min-release-age=0`, `--before`, `min-release-age-exclude`, env overrides, git/tarball
  installs; for pip no `--uploaded-prior-to`, `--no-binary` or `PIP_*` overrides). npm
  (`min-release-age=7`) and pip (`uploaded-prior-to = P7D`) enforce it. apt packages are exempt.
  Versions are pinned exactly; `package-lock.json` is committed; production installs with `npm ci --ignore-scripts`, never `npm install`.
  **No JavaScript loaded from CDNs at runtime**: the game bundles everything from npm. Ask before adding a dependency. Install scripts are off; if a
  package needs its script, stop and ask. **Don't use `npx` here**: the repo is on a VMware shared
  folder without symlinks, so `node_modules/.bin` is empty (`bin-links=false` in `.npmrc`) and
  `npx tsc` would download an unrelated package instead. Run tools through the npm scripts. In
  this shell the `.bashrc` Socket wrapper isn't loaded: add packages with `socket npm install`.
  See docs/setup.md.

## Checking your work

- `npm test` (node --test, simulation and server) and `npm run typecheck` before calling anything done.
- Python is only for development tools (`tools/shot.py`, `tools/prepare_models.py`, `tools/billboards.py`). Anything that runs on the production
  server (Daily Stage job, stage generator, later replay checking) is TypeScript: production has
  no Python.
- **Look at it.** For anything visual, take a screenshot (`npm run shot`; it uses the server's
  Python Playwright, run with `python3`, not `python3 -I`), read the PNG and compare it with
  docs/look.md. It also prints the page's console errors. Headless screenshots use software rendering: they show the look, not the speed.
- **Performance is judged on the benchmark set** (design.md §7, targets and results in
  docs/benchmarks.md): Xbox Series S (Edge, Low), the old cheap Windows laptop (Brave and Firefox,
  Medium), the old iPhone (Safari, Medium), the M4 MacBook (Safari, High). It runs `?bench=1` at
  the end of every milestone, never after every change, and never on the gaming PC (too strong).
- The Linux VM's Firefox has no real GPU: use it only to check that things display correctly.

## Commands

```sh
npm run dev          # Vite dev server, http://localhost:5173 (/api goes to npm start on 3000;
                     # without it the game runs offline: no accounts, local bests)
npm test             # node --test: test/**/*.test.ts (simulation and server)
npm run typecheck    # tsc --noEmit (TypeScript 7)
npm run shot         # screenshot of / into shots/ (git-ignored); starts Vite if it isn't running
npm run shot -- "/?a=1" --size 1920x1080 --out /tmp/x   # other pages, sizes, folders; full URLs too
npm run models       # web-ready models: assets/source/{cars,models}/*.glb → assets/{cars,models}/
npm run billboards   # draw the billboards' pictures into assets/billboards/ (tools/billboards.py; add a name for one)
npm run stages       # generate the fixed stages into assets/stages/ (tools/stage/stages.ts)
npm run build        # Vite build into dist/; first the version test (test/handling.test.ts), and no build if it fails
npm start            # Express server (serves dist/, /health) on PORT, default 3000; reads .env if there is one
```

Pages tell `shot.py` they are ready by setting `<html data-ready="1">` (or `"error"`).
Assets are imported with `?url` (`import carUrl from '../../assets/cars/x.glb?url'`), so the
build only contains the ones the game uses.

## Layout

Folders not created yet are marked *(later)*.

```
index.html    the page Vite serves and builds; loads src/main.ts
src/main.ts   entry point; reads URL options: none = main menu; ?stage=tuscany-2 drives it
              straight away (test: the test ground; daily: the Daily Stage, needs npm start), ?debug=1 (information line, I toggles
              it); for screenshots ?menu=stages|boards|achievements|profile|car|account|controls|settings|credits|legal|pause, ?demo=20&cam=bonnet
              (drive 20 s instantly before the first frame, the autopilot on stages; &hb=3
              pulls the handbrake after 3 s on the test ground), &eye=x,y,z&at=x,y,z (a fixed
              camera, for looking at scenery); ?bench=1 or ?bench=tuscany-2 (the autopilot
              drives the stage, fps results at the finish: the device benchmark); &ghost=1.5 (with
              demo or bench: race the autopilot's own drive, started 1.5 s earlier); &line=1
              (the racing line; a demo then drives briskly); &dot=1 (the steering dot)
src/game.ts   glue: menus or driving; loads and swaps stages in place, creates sim, views,
              controls, HUD, applies settings, vibration; the frame loop
src/records.ts  personal bests; src/settings.ts  settings (both localStorage for now);
src/achievements.ts  the achievements: names, icons, what each takes (the server and the game use it);
src/championship.ts  the overall leaderboard's points for a place (the server and the game use it);
src/ghosts.ts  which ghost to race: your best or the leaderboard's #1;
src/bench.ts  the benchmark mode's measurements (?bench=1); src/wakeLock.ts  keeps the screen
              awake while driving
diag.html + src/diag.ts  temporary Xbox diagnostics page (/diag.html: device facts, the game
              piece by piece, memory and heavy-frame ladders; results kept in the browser)
src/sim/      car physics, stage data, timing, checkpoints (no rendering):
              tuning.ts (every handling number), car.ts (raycast vehicle + arcade helpers),
              drivetrain.ts (engine, automatic and manual gearbox), world.ts (SimWorld: tick, restart,
              reset), ground.ts (shapes the physics is built from), stage.ts (stage file,
              road queries, terrain heights), stageIndex.ts (summaries for stage select),
              run.ts (countdown, clock, checkpoints, resets), ghost.ts (a drive recorded, as text, played back), driveFeats.ts (what happened in a recorded drive: top speed, slides, for the achievements), autopilot.ts (simple driver
              for tests and demos; a brisk pace for the cut check), racingLine.ts (the fastest way through the bends, and its speeds), gripLimit.ts (the most steering the tyres can use, for the steering dot), scenery.ts (the stage file's scenery: sizes, colliders,
              fields), lands.ts (the kinds of landscape and their sun; a region can have several), buttes.ts (Monument Valley's rocks as shapes),
              fins.ts (Arches' walls, arches and balanced rocks), spires.ts (Bryce Canyon's spires),
              billboards.ts (signs for the other Lor games: designs, LorCraft's opening day, shapes),
              roadside.ts (posts and flags the car knocks over, the banners' solid poles), daily.ts (the Daily Stage's days and ids), testGround.ts (flat ground, ramps, bumps), surfaces.ts
              (asphalt, verge, fields: grip, traction, drag), input.ts (the input format), loop.ts (fixed step), physics.ts, random.ts, handling.ts (the version of the driving)
src/render/   Three.js: looks.ts (each land's sky, light, haze, ground and dust), rocks.ts (Utah's rocks), badlands.ts (Bryce's layered rock and spires), sunMap.ts (the shade of Arches' and Bryce's rocks), desert.ts (its bushes, dry grass, junipers), paints.ts (the car's colours and stripe designs), stripes.ts (draws the stripes in the paint's shader), environment.ts (renderer, sky, sun, Ultra's cascaded shadows), carView.ts (model, wheels,
              interpolation), cameras.ts (chase, bonnet), stageView.ts (terrain, road, posts,
              start/finish), polesView.ts (posts and checkpoint flags, standing or knocked over), sceneryView.ts (trees, vines, grass, houses, walls, rails:
              instanced, in squares, near/far versions), billboardsView.ts (the signs for the other Lor games), bakedShadows.ts (the scenery's shadows
              as shapes on the ground, made while loading), tyreEffects.ts (skid marks, smoke),
              ghostView.ts (the ghost car and its name tag), racingLineView.ts (the racing line's arrows on the road),
              quality.ts (graphics presets: low, medium, high, ultra), switches.ts (?off=… debugging switches),
              groundView.ts (test ground)
src/phone.ts  what a phone needs: touch device or not, full screen, held upright, Home Screen
src/input/    gamepad.ts, keyboard.ts, touch.ts (tilt, slider, pedals on the screen; the sums in
              touchSteering.ts) → controls.ts → the input format
src/audio/    engineSound.ts (pitch follows rpm, mix follows load), worldSound.ts (tyre squeal,
              wind, gravel), music.ts (the songs, streamed), musicLevel.ts (how loud when)
src/net/      account.ts (the player's account, posting runs, leaderboards: talks to /api;
              logged in, guest or offline)
src/ui/       hud.ts (HUD, countdown, finish screen), minimap.ts (the round map), menus.ts (main with the account chip,
              stage select, leaderboards, achievements, player profiles, your car, account, controls, settings, credits, terms & privacy, pause),
              legal.ts (loads the two texts from public/ for the menus), controlsHelp.ts (the
              Controls screen: what every button does, the device drawings), board.ts (the
              leaderboard table), overall.ts (the overall leaderboard), profile.ts (a player's profile: the rally licence), prompts.ts (button prompts), credits.ts, errors.ts (the error
              panel: errors and a lost graphics context shown on screen; short notices), updatePopup.ts ("The game has been updated", huge),
              style.css
server/       Express: app.ts (the app: security headers, /health, /api, the build), index.ts
              (listens), config.ts (every setting from .env), db.ts (node:sqlite: schema and
              statements), log.ts, health.ts, accounts.ts (the owner's account actions),
              auth/ (sign-up and log-in routes, sessions, password hashing, throttles,
              same-origin check, username policy; from LorConquest), runs.ts (posted
              runs, plausibility check, leaderboards), achievements.ts (who earned what, from the stored runs), players.ts (a player's profile), tries.ts (unfinished runs), overall.ts (the overall leaderboard), daily.ts (the Daily Stage: has it made, hands it out)
tools/        shot.py (screenshots), prepare_models.py (shrink models' textures, remove car badges), billboards.py (draws the billboards),
              makeStages.ts + stage/ (stage generator: generate.ts, noise.ts, stages.ts,
              scenery.ts places the scenery, desert.ts Monument Valley's, arches.ts Arches', bryce.ts Bryce Canyon's land and spires, cuts.ts checks that cutting across the grass
              never pays, flatOut.ts finds the bends the racing line needn't turn red for (after a handling change: npm run stages), billboards.ts finds the billboards' places and shares them out among the games); on the server: makeDaily.ts (one day's Daily Stage, started by
              the server), user.ts (accounts by hand),
              backup.ts (a copy of the database); later AI driver
scripts/      backup.sh (the nightly backup to B2, run by cron on the server)
public/       copied into the build as it is: the Home Screen icon and manifest, licences.txt (texts that must come with the game), the Privacy Policy and
              Terms (privacy.html, terms.html, legal.css)
test/         node --test (car.test.ts drives the car headless; stage.test.ts: generator,
              physics terrain, a full run with the autopilot)
assets/       cars, models, textures, billboards, sky, sounds, music, fonts, stages (see assets/CREDITS.md);
              source/: originals that
              a tool turns into the game's copies (never imported)
prototype/    look-test scenes and mockups (reference only); utah/ has the recipes for Arches and Bryce
shots/        screenshots from npm run shot (git-ignored)
```
