# Hero art: the contract

For every stage that draws a hero. Since stage H0 a hero sprite may have any even size and up to three facings; the code
reads both from one table (`HERO_VIEWS` in `src/render/heroViews.ts`). The palette, the outline and the general rules are in
[ASSETS_SPEC.md](ASSETS_SPEC.md); this file adds what is special about heroes.

**A skin is only a look.** The rules of a run come from the sim's hero (`HERO_IDS`: knight, wisp, mage, monk; append only, its index is
the replay byte; the last two exist only while `FEATURES.newHeroes` is on, docs/FEATURES.md). A skin never enters the sim, a replay, a score or the fingerprint. **The real hurtbox is a circle of 3 px
(`TUNING.hero.radius`) round the sim position, whatever the size of the sprite** (`?hitbox=1` draws it): a bigger hero is
not easier to hit, so the art must not promise a bigger body than it needs.

## Skins

| Skin | Frame | Facings | State |
|---|---|---|---|
| `knight` | **24x24** | side, front, back | in the game (`tools/nglib/knight.py`) |
| `wisp` | **16x18** (was 16x16) | omni (one set) | in the game, with his new art (`tools/nglib/wisp.py`) |
| `mage` | **16x24** | side, front, back | in the game since 0.11.0 (`tools/nglib/mage.py`); the look alone over another hero: `?skin=mage` |
| `monk` | **20x20** | side, front, back | in the game since 0.11.0 (`tools/nglib/monk.py`); the look alone over another hero: `?skin=monk` |

## Frames

| Animation | Frames | Views | Sprite names |
|---|---|---|---|
| idle (loop) | 6 | side, front, back | `<skin>_idle`, `_idle_dn`, `_idle_up` |
| run (loop) | 8 | side, front, back | `<skin>_run`, `_run_dn`, `_run_up` |
| parry (once) | 4 | side, front, back | `<skin>_parry`, `_parry_dn`, `_parry_up`; the Mage's is `cast`: `mage_cast`, ... |
| dash (loop; the Knight's and the Monk's once, at 15 fps: their 3 frames fill the 0.2 s of a dash) | 3 | side, front, back | `<skin>_dash`, `_dash_dn`, `_dash_up`; the Mage's is `blink` (played once, at 15 fps: its 3 frames fill the 0.2 s of a dash): `mage_blink`, ... |
| death (once) | 8 | side only | `<skin>_death` |

- One set = 71 frames: side 29 (with the death), front 21, back 21. `_dn` = front (he walks down, towards the player),
  `_up` = back. A front or back animation has exactly as many frames as its side animation: a turn keeps the frame index.
- The Knight's effects: `knight_cloak_trail` 24x24 3f (his `dashTrail`; with `FEATURES.newHeroes` the shield ram instead, `dashLook`), `knight_bash` 32x32 4f (unchanged since Polish 1) and
  `hero_shadow_knight` 18x8 (his `shadow`).
- The Mage's effects (side only, no pose): `mage_ward` 24x24 4f (loop: the glyph her parry leaves on the ground; the floor and the
  clock round it are drawn in code, `src/render/wardView.ts`) and `mage_blink_flash` 16x16 3f (once: the motes where she vanished, her
  `dashTrail`). The Monk's palm is drawn in code (`src/render/palmView.ts`): no sprite.
- What a parry looks like is `parryLook` in `HERO_VIEWS`, always that of the RUN's hero, never of a borrowed `?skin=`: `shield` (the
  Knight), `ring` (the Wisp), `halo` (the Mage: the ring burns behind her), `palm` (the Monk).
- The Wisp has a set of his own, one for every direction (omni: a slight 3/4 front): idle 8 (at 8 fps), pulse 4 (his parry),
  dash 3 (at 15 fps: they fill the 0.2 s of a dash), death 8, no run (he glides on his idle loop).
- A missing view falls back to the side set, one animation at a time, so views can arrive in any order.

## The Wisp and his crown

A little living flame wearing a spiky black crown (`docs/art_refs/heroes/wisp_sheet.png` is the author's design, a guide only:
nothing is sampled from it). The first pass (20x24, a dome with one straight tip through a flat ring) was rejected for its
silhouette and its size; these rules keep it from coming back, `tests/hero_art_wisp.test.ts` measures them.

- **Small.** The canvas is 16x18: that of the old Wisp and 2 rows for the crown. The body is a teardrop 11 px wide (13 with its
  outline); the hurtbox (3 px) lies on its core. He fills his canvas, so he looks bigger than the old Wisp: about 200 px of it are
  drawn, 95 were.
- **No shaft.** The flame has three curved tongues of unequal height: a tall one that grows out of his right shoulder, a
  low one on the left that leans away and leaves that end of the crown free, a short one behind the spikes that ends below the
  tallest spike. They are wide at the root: two thin ones of one height were horns. None goes straight up through the middle of the
  crown. Two small lobes break the outline of the body.
- **No ring.** The crown is a tiara of five spikes, each 2 px wide at its base, the tallest off the centre, tilted (the right end,
  spikes and all, is 1 px lower). It floats: under it there is air, 1 px on the low side and 2-3 px on the high side, in which only 2-3 single amber pixels
  glow; its low right end touches the root of the tall tongue. In the flash of the parry the notches between the spikes stay
  black, so that the gold is spikes and not a stripe over a stripe.
- **The crown is its own outline**: `bg0` with a rim of `stone` / `moon` on the top-left edges. The flame has no outline next to
  it: black on black would fill the notches and the gap. The short tongue behind the spikes shows their black on the dark floor.
- **The sparks**: at most 4 px in the idle loop, never further than 4 px from the crown.
- The motion is baked into the frames: the tongues sway out of phase; he breathes in and the crown rises 1 px a frame later.
- **The death ends in shards that can be seen**: four black pieces with a rim of `bone`, `moon` and `stone`, and five embers. (`moon`
  alone is not enough: the accent cap allows 4 px of it in so small a frame.)
- His dash trail is the plain `dash_trail`; he has no afterimage (`ghost: null`) and no new look (`dashLook: null`).
- The icons of the site (`ICON_WISP` in `tools/gen_assets.py`) keep the 16x16 Wisp without a crown: 16x18 does not fit a favicon.

## Placement

- **Feet line.** The bottom row of the frame is where the feet touch the ground: it lies 4 px below the sim position for
  every size. A pose may lift off the row (a jump, the Wisp's flame); it never needs room below it.
- **Centred.** The body stands on the middle of the frame (between the columns w/2 - 1 and w/2). Weapons, cloaks and the
  shield may reach to one side; the body does not move over to make room for them.
- **Even width and height**, so every anchor is a whole pixel.
- The shadow (`hero_shadow` 12x6, or the skin's own) lies 5 px below the sim position. The guard pips, the GUARD label and
  the dash chevron move up with the height (`pipsY` = 3 - h, `labelY` = -2 - h, `chevronY` = 6 - h/2). The parry zone, the
  Knight's arc (radius 23), the pulse ring and the dash effects stay round the sim position.
- **The dash chevron** runs on a circle with a radius of 10 px (`chevronAt`, `src/render/heroViews.ts`), which fits a hero
  16 px high. The Wisp (18 px) takes `chevronY` 2 px higher than the rule: facing up the arrow stands above his crown, facing
  down it lies under his feet (`docs/screenshots/hero_views/skin_wisp_chevron.png`). On a 24 px hero
  who shows it (the Mage) no `chevronY` clears both the head and the feet: his row has a larger vertical radius (`chevronRY`: 16).
  The arc heroes (the Knight, the Monk) have no chevron: the ends of their zone show the aim.

## Legs in a run

A hero who shows legs must show how they move, at 1x, in every view (`STRIDE`, `_run_leg` in `tools/nglib/knight.py`;
`tests/hero_art_knight.test.ts` holds the Knight to it; the Monk's robe hides his on purpose):

- **Both legs, always.** Cloak, tabard and shield end at least 2 px above the soles while he runs (the run may have its own shorter
  cloth), and a dark gap divides the feet.
- **Two values.** One leg is lit (bone), the other one palette step darker (moon). In the side view the near leg is the lit one; from
  the front and from behind it is the leg that stands on the ground, so the light jumps from foot to foot with every step.
- **Four beats**: contact, passing, contact on the other leg, passing; the body is 1 px higher in the passing frames. Side: at least
  3 px between the feet at the contact; a foot on the ground only goes back, 1 to 4 px a frame, a foot in the air only comes forward,
  at most 8 px a frame. Front and back: the passing foot is 2 px off the ground.
- **A light boot**: a light rim, a shaded toe. The feet stand on the black contact shadow, where an all dark sole disappears.

## Facing and light

- The side view faces RIGHT; the game mirrors it when the hero goes left. Front and back are never mirrored.
- **The light comes from the top-left in every view** (the moon). The mirrored side view is lit from the wrong side: keep
  the rim light soft enough that it does not show.
- What the game shows (`pickFacing`, render-only): moving = the movement; standing = the last view; a parry = the aim at the
  press, held while the pose is shown; a dash = its direction. The larger axis wins, and another axis needs 1.25x to take over,
  so a diagonal never flickers. The Knight's shield is on the side of the aim: in the parry's front view it is towards the
  player, in the back view beyond the body.

## Colours

One rule for every sprite whose name starts with a skin's prefix (`tools/validate_palette.py`), per frame, as a share of the
opaque pixels:

- never `violet`, `violet_dark` (parryable), `blood`, `blood_dark` (unparryable), `teal` (Slow Time), `fern`, `loam`, `mist`
  (ground only);
- the decor-only `earth`, `dry`, `moon` only as small accents: at most 10% together;
- `amber` + `ember` + `gold` up to the cap of the skin (`HERO_WARM_MAX`), on the living rows. The death and the effect
  sprites (`knight_bash`, `knight_cloak_trail`) have no cap.

| Skin | Warm cap | Measured |
|---|---|---|
| knight | 0.22 | 0.178 in `knight_parry` |
| wisp | 0.68 (his crown lowered it from 0.737) | 0.670 in `wisp_pulse` |
| mage | 0.12 | 0.100 in `mage_blink_up` |
| monk | 0.06 | 0.025 in `monk_idle`, 4 pixels and the glint |

The Monk is ash-gray, and the palette has no neutral gray between `stone` and `bone` (`moon` is blue and an accent): his robe is
pleated, narrow folds of `bone`, `stone` and a little `moon` (at most 8.0% of a frame) that the eye mixes to gray. Do not paint
it in plain `stone`: that reads as a navy suit (the rejected first pass). `tests/hero_art_monk.test.ts` compares him with the Mage.

No skin has an exception (`HERO_LEGACY` is empty since the 24x24 Knight).

Readability (`tools/check_readability.py`): the body of every `<skin>_idle` (all pixels but the `bg0` outline) must have a
contrast of at least 4.0 against the floor everywhere in the arena, also over his glow.

## Atlas room

`assets/atlas/nightgrave.png` is 512 x 2048 since stage H0 (it was 512 x 1024). Three sets of 71 frames (Knight 24x24, Mage
16x24, Monk 20x20) are 96,560 px, 105,861 with the 1 px gaps; at 1024 only 68,324 px were unused, 38,192 with the gaps. With
all three added the packer uses 1225 rows of the 2048 (1008 with stage H0, 1073 with the Mage, 1136 with the Monk; the boss scene took the rest; the new Wisp's crown is counted in `npm run assets`). The build stops
if the atlas would grow again: more texture memory is a decision, not an accident.

## In the hero menu

Whole scales only: the largest that fits the 32 px box (a phone row) and the 48 px box (the desktop page); the feet stay on
the bottom of the box. Heights on the screen, in game px:

| Skin | Phone row | Desktop page |
|---|---|---|
| knight 24x24 | 1x = 24 | 2x = 48 |
| wisp 16x18 | 1x = 18 | 2x = 36 |
| mage 16x24 | 1x = 24 | 2x = 48 |
| monk 20x20 | 1x = 20 | 2x = 40 |

## Adding the art of a skin

1. Draw it in `tools/nglib/` (like `heroes.py`): a `SPRITES` dict of functions returning lists of frames; add the module to
   `gameplay_sprites()` in `tools/gen_assets.py`.
2. Register the rows in `tools/nglib/spec.py`:
   `**hero_set("mage", 16, 24, {"idle": 6, "run": 8, "cast": 4, "blink": 3, "death": 8})` (it adds the `_dn` / `_up` rows;
   `views=("side",)` while only the side is drawn).
3. `HERO_VIEWS` in `src/render/heroViews.ts`: `available: true` (`tests/hero_views.test.ts` compares it, the size and the frame
   counts with the atlas). A skin whose size is not in its row
   yet also needs `size`, `pipsY`, `labelY`, `chevronY` ("Placement") and `menuScale` ("In the hero menu").
4. Frame rates come by rule (`heroRate`): `_dn` / `_up` play at the rate of the side animation. A skin without rows of its own
   in `ANIM` (`src/render/assets.ts`) uses the defaults of `heroViews.ts`; add side rows there only to change the rate.
5. `npm run assets`, then `npm test`. `tests/fixtures/atlas_frames.json` (every frame of before stage H0,
   the Knight's since his new art) and
   `tests/fixtures/look_production.json` protect the production look: they change only in a stage that is meant to change
   what a player sees (`RECORD_LOOK=1`; last: release 0.11.0). `look_dark.json` holds the look with every switch off and is
   not recorded again. `fx_ghost_knight`, the afterimage of the effects layer before the new dash looks, is cut from the Knight's
   dash frame and has its size.
6. Not covered by the table: the chain coils of the Toller (`chain_wrap_*`, 16x16, 4 px above the sim position). In a preview
   without `newHeroes` the Monk's skin borrows the Knight's afterimage and cloak trail; the game gives him his own ink cloud, which must cover every pixel of `monk_dash`, `_dn` and `_up`, and the gold of its eye lies on theirs
   (`src/render/dashArt.ts`; `tests/dash_fx.test.ts` fails when they are redrawn). The Mage has no afterimage: she jumps, only the motes stay behind.

## When a pose is shown

`src/render/heroPose.ts` picks the pose once per SIM tick, never per render frame: the same run shows the same poses at 60, 90,
120 and 144 Hz (`tests/hero_pose_rates.test.ts`).

- **Run**: he moved more than 0.3 px in the last tick, or in the one before it (one still tick does not flip the pose). While
  the game is paused he stands.
- **Parry**: every frame at the rate of its animation, counted in ticks, plus the hit pause (`hitPause`, 60 ms = 4 ticks) on a
  hit at any moment of the pulse; the last frame waits if the pulse is longer. Only a dash or a death ends it early.
- The loops (idle, run, dash) run on the render clock: which of their frames is shown on a tick is not fixed.

A skin becomes a HERO (selectable, with rules) only through CLAUDE.md "Adding a hero": that is a rules change.

## Review

`python3 tools/hero_sheet.py` (part of `npm run assets`, deterministic, checked by `tools/check_repro.py`) writes
`docs/screenshots/hero_<skin>/` for every skin that has frames, under 600 KB each:

- `sheet.png`: every frame at 8x, one labelled row per animation and view, then the skin's effect sprites. Look for jumping pixels, a drifting centre, feet
  off the bottom row.
- `squint.png`: the squint test. One frame per pose on the arena floor at 3x and 1x, next to the idle of every other hero, and
  the side poses at 1x in the dark corner. Step back and half close your eyes: each pose, and each hero, must be told from
  the others by its shape alone.
- `anim.gif`: the poses in motion at 4x.

In the game: `npm run dev`, then `http://localhost:5173/?skin=<skin>&hero=knight&hitbox=1&play=1` (docs/FEATURES.md "Dev
preview"; `docs/screenshots/hero_views/skin_wisp_hitbox.png` shows the Wisp over the Knight, with the hurtbox;
`skin_mage_poses.png` and `skin_mage_toller.png` beside it show the Mage, `skin_monk_*.png` the Monk, `skin_knight_*.png` the
Knight. Screenshots of the game go there: a `hero_<skin>/` folder
holds generated files only, `check_repro.py` refuses any other).
