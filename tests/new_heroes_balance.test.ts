/**
 * The balance of the four heroes under the rules of production, frozen: the reference player (tests/skilled.ts, the same
 * for every hero). THE GATE IS NOT TESTED HERE: it is the medians of survival and score on 2000 seeds, the weakest hero at
 * most 12% below the strongest (docs/FEATURES.md `newHeroes`; NG_DODGE=0 npx vite-node tools/bot/balance.ts 2000 hard).
 * Hardly anyone dies in the calm after the first boss (70-90 s), the medians lie at its edge, and on a few hundred seeds
 * they jump: the Knight's is 71 s on seeds 1-150 and 78 s on seeds 1-2000. The means are steadier, so they are the guard
 * here, with 15% instead of 12: 150 seeds move a mean score by about 5%. It catches a hero who is clearly off, no more.
 * A rules change that moves these on purpose re-tunes the NEW heroes' numbers only (src/data/features.ts), never the
 * Knight or the Wisp.
 */
import { describe, expect, it } from 'vitest';
import { FEATURES } from '../src/data/features';
import { heroIds, type HeroDef, type HeroId } from '../src/data/heroes';
import { Sim } from '../src/sim/sim';
import { SkilledBot } from './skilled';

const mean = (a: number[]): number => a.reduce((x, y) => x + y, 0) / a.length;

describe('balance gates of the four heroes', () => {
  it('FROZEN: the numbers every table in docs/FEATURES.md `newHeroes` was measured with (another number: measure them again)', () => {
    const numbers = (h: HeroDef): Partial<HeroDef> => ({ ...h, id: undefined, name: undefined, lines: undefined });
    const { mage, monk } = FEATURES.newHeroes;
    expect(numbers(mage)).toEqual({
      parry: { radius: 20, arcDegrees: 360, maxKillsPerPulse: 2, cooldownSeconds: 1.4, whiffCooldownSeconds: 3 },
      dashDistance: 70,
      blink: true,
      dashCooldownSeconds: 2.5,
      ability: { kind: 'ward', seconds: 1.5, radius: 9, killPoints: 20 },
    });
    expect(numbers(monk)).toEqual({
      parry: { radius: 42, arcDegrees: 90, maxKillsPerPulse: 8, cooldownSeconds: 1.85, whiffCooldownSeconds: 2, perfectRadius: 14 },
      dashDistance: 80,
      ability: { kind: 'none' },
    });
  });

  it('Hard, seeds 1-150: nobody is clearly off (at most 15% below the strongest) in mean survival or in mean score', () => {
    const rows = heroIds().map((hero) => {
      const surv: number[] = [];
      const score: number[] = [];
      for (let seed = 1; seed <= 150; seed++) {
        const sim = new Sim(seed * 7919, 'hard', { hero });
        const bot = new SkilledBot(seed);
        while (sim.state.alive && sim.state.tick < 60 * 270) sim.step(bot.input(sim));
        surv.push(sim.state.survivalTicks / 60);
        score.push(sim.score);
      }
      return { hero, surv, score };
    });
    expect(rows.map((r) => r.hero)).toEqual(['knight', 'wisp', 'mage', 'monk']);
    for (const k of ['surv', 'score'] as const) {
      const v = rows.map((r) => mean(r[k])); // measured: 84-86 s (3% apart), 3365-3873 points (13%; on seeds 1-2000 10%)
      expect(Math.min(...v) / Math.max(...v), `${k}: ${v}`).toBeGreaterThanOrEqual(0.85);
    }
  }, 90_000);

  it('Easy: each new hero beats each new boss in at least 8 of 10 first encounters', () => {
    for (const hero of ['mage', 'monk'] as HeroId[])
      for (const firstBoss of ['thorn', 'toller'] as const) {
        let won = 0;
        for (let seed = 1; seed <= 10; seed++) {
          const sim = new Sim(seed * 7919, 'easy', { hero, startWave: 3, firstBoss });
          const bot = new SkilledBot(seed);
          while (sim.state.alive && sim.state.bossesDefeated === 0 && sim.state.tick < 60 * 120) sim.step(bot.input(sim));
          won += sim.state.bossesDefeated;
        }
        expect(won, `${hero} against ${firstBoss}`).toBeGreaterThanOrEqual(8);
      }
  }, 60_000);
});
