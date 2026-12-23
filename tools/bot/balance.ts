/**
 * Balance report per hero: the skilled bot (tests/skilled.ts; an arc hero turns to its threats like a human, a blink hero
 * looks where she lands) and the same player never parrying, N seeds per difficulty. 'classic' = the old cosmetic heroes
 * (the pre-heroes rules, test-only) for the before / after comparison. Also: the best observed score / maxPossibleScore
 * ratio per hero, and how far apart the heroes are (the gate: Hard, median survival and median score within +-12%).
 * On Hard hardly anyone dies in the calm after the first boss (70-80 s), and every median lies at its edge: on a few
 * hundred seeds it jumps by 10 s. Read the means too, and judge a new hero on 2000 seeds (NG_DODGE=0: about two minutes).
 * Run: npx vite-node tools/bot/balance.ts [seeds] [difficulty]
 *   NG_FLAGS=newHeroes                      the run's flags (default: production), as in bosses_report.ts
 *   NG_HEROES='{"mage":{"dashDistance":55}}'  deep-merges into the HeroDefs of FEATURES.newHeroes (tuning only)
 *   NG_ONLY=mage,monk                       these heroes only; NG_DODGE=0 skips the never-parrying player
 *   NG_ESCAPE=1                             the same player also dashes out of a violet shot while the parry cools down
 *                                           (every hero; NOT the gate: it shows how much more a blink is worth to him)
 */
import { withFeatures } from '../../src/data/features';
import { heroIds, type AnyHeroId } from '../../src/data/heroes';
import type { Difficulty } from '../../src/data/tuning';
import { maxPossibleScore } from '../../src/shared/maxScore';
import { Sim } from '../../src/sim/sim';
import { SkilledBot } from '../../tests/skilled';
import { flagsOf, heroOverrides } from './variant';

const N = Number(process.argv[2] ?? 50);
const ONLY = process.argv[3] as Difficulty | undefined;
const CAP = { easy: 60 * 900, medium: 60 * 540, hard: 60 * 270 } as Record<Difficulty, number>;
const F = heroOverrides(withFeatures(...flagsOf(process.env.NG_FLAGS)), process.env.NG_HEROES);
const PICK = process.env.NG_ONLY?.split(',');
const HEROES: AnyHeroId[] = (['classic', ...heroIds(F)] as AnyHeroId[]).filter((h) => !PICK || PICK.includes(h));
const DODGE = process.env.NG_DODGE !== '0';
const ESCAPE = process.env.NG_ESCAPE === '1';
const q = (a: number[], f: number) => {
  const s = [...a].sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.floor(f * (s.length - 1) + 0.5))] ?? 0;
};
const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / (a.length || 1);

console.log('difficulty hero    | survival s median (p25-p75) mean | parries/run | max mult avg / max | score median (mean) | guard breaks / trail kills / ward kills per run | bound ratio | dodge-only median s');
for (const d of ['easy', 'medium', 'hard'] as Difficulty[]) {
  if (ONLY && d !== ONLY) continue;
  const med: { hero: AnyHeroId; surv: number; score: number; meanSurv: number; meanScore: number }[] = [];
  for (const hero of HEROES) {
    const surv: number[] = [];
    const score: number[] = [];
    const parries: number[] = [];
    const maxMult: number[] = [];
    const dodge: number[] = [];
    let breaks = 0;
    let trail = 0;
    let ward = 0;
    let ratio = 0;
    for (let seed = 1; seed <= N; seed++) {
      const sim = new Sim(seed * 7919, d, { hero, features: F });
      const bot = new SkilledBot(seed, true, ESCAPE);
      let mm = sim.state.multiplier;
      while (sim.state.alive && sim.state.tick < CAP[d]) {
        sim.step(bot.input(sim));
        mm = Math.max(mm, sim.state.multiplier);
        for (const e of sim.state.events) {
          if (e.type === 'guard_break') breaks++;
          else if (e.type === 'trail_kill') trail++;
          else if (e.type === 'ward_kill') ward++;
        }
      }
      surv.push(sim.state.survivalTicks / 60);
      score.push(sim.score);
      parries.push(sim.state.parryCount);
      maxMult.push(mm / 100);
      ratio = Math.max(ratio, sim.score / maxPossibleScore(sim.state.tick, F));
      if (!DODGE) continue;
      const dsim = new Sim(seed * 7919, d, { hero, features: F });
      const dbot = new SkilledBot(seed, false);
      while (dsim.state.alive && dsim.state.tick < CAP[d]) dsim.step(dbot.input(dsim));
      dodge.push(dsim.state.survivalTicks / 60);
    }
    med.push({ hero, surv: q(surv, 0.5), score: q(score, 0.5), meanSurv: mean(surv), meanScore: mean(score) });
    console.log(
      `${d.padEnd(6)} ${hero.padEnd(8)} | ${q(surv, 0.5).toFixed(0).padStart(4)} (${q(surv, 0.25).toFixed(0)}-${q(surv, 0.75).toFixed(0)}) ${mean(surv).toFixed(0)} | ` +
        `${mean(parries).toFixed(1)} | ${mean(maxMult).toFixed(2)} / ${Math.max(...maxMult).toFixed(2)} | ` +
        `${q(score, 0.5).toFixed(0)} (${mean(score).toFixed(0)}) | ${(breaks / N).toFixed(2)} / ${(trail / N).toFixed(1)} / ${(ward / N).toFixed(1)} | ` +
        `${ratio.toFixed(3)} | ${DODGE ? q(dodge, 0.5).toFixed(0) : '-'}`,
    );
  }
  const real = med.filter((m) => m.hero !== 'classic');
  const spread = (k: 'surv' | 'score' | 'meanSurv' | 'meanScore'): string => {
    const v = real.map((m) => m[k]);
    return `${((1 - Math.min(...v) / Math.max(...v)) * 100).toFixed(1)}%`;
  };
  if (real.length > 1) console.log(`${d.padEnd(6)} parity: the weakest hero is ${spread('surv')} below the strongest in median survival, ${spread('score')} in median score, ${spread('meanSurv')} / ${spread('meanScore')} in the means (${N} seeds)`);
}
