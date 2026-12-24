/**
 * Boss-move frequency report (FEATURES.bossMoves): how often every attack of the Toller and the Lich REALLY starts in a
 * fight, not what the nominal weights say. First encounter (wave 3, the dev option firstBoss), the production rules, the
 * immortal skilled bot (on a death the killer is removed and the death counted, as in bosses_report.ts), Knight and Wisp
 * (NG_ONLY=knight,wisp,mage,monk: these heroes).
 * Run: npx vite-node tools/bot/moves_report.ts [seeds=200] [difficulty=hard] [bosses=toller,lich] [check]
 *
 * Counted at the launch, from the `boss_attack` event: it names the attack that happened (an iron chain without a ready
 * dash and a ring with the hero under the bell count as the toll they became; a deferred move counts when it launches).
 * `check` exits with 1 when a target below is missed. NG_MOVES='{"toller":{"chains":{"weight":1}}}' deep-merges into
 * the FEATURES.bossMoves rows (tuning only), NG_FROM=1001 shifts the seeds.
 *
 * Targets per fight (stage U3c, docs/FEATURES.md):
 * - Toller: peal + echo + chains 40-55% of the attacks; chains >= 1.5 per fight and in >= 85% of the fights, each
 *   variant (iron, break) in >= 60% on Hard; peal and echo each >= 1 per fight and in >= 60%;
 * - Lich: soulfire + grasp 45-55%, each >= 2 per fight and in >= 85% of the fights;
 * - no new move above 4 per fight, no old attack below 1 per fight.
 */
import { FEATURES, type Features } from '../../src/data/features';
import type { HeroId } from '../../src/data/heroes';
import type { Difficulty } from '../../src/data/tuning';
import { Sim } from '../../src/sim/sim';
import type { BossKind } from '../../src/sim/state';
import { SkilledBot } from '../../tests/skilled';
import { immortalStep } from './immortal';

type Kind = Extract<BossKind, 'toller' | 'lich'>;
const ARGS = process.argv.slice(2).filter((a) => a !== 'check');
const N = Number(ARGS[0] ?? 200);
const D = (ARGS[1] ?? 'hard') as Difficulty;
const KINDS = (ARGS[2] ?? 'toller,lich').split(',') as Kind[];
const CHECK = process.argv.includes('check');
const FROM = Number(process.env.NG_FROM ?? 1);
const HEROES = (process.env.NG_ONLY ?? 'knight,wisp').split(',') as HeroId[];
const OLD: Record<Kind, string[]> = { toller: ['toll', 'pendulum', 'knell'], lich: ['fan', 'wraiths', 'triple'] };
const NEW: Record<Kind, string[]> = { toller: ['peal', 'echo', 'chains'], lich: ['soulfire', 'grasp'] };

function merge(a: unknown, b: unknown): unknown {
  if (!b || typeof b !== 'object' || Array.isArray(b)) return b;
  const out: Record<string, unknown> = { ...(a as Record<string, unknown>) };
  for (const [k, v] of Object.entries(b)) out[k] = merge(out[k], v);
  return out;
}
const F = (process.env.NG_MOVES ? { ...FEATURES, bossMoves: merge(FEATURES.bossMoves, JSON.parse(process.env.NG_MOVES)) } : FEATURES) as Features;

interface Fight { picks: Record<string, number>; attacks: number; deaths: number; secs: number }

/** One whole fight; `iron` / `break` in the picks are the variants of its chains. */
function fight(kind: Kind, hero: HeroId, seed: number): Fight {
  const sim = new Sim(seed * 7919, D, { hero, features: F, startWave: 3, firstBoss: kind });
  const bot = new SkilledBot(seed);
  const s = sim.state;
  const out: Fight = { picks: {}, attacks: 0, deaths: 0, secs: 0 };
  const add = (k: string): number => (out.picks[k] = (out.picks[k] ?? 0) + 1);
  let start = -1;
  let chain = '';
  while (s.bossesDefeated === 0 && s.tick < 60 * 120) {
    immortalStep(sim, bot.input(sim), (_by, before) => {
      if (before.boss) out.deaths++;
    });
    for (const e of s.events) {
      if (e.type === 'boss_intro') start = s.tick - 1;
      else if (e.type === 'boss_chain') chain = e.kind;
      else if (e.type === 'boss_attack') {
        out.attacks++;
        add(e.pattern);
        if (e.pattern === 'chains') add(chain);
      }
    }
  }
  out.secs = (s.tick - start) / 60;
  return out;
}

/** The q-quantile (0.5: the median). A tail of long fights hides behind a good median: the report prints both. */
const quantile = (a: number[], q: number): string => ([...a].sort((x, y) => x - y)[Math.round(q * (a.length - 1))] ?? 0).toFixed(1);

let missed = 0;
console.log(`moves report: ${D}, ${N} seeds per hero, first encounter, production rules, ${HEROES.join(' and ')}`);
for (const kind of KINDS) {
  const fights: Fight[] = [];
  const perHero = HEROES.map((hero) => {
    const f = Array.from({ length: N }, (_, i) => fight(kind, hero, FROM + i));
    fights.push(...f);
    return f;
  });
  const total = fights.reduce((a, f) => a + f.attacks, 0);
  const sum = (k: string): number => fights.reduce((a, f) => a + (f.picks[k] ?? 0), 0);
  const mean = (k: string): number => sum(k) / fights.length;
  const seen = (k: string): number => fights.filter((f) => f.picks[k]).length / fights.length;
  const share = NEW[kind].reduce((a, k) => a + sum(k), 0) / total;
  const secs = fights.map((f) => f.secs);
  const dpf = perHero.map((f) => (f.reduce((a, x) => a + x.deaths, 0) / f.length).toFixed(2));
  console.log(`\n${kind}: ${(total / fights.length).toFixed(1)} attacks per fight, new moves ${(share * 100).toFixed(1)}% | deaths/fight ${HEROES.map((h, i) => `${h} ${dpf[i]}`).join(' ')} | fight s median ${quantile(secs, 0.5)} mean ${(secs.reduce((a, x) => a + x, 0) / secs.length).toFixed(1)} p90 ${quantile(secs, 0.9)} max ${quantile(secs, 1)}`);
  console.log('| attack | share | per fight | in % of fights |\n|---|---|---|---|');
  for (const k of [...OLD[kind], ...NEW[kind], ...(kind === 'toller' ? ['iron', 'break'] : [])])
    console.log(`| ${k} | ${((sum(k) / total) * 100).toFixed(1)}% | ${mean(k).toFixed(2)} | ${(seen(k) * 100).toFixed(0)}% |`);
  const want = (ok: boolean, what: string): void => {
    if (ok) return;
    missed++;
    console.log(`MISSED: ${what}`);
  };
  want(share >= (kind === 'toller' ? 0.4 : 0.45) && share <= 0.55, `new moves ${(share * 100).toFixed(1)}%`);
  const min = (k: string, m: number, p: number): void => want(mean(k) >= m && seen(k) >= p, `${k} >= ${m} per fight, in >= ${p * 100}%`);
  if (kind === 'toller') {
    min('chains', 1.5, 0.85);
    min('peal', 1, 0.6);
    min('echo', 1, 0.6);
    if (D === 'hard') for (const k of ['iron', 'break']) min(k, 0, 0.6);
  } else for (const k of NEW.lich) min(k, 2, 0.85);
  for (const k of NEW[kind]) want(mean(k) <= 4, `${k} <= 4 per fight`);
  for (const k of OLD[kind]) want(mean(k) >= 1, `${k} >= 1 per fight`);
}
if (CHECK && missed) process.exit(1);
