/**
 * How a hero LOOKS (pure: no Phaser, unit-tested by tests/hero_views.test.ts). A SKIN is only the look: its frames may
 * have any (even) size and three facings (side, front = down, back = up). Gameplay never reads this file: the rules come
 * from the sim's HeroId and the hurtbox is TUNING.hero.radius for every skin. The contract for the art is
 * docs/HERO_ART_SPEC.md.
 *
 * Frame names: side = `<skin>_<anim>`, front = `<skin>_<anim>_dn`, back = `<skin>_<anim>_up`. A death is side-only, an
 * `omni` skin has the side set only, and a missing front / back set falls back to the side set.
 */
import type { AnyHeroId, HeroId } from '../data/heroes';

/** Every hero has the skin of his name; the dev preview `?skin=` may put any of them over any hero. */
export type SkinId = HeroId;
export type HeroAnim = 'idle' | 'run' | 'parry' | 'dash' | 'death';
export type Facing = 'side' | 'down' | 'up';

export interface HeroView {
  /** Frame size [w, h]: even numbers, so that every anchor is a whole pixel. */
  size: readonly [number, number];
  /** 'omni': one set for every direction. 'dir3': front and back sets are used where the atlas has them. */
  facings: 'omni' | 'dir3';
  /** The sprite name of each animation, after `<skin>_`; no `run` = the skin glides on its idle loop. */
  anims: { readonly idle: string; readonly run?: string; readonly parry: string; readonly dash: string; readonly death: string };
  shadow: string;
  /** The guard pips' row, the GUARD label and the centre of the dash chevron's circle, in px from the hero's sim y. */
  pipsY: number;
  labelY: number;
  chevronY: number;
  /** How far that arrow stands above and below its centre (px; default 10, as to the sides): a tall hero who shows it needs more. */
  chevronRY?: number;
  /** Integer scales in the hero menu: the 32 px box of a phone row and the 48 px box of the desktop page. */
  menuScale: { readonly row: number; readonly page: number };
  /** The parry pose stops for this long (ms) on a successful parry, then plays on (src/render/heroPose.ts); 0 = it does not. */
  hitPause: number;
  /** The effect sprite left behind at a dash's start, and small dust puffs on sharp turns. */
  dashTrail: string;
  dust: boolean;
  /** Effects v2 (dark): the afterimage of a dash; null = the layer adds nothing to it (the Wisp's flame and the motes the Mage leaves are enough). */
  ghost: 'fx_ghost_knight' | null;
  /**
   * DARK until the release (FEATURES.newHeroes): what is drawn round his dash, tick by tick, in place of `dashTrail` and `ghost`
   * (src/render/dashFx.ts): the Knight rams with his golden shield, the Monk vanishes in an ink cloud, both only in their OWN
   * skin; null = his dash stays as it is.
   */
  dashLook: 'ram' | 'cloud' | null;
  /**
   * How the hero's PARRY is shown. This one goes by the hero of the run, never by a borrowed skin: it is the way to read
   * his rules. 'shield' = the arc (with effects v2 the golden shield), 'ring' = the round flare over him, 'halo' = the same
   * flare behind her body (she is never hidden by it), 'palm' = the open hand that flies out along the aim.
   */
  parryLook: 'shield' | 'ring' | 'halo' | 'palm';
  /** Its frames are in the atlas (tests compare it with the manifest). */
  available: boolean;
}

export const HERO_VIEWS: Record<SkinId, HeroView> = {
  knight: {
    size: [24, 24], facings: 'dir3', anims: { idle: 'idle', run: 'run', parry: 'parry', dash: 'dash', death: 'death' },
    shadow: 'hero_shadow_knight', pipsY: -21, labelY: -26, chevronY: -6, menuScale: { row: 1, page: 2 }, hitPause: 60,
    dashTrail: 'knight_cloak_trail', dust: true, ghost: 'fx_ghost_knight', dashLook: 'ram', parryLook: 'shield', available: true,
  },
  wisp: {
    size: [16, 18], facings: 'omni', anims: { idle: 'idle', parry: 'pulse', dash: 'dash', death: 'death' },
    shadow: 'hero_shadow', pipsY: -15, labelY: -20, chevronY: -5, menuScale: { row: 1, page: 2 }, hitPause: 0,
    dashTrail: 'dash_trail', dust: false, ghost: null, dashLook: null, parryLook: 'ring', available: true,
  },
  mage: {
    size: [16, 24], facings: 'dir3', anims: { idle: 'idle', run: 'run', parry: 'cast', dash: 'blink', death: 'death' },
    shadow: 'hero_shadow', pipsY: -21, labelY: -26, chevronY: -6, chevronRY: 16, menuScale: { row: 1, page: 2 }, hitPause: 0,
    dashTrail: 'mage_blink_flash', dust: false, ghost: null, dashLook: null, parryLook: 'halo', available: true,
  },
  monk: {
    size: [20, 20], facings: 'dir3', anims: { idle: 'idle', run: 'run', parry: 'parry', dash: 'dash', death: 'death' },
    shadow: 'hero_shadow', pipsY: -17, labelY: -22, chevronY: -4, menuScale: { row: 1, page: 2 }, hitPause: 60,
    dashTrail: 'knight_cloak_trail', dust: true, ghost: 'fx_ghost_knight', dashLook: 'cloud', parryLook: 'palm', available: true,
  },
};
export const SKIN_IDS = Object.keys(HERO_VIEWS) as SkinId[];
/** The look a run's hero has of his own, whatever skin he wears (the test-only hero: a round one). */
export const ownView = (id: AnyHeroId): HeroView => HERO_VIEWS[id === 'classic' ? 'wisp' : id];
const ANIMS: readonly HeroAnim[] = ['idle', 'run', 'parry', 'dash', 'death'];

// ---------------------------------------------------------------- where it is drawn

/** The feet line: the bottom edge of the sprite, this many px below the hero's (rounded) sim y, whatever its size. */
export const FEET_Y = 4;

/** The sprite's position for origin (0.5, 1): whole pixels. (16 x 16: the same pixels as a centred sprite at y - 4.) */
export const heroAnchor = (x: number, y: number): [number, number] => [Math.round(x), Math.round(y) + FEET_Y];

/** The box a skin covers around the hero's sim position. */
export function heroBox(v: Pick<HeroView, 'size'>, x: number, y: number): { x0: number; y0: number; x1: number; y1: number } {
  const [w, h] = v.size;
  return { x0: x - w / 2, y0: y + (FEET_Y - h), x1: x + w / 2, y1: y + FEET_Y };
}

/** The place of the dash arrow for a dash in direction (dx, dy), in px from the hero's sim position. */
export const chevronAt = (v: Pick<HeroView, 'chevronY' | 'chevronRY'>, dx: number, dy: number): [number, number] => [dx * 10, v.chevronY + dy * (v.chevronRY ?? 10)];

/** The heights (px) of the hero menu's boxes. */
export const MENU_BOX = { row: 32, page: 48 } as const;

/** The menu sprite (centre origin): its integer scale and how far its centre moves down so that the feet stay put. */
export function menuSprite(v: Pick<HeroView, 'size' | 'menuScale'>, box: keyof typeof MENU_BOX): { scale: number; dy: number } {
  const scale = v.menuScale[box];
  return { scale, dy: (MENU_BOX[box] - v.size[1] * scale) / 2 };
}

// ---------------------------------------------------------------- which frames

const SUFFIX: Record<Facing, string> = { side: '', down: '_dn', up: '_up' };

/** The sprite of an animation seen from `facing`; the side set where the skin or the atlas has no such view. */
export function resolveKey(skin: SkinId, anim: HeroAnim, facing: Facing, hasFrame: (key: string) => boolean): string {
  const v = HERO_VIEWS[skin];
  const side = `${skin}_${v.anims[anim] ?? v.anims.idle}`;
  if (facing === 'side' || v.facings === 'omni' || anim === 'death') return side;
  const key = side + SUFFIX[facing];
  return hasFrame(key) ? key : side;
}

/** A side view is mirrored when the hero faces left; a front or back view never is. */
export const flipSide = (key: string, facing: number): boolean => facing < 0 && !/_(dn|up)$/.test(key);

/** Every key of a skin, resolved once per run. */
export type PoseKeys = Record<HeroAnim, Record<Facing, string>>;
export function poseKeys(skin: SkinId, hasFrame: (key: string) => boolean): PoseKeys {
  const of = (a: HeroAnim): Record<Facing, string> => ({ side: resolveKey(skin, a, 'side', hasFrame), down: resolveKey(skin, a, 'down', hasFrame), up: resolveKey(skin, a, 'up', hasFrame) });
  return { idle: of('idle'), run: of('run'), parry: of('parry'), dash: of('dash'), death: of('death') };
}

/** Playback of a hero animation that has no row of its own in ANIM (src/render/assets.ts). */
const HERO_RATE: Record<HeroAnim, { fps: number; loop: boolean }> = {
  idle: { fps: 6, loop: true }, run: { fps: 12, loop: true }, parry: { fps: 20, loop: false }, dash: { fps: 10, loop: true }, death: { fps: 10, loop: false },
};

/** The playback rate of a hero sprite: a front / back set plays like its side set; null = not a hero animation. */
export function heroRate<T>(name: string, table: Readonly<Record<string, T | undefined>>): T | { fps: number; loop: boolean } | null {
  const side = name.replace(/_(dn|up)$/, '');
  for (const skin of SKIN_IDS)
    for (const a of ANIMS) {
      const n = HERO_VIEWS[skin].anims[a];
      if (n !== undefined && side === `${skin}_${n}`) return table[side] ?? HERO_RATE[a];
    }
  return null;
}

// ---------------------------------------------------------------- which way it faces

/** One axis must be this much longer than the other to turn the hero from side to front / back or the other way round. */
export const FACING_HYSTERESIS = 1.25;
export type FacingMode = 'idle' | 'move' | 'parry' | 'dash';
type Vec = { readonly x: number; readonly y: number };

/**
 * The next facing: along `move` while moving or dashing (pass the dash direction), along `aim` for a parry, unchanged
 * while idle or for a zero / NaN vector. Between the two thresholds the last view stays: a diagonal never flickers.
 */
export function pickFacing(prev: Facing, move: Vec, aim: Vec, mode: FacingMode): Facing {
  if (mode === 'idle') return prev;
  const { x, y } = mode === 'parry' ? aim : move;
  const [ax, ay] = [Math.abs(x), Math.abs(y)];
  if (!(ax + ay > 1e-6)) return prev;
  if (prev === 'side' ? !(ay > FACING_HYSTERESIS * ax) : ax > FACING_HYSTERESIS * ay) return 'side';
  return y > 0 ? 'down' : 'up';
}

// ---------------------------------------------------------------- dev preview (?hitbox=1)

/** The whole pixels of a 1 px ring of radius `r` around (x, y): the pixel containing each point of the circle. */
export function ringPixels(x: number, y: number, r: number): [number, number][] {
  const out = new Map<string, [number, number]>();
  for (let i = 0; i < 64; i++) {
    const a = (i / 64) * Math.PI * 2;
    const p: [number, number] = [Math.floor(x + Math.cos(a) * r), Math.floor(y + Math.sin(a) * r)];
    out.set(p.join(), p);
  }
  return [...out.values()];
}
