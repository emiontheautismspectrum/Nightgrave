# Light v2: an "HD-2D" light layer (experiment)

A smooth light over crisp pixel art: moonbeams with dust, a faint sheen from the upper left, warm pools at the lamps and at
the hero, a pale pool under a boss. The sprites, the tiles and the 480x270 resolution are untouched. It is DARK:
`LIGHT_V2 = false` in `src/render/lightV2.ts`; `npm run dev` shows it with `?light=1` (it combines with `?fx=2`, `?flags=...`,
`?boss=...`, `?hero=...`). Example: `http://localhost:5173/?light=1&fx=2&play=1&wave=3`.

**Recommendation: ship later, not in 0.11.0.** It works, it is safe and it is small, but the gain is quiet: the contrast the
threats need leaves the light 10 to 20 of 255 brightness levels. See "Recommendation" at the end.

Pictures: `docs/screenshots/light_v2/` (before | after, same seeds and ticks), made by `node tests-e2e/light_shots.cjs`.

## The two approaches (and a half)

| | A. overlay canvas | B. in the game's display list (kept) | B2. as B, 2x backbuffer |
|---|---|---|---|
| Where | a second canvas over the game's, CSS px x devicePixelRatio, 2D gradients | Phaser images with linear filtering, below depth 3 | game canvas 960x540, camera zoom 2 |
| Largest step between two device pixels, beam / hero pool, of 255 (3x and true 4x, 1x and 2x screens, phone 3x) | 2 / 2 | 1 / 2 | 1 / 2 |
| Phone in portrait, 4x CPU slowdown: main thread per frame | 125 ms (17.7 without) | see below | not measured |
| Desktop, 4x CPU slowdown: main thread per frame | 27 to 33 ms (15 to 20 without) | see below | 56 to 59 ms |
| Memory | one canvas at device size: 11.8 MB a buffer on an iPhone 14 (1170x2532x4), 8.3 MB at 1920x1080 | 3 textures, 0.2 MB | +1.6 MB a buffer |
| Threats and hero | the light lies OVER them: they must be cut out, and the holes follow them about; edge markers and the shield arc got paler | under them by draw order: not one of their pixels changes | as B |
| Phone portrait camera, shell, menus | its own copy of the transform, the clip and "is a menu open" | the same camera as the floor, nothing to keep in step | HUD, menus and input assume 480x270 (45 places) |
| Input | needs `pointer-events: none` | nothing in the page | as B |
| Sprites | untouched | untouched | uneven pixels: 960 px on a 3x screen is a scale of 1.5 |
| Lines in GameScene | about 12 | 10 added (2 of them replace old ones) | about 20 and a rework |

**B won.** The surprise is the first row: the display resolution buys nothing here. The light spans so few levels that a pool
has fewer steps than game pixels, so the steps are one level high whatever the resolution, and one level is the finest a
screen can show. A sharper or brighter light would change that, but the contrast targets rule it out.
A and B2 were in the commit "render: light v2 prototypes" and are deleted.

## What it costs (the final layer)

Emulated: headless Chromium, 4x CPU slowdown, SOFTWARE rendering (no GPU), so the drawing cost is far above a real
phone's and only the difference means something.

| | off | `?light=1` | `?light=1&fx=2` |
|---|---|---|---|
| Phone (390x844, 3x), script per frame | 2.0 to 3.1 ms | 3.1 to 3.7 ms | 3.3 to 4.2 ms |
| Phone, GPU process per frame | 12.0 to 12.9 ms | 15.6 to 16.4 ms | 13.0 to 15.6 ms |
| Phone, frame interval mean | 16.7 to 17.5 ms | 20.0 to 21.6 ms | 18.9 to 20.2 ms |
| Desktop (1920x1080), script per frame | 2.2 to 2.3 ms | 2.6 to 2.9 ms | 2.8 to 2.9 ms |
| Desktop, frame interval mean | 16.7 ms | 18.2 to 18.9 ms | 18.2 to 18.8 ms |

`tests-e2e/perf.cjs` (30 s of a real run): phone 16.74 -> 17.42 ms (95th percentile 18.1 -> 22.2), main thread 15.7 -> 15.5 ms,
script 2.0 -> 2.9 ms; desktop 16.69 -> 19.18 ms (18.0 -> 23.0), main thread 15.1 -> 19.1 ms, script 2.3 -> 2.9 ms.
In some phone runs the game's automatic drop to low effects switched the layer off part of the way (that is what it is for),
so read the phone means as a lower bound. **It has not been measured on a real phone.** The script part (about 1 ms slowed down 4x,
0.25 ms as it is) is certain; the drawing part is six to nine large transparent pictures a frame, which a phone's GPU should
not notice, but that is an expectation, not a measurement.

## What is drawn

All of it lies between the floor and the first telegraph (depth 2.35; the dust 2.9; telegraphs begin at 3). Numbers in `LIGHT`.

| Element | What | EFFECTS LOW, or the automatic drop | REDUCED FLASHES | prefers-reduced-motion |
|---|---|---|---|---|
| `shafts` | 3 beams at 30 degrees from the upper left, swaying 4 px over about 45 s | off | stand still | stand still |
| `motes` | up to 18 dust specks in the beams (the particle pool of effects v2), never next to a threat | off | off | off |
| `sheen` | a broad cool gradient from the upper left, never moves | off | same | same |
| `lamps` | a warm pool at each lamp, steady; replaces the dithered one of `?fx=2` | off | same | same |
| `hero` | a warm pool, radius 27, a little brighter for 0.3 s after a parry press; replaces the dithered one of `?fx=2` | off | no answer to the parry | no answer to the parry |
| `boss` | a pale pool under the body, grows in the intro. After a teleport it goes down where the boss was and comes up where he is, over 0.4 s: it follows the body and never leads it | off | full size, comes up softly | full size, comes up softly |

With `?fx=2` everything is half as strong (`withFx`): the fog banks lift the floor too, and both together cost contrast.
In the dev server `window.__ngLight.shafts = false` (and so on) switches single elements off.

Tried and left out:
- **A reflection of the hero** (a flipped dark copy, 3 lines): on dry stone it reads as a second shadow, and one that falls
  straight down while the light comes from the upper left.
- **Light on the props** in a beam (an additive copy of the sprite): hardly visible, but ground hazards lie under the props,
  and a lit gravestone beside a blood sigil lowered its contrast by up to 13% (measured with both layers on).

## Readability

The light is a blend TOWARDS a dark light colour, not an addition: dark stone is lifted, stone that is already as bright as the
light is not, and lights over each other cannot add up past it.

- `tools/check_readability.py`, section "light v2": every threat at every position in the arena, beams at rest and at both ends
  of the sway, with the strongest part of the hero's pool, a boss's pool and both under it, with the glows and the tint of effects v2. All
  pass. Worst cases: violet 3.55 (target 3.0), red 2.52 (2.5; 2.50 without the light), hero 4.50 (4.0), a boss's body 2.01 (2.0,
  the Toller). There is no room left for more light. The formula is checked against samples of the TypeScript one,
  and `tests/light_v2_scene.test.ts` checks that the scene draws every light where, as large and as strong as that formula says.
- `LOOK=light=1 node tests-e2e/fx_audit.cjs`, seven real runs, light on against off: 0 of 132,116 pixels of threats, telegraphs
  and the hero changed. Contrast at the spots that met the target without the light: worst violet 3.00 -> 2.90, red 2.50 -> 2.47
  (inside the audit's 5% allowance, and these are spots half hidden by props). Threats below the target: violet 9.2% -> 9.4%, red
  20.4% -> 21.2%. With `?fx=2` as well: 9.8% (goal under 10%) and 21.1%, worst red 2.41.

## Known problems

- It is quiet. On a dim phone in daylight the beams will hardly be seen; the lamp pools and the hero's glow carry most of it.
- The beams lie on the floor only: props and the hero do not light up in them, so they read as patches of moonlight, less as
  air. The dust helps a little.
- The beams' places are fitted to the present floor (they avoid its palest slabs). New ground art means placing them again;
  `check_readability.py` fails if that is forgotten.
- Follow camera: no tearing or drift, since the floor's own camera draws the light. Orientation change, a changed
  devicePixelRatio and the shell were checked: only the world window changes.
- The game draws images at whole game pixels (`roundPixels`), so the 4 px sway goes in 1 px steps, about one in 7 s: one
  brightness level at the beam's edge, which nobody should see.
- iOS Safari: no CSS blend mode is used (that was a risk of approach A). Not tried on a real iPhone.
- With Phaser's Canvas renderer (no WebGL) the light should look the same, only slower; not tested.
- The light textures are the only ones with linear filtering. If WebGL is lost and restored, Phaser uploads them again.

## Recommendation

**Ship later.** Not in 0.11.0, which already changes the picture a lot (new boss art, effects v2) and where the light runs at half
strength. Do not drop it: 10 lines in GameScene, no risk to the threats, and the warm pools are nicer than the dithered ones.
To ship it, these would have to be true:

1. It holds 60 fps for a full run on a real mid-range Android phone and an iPhone, without the automatic drop.
2. The author likes it on a real screen, moving, not only in the pictures.
3. For a light that is really "HD-2D": a floor about a third darker, or stronger reds. That is ground art, not light code, and it
   is the one change that would make a visible difference.

If only one piece should go into 0.11.0: the smooth lamp and hero pools in place of the dithered ones.

## Files

`src/render/lightV2.ts` (rules, numbers, falloff; no Phaser), `src/render/lightView.ts` (the layer), two calls in
`GameScene.ts`. Tests: `tests/light_v2.test.ts`, `tests/light_v2_scene.test.ts`, `tests/fx_v2_look.test.ts` (production unchanged),
`tests/prodbundle.test.ts` (no light code in the production bundle). After changing a number: `RECORD_LIGHT=1 npx vitest run
tests/light_v2.test.ts`, then `python3 tools/check_readability.py` and the audit.
