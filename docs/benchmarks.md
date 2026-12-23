# LorSpeed: Benchmarks

At the end of every milestone, the **benchmark set** (the devices and why: [design.md](design.md)
§7) runs `?bench=1` on lorspeed.lorand77.dev: the autopilot drives Tuscany 1 and the finish screen
shows the results. A photo or screenshot of that screen goes into `INBOX/`; the numbers go into a
new table below, the newest milestone first.

| Device | Browser | Preset | Target |
|---|---|---|---|
| Xbox Series S | Edge | Low | average ≥ 30 fps, no crash |
| Old cheap Windows laptop (Intel HD Graphics) | Brave | Medium | average ≥ 30 fps |
| Old cheap Windows laptop | Firefox | Medium | average ≥ 30 fps |
| Old iPhone (375-point screen) | Safari | Medium | average ≥ 30 fps |
| M4 MacBook, on its own screen | Safari | High | 60 fps |

Each run is also compared with the previous milestone: an average more than about 10 % lower, or
a new long frame, is explained before the milestone is done.

How to run it:

- Open `lorspeed.lorand77.dev/?bench=1` with the game set to the preset above (Settings), let it
  drive to the finish, photograph the whole results panel (scroll on phones).
- On the Xbox, quit Edge afterwards (Menu ≡ → Quit); pressing the Xbox button only suspends it,
  and the next run can then fail with "Error creating WebGL context".
- On the Xbox, tap LB (it does nothing while driving) every few seconds until the finish: after
  about 10–15 s without controller input the Xbox slows the browser to about a third of its speed,
  which players, always pressing something, never meet. The game's screen wake lock doesn't
  prevent it (tried 2026-12-23: granted, still slow); only controller input does.
- The run takes about 2½ minutes; otherwise don't touch the device (a notification or the screen dimming
  shows up as a long frame).

## Checks between milestones

| Date | Device | Browser | Preset | Pixels drawn | Average fps | Slowest 1 % | Processor work | Notes |
|---|---|---|---|---|---|---|---|---|
| 2026-12-23 | Gaming PC (Radeon RX 6600) | Chrome 159 | Ultra | 1863×935 ×1 | 60 | 59 | 3.8 ms | first Ultra run: worst frame 17 ms, 0 % below 50 fps; 457 draw calls, 5.5 M triangles; graphics card's time not measured |
| 2026-12-23 | **M4 MacBook**, own screen | Safari 27.3 | Ultra | 2856×1676 (1428×838 ×2) | 60 | 53 | 1.0 ms | worst frame 26 ms, 0.2 % below 50 fps; 440 draw calls, 5.3 M triangles; meets the set's High target with room to spare |
| 2026-12-23 | M4 MacBook, external screen | Safari 27.3 | Ultra | 1860×1081 ×1 | 60 | 48 | 2.0 ms | worst frame 33 ms, 1.2 % below 50 fps |
| 2026-12-23 | **Xbox Series S** | Edge 150 | Low | 1280×639 ×1 | 40 | 20 | 22.2 ms | worst frame 267 ms, 48 % below 50 fps, slowest second 14 fps at 40 m. Per frame: handing over the drawing 10.7 ms, **sound 8.0 ms**, physics 2.4 ms (1.51 steps a frame); 233 draw calls, 1.4 M triangles. The sound: with nobody pressing a key the browser's audio never started, so each frame's sound changes queued up and cost more and more; fixed after this run (no sound updates until the audio runs). Window 1280×639 this time (1920×1080 in the baseline) |
| 2026-12-23 | **Xbox Series S** | Edge 150 | Low | 1280×639 ×1 | 46 | 20 | 14.3 ms | after the sound fix (sound 0.4 ms). Two speeds: the first 1000 m processor work 4–5 ms (drawing handover 3 ms, physics step 0.6–0.8 ms), then from about 50 s on 15–17 ms (11–12 ms, 1.6–2.3 ms) for the rest, while the MacBook stays flat over the same road. Worst frame 334 ms at 37 m (the start); 27.8 % below 50 fps |
| 2026-12-23 | **Xbox Series S** | Edge 150 | Low | 1280×639 ×1 | **60** | **60** | 3.1 ms | **buttons tapped every few seconds**: processor work 3–4 ms all the way (drawing handover 2–3 ms, physics step 0.5–0.6 ms), worst frame 35 ms, 0.2 % below 50 fps. So the two speeds above are the Xbox slowing the browser to about a third after some 10–15 s without controller input (seen live with `&debug=1`: 60 fps while the stick or buttons move, about 40 some 10–12 s after they stop); players never see it. This is also the baseline's "Edge's slow state" |
| 2026-12-23 | Xbox Series S | Edge 150 | Low | 1280×639 ×1 | 47 | 29 | 13.2 ms | untouched, with the game's screen wake lock **held**: slow from the start (processor work 13 · 14 · 13 · 14 · 12 · 13 · 10 ms every 500 m, drawing handover 9 → 6 ms, physics step 1.8–2.7 ms). The wake lock doesn't stop the slowdown; only controller input does. Worst frame 67 ms, 25.9 % below 50 fps |

## Milestone 3 (2026-12-22): the baseline

The set's devices plus everything else measured that day, strongest first. "Processor work" is
the game's own work per frame (typical); when it is far below the frame time, the graphics chip
is the limit.

| Device | Browser | Preset | Pixels drawn | Average fps | Slowest 1 % | Processor work | Notes |
|---|---|---|---|---|---|---|---|
| Gaming PC (Radeon RX 6600) | Chrome 156 | Medium | 1672×779 | 60 | 58 | 2.1 ms | |
| **M4 MacBook** | Safari | Medium | 1860×1081 ×1 | 60 | 56 | 2.0 ms | external screen (×1) |
| **M4 MacBook** | Safari | High | 1860×1081 ×1 | 60 | 56 | 2.0 ms | external screen (×1); still to run on its own screen |
| M4 MacBook | Brave | Medium | 1862×1044 ×1 | 60 | 56 | 3.1 ms | |
| Android phone (new, cheap) | Brave | Medium | 751×298 ×1.5 | 60 | | 9–10 ms | landscape |
| Android phone | Brave | High | 384×644 ×2 | 60 | | 8–9 ms | portrait |
| Android phone | Brave | Medium | 576×966 | 60 | 60 | 7.8 ms | portrait |
| **Old iPhone** | Safari | Medium | 375×512 ×1.5 | 56 | 48 | 3.0 ms | one 9.4 s frame at 2307 m (cause unknown) |
| Old cheap Windows laptop | Brave | Low | 1522×728 ×1 | 60 | 58 | 7.7 ms | |
| **Old cheap Windows laptop** | Brave | Medium | 1522×728 ×1.25 | 51 | 27 | 5.6 ms | graphics chip is the limit |
| **Old cheap Windows laptop** | Firefox | Medium | 1479×722 ×1.25 | 51 | 30 | 5.0 ms | graphics chip is the limit |
| **Xbox Series S** | Edge | Low | 1920×1080 | 42 | 15 | 11–27 ms | Edge's slow state; 0.8 s frame at the first checkpoint |
| Very old iPad | Brave | Medium | 1620×1051 | 15 | | 14 ms | graphics chip is the limit |
| Very old iPad | Brave | Low | 810×971 ×1 | 24 | 18 | 7 ms | graphics chip is the limit |
