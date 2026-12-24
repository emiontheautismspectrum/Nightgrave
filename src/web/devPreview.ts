/**
 * DEV PREVIEW (docs/FEATURES.md "Dev preview"): `npm run dev` ONLY. main.ts calls this inside `if (import.meta.env.DEV)`, so
 * in a production build the call and this module are dead code (tests/prodbundle.test.ts checks it). A preview run is
 * never saved, never submitted, never counts as a best and shows a PREVIEW tag.
 *
 * Rules: `?flags=knot,briar` (any switch by name; `bosses` = both new bosses) = the production rules plus those blocks. The
 * word `dark` in the list starts from every block OFF instead (the rules of 0.10.0): `?flags=dark`, `?flags=dark,toller`.
 * `?hero=` picks the hero of every run without saving it, `?boss=thorn|toller|eye|lich` forces the first boss (an unrecorded
 * option, like `?wave=`), and `?attack=<pattern>` (with `&chain=iron|break` for the chains) every attack of that boss.
 * `?relief=1` (with a boss: any of the above) gives every boss two attacks only, so that its end is soon to be seen.
 *
 * Look (it changes nothing in the Sim): `?fx=0` / `?fx=2` the effects of src/render/fxV2.ts off / on, `?light=0` / `?light=1` the
 * light layer of src/render/lightV2.ts off / on (without them: what production has), `?skin=knight|wisp|mage|monk` that
 * skin's sprites (src/render/heroViews.ts) over the sim hero of `?hero=`, and `?hitbox=1` the true hurtbox.
 */
import manifest from '../../assets/atlas/manifest.json';
import { FEATURE_FLAGS, productionWith, withFeatures, type FeatureName, type Features } from '../data/features';
import { heroIds, isHeroId, type HeroId } from '../data/heroes';
import { resolveKey, SKIN_IDS, type SkinId } from '../render/heroViews';
import type { HeroChoice } from '../render/menus';
import type { ForceAttack } from '../sim/boss';
import type { BossKind, BossPattern } from '../sim/state';

export interface DevPreview {
  features: Features;
  /** The switches that were named (for the console). */
  flags: FeatureName[];
  /** `flags=dark,...`: every other block is off, not what production has. */
  dark?: true;
  firstBoss?: BossKind;
  /** Every attack of the first boss (an unrecorded sim option, like firstBoss). */
  forceAttack?: ForceAttack;
  /** `?fx=2` / `?fx=0`: the FX_V2 effects are drawn / not drawn, whatever production has (render-only). */
  fx?: boolean;
  /** `?light=1` / `?light=0`: the same for the LIGHT_V2 layer (render-only). */
  light?: boolean;
  /** `?relief=1`: a boss has only two attacks (to see how it ends). */
  relief?: true;
  /** `?skin=`: the look of this skin over the sim hero (render-only). */
  skin?: SkinId;
  /** `?hitbox=1`: the true hurtbox is drawn (render-only). */
  hitbox?: true;
}

const NAMES: readonly string[] = [...FEATURE_FLAGS, 'bosses'];
const BOSSES: readonly BossKind[] = ['eye', 'lich', 'thorn', 'toller'];

/** The attacks of every boss (`?attack=`): each name belongs to one boss, so the name alone picks the boss. */
export const BOSS_ATTACKS: Readonly<Record<BossKind, readonly BossPattern[]>> = {
  eye: ['ring', 'beam', 'spawns'],
  lich: ['fan', 'wraiths', 'triple', 'soulfire', 'grasp'],
  thorn: ['hedge', 'bloom', 'lash', 'spores'],
  toller: ['toll', 'pendulum', 'knell', 'peal', 'echo', 'chains'],
};
const CHAINS = ['iron', 'break'] as const;

const ignored = (what: string): undefined => {
  console.warn(`[dev preview] ignored: ${what}`);
};

/** `?attack=` (and `&chain=`) against the boss and the flags of the URL; an invalid value is ignored with a warning. */
function parseAttack(q: URLSearchParams, boss: BossKind | undefined, features: Features): ForceAttack | undefined {
  const a = q.get('attack');
  const c = q.get('chain');
  if (a === null) return c === null ? undefined : ignored('chain needs attack=chains');
  const kind = BOSSES.find((k) => BOSS_ATTACKS[k].some((x) => x === a));
  const pattern = kind && BOSS_ATTACKS[kind].find((x) => x === a);
  if (!kind || !pattern) return ignored(`unknown attack "${a}"`);
  if (boss && boss !== kind) return ignored(`attack "${a}" is not an attack of boss "${boss}"`);
  if ((kind === 'thorn' || kind === 'toller') && !features.bosses[kind].enabled) return ignored(`attack "${a}" needs ${kind} in flags=dark,...`);
  if (['soulfire', 'grasp', 'peal', 'echo', 'chains'].includes(pattern) && !features.bossMoves.enabled) return ignored(`attack "${a}" needs bossMoves in flags=dark,...`);
  const chain = CHAINS.find((x) => x === c);
  if (c !== null && (pattern !== 'chains' || !chain)) ignored(`chain "${c}" (iron or break, with attack=chains)`);
  return { boss: kind, pattern, ...(pattern === 'chains' && chain ? { chain } : {}) };
}

/** `?skin=`: one whose sprites are in the atlas; anything else is ignored with a warning. */
function parseSkin(q: URLSearchParams): SkinId | undefined {
  const s = q.get('skin');
  if (s === null) return undefined;
  const skin = SKIN_IDS.find((k) => k === s);
  if (!skin) return ignored(`unknown skin "${s}"`);
  const has = (key: string): boolean => Object.hasOwn(manifest.sprites, key);
  return has(resolveKey(skin, 'idle', 'side', has)) ? skin : ignored(`skin "${s}" has no idle frames in the atlas yet`);
}

/** `?hero=`: a hero of the build under the flags of the URL; anything else is ignored with a warning. */
export function parseDevHero(q: URLSearchParams, features?: Features): HeroId | null {
  const h = q.get('hero');
  if (h === null || isHeroId(h, features)) return h;
  ignored(`hero "${h}" is not a hero of this build under these flags`);
  return null;
}

/**
 * The hero of a preview's runs: `?hero=`, else the saved one, until another is picked on the title's hero page, which
 * offers every hero of the build under the flags of the URL. Nothing of it is ever saved.
 */
export function previewHero(q: URLSearchParams, features: Features | undefined, saved: () => HeroId): HeroChoice {
  let hero = parseDevHero(q, features);
  return { heroes: heroIds(features), get: () => hero ?? saved(), set: (h) => (hero = h) };
}

/** A render layer's switch: its `on` value, '0' = off, anything else = what production has. */
const layer = (v: string | null, on: string): boolean | undefined => (v === on ? true : v === '0' ? false : undefined);

/** Parse the preview parameters; null when the URL asks for none (then the run is an ordinary dev run). */
export function parseDevPreview(q: URLSearchParams): DevPreview | null {
  const names = (q.get('flags') ?? '').split(',').map((x) => x.trim());
  const flags = names.filter((x): x is FeatureName => NAMES.includes(x));
  const dark = names.includes('dark');
  const b = q.get('boss');
  const boss = BOSSES.find((k) => k === b);
  const features = dark ? withFeatures(...flags) : productionWith(...flags);
  const forceAttack = parseAttack(q, boss, features);
  const firstBoss = boss ?? forceAttack?.boss; // `attack` alone picks its boss
  const fx = layer(q.get('fx'), '2');
  const light = layer(q.get('light'), '1');
  const relief = q.get('relief') === '1';
  const skin = parseSkin(q);
  const hitbox = q.get('hitbox') === '1';
  if (!flags.length && !dark && !firstBoss && fx === undefined && light === undefined && !relief && !skin && !hitbox) return null;
  return { features, flags, ...(dark ? { dark } : {}), ...(firstBoss ? { firstBoss } : {}), ...(forceAttack ? { forceAttack } : {}), ...(fx === undefined ? {} : { fx }), ...(light === undefined ? {} : { light }), ...(relief ? { relief } : {}), ...(skin ? { skin } : {}), ...(hitbox ? { hitbox } : {}) };
}
