# Feature blocks (dark merges)

New rules arrive in blocks behind data flags (`src/data/features.ts`, design in [ROADMAP_V2.md](ROADMAP_V2.md),
sections 4 and 6). A block is merged DARK (`enabled: false`): the live game, the fingerprint and the version do not
change. It is switched on later by its own small change, with a version bump and the cut-over of
[DEPLOY.md](DEPLOY.md).

Release 0.11.0 switched on every block but the hunts: `patternPack`, `bosses` (`thorn`, `toller`), `bossOrder`, `bossMotion`,
`bossMoves` and `newHeroes` are LIVE, `knot` and `briar` stay dark ([RELEASE_0_11_0.md](RELEASE_0_11_0.md)).

## What a block is

- One entry of `FEATURES` with `enabled: false` and ALL the data the block needs (rows, weights, unlock waves).
- A disabled block is never read by the sim. Only `makeParams` looks at a block, and only at its `enabled` flag; the
  sim sees an enabled block through a field of `SimParams` that is `null` while it is off
  (`patternPack` -> `params.pack`). `tests/features.test.ts` runs the sim with flags whose disabled blocks throw on
  any read.
- While it is off a block consumes no PRNG draw and adds no state: the state of a dark run is identical, field for
  field, to the state before the block existed.

## The fingerprint

`tuningHash(features = FEATURES)` hashes TUNING, the hero table, the spawn geometry and then the canonical JSON of
the ENABLED blocks. With no block enabled nothing is appended (no separator), so the rules of 0.10.0 have the fingerprint `f0214eba` for
ever. The live one, with `CLIENT_VERSION` 0.11.0, is `c436b153`. Both are pinned in `tests/pins.ts`.

- Editing the rows of a disabled block never changes the fingerprint.
- Enabling a block, or editing a row of an enabled block, changes it: that is a rules change.

## Variants (bots and tests)

`withFeatures(...names)` returns the flags with EXACTLY the named blocks on (`'thorn'` / `'toller'` one new boss, `'bosses'` both; no
name = all dark = the rules of 0.10.0). `productionWith(...names)` = what is live, plus the named ones. Pass it to the sim:
`new Sim(seed, 'hard', { hero, features })` or `makeParams(difficulty, hero, features)`. Never edit the production
flags to try something.

The bot tools take the same from the environment (`rulesOf`, `tools/bot/variant.ts`): `NG_FLAGS` unset = the live rules, `a,b` = exactly
these blocks, `+a,b` = the live rules plus these, `-a` = without this one, `dark` = none; an unknown name is an error.
`NG_HEROES='{"mage":{"parry":{"radius":19}}}'` changes the numbers of a new hero, `NG_ONLY=mage,monk` measures only these.

A variant run cannot reach the board:

- its replay is encoded with its own flags (`replayOf(sim)`, or `encodeReplay(..., meta, sim.features)`) and carries
  `tuningHash(variant)`; `decodeReplay` and `playReplay` refuse it under the production flags ("different tuning"),
  and `playReplay` always decodes and simulates under the SAME flags;
- the game, the Worker and the verifier never pass flags, so they always use the production ones; the Worker answers
  a foreign fingerprint with `outdated`, and a variant log sent under the production fingerprint fails
  re-simulation.

## Adding a block

1. Add its type and its entry to `FEATURES` with `enabled: false`; add a nullable field to `SimParams` and set it in
   `makeParams` from the flag.
2. Write the sim code so that every path into it starts with that field (`if (p.pack) ...`), new state exists only
   while the block is on, and the PRNG is touched only there.
3. Test the enabled variant (fairness, bots, score bound) with `withFeatures`.
4. Merge dark: `npm test` passes with the pinned fingerprint and the golden corpus UNCHANGED. No deploy step, no
   version bump, no Worker deploy.

## Enabling a block (a rules change)

One pull request: set `enabled: true`, bump `CLIENT_VERSION`, re-pin the fingerprint, re-record the golden corpus,
update CLAUDE.md where a stated rule changes. Deploy it with the cut-over of DEPLOY.md "Upgrading the game" (an
additive or a paused cut-over, ROADMAP_V2 section 6). Rolling back is the same in the other direction.

## The golden corpus

`tests/fixtures/golden_corpus.json`: 28 recorded Hard runs (10 Knight, 10 Wisp, 4 Mage, 4 Monk, the skilled bot, fixed seeds).
`tests/golden_corpus.test.ts` re-simulates every input log and compares the score, the length in
ticks and the death tick exactly, and checks the fingerprint and version they were recorded under.
`golden_corpus_0_10_0.json` holds the 20 runs of 0.10.0: they are played with every block off, prove that the old rules are still
in the code to the tick, and are never recorded again.

- A dark merge must leave the fixture and its test untouched and green: that is the proof that the live rules did not
  move.
- It is re-recorded only by a change that is meant to change the rules (enabling a block, a tuning change):
  `npx vite-node tools/bot/golden_record.ts <commit>`; the pull request says so.

## Blocks

### `patternPack`

Ten set pieces built from the existing threats only (no new entity kind, sprite, string or sound), in
`src/sim/patternPack.ts`; rows in `FEATURES.patternPack`. When the block is on, its rows join the director's pool AFTER
the existing patterns: the existing order, weights and draws are untouched and the pick is still one PRNG draw. A
piece that cannot start falls back to an orb fan, like a summon. No piece starts from a boss intro to the end of the
break; emissions already queued finish, like rune telegraphs and casters. The long pieces (curtain, crossfire,
stalkerPair) are also not started in the last `bossLeadSeconds` (5 s) before a boss wave. The cues keep the tells the
player already knows: a rune piece launches on a full glow, a stalker at the end of its cast.

| Piece | Wave | What it is | Cue | Cap per instance |
|---|---|---|---|---|
| `spiral` | 1 | a rune emits small orbs over 1.2 s while the direction turns; the first one flies at the hero | rune glow (full at the first orb, then lit while it emits) | 16 |
| `gapRing` | 2 | a dense rune burst with ONE gap of 0.7 rad, opened near the hero's direction | rune glow | 20 |
| `pincer` | 3 | two orb fans from opposite edges, crossing at the hero | far edge spawn | 10 |
| `curtain` | 4 | a line of large orbs sweeps in from the far edge with one 44 px gap within walking reach; one at a time | far edge spawn | 28 |
| `echoFan` | 5 | an orb fan, then the same fan 0.5 s later, turned by half a ray gap | far edge spawn | 12 |
| `crossfire` | 6 | two stalkers on two sides cast together: 2-3 blades each, side by side in lanes 12 px apart (red) | stalkers; every blade leaves at the end of the usual cast | 6 + 2 casters |
| `pulseRings` | 8 | one rune fires 3 shard rings 0.4 s apart, each turned by a third of the spacing | rune glow, a full ramp before every ring | 36 |
| `heavyLine` | 9 | large orbs from points along one far edge, parallel, 0.15 s apart | far edge spawn | 7 |
| `slowThenFast` | 11 | two wraiths, then 1.2 s later one fast small orb aimed ahead of the hero's drift | far edge spawns (the wraiths >= 60 px, the fast orb >= 150 px away) | 3 |
| `stalkerPair` | 13 | two stalkers; the second casts 0.7 s after the first (a violet fan, then any attack) | stalkers | 14 + 2 casters |

Fairness, all tested in `tests/pattern_pack.test.ts` and `tests/edge_markers.test.ts` on the enabled variant: nothing
appears within 60 px of the hero without a cue of at least 15 ticks (an uncued edge shot that would is dropped); violet
is parryable and red is blades only; a walking-only solver (no parry, no dash) finds a way through every piece on 200
seeds each, from the centre, the corners and the edges, up to the speed and count caps; every off-view threat of the
pack is marked on the edge of the zoomed phone view at least 15 ticks before it can hit.

Bot report (the targets of the pack and per-piece numbers, the live rules without the pack against the live rules):
`npx vite-node tools/bot/pack_report.ts 100 hard`. A 100-seed median moves by 10-20% between
seed sets (the first boss opens a hole in the survival distribution at 70-80 s), so check 300 seeds as well.

### `knot` (dark): hex knot

A stationary hollow violet ring with four fuse pips (`src/sim/hunts.ts`; rows in `FEATURES.knot`). Pool order:
existing patterns, the pack, the knot, the briar line; still ONE draw. Unlocks at wave 4 (after the first boss; see the
balance note below).

| Row | Value | Meaning |
|---|---|---|
| `weight`, `unlockWave` | 1.5, 4 | its row in the director's pool (ROADMAP_V2 proposed 2; see below) |
| `maxActive` | 2 | knots alive at once (a burst is at most 2 x 8 = 16 shards) |
| `fuseSeconds` | 4 | counted in ticks: NOT slowed by Slow Time, the same on every difficulty |
| `shards` | 8 | ordinary `rune_shard`s (speed: shard speed x difficulty x wave speed, like a rune burst) |
| `minHeroDist`, `edgeInset`, `spacingPx` | 90, 30, 40 | placement: from the hero, inside the arena edge, from another knot |
| `radius` | 5 | the body the parry zone tests (the ONE zone function: Knight arc and Wisp circle as for orbs) |
| `trailProof` | true | the Wisp's ember trail does not destroy knots |
| `bossLeadSeconds` | 1 | no knot is created whose fuse would end later than 1 s before a boss wave |

Rules: the body is harmless and a dash does not touch it; its life ends only at the burst or a parry. A pulse that
covers it destroys it: it counts as one kill of the pulse, pays like a parried projectile (the pulse's first kill
`parryBase` x the multiplier and one multiplier step, later kills `extraKillPoints`; x2 under Double Score) and
refreshes the reset timer; it is never PERFECT, never gives a guard charge and is never a boss reflect. Should a knot
still be alive when a boss wave begins (impossible under the creation rule), it is removed without a burst.

### `briar` (dark): briar line

A new entity kind `Wall` (`src/sim/hunts.ts`; rows in `FEATURES.briar`): a band of thorns across the whole arena with
ONE gap. Red: unparryable, lethal on touch; the dash i-frames pass through it (the Knight's guard i-frames do not).
Unlocks at wave 4.

| Row | Value | Meaning |
|---|---|---|
| `weight`, `unlockWave` | 1, 4 | its row in the director's pool |
| `maxActive` | 1 | lines alive at once |
| `telegraphSeconds` | 0.75 | the band waits, dimmed, at its entering edge (outside the reachable area) before it moves |
| `speed` | 55 | px/s x the difficulty and wave speed (worst case Hard at the cap: 96.8 px/s; the hero walks 150); Slow Time slows it |
| `halfWidth`, `gapPx` | 3, 44 | the band and its gap (a hero centre within 19 px of the gap centre is safe) |
| `reachFraction` | 0.8 | the gap centre lies within 80% of the distance the hero can WALK before the line arrives |
| `bossLeadSeconds` | 1 | no line is started that would (unslowed) still be alive 1 s before a boss wave |

Rules: it enters from the edge farther from the hero; the axis is a seeded coin. No line starts while a pattern-pack
`curtain` is alive and no curtain while a line is alive; the gap never opens into a blood sigil (else the line does
not start and an orb fan plays instead) and no sigil is placed in the gap corridor while the line is alive. A line
kept alive by Slow Time withers at the boss intro. Collision is O(1) per line per tick.

### The hunts: cues, render, tests

- Every cue is visible: the knot's pips are its fuse (no number), the band's telegraph stands at its edge, the bone
  `edge_gap` marks the gap on both arena edges from the line's first tick; in the zoomed phone view off-view knots
  (violet), lines (red) and gaps (bone) are marked on the window edge (`src/render/edgeMarkers.ts`). Render reads a
  pure draw list (`src/render/huntsView.ts`), empty while the blocks are off. Sounds `sfx_knot_fuse`,
  `sfx_knot_burst`, `sfx_briar_creep` fall back to synthesized ones; the fight reads muted.
- Tests: `tests/hunts.test.ts` (rules, the boss rule, walking-only solvers on 200 seeds from the centre, corners and
  edges: knot bursts ignored by the hero, briar lines with and without blood sigils; Easy and Medium spot checks),
  `tests/hunts_view.test.ts`, `tests/edge_markers.test.ts` (every enabled combination), `tests/features.test.ts`
  (every combination of blocks has its own fingerprint and is refused by production), `tests/shared.test.ts` (the
  score bound counts the knot and its burst; a line adds no projectile).
- Enabling: `withFeatures('knot')`, `withFeatures('briar')`, or both, with or without `'patternPack'`, for bots and
  tests. Bot report: `npx vite-node tools/bot/hunts_report.ts 50 hard` (targets in its header). Switching a block on
  for players is the usual rules change above (paused cut-over, ROADMAP_V2 section 6).

Balance note (Hard, `tools/bot/hunts_report.ts 100 hard 150`): with the knot at wave 2 (the ROADMAP_V2 proposal) the
immortal Wisp's hazard in waves 0-2 rose by 23% over 300 seeds (+33% on seeds 1-150, +12% on 151-300); the bot that
ignores knots showed +8%, so the cost was the hunt itself right before the first boss. Weight 1.0 and `maxActive` 1
did not move it; `unlockWave` 4 (after the first boss, with the briar line) did. At 4 every Hard target passes: knots
parried 89-100%, hazard of waves 0-2 unchanged and of waves 4-6 -10% to +6%, heroes within 3-9%, median survival
97-100% of the same flags without the hunts, knots 0% and briar lines 1% of deaths.

### `bosses`: the Thorn Mother and the Toller

A GROUP block: `FEATURES.bosses` has no flag of its own; each row (`thorn`, `toller`) is its own switch, so each boss can
be enabled alone (`withFeatures('thorn')`, `withFeatures('toller')`, both: `withFeatures('bosses')`). The sim reads a
row only through `params.thorn` / `params.toller` (null while off); a disabled row is not in the fingerprint (the
fingerprint appends `["bosses", {<enabled rows>}]` only when a row is on). Code: `src/sim/newBosses.ts`, the order and
the kind switches in `src/sim/boss.ts`.

**The boss order.** The cycle is the Eye, the Lich and every ENABLED new boss. With no new boss it is exactly the old
alternation (eye, lich, eye, ...). With one, every cycle of k boss waves holds each boss once, in a Fisher-Yates
permutation driven by an integer hash of (seed, cycle index): no PRNG draw, so spawn schedules do not shift; a new boss
can be the first boss of the night. `bossMet` gets a key for a new kind only while it is enabled; the encounter speed
bonus counts per kind. The score bound (`earliestBossDefeat`) uses the fastest fight over the enabled bosses.

**One attack = one segment**, also for attacks that emit over time (blooms, the three toll rings, the pendulum's two
passes): the segment goes at the launch; the later emissions wait in `boss.pending` (a key only new bosses have) with
the same serial; the next attack's cadence is unchanged; the defeat waits for the queue, her walls and the final
attack's projectiles and beams. Bodies never collide or kill; kill = 1000 + an ember charge, as for the old bosses.

| Thorn Mother (`thorn`) | Value | |
|---|---|---|
| segments, cadence, wind-up | 12, 2.0 s, 0.5 s | top-centre (240, 60) |
| `hedge` (weight 2) | the briar `Wall`, owned by the attack serial: red root line with ONE 44 px gap, 0.75 s telegraph at its edge, 50 px/s (x difficulty speed x encounter bonus), gap within 80% of the walking reach, never through her (24 px) nor into a sigil (else a spore fan) | never with another wall or a curtain alive |
| `bloom` (2) | up to 3 lit ground spots >= 90 px from the hero (60 px apart) during the wind-up; each bursts into 9 (max 10) violet rune shards with ONE gap (>= 0.6 rad and >= 1.6 x the ring spacing, within 0.8 rad of the hero's direction), 0.3 s apart; never in a live wall's gap corridor | blooms <= 3 |
| `lash` (2) | 3 (max 4) red blades over 0.5 rad along the wind-up's line | |
| `spores` (3) | a violet fan of 5 small orbs over 1.2 rad at the hero | |

No knots in her fight; the hunts never start in a boss fight (only her walls exist there). Her walls are drawn by the
briar sprites, restyled into roots (`docs/ASSETS_SPEC.md`), and marked like briar lines (edge gap markers, phone edge
markers).

| The Toller (`toller`) | Value | |
|---|---|---|
| segments, cadence, beat | 14, 1.5 s, 30 ticks | every wind-up and launch on a beat tick; wind-ups in beats (1, the pendulum 2) |
| `toll` (weight 3) | three violet orb rings on three consecutive beats, 9 (max 10) orbs each (<= 30 per toll), 80 px/s; ring 2's gap (>= 1.0 rad, >= 1.6 x the spacing) opens within 0.4 rad of the hero; rings 1 and 3 are turned by 1.7 rad steps (consecutive gaps never overlap): parry 1, walk through 2, parry 3 | |
| `pendulum` (4) | the Eye's beam entity swung out 50 degrees at 55 deg/s (<= 60) from a start line fixed at the wind-up (18-34 px beside the hero) and back to it: two passes of one attack; behind the start line is safe for both | never with a beam alive, never over a toll still ringing (any toll's orbs in flight or rings to come) |
| `knell` (3.5) | a ring of 15 (max 18) red blades at 1.35 x the blade speed with TWO gaps (>= 0.6 rad, >= 1.6 x the spacing) | knell rings alive <= 1 |

The fight reads muted: the bell swings on the beat (an extreme on every beat) and a bone ring widens from it on every
toll; the rings themselves are spaced one beat apart.

**Fairness** (`tests/new_bosses_fair.test.ts`, `tests/new_bosses.test.ts`, `tests/edge_markers.test.ts`): every wind-up
>= 15 ticks; no boss shot appears within 60 px of the hero except a bloom's (a lit ground cue of >= 30 ticks); nothing
in the intro; a WALKING hero (no parry, no dash) gets through every attack alone on 200 seeds from the centre, corners
and edges, and through random sequences of four attacks across attack boundaries (200 seeds per boss); every off-view
bloom, ring, blade, root wall and gap is marked on the phone's window edge >= 15 ticks before it can hit.

**Balance** (`npx vite-node tools/bot/bosses_report.ts 100 hard`; first encounter, the immortal skilled bot, every
hero; a row override for tuning: `NG_ROWS='{"toller":{"knell":{"weight":2}}}'`): targets 0.3-0.7 deaths per fight
(the bosses of 0.10.0: 0.2-0.6), heroes within +-15% of each other in fights survived, fights of 22-32 s; both simple bots
beat each new boss on Easy in >= 8 of 10 (`tests/bossbots.test.ts`). The bots learn the new attacks in `tests/` only, and
only while such a boss is on the field (the pendulum's start line, the space between two ring shots, a dash through a
ring toward the bell). The table is this block ALONE (`NG_FLAGS=bosses`, stage U3); what the live rules give is in "The
release, 0.11.0" below.

| `bosses` alone, Hard, 100 seeds per hero | deaths per fight (knight / wisp) | fights survived (knight / wisp) | fight length |
|---|---|---|---|
| Eye (0.10.0) | 0.46 (0.61 / 0.32) | 54% / 71% (24% apart) | 26-29 s |
| Lich (0.10.0) | 0.16 (0.22 / 0.10) | 80% / 92% (13% apart) | 26-33 s |
| Thorn Mother | 0.57 (0.62 / 0.52) | 60% / 68% (12% apart) | median 27.6 s (26-33) |
| The Toller | 0.33 (0.48 / 0.17) | 74% / 83% (11% apart) | median 25.7 s (23-26) |

Heroes are compared by fights survived: deaths per fight split by hero are noisy and hero-biased by colour (the
Knight's guard is stronger against violet, the Wisp's longer dash against red; the Eye of 0.10.0 is 48% apart the same way).
Rows tuned during the balance pass: bloom shards 10 -> 9 (max 12 -> 10); toll gap 0.6 -> 1.0 rad aimed within 0.4 rad
(the gap of ring 2, as the design asks); knell 12 -> 15 blades (max 18) at 1.35 x speed, weight 3.5; pendulum weight 4.
Rules added: no pendulum over a toll still ringing (any toll); the hedge's gap never through her body; no bloom in a
live wall's gap corridor.

### U3b: `bossOrder`, `bossMotion`, `bossMoves`

Three plain blocks (each its own flag, any combination; `withFeatures('bossOrder')`, `'bossMotion'`, `'bossMoves'`).
Code: `src/sim/boss.ts` (order, the hold and the deferral in `runBoss`), `src/sim/bossMotion.ts`,
`src/sim/tollerMoves.ts`, `src/sim/lichMoves.ts`. Nothing about the bosses' NEW placement or choices draws from the
PRNG: every such choice is an integer hash of (seed, boss start, serial or pick) (`orderHash`, `hashUnit`), so the
spawn schedule of everything else never shifts. The only PRNG use is the existing one: one draw per pattern pick
(the new weights are appended after the old patterns), and the old patterns' own draws.

**`bossOrder`.** Every boss wave draws its kind among all the bosses of the run (the Eye, the Lich, each enabled new
boss): kind(0) = hash(seed, 0) mod k, kind(n) = uniform among the k - 1 OTHER kinds by hash(seed, n), walked from
n = 0 (a pure function of the seed and n). Never the same boss twice in a row; with only the Eye and the Lich it is an
alternation whose first boss is drawn. Shares within 20% of uniform (tested over 2000 seeds x 12 waves). The forced
first boss of the dev preview still works. The score bound is unchanged (same kinds).

**`bossMotion`.** The band: >= 30 px inside the arena, y <= 120 (the upper 43%). Every body is HELD (does not move)
from the start of an attack (the Lich's teleport-out, every wind-up) to its launch, and while a beam or a deferred
emission of the boss lives, so a telegraph fixed at the wind-up start (a start line, a lash's line, spawn points)
always matches its attack. Motion begins at the intro's end.

| Boss | Motion |
|---|---|
| Eye Sentinel | slides at 14 px/s between hashed band targets, each >= 80 px from the hero when picked; bob (2 px, 2.4 s) RENDER ONLY |
| Lich Mage | drifts the same way at 12 px/s (bob render only); its teleports stay as they are (PRNG spots); from a spot outside the band it drifts back in, never a jump |
| Thorn Mother | stands; before every 3rd attack she SINKS (0.6 s, roots pull her down; no marker, no threat) and EMERGES (0.6 s) at a hashed band spot >= 90 px from the hero, then winds up there. The sink comes on top of her cadence |
| The Toller | does not drift; it teleports only with its `peal` |

With the block on (or `bossMoves`, whose peal teleports the Toller), a swinging beam (the Eye's beam, the pendulum) whose safe side (behind its start line) would lie
outside the arena turns the other way (no draw: the drawn sign is flipped). Without that, a body high in the band
with the hero on the top edge left the walking hero no answer; the rules of 0.10.0 had the same case once in 200 seeds (Eye,
seed 729, top-right corner). With the hero in a corner neither side can be reached straight behind the line (20 of 20,000 Eye beams):
then the beam turns to the side with the shorter walk along the arena edge (release 0.11.0, `reachableBeamSign` in `src/sim/boss.ts`; only
under these two blocks, so the runs of 0.10.0 replay as they were). `tests/beam_side.test.ts`: seed 729, and the walk to the safe side on
thousands of seeds, corners and edges; never less than 14 px of room.
A hero EXACTLY on the body's centre (a cursor resting on that one pixel) has no direction: in 0.10.0 the Eye's beam then got the direction
(0, 0), drawn nowhere and lethal everywhere. Under the live rules both beams start straight down then, like every other shot of a boss
(`aimAt`), and he walks out of them (300 of 300 seeds each; found by the review of 0.11.0, same test file).

**`bossMoves`.** New attacks of existing bosses; a row is read only for a boss that exists in the run (the `toller`
rows need `bosses.toller` enabled too, else they are ignored: tested with a sealed row). The old rows are untouched.

| The Toller (`bossMoves.toller`) | Value |
|---|---|
| `peal` (weight 14) | 2-beat wind-up (the ring forms as red ticks around the bell); a RING (radius 8) expands from the bell at 90 px/s x difficulty speed x encounter bonus, never slower than leaving the arena in 4.5 s; then the Toller teleports to a hashed band spot (>= 30 px inside, y <= 120) >= 90 px from the hero and its next attack starts 1 beat sooner (`hastenCount` 1, `hastenBeats` 1: 2 beats = 1.0 s instead of 3 beats = 1.5 s; never below 2 beats, always on the beat) |
| `echo` (9; 6 before the release) | like the peal (no teleport, no hasten), 100 px/s with a floor that keeps its whole life <= 8 s; holds 0.5 s at the farthest arena corner + 20 px (outside the arena), then contracts back to the bell at 70% of its speed; gaps cut persist, a cut on the way back pays nothing. While it is out beyond the hero (until it passed him back) no other attack starts or launches (`ownsReturn`) |
| `chains` (4; 5 before the release) | the chain lands on the hero's position fixed at the wind-up start, after >= 0.75 s (2 beats); a highlighted circle of 16 px marks it. A hero inside at the landing (the launch: the segment goes there) is BOUND, no damage; a hero who walked out, or is dashing, is not. Variant by hash of the serial (weights 1.45 iron : 1 break: an iron chain that finds the dash on cooldown becomes a toll): IRON (ash grey): bound 2.0 s, cannot move (the aim still follows the input), the parry works, the dash breaks it at once; cast only while the dash is ready (else a toll starts instead: never a wait, so a held dash key cannot stall the fight), and an iron chain landing on a hero whose dash is on cooldown misses. PARRY-BREAK (violet): bound until 3 parry pulses were fired (every pulse counts, a whiff too) or 5.0 s; the DASH IS DISABLED while bound; the boss then launches only the allowed patterns (`allow`: the toll), one at a time (no start while an earlier hazard lives), its rings 2 beats apart (longer than the 0.9 s recovery of the Knight and the Wisp; the Mage and the Monk: see "Fairness" below) |

**The pick** (`pick`, stage U3c; `tollerMoveTable`). A new move waits for a clear field, and what costs a fight its
time is that wait: drawn right after a toll the bell stands idle ~4 s until the last orb is gone, after a knell ~2 s,
after a chain not at all. So the table weighs the moves by the field:

- while a toll still rings (`tollRinging`: an orb in flight or a ring to come) the peal, the echo and the chains weigh
  `busy` (0.003; 0.01 before the release) x their weight; otherwise they, and the pendulum (which never swings over a toll
  either), weigh `quiet` (40; 5 before) x;
- while a ring is out the peal and the echo weigh `busy` x too: no ring right after a ring (without it eight echoes in a
  row made a fight of 92 s);
- the peal and the echo are in the table only with no chain alive and if the hero's dash will be back when the ring
  leaves the bell (`dashBack`): an iron chain spends the dash, and a ring asks for the dash or a parry. Checked at the
  draw: a dash spent while a drawn ring waits for its clear field leaves the parry as the answer.

The nominal weights are therefore NOT shares (measured shares: "How often the new moves really come"). Every start rule
of a move is unchanged, and it is still one PRNG draw per pick.

**The ring** (`Ring`, `s.rings`, one at a time): a FULL red circle, 2 px half-width, not a ring of orbs. The hero dies
where his circle overlaps the band outside every gap: O(1) (distance to the centre within the band, and the unit
vector centre -> hero outside every gap by a dot product with each gap's direction and its cos / sin; no atan2).
Unparryable to touch; the dash i-frames pass. **Walking cannot pass a full ring: the answers are the parry and the
dash.** The PARRY CUTS it: a pulse whose zone (`inParryZone`, the band's half-width as the radius) covers the ring's
point nearest the hero opens a gap of 0.45 rad there (max 4 per ring, for the ring's life). The first cut of a ring
pays one parry (parryBase x the multiplier, doubled under Double Score; it steps the multiplier when it is the
pulse's first scoring kill and refreshes the chain; never PERFECT, no guard charge); later cuts pay nothing. Slow
Time slows rings like projectiles (never a bind or the chain's timers). Not picked while the hero is within 70 px of
the bell, and a toll at the launch if he is (the ring would reach him with no time to answer).

**One thing at a time.** The peal, the echo and the chains never take the last segment (the defeat never waits for
a long ring or a bind). A drawn new move never STARTS while an earlier hazard (`earlierHazardsAlive`: a projectile,
wall, beam, ring or pending emission) is alive: the Toller keeps the drawn move (no new draw) and starts it on the
first beat the field is clear (a literal filter of the table made them practically never appear: the bell always has
something in flight). While a ring will reach the hero's current distance within 1.5 s (`ring.holdSeconds`), or
passed him less than 0.5 s ago, NO other attack of the boss launches or starts its wind-up (the launch waits for the
Toller's next beat; the cadence is not shortened); this covers the echo's way back.

**The bind** (`Chain`, `s.chain`): derived only from the inputs and the state (replays need nothing more). `sim.ts`
reads it only where the key exists (the block and the Toller enabled): a bound hero's step is 0, the dash is refused
under a parry-break chain, a dash frees an iron one, every pulse counts. The bind ends at once when the boss is
defeated (or its bar is empty), with the run, or at its time (real ticks).

| The Lich (`bossMoves.lich`) | Value |
|---|---|
| `soulfire` (weight 3.2) | a violet orb spiral from where the Lich stood at the launch, over 1.0 s: 10 (max 12) small orbs at 0.95 x the orb speed, each turned >= 0.5 rad (turns x 2 pi / count) from the last, through the deferred queue (one attack, one segment; the defeat waits for the queue) |
| `grasp` (3.8) | 3 (max 3) bone hands at hashed spots >= 90 px from the hero, 60 px apart, 30 px inside the arena, lit for >= 0.75 s (its wind-up); each bursts into a red ring of 6 blades (1.2 x the blade speed) with ONE gap (>= 0.5 rad and >= 1.6 x the ring spacing) centred within 1.0 rad of the hero's direction, 0.3 s apart. Dash or walk through the gap |

The Thorn Mother's new move is her sink and emerge (`bossMotion`).

**Fairness** (`tests/boss_moves_fair.test.ts`, `tests/toller_moves.test.ts`, `tests/lich_moves.test.ts`,
`tests/edge_markers.test.ts`): every wind-up >= 15 ticks; no boss shot within 60 px of the hero uncued (bloom and
grasp blades start on their lit ground cue); with the bodies moving, a beam leaves from the body of its wind-up.
Walking-only solver (200 seeds, centre, corners, edges): every boss's random sequences of four attacks with the body
at random band spots (motion on), and with every block on (the Toller's ring and chains weighed 0); soulfire and grasp
alone. The ring: on 432 seeds (every combination of spot, difficulty and hero, all four) the parry on time and the dash
both survive, and standing still and six walking policies all die to it (unless the walk takes the hero under the bell
before the launch: then it is a toll). The chains, on the same 432: walking out of the spot is never bound; bound, the
dash (iron) or the parry of the shots that would hit (break; pressed at the edge, at three quarters and at half of the
reach: each of them) always gets through; bound and idle can die; under a parry-break bind only parryable shots fly, no
beam, no ring, the rings >= 2 beats apart; an iron bind starts with the dash ready. Off-view rings are marked >= 15 ticks
before they can reach the hero (red), an echo's return >= 45 ticks (bone while it is out; the full view marks the arena
border with bone ticks); grasp hands red, soulfire orbs violet.

Known limit of the parry-break chain (review of 0.11.0): a bound hero cannot step aside, and a parry that hit nothing is
back later than the next shot may come (1.4 s; the Mage 3 s, the Monk 2 s). With the parry ready there was always a way
out (1,530 binds per hero on Hard, hero and body anywhere). A pulse that hits nothing can take it away: binds without a
way out, of 450 per hero on all three difficulties, every later pulse timing and all inputs searched:

| The pulse that hits nothing | Knight | Wisp | Mage | Monk |
|---|---|---|---|---|
| on the tick the chain lands | 0 | 0 | 24 | 5 |
| 0.6 s after it | 5 | 6 | 26 | 13 |

Most of them are on Hard (0 / 0 / 17 / 5 and 5 / 6 / 18 / 10 of its 150). So it pays to parry what comes: PARRY pressed
whenever it is back dies in 5% of the binds on Hard (the Mage 10%), standing still in 11%. In 293 fights of the skilled bot
on Hard with the Mage and the Monk, 207 such binds, none was lost. The spot is marked for a second before the landing, and
every hero can leave it. Rings as far apart as the hero's own recovery do not help (measured), so the rule was left as it is.

**Entity caps:** rings <= 1, chains <= 1, soulfire <= 12 orbs per attack, grasp <= 3 hands x 6 blades; the existing
ones unchanged (toll <= 30 orbs, knell rings <= 1, blooms <= 3, walls <= 1).

**Balance, how it came to be** (stages U3b and U3c, with the blocks of the bosses only: `NG_FLAGS=bosses,bossOrder,bossMotion,bossMoves`;
row overrides `NG_ROWS` for the bosses, `NG_MOVES` for bossMoves; first encounter, the immortal skilled bot). The live numbers are in "The
release, 0.11.0" below.

| Before U3c: Hard, 50 seeds per hero | deaths / fight off -> on (knight / wisp on) | fights survived on (knight / wisp) | fight length on (median, range) | new attacks' share of deaths |
|---|---|---|---|---|
| Eye | 0.46 -> 0.25 (0.28 / 0.22) | 78% / 78% | 28.1 s (26-30) | - |
| Lich | 0.15 -> 0.33 (0.48 / 0.18) | 66% / 84% | 28.8 s (27-33) | soulfire 21%, grasp 21% |
| Thorn Mother | 0.44 -> 0.59 (0.66 / 0.52) | 52% / 66% | 32.3 s (30-37) | (her sink is no attack) |
| The Toller | 0.39 -> 0.67 (0.94 / 0.40) | 52% / 68% | 36.3 s (23-51) | echo 4%, peal 1%, chains 0% (binds survived 100%) |

**How often the new moves really come (stage U3c).** `npx vite-node tools/bot/moves_report.ts 200 hard` counts the
launched attacks (not the nominal weights) at the first encounter with every block on: the immortal skilled bot, 200
seeds, both heroes (400 fights per column). The Toller makes 14 attacks, the Lich 12.

| Per fight (in % of the fights) | Hard before U3c | Hard after | Easy before U3c | Easy after | target |
|---|---|---|---|---|---|
| Toller: new moves, share | 15.0% | 26.2% | 17.4% | 23.8% | 40-55% (MISSED) |
| `chains` | 0.82 (57%) | 2.06 (96%) | 1.05 (67%) | 2.09 (94%) | >= 1.5 (85%) |
| - iron / break, in % of the fights | 29% / 36% | 67% / 66% | 45% / 39% | 67% / 69% | 60% each on Hard |
| `peal` | 0.68 (48%) | 1.15 (63%) | 0.71 (50%) | 0.87 (59%) | >= 1 (60%) (Easy just misses) |
| `echo` | 0.60 (47%) | 0.45 (37%) | 0.68 (49%) | 0.37 (32%) | >= 1 (60%) (MISSED, rarer than before) |
| `toll` / `pendulum` / `knell` | 6.2 / 1.6 / 4.1 | 6.1 / 1.3 / 3.0 | 6.6 / 1.6 / 3.3 | 6.8 / 1.2 / 2.7 | >= 1 |
| Toller fight, median | 35.8 s | 34.6 s | 43.5 s | 36.0 s | not longer than before |
| Lich: new moves, share | 27.7% | 49.5% | 27.7% | 49.5% | 45-55% |
| `soulfire` | 1.59 (83%) | 2.88 (97%) | 1.59 (83%) | 2.88 (97%) | >= 2 (85%) |
| `grasp` | 1.73 (86%) | 3.06 (98%) | 1.73 (86%) | 3.06 (98%) | >= 2 (85%) |
| `fan` / `wraiths` / `triple` | 3.6 / 2.5 / 2.5 | 2.6 / 1.8 / 1.7 | 3.6 / 2.5 / 2.5 | 2.6 / 1.8 / 1.7 | >= 1 |

A second seed range (1001-1200, Hard) agrees: Toller 16.0% -> 25.6%, 36.2 -> 34.0 s, iron 64%, break 66%, peal 1.14.

What was given up: the Toller's 40% and the echo. An echo keeps the field to itself for ~8.5 s until it is back, so
every target together takes a fight of 45-49 s, with the weights alone (peal 2.5, echo 2.5, chains 6, no `pick`: 48.8 s)
as well as with these rules. The fight length is the gate, so the echo paid. The whole set, to look at it (40.6% new
moves, every target met, 45.7 s at the median; 50 seeds):
`NG_MOVES='{"toller":{"pick":{"busy":1,"quiet":1},"peal":{"weight":3.5},"echo":{"weight":3.5},"chains":{"weight":6}}}'`.
A small guard on these shares: `tests/boss_move_shares.test.ts`.

| Fairness, Hard, 100 seeds per hero (`bosses_report.ts`), before U3c -> after | deaths / fight | fights survived (knight / wisp) | fight length, median |
|---|---|---|---|
| Lich | 0.29 -> 0.26 (200 seeds: 0.32 -> 0.32) | 66% / 88% -> 71% / 81% (25% -> 12% apart) | 28.7 -> 28.8 s |
| The Toller | 0.64 -> 0.35 (200 seeds: 0.54 -> 0.39) | 58% / 68% -> 69% / 80% (15% -> 14% apart) | 36.1 -> 34.4 s |

The Toller's longest fights: p90 46 s (43.6 s before, 100 seeds), max 61 s (60 s before). Binds survived: 100% -> 99%.
The Lich's grasp is now 58% of his victims (21% before, 50 seeds); his deaths per fight did not grow.

Simple bots (`tests/bossbots.test.ts`, every block on): Easy 8-10 of 10 for both bots and every boss; Medium 8-10 of
10, except the parry bot against the Toller (5 of 10, 4 without the U3b blocks: its old toll handling). Rows
tuned in the U3b balance pass (the weights are U3c's now): new-move weights (peal 2 -> 0.55, echo 1.5 -> 0.5, chains
1.5 -> 0.6), `hastenCount` 2 -> 1, the ring's `minHeroDist` 90 -> 70 (at 90 the hero in the centre, 77 px from the bell, never saw a ring),
`echo.ownsReturn`, soulfire 0.95 x speed (weight 1.4), grasp 3 hands at 1.2 x speed aimed within 1.0 rad. Targets
missed (the rows were tuned, not the targets): the Eye dies 0.25 per fight (< 0.3: the reachable beam side makes its
beam fairer); heroes are 21-24% apart in fights survived for the Lich, the Thorn Mother and the Toller (the old
bosses already split 15-24% without the blocks); the Toller's fights are 36 s at the median (the clear-field waits).
The bots learn the new things in `tests/` only, and only while such a thing exists (a ring, a bind, a grasp hand):
the skilled bot cuts a ring in front of it (keeping its parry for it) or dashes, the heuristic bot dashes across it;
a bound bot parries when parry-bound and dashes when iron-bound.

#### The release, 0.11.0 (every live block, all four heroes)

**The Toller's new moves come more often.** Only `bossMoves.toller` was tuned: `pick.busy` 0.01 -> 0.003, `pick.quiet` 5 -> 40, `echo` 6 -> 9,
`chains` 5 -> 4 (`peal` stays 14; the old rows of `bosses.toller` stay). `npx vite-node tools/bot/moves_report.ts 200 hard`, 200 seeds, Knight
and Wisp (400 fights per column), per fight and in % of the fights:

| | Hard before | Hard now | Easy before | Easy now | target |
|---|---|---|---|---|---|
| new moves, share | 26.2% | 30.3% | 23.8% | 28.1% | 40-55% (MISSED) |
| `peal` | 1.15 (63%) | 1.20 (63%) | 0.87 (59%) | 0.95 (58%) | >= 1 (60%) (Easy just misses) |
| `echo` | 0.45 (37%) | 0.67 (49%) | 0.37 (32%) | 0.56 (42%) | >= 1 (60%) (MISSED) |
| `chains` | 2.06 (96%) | 2.37 (100%) | 2.09 (94%) | 2.43 (100%) | >= 1.5 (85%) |
| - iron / break, in % of the fights | 67% / 66% | 71% / 73% | 67% / 69% | 69% / 75% | 60% each on Hard |
| `toll` / `pendulum` / `knell` | 6.1 / 1.3 / 3.0 | 5.5 / 1.8 / 2.5 | 6.8 / 1.2 / 2.7 | 6.2 / 1.6 / 2.3 | >= 1 |
| fight, median / p90 / longest | 34.6 / 46 / 61 s | 35.7 / 50 / 69 s | 36.0 / 49 s | 37.0 / 49 / 62 s | median not longer than before U3c: 35.8 / 43.5 s |

(Medium: 25.0% -> 28.8%, echo 0.43 -> 0.62, 35.2 -> 35.6 s. Hard, seeds 1001-1200: 25.6% -> 30.9%, 34.0 -> 36.0 s.) The share is bought with
time, and the fight length is the gate: this is the best mix whose median stays under it. The next steps up, for whoever moves the gate:
`pick` 0.05 / 40, `peal` 16, `echo` 12, `chains` 6 gives 36% at 40.8 s; 0.065 / 40, 20, 4, 16 gives 38.5% at 39.9 s. The longest fights got longer
(p90 46 -> 50 s). The Lich is unchanged (new moves 49.5%), the Thorn Mother picks spores 4.4, bloom 2.9, lash 2.9 and hedge 1.8 times a
fight: no move of either is rare.

**Every boss, every hero.** `npx vite-node tools/bot/bosses_report.ts 50 <difficulty>`, first encounter, 50 seeds, in the order Knight / Wisp / Mage /
Monk. *Won*: fights won by the skilled bot; *simple bots*: the one that only dodges, then the one that only parries.

| | won | simple bot, dodging | simple bot, parrying | fight, median | deaths / fight (immortal bot) |
|---|---|---|---|---|---|
| Easy: Eye | 76 / 82 / 76 / 74% | 62 / 62 / 62 / 62% | 98 / 94 / 96 / 88% | 28.9 s | .54 / .24 / .28 / .32 |
| Easy: Lich | 88 / 96 / 98 / 90% | 98 / 94 / 98 / 98% | 100 / 96 / 100 / 100% | 30.3 s | .12 / .04 / .02 / .10 |
| Easy: Thorn Mother | **78** / 82 / 88 / 84% | 90 / 88 / 92 / 90% | 92 / 90 / 94 / 94% | 34.1 s | .30 / .18 / .12 / .18 |
| Easy: Toller | 88 / 98 / 96 / 90% | 94 / 96 / 100 / 94% | 96 / 96 / 100 / 86% | 38.8 s | .14 / .02 / .04 / .12 |
| Medium: Eye | 72 / 88 / 88 / 86% | 78 / 78 / 78 / 78% | 94 / 90 / 88 / 86% | 28.7 s | .32 / .12 / .12 / .18 |
| Medium: Lich | 78 / 96 / 94 / 92% | 92 / 94 / 94 / 92% | 100 / 98 / 98 / 98% | 29.7 s | .22 / .04 / .16 / .08 |
| Medium: Thorn Mother | 82 / 84 / 84 / 88% | 96 / 90 / 96 / 96% | 98 / 94 / 98 / 98% | 32.8 s | .24 / .18 / .20 / .14 |
| Medium: Toller | 78 / 96 / 94 / **56**% | 90 / 88 / 92 / 90% | 72 / 86 / 94 / 72% | 38.0 s | .24 / .04 / .06 / .58 |
| Hard: Eye | 78 / 78 / 88 / 80% | 76 / 76 / 76 / 76% | 98 / 88 / 92 / 92% | 28.1 s | .28 / .22 / .12 / .20 |
| Hard: Lich | 78 / 82 / 90 / 94% | 84 / 80 / 86 / 84% | 92 / 86 / 98 / 86% | 28.7 s | .22 / .22 / .10 / .06 |
| Hard: Thorn Mother | 52 / 66 / 64 / 60% | 76 / 84 / 80 / 76% | 80 / 82 / 84 / 78% | 32.3 s | .66 / .52 / .62 / .56 |
| Hard: Toller | 62 / 82 / 86 / 58% | 48 / 72 / 98 / 48% | 64 / 80 / 94 / 54% | 36.3 s | .68 / .56 / .28 / .78 |

- **The gate** (both simple bots beat each new boss on Easy in >= 8 of 10) holds for all four heroes: 9 or 10 of 10 on the first 10 seeds, 86%
  or more on 50.
- **Under 80% on Easy** and left as it is: the skilled bot with the Knight against the Thorn Mother (78%), and against the Eye with three of the
  heroes (74-76%).
- **The Eye drifts now, and that cuts both ways** (Easy, against the rules of 0.10.0): the skilled bot wins 76 / 82% with the Knight / Wisp
  instead of 46 / 74%, the bot that only dodges 62% instead of 88%. With `NG_FLAGS=-bossMotion` both are the old numbers. 15 of its 19 deaths are
  the violet ring, fired from a body that had come closer. The walking solver finds a way through every one of these patterns; whether a
  beginner does is for the balance pass to judge (`bossMotion.eye.speed`, 14 px/s, is the number).
- Heroes apart in fights won on Hard (target 15%): Eye 11%, Lich 17%, Thorn Mother 21%, Toller 33% (the Monk 58%, the Mage 86%). On Medium the
  Monk is the weak one against the Toller too: 56%.

**Enabling.** `bossOrder`, `bossMotion` and `bossMoves` are separate rules changes (all three went live with 0.11.0).
`bossMoves` without the Toller enabled adds only the Lich's moves.

**Boss art.** The redrawn bosses (`docs/ASSETS_SPEC.md` "Boss art") are drawn under any rules since 0.11.0: the Lich is the
`lich_king_*` family (the first Lich, `lich_mage_*`, is gone from the generators and the atlas; nothing in the live game drew him any
more), the Thorn Mother and the Toller use their redrawn rows, and the boss moves are art (bone hands in red crack rings, chain links
and coils, soulfire embers, the rasterised ring). Still drawn in code: the chain's spot circle, the echo's border ticks and the wind-up
lines / rings. The art is render only: not a rules change, not in the fingerprint.

### `newHeroes`: the Mage and the Monk

Two more playable heroes, live since 0.11.0. Their HeroDefs are the data of the block (`FEATURES.newHeroes.mage` / `.monk`), not rows of the table
`HEROES`: that table is in the fingerprint. `HERO_IDS` (`knight, wisp, mage, monk`: append only, the index is the replay byte) names
them, but a build KNOWS a hero only through `heroIds(features)`, `isHeroId(v, features)` and `heroDef(id, features)`. With the flag off
the hero page, the save data, the board, the Worker and the replay decoder treat `mage` and `monk` like any unknown word
(`tests/new_heroes.test.ts`, `server/test/worker.test.ts`). Rules: `src/sim/sim.ts`, by `ability.kind` and typed HeroDef fields, never
by name; no PRNG.

| | Knight | Wisp | Mage | Monk |
|---|---|---|---|---|
| Parry zone | arc 120, radius 23 | ring, radius 22 | ring, radius 20 | arc 90, radius 42 |
| Shots per pulse | 3 | 3 | 2 | 8 |
| Recovery after a hit / a whiff | 0.9 / 1.4 s | 0.9 / 1.4 s | 1.4 / 3 s | 1.85 / 2 s |
| PERFECT: the edge within | 17.25 px | 16.5 px | 15 px | 14 px |
| PERFECT: share of the pulses that hit (Hard, reference bot, 400 seeds) | 89% | 87% | 84% | 21% |
| Dash | 80 px in 0.2 s | 100 px in 0.2 s | BLINK: 70 px at once | 80 px in 0.2 s |
| Dash cooldown | 3 s | 3 s | 2.5 s | 3 s |
| Ability | guard | ember trail | WARD: 1.5 s, radius 9, 20 points | none |

- **Blink** (`blink: true`): the whole distance on the dash's first tick, clamped to the arena; the i-frames of a dash (0.12 s, from
  the jump on); it never turns the aim. Nothing between the start and the landing counts: no hit, no pickup. A ring of the Toller she
  jumps counts as passed. It frees from an iron chain like a dash; a parry-break chain forbids it like a dash; a chain that lands
  during its i-frames misses, as it misses a hero who is dashing.
- **Ward** (`ability.kind: 'ward'`): every successful pulse (the definition of the multiplier step and of the guard charge: a cracked
  shell, a cut knot or a passed ring alone is none) leaves it where she stands, instead of the last one. It acts from the same tick on:
  the parryable, non-armored shot that touches it (the nearest, then the older one) is destroyed and the ward is gone. Never a piece of
  the orb its own pulse just burst. Scored by the rules of a trail kill: 20 x the multiplier (the trail's kills pay 10 x; x2 under Double
  Score), no multiplier step, no refresh of the reset timer, not a parry; a splitting orb goes whole. Red threats pass. Its time is real ticks (Slow Time does not
  stretch it). `SimState.ward` exists only for a hero with the ability.
- **Palm**: no rule of its own. A cone of 90 degrees through the ONE zone function (`src/sim/parryZone.ts`), long, and slow to come back.
  His PERFECT is about four times rarer than anyone's: 14 px instead of the common 0.75 x radius (31.5 px). It is a brake on his score:
  with the common rule his median on seeds 1-2000 was 3201 before the release, and the Knight's 23% below it.
- **The Monk's dash** has the common rules (80 px, i-frames for the first 0.12 s). It LOOKS like an ink cloud that hides him, and only while
  nothing can hurt him; the Knight's looks like a shield ram and blocks nothing (render only; docs/ASSETS_SPEC.md "The dashes").
  This flag switches BOTH looks: without it the Knight dashes with his old cloak trail (`tests/dark_look.test.ts`).
- Optional HeroDef fields, for any hero: `blink`, `dashCooldownSeconds`, `parry.cooldownSeconds`, `parry.whiffCooldownSeconds`,
  `parry.perfectRadius`. Without them a hero has the common numbers of TUNING.
- `maxPossibleScore(ticks, features)` takes the heroes of the build: the shortest parry recovery, the most kills per pulse and the best
  ability term (trail per dash, or one ward kill per pulse). `tests/new_heroes_score.test.ts`.

**Parity**, the rules of 0.11.0 (Hard, `NG_DODGE=0 npx vite-node tools/bot/balance.ts 2000 hard`; survival / score):

| Seeds | Knight | Wisp | Mage | Monk | Weakest below the strongest |
|---|---|---|---|---|---|
| **1-2000, medians: the gate (12%)** | 78 s / 3203 | 80 s / 3191 | 88 s / 3483 | 84 s / 3566 | **11.6% / 10.5%** |
| 1-2000, means | 85 s / 3915 | 82 s / 3669 | 87 s / 3521 | 84 s / 3783 | 5.6% / 10.1% |
| 2001-4000, medians | 76 s / 3115 | 85 s / 3456 | 86 s / 3327 | 77 s / 3194 | 11.6% / 9.9% |
| 1-50, medians | 86 s / 3858 | 89 s / 3373 | 94 s / 3704 | 83 s / 3463 | 11.7% / 12.6% |
| 1-150, medians | 71 s / 3203 | 83 s / 3248 | 86 s / 3518 | 83 s / 3506 | 17.4% / 9.0% |

**How to read it.** The last two rows prove nothing. Hardly anyone dies in the calm after the first boss (70-80 s), the medians lie at
its edge, and on a few hundred seeds they jump by 10 s or more. So a change of a hero is judged on 2000 seeds, medians and means.
`tests/new_heroes_balance.test.ts` is only a guard on the means of 150 seeds, with 15%.

**The Mage was tuned for the release**, in the shape the author gave her; the other three were not touched. With her old numbers and
every block on, the weakest hero was 14.1% below her in median survival. Now: two shots a pulse instead of three, a recovery of 1.4 / 3 s instead of 1.3 /
2.2, a blink of 70 px every 2.5 s instead of 60 every 2.2, a ward of 1.5 s instead of 2 that pays 20 points instead of 10. The points
keep her score in step: with 10 her median still passes, but her mean score is 17% behind.

**Limits.** The bot's dash is for what cannot be parried. A player who also dashes out of violet shots while the parry recovers
(`NG_ESCAPE=1`; the same player for every hero) sets the four 17% apart: 80 s / 3302 (Knight), 89 / 3797 (Wisp), 97 / 3928 (Mage) and
87 / 3813 (Monk) on seeds 1-2000 (30% under the old rules). It is a known limit, not a gate. The gate is Hard only: on Easy (seeds 1-150) the medians
are 141, 171, 184 and 146 s in the order of the table (23.5% apart, scores 28.9%; the means 14.3% / 7.2%), on Medium (seeds 1-300) 118, 112, 115 and
116 s (5.0% apart, scores 14.7%; the means 4.3% / 9.1%). The new bosses with every hero: "The release, 0.11.0" above.

Look (render only, docs/ASSETS_SPEC.md "The palm and the ward"): `palmView.ts` / `monkPalm.ts` / `palmArt.ts` and `wardView.ts` /
`mageWard.ts` draw with and without the effects layer and under every setting. The Monk's hand strikes on tick 4, lies spent (65%) where
it struck for 14 ticks after the parry and dissolves within 16 more, 35 ticks (0.58 s) in all; it stops nothing after the parry. The hero page
shows more than two heroes as a grid (desktop) and saves nothing in a preview.

### Dev preview (`npm run dev` only)

Look at one thing of the live game at once, at a dark block, or at the game without a live one, without editing a file. The
parameters are read only when `import.meta.env.DEV` is true: in a production build the code is dead (`tests/prodbundle.test.ts`).

- `?boss=thorn|toller|eye|lich`: the FIRST boss of the run (an unrecorded option, like `?wave=`; ignored for a disabled
  boss);
- with `?wave=3` the first boss comes at once, `&play=1` skips the title;
- `?hero=knight|wisp|mage|monk`: the hero of every run. The title's hero page offers every hero of the flags, a pick there replaces
  this one until the page is reloaded; neither is ever saved. `http://localhost:5173/?hero=mage`;
- `?flags=knot,briar`: these blocks ON TOP of the live ones, by name. `?flags=dark`: every block off (the rules of 0.10.0);
  `?flags=dark,newHeroes`: only the named ones;
- `?fx=0`: without effects v2 (`src/render/fxV2.ts`), `?light=0`: without the light (`src/render/lightV2.ts`), both render only; together
  they are the old look;
- `?relief=1`: every boss of the run comes with two attacks left, so the end of the boss scene (docs/ASSETS_SPEC.md "Effects
  v2") is seconds away. It changes the state of the run, so such a run is a preview run like every other here: not
  recorded, no best score, never sent. `http://localhost:5173/?relief=1&play=1&wave=3&boss=toller` (or `boss=lich`, `thorn`, `eye`);
- `?skin=knight|wisp|mage|monk`: the look of that skin (docs/HERO_ART_SPEC.md) over the hero of the run (`?hero=`, else the
  saved one): the rules, the hurtbox and the replay hero stay his. A skin whose idle frame is not in the atlas yet is
  ignored with a console warning;
- `?hitbox=1`: a 1 px ring at the TRUE hurtbox (`TUNING.hero.radius`, 3 px, round the sim position). Both are render-only,
  work alone or with everything here, and make the run a preview run;
- `?attack=<pattern>`: EVERY attack of the first boss is that one (another unrecorded option, `forceAttack`). The name
  alone picks the boss: eye `ring beam spawns`; lich `fan wraiths triple soulfire grasp`; thorn `hedge bloom lash
  spores`; toller `toll pendulum knell peal echo chains`. `&chain=iron|break` fixes the variant of the chains. A pair
  that does not fit (`boss=lich&attack=chains`), an unknown name or an attack whose block is off (`flags=dark`) is ignored
  with a console warning.

A forced attack still obeys its start rules; when one refuses it, the normal draw happens for that pick: the last
segment is never a peal, an echo or a chain; no peal or echo with the hero within 70 px of the bell (stand away from
it) or while the dash would not be back in time; no ring and no second chain while a chain lives (a parry-break bind allows only
tolls); an iron chain with the dash on cooldown is a toll (do not waste the dash); no pendulum over a toll, one knell at a time, one hedge at a time. A forced peal, echo or
chain also waits for a clear field as always.

Examples: `http://localhost:5173/?boss=thorn&wave=3&play=1`, `http://localhost:5173/?boss=toller&wave=3&play=1&hero=monk`, the hunts:
`http://localhost:5173/?flags=knot,briar&wave=4&play=1`, a skin over another hero: `http://localhost:5173/?skin=wisp&hero=knight&hitbox=1&play=1`,
the game of 0.10.0 as it looked then (but for the redrawn Lich): `http://localhost:5173/?flags=dark&fx=0&light=0`.

One attack again and again (append `&hero=knight`, `wisp`, `mage` or `monk`):

| Boss | URL |
|---|---|
| Eye | `http://localhost:5173/?attack=beam&play=1&wave=3` |
| Lich, soulfire | `http://localhost:5173/?attack=soulfire&play=1&wave=3` |
| Lich, grasp | `http://localhost:5173/?attack=grasp&play=1&wave=3` |
| Thorn Mother | `http://localhost:5173/?attack=hedge&play=1&wave=3` |
| Toller, peal | `http://localhost:5173/?attack=peal&play=1&wave=3` |
| Toller, echo | `http://localhost:5173/?attack=echo&play=1&wave=3` |
| Toller, iron chains | `http://localhost:5173/?attack=chains&chain=iron&play=1&wave=3` |
| Toller, parry-break chains | `http://localhost:5173/?attack=chains&chain=break&play=1&wave=3` |

A preview run is never saved, never submitted, never counts as a
best, has no replay, and shows a PREVIEW tag in the HUD.
