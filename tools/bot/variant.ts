/** Shared by the bot reports: the flags of a run (NG_FLAGS) and tuning overrides of the dark rows (tools only). */
import type { FeatureFlag, Features } from '../../src/data/features';

/** Deep-merge of a JSON override into a data row (arrays and plain values are replaced). */
export function merge(a: unknown, b: unknown): unknown {
  if (!b || typeof b !== 'object' || Array.isArray(b)) return b;
  const out: Record<string, unknown> = { ...(a as Record<string, unknown>) };
  for (const [k, v] of Object.entries(b)) out[k] = merge(out[k], v);
  return out;
}

/** 'bosses,bossMoves' -> the arguments of withFeatures. */
export const flagsOf = (text: string | undefined, fallback = ''): (FeatureFlag | 'bosses')[] => (text ?? fallback).split(',').filter(Boolean) as (FeatureFlag | 'bosses')[];

/** NG_HEROES='{"mage":{"parry":{"radius":19}}}' over the HeroDefs of FEATURES.newHeroes. */
export const heroOverrides = (f: Features, json: string | undefined): Features => (json ? { ...f, newHeroes: merge(f.newHeroes, JSON.parse(json)) as Features['newHeroes'] } : f);
