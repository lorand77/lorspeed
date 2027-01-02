# LorSpeed: Design

What LorSpeed is and why it is built the way it is. This is the current state of every decision;
when one changes, change it here in the same commit. The milestones are in [plan.md](plan.md), the
visual target in [look.md](look.md).

Decisions marked *(default)* were proposed and not objected to; the rest were chosen explicitly.

---

## 0. Purpose and name

- **Why:** Lorand's next project after LorChess and LorConquest, to learn 3D real-time game
  development with Claude. Single player on purpose (simpler than multiplayer).
- **Name:** **LorSpeed** in the game, page titles and docs. Repo and web address all lowercase:
  `lorand77/lorspeed`, `lorspeed.lorand77.dev`. (Chosen from ~25 "Lor…" names; LorTurbo and
  LorNitro were the runners-up.)

## 1. The game

- **Genre:** single-player arcade rally. **Point-to-point stages against the clock**: no laps, no AI
  cars on the road. You race the clock, your own ghost and the leaderboard.
- **Stages** are generated from a seed: a road through a landscape of a real region. About
  **2–3 minutes** each (2–4 km), with **4–5 checkpoints** *(default)*.
  Monument Valley is longer on purpose: 5 km, a little over 3 minutes *(kept 2026-12-28, over
  shortening it to 3.7 km)*.
- **Road surface: asphalt first.** Gravel (and snow) come later as extra surfaces. The physics has a
  grip value per surface from the start, so they can be added without rework.
- **Arcade handling:** forgiving slides, extra downforce, help when steering into a slide. All
  tuning numbers live in one config file.
- **Stability control while braking** (2026-12-26): braking moves the weight to the front wheels, so
  in a bend the light rear slid out and the car often spun. Now, while braking, a car that turns
  faster than the steering asks is held back. Off without the brake and with the handbrake, so
  power slides and handbrake turns stay. *(Rejected: less braking while steering, which still spun;
  less front grip or more rear grip while braking, which still slid far; moving the brakes to the
  front, which made no difference.)*
- **A calmer car** (2026-12-31), after players slid out "at random": with a little steering under
  braking the car turned three to five times as far as asked, and letting go of the gas in a fast
  bend swung the tail out by up to 34°. Stability control is now much firmer (strength 3 → 16) and
  the rear tyres grip as much as the front (1.2 → 1.3): 100 km/h, full brake, 10% steering turns
  the car 29° instead of 77°, and the tail stays within 6°. The handbrake number went down in step,
  so handbrake turns are as before. A test driver's best laps are 0.1–0.5 s faster at a clean pace
  and 0.5–1.7 s when it pushes 8% harder; old times stay on the leaderboards.
- **A bit livelier again** (2027-01-01, chosen over only one of the two, a Normal/Expert setting, medal times first, and a
  faster car): the calmer car was almost too easy. Halfway back: rear grip 1.3 → 1.25, stability control 16 → 8. Letting
  go of the gas in a fast bend moves the tail by up to 18° (6° before, 31° with the first handling). It builds up over a
  second or two and comes back by itself; a touch of brake or gas catches it at once. Under full braking from 100 km/h, 10% steering
  turns the car 34° (29° before, 77° at first), from 140 km/h 72° (51° before). Handbrake turns are exactly as they were.
  Smooth test drivers lap as fast as before; clumsy ones leave the road in 6 of 42 laps instead of 3. The roads didn't
  change, so old times stay. *(Rejected: letting the tail out a few degrees before stability control steps in, which turned the car 2.5 to
  3.4 times too far with light steering, the old "random" slides.)*
- **A looser tail** (2027-01-01, the same day): still a little too easy, so rear grip 1.25 → 1.23, like a rally car's set-up
  (a normal road car's front slides first). Letting go of the gas in a fast bend moves the tail by up to 25° (18° before),
  and a second of half brake still catches it (4° left). Braking with a little steering and handbrake turns are practically as before.
  Of about 780 mistakes made on purpose on the six stages, a test driver lost the car in 1%, as before: livelier, not
  more punishing. The roads didn't change, so old times stay. *(Rejected: half the help when steering into a slide
  (0.6 → 0.3): 3% lost instead of 1%, so hardly harder, but full braking from 100 km/h with 10% steering turned the
  car 49° instead of 34°; firmer stability control against that would make braking easier again.)*
- **Gearbox: automatic (default) or manual**, in Settings (manual chosen 2026-12-25). Manual is
  purely manual: RB / E up, LB / Q down, no help with a wrong gear; reverse stays the brake at a
  standstill. It counts from the next start, so a run is wholly one or the other. *(Rejected: a
  manual that shifts down by itself, an automatic with override, a clutch.)* Good shifting beats
  the automatic by about 1 s on a 90 s stage (measured with the autopilot); the automatic stays as
  it is.
- **Leaving the road is allowed;** tree trunks, buildings, walls, rails, vine rows and the start and
  finish banners' poles are solid. **Reset to road** costs a 5-second
  penalty and puts the car back where it left the road. **No damage** at first *(default)*.
- **Roadside posts and checkpoint flags are knocked over** *(chosen 2026-12-27, over fixed solid
  posts, knocking them over at no cost, loose physics objects, and posts that bend and spring back;
  until then the car went through them)*: each costs 2.5 km/h, with a knock and a short vibration,
  and stays down until the next start.
- **Cutting across the fields never pays** *(chosen 2026-12-24, over walls along the road, time
  penalties, and putting the car back on the road automatically, which makes it jump)*. Two zones
  off the asphalt: a **verge** of dry grass 3 m wide, which costs some speed (two wheels on it
  for two seconds at 100 km/h: about −20 km/h), and the **fields** beyond, where the car tops out
  at about 22 km/h, slows hard when it arrives fast (the wheels spin, holding the throttle
  doesn't help), and is pulled towards the grass when only one side is in it, often into a spin.
  Back on the road the tyres are dirty: up to a quarter less grip for about a second. Rumble,
  a light jiggle of the car and the view, clods of earth and dust from the wheels. Checked with
  the real car on every stage (§4, Runs).
- **Daily Stage:** one generated stage per day for everyone, seeded from the date, changing at
  midnight UTC. **The released regions take turns day by day, and a region's lands take turns within it**
  (chosen 2026-12-29): Tuscany, Monument Valley, Tuscany, Arches, Tuscany, Bryce Canyon. *(Not chosen: the four
  lands in turn, three days in four in Utah; fixed weekdays; drawn from the date.)*
- **Stage names:** real place names, e.g. Tuscany: Val d'Orcia, Crete Senesi, Chianti, Montalcino *(default)*.
- **Car:** one fictional car at first, the **Asti Stradale '89** (see §6). The player picks the paint
  colour from **12 fixed colours** (`src/render/paints.ts`) on the **Your car** screen (chosen 2026-12-27);
  it is kept in the browser with the settings until those move to the account. Ghosts keep their own look.
  *(Not chosen: a row in Settings, where the car is dimmed; colours in the main menu itself; sliders for
  any colour.)* **Racing stripes** (chosen 2026-12-28 from six designs): none, twin, wide or offset, in
  any of the 12 colours; the one that goes best with the paint is marked as recommended, and is used (and
  follows the paint) until the player picks another. The car's shader calculates them
  (`src/render/stripes.ts`). *(Not chosen: a picture painted for the car's texture; strips of geometry
  laid over the body.)* Numbers and two-tone paint later.
- **Sound:** engine (pitch follows RPM), tyres and wind. Engine *(chosen by ear in
  milestone 1, over a synthesised engine and a single pitched loop)*: six real loops of a
  4-cylinder on a dynamometer (on and off throttle at ~1000, 2500 and 6300 rpm, distant
  microphone, CC0); the two nearest the rpm play, pitched to it, and cross-fade; on/off throttle
  cross-fade with the engine load. Tyres *(milestone 3)*: a recorded squeal loop that grows and
  rises in pitch with the wheels' slip, and a soft gravel noise off the road; wind is filtered
  noise that opens up with speed. Birdsong was tried and removed (2026-12-24): the user doesn't
  want it.
- **Music** (chosen 2026-12-24 by ear from ten tracks; until then none was planned): five metal
  songs in turn, a new one for each drive. Loud at the countdown and the first 4 s, quiet on the
  road (about 10 dB under the engine, so the tyres can be heard), rising over the last 200 m, loud
  at the finish, medium in the menus. Its own volume in Settings (70 %; 0 turns it off). Rejected:
  only in the menus, one song everywhere, a playlist at one level. Streamed, not unpacked: a song
  would take about 60 MB of memory, too much for the Xbox.
- **Language** English; **units** km/h and metres *(default)*.
- **Free, no ads from other companies.** The only signs are for the other Lor games:
- **Billboards** (chosen 2026-12-29 from pictures): old, worn signs for LorChess, LorConquest, LorCiv and LorCraft.
  Sixteen designs, each a joke or a poster with the game's name, no web address (docs/look.md). **Five of 20 × 10 m on
  every stage**, the Daily Stage included. Each is on the outside of a bend, in line with the straight before it and
  square to it, at least 6 m from the asphalt: it comes straight at the driver and grows instead of sliding past. A car
  fits under it. They count nothing and link to nothing; the Privacy Policy says so.
  - **The games share them equally:** ten boards each on the fixed stages for LorChess, LorConquest and LorCiv; on the
    Daily Stages they take turns from board to board, and no design comes two days running.
  - **On 4 January 2027, 00:00 UTC, when LorCraft opens, it takes all of LorCiv's places** (`LORCRAFT_FROM` in
    `src/sim/billboards.ts`; the stage file holds both designs), among them the first board on every fixed stage. From
    then on LorCiv has no sign.
  - Rejected: small signs of 6 × 3 m beside the road, two on a stage (at speed readable for only about 0.4 s); places
    chosen by reading time alone (boards that swing across the view between two bends); LorCraft's as extra boards, or
    all five for an opening week; objects from the games in the landscape.

### First public release

5 fixed stages (Tuscany), the Daily Stage, time trial against ghosts, leaderboards, saves.
Career, weather, co-driver calls, more regions and medals beyond the first set come in updates.

## 2. Platforms and inputs

- **A web game.** It runs in Chromium browsers (Chrome, Edge, Brave), Safari and Firefox on
  Windows, macOS and Linux; on **Xbox** in Edge; on Steam Deck. **Phones (iPhone and Android) and
  iPad** since milestone 6 (the phone test in milestone 3 passed). The same code serves iPhone
  and Android, with small iPhone fixes (tilt permission, no full screen on iPhone).
- PlayStation and Switch have no usable browser, so they are out.

### Inputs

| Input | Role |
|---|---|
| **Gamepad** (Xbox layout) | **Main input.** Handling is tuned with it. On Xbox and Steam Deck it is the only input. |
| **Keyboard** | Backup on PC, with **steering smoothing** (steering builds up over time, less lock at speed). Keys read by **physical position** (`KeyboardEvent.code`), so QWERTZ/AZERTY work. |
| **Phone or tablet: tilt, or a slider on the screen** | Tilt is the default, the slider (left thumb) the alternative; gas, brake and handbrake are buttons on the screen, automatic gas a setting. See "Driving on a phone" below. |
| Controller paired with a phone | Free with the gamepad code. |
| Mouse steering, virtual stick | Not planned. Mouse is for menus only. |
| Racing wheel | Not supported. Tried on an Xbox in Edge with a Logitech G920 (30 December 2026): Edge itself reacted to the wheel's View button, but the game never saw the wheel, and we couldn't get Edge to switch to game controls with it. On a PC it should work, later, with a setup screen (TODO 17); no force feedback. |

**Controller layout:** left stick steer · RT gas · LT brake · A handbrake · X reset to road ·
Y change camera · B look back · RB / LB gears up / down (manual gearbox) · Menu pause · View restart. Vibration on in Chrome/Edge with a
setting (a light buzz with wheels on the grass, a thump on landing after a jump, a tap at each
checkpoint, a longer one at the finish); steering sensitivity (1–10: how much the car steers for
small stick movements, full lock unchanged) and dead-zone sliders. Settings are kept in the
browser until milestone 4b saves them with the account.

**Keyboard layout:** WASD and arrows · Space handbrake · Backspace reset to road · C camera ·
B look back · E / Q gears up / down (manual gearbox) · Esc pause · R restart.

**Driving on a phone** (milestone 6; layouts B and D picked 2026-12-26 from five pictures; rejected:
arrows for steering, which only steer fully or not at all):

- **Tilt:** the angle between the picture's left-right line and the horizon, so it doesn't matter how
  far the phone leans back. Full lock at 25° (sensitivity 5; 37° at 1, 10° at 10), the first 1.5° are
  straight. **Slider:** the thumb's place on it is the steering, with the stick's curve.
- A thumb can slide from gas to brake without lifting. Automatic gas: full, except while braking.
- Tilt needs `https`; iPhones (and newer Chromium) also ask the player, which a page may do only
  straight after a tap: at Drive. Refused, or no readings: the slider steers, with a notice, and
  Settings › Steer by says how to allow it. **Brave on Android blocks motion sensors by default**
  (against tracking; probably why tilt did nothing on the Android phone, 2026-12-26); a page can't change that.
- **Always the automatic gearbox:** no room for gear buttons. The camera is changed in the pause menu.
- **Sideways only:** held upright, the game asks to turn the phone and pauses. On Android it goes full
  screen and sideways by itself when a stage starts; leaving the full screen (the back gesture) or
  putting the phone away pauses. iPhones allow that only from the Home Screen: a hint in the main
  menu says how (`public/manifest.webmanifest`, the icons). iPads stay in the browser, where a swipe
  down would end the full screen.
- In the menus a tap on a stage shows it; Drive and Back are buttons. Settings lists only what the
  device has (no dead zone or gearbox without a controller).

**Rules:** every screen is fully usable with a controller alone; prompts show the buttons of the
device used last; typing is kept to a minimum (on Xbox typing means an on-screen keyboard).

**Menus** (look.md): main menu and pause as a sidebar, stage select as a list with a large road
map, all over the live scene (the car at the start line, the camera circling it). Stick or d-pad
moves (held: repeats), A / Enter selects, B / Esc goes back; the mouse hovers and clicks. Button
prompts are drawn in CSS (coloured circles for A B X Y, key caps), as in the HUD mockups, instead
of Kenney's Input Prompts icons: they match the approved pictures and need no asset.

**Controls screen** (main and pause menu): what every driving button does, a tab per device (Touch only
where there is a touch screen). Its texts are in `src/ui/controlsHelp.ts`: a changed button is changed
there too. The I key (information line) is left out: it is for development.

**Later (not planned yet):** a controls-mapping screen, driving assists, phone-as-steering-wheel.

### Cameras

**High chase camera behind the car** (default) and a **bonnet camera**, switched with Y / C.

## 3. Accounts, guests and leaderboards

- **An account is needed for everything, except one free run:** a visitor can drive **today's
  Daily Stage once**. At the finish: "That would be **#37 of 412** today. Sign up to post it." Signing
  up posts that time. (Clearing cookies for another free run is harmless.)
- **The Daily Stage** (milestone 4b, 2026-12-25): id `daily-2026-12-25`, name and seed from the
  date (`tools/stage/stages.ts`: real places in turn, a list for each land; the main menu shows the region too), same generator and cut check as the
  fixed stages. It is the main menu's first item and the first card in stage select and
  Leaderboards. Its board takes times on its day and for **one hour after midnight UTC**, for runs
  under way and guests signing up; after that a new day has a new board. Old boards stay in the
  database, but no screen shows them yet. The seeds are public (the repo is), so tomorrow's stage
  could be made early by someone who tries; accepted. Until the server has made its first stage, a
  guest's free run is on Val d'Orcia, the placeholder of milestone 4a.
- **Landing page:** the real game engine replays **today's #1 ghost on the Daily Stage** in the
  background (a static picture on weak devices), with the **public, read-only leaderboards** and one
  button: sign up. Nothing to record or edit when the game changes.
- **Sign-up:** username and password only, no email, as in LorChess and LorConquest. Reuse their
  account code (scrypt, session cookie, throttling, username policy): ported from LorConquest to
  TypeScript in `server/auth/`, no new packages. A log-in lasts a year. Usernames are 3–20
  letters, digits or underscores, unique whatever their case; nothing with "lor", nothing that
  passes for staff or a game label (guest, ghost, you…), no profanity. A forgotten password is
  reset by the owner (`tools/user.ts`), as there is no email. Every page is served with a
  content security policy: scripts only from the site's own files (and WebAssembly, for the
  physics), so a script slipped in somewhere can't run.
- **Xbox / TV:** a **QR code** opens sign-up or log-in on the phone; the console is then logged in.
  Players stay logged in.
- "Sign in with Google/Microsoft": maybe later, as an extra.
- Considered for guests: free play with an account only for leaderboards (more players try it, fewer
  sign up), the first stage free without limit, a gentle sign-up prompt after 3 runs, a time limit,
  and account-for-everything (simplest, but most visitors would leave before driving). "One free
  Daily Stage run" won as the closest to "account for everything" that still lets people try it.
- **Leaderboards:** one per stage and one per Daily Stage. Each time shows a **device icon**
  (controller, keyboard, phone tilt, phone touch), later with a filter, and whether the gearbox was
  **automatic or manual**. One board, not split by device or gearbox.
  A player's place on a board is their best time; equal times share a rank.
- **Where accounts show in the game (milestone 4a, chosen from mockups 2026-12-23,
  `prototype/accounts/`; pictures in look.md):** an account chip at the top of the main menu's
  sidebar; one Account screen with Log in | Sign up tabs and what an account gives beside the
  form; each stage's top 8 in stage select; a Leaderboards item in the main menu (stages on the
  left, the top 10 on the right); and the finish screen's place with the rows around it.
  Without the server (a static copy of the game, or no connection at the start) the game works
  as before accounts: every stage open, bests kept in the browser. A run that couldn't be posted
  for lack of a connection is kept and posted at the next start.
- **Terms and privacy (2026-12-27):** two plain pages, `public/terms.html` and `public/privacy.html`,
  readable without an account, with the structure of LorChess's and LorConquest's. The game's Terms &
  Privacy screen shows the same files, so each text exists once and the Xbox can read them with the
  controller; two small links at the bottom of the main menu and the line under the Sign up button
  open it. Signing up agrees to them; that isn't recorded. The policy states facts the code and
  the server's setup decide: what the database holds, log-ins of a year, addresses in memory for 15
  minutes and logged only when an attempt is refused, logs kept 14 days, backups 90, and that the
  leaderboards and the #1 ghost are public. `test/legal.test.ts` checks what it can.
  *(Not chosen: only pages, awkward on the Xbox; only a screen, not readable outside the game.)*
- **Checking times:** at first the server checks **plausibility** (time vs stage length,
  checkpoints in order, top speed). Each run also stores its **input log**, so full **replay
  checking** (the server replays the run headless) can be switched on if cheating appears.
- **Only times driven with the current car count** (2027-01-01): a page left open for days (an Xbox in standby) keeps the
  car it was loaded with. The driving has a version number (`src/sim/handling.ts`), raised only when the driving changes,
  and every time is posted with the one it was driven with. The server refuses any other, and times with none (pages from
  before this). At every start the game asks the server for its version; if it differs, the page loads itself again, back
  to stage select, never during a run. Both are said in a pop-up over the whole screen, in huge letters: after a run
  that didn't count it offers Reload now or Close, before a run it reloads by itself after 2.5 s. `test/handling.test.ts`
  fails if the driving or a fixed stage (road, land, anything solid) changed and the number didn't; every build runs it first, so a forgotten number stops
  the deploy. Times
  already on the leaderboards stay. *(Rejected: only refusing, which costs players their runs; only reloading, which
  pages already open can't do; a leaderboard per version, kept in mind for a change that makes the car clearly
  faster or slower; driving every run again on the server.)*
- **Achievements (chosen 2027-01-01):** 22, in seven kinds: Daily Stage, clean driving, milestones, places, leaderboards,
  style and three secret ones. `src/achievements.ts` lists them; four have steps (bronze, silver, gold). They need an
  account; pictures in look.md.
  - **The server decides** (`server/achievements.ts`), from the runs it keeps and, for style, from the recorded drive
    (`src/sim/driveFeats.ts`: top speed, slides, wheels off the asphalt); the page claims nothing. After every posted run it goes
    through the player's runs again.
  - **Runs from before count too**, with their own dates: gone through once at the first start (raise `AWARDS_VERSION` when
    the list gains something old runs could have earned). Style then only from the bests, whose drives are kept.
  - Nothing earned is ever taken away. **No minimum number of drivers** for the leaderboard ones: there are too few
    players for one, so the first on a stage gets Top Ten, Podium and King of the Hill at once. Giant Slayer needs somebody to beat.
  - Flat Out (200 km/h) and Sideways (30° for 1.5 s) were set by trying them with the real car.
  - For the manual gearbox: Man Over Machine, beating your own automatic best. *(Not chosen: 5, 25 and 100 manual runs.)*
- **Unfinished runs (chosen 2027-01-02):** who started a stage but never finished it stands under its leaderboard, "Did not
  finish", the furthest first, so newcomers can be seen and their profiles opened.
  - The game tells the server at "go", and how far the run got when it is restarted, quit, or the page is put away or closed
    (`server/tries.ts`). If that last message never comes (a crash, an empty battery) the player shows as "started".
  - Kept: one row per player and stage, with the furthest try and the sums, not every try. They count for time and distance
    driven and for Long Way Round; all other achievements need finished runs.
  - Distance is how far along the road, never past a checkpoint that was missed. The server believes no more time than has
    passed since the start, and no more distance than the car can drive in it.
  - *(Not chosen: telling only at the start, or at every checkpoint; a switch Finished / Everyone; one line "3 more tried it".)*
- **Overall leaderboard (chosen 2027-01-02):** the first card in Leaderboards: points for the place on each fixed stage, 25, 18, 15,
  12, 10, 8, 6, 4, 2, 1, and 1 for finishing further down (`src/championship.ts`, `server/overall.ts`). Every registered player is
  listed; those without points come last, the newest first. Daily Stages give none: who joins late could never catch up.
  *(Not chosen: total time, closeness to the record, achievements, distance, several with a switch.)*
- **Player profiles (chosen 2027-01-02):** the totals (time and distance driven, runs, stages, Daily Stages, first and top 3
  places), the achievements with a link to all of them, the best time and place on each stage, and the viewer's own times
  beside them. A name on a leaderboard opens one; your own is **Profile in the main menu**, in the place Achievements had (they are
  one press further, and the menu stays at eight items); your name above it opens the account. A guest sees a blank licence and Sign up.
  `server/players.ts`; the picture is in look.md.
  - **Anyone who sees the leaderboards sees profiles**, guests too (without the comparison).
  - **No dates but the month of joining**, so nobody can read off when somebody plays. Secret achievements the viewer hasn't
    earned are only counted.
  - Time and distance are of unfinished runs too, without the 5 s added per reset.
  - *(Not chosen: only totals and achievements; also favourite stage, device and gearbox, and recent runs.)*
- **Ghosts** are recorded as the car's **position and rotation 10 times a second** (about 12 KB for
  a 90 s run, `src/sim/ghost.ts`). They play back the same in every browser, and old ones stay right
  when the handling changes. *(Rejected: driving the recorded inputs again: a second simulation to
  run, and every change of the handling would break the old ghosts.)*
  - **Whose (chosen 2026-12-26):** Settings › Ghost: **your best** (default; the #1 while you have
    none), **the #1**, or off. One at a time. *(Not chosen: any driver from the leaderboard, several
    at once.)* Best times from before that day have no ghost; the #1 is then the fastest that has one.
  - Only each player's best on a stage keeps its ghost, with the best in the database; without an
    account it stays in the browser. Runs over 5 minutes have none.
  - It goes by the stage clock: a reset costs 5 s there too, so the ghost gains 5 s when you reset,
    and waits 5 s where its driver did.
  - The server checks that a ghost is as long as the time and passes each checkpoint at its split;
    one that doesn't is left out, and the time still counts.
- **Racing line (chosen 2026-12-31):** Settings › Racing line, on or **off** (default). Everyone may use it, on the same leaderboard: anyone can switch it on.
  - Worked out in the browser while a stage loads (`src/sim/racingLine.ts`, 0.1–0.2 s on the Linux VM), so the Daily
    Stage has one: the path that bends least within the asphalt,
    then the speed each point allows at the good driver's pace (`BRISK`). Tried with the real car on
    the six stages: 1.1 to 8.3 s quicker than the same driver down the middle.
  - The colour is live: green where the car's speed now is fine, red where it is too fast to still make
    the bends. It shows all along the stage. *(Tried the same day and dropped: only in and before
    bends, and a "braking only" setting with just the red arrows.)*
  - **No red where the car goes flat out** (2026-12-31). The sums reckon with 1 g everywhere; the car
    has more, most of all at speed, so fast, gentle bends turned red for nothing: in Monument Valley 6
    of 10 red places, on all six stages 24 of 64. Now the last step of making a stage is a test drive
    (`tools/stage/flatOut.ts`): the real car takes each red place at full throttle, steered in seven
    ways; if at least five stay on the road, and the bends after it still work, the stage file says so
    (`flatOut`) and the line stays green there up to the speed tried. Left over: 3 on six stages, all
    close calls, none in Monument Valley. Following the line is 0.8 to 5.4 s quicker, with as many of
    the seven staying on the road as before. Daily Stages made before have none and stay as they were.
    When the handling changes, `npm run stages` again. *(Rejected: more grip in the sums, 1.2 g or 1.1 g
    plus downforce: 4 of the 6 false reds stayed, and the bends that need braking got too fast.)*
  - Not in the benchmark. *(Not chosen: all of it worked out by the stage generator and stored; the #1's drive, which a new
    stage doesn't have; an AI driver that practises, perhaps with the medal times.)*
- **Steering dot (2026-12-31):** Settings › Steering dot, on or **off** (default), for players who steer too much
  and can't see it: at 100 km/h the tyres use at most about a quarter of the steering, on a phone
  7° of tilt. The dot shows the steering, and a green zone that shrinks with speed shows that limit (`src/sim/gripLimit.ts`: speed, downforce and the ground's
  grip; measured with the real car, where braking hardly changes it). Not in the benchmark.
  **Red only while braking:** too much steering doesn't slide the car. On the gas it changes
  almost nothing (100 km/h for 3 s: 75° turned at the limit, 71° at full lock), but on the brakes it takes their grip
  (1.5 s of full braking from 100 km/h: down to 53 km/h at half the limit, 67 at the limit, 80 at twice the limit).

## 4. Technology

| Part | Choice |
|---|---|
| Language | **TypeScript**, `strict`, `erasableSyntaxOnly` |
| Build / dev server | **Vite** |
| 3D | **Three.js**, WebGL2 renderer (not WebGPU: WebGL2 works on every target incl. Xbox Edge) |
| Effects | Three.js built-in post-processing, only if needed; none at first |
| Physics | **Rapier** (`@dimforge/rapier3d-compat`, WASM): raycast vehicle controller, heightfield terrain, simple colliders for trees near the road |
| Roads | Splines (`CatmullRomCurve3`) → road mesh, edges, lines, checkpoints |
| Audio | Web Audio directly (a few nodes; no helpers needed) |
| UI | Plain HTML/CSS over the canvas; fonts (Barlow Semi Condensed, Inter) self-hosted as files in `assets/fonts/`, not loaded from Google at runtime |
| Models | glTF/GLB |
| Server | **Node 24** (runs the `.ts` files directly), **Express 5**, **`node:sqlite`**, plain REST (no Socket.IO: single player) |
| Tests | `node --test`, `tsc --noEmit`, screenshots with the server's **Python Playwright** (so Claude can see the result) |
| Development | In an Ubuntu VM with Node 24, set up as in [lorvm](https://github.com/lorand77/lorvm); npm only installs versions ≥ 7 days old, through Socket, without install scripts (see setup.md). The repo stays on the VMware shared folder (`~/shares`), which has no symlinks: `bin-links=false`, tools run through npm scripts, no `npx` (chosen over moving it to the VM's own disk, which would be faster) |
| Hosting | EC2 + pm2 + Caddy (HTTPS), on the same machine as LorChess, LorCiv and LorConquest, port 3003; `lorspeed.lorand77.dev`. 2 GB of memory for all four, with a swap file as the safety net (setup.md). Caddy does HTTPS and passes requests to Express, which serves `dist/` and the API |
| Deploying | **The build runs on the production server**: `git pull`, `npm ci --ignore-scripts`, `npm run build`, `pm2 restart`. `dist/` stays out of git (each build would add 20+ MB to the history); building on the dev VM and copying was the alternative (leaner server, but the copy can drift from git) |

Runtime dependencies: `three`, `@dimforge/rapier3d-compat`, `express`.
Dev dependencies: `typescript`, `vite`, and the type-only `@types/three`, `@types/express`,
`@types/node` (Three.js and Express ship no types; without them `strict` can't check that code).
Versions pinned exactly, all at least 7 days old.
Playwright is not an npm dependency: the server's Python Playwright is used.

**Considered and not chosen:** Unity and Unreal (editor-centred, binary scenes, poor fit for
AI-assisted work); Godot (good, but leaves Node and shared code); Babylon.js (heavier, fewer
examples); the `postprocessing` library (Three.js has enough built in); generating stages in the
browser (the server and tools generate them; see below); Socket.IO (no multiplayer).

### Simulation and stages

- `src/sim/` holds the car, the stage data, timing and checkpoints; it never touches rendering.
- A **fixed 60 Hz tick**; rendering interpolates. Seeded random numbers only.
- **Stages are generated by a tool script** (`tools/`), road first (a spline with limits on curve
  sharpness and slope), then terrain around it, flattened under the road, and saved as files the
  browser downloads. The Daily Stage is generated on the server: the
  app itself (`server/daily.ts`) checks every 5 minutes that today's and tomorrow's files exist
  (`data/daily/`, kept 7 days) and has a missing one made by `tools/makeDaily.ts`, in a process of
  its own at low priority (15–30 s here, 10–20 s more since it finds the bends that go flat out, probably about twice that on the server, and about 210 MB: Node's memory limits, and the
  physics compiled quickly instead of optimised, down from 450 MB; 26 days in Tuscany tried, all good, at most one seed
  skipped; Utah much the same: 5–8 days per land, at most three skipped, 13–26 s and up to 241 MB). Chosen over a cron job: nothing to set up, a stage is ready a day early, and a server
  that was down catches up. The browser never generates, so
  generation has no cross-browser accuracy constraints.
- **Generator** (`tools/stage/generate.ts`, `npm run stages`): the road from above is straights
  and curves (radius ≥ 35 m), each eased in and out, never more than 80° from the stage's main
  direction and never within 70 m of an earlier part of itself; 2.8–3.4 km. Its height follows
  the hills, smoothed, slope ≤ 9 %, crests no sharper than a 120 m radius, flat start and finish
  areas. The terrain (a 4 m grid, 500 m beyond the road, levelling off at its edges) is cut and
  filled under the road: flat 6 m either side, then a 1:3 slope back to the hills. A seed that
  fails a check is skipped (the next one is tried) and the stage records the seed used. The
  fixed stages and their seeds are in `tools/stage/stages.ts`; a test checks the files match.
  These are Tuscany's numbers; each land has its own (`LANDS` in the generator): Monument Valley's road is about
  5 km, straighter, with a 5 m grid; Arches' 3.1–3.5 km, bends from 48 m; Bryce
  Canyon's 3.0–3.4 km, bends from 42 m, its land shaped round the road instead of the road cut into hills.
- **Stage file** (`assets/stages/<id>.json`, `src/sim/stage.ts`): the road centre line (a point
  every 2 m), width 7.2 m, start line, 4 checkpoints and the finish as distances along the road,
  the terrain heights (16-bit, centimetres, base64) and *(format 2)* the scenery: 1.1–1.6 MB,
  ~0.7–0.9 MB compressed. The
  physics uses a Rapier heightfield for the terrain and a triangle mesh for the road (5 cm
  above the terrain); the renderer draws the same data.
- **Billboards** (`tools/stage/billboards.ts`, in the stage file as `billboards`): placed last, after the cut check,
  so they never change which seed is taken. For every straight the tool finds the free, fairly flat place where a board
  comes towards a brisk driver longest (`comingTime`: unbroken, within 7° of where the car points, its front to the
  driver, hardly hidden, the last 180 m counting double), then takes the best five at least 300 m apart (less if
  a stage has too few places). Monument Valley's were approved by driving and are fixed by hand. The board, its posts and
  braces are solid. A stage loads only its own pictures (30–60 kB each); a board takes two draw calls, all the wood one.
- **Scenery** (`tools/stage/scenery.ts`, placed by the generator, saved in the stage file as
  flat number lists, `src/sim/scenery.ts`): the land is a jittered grid of 64 m fields (crops in
  six colours, meadow, vineyards, olive groves; vineyards and olives only within ~250 m of the
  road), 1–2 hill towns on high ground 220–420 m away, farms (house, barn, sometimes a tower and
  a cypress avenue from the road), cypress groups and lines along the road, lone olives, guard
  rails where the land drops more than 2.2 m beside the road, and stone walls elsewhere. A
  spatial hash keeps everything apart and off the road. Saving it in the file means the
  renderer and the physics see exactly the same things and the browser does no placing.
  Colliders are simple: a cylinder per trunk, a box per building, wall, rail or vine-row piece;
  olive crowns and grass have none. The banners' poles are cylinders too; the posts and flags aren't
  in the physics world: each tick the car's body is checked against those still standing
  (`src/sim/roadside.ts`), and their flight is only drawn (`src/render/polesView.ts`). Only those within 100–150 m of the car are in the physics
  world (squares of 50 m, `src/sim/world.ts`): Rapier spends time on every collider at every
  step, even still ones, and a stage's ~7,000 made each step ten times dearer (most of each
  frame on the Xbox). Runs come out identical to the tick.
- **Runs** (`src/sim/run.ts`): 3-second countdown (the car is held), the clock in ticks, a
  checkpoint counts when the car passes its distance within 25 m of the road; the crossing
  moment is interpolated within the tick. Reset to road: back on the centre line where the car
  was last on the road (not level with where it is now: that would let a reset skip road),
  facing along the road, +5 s. Off-road numbers: `src/sim/surfaces.ts`.
- **The cut check** (`tools/stage/cuts.ts`, run by the stage tool and `test/cuts.test.ts`): the
  autopilot drives the stage at a good driver's pace (bends at 1 g, on the centre line); a simple
  model of the car on soft ground picks the ten most tempting straight cuts that reach 8 m into
  the fields; the real car drives each at full throttle and on down the road. 200 m later it
  may not be more than 0.25 s ahead. Running along the verge through a fast, gentle bend comes
  out about even (a racing line on the asphalt is worth as much); real cuts lose 0.5 s to over a
  minute, often in a spin. A stage that fails is skipped, like any failed check; the Daily
  Stage job does the same. The model alone isn't enough: it ranks cuts well but misjudges
  them both ways by up to half a second, and a spin decides many. Personal bests (time and splits) in the browser's
  localStorage until accounts exist (milestone 4a).
- Generated stages are checked by geometry rules first; later (milestone 5) by **headless AI
  drivers**, which also set **medal times** (gold/silver/bronze) at different skill levels, like
  LorFish's levels.

### Graphics presets

Low / medium / high / ultra (`src/render/quality.ts`; Settings → Graphics). Low is for the Xbox,
old tablets and weak laptops (phones run Medium: the old iPhone 56 fps, the Android phone even
High at 60); Ultra for gaming PCs. A device starts on Medium, except the Xbox,
which starts on Low; the player's own choice is kept.

| | Low | Medium | High | Ultra |
|---|---|---|---|---|
| Resolution scale (pixel ratio, at most the screen's) | 1 | 1.5 | 2 | 2 |
| Real sun shadows | the car's only, 16 m square (1024) | everything, 48 m square round the car (2048) | same, sharper (4096) | everything, **cascaded to 400 m** (4 × 4096) |
| Baked scenery shadows | everywhere | beyond the square | beyond the square | beyond 400 m |
| Full olive trees and vine rows up to | 60 m | 120 m | 440 m | 1,200 m |
| Grass tufts up to / per road side per 2 m | 80 m / 2 | 150 m / 4 | 260 m / 6 | 260 m / 6 |
| Utah: rings × points of a near butte (a far one half) | 44 × 128 | 80 × 256 | 130 × 256 | 130 × 256 |
| Arches: triangle size of a wall near the road (arches 0.65 ×) | 2.3 m | 1.6 m | 1.2 m | 1.2 m |
| Bryce: rings × points of a near spire, up to (a far one 8 × 5) | 18 × 8, 36 m | 24 × 8, 72 m | 36 × 12, 130 m | 36 × 12, 160 m |
| Utah: bushes tried per road side per 2 m | 4 | 7 | 10 | 10 |
| Smoothed edges (antialiasing, applied at the next start) | no | yes | yes | yes |
| Tyre smoke | half, puffs ≤ 160 px | full, puffs ≤ 512 px | full | full |

Beyond that, olive trees and vines are drawn as simple shapes; everything is instanced in
160 m squares so whole squares outside the view are skipped. A whole square switches at once
(near when its centre is within the distance + 112 m), so the distances are "at least": full
trees on Low, for example, reach somewhere between 60 and about 285 m. Grass stops at 260 m even
on Ultra: further out a 0.7 m tuft is one or two pixels and only shimmers. On Low only the car
casts a real shadow, so the shadow square shrinks to 16 m round it (the same map, three times
sharper). Skid marks (the last 6,000 pieces)
and tyre smoke are on in every preset. Low first drew a soft blob under the car instead of
shadows, but the user found it looked like a circle; the car's own shadow costs little.
All shaders are prepared while a stage loads (`renderer.compileAsync`), so nothing freezes the
first time it comes into view.

**Shadows to the horizon** (chosen 2026-12-22). The real shadows come from a shadow map (the
scene drawn from the sun into a hidden picture every frame), which covers only a 48 m square
round the car; on its own, shadows appeared 20–25 m ahead. So, on every preset, **baked scenery
shadows** (`src/render/bakedShadows.ts`): the sun never moves, so while the stage loads each
tree, vine row, house and wall gets a flat, soft-edged dark shape on the ground where its shadow
falls (the outline round its parts cast along the sun's direction). All of a stage's shapes are
one mesh (one draw call, about 200,000 triangles, 5 MB), nothing is computed while driving.
Where real shadows are drawn, the shapes fade out, so nothing is darkened twice. Their
darkness matches the real ones (about 80 % of the sunlit brightness, measured). A first idea,
painting them into the terrain's colours, was dropped: those colours are only stored every 4 m.
**Ultra** adds **cascaded shadows** (Three.js's `CSM` add-on): four shadow maps, each drawn from
the sun over a bigger area the further it reaches (to 20, 60, 160 and 400 m from the camera),
sharp near and coarser far; they light the scene in place of the sun, and every lit material is
wired into them. Ultra also draws the full trees and vine rows up to 1,200 m (the haze hides almost everything by 1,000 m). It is for the
gaming PC (checked there with `?bench=1`), not in the benchmark set. Chosen over one bigger
shadow square (blurrier near shadows) and over impostors or simplified middle models for far
trees (more work; options if far trees should look better on the other presets too).

**Benchmark** (`?bench=1`, or `?bench=<stage id>`): the autopilot drives the stage in real time
and the finish screen shows the average fps, the slowest 1 % of frames, the worst frame and where
it happened, the processor's work per frame, draw calls and triangles, and the device. Device
results are compared from a photo of that screen (no data is sent anywhere).

**Error panel** (`src/ui/errors.ts`): any uncaught error, failed promise or lost graphics context
on Low (the browser taking the 3D canvas away, e.g. when graphics memory runs out; on Medium and
High the game restarts one preset lower instead, see "The Xbox" below) shows a panel with
the message, where it happened and the device, instead of a frozen or blank screen. Devices
without developer tools (Xbox, phones) can only be debugged from a photo of it. `?debug=1` also
shows whether the graphics context is alive and what is drawn and held on the GPU.
**The Xbox** (Series S, Edge, measured with the diagnostics page `/diag.html`, `src/diag.ts`):
Edge there is an app, not a game, so it gets a small share of the console. It loses the graphics
context at about 350 MB of pictures on the graphics card, and graphics and JavaScript share one
memory. Medium sits just under that: a resize (new window buffers before the old ones are freed),
or the terrain arriving while shadows are prepared, tips it over. Low ran the whole test. Single
frames of up to 5.5 s are fine (the limit is not time). Speed while driving: Medium about 15 fps,
Low about 28 fps. Edge on the Xbox calls itself Windows; the graphics driver's name ("SraKmd") tells
the Xbox, so it starts on Low (`startingPreset`). Whether a Series X differs is not known.
**A lost graphics context** reloads the page one preset lower (remembered; a message says so on
the next start), once the browser gives the graphics back (within 8 s on the Xbox) or after 10 s.
A reload rather than rebuilding in place: simpler, and it frees all memory. On Low, or when the
page was hidden (phones drop hidden pages' graphics), no step down: the page just reloads; a
second loss within two minutes shows the error panel. **Loading another stage** (or redrawing for
a new preset) frees the old stage's drawing first, then sends the new one to the graphics card in
eight portions behind a solid loading screen: holding two stages and uploading one in a single
frame made the Xbox lose the context (twice in about 8 stage loads on Low). The first stage is
uploaded the same way at start, so nothing is sent while driving. `?debug=1` shows the slowest
frame of the last few seconds (a short freeze hardly moves the fps). **Memory:** once shapes are on the graphics card, the stage's
JavaScript copies are dropped (about 25 MB), and so are the sky's (17 MB) and the car's decoded
pictures; nothing draws from them again (a new preset or stage builds anew, a loss reloads).
**Debugging switches** (`src/render/switches.ts`): `?off=terrain,shadows,…` leaves parts of the
drawing out and `?shadowtype=basic|vsm` changes how shadows are drawn, to find what breaks on a
device by trying URLs. Shaders are compiled one material at a time with pauses in between, before
a stage is shown: compiling them all at once can keep a slow graphics driver busy long enough for
the browser to reset it.

## 5. Look

Summary; the details and pictures are in [look.md](look.md).

- **Tuscany first:** bright midday, **partly cloudy sky with distance haze**, **warm, saturated
  colours**, **photo-textured ground and asphalt**, **dense scenery**, high chase camera.
- **Slightly stylised:** real shapes and light, cleaner surfaces and richer colours.
- Scenery made in code: terrain, field patchwork, road, lines, roadside posts, cypresses,
  vineyards, stone walls, guard rails, houses (code-built Tuscan farmhouses preferred).
  Downloaded models: **olive trees and dry grass tufts (approved)**. Round toy-like shrubs were
  rejected.
- **HUD:** layout "C2": stage time top-left, big digital speed bottom-right, light transparent
  panels; a checkpoint panel at the top centre for about 3 seconds (gap to personal best, gap to a
  medal, today's rank); a round minimap bottom-left (chosen 2026-12-24). "Up" on it is the road's
  direction, not the car's, so it stays calm when the car spins; the arrow shows where the car
  faces. Rejected: the whole stage, a progress ring, bends coloured by sharpness.
- **UI style:** clean modern: white text, semi-transparent dark panels, accent `#ffb020`, fonts
  Barlow Semi Condensed (numbers) and Inter (text).

### Regions, in order

All have paved roads. Each gets its own look test (renders, the user picks) when it is built.

| # | Region | Why this position | Main things it needs |
|---|---|---|---|
| 1 | Tuscany | Designed | Cypresses, olive trees, grass tufts, vineyards, farmhouses |
| 2 | Utah: Monument Valley, Arches, Bryce Canyon | Cheap, different, spectacular | Rocks built by code, red ground and rock photos, sagebrush (see below) |
| 3 | Joshua Tree / Mojave | Reuses the desert | Joshua tree model, boulder piles, desert grass |
| 4 | Death Valley | Reuses the desert; easiest | Salt flat and dune textures, few objects |
| 5 | Andalusia | Reuses the olive trees | White village houses, dry hills, olive groves |
| 6 | Alps | Needs the hairpin road generator | Pines, rock faces, snowy peaks, guard rails, distant mountain backdrop |
| 7 | Mediterranean coast | Needs water; reuses hairpins | Sea, cliffs, stone walls, coastal shrubs |
| 8 | Big Sur | Reuses the coast | Pacific cliffs, bridges, coastal grass |

### Utah: three lands (chosen 2026-12-28)

One stage each in **Monument Valley, Arches and Bryce Canyon**, picked over other sets of stages.
A **region** is what the menus show ("Utah"); a **land** (`src/sim/lands.ts`) is a kind of landscape,
with its own recipe in the generator and its own look (`src/render/looks.ts`). Built one at a time,
Monument Valley first, so that it can be driven before the next is started.

- **Golden evening light in all three:** the sun 20° up, behind the driver and to the left, so the
  rocks ahead are lit. The roads therefore run eastwards. *(Rejected: midday as in Tuscany; a
  different light for each.)*
- **The rocks are built by code**, not downloaded models: a butte is a turned shape with cracks and
  ledges, from a handful of numbers in the stage file. The physics uses the same shape with fewer
  points, so what you see is what you hit. Arches' walls of rock, arches and balanced rocks come from
  a "distance function" (`src/sim/fins.ts`: how far any point is from the rock), covered with triangles
  while the stage loads: an opening can be cut out of it, which a turned shape can't have.
- **In Monument Valley no butte's long shadow falls on the road** (the generator checks). In **Arches**
  only the two or three arches over the road shade it. A small **sun map** of the stage
  (`src/render/sunMap.ts`: how much sun reaches each spot, worked out while loading) takes the sunlight
  from the ground, the plants and the car there, on every preset; near the car the real, sharper shadows
  take over. *(Tried first and dropped: painting the shadows over the ground, as everywhere else: the
  edge to the real ones showed, and the car stayed bright.)*
- **Arches** is 3.5 km (the autopilot takes 2:31), with tighter bends than Monument Valley, and the sun
  behind on the right.
- Junipers are trees, so their trunks are solid, like the olive trees'.
- The road into Bryce goes down among the spires; the real one stays up on the rim. *(Chosen: seen
  from a flat road, the drop behind the rim doesn't show.)*
- **Bryce Canyon** is 3.2 km (the autopilot takes 2:46) and drops about 75 m: from the rim with its pines into
  the amphitheatre, between ribs of rock that carry some 7,600 spires. The ribs are part of the terrain
  (`tools/stage/bryce.ts`); the spires are copies of three shapes (`src/render/badlands.ts`), each solid (a
  standing cylinder). One piece of shader lays the rock's coloured layers on both, by height above the road there, so
  that the pale layers stay at the tips.
- Bryce's walls and spires shade up to 30 % of the road (the generator rejects more; `utah-3` has about 20 %).
  Its sun map holds **how high the shade reaches** at each spot instead of how much sun the ground gets:
  a spire's foot can be dark while its tip glows. The pines' shade is a second number per pixel.
- The bushes and grass are decoration: not solid, not in the stage file.

### Other regions considered (for later)

Scored during planning (1–5: ease, looks, driving, speed on weak devices, newness); not in the
order above because the first eight are places Lorand has visited:

| Region | Ease | Looks | Driving | Speed | New | Total |
|---|---|---|---|---|---|---|
| Iceland: lava fields, moss, glaciers | 4 | 4 | 4 | 5 | 5 | 22 |
| Scottish Highlands: moorland, lochs | 4 | 4 | 4 | 5 | 4 | 21 |
| Colorado Rockies in autumn (aspens) | 3 | 5 | 5 | 3 | 4 | 20 |
| Norwegian fjords | 2 | 5 | 4 | 3 | 5 | 19 |
| Redwood forest | 3 | 4 | 4 | 2 | 4 | 17 |
| Provence: lavender | 4 | 4 | 3 | 3 | 2 | 16 |
| Finnish lakes and birch forest | 3 | 3 | 4 | 3 | 3 | 16 |

Notes: pine trees are easy (cone shapes, free models); mountains are hard because of hairpin
roads, cliffs and long views; water (sea, lakes) is the shared hard part of the coast regions.

## 6. Assets

- **Car: Asti Stradale '89** by Daniel Zhabotinsky (CC-BY 4.0). Checked: the body paint is its own
  material (`APGRPA89_Bodymat`) with a plain colour, so recolouring is one line
  (`material.color.set(...)`); four separate wheels (`WheelStock_FL/FR/RL/RR`) plus calipers;
  20,913 triangles. `npm run models` (`tools/prepare_models.py`, Python + Pillow) makes the game's copy
  from the download in `assets/source/cars/`: badge and number-plate parts (parody brands) removed,
  textures shrunk to 512–1024 px and re-encoded (JPEG; PNG where alpha is used), unused UV sets
  dropped: 15.9 MB → 2.0 MB, 20,765 triangles. A LorSpeed badge can come later. Its shape resembles a famous real Italian rally hatchback;
  it has no real name or logo.
- **Sky and textures:** Poly Haven (CC0): `kloofendal_48d_partly_cloudy_puresky`, `clean_asphalt`,
  `grass_ground`.
- **Models:** olive tree and grass tuft (Poly by Google, CC-BY 3.0); the olive tree's textures
  shrunk by `npm run models` (2.7 → 0.1 MB).
- **Sounds:** engine loops (CC0), tyre squeal loop (audible-edge, CC-BY 3.0) and the music
  (assets/CREDITS.md) from OpenGameArt, whose files download fine from scripts. BigSoundBank blocks scripted downloads.
- **Sources for more:** Poly Haven (CC0; its plants are film quality and usually too heavy),
  Quaternius (CC0), Poly Pizza, Sketchfab (needs the owner's account to download), Kenney
  "Input Prompts" (CC0) for controller button icons if the CSS prompts ever fall short. Style rule: match the car and
  the photo textures, no toy-like models.
- **Downloading:** Poly Haven has an open API (`api.polyhaven.com`) that works from scripts.
  Poly Pizza model pages link the GLB directly. **kenney.nl blocks scripted downloads**: download
  by hand, or use Kenney's GitHub (`KenneyNL`). **Sketchfab needs a logged-in account**: Lorand
  downloads (format **GLB**) and drops the file in.
- Every asset with its author and licence is listed in [../assets/CREDITS.md](../assets/CREDITS.md);
  all are also on the in-game Credits page (`src/ui/credits.ts`), with links to the work and its licence and what was changed.
  The licences of Three.js, Rapier and the fonts ask that their text comes with the game: `public/licences.txt`, linked there.
  `test/credits.test.ts` checks all three.

## 7. Test devices

**The benchmark set**, run with `?bench=1` at the end of every milestone (targets, how to run it
and the results: [benchmarks.md](benchmarks.md)):

| Device | Browser, preset | Why it is in the set |
|---|---|---|
| Xbox Series S | Edge, Low | the weakest device we target, and the only console |
| Old cheap Windows laptop (Intel HD Graphics) | Brave and Firefox, Medium | the weak computer: its graphics chip is the limit on Medium, so extra drawing cost shows here first; the only Firefox |
| Old iPhone | Safari, Medium | stands for phones; weaker than the Android phone, and Safari's engine is where browser differences show |
| M4 MacBook, own screen | Safari, High | the strong end: the heaviest preset on a high-density screen (if High holds 60, Medium does) |

That is four levels from weak to strong, three engines (Chromium, WebKit, Firefox) and three kinds
of device, in five runs. Chosen on 2026-12-22 because testing every device after every change was
too much work.

The Xbox slows the browser to about a third of its speed after some 10–15 s without controller
input (found 2026-12-23: 46 fps untouched, 60 with a button tapped now and then). Players are
always pressing something, so the benchmark taps LB on the Xbox. A screen wake lock (Screen Wake
Lock API, `src/wakeLock.ts`) doesn't prevent it: granted, and the run was still slow. The game
keeps the wake lock while driving for phones, which dim the screen when it isn't touched (tilt
steering, milestone 6); the benchmark results show whether it was granted.

Not in the set: the gaming PC (Windows, Brave: development; too strong to show problems), the
Android phone (60 fps even on High, and a phone like the iPhone), the very old iPad (same engine
as the iPhone; 24 fps on Low, not a target), the very old Intel MacBook (the cheap laptop does its
job), the Steam Deck (no device). Firefox in the Linux VM (no GPU) is for display checks only.
