# Light v2: an "HD-2D" light layer

A smooth light over crisp pixel art: moonbeams with dust, a faint sheen from the upper left, warm pools at the lamps and at
the hero, a pale pool under a boss. The sprites, the tiles and the 480x270 resolution are untouched. It is LIVE since 0.11.0:
`LIGHT_V2 = true` in `src/render/lightV2.ts`, always together with effects v2 (`FX_V2`). In `npm run dev`, `?light=0` shows the
game without it and `?fx=0` shows it alone; both combine with every other preview word (docs/FEATURES.md "Dev preview").

It is quiet on purpose: the contrast the threats need leaves the light 10 to 20 of 255 brightness levels, and half of that beside
the fog of effects v2.

## The emergency switch

If players report slowness after a release: set `LIGHT_V2 = false` in `src/render/lightV2.ts` and ship that ONE line as 0.11.1. It is
render only: the fingerprint, the replays and the board do not change. The exact steps are in
[RELEASE_0_11_0.md](RELEASE_0_11_0.md) "Emergency switch". `tests/release_look.test.ts` shows what is then gone: the light and nothing else.

## Weak devices

- **The automatic drop** (`src/render/perfWatch.ts`): a running mean of the frame time over about 120 frames; above 20.5 ms the game
  goes to low effects. 30 fps drop within 1.2 s, 40 fps within 2 s, 45 fps within 4 s. At 60 Hz and more a hitch does not (it takes three
  frames of 200 ms in a row). A paused game does not count. (Phaser smooths the first two seconds after a start or a return to the tab,
  so nothing can drop there.)
- **The price of the narrow line**: a slow SCREEN looks like a slow device. At 50 Hz (20 ms a frame) the game keeps its look only until the
  first hitch of about 0.1 s, and a screen of 48 Hz drops after 9 s. Such a player has the look of EFFECTS LOW until the page is loaded
  again: the light and the loud effects are gone, no information is. A higher line would leave the phones just under 50 fps alone.
- **It is one way**: once down, low for the session, over new runs and the title. A device on the edge is fast again BECAUSE it
  dropped; climbing back up would make it flicker between two looks for the whole run.
- **EFFECTS LOW** in Settings and the drop are the same look: no light at all (shafts, dust, pools, sheen), and the quiet form of effects
  v2 (`FX_RULES` in `src/render/fxV2.ts`).
- **Never taken away**, whatever the setting or the device: the golden shield, the palm, the ward, the dash looks in their reduced form
  and the small glow under every threat. They are information.
- Tests on the live switches: `tests/weak_devices.test.ts`, `tests/perf_watch.test.ts`.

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

## What it costs

Emulated: headless Chromium, 4x CPU slowdown, SOFTWARE rendering (no GPU), so the drawing cost is far above a real
phone's and only the difference means something. **It has not been measured on a real phone.**

Release 0.11.0, `node tests-e2e/perf.cjs` (30 s of a real-time Hard run, the smoke build with the switches of production, each figure one
run; phone = 390x844 at 3x, desktop = 1280x720). Mean frame interval / 95th percentile, and the main-thread task per frame:

| | 0.10.0's look (`old`) | everything on, held (`full`) | what a player gets: it drops by itself | EFFECTS LOW |
|---|---|---|---|---|
| Phone | 17.1 / 19.0 ms, task 16.8 (again: 18.2 / 21.0, 18.0) | 22.0 / 28.6 ms, task 21.8 (again: 22.7 / 25.5, 22.6) | after 2.1 s, 23.7 -> 16.8 ms | 16.8 / 18.8 ms, task 15.8 |
| Phone, the Toller | 17.4 / 19.6 ms, task 17.1 | 22.7 / 26.1 ms, task 22.6 | after 1.8 s, 24.8 -> 16.7 ms | 16.8 / 18.5 ms, task 15.1 |
| Phone, 6x slowdown | - | - | after 1.1 s, 32.4 -> 21.0 ms | - |
| Desktop | 16.9 / 19.0 ms, task 15.9 | 20.4 / 23.5 ms, task 20.3 | after 5.0 s, 20.9 -> 16.7 ms | 16.7 / 18.6 ms, task 14.3 |
| Desktop, the Toller | - | 21.7 / 25.5 ms, task 21.5 | - | - |

With reduced motion (`reduced`), measured an hour later, when the phone with everything on took 20.7 / 23.6 ms: phone 19.6 / 21.9 ms, with the
Toller 20.2 / 23.6 ms, desktop 17.0 / 18.9 ms. The phone stays just under the threshold there and never drops (19.4 / 21.5 ms).

So here, where a processor paints every pixel, the new looks cost about 4 to 5 ms a frame, and a device that cannot pay for them is back at the
speed of 0.10.0 in one to five seconds: the slower, the sooner. The drop is a running mean of the frame time above 20.5 ms (`src/render/perfWatch.ts`)
and goes one way, for the session: it cannot flicker between two looks. `npm run e2e:weak-device` proves it on the built game with all four
heroes, and that what carries information stays: the golden shield, the palm, the ward, the dashes.

The first measurements, of the layer alone when it was made (`off` is the look of 0.10.0):

| | off | light alone | light and effects v2 |
|---|---|---|---|
| Phone (390x844, 3x), script per frame | 2.0 to 3.1 ms | 3.1 to 3.7 ms | 3.3 to 4.2 ms |
| Phone, GPU process per frame | 12.0 to 12.9 ms | 15.6 to 16.4 ms | 13.0 to 15.6 ms |
| Phone, frame interval mean | 16.7 to 17.5 ms | 20.0 to 21.6 ms | 18.9 to 20.2 ms |
| Desktop (1920x1080), script per frame | 2.2 to 2.3 ms | 2.6 to 2.9 ms | 2.8 to 2.9 ms |
| Desktop, frame interval mean | 16.7 ms | 18.2 to 18.9 ms | 18.2 to 18.8 ms |

The script part (about 1 ms slowed down 4x, 0.25 ms as it is) is certain; the drawing part is six to nine large transparent pictures
a frame, which a phone's GPU should not notice, but that is an expectation, not a measurement.

## What is drawn

All of it lies between the floor and the first telegraph (depth 2.35; the dust 2.9; telegraphs begin at 3). Numbers in `LIGHT`.

| Element | What | EFFECTS LOW, or the automatic drop | REDUCED FLASHES | prefers-reduced-motion |
|---|---|---|---|---|
| `shafts` | 3 beams at 30 degrees from the upper left, swaying 4 px over about 45 s | off | stand still | stand still |
| `motes` | up to 18 dust specks in the beams (the particle pool of effects v2), never next to a threat | off | off | off |
| `sheen` | a broad cool gradient from the upper left, never moves | off | same | same |
| `lamps` | a warm pool at each lamp, steady; replaces the dithered one of effects v2 | off | same | same |
| `hero` | a warm pool, radius 27, a little brighter for 0.3 s after a parry press; replaces the dithered one of effects v2 | off | no answer to the parry | no answer to the parry |
| `boss` | a pale pool under the body, grows in the intro. After a teleport it goes down where the boss was and comes up where he is, over 0.4 s: it follows the body and never leads it | off | full size, comes up softly | full size, comes up softly |

With effects v2, so in the live game, everything is half as strong (`withFx`): the fog banks lift the floor too, and both together cost
contrast. In the dev server `window.__ngLight.shafts = false` (and so on) switches single elements off.

Tried and left out:
- **A reflection of the hero** (a flipped dark copy, 3 lines): on dry stone it reads as a second shadow, and one that falls
  straight down while the light comes from the upper left.
- **Light on the props** in a beam (an additive copy of the sprite): hardly visible, but ground hazards lie under the props,
  and a lit gravestone beside a blood sigil lowered its contrast by up to 13% (measured with both layers on).

## Readability

The light is a blend TOWARDS a dark light colour, not an addition: dark stone is lifted, stone that is already as bright as the
light is not, and lights over each other cannot add up past it.

- `tools/check_readability.py`, section "light v2": every threat at every position in the arena, beams at rest and at both ends
  of the sway, with the strongest part of the hero's pool, a boss's pool and both under it, with the glows of effects v2, WITHOUT the
  glow right under a threat. All pass. Worst cases: violet 3.57 (target 3.0), red 2.52 (2.5; 2.50 without the light), hero 4.50 (4.0), a
  boss's body 2.01 (2.0, the Toller). There is no room left for more light. The formula is checked against samples of the TypeScript
  one, and `tests/light_v2_scene.test.ts` checks that the scene draws every light where, as large and as strong as that formula says.
- The same tool, section "the live look": the light as it is in the game (half strength), over the fog, the boss scenes and the glows and
  under the small glow round each threat (docs/ASSETS_SPEC.md "Effects v2"): violet 3.48 or more, red 2.51 or more. Cues that have
  no such glow (they lie on the floor themselves, or hang on a boss): violet 3.65 or more (the chains, the soulfire), red 2.62 (the
  crack rings of the bone hands).
- `node tests-e2e/fx_audit.cjs`, ten real runs, the live look against neither layer: no pixel of a threat, a telegraph or the hero
  changes. Its contrast limits held with the dark rim of 0.11.0 (worst violet 3.01 -> 3.03, red 2.53 -> 2.56). With the small glow that
  replaced the rim they do NOT: 64 spots fail, worst violet 3.01 -> 2.77, red 2.53 -> 2.33. The shares below the target stay under
  their goals: violet 8.6% -> 9.3% (under 10%), red 14.5% -> 15.4% (under 25%). No strength of the glow passes (0.2, 0.1 and 0 were
  measured too: the rim was what made up for the light). `LOOK=fx=0` measures the light alone.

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

## Still open

The experiment ended with the advice to ship it later; the author decided for 0.11.0. What was open then still is:

1. It has to hold 60 fps for a full run on a real mid-range Android phone and an iPhone, without the automatic drop. Try it there first.
2. For a light that is really "HD-2D": a floor about a third darker, or stronger reds. That is ground art, not light code, and it
   is the one change that would make a visible difference.

## Files

`src/render/lightV2.ts` (rules, numbers, falloff; no Phaser), `src/render/lightView.ts` (the layer), two calls in
`GameScene.ts`. Tests: `tests/light_v2.test.ts`, `tests/light_v2_scene.test.ts`, `tests/release_look.test.ts` (what the layer adds to the
scene), `tests/weak_devices.test.ts`, `tests/prodbundle.test.ts` (it is in the production bundle, its dev hooks are not). After changing a number: `RECORD_LIGHT=1 npx vitest run
tests/light_v2.test.ts`, then `python3 tools/check_readability.py` and the audit.
