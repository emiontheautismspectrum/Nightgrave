import type { Difficulty } from '../data/tuning';
import type { AnyHeroId } from '../data/heroes';
import type { NewBossKind, PackKey } from '../data/features';

/** Sentinel start tick meaning "never happened" (JSON-safe, unlike -Infinity). */
export const NEVER = -1_000_000_000;

export type ProjectileKind = 'orb_small' | 'orb_large' | 'rune_shard' | 'blade' | 'wraith' | 'orb_armored' | 'orb_split';

export interface Projectile {
  id: number;
  kind: ProjectileKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  parryable: boolean;
  /** Tick on which it was spawned (render uses it for animation phase). */
  born: number;
  /** Speed in px/tick (homing renormalises to it). */
  speed: number;
  /** Homing steer factor per tick (0 = straight). */
  homing: number;
  /** Per-tick velocity rotation (cos, sin); (1, 0) = no curve. */
  turnC: number;
  turnS: number;
  /** Tick at which it starts fading (harmless from then on); -1 = never. */
  expires: number;
  /** Tick at which a fading projectile is removed; -1 = never. */
  fadeEnd: number;
  /** Boss attack serial that launched it (0 = not a boss projectile). */
  boss: number;
  /** Shell left (armored orb: 1 = the next parry only cracks it). */
  armor: number;
  /** parryStart of the pulse that cracked it / burst its parent (-1 = never): that pulse cannot also destroy it. */
  crackedBy: number;
  /** Harmless before this tick (split pieces), -1 = always harmful. */
  safeUntil: number;
  /** The pattern-pack set piece that launched it (only with FEATURES.patternPack; read only to keep one curtain at a time). */
  pack?: PackKey;
}

/** Blood sigil ground hazard: [start, fill) telegraph, [fill, end) lethal, [end, gone) fading (harmless). */
export interface Sigil {
  id: number;
  x: number;
  y: number;
  r: number;
  start: number;
  fill: number;
  end: number;
  gone: number;
}

/** The old bosses (always in the cycle) and the new ones (FEATURES.bosses, only while their row is enabled). */
export type OldBossKind = 'eye' | 'lich';
export type BossKind = OldBossKind | NewBossKind;
export type BossPattern =
  | 'ring' | 'beam' | 'spawns' // eye
  | 'fan' | 'wraiths' | 'triple' // lich
  | 'hedge' | 'bloom' | 'lash' | 'spores' // thorn mother
  | 'toll' | 'pendulum' | 'knell' // the toller
  | 'peal' | 'echo' | 'chains' // the toller's new moves (FEATURES.bossMoves only)
  | 'soulfire' | 'grasp'; // the lich's new moves (FEATURES.bossMoves only)

/** A boss attack in progress: [windStart, fire) wind-up (telegraph), launched at `fire`. */
export interface BossAttack {
  pattern: BossPattern;
  /** Lich: teleport out from `tpOut`, appears at the new spot at `tpIn`, wind-up starts at `windStart`. */
  tpOut: number;
  tpIn: number;
  windStart: number;
  fire: number;
  /** Beam: unit start direction, rotation sign; spawns: telegraphed points. */
  dirX: number;
  dirY: number;
  sign: number;
  points: [number, number][];
  /** New bosses only (the key exists only there): a seeded angle offset per telegraphed point (a bloom's gap). */
  offs?: number[];
  /** FEATURES.bossMoves only (the key exists only then): ticks the launch waited for a ring to pass (not cadence). */
  defer?: number;
}

/**
 * A deferred emission of a NEW boss's attack (FEATURES.bosses), fired on tick `at`. It belongs to the attack `serial`
 * that was launched (and paid its one segment) earlier; `tele` = the tick its visible cue started.
 */
export type BossEmission =
  /** Thorn Mother: a bloom bursts into its shard ring; the gap is centred on the hero's direction turned by `off`. */
  | { op: 'bloom'; at: number; serial: number; x: number; y: number; off: number; tele: number }
  /** The Toller: ring `k` of a toll (its gap centred on the unit direction gapX, gapY). */
  | { op: 'toll'; at: number; serial: number; k: number; gapX: number; gapY: number; tele: number }
  /** The Toller: the pendulum's second pass, from (dirX, dirY) rotating by -sign back to the start line for `n` ticks. */
  | { op: 'swing'; at: number; serial: number; dirX: number; dirY: number; sign: number; n: number }
  /** The Lich's soulfire (FEATURES.bossMoves): one orb from (x, y), where the Lich stood at the launch, along (dirX, dirY). */
  | { op: 'soul'; at: number; serial: number; x: number; y: number; dirX: number; dirY: number; tele: number }
  /** The Lich's grasp (FEATURES.bossMoves): a lit hand at (x, y) bursts into its blade ring (gap: the hero's direction + off). */
  | { op: 'grasp'; at: number; serial: number; x: number; y: number; off: number; tele: number };

/** The rotating eye beam (unparryable). Active (lethal) for ticks [start, end). */
export interface Beam {
  serial: number;
  x: number;
  y: number;
  dirX: number;
  dirY: number;
  /** Per-tick rotation (cos, sin). */
  turnC: number;
  turnS: number;
  start: number;
  end: number;
  halfWidth: number;
  length: number;
}

export interface Boss {
  kind: BossKind;
  /** The wave this boss replaces, and how many times this boss kind was met before (speed bonus). */
  wave: number;
  encounter: number;
  segments: number;
  remaining: number;
  x: number;
  y: number;
  start: number;
  /** Intro ends (the first wind-up may start): no attack before this tick. */
  introEnd: number;
  /** Next attack sequence starts at this tick (wind-up or teleport). */
  nextAt: number;
  attack: BossAttack | null;
  /** Serial of the most recently launched attack (0 = none yet). */
  serial: number;
  /** Tick of the last removed segment (hit flash), -1 = none. */
  hitTick: number;
  /** Tick the boss was defeated (-1 while fighting); the body is removed at deathTick + deathTicks. */
  deathTick: number;
  /** Speed multiplier for this encounter (difficulty speed is already in the params). */
  speed: number;
  /**
   * New bosses, and the Lich's new moves (FEATURES.bossMoves; the key exists only there): deferred emissions of
   * launched attacks, in `at` order.
   */
  pending?: BossEmission[];
  /**
   * FEATURES.bossMotion only (the key exists only there, from the first moving tick): the drift target and the number
   * of targets picked so far (the hash input of the next one).
   */
  drift?: { tx: number; ty: number; n: number };
  /** FEATURES.bossMoves only (the key exists only after a peal): attacks still to come sooner (the hastened cadence). */
  hasten?: number;
  /** FEATURES.bossMoves only (the key exists only while it waits): a drawn new move waiting for a clear field. */
  waitFor?: 'peal' | 'echo' | 'chains';
}

/** A gap of a ring: its unit direction from the centre and the cos / sin of its half-angle. */
export interface RingGap {
  x: number;
  y: number;
  cos: number;
  sin: number;
}

/**
 * A ring of the Toller (FEATURES.bossMoves): a FULL lethal circle (red, unparryable to touch; the dash i-frames pass)
 * of radius `r` around (x, y), `halfWidth` thick, with the gaps cut into it. 'grow': expanding at `speed` px/tick;
 * 'hold' (an echo, outside the arena) until `holdUntil`; 'back': contracting at `back` px/tick to `startR`. Slow Time
 * slows it like a projectile. `near` = the last tick its band was at the hero's distance (the launch deferral).
 */
export interface Ring {
  id: number;
  serial: number;
  echo: boolean;
  x: number;
  y: number;
  r: number;
  startR: number;
  maxR: number;
  speed: number;
  back: number;
  halfWidth: number;
  phase: 'grow' | 'hold' | 'back';
  holdStart: number;
  holdUntil: number;
  gaps: RingGap[];
  /** Its first cut paid a parry. */
  paid: boolean;
  near: number;
}

/**
 * The Toller's chain (FEATURES.bossMoves): [start, land) the spot (x, y, radius r) is marked; at `land` (the attack's
 * launch) a hero inside is BOUND, else the chain is gone. 'iron': bound until `until`, the dash breaks it. 'break':
 * bound until `left` more pulses were fired or `until`; no dash. Real ticks (Slow Time never slows a bind).
 */
export interface Chain {
  serial: number;
  kind: 'iron' | 'break';
  x: number;
  y: number;
  r: number;
  start: number;
  land: number;
  bound: boolean;
  until: number;
  left: number;
}

/**
 * The Mage's ward (FEATURES.newHeroes): a sigil on the ground that destroys the first parryable, non-armored projectile
 * touching it, until tick `until`. `pulse` = parryStart of the pulse that left it (its split pieces are never taken).
 */
export interface Ward {
  x: number;
  y: number;
  until: number;
  pulse: number;
}

export type PickupKind = 'slow' | 'double';

export interface Pickup {
  id: number;
  kind: PickupKind;
  x: number;
  y: number;
  born: number;
  expires: number;
}

export type CasterKind = 'shade' | 'stalker';
export type CasterAttack = 'orbFan' | 'shardFan' | 'wraith' | 'blade';

/**
 * A summoner (emitter only: never hittable, never lethal, no collision). All phase boundaries are absolute ticks:
 * [start, appear0) telegraph, [appear0, appear) rise/emerge, [appear, castStart) idle, [castStart, fire) wind-up,
 * fire = the single attack, [fire, end) dissolve; removed at `end`.
 */
export interface Caster {
  id: number;
  kind: CasterKind;
  /** -1 = the portal altar; otherwise the index into HOLLOWS. */
  source: number;
  x: number;
  y: number;
  start: number;
  appear0: number;
  appear: number;
  castStart: number;
  fire: number;
  end: number;
  attack: CasterAttack;
  /** The pattern-pack set piece that summoned it (only with FEATURES.patternPack). */
  pack?: PackKey;
}

/**
 * A deferred emission of the pattern pack (src/sim/patternPack.ts), fired on tick `at`. `tele` = the tick its visible
 * cue started (a rune glow, a caster), or -1 for an edge spawn with no cue: that one is dropped if the hero is closer
 * than the fairness distance when it is due.
 */
export type PackEvent =
  /** One projectile with a fixed position and velocity. */
  | { op: 'shot'; at: number; pack: PackKey; kind: ProjectileKind; x: number; y: number; vx: number; vy: number; tele: number }
  /**
   * `n` rune shards from (x, y) over the circle minus `gap` radians. aim = false: the first shard flies at the absolute
   * angle `off`. aim = true: the gap is centred on the hero's direction turned by `off` (when the ring is launched).
   */
  | { op: 'ring'; at: number; pack: PackKey; x: number; y: number; n: number; speed: number; gap: number; aim: boolean; off: number; tele: number }
  /**
   * A blade in a lane beside a pack stalker's own blade: launched on the stalker's fire tick, `offset` px to the side
   * of that blade and parallel to it; nothing if the stalker's cast fizzled (the hero stood next to it).
   */
  | { op: 'lane'; at: number; pack: PackKey; x: number; y: number; offset: number; tele: number }
  /** Light the rune again until `fire` (a rune piece keeps its rune lit, one glow per emission or for the rest). */
  | { op: 'glow'; at: number; pack: PackKey; rune: number; fire: number }
  /**
   * One small orb from a seeded edge point at least `minDist` from the hero, aimed ahead of the hero's drift since
   * (hx, hy) at tick t0: `lead` x the flight time.
   */
  | { op: 'lead'; at: number; pack: PackKey; speed: number; minDist: number; lead: number; hx: number; hy: number; t0: number };

/**
 * A hex knot (FEATURES.knot): a stationary harmless body on a fuse. Alive for ticks [start, burst); at `burst` it bursts
 * into `shards` rune shards at `speed` px/tick, the first one at angle `angle`; a pulse that covers it destroys it first.
 */
export interface Knot {
  id: number;
  x: number;
  y: number;
  r: number;
  start: number;
  burst: number;
  shards: number;
  speed: number;
  angle: number;
}

/**
 * A briar line (FEATURES.briar): a band of thorns across the whole arena with ONE gap. `axis` is the axis it MOVES along
 * ('x': a vertical band sweeping left / right; 'y': a horizontal band sweeping up / down), `dir` the direction. Its
 * centre line is at `pos` on that axis; it is lethal (unparryable) where the hero is within halfWidth + the hero radius
 * of it, except inside the gap: |cross - gap| <= gapHalf - the hero radius. [start, move) telegraph at the entering
 * edge (outside the arena, harmless), then it creeps at `speed` px/tick (Slow Time slows it); removed past `endPos`.
 */
export interface Wall {
  id: number;
  axis: 'x' | 'y';
  dir: 1 | -1;
  pos: number;
  startPos: number;
  endPos: number;
  start: number;
  move: number;
  speed: number;
  gap: number;
  gapHalf: number;
  halfWidth: number;
  /** The boss attack serial of a Thorn Mother hedge (the key exists only on a boss-owned wall). */
  boss?: number;
}

/** A rune lighting up before it fires a radial ring of rune shards. */
export interface Telegraph {
  id: number;
  rune: number;
  x: number;
  y: number;
  start: number;
  fire: number;
  shards: number;
  /** Shard speed in px/tick, fixed when the telegraph starts. */
  speed: number;
}

export interface Hero {
  x: number;
  y: number;
  /** Last non-zero movement direction (unit vector); used for dash direction and facing. */
  dirX: number;
  dirY: number;
  facing: 1 | -1;
  /** Tick on which the current/last parry started (NEVER = long ago). Active while tick - parryStart < parryActive. */
  parryStart: number;
  /** Whether the current/last parry destroyed at least one projectile (decides its cooldown). */
  parryHit: boolean;
  /** Projectiles destroyed by the current/last pulse (capped at parryMaxKills). */
  parryKills: number;
  /** The current/last pulse already had its PERFECT kill (the extra multiplier step is taken once per pulse). */
  parryClose: boolean;
  /** The current/last pulse destroyed (scored) something; a pulse that only cracked a shell has a short cooldown. */
  parryScored: boolean;
  /** A parry press is buffered until this tick (inclusive); -1 = none. */
  parryBufferedUntil: number;
  /** Tick on which the current/last dash started (NEVER = long ago). */
  dashStart: number;
  dashBufferedUntil: number;
  dashDirX: number;
  dashDirY: number;
  /**
   * FACING (unit vector): the direction of the hero's intended movement whenever the intended step is >= aimMinStep
   * (any input), else unchanged; a turn of 90 degrees or more needs aimTurnTicks consistent ticks. A dash never changes
   * it. The Knight's parry arc is centred on it.
   */
  aimX: number;
  aimY: number;
  /** Anti-jitter: a pending >= 90 degree turn (direction, consecutive ticks; 0 = none). */
  aimPendX: number;
  aimPendY: number;
  aimPendTicks: number;
  /** Knight guard charges (0..max); reset only by a guard break (or the end of the run). */
  guardCharges: number;
  /** Guard break invulnerability lasts until this tick (exclusive); -1 = none. */
  guardInvulnUntil: number;
}

/** One straight piece of the Wisp's ember trail, burning until `until` (exclusive). */
export interface TrailSegment {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  until: number;
}

export type SimEvent =
  | { type: 'parry_start' }
  /** multiplier: the one used for these points; perfect: this kill was the pulse's PERFECT one; multAfter: after the step. */
  | { type: 'parry_hit'; id: number; x: number; y: number; points: number; multiplier: number; perfect: boolean; multAfter: number }
  /** The multiplier stepped (once per successful pulse, +1 step more for a PERFECT parry); multiplier = the new value. */
  | { type: 'mult_step'; multiplier: number; perfect: boolean; x: number; y: number }
  /** The multiplier fell back to the start after the reset time without a successful parry. */
  | { type: 'mult_reset' }
  | { type: 'guard_gain'; charges: number }
  | { type: 'guard_ready' }
  | { type: 'guard_break'; id: number; x: number; y: number }
  | { type: 'trail_start' }
  | { type: 'trail_kill'; id: number; x: number; y: number; points: number }
  /** The Mage's ward (FEATURES.newHeroes only): left by a pulse (a new one replaces the last), took a shot, ran out. */
  | { type: 'ward_set'; x: number; y: number }
  | { type: 'ward_kill'; id: number; x: number; y: number; points: number }
  | { type: 'ward_end'; x: number; y: number }
  | { type: 'dash_start'; dirX: number; dirY: number }
  /** A blink (HeroDef.blink; right after its dash_start): the jump, as it was after the arena's clamp. */
  | { type: 'blink'; x0: number; y0: number; x1: number; y1: number }
  | { type: 'parry_whiff'; x: number; y: number }
  | { type: 'spawn'; id: number; kind: ProjectileKind; dist: number; telegraphTicks: number }
  | { type: 'telegraph'; id: number; rune: number }
  | { type: 'caster'; id: number; kind: CasterKind; source: number }
  | { type: 'caster_fire'; id: number; attack: CasterAttack }
  | { type: 'caster_fizzle'; id: number }
  /**
   * A hex knot appeared / ended: its fuse ran out (burst), a pulse destroyed it (parry), or a boss wave began with it
   * still there (cancel: never happens under the creation rule). Only with FEATURES.knot.
   */
  | { type: 'knot'; id: number; x: number; y: number }
  | { type: 'knot_end'; id: number; x: number; y: number; how: 'burst' | 'parry' | 'cancel' }
  /** A briar line was started / is gone (crossed the arena, or withered at a boss intro). Only with FEATURES.briar. */
  | { type: 'briar'; id: number; axis: 'x' | 'y'; dir: 1 | -1; gap: number; boss?: number }
  | { type: 'briar_end'; id: number; how: 'crossed' | 'withered' }
  /** A pattern-pack set piece started (only with FEATURES.patternPack). */
  | { type: 'pack'; key: PackKey }
  | { type: 'wave'; wave: number }
  | { type: 'death'; x: number; y: number; by: number }
  | { type: 'parry_crack'; id: number; x: number; y: number }
  | { type: 'split'; id: number; x: number; y: number }
  | { type: 'sigil'; id: number; x: number; y: number }
  | { type: 'boss_intro'; kind: BossKind }
  | { type: 'boss_attack'; kind: BossKind; pattern: BossPattern; remaining: number }
  | { type: 'boss_segment'; remaining: number; reflected: boolean }
  | { type: 'boss_teleport'; x: number; y: number }
  /** The Toller's rings and chains (FEATURES.bossMoves only). */
  | { type: 'boss_ring'; id: number; echo: boolean }
  | { type: 'ring_cut'; id: number; x: number; y: number; paid: boolean }
  | { type: 'ring_end'; id: number }
  | { type: 'boss_chain'; kind: 'iron' | 'break'; x: number; y: number }
  | { type: 'chain_bind'; kind: 'iron' | 'break' }
  | { type: 'chain_miss' }
  | { type: 'chain_free'; how: 'dash' | 'parries' | 'time' | 'boss' }
  /** A Lich grasp hand burst (FEATURES.bossMoves only). */
  | { type: 'boss_grasp'; x: number; y: number }
  /** The Thorn Mother sinks into the ground to relocate (FEATURES.bossMotion only). */
  | { type: 'boss_sink'; x: number; y: number }
  /** A Thorn Mother bloom burst (FEATURES.bosses.thorn only). */
  | { type: 'boss_bloom'; x: number; y: number }
  /** A Toller toll ring (0-based ring of the attack; FEATURES.bosses.toller only). */
  | { type: 'boss_toll'; ring: number }
  | { type: 'boss_defeated'; kind: BossKind; x: number; y: number; points: number; charges: number }
  | { type: 'pickup_spawn'; id: number; kind: PickupKind }
  | { type: 'pickup_take'; id: number; kind: PickupKind; x: number; y: number }
  | { type: 'pickup_expire'; id: number };

export interface SimState {
  seed: number;
  difficulty: Difficulty;
  /** The hero of the run (its rules are baked into SimParams). */
  heroId: AnyHeroId;
  /** The Wisp's burning dash trail (empty for other heroes) and the trail kills of the current dash. */
  trail: TrailSegment[];
  trailKills: number;
  /** Number of ticks simulated so far. */
  tick: number;
  rng: number;
  hero: Hero;
  projectiles: Projectile[];
  nextId: number;
  alive: boolean;
  /** Tick on which the hero died (-1 while alive). */
  deathTick: number;
  /** Ticks survived (stops at death). */
  survivalTicks: number;
  /** Parry score in hundredths of a point (integer: avoids float drift). */
  parryScoreHundredths: number;
  /** Multiplier in hundredths (100 = x1.00). */
  multiplier: number;
  /** Tick of the last successful parry (-1 = never). */
  lastParryTick: number;
  /** Successful parry pulses (a pulse that destroyed at least one projectile). */
  parryCount: number;
  /** Current wave (-1 before the first one starts). */
  wave: number;
  /** Fractional timer (ticks) until the next stream orb. */
  streamTimer: number;
  /** Tick of the next set piece. */
  patternAt: number;
  telegraphs: Telegraph[];
  casters: Caster[];
  sigils: Sigil[];
  /** Ticks of normal wave time elapsed (paused during boss fights and the break after them). */
  waveClock: number;
  boss: Boss | null;
  beams: Beam[];
  /** Bosses met so far per kind (the next encounter's speed bonus). A new kind has a key only while it is enabled. */
  bossMet: Record<OldBossKind, number> & Partial<Record<NewBossKind, number>>;
  bossesDefeated: number;
  /** The last wave a boss was started for (-1 = none). */
  bossWave: number;
  /** Normal waves resume at this tick after a boss (-1 = no break). */
  breakUntil: number;
  /** Fixed boss kill points (never multiplied). */
  bossScore: number;
  emberCharges: number;
  pickup: Pickup | null;
  /** Next pickup spawn attempt. */
  pickupAt: number;
  pickupScore: number;
  slowUntil: number;
  doubleUntil: number;
  /** Survival ticks spent under Double Score (counted once more in the score). */
  doubleTicks: number;
  /** Events emitted during the most recent tick only (render reads them). */
  events: SimEvent[];
  /** Deferred emissions of the pattern pack. The field exists only while FEATURES.patternPack is enabled. */
  packQueue?: PackEvent[];
  /** Hex knots on the field. The field exists only while FEATURES.knot is enabled. */
  knots?: Knot[];
  /**
   * parryStart of the pulse whose FIRST kill was a knot or a ring cut (FEATURES.knot / bossMoves only; set lazily): that
   * pulse's first projectile kill still earns the Knight's guard charge, so the order of the kills never decides it.
   */
  knotPulse?: number;
  /** Briar lines on the field. The field exists only while FEATURES.briar is enabled. */
  walls?: Wall[];
  /** The Toller's rings (at most one) and chain. The fields exist only while FEATURES.bossMoves and the Toller are. */
  rings?: Ring[];
  chain?: Chain | null;
  /** The ward on the ground. The field exists only for a hero whose ability it is (the Mage, FEATURES.newHeroes). */
  ward?: Ward | null;
}
