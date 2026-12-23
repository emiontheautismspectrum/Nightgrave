# Hero art: the contract

For every stage that draws a hero. Since stage H0 a hero sprite may have any even size and up to three facings; the code
reads both from one table (`HERO_VIEWS` in `src/render/heroViews.ts`). The palette, the outline and the general rules are in
[ASSETS_SPEC.md](ASSETS_SPEC.md); this file adds what is special about heroes.

**A skin is only a look.** The rules of a run come from the sim's hero (`HERO_IDS`: knight, wisp; append only, its index is
the replay byte). A skin never enters the sim, a replay, a score or the fingerprint. **The real hurtbox is a circle of 3 px
(`TUNING.hero.radius`) round the sim position, whatever the size of the sprite** (`?hitbox=1` draws it): a bigger hero is
not easier to hit, so the art must not promise a bigger body than it needs.

## Skins

| Skin | Frame | Facings | State |
|---|---|---|---|
| `knight` | 16x16 today, **24x24** with his new art | side, front, back (front and back not drawn yet) | in the game |
| `wisp` | **16x18** (was 16x16) | omni (one set) | in the game, with his new art (`tools/nglib/wisp.py`) |
| `mage` | **16x24** | side, front, back | drawn (`tools/nglib/mage.py`); a look only, dev preview `?skin=mage` |
| `monk` | **20x20** | side, front, back | drawn (`tools/nglib/monk.py`); a look only, dev preview `?skin=monk` |

## Frames

| Animation | Frames | Views | Sprite names |
|---|---|---|---|
| idle (loop) | 6 | side, front, back | `<skin>_idle`, `_idle_dn`, `_idle_up` |
| run (loop) | 8 | side, front, back | `<skin>_run`, `_run_dn`, `_run_up` |
| parry (once) | 4 | side, front, back | `<skin>_parry`, `_parry_dn`, `_parry_up`; the Mage's is `cast`: `mage_cast`, ... |
| dash (loop) | 3 | side, front, back | `<skin>_dash`, `_dash_dn`, `_dash_up` (the Monk's plays once, at 15 fps); the Mage's is `blink` (played once, at 15 fps: its 3 frames fill the 0.2 s of a dash): `mage_blink`, ... |
| death (once) | 8 | side only | `<skin>_death` |

- One set = 71 frames: side 29 (with the death), front 21, back 21. `_dn` = front (he walks down, towards the player),
  `_up` = back. A front or back animation has exactly as many frames as its side animation: a turn keeps the frame index.
- The Mage's effects (side only, no pose): `mage_ward` 24x24 4f (loop: the glyph her parry will leave on the ground, not used by
  the game yet) and `mage_blink_flash` 16x16 3f (once: the motes where she vanished, her `dashTrail`).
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
- His dash trail is the plain `dash_trail`; he has no afterimage (`ghost: null`).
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
- **The dash chevron** runs on a circle with a fixed radius of 10 px (`drawChevron`, `src/render/GameScene.ts`), which fits a hero
  16 px high. The Wisp (18 px) takes `chevronY` 2 px higher than the rule: facing up the arrow stands above his crown, facing
  down it lies under his feet (`docs/screenshots/hero_views/skin_wisp_chevron.png`). Known limit: on a 24 px skin that shows the
  chevron (the Mage) no `chevronY` clears both the head and the feet; the vertical radius has to grow with the height.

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

| Skin | Warm cap now | With the new art |
|---|---|---|
| knight | 0.049 (measured 0.039) | 0.22 |
| wisp | 0.68 (measured 0.670 in `wisp_pulse`; 0.737 before his crown) | 0.68 |
| mage | 0.12 (measured 0.100 in `mage_blink_up`) | 0.12 |
| monk | 0.06 (measured 0.025 in `monk_idle`, 4 pixels and the glint) | 0.06 |

The Monk is ash-gray, and the palette has no neutral gray between `stone` and `bone` (`moon` is blue and an accent): his robe is
pleated, narrow folds of `bone`, `stone` and a little `moon` (at most 8.0% of a frame) that the eye mixes to gray. Do not paint
it in plain `stone`: that reads as a navy suit (the rejected first pass). `tests/hero_art_monk.test.ts` compares him with the Mage.

One exception from before the rule: `knight_death` has 8 px of `blood_dark` (`HERO_LEGACY`). The new Knight removes the row.

Readability (`tools/check_readability.py`): the body of every `<skin>_idle` (all pixels but the `bg0` outline) must have a
contrast of at least 4.0 against the floor everywhere in the arena, also over his glow.

## Atlas room

`assets/atlas/nightgrave.png` is 512 x 2048 since stage H0 (it was 512 x 1024). Three sets of 71 frames (Knight 24x24, Mage
16x24, Monk 20x20) are 96,560 px, 105,861 with the 1 px gaps; at 1024 only 68,324 px were unused, 38,192 with the gaps. With
all three added the packer uses 1218 rows of the 2048 (1008 with stage H0, 1073 with the Mage, 1136 with the Monk, 1140 with the new Wisp; 1147 with the effects of the boss scenes, which came after that count). The build stops if the atlas would grow again: more texture memory is a decision, not
an accident.

## In the hero menu

Whole scales only: the largest that fits the 32 px box (a phone row) and the 48 px box (the desktop page); the feet stay on
the bottom of the box. Heights on the screen, in game px:

| Skin | Phone row | Desktop page |
|---|---|---|
| knight 16x16 (today) | 2x = 32 | 3x = 48 |
| knight 24x24 | 1x = 24 | 2x = 48 |
| wisp 16x18 | 1x = 18 | 2x = 36 |
| mage 16x24 | 1x = 24 | 2x = 48 |
| monk 20x20 | 1x = 20 | 2x = 40 |

## Adding the art of a skin

1. Draw it in `tools/nglib/` (like `heroes.py`): a `SPRITES` dict of functions returning lists of frames; add the module to
   `gameplay_sprites()` in `tools/gen_assets.py`.
2. Register the rows in `tools/nglib/spec.py`:
   `**hero_set("mage", 16, 24, {"idle": 6, "run": 8, "cast": 4, "blink": 3, "death": 8})` (it adds the `_dn` / `_up` rows;
   `views=("side",)` while only the side is drawn). For the Knight, replace his old rows and set his cap to 0.22.
3. `HERO_VIEWS` in `src/render/heroViews.ts`: `available: true` (`tests/hero_views.test.ts` compares it, the size and the frame
   counts with the atlas). For the 24x24 Knight also `size: [24, 24]`, `pipsY: -21`, `labelY: -26`, `chevronY: -6`,
   `menuScale: { row: 1, page: 2 }`.
4. Frame rates come by rule (`heroRate`): `_dn` / `_up` play at the rate of the side animation. A skin without rows of its own
   in `ANIM` (`src/render/assets.ts`) uses the defaults of `heroViews.ts`; add side rows there only to change the rate.
5. `npm run assets`, then `npm test`. `tests/fixtures/atlas_frames.json` (every frame of before stage H0) and
   `tests/fixtures/look_production.json` protect the production look: they change only in the stage that is meant to replace
   the 16x16 Knight (the new Wisp has replaced his rows). That stage also updates, in `tests/hero_views.test.ts`, "the Knight
   keeps the numbers the game had before the table" and "with the atlas of today", and the size of `fx_ghost_knight` in `spec.py` (the afterimage of the
   dark effects is cut from his dash frame).
6. Not covered by the table: the chain coils of the dark Toller (`chain_wrap_*`, 16x16, 4 px above the sim position). The Mage
   and the Monk borrow the Knight's afterimage, the Monk also the Knight's gray cloak trail (`knight_cloak_trail`: look at
   `?skin=monk` when it is redrawn), until they get their own.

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
preview"; `docs/screenshots/hero_views/skin_wisp_hitbox.png` shows the Wisp in his own run (`hero=wisp`), with the hurtbox;
`skin_wisp_poses.png`, `skin_wisp_toller.png` and `skin_wisp_chevron.png` beside it show him in his own runs, `skin_mage_poses.png` and
`skin_mage_toller.png` the Mage, `skin_monk_*.png` the Monk. Screenshots of the game go there: a `hero_<skin>/` folder
holds generated files only, `check_repro.py` refuses any other).
