# LorSpeed: Look

The visual target, chosen by the user from rendered look tests (December 2026). Any change to
how the game looks is checked against these pictures with a screenshot. The pictures come from
the planning prototype in `prototype/`. They show the direction, not the finish: the ground right
next to the road is blurry and the roadside is still bare.

## Tuscany (the first region)

![Driving view](images/look-tuscany-driving.png)

![Overview](images/look-tuscany-overview.png)

| Topic | Chosen | Prototype setting |
|---|---|---|
| Time of day | Bright midday | sun high, white-warm `#fff0d6`, intensity 2.4 |
| Sky | **Partly cloudy photo sky** | Poly Haven `kloofendal_48d_partly_cloudy_puresky` as background and lighting (env 0.7) |
| Haze | **Distance haze** | fog 120 → 1000 m, colour `#d6dcd6`. Possibly a little lighter (push it further out) |
| Colours | **Warm, saturated** | field palette `#cf9a2c #e0b347 #6f8f22 #a9a032 #8f5f35 #c08a2e #5d8226` |
| Ground | **Photo textures** | `grass_ground` tiled every 8 m, multiplied with the field colours |
| Road | Photo asphalt, white edge lines, dashed centre line | `clean_asphalt`, road 7.2 m wide |
| Scenery | **Dense** | see below |
| Realism | **Slightly stylised** | real shapes and light, cleaner surfaces, richer colours |
| Camera | **High, behind the car** | 8.5 m behind, 3.6 m up, looking 7 m ahead, FOV 58° |

What the downloaded models (olive trees, grass tufts) added over code-only scenery. The round
bushes in the right half were then rejected:
![Before and after models](images/look-models-before-after.png)

Round 1 showed the variants the choice was made from:
![Round 1 variants](images/look-round-1-variants.png)

### Scenery

| Object | How | Status |
|---|---|---|
| Rolling hills, field patchwork with hedges between fields | Code (noise + warped Voronoi cells) | ✅ |
| Cypresses: avenues to farmhouses, small groups, lines along the road | Code (lathe shape, dark green `#2f4b2b`) | ✅; a better texture later |
| Olive trees in groves | **Model** (`assets/models/olive-tree.glb`) | ✅ approved |
| Dry grass tufts, dense along the road, starting where the fields do | **Model** (`assets/models/grass-tuft.glb`), tinted `#c4b45e` in the game | ✅ approved |
| Verge: a 3 m strip of short dry grass each side of the road, where the car slows (design.md §1) | Code: its own strip, `#bcae62` by the asphalt, `#b3a55a` at the outer edge | ✅ picked (C, 2026-12-24) |
| Vineyards near the road | Code: rows of cut-out leaf layers with trunks below (canvas texture), plain boxes far away | ✅ milestone 3; to check with the user |
| Farmhouses | Code-built Tuscan houses: cream/ochre walls with windows and green shutters (canvas texture), terracotta hip roofs, a barn, sometimes a tower | ✅ milestone 3; to check with the user |
| Hill towns with a tower | Code, seen as silhouettes | ✅ |
| Roadside posts (white, black band) every 40 m; they fly off when hit | Code | ✅ |
| Checkpoints: a tall feather flag on each side of the road, accent orange (Utah: blue), with the number | Code (canvas texture); they fall over when hit; the start and finish banners' poles are solid | ✅ picked (B, 2026-12-24) |
| Billboards for the other Lor games: 20 × 10 m, worn paint, tin or planks, on wooden posts (all lands) | Pictures drawn by `tools/billboards.py`, posts in code | ✅ picked (all 16, 2026-12-29) |
| Stone walls, guard rails | Code, along the road; rails where the land drops beside it | ✅ milestone 3 |
| Round toy-like shrubs | — | ❌ **rejected** |

The billboards: 1 a travel poster, 2 a big name, 3 painted planks, 4 a joke. LorCraft's blocks are the game's real pixels.

![The 16 billboards](images/look-billboards.jpg)

The verge variants it was picked from (C), on meadow and beside crops with a stone wall:

![Verge variants](images/look-verge.png)

The checkpoint variants (B was picked), from about 25 m and 80 m:

![Checkpoint variants](images/look-checkpoints.png)

### In the game (milestone 3)

The stages with the generated scenery, medium graphics (`?stage=tuscany-3&demo=40&hud=0`):

![In the game](images/game-tuscany-driving.png)

Two stages on Medium, Low, and a vineyard from above:

![Milestone 3 views](images/game-tuscany-m3.png)

## Utah

The look test (2026-12-28, `prototype/utah/`): Monument Valley, Arches and Bryce Canyon, at midday and in
golden light. **Golden light was picked for all three**; rocks, colours and plants as shown. Design: design.md §5.

![Utah look test](images/look-utah.png)

### Monument Valley

| Topic | Chosen | In the game (`src/render/looks.ts`, `desert.ts`) |
|---|---|---|
| Time of day | Golden evening | sun 20° up, behind-left; `#ffb876`, intensity 3.1 |
| Sky | Clear | Poly Haven `syferfontein_18d_clear_puresky`, turned so its sun is where ours is |
| Haze | Warm and thin: buttes show on the horizon | fog 350 → 5200 m, colour `#d9b795` |
| Ground | Red sand, darker in patches, rock where it is steep | `red_laterite_soil_stones` × `#c4683a` / `#ab512b` |
| Buttes, spires, mesas | Code: layers coloured by height, dark streaks, cracks from a cliff photo | `cliff_side`; shape in `src/sim/buttes.ts` |
| Plants | Sagebrush in patches, pale dry grass by the road | crossed cut-out pictures drawn in code; not solid |
| Road | Yellow centre line, white edges, red dust along the sides | centre `#e5a91c`, dust `#b9683f` |
| Banners and flags | Blue with white letters in all of Utah (picked 2026-12-28 from six colours; Tuscany's orange was lost against the rock) | `#0060d8`; they throw back only 30 % of the light, or the low sun bleaches them |
| Verge | 3 m of paler sand (design.md §1) | `#c08256` by the asphalt, `#c06f42` outside |

In the game (`?stage=utah-1`):

![Monument Valley in the game](images/game-utah-valley.png)

### Arches

As Monument Valley, but for:

| Topic | In the game |
|---|---|
| Sun | the same height, behind on the right |
| Haze | closer: fog 250 → 2600 m |
| Ground | lighter orange sand `#de925f` / `#cf7a49`; where it isn't flat, bare rock in pale and red layers |
| Rocks | walls ("fins") singly and in rows, some with an opening; two or three arches over the road; balanced rocks (`src/sim/fins.ts`, `src/render/rocks.ts`); layers softer than the look test's first try |
| Plants | fewer bushes; dark green junipers, 2.4–4.6 m |
| Road | double yellow centre line |

![Arches in the game](images/game-utah-arches.png)

### Bryce Canyon

As Monument Valley, but for:

| Topic | In the game |
|---|---|
| Sun | the same height, almost straight behind; more light in the shade (sky 1 instead of 0.75): the walls light each other |
| Haze | fog 150 → 2400 m |
| Ground | orange soil `#d6935f` / `#c47a4c`; everything steep is layered rock, deep orange below, white and pink at the top (`src/render/badlands.ts`) |
| Rocks | ribs that run down to the road from both sides, rows of spires on their crests, 3–20 m |
| Plants | ponderosa pines, 9–19 m, thick on the rim; few bushes |
| Road | double yellow centre line; rails of rusted steel along the drops |

![Bryce Canyon in the game](images/game-utah-bryce.png)

## The car

The Asti Stradale '89. The player picks one of 12 colours (`src/render/paints.ts`), all tried in the
Tuscan light. Silver is darker than real silver paint: in the sun it looked white.

![Paint colours](images/car-colours.png)

## HUD while driving (layout C2)

Normal driving: the stage time in a light panel top-left, the speed big bottom-right.

![HUD while driving](images/hud-driving.png)

At each checkpoint, for about 3 seconds, a panel at the top centre: gap to your personal best
(green faster / red slower), gap to a medal time, today's rank.

![HUD at a checkpoint](images/hud-checkpoint.png)

- Panels: background `rgba(12,16,22,0.32)` (the checkpoint panel `0.38`), radius 10 px, slight blur.
- Numbers: Barlow Semi Condensed 700, tabular figures. Text: Inter. Labels: 12 px, uppercase, letter-spaced.
- Colours: white text, accent `#ffb020`, faster `#39d98a`, slower `#ff5a5a`.
- Comparisons: **your own best**, **medal targets**, **leaderboard rank**.
- **Minimap** (picked 2026-12-24 from six options, B; until then there was none): a round map at
  the bottom left, 176 px, smaller on phones. The road ahead points up (about 200 m, 7 s at
  100 km/h), the car is an accent arrow, checkpoints are accent lines, the finish is chequered. Its
  panel is darker (`0.48`): the road's own white lines pass behind it. Settings can turn it off.
- With the manual gearbox only: the gear (R, 1–5) left of the speed and a thin rev bar under both
  (full at the limiter); gear and bar turn accent orange when it is time to shift up (6200 rpm)
  and light blue (#5cc8ff) when shifting down would pull harder (the lower gear would turn below
  5500 rpm). *(Each chosen from five; rejected: the gear alone, shift lights, a round rev counter,
  the gear in the middle; for blue: only the gear, arrows, the gear to take, the whole panel.)*
- **Steering dot** (a setting, off by default): a bar at the bottom
  centre, 320 px, on a phone 180 px above the speed. The white dot is the steering, full lock at the ends;
  green up to the white marks, where the tyres run out of grip, grey beyond. Only while braking with the dot
  beyond the marks are the dot and the grey red.
  The marks close in with speed: at 100 km/h the green is about a quarter of the bar. *(Rejected: red beyond the marks
  all the time, an alarm for something harmless on the gas; marks that always stay halfway out, tried first, which hid what speed does; an arc over the speed, a little steering wheel, an arc behind the car, a thin line.)*
- Nothing else on screen while driving (no revs with the automatic).

![HUD with the minimap](images/hud-minimap.png)

![The steering dot](images/steering-dot.png)

### On a phone

Picked 2026-12-26 from five layouts (B and D). The bottom corners belong to the thumbs, so the speed
moves to the bottom centre and the map to the top right, beside pause and back-to-the-road; the time
loses its label. Buttons are see-through (gas green, brake red, handbrake amber, white border), at
least 44 px, and light up while pressed.

Tilt: brake and handbrake left, gas right (with automatic gas: brake left, handbrake right):

![Phone, tilt](images/hud-phone-tilt.png)

Slider: steering left, the pedals right:

![Phone, slider](images/hud-phone-slider.png)

Menus on screens under 500 px high: the same, closer together; Back and Drive at the top right, lists
scroll, the account beside the logo, no large road map.

![Phone, stage select](images/menu-phone-stages.png)

## The ghost

Chosen from pictures on 2026-12-26 (two rounds, eleven looks): close up only its edges glow, so the
road shows through; from about 8 m to 35 m ahead of you it gradually fills in, pale and see-through, and gets a
clean white outline. A small name tag above it (YOUR BEST or #1 and the name, with the time) fades
out as you get close, and so does the ghost itself when the cars overlap. No shadow. On the minimap it is a pale
blue dot. The numbers are at the top of `src/render/ghostView.ts`.

![The ghost, close and further away](images/ghost.png)

## The racing line

Chosen 2026-12-31 from six looks (ribbon, arrows, dashes, wheel tracks, glow, red only) and six sizes of
arrow: arrows 56 cm wide and 40 cm thick, 3 m apart, a third see-through, along the whole stage, green, amber or red by the car's speed. Further
away they are drawn thicker, or the flat angle would hide them just where the red matters. The numbers are at the top of `src/render/racingLineView.ts`.

![The racing line](images/racing-line.png)

## Finish screens

Logged in:

![Finish screen](images/finish-screen.png)

The guest's free run of the Daily Stage:

![Finish screen, guest](images/finish-screen-guest.png)

**"The game has been updated"** (2027-01-01): the one thing that must not be missed, so it covers the whole screen:
huge accent-orange letters, an orange frame, the rest darkened (`src/ui/updatePopup.ts`).

![The game has been updated](images/update-popup.png)

Buttons show controller icons (A green, B red, X blue, Y yellow), or keys after keyboard use.

As built in milestone 4a (no medals or replays yet):
the player's place with the rows around it ("#1 of 12 · up from #8"), and for a guest's free run
"That would be #N of M today" with Sign up & post my time, Log in and Menu.

![Finish screen, milestone 4a](images/finish-4a.png)

![Finish screen, guest, milestone 4a](images/finish-4a-guest.png)

**New achievements** (chosen 2027-01-01 from three mockups: a banner at the top, cards beside the result, a big
pop-up): cards to the right of the result, with an accent left border, the step as a small bronze, silver or gold label.
More than five at once lose their descriptions. Under 1240 px wide and on phones they are small labels under the place.

![New achievements at the finish](images/finish-achievements.png)

## Menus

Chosen in milestone 2 from five main-menu and two stage-select mockups (`prototype/menus/`).
Every menu sits over the **live 3D scene**: the car waiting at the start line of the current
stage, the camera slowly circling it.

**Main menu and pause: a full-height glass sidebar** on the left (`rgba(10,14,20,0.62)`, blur
10 px, 380 px wide). Logo "LOR**SPEED**" (Barlow Semi Condensed 700, slanted, "SPEED" in the
accent colour), items with a one-line note, the focused item filled with the accent colour.
The **Daily Stage** comes first (milestone 4b), with today's place and the time left; without
a server it is dimmed.

Under the logo, the **account chip** (milestone 4a, chosen from four mockups in
`prototype/accounts/`): the player's initial on an accent disc, the name and "N stages driven ·
best rank #R"; for a guest a grey person and "Log in / Sign up". It is the sidebar's first row.

In a low window the eight items move closer together; under 700 px each is one line, its note on the right, as on phones.

![Main menu](images/menu-main.png)

![Pause](images/menu-pause.png)

**Stage select: a list and a large preview.** The scene is dimmed; on the left a card per stage
(small road map, name, length, best), on the right the focused stage: a large road map (green
dot start, white dots checkpoints, accent square finish) and its facts.

Since milestone 4a the preview is smaller (map 300 × 410), the facts sit on one line, and the
stage's top 8 fill the rest: rank, player, device icon, time, gap, the player's own row
highlighted (and shown under a "· · ·" if they are further down). A guest's cards say "free run
today" (green) or "🔒 Sign up to drive" (accent).

The **Daily Stage** is the first card; its panel says the day and when the next one comes.

![Stage select](images/menu-stages.png)

**Leaderboards: the stages on the left, the focused one's top 10 on the right** (and the
player's row), the same table as stage select.

![Leaderboards](images/menu-boards.png)

Under the times, "Did not finish": who never did, with "62 % of the stage" (or "started") in place of a time.

**Overall** is the first card (chosen 2027-01-02 from five mockups: table, podium, points from each stage, bars, whole screen): a
column for each stage with the points it gave, on gold, silver and bronze for places 1 to 3, and the sum; then "No points yet" with the
month they joined and how far they drove. Where there is no room (phones, iPads held upright) "5 of 6" stages stands for the columns.

![Overall leaderboard](images/menu-overall.png)

**Achievements** (chosen 2027-01-01 from four mockups: cards, list and details, trophy wall, rally plates): cards in
groups, three beside each other (two in a narrow window and on phones), the list scrolls. A card has an emoji, the name, what the next step takes
and, where something is counted, a bar and "137 / 500"; three dots fill with bronze, silver and gold. Not earned: a grey icon. Secret: "❔ ???".
How many of all at the top right. They open from a profile's stamps; a guest sees them all, and a way to sign up.

![Achievements](images/menu-achievements.png)

**Player profile** (chosen 2027-01-02 from five mockups: two columns, big numbers on top, rally licence, tabs, head to
head): a cream **rally licence** with an accent bar, the first letter where the photo would be, the totals, and the latest six
achievements as stamps (a bronze, silver or gold ring for a step; dashed circles where none is yet). Beside it the best times:
gold, silver and bronze discs for places 1 to 3, the viewer's time, and the gap in green (the viewer is faster) or red. Your own
and a guest's view have the device and gearbox there instead. Profile in the main menu opens your own; a guest gets a blank
licence ("Your name here", the achievements to earn) with what an account gives and Sign up beside it. Held upright the times go under the licence. In stage select and
Leaderboards, right goes into the table to choose a player; the stage's card keeps a pale border meanwhile.

![Player profile](images/menu-profile.png)

**Account: one screen, two tabs** (Log in | Sign up; LB/RB switch them on a controller). The
form on the left (fields with a hint under each, the error line, a full-width accent button),
what an account gives on the right. A keyboard player's highlighted field takes the typing at
once; on a controller A opens the field (and the console's on-screen keyboard). Logged in: the
name, a Log out button and the player's bests with their ranks.

![Account](images/menu-account.png)

**Settings and Credits follow the same pattern:** rows on the left (value with ‹ › and a bar),
an explanation on the right; the dead-zone and sensitivity rows show a live stick tester.

![Settings](images/menu-settings.png)

**Controls** (chosen 2026-12-27 from five mockups in `prototype/help/`), from the main and the pause
menu: the actions with their buttons on the left; on the right what the chosen one does, and a drawing
of the controller, keyboard or phone, dim, with its buttons in the accent colour. Tabs at the top right
(LB/RB or left/right); it opens on the device used last. On a phone the drawing shows the buttons where
they are with the player's settings (tilt or slider, automatic gas).

![Controls](images/menu-controls.png)

**Your car** (chosen 2026-12-27 from four layouts): the one menu screen that doesn't dim the scene. Twelve
paint cards with their names in a row under the car (two rows on a tablet held upright), the chosen one
raised with an accent border. Moving onto a card paints the car and keeps the colour; with the mouse, a click.

![Your car](images/menu-car.png)

Its second tab, **Stripes** (chosen 2026-12-28; tabs at the top right, LB/RB or Q/E): the four designs as
small drawings of the car from above, in its own colours, left of the car; under it the twelve colours
again, for the stripes, the recommended one with an accent star. The row in use has the accent border, what
is chosen in the other a white one. Without stripes the colours are dimmed and can't be reached.

![Your car: stripes](images/menu-stripes.png)

**Terms & Privacy** (chosen 2026-12-27 from pictures): one panel of text, at most 860 px wide, with tabs
at the top right as on Controls; up and down scroll. Two small underlined links, Terms and Privacy, at the
bottom of the main menu open it (filled with the accent colour when focused; up/down reach them after
Credits, left/right switch between them), and so does the line under the Sign up button.

![Terms & Privacy](images/menu-legal.png)

Prompts at the bottom left, in the style of the finish screen: controller buttons as coloured
circles (the d-pad as a grey ◂▸ pill) or key caps, after whichever device was used last.
