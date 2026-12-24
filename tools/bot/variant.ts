/** Shared by the bot reports: the rules of a run (NG_FLAGS) and tuning overrides of the blocks' rows (tools only). */
import { FEATURES, flagOn, productionWith, withFeatures, type FeatureFlag, type FeatureKey, type FeatureName, type Features } from '../../src/data/features';

/** Deep-merge of a JSON override into a data row (arrays and plain values are replaced). */
export function merge(a: unknown, b: unknown): unknown {
  if (!b || typeof b !== 'object' || Array.isArray(b)) return b;
  const out: Record<string, unknown> = { ...(a as Record<string, unknown>) };
  for (const [k, v] of Object.entries(b)) out[k] = merge(out[k], v);
  return out;
}

/**
 * NG_FLAGS: unset or empty = the production rules; 'bosses,bossMoves' = EXACTLY these blocks (withFeatures); '+knot,briar'
 * = production and these; '-patternPack' = production without these; 'dark' = no block at all (the rules of 0.10.0).
 */
export function rulesOf(text: string | undefined): Features {
  const names = (text ?? '').replace(/^[+-]/, '').split(',').map((x) => x.trim()).filter(Boolean) as FeatureName[];
  if (!names.length) return FEATURES;
  if (text === 'dark') return withFeatures();
  const flags = [...(Object.keys(FEATURES) as FeatureKey[]).filter((k) => k !== 'bosses'), 'thorn', 'toller'] as FeatureFlag[];
  for (const n of names) if (n !== 'bosses' && !flags.includes(n)) throw new Error(`NG_FLAGS: ${n} is no block (${['bosses', ...flags].join(', ')}; dark; a leading + or - changes production)`);
  if (text!.startsWith('+')) return productionWith(...names);
  if (!text!.startsWith('-')) return withFeatures(...names);
  const off = new Set<FeatureName>(names.includes('bosses') ? [...names, 'thorn', 'toller'] : names);
  return withFeatures(...flags.filter((k) => flagOn(FEATURES, k) && !off.has(k)));
}

/** NG_HEROES='{"mage":{"parry":{"radius":19}}}' over the HeroDefs of FEATURES.newHeroes. */
export const heroOverrides = (f: Features, json: string | undefined): Features => (json ? { ...f, newHeroes: merge(f.newHeroes, JSON.parse(json)) as Features['newHeroes'] } : f);
