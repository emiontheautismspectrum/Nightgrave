/**
 * FEATURE BLOCKS (docs/FEATURES.md, docs/ROADMAP_V2.md sections 4 and 6). A block is a set of rules that ships DARK: all
 * of its data lives here from the first merge, behind `enabled: false`, until a release turns it on. 0.11.0 turned on
 * every block but the hunts (`knot`, `briar`), which stay dark.
 *
 * - A disabled block is never read by the sim (only its `enabled` flag is) and is NOT part of the fingerprint:
 *   `tuningHash()` appends the ENABLED blocks only, and nothing at all when none is enabled.
 * - The flags reach the sim through `SimParams` (`makeParams(difficulty, hero, features)`), which defaults to these
 *   production `FEATURES`: bots and tests run a variant without editing this file (`withFeatures`, `productionWith`).
 * - A replay recorded by a variant carries `tuningHash(variant)`, which no production build accepts.
 * - Changing an ENABLED block, or enabling one, changes the rules: it changes the fingerprint and needs a
 *   `CLIENT_VERSION` bump and the cut-over of docs/DEPLOY.md.
 */

import type { HeroDef } from './heroes'; // a type only: heroes.ts reads this file, never the other way round

/** The set pieces of the pattern pack, in pool order (they come AFTER the existing patterns of TUNING.patterns). */
export const PACK_KEYS = ['spiral', 'gapRing', 'pincer', 'curtain', 'echoFan', 'crossfire', 'pulseRings', 'heavyLine', 'slowThenFast', 'stalkerPair'] as const;
export type PackKey = (typeof PACK_KEYS)[number];

/** Every pack row: its weight in the director's pool and the first wave it may be picked in (like TUNING.patterns). */
interface PackRow {
  readonly weight: number;
  readonly unlockWave: number;
}
/** A count that grows with the wave: min(maxCount, count + floor(countPerWave * wave)). */
interface Counted {
  readonly count: number;
  readonly countPerWave: number;
  readonly maxCount: number;
}

/**
 * PATTERN PACK: ten set pieces built from the existing threats only (orbs, rune shards, blades, wraiths, stalkers).
 * Violet stays parryable; red (blades) appears only in `crossfire` and `stalkerPair`. Times in seconds, distances in
 * px, angles in radians. The entity cap of each pattern follows from its row (`packEntityCap`).
 */
export interface PatternPack {
  readonly enabled: boolean;
  /**
   * The long pieces (curtain, crossfire, stalkerPair) are not started in the last `bossLeadSeconds` before a boss
   * wave, so they are over, or nearly, when the boss makes its first attack.
   */
  readonly bossLeadSeconds: number;
  /**
   * A rune glows, then emits small orbs one by one over `seconds` while the direction turns `turns` full circles; the
   * first orb flies at the hero's position when the rune lit up, +- `aimRad`.
   */
  readonly spiral: PackRow & Counted & { readonly telegraphSeconds: number; readonly seconds: number; readonly turns: number; readonly aimRad: number };
  /** A rune burst whose shard ring has ONE gap of `gapRad`; the gap opens within `gapAimRad` of the hero's direction. */
  readonly gapRing: PackRow & Counted & { readonly telegraphSeconds: number; readonly gapRad: number; readonly gapAimRad: number };
  /** Two orb fans from opposite edges, both aimed at the hero (`count` is per fan). */
  readonly pincer: PackRow & Counted & { readonly arc: number };
  /**
   * A line of large orbs, `spacingPx` apart, sweeps the arena from the edge farther from the hero at `speedFactor` x
   * the large-orb speed. One gap of `gapPx` (centre to centre), within `reachFraction` of the distance the hero can
   * WALK before the line arrives. At most one curtain at a time.
   */
  readonly curtain: PackRow & { readonly spacingPx: number; readonly gapPx: number; readonly reachFraction: number; readonly speedFactor: number };
  /** An orb fan, then the same fan `echoSeconds` later, turned by half the gap between its rays. */
  readonly echoFan: PackRow & Counted & { readonly arc: number; readonly echoSeconds: number };
  /**
   * Two stalkers step out of hollows on two different sides and cast at the same moment: `count` blades each, side by
   * side in lanes `laneGapPx` apart, all leaving at the end of the cast (the usual caster tell).
   */
  readonly crossfire: PackRow & Counted & { readonly idleSeconds: number; readonly laneGapPx: number };
  /** One rune fires `rings` full shard rings `ringGapSeconds` apart, each turned by a third of the shard spacing. */
  readonly pulseRings: PackRow & Counted & { readonly telegraphSeconds: number; readonly rings: number; readonly ringGapSeconds: number };
  /** Large orbs from points `spacingPx` apart along the far edge, flying parallel, launched `staggerSeconds` apart. */
  readonly heavyLine: PackRow & Counted & { readonly spacingPx: number; readonly staggerSeconds: number };
  /**
   * `wraiths` wraiths, then `delaySeconds` later ONE small orb at `fastFactor` x the orb speed, from a point at least
   * `minDist` away, aimed ahead of the hero's drift since the wraiths appeared (`leadFraction` of the flight time).
   */
  readonly slowThenFast: PackRow & { readonly wraiths: number; readonly delaySeconds: number; readonly fastFactor: number; readonly minDist: number; readonly leadFraction: number };
  /** Two stalkers; the second casts `staggerSeconds` after the first (first: a violet fan; second: any attack). */
  readonly stalkerPair: PackRow & { readonly idleSeconds: number; readonly staggerSeconds: number };
}

/**
 * HEX KNOT (package B1 "Hunts"): a stationary hollow violet ring on a fuse, far from the hero. Its body is harmless.
 * A pulse that covers it (the ONE parry zone, radius `radius`) destroys it: it scores like a parried projectile (the
 * first kill of a pulse pays parryBase x the multiplier and steps it, later kills extraKillPoints) and refreshes the
 * chain, but it is never PERFECT and gives no guard charge. Not destroyed when the fuse ends (counted in ticks, not
 * slowed by Slow Time, the same on every difficulty), it bursts into `shards` rune shards. No knot is created in the
 * last `fuseSeconds + bossLeadSeconds` before a boss wave, so every fuse has ended when the boss arrives.
 */
export interface HexKnot {
  readonly enabled: boolean;
  readonly weight: number;
  readonly unlockWave: number;
  readonly maxActive: number;
  readonly fuseSeconds: number;
  readonly shards: number;
  /** Created at least this far from the hero and this far inside the arena edge, and `spacingPx` from another knot. */
  readonly minHeroDist: number;
  readonly edgeInset: number;
  readonly spacingPx: number;
  /** The body radius the parry zone tests against (the sprite is 12 x 12). */
  readonly radius: number;
  /** The Wisp's ember trail does not destroy knots (ROADMAP_V2 open question 4). */
  readonly trailProof: boolean;
  readonly bossLeadSeconds: number;
}

/**
 * BRIAR LINE (package B1 "Hunts"): a band of thorns (red, unparryable, lethal on touch; the dash i-frames pass) across
 * the whole arena with ONE gap of `gapPx`. It enters from the edge farther from the hero after `telegraphSeconds` of
 * warning and creeps at `speed` px/s (x the difficulty and wave speed, slowed by Slow Time like projectiles). The gap
 * centre lies within `reachFraction` of the distance the hero can WALK before the line arrives. At most `maxActive`;
 * never with a pattern-pack curtain alive (both ways); none is started that would (unslowed) still be alive
 * `bossLeadSeconds` before a boss wave, and a line still there at a boss intro withers.
 */
export interface BriarLine {
  readonly enabled: boolean;
  readonly weight: number;
  readonly unlockWave: number;
  readonly maxActive: number;
  readonly telegraphSeconds: number;
  readonly speed: number;
  /** Half the thickness of the band (px). */
  readonly halfWidth: number;
  readonly gapPx: number;
  readonly reachFraction: number;
  readonly bossLeadSeconds: number;
}

/** The row every new boss shares (the old bosses keep theirs in TUNING.bosses, which is always hashed). */
interface NewBossRow {
  readonly enabled: boolean;
  /** HP = attacks (clamped to 10..15), the time between attack starts, the default wind-up (>= 15 ticks). */
  readonly segments: number;
  readonly cadenceSeconds: number;
  readonly windupSeconds: number;
  /** Where the body stands for the whole fight (top-centre, like the Eye). */
  readonly x: number;
  readonly y: number;
}
/** A weighted attack of a new boss (one launch = one segment, however long it emits). */
interface AttackRow {
  readonly weight: number;
}

/**
 * THORN MOTHER (package B3): a huge root-and-thorn matriarch at the top of the clearing. Her attacks are ROOTS that
 * erupt from the ground. Counts scale with the difficulty density like the old bosses' (capped), speeds with the
 * difficulty speed and the encounter bonus. No knots in her fight.
 */
export interface ThornMother extends NewBossRow {
  /**
   * A root line with ONE gap (the `Wall` entity of the briar line, owned by the attack serial): red, lethal, creeping;
   * the dash i-frames pass. The same placement and fairness as the briar line (the gap within `reachFraction` of the
   * walking reach). The gap's lane never passes within `bossClearPx` of her body (else a spore fan is the attack).
   * Never picked while a wall or a pattern-pack curtain is alive.
   */
  readonly hedge: AttackRow & { readonly telegraphSeconds: number; readonly speed: number; readonly halfWidth: number; readonly gapPx: number; readonly reachFraction: number; readonly bossClearPx: number };
  /**
   * `count` (max `maxCount`) ground blooms at seeded spots >= `minHeroDist` from the hero and `spacingPx` apart light
   * up during the wind-up; each bursts into a violet shard ring of `shards` (max `maxShards`) with ONE gap of `gapRad`
   * (centred within `gapAimRad` of the hero's direction), the first at the launch, then one every `staggerSeconds`.
   */
  readonly bloom: AttackRow & { readonly count: number; readonly maxCount: number; readonly staggerSeconds: number; readonly minHeroDist: number; readonly edgeInset: number; readonly spacingPx: number; readonly shards: number; readonly maxShards: number; readonly gapRad: number; readonly gapAimRad: number };
  /** A short red arc: `count` (max `maxCount`) blades over `arc` rad from her body, along the wind-up's line. */
  readonly lash: AttackRow & { readonly count: number; readonly maxCount: number; readonly arc: number; readonly speedFactor: number };
  /** A violet orb fan of `count` small orbs over `arc` rad, aimed at the hero at the launch. */
  readonly spores: AttackRow & { readonly count: number; readonly arc: number };
}

/**
 * THE TOLLER (package B5): a tall bell-headed figure with chains. It keeps a BEAT of `beatTicks`: every attack starts
 * (its wind-up) and launches on a beat tick; `cadenceSeconds` is a whole number of beats; wind-ups are counted in
 * beats (`windupBeats`, >= 15 ticks).
 */
export interface TheToller extends NewBossRow {
  readonly beatTicks: number;
  readonly windupBeats: number;
  /**
   * `rings` violet orb rings on consecutive beats, `count` (max `maxCount`) orbs each, every ring with ONE gap of
   * `gapRad` (at least 1.6 x the ring spacing, so it reads). The rhythm: parry ring 1, walk through ring 2's gap
   * (centred within `gapAimRad` of the hero's direction), parry ring 3; ring k's gap is turned by (k - 1) x
   * `gapStepRad` from ring 2's (at least the gap + 0.5 rad: two consecutive gaps never overlap).
   */
  readonly toll: AttackRow & { readonly rings: number; readonly count: number; readonly maxCount: number; readonly gapRad: number; readonly gapStepRad: number; readonly gapAimRad: number; readonly speed: number };
  /**
   * The red beam (the Eye's beam entity) swung out from the bell and back: pass 1 sweeps `sweepDeg` at `degPerSecond`
   * (<= 60) from a start line fixed at the wind-up (offset from the hero like the Eye's), pass 2 starts when pass 1
   * ends and sweeps back to the start line. Everything behind the start line is safe for the whole attack.
   */
  readonly pendulum: AttackRow & { readonly windupBeats: number; readonly degPerSecond: number; readonly sweepDeg: number; readonly halfWidth: number; readonly length: number; readonly offsetMinPx: number; readonly offsetMaxPx: number };
  /** A ring of `count` (max `maxCount`) red blades with TWO gaps of `gapRad`; never two knells alive at once. */
  readonly knell: AttackRow & { readonly count: number; readonly maxCount: number; readonly gapRad: number; readonly gapAimRad: number; readonly speedFactor: number };
}

/** The new bosses, one row each: every row is its own flag (`withFeatures('thorn')`, or both with 'bosses'). */
export interface NewBosses {
  readonly thorn: ThornMother;
  readonly toller: TheToller;
}
export const NEW_BOSS_KINDS = ['thorn', 'toller'] as const;
export type NewBossKind = (typeof NEW_BOSS_KINDS)[number];

/**
 * BOSS ORDER (package U3b): every boss wave draws its kind among ALL bosses of the run (the Eye, the Lich and every
 * enabled new boss) instead of the fixed cycle, with no immediate repeat. The draw is an integer hash of (seed, n)
 * (boss.ts `randomBossKind`): no PRNG draw, so nothing else shifts. With only the two old bosses it is an
 * alternation whose first boss is drawn.
 */
export interface BossOrder {
  readonly enabled: boolean;
}

/** A drifting body (BOSS MOTION): its speed (px/s, along a straight line to its target) and its render-only bob. */
interface DriftRow {
  readonly speed: number;
  /** RENDER ONLY (the sim's x, y carry no bob): amplitude (px) and period (s) of the bob drawn on top. */
  readonly bobPx: number;
  readonly bobSeconds: number;
}

/**
 * BOSS MOTION (package U3b): the bodies move (src/sim/bossMotion.ts). Every body is HELD (does not move) from the
 * start of an attack (the Lich's teleport-out, every wind-up) to its launch, and while a beam, a deferred emission or
 * a ring of the boss is alive: telegraphs fixed at the wind-up start always match the attack. Motion begins at the
 * intro's end. Targets and spots come from an integer hash of (seed, boss start, pick): no PRNG draw.
 */
export interface BossMotion {
  readonly enabled: boolean;
  /** The drift band: at least `inset` px inside the arena on every side, and no lower than y = `yMax`. */
  readonly inset: number;
  readonly yMax: number;
  /** A drift target is never within this distance of the hero at the moment it is picked. */
  readonly minHeroDist: number;
  /** Eye Sentinel: slides between seeded targets in the band. */
  readonly eye: DriftRow;
  /** Lich Mage: drifts the same way; its teleports stay as they are, and the drift goes on from the new spot. */
  readonly lich: DriftRow;
  /**
   * Thorn Mother: stands; before every `relocateEvery`-th attack she SINKS (`sinkSeconds`, she cannot launch) and
   * EMERGES (`emergeSeconds`) at a seeded band spot >= `emergeMinHeroDist` from the hero, then winds up there.
   */
  readonly thorn: { readonly relocateEvery: number; readonly sinkSeconds: number; readonly emergeSeconds: number; readonly emergeMinHeroDist: number };
  /** The Toller does not drift (speed 0): it teleports only with its `peal` (FEATURES.bossMoves). */
  readonly toller: { readonly speed: number };
}

/** A lethal ring of the Toller (FEATURES.bossMoves): a full red circle, not a ring of projectiles (state.ts `Ring`). */
interface RingRow extends AttackRow {
  /** Wind-up in beats (>= 2): the bell swings, the ring forms as ticks around the body. */
  readonly windupBeats: number;
  /** Expansion speed (px/s at difficulty speed 1; x the difficulty speed and the encounter bonus; Slow Time slows it). */
  readonly speed: number;
  readonly halfWidth: number;
  readonly startRadius: number;
  /** Not picked, and a toll at the launch instead, while the hero is within this distance of the bell. */
  readonly minHeroDist: number;
}

/**
 * THE TOLLER'S NEW MOVES (FEATURES.bossMoves.toller; read only while the Toller itself is enabled). The ring is
 * answered by the PARRY (a pulse covering the ring's nearest point cuts a gap there) or the DASH (i-frames); walking
 * cannot pass a full ring. The chains BIND the hero (no damage). See docs/FEATURES.md.
 */
export interface TollerMoves {
  /** The ring rule of every Toller fight with this block: cuts, and the launch deferral around a ring. */
  readonly ring: {
    /** A cut opens a gap of this half-angle (rad) at the angle of the cut; at most `maxGaps` per ring. */
    readonly cutHalfRad: number;
    readonly maxGaps: number;
    /** No other attack of the boss launches while a ring will reach the hero's distance within `holdSeconds`, or
     * passed it less than `passedSeconds` ago (the launch waits for the first free beat). */
    readonly holdSeconds: number;
    readonly passedSeconds: number;
  };
  /**
   * THE PICK (stage U3c; the table, not the moves): the peal, the echo and the chains start only on a clear field, so
   * drawn over a ringing toll (an orb in flight or a ring to come) they only make the Toller stand and wait ~4 s. Their
   * weights are multiplied by `busy` then (for the peal and the echo also while a ring is out: no ring right after a
   * ring) and by `quiet` otherwise; the pendulum, which never swings over a toll, gets `quiet` too. One PRNG draw.
   */
  readonly pick: { readonly busy: number; readonly quiet: number };
  /**
   * PEAL: a ring expands from the bell (at least fast enough to leave the arena in `maxLeaveSeconds`); then the Toller
   * teleports to a hashed spot of its band (>= `teleportMinHeroDist` from the hero) and its next `hastenCount` attacks
   * come `hastenBeats` beats sooner (never closer than 2 beats).
   */
  readonly peal: RingRow & { readonly maxLeaveSeconds: number; readonly teleportInset: number; readonly teleportYMax: number; readonly teleportMinHeroDist: number; readonly hastenCount: number; readonly hastenBeats: number };
  /**
   * ECHO: the ring expands to the farthest arena corner + `edgeMarginPx`, HOLDS there (outside the arena) for
   * `holdSeconds`, then contracts back to the bell at `returnFactor` x its speed; the whole life <= `maxLifeSeconds`.
   */
  readonly echo: RingRow & {
    readonly edgeMarginPx: number;
    readonly holdSeconds: number;
    readonly returnFactor: number;
    readonly maxLifeSeconds: number;
    /** No other attack of the boss starts or launches while the echo is out beyond the hero (until it passed him back). */
    readonly ownsReturn: boolean;
  };
  /**
   * CHAINS: a chain lands on the hero's position fixed at the wind-up start (wind-up >= `telegraphSeconds`, whole
   * beats); a hero still within `spotRadius` at the landing is BOUND. IRON (weight `ironWeight`): bound `ironSeconds`,
   * the dash breaks it (cast only while the dash is ready). BREAK (weight `breakWeight`): bound until `breakParries`
   * pulses were fired or `maxSeconds` passed; no dash meanwhile; the boss launches only the `allow` patterns (a toll's
   * rings then come `boundRingBeats` beats apart: longer than the recovery of the Knight's and the Wisp's parry, not of
   * the Mage's and the Monk's; that each of the four gets through is proved in tests/toller_moves.test.ts).
   */
  readonly chains: AttackRow & {
    readonly windupBeats: number;
    readonly telegraphSeconds: number;
    readonly spotRadius: number;
    readonly ironWeight: number;
    readonly breakWeight: number;
    readonly ironSeconds: number;
    readonly breakParries: number;
    readonly maxSeconds: number;
    readonly allow: readonly ('toll')[];
    readonly boundRingBeats: number;
  };
}

/**
 * BOSS MOVES (package U3b): new attacks of the existing bosses. A row is read only for a boss that exists in the run
 * (`toller` needs FEATURES.bosses.toller enabled too; else it is ignored).
 */
export interface BossMoves {
  readonly enabled: boolean;
  readonly toller: TollerMoves;
  readonly lich: LichMoves;
}

/**
 * THE LICH'S NEW MOVES (FEATURES.bossMoves.lich; the old rows of TUNING.bosses.lich are untouched, these weights join
 * its table after the old patterns). No new projectile kinds.
 */
export interface LichMoves {
  /**
   * SOULFIRE: a violet orb spiral from the Lich's body (where it stood at the launch) over `durationSeconds`: `count`
   * (max `maxCount`) small orbs, each turned from the last by `turns` x 2 pi / count, never less than `gapRad` (a walking
   * hero passes between two shots). Emitted through the deferred queue: one attack, one segment.
   */
  readonly soulfire: AttackRow & { readonly count: number; readonly maxCount: number; readonly durationSeconds: number; readonly turns: number; readonly gapRad: number; readonly speedFactor: number };
  /**
   * GRASP: `count` (max `maxCount`) bone hands: ground spots >= `minHeroDist` from the hero and `spacingPx` apart light up
   * for `telegraphSeconds` (the wind-up), then each bursts into a red ring of `blades` blades with ONE gap (>= `gapRad`
   * and >= 1.6 x the ring spacing) centred within `gapAimRad` of the hero's direction, `staggerSeconds` apart.
   */
  readonly grasp: AttackRow & { readonly count: number; readonly maxCount: number; readonly telegraphSeconds: number; readonly staggerSeconds: number; readonly minHeroDist: number; readonly spacingPx: number; readonly edgeInset: number; readonly blades: number; readonly gapRad: number; readonly gapAimRad: number; readonly speedFactor: number };
}

/**
 * NEW HEROES (stage H3, live since 0.11.0): the Mage and the Monk. Their HeroDefs live here, not in the table of
 * src/data/heroes.ts: that table is hashed as it was before them, and with the flag off the hero lookups do not know them
 * (menus, saves, board, Worker, replay codec, score bound). Their place in the replay byte order is reserved in HERO_IDS.
 *
 * FROZEN after the balance pass (Hard, the live rules, seeds 1-2000: NG_DODGE=0 npx vite-node tools/bot/balance.ts 2000 hard;
 * tests/new_heroes_balance; every table in docs/FEATURES.md `newHeroes`): the weakest of the four is 11.6% below the strongest
 * in median survival and 10.5% in median score, 5.6% and 10.1% in the means. The start values were far off: Mage (recovery
 * 0.9 / 1.4 s, ward radius 12) survival x1.5, because the ward covers exactly the gap in which the others die; Monk (reach
 * 30, 0.9 / 1.4 s) x0.6. Hence her slow recovery, and his long reach with a slow palm. Release 0.11.0 tuned her once more,
 * since with every block on the weakest hero was 14% below her: two shots a pulse, a longer recovery, a ward of 1.5 s;
 * and 20 points for a ward kill, or her mean score is 17% behind. His PERFECT has a distance of its own (14 px) as a brake on
 * his score: with the common share of the reach (31.5 px) the Knight's median score was 23% below his. The price: he gets
 * PERFECT on 21% of his pulses, the others on 83-89%.
 */
export interface NewHeroes {
  readonly enabled: boolean;
  /** The MAGE: a small full ring; her dash is a BLINK (an instant, shorter jump that is back sooner); WARD. */
  readonly mage: HeroDef;
  /** The MONK: the PALM, a narrow cone that reaches farther than the Knight's shield and takes everything in it. */
  readonly monk: HeroDef;
}

export interface Features {
  readonly patternPack: PatternPack;
  readonly knot: HexKnot;
  readonly briar: BriarLine;
  /** A GROUP block: it has no flag of its own, each row (`thorn`, `toller`) has one. */
  readonly bosses: NewBosses;
  readonly bossOrder: BossOrder;
  readonly bossMotion: BossMotion;
  readonly bossMoves: BossMoves;
  readonly newHeroes: NewHeroes;
}
export type FeatureKey = keyof Features;
/** Every switch: the plain blocks and the rows of the `bosses` group. */
export type FeatureFlag = Exclude<FeatureKey, 'bosses'> | NewBossKind;
export const FEATURE_FLAGS: readonly FeatureFlag[] = ['patternPack', 'knot', 'briar', ...NEW_BOSS_KINDS, 'bossOrder', 'bossMotion', 'bossMoves', 'newHeroes'];
/** Is this switch on (exactly true)? */
export function flagOn(features: Features, flag: FeatureFlag): boolean {
  return flag === 'thorn' || flag === 'toller' ? features.bosses[flag].enabled === true : features[flag].enabled === true;
}

function deepFreeze<T>(o: T): T {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const v of Object.values(o as object)) deepFreeze(v);
  }
  return o;
}

/** The production flags (0.11.0: all but `knot` and `briar`). A dark block waits for its own enabling change (version bump + cut-over). */
export const FEATURES: Features = deepFreeze({
  patternPack: {
    enabled: true,
    bossLeadSeconds: 5,
    spiral: { weight: 1.5, unlockWave: 1, telegraphSeconds: 0.6, seconds: 1.2, turns: 1.5, aimRad: 0.05, count: 10, countPerWave: 0.5, maxCount: 16 },
    gapRing: { weight: 1.5, unlockWave: 2, telegraphSeconds: 0.6, gapRad: 0.7, gapAimRad: 0.8, count: 14, countPerWave: 0.5, maxCount: 20 },
    pincer: { weight: 1.5, unlockWave: 3, arc: 0.6, count: 3, countPerWave: 0.2, maxCount: 5 },
    curtain: { weight: 0.6, unlockWave: 4, spacingPx: 14, gapPx: 44, reachFraction: 0.3, speedFactor: 0.8 },
    echoFan: { weight: 1.5, unlockWave: 5, arc: 0.7, echoSeconds: 0.5, count: 3, countPerWave: 0.25, maxCount: 6 },
    crossfire: { weight: 1.2, unlockWave: 6, idleSeconds: 1.0, laneGapPx: 12, count: 2, countPerWave: 0.1, maxCount: 3 },
    pulseRings: { weight: 1.2, unlockWave: 8, telegraphSeconds: 0.6, rings: 3, ringGapSeconds: 0.4, count: 8, countPerWave: 0.25, maxCount: 12 },
    heavyLine: { weight: 1.2, unlockWave: 9, spacingPx: 22, staggerSeconds: 0.15, count: 4, countPerWave: 0.2, maxCount: 7 },
    slowThenFast: { weight: 1.2, unlockWave: 11, wraiths: 2, delaySeconds: 1.2, fastFactor: 1.4, minDist: 150, leadFraction: 0.7 },
    stalkerPair: { weight: 1.2, unlockWave: 13, idleSeconds: 1.2, staggerSeconds: 0.7 },
  },
  knot: { enabled: false, weight: 1.5, unlockWave: 4, maxActive: 2, fuseSeconds: 4, shards: 8, minHeroDist: 90, edgeInset: 30, spacingPx: 40, radius: 5, trailProof: true, bossLeadSeconds: 1 },
  briar: { enabled: false, weight: 1, unlockWave: 4, maxActive: 1, telegraphSeconds: 0.75, speed: 55, halfWidth: 3, gapPx: 44, reachFraction: 0.8, bossLeadSeconds: 1 },
  bosses: {
    thorn: {
      enabled: true,
      segments: 12,
      cadenceSeconds: 2.0,
      windupSeconds: 0.5,
      x: 240,
      y: 60,
      hedge: { weight: 2, telegraphSeconds: 0.75, speed: 50, halfWidth: 3, gapPx: 44, reachFraction: 0.8, bossClearPx: 24 },
      bloom: { weight: 2, count: 3, maxCount: 3, staggerSeconds: 0.3, minHeroDist: 90, edgeInset: 30, spacingPx: 60, shards: 9, maxShards: 10, gapRad: 0.6, gapAimRad: 0.8 },
      lash: { weight: 2, count: 3, maxCount: 4, arc: 0.5, speedFactor: 1 },
      spores: { weight: 3, count: 5, arc: 1.2 },
    },
    toller: {
      enabled: true,
      segments: 14,
      cadenceSeconds: 1.5,
      windupSeconds: 0.5,
      x: 240,
      y: 58,
      beatTicks: 30,
      windupBeats: 1,
      toll: { weight: 3, rings: 3, count: 9, maxCount: 10, gapRad: 1.0, gapStepRad: 1.7, gapAimRad: 0.4, speed: 80 },
      pendulum: { weight: 4, windupBeats: 2, degPerSecond: 55, sweepDeg: 50, halfWidth: 2, length: 440, offsetMinPx: 18, offsetMaxPx: 34 },
      knell: { weight: 3.5, count: 15, maxCount: 18, gapRad: 0.6, gapAimRad: 0.6, speedFactor: 1.35 },
    },
  },
  bossOrder: { enabled: true },
  bossMotion: {
    enabled: true,
    inset: 30,
    yMax: 120,
    minHeroDist: 80,
    eye: { speed: 14, bobPx: 2, bobSeconds: 2.4 },
    lich: { speed: 12, bobPx: 2, bobSeconds: 1.6 },
    thorn: { relocateEvery: 3, sinkSeconds: 0.6, emergeSeconds: 0.6, emergeMinHeroDist: 90 },
    toller: { speed: 0 },
  },
  bossMoves: {
    enabled: true,
    toller: {
      ring: { cutHalfRad: 0.45, maxGaps: 4, holdSeconds: 1.5, passedSeconds: 0.5 },
      pick: { busy: 0.003, quiet: 40 },
      peal: { weight: 14, windupBeats: 2, speed: 90, halfWidth: 2, startRadius: 8, minHeroDist: 70, maxLeaveSeconds: 4.5, teleportInset: 30, teleportYMax: 120, teleportMinHeroDist: 90, hastenCount: 1, hastenBeats: 1 },
      echo: { weight: 9, windupBeats: 2, speed: 100, halfWidth: 2, startRadius: 8, minHeroDist: 70, edgeMarginPx: 20, holdSeconds: 0.5, returnFactor: 0.7, maxLifeSeconds: 8, ownsReturn: true },
      chains: { weight: 4, windupBeats: 2, telegraphSeconds: 0.75, spotRadius: 16, ironWeight: 1.45, breakWeight: 1, ironSeconds: 2.0, breakParries: 3, maxSeconds: 5.0, allow: ['toll'], boundRingBeats: 2 },
    },
    lich: {
      soulfire: { weight: 3.2, count: 10, maxCount: 12, durationSeconds: 1.0, turns: 1, gapRad: 0.5, speedFactor: 0.95 },
      grasp: { weight: 3.8, count: 3, maxCount: 3, telegraphSeconds: 0.75, staggerSeconds: 0.3, minHeroDist: 90, spacingPx: 60, edgeInset: 30, blades: 6, gapRad: 0.5, gapAimRad: 1.0, speedFactor: 1.2 },
    },
  },
  newHeroes: {
    enabled: true,
    mage: {
      id: 'mage',
      name: 'MAGE',
      lines: ['PARRY LEAVES A WARD', 'DASH = SHORT BLINK'],
      parry: { radius: 20, arcDegrees: 360, maxKillsPerPulse: 2, cooldownSeconds: 1.4, whiffCooldownSeconds: 3 },
      dashDistance: 70,
      blink: true,
      dashCooldownSeconds: 2.5,
      ability: { kind: 'ward', seconds: 1.5, radius: 9, killPoints: 20 },
    },
    monk: {
      id: 'monk',
      name: 'MONK',
      lines: ['LONG NARROW PALM', 'SWATS ALL IN FRONT'],
      parry: { radius: 42, arcDegrees: 90, maxKillsPerPulse: 8, cooldownSeconds: 1.85, whiffCooldownSeconds: 2, perfectRadius: 14 },
      dashDistance: 80,
      ability: { kind: 'none' },
    },
  },
});

/** The names a variant is asked for by: every switch, and 'bosses' for every new boss at once. */
export type FeatureName = FeatureFlag | 'bosses';

/** A frozen copy of the table whose switches are on exactly where `on` says. */
function variant(on: (k: FeatureFlag) => boolean): Features {
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(FEATURES) as FeatureKey[])
    out[k] = k === 'bosses' ? Object.fromEntries(NEW_BOSS_KINDS.map((b) => [b, { ...FEATURES.bosses[b], enabled: on(b) }])) : { ...FEATURES[k], enabled: on(k) };
  return deepFreeze(out) as unknown as Features; // frozen: the flags a run was built from can never drift from the rules it simulates
}
const named = (names: readonly FeatureName[]): Set<FeatureFlag> => new Set(names.flatMap((k): readonly FeatureFlag[] => (k === 'bosses' ? NEW_BOSS_KINDS : [k])));

/**
 * The rules with EXACTLY the named switches on and every other one off, whatever production has on (bots and tests; never a
 * real run): a test of one block measures the same rules before and after a release. 'bosses' = every new boss, 'thorn' /
 * 'toller' one of them. Without a name every block is dark: the rules of 0.10.0 (fingerprint f0214eba).
 */
export function withFeatures(...enable: FeatureName[]): Features {
  const on = named(enable);
  return variant((k) => on.has(k));
}

/** The production rules plus the named switches (the dev preview and the bot reports; never a real run). */
export function productionWith(...enable: FeatureName[]): Features {
  const on = named(enable);
  return variant((k) => on.has(k) || flagOn(FEATURES, k));
}

/** JSON with sorted keys: the same rules always give the same text, whatever order an object was built in. */
function canonical(v: unknown): string {
  // a rule value must be a real one: NaN, Infinity and undefined have no distinct JSON text (two rule sets could
  // share a fingerprint), and -0 would read as 0
  if (v === undefined || (typeof v === 'number' && (!Number.isFinite(v) || Object.is(v, -0)))) throw new Error('features: an enabled block holds a value that cannot be fingerprinted');
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o).sort().map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`).join(',')}}`;
  }
  return JSON.stringify(v);
}

/**
 * The part of the fingerprint that comes from the flags: the canonical JSON of the ENABLED blocks (sorted by name), or
 * the EMPTY string when none is enabled, so an all-dark build hashes exactly what it hashed before the flags existed.
 * A disabled block is not read past its `enabled` flag.
 */
export function enabledFeaturesText(features: Features): string {
  const on: [string, unknown][] = [];
  for (const k of (Object.keys(features) as FeatureKey[]).sort()) {
    if (k === 'bosses') {
      // a group: only its ENABLED rows, by name; a group with no row on adds nothing at all
      const rows: Record<string, unknown> = {};
      for (const b of [...NEW_BOSS_KINDS].sort()) if (features.bosses[b].enabled === true) rows[b] = features.bosses[b];
      if (Object.keys(rows).length) on.push([k, rows]);
    } else if (features[k].enabled === true) on.push([k, features[k]]);
  }
  return on.length ? canonical(on) : '';
}
