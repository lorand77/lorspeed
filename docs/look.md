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
| Cypresses: avenues to farmhouses, small groups | Code (lathe shape, dark green `#2f4b2b`) | ✅; a better texture later |
| Olive trees in groves | **Model** (`assets/models/olive-tree.glb`) | ✅ approved |
| Dry grass tufts, dense along the road | **Model** (`assets/models/grass-tuft.glb`), tinted `#a39a4a` | ✅ approved |
| Vineyards on slopes | Code (rows) | Improve: rows of real vine shapes |
| Farmhouses | Code-built Tuscan houses: cream/ochre walls, terracotta hip roofs, then windows and shutters | To improve; no good free Tuscan model found |
| Hill towns with a tower | Code, seen as silhouettes | ✅ |
| Roadside posts (white, black band) every 40 m | Code | ✅ |
| Stone walls, guard rails | Code, along the road | To do |
| Round toy-like shrubs | — | ❌ **rejected** |

## The car

The Asti Stradale '89. The paint colour is set from code, and the player picks it.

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
- Nothing else on screen while driving (no minimap, no RPM).

## Finish screens

Logged in:

![Finish screen](images/finish-screen.png)

The guest's free run of the Daily Stage:

![Finish screen, guest](images/finish-screen-guest.png)

Buttons show controller icons (A green, B red, X blue, Y yellow), or keys after keyboard use.

## Menus

Not designed yet: milestone 2 mocks them up and the user picks. Same style as the HUD.
