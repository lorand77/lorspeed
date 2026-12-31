# LorSpeed: Plan

The milestones in order. Work on the first one that isn't done; when every box of a milestone is
ticked, mark it done here in the same commit. Decisions and reasons are in [design.md](design.md),
the visual target in [look.md](look.md). Items for later are in [../TODO.md](../TODO.md).

**Status: milestones 0 to 4a are done (3 approved 2026-12-25), and 6 (phones, brought forward,
2026-12-26). Now: the rest of milestone 4b (the Daily Stage is built).**

Every milestone ends with: `npm test` and `npm run typecheck` pass; docs updated; screenshots of
anything visual compared with look.md; the benchmark set run on the real devices and its results
added to [benchmarks.md](benchmarks.md).

---

## Milestone 0: Project setup ✅

Goal: an empty but working project that Claude can build, test and *see*.

- [x] On the Ubuntu server (no dev container; Node 24 and Python Playwright are already set up,
      see setup.md): check `node --version`, the npm settings and the Playwright test line.
- [x] `package.json` with exact versions, all at least 7 days old: `three`,
      `@dimforge/rapier3d-compat`, `express`; dev: `typescript`, `vite`. Installed with
      `npm install` (Socket, no install scripts); `package-lock.json` committed.
- [x] `tsconfig.json`: `strict`, `erasableSyntaxOnly`, module settings that work for both Vite
      and Node's type stripping.
- [x] Vite config; `npm run dev` serves a page with a spinning lit cube and the Asti car.
- [x] Server skeleton: `server/` runs with `node server/index.ts`, serves the Vite build, `/health`.
- [x] `npm test` runs `node --test` with one sim test and one server test.
- [x] `tools/shot.py` (Python Playwright, headless Chromium with
      `--use-angle=swiftshader --enable-unsafe-swiftshader`) screenshots pages into a git-ignored
      folder; `npm run shot` runs it with `python3`.
- [x] CLAUDE.md "Commands" and "Layout" filled in; docs/setup.md checked.

Notes: the repo stays on the VMware shared folder, which has no symlinks, so `.npmrc` has
`bin-links=false` and the type check is `npm run typecheck` (not `npx tsc`). Type-only
`@types/three`, `@types/express`, `@types/node` were added. Already there for milestone 1:
`src/sim/random.ts` (seeded numbers) and `TICK_SECONDS` in `src/sim/physics.ts`.

**Done when:** the cube and car render in the browser, the tests pass, and Claude can screenshot the page.

## Milestone 1: A car on flat ground ✅

Goal: driving feels good with a controller.

- [x] Fixed 60 Hz loop in `src/sim/`, rendering interpolates; seeded random numbers.
- [x] The input format and two adapters: **gamepad** (left stick, RT/LT, A, X, Y, B, Menu, View;
      dead zone) and **keyboard** (physical keys, steering smoothing). Last-used device is tracked.
- [x] Rapier raycast vehicle on a flat test ground with some ramps and bumps, tuned arcade-style;
      tuning numbers in one config file. Automatic gearbox.
- [x] Surface grip value per surface (only asphalt used yet).
- [x] Chase camera (high, behind) and bonnet camera; Y / C switches.
- [x] Car asset prepared: textures shrunk and compressed (target a few MB), badges and number plates
      removed, paint colour set from code; a tool script does this so it can be redone.
- [x] Engine sound whose pitch follows RPM.
- [x] Headless sim tests: the car accelerates, brakes, turns, stops; same inputs give the same result.

Notes: the test ground (`src/sim/testGround.ts`) has two jumps, a tabletop, speed bumps, a
washboard and a crest; the tuning was checked headless (no rollovers, handbrake slides recover)
and the user found it good enough on the Xbox controller (USB; the Bluetooth layout on Windows
is non-standard and not supported); fine tuning again on real roads in milestone 2.
`npm run models` (then called `cars`) makes the car's web copy (15.9 → 2.0 MB). Engine sound: option B of three
(recorded loops cross-faded by rpm and load), distant microphone, picked by ear. Keyboard B looks back too.

**Done when:** the user drives on the test ground with the Xbox controller and says it feels good;
keyboard works as a backup.

## Milestone 2: One generated stage, and menus that work with a controller ✅

Goal: a complete run from start to finish.

- [x] `tools/` stage generator: a seed gives a road spline (limits on curve sharpness and slope),
      terrain built around it and flattened under the road, checkpoints; saved as a file.
      Geometry checks reject bad seeds.
- [x] The game loads a stage file: road mesh with edges and lines, terrain heightfield (render and
      physics), start and finish, 4–5 checkpoints.
- [x] Timing: start countdown, stage time, checkpoint splits vs personal best (stored locally
      for now), finish.
- [x] Reset to road (X / Backspace) with a 5-second penalty; pause, restart.
- [x] HUD layout C2 and the finish screen as in look.md.
- [x] Menus (main menu, stage select, settings, pause) fully usable with the controller alone;
      button prompts follow the last device (drawn in CSS like the finish screen mockups, not
      Kenney icons). Mock up the menus first and let the user pick, like the look tests.
- [x] Vibration in Chrome/Edge with a setting; steering sensitivity and dead-zone sliders.

Notes: three stages so far (Val d'Orcia, Crete Senesi, Chianti; `tools/stage/stages.ts`),
2.5 minutes each for the test autopilot (`src/sim/autopilot.ts`, also used by `?demo=`). The
game opens on the main menu; `?stage=<id>` skips the menus and drives that stage, `?stage=test` is
milestone 1's test ground, `?menu=stages` (or settings, credits; pause with a stage) opens a
screen for screenshots. Stages load in place, without reloading the page. The land is plain grass for now (milestone 3 brings
the Tuscan scenery); the finish screen leaves out medals, rank and replay until they exist.

**Done when:** the user can pick a stage, drive it start to finish with the controller, see the
splits and the finish screen, and never needs the mouse.

## Milestone 3: Tuscany scenery, and the phone test ✅

Goal: the stage looks like look.md and runs well on the target devices.

- [x] Sky (Poly Haven HDRI), fog/haze, warm palette, sun and shadows following the car.
- [x] Photo-textured terrain with field patchwork; textured asphalt.
- [x] Scenery placed by the generator, kept off the road and apart: cypresses (avenues and groups),
      olive groves (model), dense dry grass tufts along the road (model, tinted), vineyards,
      code-built Tuscan farmhouses, hill towns as silhouettes, roadside posts, stone walls.
      All instanced.
- [x] Simple colliders for trees and walls near the road.
- [x] Skid marks, tyre smoke; tyre and environment sounds (wind; birds, removed later).
- [x] Graphics presets low / medium / high (Ultra added later).
- [x] Performance: 60 fps on medium on the M4 MacBook; on the Xbox Series S, Low runs stable at
      30–60 fps. (MacBook 60 on Medium and High; Xbox 42 on Low.)
- [x] **Phone test** (about 10 minutes): open the stage on the iPhone and the Android phone on
      low. ≥ 30 fps → milestone 6 goes ahead; otherwise phones get a "best on a computer, with a
      controller" message. (Passed even on Medium: iPhone 56, Android 60; milestone 6 goes ahead.)
- [x] Look check with the user: screenshot vs look.md, adjust. (Approved 2026-12-23.)
- [x] Re-run the Xbox (Edge, Low) and the MacBook (Safari, High, own screen) after the baked
      shadows and High's 440 m trees; add them to benchmarks.md. (2026-12-23: MacBook 60 fps on
      Ultra on both screens; Xbox 40 on Low, slowed by sound updates queuing up while the audio
      had not started, fixed after the run.)

Notes: the generator places the scenery and saves it in the stage file (format 2,
`tools/stage/scenery.ts`, `src/sim/scenery.ts`); the physics gives trunks, walls, rails,
buildings and vine rows simple colliders. Fields are a jittered grid of 64 m cells (crops,
vineyards, olives, meadow), drawn as the terrain's colours. Vineyards and olive groves stay near
the road, hill towns 220–420 m away on high ground. Graphics presets (`src/render/quality.ts`) set
the pixel ratio, shadows and how far the details and grass tufts reach; on Low only the car casts a shadow.
`?bench=1` measures a device: the autopilot drives the stage, the results show at the finish
(driving results of every device: [benchmarks.md](benchmarks.md)).
First device results (car standing at the start, Medium): Windows PC, M4 MacBook and a new cheap
Android 60 fps, an old iPhone 55, a very old Intel MacBook 35, a very old iPad 15; the Xbox shows a
white screen when a stage starts. Cause, measured with `/diag.html`: Edge on the Xbox loses the
graphics context near its memory ceiling (about 350 MB), which Medium reaches; Low runs (about
28 fps). So the Xbox starts on Low, a lost context restarts one preset lower, Low has no smoothed
edges and lighter smoke, and stage shapes free their JavaScript copies. Sounds: tyre squeal from the wheels' slip, wind with speed, gravel noise
off the road, birds (also in the menus; removed 2026-12-24).

**Done when:** the user approves the look on their own screen, and the performance targets are met.
(Approved 2026-12-25.)

## Milestone 4a: Online, with accounts and leaderboards ✅

Goal: the game runs in production at `lorspeed.lorand77.dev` as early as possible, with the
fewest features that make an account worth having. Val d'Orcia (tuscany-1) stands in for the
Daily Stage until 4b (design.md §3).

- [x] Deploy: EC2, pm2, Caddy (already installed from apt). Install with
      `npm ci --ignore-scripts` from the committed lockfile; global tools pinned or under
      `min-release-age=7`. The Vite build runs on the server (decided, see design.md §4):
      `git pull`, `npm ci --ignore-scripts`, `npm run build`, `pm2 restart`. `docs/operations.md`
      written like LorChess's.
- [x] Database (`node:sqlite`): `server/db.ts`. The nightly backup (`tools/backup.ts`,
      `scripts/backup.sh`) was switched on on the server on 2026-12-25.
- [x] Accounts reused from LorConquest (username + password, scrypt, session cookie, throttling,
      username policy); sign-up, log-in and log-out screens that work with a controller alone
      (mockups first). (`server/auth/`, `tools/user.ts`, `src/net/account.ts`, the Account
      screen in `src/ui/menus.ts`; tried on PC and on the Xbox with the controller.)
- [x] Runs posted at the finish (time, splits, device); personal bests come from the server when
      logged in, from the browser otherwise.
- [x] One leaderboard per stage: the top times and your own place, with device icons (mockups
      first).
- [x] Plausibility checks on posted times (time vs stage length, checkpoints in order).
- [x] Guests: one free run a day of the placeholder Daily Stage (Val d'Orcia); the other stages
      say "Sign up to drive"; the finish shows "That would be #N", and signing up posts that time.

**Done when:** on `lorspeed.lorand77.dev`, a new player can do the free run, sign up, post that
time and see it on the leaderboard, on PC and on Xbox.

## Milestone 4b: Daily Stage, ghosts, landing page

Goal: everything else online.

- [x] Daily Stage: generated from the date, changes at midnight UTC; replaces the placeholder,
      with its own leaderboard per day ("That would be #N today"). (The server makes it itself, a
      day early, instead of a nightly cron job: design.md §3 and §4.)
- [x] Ghosts: recorded at 10 Hz, stored with each player's best, play back your best or the #1
      (design.md §3, look.md).
- [ ] Runs also store the input log (for replay checking later).
- [ ] Leaderboards: a filter by device.
- [ ] Saves on the server: settings, paint colour.
- [ ] Landing page: live replay of today's #1 ghost behind it (picture fallback on weak devices),
      public leaderboards, sign-up button.
- [ ] QR sign-up and log-in for Xbox and TV.

**Done when:** a new player can arrive on the landing page, do the free run of the day's
generated stage, sign up, post the time and race a ghost, on PC and on Xbox.

## Milestone 5: First public release

- [ ] 5 fixed Tuscany stages (hand-picked seeds, real place names).
- [ ] Headless AI driver (tools/) at several skill levels: rejects undrivable stages and sets
      gold/silver/bronze times; medal gaps in the checkpoint panel and finish screen.
- [x] Paint colour picker (the Your car screen: 12 colours, kept in the browser).
- [x] Billboards for the other Lor games (five on every stage, the Daily Stage too; LorCraft's take LorCiv's places on 4 January 2027).
- [x] Racing stripes (its second tab: none, twin, wide, offset, in any of the 12 colours).
- [x] Racing line on the road, a setting, off by default.
- [x] Credits page (every CC-BY asset, with links; the licence texts in `public/licences.txt`).
- [x] Steering dot with the grip limit, a setting, off by default.
- [ ] Polish pass with the user on all screens; the benchmark set (design.md §7) plus a quick
      play on the other devices.

**Done when:** the user is happy to share the link: **LorSpeed 1.0**.

## Milestone 6: Phones ✅ (brought forward, before the rest of 4b)

- [x] Touch controls: tilt (default) or a slider, gas, brake and handbrake on the screen; automatic
      gas as a setting.
- [x] iPhone fixes: permission for tilt, "Add to Home Screen" for full screen.
- [x] Landscape layout of the HUD and menus for small screens.
- [x] Device icons for touch and tilt on the leaderboards.
- [x] Tried on the iPhone and the Android phone: tilt works on both (Brave blocks motion sensors by
      default; the game says how to allow them).

Closed 2026-12-26. Lorand doesn't enjoy driving on a phone, so it stays as it is: it works for those
who want it, and the controller stays the main way to play. Automatic gas stays off by default. Not
done: trying the new controls on the iPad, and a Low preset for mid-range phones (both test phones
run Medium).

## Milestone 7 and on: New regions

One region at a time, in the order in design.md §5. For each: a look test
first (renders in a few variants, the user picks), then terrain, scenery, models, 3–5 stages, the
Daily Stage rotation. The Alps bring the hairpin road generator; the Mediterranean coast brings water.

### Utah (brought forward, before the first release)

- [x] Look test: the three places at midday and in golden light (golden picked).
- [x] Monument Valley (`utah-1`).
- [ ] Lorand drives it, also on the Xbox.
- [x] Arches (`utah-2`).
- [x] Bryce Canyon (`utah-3`).
- [x] Utah in the Daily Stage rotation (regions take turns).
