/**
 * The balance gates of the new heroes (FEATURES.newHeroes, stage H3), frozen: the reference player (tests/skilled.ts, the
 * same for every hero) on the author's seeds, 1-50 and 1-150. They do NOT prove parity: hardly anyone dies in the calm after
 * the first boss (70-80 s), the medians lie at its edge, and on a few hundred seeds they jump. The evidence is the long run,
 * seeds 1-2000 (medians and means, docs/FEATURES.md `newHeroes`):
 * NG_FLAGS=newHeroes NG_DODGE=0 npx vite-node tools/bot/balance.ts 2000 hard. A rules change that moves these on purpose
 * re-tunes the NEW heroes' numbers only (src/data/features.ts), never the Knight or the Wisp.
 */
import { describe, expect, it } from 'vitest';
import { withFeatures } from '../src/data/features';
import { heroIds, type HeroDef, type HeroId } from '../src/data/heroes';
import { Sim } from '../src/sim/sim';
import { SkilledBot } from './skilled';

const median = (a: number[]): number => [...a].sort((x, y) => x - y)[Math.floor((a.length - 1) / 2 + 0.5)]!;

describe('balance gates of the four heroes', () => {
  it('FROZEN: the numbers every table in docs/FEATURES.md `newHeroes` was measured with (another number: measure them again)', () => {
    const numbers = (h: HeroDef): Partial<HeroDef> => ({ ...h, id: undefined, name: undefined, lines: undefined });
    const { mage, monk } = withFeatures('newHeroes').newHeroes;
    expect(numbers(mage)).toEqual({
      parry: { radius: 20, arcDegrees: 360, maxKillsPerPulse: 3, cooldownSeconds: 1.3, whiffCooldownSeconds: 2.2 },
      dashDistance: 60,
      blink: true,
      dashCooldownSeconds: 2.2,
      ability: { kind: 'ward', seconds: 2, radius: 9, killPoints: 10 },
    });
    expect(numbers(monk)).toEqual({
      parry: { radius: 42, arcDegrees: 90, maxKillsPerPulse: 8, cooldownSeconds: 1.85, whiffCooldownSeconds: 2, perfectRadius: 14 },
      dashDistance: 80,
      ability: { kind: 'none' },
    });
  });

  it('Hard, seeds 1-50 and 1-150: the weakest hero is at most 12% below the strongest in median survival and in median score', () => {
    const F = withFeatures('newHeroes');
    const rows = heroIds(F).map((hero) => {
      const surv: number[] = [];
      const score: number[] = [];
      for (let seed = 1; seed <= 150; seed++) {
        const sim = new Sim(seed * 7919, 'hard', { hero, features: F });
        const bot = new SkilledBot(seed);
        while (sim.state.alive && sim.state.tick < 60 * 270) sim.step(bot.input(sim));
        surv.push(sim.state.survivalTicks / 60);
        score.push(sim.score);
      }
      return { hero, surv, score };
    });
    expect(rows.map((r) => r.hero)).toEqual(['knight', 'wisp', 'mage', 'monk']);
    for (const seeds of [50, 150])
      for (const k of ['surv', 'score'] as const) {
        const v = rows.map((r) => median(r[k].slice(0, seeds)));
        expect(Math.min(...v) / Math.max(...v), `${k}, seeds 1-${seeds}: ${v}`).toBeGreaterThanOrEqual(0.88);
      }
  }, 60_000);

  it('Easy: each new hero beats each new boss in at least 8 of 10 first encounters, boss moves and hunts on', () => {
    const F = withFeatures('newHeroes', 'bosses', 'bossOrder', 'bossMotion', 'bossMoves', 'knot', 'briar');
    for (const hero of ['mage', 'monk'] as HeroId[])
      for (const firstBoss of ['thorn', 'toller'] as const) {
        let won = 0;
        for (let seed = 1; seed <= 10; seed++) {
          const sim = new Sim(seed * 7919, 'easy', { hero, features: F, startWave: 3, firstBoss });
          const bot = new SkilledBot(seed);
          while (sim.state.alive && sim.state.bossesDefeated === 0 && sim.state.tick < 60 * 120) sim.step(bot.input(sim));
          won += sim.state.bossesDefeated;
        }
        expect(won, `${hero} against ${firstBoss}`).toBeGreaterThanOrEqual(8);
      }
  }, 60_000);
});
