/**
 * How often the new boss moves REALLY start (FEATURES.bossMoves, stage U3c; docs/FEATURES.md): a small guard on the
 * measured shares, with the same report (tools/bot/moves_report.ts: 200 seeds per hero) as the source of the numbers.
 * Here 60 seeds per hero under the rules of production, the skilled bot, revived on a death: the bounds sit under
 * the measured numbers by the sampling noise. They are regression floors: the Toller's share (40%) and echo (1 per
 * fight) targets are missed on purpose, the fight length is the gate.
 */
import { describe, expect, it } from 'vitest';
import type { Difficulty } from '../src/data/tuning';
import { Sim } from '../src/sim/sim';
import { SkilledBot } from './skilled';

const N = 60;

function measure(kind: 'toller' | 'lich', d: Difficulty) {
  const sum: Record<string, number> = {};
  const seen: Record<string, number> = {};
  const seconds: number[] = [];
  let total = 0;
  for (const hero of ['knight', 'wisp'] as const)
    for (let seed = 1; seed <= N; seed++) {
      const sim = new Sim(seed * 7919, d, { hero, startWave: 3, firstBoss: kind });
      const bot = new SkilledBot(seed);
      const f = new Set<string>();
      let chain = '';
      let from = 0;
      while (sim.state.bossesDefeated === 0 && sim.state.tick < 60 * 120) {
        sim.state.alive = true;
        sim.step(bot.input(sim));
        from ||= sim.state.boss?.introEnd ?? 0;
        for (const e of sim.state.events) {
          if (e.type === 'boss_chain') chain = e.kind;
          if (e.type !== 'boss_attack') continue;
          total++;
          for (const k of e.pattern === 'chains' ? ['chains', chain] : [e.pattern]) {
            sum[k] = (sum[k] ?? 0) + 1;
            f.add(k);
          }
        }
      }
      seconds.push((sim.state.tick - from) / 60);
      for (const k of f) seen[k] = (seen[k] ?? 0) + 1;
    }
  return { median: seconds.sort((a, b) => a - b)[N]!, mean: (k: string): number => (sum[k] ?? 0) / (2 * N), seen: (k: string): number => (seen[k] ?? 0) / (2 * N), share: (...ks: string[]): number => ks.reduce((a, k) => a + (sum[k] ?? 0), 0) / total };
}

describe('the new moves are really seen (first encounter)', () => {
  it('Toller, Hard: about two chains per fight, both variants, a peal in most fights, an echo in every second; no attack crowds the others out; no longer a fight than before the moves', { timeout: 120_000 }, () => {
    const m = measure('toller', 'hard');
    expect(m.share('peal', 'echo', 'chains')).toBeGreaterThan(0.26); // 200 seeds: 30% (26% before the release)
    expect(m.mean('chains')).toBeGreaterThanOrEqual(2); // 2.4
    expect(m.seen('chains')).toBeGreaterThanOrEqual(0.9);
    expect(m.seen('iron')).toBeGreaterThanOrEqual(0.55);
    expect(m.seen('break')).toBeGreaterThanOrEqual(0.55);
    expect(m.mean('peal')).toBeGreaterThanOrEqual(0.9); // 1.2
    expect(m.mean('echo')).toBeGreaterThanOrEqual(0.5); // 0.67 (0.45 before the release)
    for (const k of ['peal', 'echo', 'chains']) expect(m.mean(k)).toBeLessThanOrEqual(4);
    for (const [k, min] of [['toll', 1], ['knell', 1], ['pendulum', 1]] as const) expect(m.mean(k)).toBeGreaterThanOrEqual(min);
    expect(m.median, 'seconds from the end of his entrance').toBeLessThanOrEqual(36);
  });

  for (const d of ['easy', 'hard'] as const)
    it(`Lich, ${d}: soulfire and grasp are about half of the attacks, each in almost every fight`, { timeout: 120_000 }, () => {
      const m = measure('lich', d);
      expect(m.share('soulfire', 'grasp')).toBeGreaterThan(0.42);
      expect(m.share('soulfire', 'grasp')).toBeLessThan(0.58);
      for (const k of ['soulfire', 'grasp']) {
        expect(m.mean(k)).toBeGreaterThanOrEqual(2);
        expect(m.mean(k)).toBeLessThanOrEqual(4);
        expect(m.seen(k)).toBeGreaterThanOrEqual(0.85);
      }
      for (const k of ['fan', 'wraiths', 'triple']) expect(m.mean(k)).toBeGreaterThanOrEqual(1);
    });
});
