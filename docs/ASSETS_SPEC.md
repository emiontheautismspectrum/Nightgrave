# Nightgrave asset spec

Goal: a cohesive dark-fantasy pixel-art look, generated entirely by code (Python + Pillow/numpy) in `tools/`.
Output: `assets/sprites/*.png`, one atlas `assets/atlas/nightgrave.png` + `nightgrave.json` (Phaser JSON hash), plus `assets/backgrounds/`.

## Style rules (strict)
- Internal resolution 480x270. Nearest-neighbor only. No anti-aliasing, no gradients, no sub-pixel.
- Fixed 22-color palette (below). Every pixel must use a palette color (a validator script must enforce this).
- 1 px outline in a darker shade of the fill. Light comes from the top-left. Max 3 shades per material.
- Hero and its effects use warm amber/ember. Hostile things use violet (parryable) or blood red (unparryable).
- Everything threatening must read in under 100 ms against the dark floor.
- Glow is baked (additive-looking dithered halo, 1-2 px) or done in a shader. No blur in the sprite files.

## Palette (hex)
bg0 #0b0d12, bg1 #12161d, fog #1c2330, stone_dark #262e3d, stone #3a4558, moss #2b3a2e, forest #0f1a15, bone #d9d2c0,
amber #ffb347, ember #ff7a2f, gold #ffd86b, blood #d12b3a, blood_dark #6e1423, violet #9b6bff, violet_dark #3d2a78, teal #4fd1c5.
Decor-only: moon #7f93b8 (rim light, reflections), earth #2b221d (dirt, roots), dry #5e4b34 (dead grass, bone shadow, bark).
Ground-only (v3): fern #17281f (teal-green floor), loam #2f241c (worn paths, desaturated), mist #1e2d3c (soft moonlit
floor). Darker than first suggested (#2f4a3a / #243447): an L* ladder bg0 3.6, forest 8.0, fern 14.4, mist 17.6, and a blade keeps >= 2.5 contrast on every ground tone. Allowed in
ground tiles/decals, roots, shadows, ferns, grass, leaves, and as small moss/fern accents (<= 10% of pixels) on props;
never in hero, threat, pickup, caster or UI sprites.

Reserved gameplay colors: amber, ember, gold, blood, blood_dark, violet, violet_dark, teal. Arena decor (sprites in the
`arena` group and all arena backgrounds) must not use them. Exceptions: rune glows and portal flames (telegraph frames),
forest eyes, caster sprites and their spawn effects. No red in decor at all: red only ever means "unparryable".
`validate_palette.py` enforces the palette and the reserved-color rule; `check_readability.py` enforces contrast
(violet >= 3.0, blood >= 2.5 against the ground, fog and vignette included) and a calm central zone.

## Asset list (name: size, frames)
Heroes (Knight 24x24, Wisp 16x18; any even size, three facings, new skins: the contract is
[HERO_ART_SPEC.md](HERO_ART_SPEC.md); review sheets `docs/screenshots/hero_<skin>/` by `tools/hero_sheet.py`)
- knight_* 24x24 (`tools/nglib/knight.py`): idle 6f, run 8f, parry 4f, dash 3f, each also `_dn` / `_up`; death 8f
- wisp_idle 8f, wisp_pulse 4f, wisp_dash 3f, wisp_death 8f (16x18, omni, `tools/nglib/wisp.py`)
- mage_* 16x24 (`tools/nglib/mage.py`): idle 6f, run 8f, cast 4f, blink 3f, each also `_dn` / `_up`; death 8f;
  mage_ward 24x24 4f, mage_blink_flash 16x16 3f
- monk_* 20x20 (`tools/nglib/monk.py`): idle 6f, run 8f, parry 4f, dash 3f, each also `_dn` / `_up`; death 8f
- hero_shadow 12x6, hero_shadow_knight 18x8 (soft dither ellipses)
- Board icons (HTML, not in the atlas): `public/icons/hero-<id>.png` 8x8, one per hero of `HERO_IDS`, told apart by the shape alone:
  a helmet, a flame, a pointed hat, an open golden hand (`tools/gen_assets.py`; style `.bp-<id>` in `src/style.css`)

Threats
- orb_small 6x6 2f, orb_large 10x10 2f (violet, parryable)
- rune_shard 8x8 2f (violet)
- blade 16x16 4f spin (blood red, unparryable)
- wraith 16x16 4f, wraith_fade 4f (violet, translucent via dithering)
- The hunts (FEATURES.knot / FEATURES.briar, still DARK; docs/FEATURES.md). Live since 0.11.0 are only the roots and the edge
  mark, as the Thorn Mother's hedge:
  - hex_knot 12x12 4f: a stationary HOLLOW violet ring (never a filled orb) with four 2x2 bone fuse pips at N/E/S/W;
    frame i has 4 - i pips lit (the burnt ones violet_dark). The pips ARE the fuse: no number is shown.
  - briar_tile 8x8 2f (blood): ROOTS, not flat vines (U3 restyle; the keys stay briar_*): a sinuous root 6 px thick in
    the shape of the clearing's ground roots, blood_dark bark around a blood core, rootlets ending in glowing blood
    tips, seamless along the band (period 8); turned 90 degrees for a vertical line; frame 1 shifts the twist (the
    roots creep). briar_post 8x12 (blood, bone glint): a thick root curling up out of the ground at each side of the
    gap. The same sprites draw the briar line and the Thorn Mother's hedge.
  - edge_gap 5x5 (bone diamond): on both arena edges the gap passes, from the line's first tick; in the zoomed phone
    view the same bone colour marks an off-view gap on the window edge (bone = safe passage).
  - Readability: hex_knot is checked as violet, briar_tile and briar_post as blood (`check_readability.py`).

Effects
- parry_pulse 24x24 4f, parry_spark 4x4 8f, dash_trail 16x16 3f, hit_flash 16x16 2f
- death_burst 32x32 6f, ember_particle 2x2 4 variants, pickup_glow 16x16 4f

Bosses
- eye_sentinel 48x48: idle 4f, charge 3f, hit 2f, death 6f; eye_beam segment 16x4 2f
- boss_bar 384x10 frame (9-slice style; segments drawn in code, max 15)
- The new bosses (live since 0.11.0, FEATURES.bosses; tools/nglib/bosses2.py; body rule as above:
  dark stone, forest, moss, bone, violet_dark; bright violet only in the cast frames' glow):
  - thorn_mother 48x64 (redrawn in the boss art stage, below): idle 6f, cast 4f, lash 4f, hedge 4f, hit 2f, death 6f,
    sink 6f, emerge 6f. Her chest core (row 22) is at the sim position; she rises out of the ground at the intro (the emerge row).
  - toller 40x56: idle 4f, cast 4f, hit 2f, death 6f, and (boss art stage) tp_out 4f, tp_in 4f, throw 4f, strike 4f. A tall robed figure with a bell for a head and hanging chains;
    the idle frames are the bell's swing (centre, right, centre, left), chosen from the fight's 30-tick beat so an
    extreme falls on every beat; the clapper strikes on the cast frames. The bell's lip is at the sim position.
  - root_bloom 16x16 4f (violet): a ground bloom opening over the wind-up (it bursts into violet shards); fully lit
    while a launched bloom waits for its turn.
  - bell_ring 32x32 4f (bone): a thin ring widening from the bell on every toll beat (the rhythm, readable muted).
  - Telegraphs drawn in code: the pendulum's and the lash's thin start lines (blood_dark -> blood), the knell's
    shrinking red ring, the hedge's stirring red roots at her feet.
- Boss art (stage ART-B, live since 0.11.0; tools/nglib/{layers,thorn_queen,lich_king,toller_fx}.py; `src/render/bossArt.ts`
  picks the look and the frame from the sim state alone, the same whatever rules a run has). The Eye is the old one. The first
  Lich, `lich_mage_*`, left the generators and the atlas with 0.11.0. The concepts in docs/art_refs/ are REFERENCE ONLY (proportions, silhouette,
  costume, mood): no sprite pixel is a resampled or quantized copy; every frame is built from drawn parts in code
  (`tools/nglib/layers.py`: named layers, per-layer offsets, per-row shifts), and `tools/boss_sheet.py` writes the
  review sheets (frames at 4x beside the reference, a 1x squint band, GIF strips) to docs/screenshots/boss_art/.
  - Depth: a body sorts among the props by its hem (the Lich by the hem of his cloak, the Eye hovers over everything), but it never hides
    a threat or the hero: shots, blooms, hedges, sigils, casters and he are lifted just above any body they come near, in their own order
    (`src/render/overBoss.ts`; before / after: docs/screenshots/over_boss/). So a body may be as tall and as solid as it likes.
  - Thorn Mother (keys `thorn_mother_*`, replaced in place), a forest queen. KEPT from the concept: the crown of
    thorns as a clear silhouette, a pale delicate face (hand-drawn: lashes over gold eyes, dry lips, a tapering chin),
    long hair, bare slim shoulders and waist, thin arms wound with thorn vines, a glowing chest core, a root-and-leaf
    gown widening to the ground, roots spreading at the hem. Colours: bark and roots = earth / dry; leaves and hair =
    forest / moss with a few fern accents; skin and thorn tips = bone (shadow: dry); eyes, chest core and one crown
    glint = a few gold / amber pixels (<= 2%); cast glow = violet (the core and her hands). DROPPED: the red roses,
    berries and red leaves (red = unparryable). Rows: idle (hair and the gown's lower rows sway by per-row offsets,
    she breathes, a gold glint travels over the crown, the core pulses), cast (arms and root-vines rise, the core
    flares violet), hedge (arms down to the ground, roots at her feet; no violet: the hedge is red, its cue is drawn in
    code), sink (she is pulled down behind the ground line, root tips rise round her), emerge (the reverse, a burst of
    root tips), hit, death (the leaves wither from the hem up, she bows and crumbles).
  - Lich King (NEW keys `lich_king_*`, 40x64: idle 6f, cast 4f, grasp 4f, hit 2f, death 6f, teleport_out 4f,
    teleport_in 4f), a skeleton king, tall and thin. KEPT: the jagged crown, teal-lit eye sockets, pale hair, the open
    ribcage, pointed shoulders, the tattered cloak with pale ribbons and a rune tabard, a bone staff with a teal flame
    in its forked head, a teal flame in the raised free hand, no legs: a trailing tail of teal smoke. Colours: cloak =
    stone_dark / stone / fog with a few mist pixels in one fold; ribbons, hair and rim light = moon; skeleton, crown
    and staff = bone (shadow: stone); flames and smoke = teal, dithered (a solid core, a checkered middle, a Bayer
    edge; no partial alpha). NO violet and NO red on the body: violet sparks only on the cast row, red ground cracks
    only on the grasp row (he plants the staff). Anchor: the sim position is row 36, so the
    crown tip is 36 px above it and the cloak's hem 4 px below it; the smoke tail trails
    below the hem. Teal vs the Slow Time pickup: the flames sit on his own silhouette
    (in the staff's fork, in his claws) and the tail is 3-4x the pickup's size; the pickup is a small bone-framed
    hourglass with a glow ring.
  - Overlays and effects: lich_king_soulfire 40x40 6f (violet embers circling in over his chest: the soulfire
    wind-up), bone_hand 16x16 4f (a skeletal hand rising from the ground), grasp_crack 24x24 4f (the red ground crack
    ring closing round it: blood_dark, then blood), chain_iron / chain_violet 8x8 2 variants (a link seen flat, a link
    seen edge-on; laid alternately along the chain, never rotated; IRON = stone with bone glints, PARRY-BREAK =
    violet), chain_wrap_iron / chain_wrap_violet 16x16 2f (two coils round the bound hero).
  - The Toller's RING (peal / echo) is rasterised at runtime, pixel-exact, like the shell's stick parts (its radius
    changes every tick): a band as thick as the lethal one (2 x halfWidth = 4 px): a blood_dark outer edge, a 2 px
    blood core, a checker-dithered blood_dark inner edge; at a cut gap the band's edges tear (an ordered dither thinning
    over 8 px of arc) while the core stays solid up to the cut, and the gap itself is empty (it never looks wider than
    it is). Its
    wind-up stays the red ticks round the bell; an echo beyond the arena keeps the bone ticks on the border.
  - Colour language of the wind-up rows (`CAST_ROW` in src/render/bossArt.ts): a violet glow only announces a
    parryable attack. The red attacks wind up on rows without violet: the Thorn Mother's `hedge` and `lash`, the Lich
    King's `grasp`, the Toller's `strike` (pendulum, knell, peal, echo); the chains use `throw`. Their red cue is the
    code-drawn telegraph. The bone hands and their crack rings are drawn above every prop (a tree never hides them).
  - Still drawn in code (telegraphs): the pendulum's and the lash's start lines, the knell's shrinking ring, the
    hedge's red roots at her feet, the chain spot's circle, the spawn-point circles.
  - Render motion (render-only, whole pixels, never a rotation or a scale; off with EFFECTS LOW): the Eye leans 1-2 px
    against its velocity, the Thorn Mother breathes (in her idle row), the Lich's cloak rows flutter (in his frames),
    the Toller's bell swings on the beat (unchanged); the 2 px bob of the drifting bodies is unchanged.
  - Validators: `validate_palette.py` checks the colour language per row (no red on a boss body, bright violet only on
    cast rows, teal only on the Lich King, gold / amber <= 2% and only on the Thorn Mother, ground-only accents <= 10%
    on the two redrawn bodies); `check_readability.py` checks the body of every boss against the floor (>= 2.0, the
    weakest body before this stage) and sweeps the violet / blood effect sprites like projectiles;
    `check_repro.py` builds everything twice in fresh processes and compares the hashes with the files on disk.
  - Atlas: 512 x 2048 (512 x 1024 until stage H0 made room for the hero sets, `ATLAS_HEIGHT` in tools/gen_assets.py:
    no frame moved, +2 MB of texture memory). The frames of the boss art are stored trimmed to their opaque box (`ATLAS_TRIM` in
    tools/gen_assets.py; Phaser restores the full frame); every other sprite, tile and shell part is stored whole.

Pickups
- pickup_slow_time 12x12 4f (teal hourglass), pickup_double_score 12x12 4f (gold "x2" rune)

Arena v2 (480x270; layout + seeds in `tools/arena_layout.py`, composed by `tools/gen_arena.py`)
- Backgrounds: forest_far, forest_mid (tileable, parallax), forest_near (overhang ring), arena_ground (forest floor, soft
  edge, decals, ritual rune inlay, baked prop shadows), fog_overlay 256x256, vignette. Placed props:
  `assets/data/arena_props.json`; sim layout (arena, portal, hollows, runes): `assets/data/arena_layout.json`.
- rune_glow_0..7 11x11 4f: frame 0 dim carved stone (rest, never violet); frames 1-3 violet telegraph.
- Decor variants (2 frames = 2 shade swaps; flips per instance): gravestones (intact, broken, crosses, slabs, half-sunk),
  dead trees, bones, skulls, grass, thorns, stones, roots, leaves, mushrooms, short fence fragments, gas lamps,
  fallen weapons, workshop props.
- Landmarks: giant_tree (colossal, ~72 px trunk) + giant_tree_crack 4f + glow_mushrooms 3f, rune_sword (ornate, 40+ px
  blade, 4f low pulse) + rune_sword_base; gallows_tree + gallows_cage 4f + crow 4f; hunter_wagon 56x40 3f; cursed_well +
  well_wisp 6f; hunter_cabin + cabin_smoke 6f + cabin_window 3f; portal_altar + altar_flame 4f / altar_flame_tele 4f
  + altar_chain 2f. (v3 removed the beast ribcage and the horse skeleton.)
- Casters: shade 16x20 (idle 4f, rise 6f, cast 3f, dissolve 6f), stalker 20x24 (idle 4f, emerge 6f, cast 3f, vanish 6f),
  portal_ignite 40x40 4f, portal_smoke 24x32 6f, forest_eyes 8x4 3f (rest + bright 2f), forest_leaf_ash 16x16 6f.

Arena softness rules (v2, refined in v3; everything in the arena group)
1. Value hierarchy: ground darkest, props mid-dark, threats/pickups brighter, hero brightest. No bone/moon-bright pixels
   in props except landmark accents (<= 2% of that landmark's pixels). Prop outlines are a DARKER shade of the fill.
2. No fine dithering anywhere in ground, forest, fog, vignette; large flat tonal patches. Coarse 2x2 only on the fog edge.
3. Ground (v4) = an old ruined STONE COURTYARD being reclaimed by the forest (supersedes the v3 forest floor).
   Ground colour ramps (relative luminance, darkest first; one step = the next colour in the same ramp):
   STONE bg0 < bg1 < fog < mist < stone_dark; MOSS forest < fern; SOIL earth < loam.
   Brightness cap inside the arena rect: no ground or decal pixel brighter than stone_dark; `stone` and `moss` are
   never used in the ground (they stay allowed on props). Only exception: tiny `moon` glints on the 2 puddles and on
   the glowing mushrooms.
   Stones: large irregular flagstones (20-44 px) from relaxed seeded Voronoi cells (no bricks, no grid, T/Y joints, no
   long straight seams, no "+" crosses), <= 2 flat tones per stone within one step, neighbours differ by <= 1 step in a
   calm irregular rhythm; joints 1-2 px one step DARKER than the stone (never lighter, joint/stone contrast <= 1.35);
   a 1 px lit top-left edge on <= 15% of stones, one step lighter, never above the cap. Some stones broken, a few
   missing (soil/moss showing), some sunken or tilted (1 px darker bottom-right edge).
   Value structure from large flat shapes: lit zone (upper-left, altar, left of centre), mid zone, shade zone
   (bottom-right, forest edge, under the giant tree); 3-4 diagonal moonbeam patches (stones one step lighter); a wide
   top-left -> bottom-right falloff; flat cast shadows under props (lower-right, 40-60% of the prop width, one step darker).
   Zones: calm centre = the largest stones (36-44 px), fog/mist only, bg1 joints, <= 4 hairline cracks, one step darker
   than its surroundings, faint rune circle; mid ring = medium stones, fern moss in joints/corners, sparse cracks, a few
   sunken stones, 2-4 broken slabs; edges and under trees = stones fragment and sink, fern moss, soil, needle specks and
   root tendrils take over, forest floor along the forest edge; boundary = a broken low curb (fragments with gaps),
   forest floor beyond it, one step darker outside the rect; altar plaza (r ~40 around the altar) = stones laid in a
   subtle concentric pattern, 2-3 slabs with faint carved rune lines; cobble path (8-14 px cobbles, one step darker than
   the flagstones) from the altar to the cabin around the gallows, plus a short branch toward the well; giant tree roots
   lift and crack the flagstones around its base.
   Details (low contrast, clustered): <= 12 hairline cracks (<= 4 in the calm centre), fern moss patches 8-20 px,
   <= 25 joint weeds (ground decals, not props), 3 leaf-litter clusters, needle specks in shade, <= 2 small puddles.
4. Density budget in the arena rect: small decor <= 25, non-landmark trees <= 6, gravestones 8-12 (never overlapping),
   bones/skulls <= 4 and only near the altar and graves, >= 45% of the arena free of prop boxes.
5. Soft edge (moss, roots, half-buried ring stones); ground just outside the rect slightly darker.
6. Forest ring: 3 parallax layers of real tree silhouettes (tapered trunks with branches, varied widths and heights; no
   rectangles, no round blobs) in 3 flat tones with flat translucent mist bands; branches overlap the cabin, the wagon and
   the arena edges in the overhang layer (thin, fading like props when an actor is near).
7. Landmark animations at low amplitude; at most 4 animated landmarks in any 200x120 window.
8. Translucency 35% (45% for props wider than 40 px), render-only.
9. Giant tree (v3): base centre (380,118), ~72 px trunk with deep grooves and knots, a thin pale glowing crack (4f), 6-8
   sinuous roots as ground relief (lit top-left edge, dark underside, 60-110 px, tips at x >= 320), 5-7 tiny pale glowing
   mushroom clusters in root crevices (3f); crown in the forest layers; one tone darker than v2.
10. Small trees (v3): 5 variants 28-44 px (leaning, forked, broken top, hanging vines, low and twisted): thick tapered
   trunk in 3 flat tones, 3-6 sturdy branches ending in clustered twig masses, knotted base with root flares.
11. Wagon (v3): gothic hunter's wagon ~56x40 in 3/4 view: arched dark-wood box, spiked roof rail, two tall leaf-shaped
   windows, iron-banded planks, two large spoked wheels (one broken), shafts on the ground, one hanging lantern (3f),
   torn cloth. No bones.
Noise baseline (re-baselined after the Stage 4 fixups, approved by the author): the stone-courtyard arena with props
measures energy 1.744, busy 31.5% and ground depth 3.00 (std of 32x32 block-mean L*). These absolute values are the
baseline in `check_noise.py` (`ARENA_BASELINE`). A future change fails if it is more than 10% noisier (energy or busy
> 1.10x the baseline) or more than 10% flatter (depth < 0.90x). The older "arena with props <= 1.3x the Stage 0 floor"
and "depth >= 1.5x v3" limits were written for a soft-earth floor and are retired; the like-for-like floor vs Stage 0
(<= 1.3x) and the vs pre-v2 (<= 0.6x) limits stay.
Checks: `tools/check_noise.py` (noise vs Stage 0, the pre-v2 arena and the approved v4 baseline, no fine dither),
`tools/check_layout.py` (budgets, zones, hollows, bones), `tools/check_readability.py` (threats and hero contrast),
`tools/validate_palette.py` (palette, reserved and ground-only colours, bright accents).


UI
- icon_parry 16x16, icon_dash 16x16 (ready/cooldown), panel_9slice 24x24, button_9slice 24x24
- cursor_reticle 9x9 (amber), logo_wordmark (title text in pixel style, uses TITLE constant)
- Font: OFL pixel font via npm (@fontsource/press-start-2p). No bitmap font generation needed.

Shell (the phone-portrait console around the run screen; `tools/nglib/shell.py`, group `shell`, one atlas)
- shell_fill 8x8 (tileable body iron), shell_bezel_h 8x5 2f (top, bottom), shell_bezel_v 5x8 2f (left, right),
  shell_bezel_corner 5x5 4f (TL, TR, BL, BR, mitred), shell_rivet 3x3, shell_screw 5x5, shell_rune 10x10 (engraving),
  shell_grille 4x4 (speaker tile), shell_pause 19x11 (pill), shell_plate_end 4x9 2f + shell_plate_mid 1x9 (title
  plate), shell_cap_l 11x12 2f and shell_cap_s 9x10 2f (PARRY / DASH caps, up / pressed: 9-slice sources whose middle
  row and column are ONE pixel, so any whole-pixel size is exact), shell_lamp 11x11 12f (dash, guard, trail, slow,
  double, ward; off = outlined lens, on = filled lens), shell_glyph 3x5 37f (engraved A-Z 0-9 - for the TITLE plate).
- Assembled at runtime from whole-pixel tiles (src/render/shellParts.ts), never stretched; the round stick parts (well,
  ring, knob) are rasterised at runtime (pixel-exact scanlines) at the layout's radius. Original design: no brand text,
  logos, A / B lettering, D-pad or SELECT / START.
- Colour rule for UI (validate_palette.py): body and bezel only bg0, bg1, fog, stone_dark, stone, bone; amber, gold
  and teal only in the lamps (hero / double score / slow time, as in the HUD). NEVER red / blood (unparryable) or
  violet (parryable) in the shell, no ember, no decor-only (moon, earth, dry) or ground-only colours. The PARRY / DASH
  icons on the caps are not shell art (their ready colours are amber and bone: contrast >= 7.6 on the stone_dark cap).

## Deliverables of the art stage
1. `tools/gen_assets.py` (+ helper modules) that regenerates everything from scratch in one command.
2. `tools/validate_palette.py` that fails if any pixel is off-palette or any sprite breaks size rules.
3. `assets/preview/style_board.png`: one image showing all sprites on the arena at 3x scale for approval.
   `assets/preview/stress_board.png`: hero + ~80 projectiles of all types over the arena at 3x (readability check).
   Arena previews: `arena_board.png` (3x scene), `noise_compare.png` (2x), `squint_test.png`, `translucency_demo.png`,
   `variation_board.png`, `animation_strips.png` (4x), `arena_v3_compare.png`, `ground_closeup.png`, `wagon_closeup.png`.
4. Atlas + JSON consumed by the game through a single `src/render/assets.ts` loader.

## Polish part 1: heroes, reach ring, dash chevron, text
- Knight (redrawn at 24x24, side, front and back: HERO_ART_SPEC.md): great pauldrons, a closed helm with a glowing amber
  slit and a glint in it, a streaming plume, a torn cloak, the sword in the right hand, the kite shield on the left arm; the
  parry pose has a 60 ms render-only hit-stop when it hits. Effects: `knight_bash` 32x32x4 (shield arc flash in the facing direction: bone -> gold with an amber
  edge, then bone/amber metallic chips), `knight_cloak_trail` 24x24x3 (stone_dark/fog cloak streaks + one bone glint; since 0.11.0 drawn only by the preview `?flags=dark`: "The dashes"),
  `dust_puff` 8x8x4 (stone/fog, render-only on sharp turns). The Wisp keeps `parry_pulse` (flare) and `dash_trail`
  (flame streak).
- Parry reach ring (the heroes with a full ring: the Wisp and the Mage): a 1 px amber circle at 45% alpha at the hero's own parry
  radius (read at runtime, so it follows any tuning change), shown only while the parry is active.
- Dash chevron (the same two): a 6 px amber triangle with a dark notch, ~10 px from the hero centre, pointing where a dash would go
  (the sim's own dashDirection); 100% when the dash is ready, 35% on cooldown, hidden during the dash.
- Text: Phaser BitmapText from `public/fonts/px8.png` (tools/gen_font.py: Press Start 2P at 8 px, no anti-aliasing,
  Latin + Greek + Cyrillic; 16 px = 2x nearest); white glyphs tinted to palette colours.

## The dashes of the Knight and of the Monk

Live since 0.11.0: they came with the new heroes and share their switch, `FEATURES.newHeroes`. Without it (now only the dev preview
`?flags=dark`) every dash is the old one: `knight_cloak_trail`, with effects v2 also `fx_ghost_knight` and the pale streak, and the shield
or arc of the Knight's zone all the while.

`src/render/dashFx.ts` (all rules and numbers, `DASH_FX`), `dashArt.ts` (the clouds), `shieldArt.ts` (the golden shield, shared with the
magic shield) and `dashFxView.ts` (draws them). Drawn in code, whole pixels, the same with and without effects v2, for a hero in his OWN
skin (`HeroView.dashLook`). The Wisp's flame (`dash_trail`) and the Mage's motes (`mage_blink_flash`) are untouched. A picture only: nothing
of it blocks, destroys or changes anything. Every tick of it is a function of the sim state: frozen in a pause, the same at every
refresh rate. A parry, a death, a restart or another hero ends it at once. Pictures: `docs/screenshots/dash_fx/`
(`node tests-e2e/dash_shots.cjs`).

- **The Knight: the shield ram.** The golden shield (the art of the magic shield, one of eight views) comes forward: 6, 11, then 14 px ahead
  of his chest along the dash. In front of his body; dashing up the screen, behind it. While it is shown there is no shield at the edge of
  his zone, neither the golden one nor the old violet arc: never two (a pulse pressed before the dash is shown to its end first). Five
  speed lines behind him, four short strokes where the air splits round the shield, two silhouettes of his own dash frame (2 and 4 ticks
  behind him, 36% and 18%, solid) and dust that lies where his feet were for 7 to 13 ticks. No line is longer than the way he came, and
  none is left when a wall has stopped him. After the dash the shield fades within 6 ticks where it is. No arc, no ring, no glow.
- **The Monk: the ink cloud**, of the family of the palm (ink outline 1 px, white top, light body, grey underside, small curls; opaque
  pixels, no blur, no dither). Balls on tick 1, shut on tick 3; only the gold eye and a dome of the head, a tone darker, are drawn into
  it. Three looks: from the side, his face (down), the knot of his band (up).
  - INVARIANT: once the dash i-frames are over nothing lies over him. `cloudAt` answers from `dashInvuln` and `dashTicks` of the sim, never
    from a fixed number. The i-frames (0.12 s) end before the dash (0.2 s): for the rest of it the same cloud flies BEHIND him, on the floor
    and one shade darker, so that his pale robe stands out.
  - A puff every 18 px of the way, gone within 13 ticks. After the dash the cloud breaks into six balls that drift apart and are gone within
    8 ticks; they lie on the floor too, under him.
- **Never over a threat.** What lies on the floor is below every telegraph. The shield and the shut cloud stand in the y-sorted world with
  his body, so a depth alone would let them cover a shot higher up the screen: both layers are CUT OUT 4.5 px round every projectile,
  pickup and parry spark (16 ticks), and round every telegraph, sigil, beam, caster and boss (`FloorInk`, `figures: 'all'`).
- Low effects, reduced flashes or reduced motion: the Knight has the shield only; the Monk a smaller cloud, shut at once, no puffs, no balls.
- Checks: `tests/dash_fx.test.ts`.

## The palm and the ward (stage H3, live since 0.11.0; preview one hero with `?hero=monk` or `?hero=mage`)

They are the only way to read these two parries, so they do not belong to effects v2: they look the same with and without it and are
never hidden by a setting (steadier with reduced flashes or motion). Drawn in code on the floor, whole pixels, a pure half with
all numbers and a thin view; under every telegraph, threat, pickup, prop and the hero. Dark (never gone) within 4.5 px of a threat
or the pickup, so nothing bright lies on violet or red. A prop over them turns translucent. No violet, no red, no teal.

- **The palm** (`src/render/palmArt.ts` the drawings, `monkPalm.ts` the strike and all numbers in `PALM`, `palmView.ts`): ONE large
  open hand, five fingers up the screen, that flies out along the aim and pushes the shots away. Black-and-white ink: bright planes,
  hard creases, sparse hatching in one grey, a heavy dark outline, light from the top left, a string of prayer beads round the wrist;
  90% opaque. For every later change: never gold, violet, red or teal, no glow, no arc, ring or edge line, and no symbol or lettering
  of any kind on or round it.
  - It SHOWS the strike and is not the zone: the sim destroys shots anywhere in the 90 degree cone from tick 1 on. Every shot keeps
    its own hit feedback. With the skilled bot (200 Hard seeds, 9622 shots) 34% of the shots die more than 4 px away from the place
    where the hand strikes: 11% of those of the first tick (seven in ten die on it), 91% of the later ones, because the zone follows
    his live aim and the hand does not. Against the hand as drawn on that very tick (edge of the shot to its nearest pixel) it is
    49% (30% and 95%); it was 69% (60% and 93%) while the flight began with the small hand, which on tick 1 had only just left him.
  - White needs more care than gold: it also goes dark round a caster (the portal, the shade and its smoke, a stalker's eyes among the
    trees) and round a boss with an attack on its way (`FloorInk`, `figures`; `casterCircles` in `src/render/keepOut.ts`). Behind a
    boss at rest it stays white. The threats are looked up round the hand and round him: he may have walked on while it lies
    there. That is done anew on every tick, also while the hand itself stands still: a shot that flies through the spent hand takes
    its dark rim with it.
  - Five drawn views in three sizes make eight directions: `side` (profile, the palm faces the push), `downSide` (three-quarter),
    `down` (the palm), `upSide` and `up` (the back of the hand: knuckles and nails, a shade darker); the left ones are the exact
    mirror images. View and way come from the aim at the press and are held; the hand goes along with him while the sim parries.
  - | tick after the press | hand | its middle, share of the way |
    |---|---|---|
    | 1 | medium, 18-22 x 26 px, the fingers open | 72% |
    | 2 | medium | 81% |
    | 3 | medium | 90% |
    | 4 until the parry is over | the strike: full, 22-30 x 37 px, its middle 27-29 px from his chest | 100% |
    | 14 more: the hold | whole and still on the floor where it struck, at 65% of its live opacity: spent | 100% |
    | 16 more: the dissolve | from there it dissolves (ordered dither), 2 px further out | |

    A parry without ember charges is drawn for 35 ticks (0.58 s): 5 live, 14 + 16 after it. The hand stops nothing once the parry is
    over. It neither goes along with him nor turns any more; the next parry takes its place on its first tick, death, a restart and
    another hero remove it at once. A prop over it is translucent and the labels keep off it as long as anything of it is there.

    Its far side lies at the edge of the zone, aimed up 7 px beyond it, so that his head stays clear. At the strike two afterimages
    (the small hand, 10-12 x 16 px, at 45% of the way, and the medium one at 72%) lie behind it, gone within 5 ticks, and two small
    curled clouds at the wrist, as faint, that are held and dissolve with it. Neither is drawn near a threat at all.
  - At rest only two 1 px ticks, 3 px long, at the ends of the zone: white, 50%; grey, 35%, while the parry recovers.
  - A shot that dies in front of it leaves its gold spark on white: a small dark rim (4.6 px, shrinking) lies round it for its 16
    ticks. The multiplier and points labels keep off the hand where that costs nothing (`LabelAvoid.n` in `labelSpot`).
  - Low effects, reduced flashes or reduced motion: the full hand at the strike from tick 1 on, no flight, no afterimages, no clouds,
    held for 8 ticks at 65% like the other one, then a plain fade within 8 (21 ticks, 0.35 s); live 60% opaque with reduced flashes
    or motion.
  - The Monk has no golden shield, no bash, no dash chevron and, with effects v2, no shockwave ring; the sparks stay.
  - In code and not in the atlas, because it goes dark pixel by pixel round a threat and its white is none of the 22 palette colours.
- **The ward** (`src/render/mageWard.ts`, `WARD_LOOK`; `wardView.ts`): the glyph `mage_ward` on a faint amber floor that is exactly the
  reach of the sim, and round it a clock of eight bone strokes that go out clockwise with the time it has left. It cannot be taken for a
  rune telegraph (violet, on a rune stone), a blood sigil (one closed red ring or a full red disc) or a pickup (small, solid, bobbing):
  it is thin, open, bone and amber. Used, timed out or replaced: its last ember fades in 10 ticks. Reduced flashes: the glyph stands still.
- **The blink**: `mage_blink_flash` where she vanished, her body at the landing place at once, in the last frame of `mage_blink` while
  the i-frames last. The flare of her parry burns behind her body (`parryLook: 'halo'`), so she is never hidden by it.
- The shell has a lamp for the ward (lit while one lies on the ground) and none for the Monk.
- Checks: `tests/monk_palm.test.ts` (views, mirroring, the flight, the hold and the dissolve, no arc or edge, leftovers),
  `tests/mage_look.test.ts` (the ward's pixels against its reach), both under every setting, `tests/shell.test.ts`,
  `tests/edge_markers.test.ts` (phones), `node tests-e2e/fx_audit.cjs mage monk` (threats with the effects layer round the
  two). Pictures: `tests-e2e/new_hero_shots.cjs` writes `docs/screenshots/h3_heroes/` (`palm.png`, `palm.gif`, `ward.png`, `hero_page.png`).

## Effects v2 (update stage U5, live since 0.11.0: `FX_V2` in `src/render/fxV2.ts`; the dev preview turns it off with `?fx=0`)

Generated by `tools/nglib/fx_v2.py` (1-bit alpha, softness = ordered dither, no randomness), packed into free places of the
atlas so that no older frame moves (`ATLAS_FILL`), at most 6% of 512 x 1024 (the atlas of that stage):

| Sprite | Size, frames | Colours | Use |
| --- | --- | --- | --- |
| `fx_glow_violet` | 28x28, 3 (small, large, wraith) | violet_dark | under violet projectiles: 12 / 16 / 20 dots within 7.5 / 8.6 / 9.6 px |
| `fx_glow_blood` | 28x28, 2 (flicker) | blood_dark | under blades: 16 / 12 dots within 8.6 / 8.3 px |
| `fx_glow_hero` | 36x36, 2 | earth, dry | under the hero |
| `fx_glow_teal`, `fx_glow_gold` | 28x28, 3 (pulse) | teal / amber, gold | under the pickup, at 45% |
| `fx_light` | 56x26, 2 (flicker) | earth, dry | pools of light at the lamps |
| `fx_fog` | 96x16, 2 | fog | ground fog banks |
| `fx_crack`, `fx_dust` | 14x8x4, 10x6x3 | ground tones | ground details |
| `fx_ghost_knight` | 24x24, 2 | moon, bone | the Knight's dash afterimages before 0.11.0: only the preview `?flags=dark` draws them, see "The dashes" |
| `fx_root_tip` | 10x14, 4 | root tones | the Thorn Mother's sink and emerge |
| `fx_vine_side`, `fx_vine_low` | 68x38x4, 48x40x4 | ground greens and browns | the Thorn Mother's vines, 4 stages of growth (boss scene) |
| `fx_mist` | 100x18, 3 | mist (3: stone) | edge mist; the third is the Lich's cold mist (boss scene) |
| `fx_eyes`, `fx_wisp`, `fx_ripple` | 11x4x3, 7x15x3, 46x7x3 | stone, moon, bone | the Eye's watchers, the Lich's wisps, the Toller's ripples (boss scene) |
| `fx_bird`, `fx_bird_small` | 11x7x3, 5x3x3 | bg0 to stone, moon | the crows that leave and come back (boss scene) |
| `fx_lamp_flare`, `fx_lamp_flame` | 56x26, 3x3x2 | dry / amber, gold | a lamp catching fire again (boss scene) |
| `fx_ground_crack` | 36x26, 4 | bg0, stone_dark | the grasp: 3 stages under a live hand, then a scar (the red is the hand's own `grasp_crack`) |

- Colours: red means "unparryable" and nothing else: the only red of the layer is the glow under a blade and the small
  glow under whatever is unparryable (below; no tint, no red ring, crack or particle, no ember orange). Violet only in the glow of a violet threat, a violet boss move and the PARRY-BREAK chain while it exists
  (its burst is gold and bone); teal only for Slow Time; the exact table per sprite is `FX_COLORS` in `tools/validate_palette.py`.
- The rune stones belong to the rune bursts: no effect is centred on one (a circle there reads as a telegraph). Rings of
  the layer are centred on the hero (wherever he stands) or the boss (a pickup has none); a pickup within 12 px of a rune has
  no cue, only its glow.
- A threat's glow is a few dots close round its sprite, the same in all four quarters, at most 2 of 16 pixels in any 4x4 cell
  (stage U5c: half the area, under half the dots, two thirds of the densest cell at most; the first ones overloaded a full screen). It leaves the first pixels round the
  silhouette free, shares no pixel with another glow (`FX.glowGap`: 18 px on one axis, two reaches), never lies over a lamp's
  pool, and the pickup's glow yields to a threat beside it: overlapping glows cost contrast (found by the pixel audit).
- The small glow under a threat, the "rim" (`src/render/threatRim.ts`; it replaced the dark rim of 0.11.0, which read as a hole
  in the floor): every projectile, knot, sigil and hedge has a tight halo on the floor, 2 px beyond its sprite, 35% of the dark
  shade of its own colour (`violet_dark`: a parry takes it; `blood_dark`: blades, blood sigils, hedges, anything unparryable), at
  depth 2.65: over every glow and light on the floor, under every prop, telegraph and threat, so it changes no pixel of what has
  to be read. Never the signal colour: a bright halo eats the contrast (a red one fails `tools/check_readability.py`). It is a
  look, not a gain in contrast: both shades are a little lighter than the darkest floor, so on the worst places a threat has a
  little less contrast with it than without any (red: 2.51, the limit is 2.5). The dark rim of 0.11.0 made up what the light
  lifts; without it `tests-e2e/fx_audit.cjs` finds spots in real runs that lose more than that audit allows. Where glows overlap
  each pixel is shaded once (`RimCover`), so two never add up. It fades in with the sprite (7 ticks), goes with a fading wraith,
  is a band while a sigil only warns and a disc once it can kill. No setting and no automatic drop takes it away.
  `tests/threat_rim.test.ts`.
- Order: everything lies below the ground telegraphs (depth < 3). Only the pickup, its cues, the peal frame and the cut
  posts lie higher (997); a threat or the hero near a raised pickup is raised above it. Bright pixels drawn in code skip a
  keep-out grid round every threat and telegraph (`KeepOut`).
- Sizes (stage U5c, a third smaller than the first version): parry ring 20 px, PERFECT 31 and 25 (none for the Monk), guard break 16, boss intro and
  death 64 and 49, chain 28 in / 20 out, edge pulse 14 px deep; sparks and embers fly 60 to 70% as far.
  `tests/fx_v2_polish.test.ts` measures the reach of each on the real layer; `tests-e2e/fx_polish_shots.cjs` makes the
  before | after sheets `polish_*.png`.
- A pickup is quiet (`FX.pickup` in `fxV2.ts`): its glow at 0.45; as it appears 4 motes fall in, as it is taken 6 fly out, all
  1 px (quiet: 3, slower), and no rings. The gold ring of Double Score and the gold outline of the arena are the game's own.
- Alpha: only the fog banks (0.5 at most), the edge pulse, the magic shield, the glow of a pickup (0.45) and the small glow under
  a threat (0.35); everything else is opaque pixels.
- Edge markers of the phone view (stage U5b, `src/render/markerView.ts`): markers of one colour within 14 px along an edge
  become one (never violet with red or bone; a wall's gap always stands alone), at the most urgent one and as big as it, with
  one pip for two and two pips for more. Over 3 on an edge or 5 in all the least urgent folds into a neighbour of its colour
  that is at least as urgent and at most 44 px away (it may drift to 48 before it stands alone again); a red one of size 3,
  the boss and a marker with no such neighbour are never folded, nor one drawn for less than 0.1 s: then the cap yields. So every marker of the old look is
  drawn, or is stood for within 48 px on its edge by one of its colour and at least its size. On top: red over violet, a
  gap over all. The triangle, its angle and its colour are the old ones; a 1 px outline (violet_dark / blood_dark / stone) replaces the dark disc. Nothing pulses, so the
  settings change nothing. Numbers: `npx vite-node tools/bot/marker_report.ts`; sheet: `tests-e2e/marker_shots.cjs`.
- The boss scene (stage U5D; `src/render/bossScene.ts` = the pure half with all numbers, `bossSceneView.ts` = the pictures): the
  clearing reacts to a boss in four moments, a function of the boss and the break after it in the sim state and of nothing else.
  `dread` (his intro): the lamps die one after the other from left to right to 15% of their pool, the floor and the forest
  darken by 22% (a tint: it costs nothing; the hero, his light, the props and every threat keep their colours), the crows fly off, the tree line sways by 2 px, the fog thickens at
  the edges only. `fight`: the same, lower and steady. `relief` (the 2 s after him): the lamps flare up in the same order, the
  mist goes, the crows come home. Then `none`: every pixel is back.
- One signature per boss, at the start of the dread and a small echo at each change of phase: the end of the intro and the fall (never on a wind-up): the
  Thorn Mother's vines grow in from the edges and the forest leans to her; the Toller's strokes send straight ripples (never a ring)
  through the fog and push it; the Lich King brings cold mist, at most two pale wisps and two teal flame motes; the
  Eye opens pairs of pale eyes in the tree line, which close in the relief. No red, no violet; teal for the King only.
- Light carries mood, never information: nothing of the scene knows of a wind-up. A picture above the floor (crows, eyes, flames)
  is left out where a threat, a telegraph or the hero is; eyes and ripples fade as a threat comes near and return slowly (they never blink).
  A control switched in the middle of a scene goes on from the levels of that moment.
- `lamps`, `clearing`, `signature` in `FX_RULES`: EFFECTS LOW = off; reduced flashes or motion = slow fades and a still picture (no
  crows, flares, wisps, sway). Checks: `tools/check_readability.py` ("boss scene": the worst moment of each effect),
  `tests/boss_scene.test.ts` (phases, places), `tests/boss_scene_view.test.ts` (whole fights, colours, all settings). Sheets:
  `tests-e2e/boss_scene_shots.cjs` writes `docs/screenshots/fx_v2/boss_scene/`; frame time: `tests-e2e/perf.cjs <label> phone toller` (options in its header).
- The magic shield (stage H2; `src/render/knightShield.ts` = the pure half with all numbers in `SHIELD`, `knightShieldView.ts` = the
  picture): an arc hero (`arcDegrees` < 360, never by name) carries a golden copy of his hand shield in front of him instead of
  the violet arc. Drawn in code, no atlas frame: three views (front, quarter, side) mirrored into eight
  directions, 22 px high with the outline, gold / amber / bone, 85% opaque (the author's choice); when he looks up the shield is the same
  picture behind his body, its whole face gold and one shade darker (80%): never its inside, which read as a wooden crate; the view and the whole-pixel place have a hysteresis,
  so an aim that shakes moves nothing. Two 3 px ticks (50%) mark the ends of the zone. A pulse shows the band: exactly
  `arcGeom` (aim -+ arc / 2 at the parry radius round the sim position), whole on the first active tick, there exactly while
  the sim's `isParryActive` holds (ember charges too); then 8 ticks of a dithered, fading arc that shrinks back: it blocks no more.
  After a pulse the shield is dim and fills from its point upwards; full = the parry is ready.
- The bash of a pulse that destroyed something is `knight_bash` drawn in code at the exact aim (the sprite faces right only and
  a turned one smears): four frames in 11 ticks, dithered after the first one once the band is gone. A whiff or a crack has none.
- The shield lies at depth 2.95: over the layer's own marks on the floor, under every telegraph, threat, pickup, prop and the hero. Within 4.5 px of a threat or the pickup, and
  over a ground hazard, it goes dark (`SHADED`), so violet and red never lie on gold; a prop over it (over its band only in a parry) turns translucent.
  A label ("X1.25", "+25") takes a place in front of him only if no other is free (`popup` in `fxView.ts`): he walks into it, and amber cannot be read on gold.
- The shield, ticks and band are information and stay under every setting. Reduced flashes: no bright first ticks, a softer band
  (60%), no bash; EFFECTS LOW: no bash; reduced motion: no bob, no flying chips. Checks: `tests/knight_shield.test.ts`,
  `npm run e2e:knight-arc` (both looks); sheets: `tests-e2e/shield_shots.cjs` writes `docs/screenshots/h2_shield/`.
- Settings: `FX_RULES` says what EFFECTS LOW, REDUCED FLASHES and prefers-reduced-motion do to each effect (quiet or off).
- The automatic drop to low effects is `src/render/perfWatch.ts` (docs/LIGHT_V2.md "Weak devices").
- Checks: `tools/check_readability.py` (sections "effects v2", "boss scene", "light v2" and "the live look": everything of a normal frame
  together, at every place of the arena), `tests/fx_v2*.test.ts`, `tests/marker_*.test.ts`, `tests-e2e/fx_audit.cjs` (real runs: pixels and
  contrast round the threats, the live look against neither layer; `LOOK=light=0` or `LOOK=fx=0` for one layer, `BELOW=1` names every
  threat below its target), `tests-e2e/fx_compare.cjs` (this checkout with `?flags=dark&fx=0&light=0` against a checkout of 0.10.0),
  `tests-e2e/fx_shots.cjs` (review sheets in `docs/screenshots/fx_v2/`).
