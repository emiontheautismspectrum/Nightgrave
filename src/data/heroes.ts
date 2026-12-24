/**
 * Heroes as DATA. Every gameplay number of a hero lives in a HeroDef; the sim reads it through makeParams
 * (src/sim/params.ts) and dispatches on `ability.kind`, never on a hero name. Adding a hero = one HeroDef entry + art (+ a
 * new `ability` branch in the sim only if it brings a new mechanic). TUNING's fingerprint covers this file
 * (src/sim/replay.ts). A hero that ships DARK keeps his HeroDef in a feature block instead (src/data/features.ts): with the
 * flag off nothing here knows him. The Mage and the Monk still live in theirs, FEATURES.newHeroes (on since 0.11.0).
 */
import { FEATURES, type Features } from './features';

/**
 * Every hero, in replay-byte order (the index is stored in the replay core: append only, never reorder). This is NOT the
 * list of heroes a build knows: ask `heroIds(features)` / `isHeroId(v, features)`.
 */
export const HERO_IDS = ['knight', 'wisp', 'mage', 'monk'] as const;
export type HeroId = (typeof HERO_IDS)[number];
/** The heroes of FEATURES.newHeroes (on since 0.11.0): known only while that flag is on, their HeroDefs live in the block. */
export const NEW_HERO_IDS = ['mage', 'monk'] as const satisfies readonly HeroId[];
export type NewHeroId = (typeof NEW_HERO_IDS)[number];
/** The heroes of the table `HEROES`, whatever the flags. */
export type ShippedHeroId = Exclude<HeroId, NewHeroId>;
/** Test-only hero: the pre-heroes rules (full circle, radius 22, no ability). Never in HERO_IDS, never in a replay. */
export type TestHeroId = 'classic';
export type AnyHeroId = HeroId | TestHeroId;

const isNewHero = (id: string): id is NewHeroId => (NEW_HERO_IDS as readonly string[]).includes(id);

/** Is this a hero of a build with these flags (default: production)? A disabled hero is as unknown as any other word. */
export const isHeroId = (v: unknown, features: Features = FEATURES): v is HeroId =>
  typeof v === 'string' && (HERO_IDS as readonly string[]).includes(v) && (!isNewHero(v) || features.newHeroes.enabled === true);
/** The heroes of a build with these flags (default: production), in replay-byte order. */
export const heroIds = (features: Features = FEATURES): readonly HeroId[] => HERO_IDS.filter((id) => isHeroId(id, features));

/** A hero ability (typed): the sim switches on `kind`. */
export type HeroAbility =
  | { kind: 'none' }
  /** Every successful pulse adds a charge (max `charges`); a FULL guard absorbs one lethal PARRYABLE hit. */
  | { kind: 'guard'; charges: number; invulnSeconds: number }
  /** The dash leaves a burning line that destroys parryable (non-armored) projectiles for `seconds`. */
  | { kind: 'trail'; seconds: number; halfWidth: number; killPoints: number; maxKills: number }
  /**
   * Every successful pulse leaves a ward where the hero stands (one at a time: a new one replaces it) for `seconds`: the
   * first parryable (non-armored) projectile within `radius` + its own radius is destroyed for `killPoints`, and the ward
   * with it.
   */
  | { kind: 'ward'; seconds: number; radius: number; killPoints: number };

export interface HeroDef {
  id: AnyHeroId;
  name: string;
  /** Hero select screen: two short stat lines (<= 19 characters each: they sit side by side on desktop). */
  lines: [string, string];
  parry: {
    radius: number;
    /** 360 = full circle; below 360 the arc is centred on the hero's aim. */
    arcDegrees: number;
    activeSeconds?: number;
    maxKillsPerPulse?: number;
    /** Recovery after a pulse that hit / that whiffed. Default: TUNING.parry.cooldownSeconds / whiffCooldownSeconds. */
    cooldownSeconds?: number;
    whiffCooldownSeconds?: number;
    /** PERFECT: the shot's edge is this close (px). Default: radius x TUNING.parry.closeFraction. */
    perfectRadius?: number;
  };
  dashDistance: number;
  /** The dash is an instant jump: the whole distance on its first tick (default: a glide of TUNING.dash.durationSeconds). */
  blink?: boolean;
  /** Default: TUNING.dash.cooldownSeconds. */
  dashCooldownSeconds?: number;
  ability: HeroAbility;
}

/**
 * FROZEN after the balance pass (tools/bot/balance.ts, skilled bot, Hard): the start values were Knight radius 28 /
 * guard 3 and Wisp radius 20 / trail 5 pts x 4; the Knight was far ahead (survival x1.36, score x1.9 on 150 seeds).
 * Knight radius 24 / arc 120 and Wisp radius 22 / trail 10 pts x 5 put both heroes' Hard median survival and score
 * within +-12% of each other on seeds 1-50 and on seeds 1-150. Aim fix (0.10.0, the aim follows the movement): the
 * Knight got stronger (Hard score x1.3), so its radius went 24 -> 23 (Hard: survival x1.07 / x1.09, score x1.09 /
 * x1.00 vs the Wisp on seeds 1-50 / 1-150).
 */
export const HEROES: Record<ShippedHeroId, HeroDef> = {
  knight: {
    id: 'knight',
    name: 'KNIGHT',
    lines: ['FRONT SHIELD ARC', '3 PARRIES = 1 GUARD'],
    parry: { radius: 23, arcDegrees: 120, maxKillsPerPulse: 3 },
    dashDistance: 80,
    ability: { kind: 'guard', charges: 3, invulnSeconds: 0.6 },
  },
  wisp: {
    id: 'wisp',
    name: 'WISP',
    lines: ['FULL RING PARRY', 'DASH BURNS SHOTS'],
    parry: { radius: 22, arcDegrees: 360, maxKillsPerPulse: 3 },
    dashDistance: 100,
    ability: { kind: 'trail', seconds: 0.8, halfWidth: 3, killPoints: 10, maxKills: 5 },
  },
};

/** The pre-heroes rules, for tests and the old golden numbers only. */
export const TEST_HEROES: Record<TestHeroId, HeroDef> = {
  classic: {
    id: 'classic',
    name: 'CLASSIC',
    lines: ['TEST ONLY', 'TEST ONLY'],
    parry: { radius: 22, arcDegrees: 360, maxKillsPerPulse: 3 },
    dashDistance: 80,
    ability: { kind: 'none' },
  },
};

/** The definition of a hero under these flags (default: production). A disabled hero has none: it throws. */
export function heroDef(id: AnyHeroId, features: Features = FEATURES): HeroDef {
  if (id === 'classic') return TEST_HEROES.classic;
  if (!isNewHero(id)) return HEROES[id];
  if (features.newHeroes.enabled !== true) throw new Error(`hero ${id} is not enabled (FEATURES.newHeroes)`);
  return features.newHeroes[id];
}

/** Facing and parry-zone rules shared by every hero. */
export const HERO_RULES = {
  /**
   * FACING = where the hero goes. The aim turns to this tick's movement intent direction when the intended step is at
   * least this share of the hero's maximum step (any input: cursor, keys, gamepad, stick); below it the aim is kept.
   */
  aimMinStepFrac: 0.25,
  /** A turn of 90 degrees or more needs this many consecutive ticks of a consistent direction (anti-jitter). */
  aimTurnTicks: 2,
  /** A projectile whose centre is closer than this always counts as inside the parry zone (no blind spot). */
  overlapPx: 6,
};
