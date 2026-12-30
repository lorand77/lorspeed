# TODO

Things for after the milestones in [docs/plan.md](docs/plan.md), numbered for good. Finishing an
item deletes it in the same commit; a new request takes the next free number (18).

1. Gravel surface (handling, dust, textures), then snow.
2. Controls-mapping screen (any button to any action; basic support for wheels and odd controllers).
3. Driving assists (steering help, automatic gas), with their own leaderboard icon.
4. Liveries: two-tone paint, racing number, LorSpeed badge.
5. Full replay checking of posted times on the server (input logs are already stored).
6. Co-driver calls ("3 left, don't cut"), computed from the road's curvature.
7. Weather and time of day per stage (golden hour, overcast, rain).
8. Career: a series of rallies that unlocks stages and cars.
9. More cars. Candidates found during planning, all fictional, CC-BY, by Daniel Zhabotinsky (the
   Asti's author, same style): Placeholder MV6 '83 (80s rally car, 13k triangles,
   https://sketchfab.com/3d-models/placeholder-mv6-83-low-poly-model-d78bdfc34e024ac7926853f9ae863190),
   Thunderbolt '96 (90s rally sedan,
   https://sketchfab.com/3d-models/thunderbolt-96-low-poly-model-25a4ff2002834ec1b4441c57ecd7ca9f),
   Sanremo '70 (70s coupe,
   https://sketchfab.com/3d-models/sanremo-70-low-poly-model-b2261c471645417a8b7e5882d541c248).
   His other cars: https://sketchfab.com/DanielZhabotinsky. Check each like the Asti (separate
   wheels, paint as its own material, triangles, no logos).
11. Sign in with Google/Microsoft, as an extra.
12. Phone as a steering wheel for the PC.
13. Better roadside shrubs (the round Quaternius ones were rejected).
14. A playable demo stage without an account, if too few visitors sign up.
15. Delete the Xbox diagnostics page (diag.html, src/diag.ts, its line in vite.config.ts, the
    CLAUDE.md layout line) once the Xbox runs the game.
17. Racing wheel (Logitech G920), on a PC only: on the Xbox the game never saw a friend's wheel (design.md,
    Inputs). A built-in G920 layout plus a setup screen for any wheel, clutch as handbrake, how far to
    turn for full lock (about 270°), its own leaderboard icon. Expected in Chrome on Windows, not tried:
    steering axis 0, gas 1, brake 5, clutch 6. Commit 8a6b8cb has a list of what a wheel sends, for
    `?debug=1` (src/input/padReport.ts, removed again).
