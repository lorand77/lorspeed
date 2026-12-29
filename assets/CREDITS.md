# Asset credits

Every asset in `assets/`, its author and licence. Add a line in the same commit as the asset.
CC-BY assets must also appear on the in-game Credits page.

| File | What | Author | Licence | Source |
|---|---|---|---|---|
| `cars/asti-stradale-89.glb` (source: `source/cars/`) | Asti Stradale '89, low poly car | Daniel Zhabotinsky | **CC-BY 4.0** | https://sketchfab.com/3d-models/asti-stradale-89-low-poly-model-97b15b067111443ebe05840137b49c65 |
| `models/olive-tree.glb` (source: `source/models/`) | Olive tree (texture shrunk to 512 px JPEG by `npm run models`: 2.7 → 0.1 MB) | Poly by Google | **CC-BY 3.0** | https://poly.pizza/m/cKHksYy9jPk |
| `models/grass-tuft.glb` | Tuft of grass | Poly by Google | **CC-BY 3.0** | https://poly.pizza/m/3tyh15Fbmsx |
| `sky/kloofendal_48d_partly_cloudy_puresky.hdr` | Partly cloudy sky (2k) | Poly Haven | CC0 | https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky |
| `sky/syferfontein_18d_clear_puresky.hdr` | Clear evening sky (2k), for Utah | Poly Haven | CC0 | https://polyhaven.com/a/syferfontein_18d_clear_puresky |
| `textures/clean_asphalt_*.jpg` | Asphalt (1k diffuse, roughness) | Poly Haven | CC0 | https://polyhaven.com/a/clean_asphalt |
| `textures/grass_ground_diff.jpg` | Grass ground (1k diffuse) | Poly Haven | CC0 | https://polyhaven.com/a/grass_ground |
| `textures/red_laterite_soil_stones_diff.jpg` | Red soil with stones (1k diffuse, recompressed) | Poly Haven | CC0 | https://polyhaven.com/a/red_laterite_soil_stones |
| `textures/cliff_side_diff.jpg` | Cliff (1k diffuse, recompressed): the rocks' cracks | Poly Haven | CC0 | https://polyhaven.com/a/cliff_side |
| `billboards/*.webp`, `source/billboards/lorcraft-blocks.png` | Signs for the other Lor games, drawn by `tools/billboards.py` with those games' own logos and block pixels; lettering in Barlow, URW Gothic and URW Bookman | Lorand | own work (MIT) | — |
| `sounds/engine/*.mp3` | Engine loops, Mercedes-Benz 190E 2.3-16V on a dynamometer, on and off throttle at ~1000–6300 rpm, microphone 9 m in front of the car (Freesound HQ previews, 128 kbit/s) | Chippy569 (Track Time Audio dyno session) | CC0 | https://freesound.org/people/Chippy569/packs/9658/ (sounds 162505, 162508, 162511, 162514, 162517, 162520) |
| `sounds/tyre-squeal.mp3` | Car tyre squeal, skid loop (3 s; from the 96 kHz WAV, mono 96 kbit/s MP3) | audible-edge (Tom Haigh) | **CC-BY 3.0** | https://opengameart.org/content/car-tire-squeal-skid-loop |
| `music/the-recon-mission.mp3` | The Recon Mission (all five songs: silence at the ends cut, levelled to −16 LUFS, 128 kbit/s MP3) | Zander Noriega | **CC-BY 3.0** | https://opengameart.org/content/the-recon-mission |
| `music/fight-them-until-we-cant.mp3` | Fight Them Until We Can't | Zander Noriega | **CC-BY 3.0** | https://opengameart.org/content/fight-them-until-we-cant |
| `music/the-wreck.mp3` | The Wreck | Zander Noriega | **CC-BY 3.0** | https://opengameart.org/content/the-wreck |
| `music/3hr-mt3.mp3` | Heavy Metal Riffs - 3HR.MT3 (first of its two files); asks for: "Music by Tri-Tachyon - https://soundcloud.com/tri-tachyon/albums" | Tri-Tachyon | **CC-BY 4.0** | https://opengameart.org/content/heavy-metal-riffs-3hrmt3 |
| `music/boss-battle-9.mp3` | Boss Battle #9 [Metal] | nene | CC0 | https://opengameart.org/content/boss-battle-9-metal |
| `fonts/barlow-semi-condensed-*.woff2` | Barlow Semi Condensed 500/600/700, Latin (numbers, banners) | The Barlow Project Authors (Jeremy Tribby) | SIL OFL 1.1 (`fonts/OFL-barlow.txt`) | https://fonts.google.com/specimen/Barlow+Semi+Condensed |
| `fonts/inter-400-700.woff2` | Inter, variable 400–700, Latin (text) | The Inter Project Authors (Rasmus Andersson) | SIL OFL 1.1 (`fonts/OFL-inter.txt`) | https://fonts.google.com/specimen/Inter |

Notes:
- Daniel Zhabotinsky's description adds: "I unconditionally give you permission to use this model
  at your discretion, modify it or implement it into a digital product." Credit him anyway (CC-BY).
- `source/cars/asti-stradale-89.glb` is the Sketchfab GLB as downloaded (15.9 MB). The game uses
  `cars/asti-stradale-89.glb`, made from it by `npm run models`: badges and number plates removed,
  textures shrunk (2.0 MB).
- Rejected during planning: Kenney's toy-style racing kit (style), Quaternius round bushes (look),
  American, modern and half-timbered houses (wrong region), Poly Haven plants (too heavy).
