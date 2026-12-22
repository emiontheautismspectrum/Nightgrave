/**
 * How often the new boss moves REALLY start (FEATURES.bossMoves, stage U3c; docs/FEATURES.md): a small guard on the
 * measured shares, with the same report (tools/bot/moves_report.ts: 200 seeds per hero) as the source of the numbers.
 * Here 60 seeds per hero, the skilled bot, revived on a death: the bounds sit under
 * the measured numbers by the sampling noise. They are regression floors: the Toller's share (40%) and echo (1 per
 * fight) targets are missed on purpose, the fight length is the gate.
 */
import { describe, expect, it } from 'vitest';
import { withFeatures } from '../src/data/features';
import type { Difficulty } from '../src/data/tuning';
import { Sim } from '../src/sim/sim';
import { SkilledBot } from './skilled';

const ALL = withFeatures('bosses', 'bossOrder', 'bossMotion', 'bossMoves');
const N = 60;

function measure(kind: 'toller' | 'lich', d: Difficulty) {
  const sum: Record<string, number> = {};
  const seen: Record<string, number> = {};
  let total = 0;
  for (const hero of ['knight', 'wisp'] as const)
    for (let seed = 1; seed <= N; seed++) {
      const sim = new Sim(seed * 7919, d, { hero, features: ALL, startWave: 3, firstBoss: kind });
      const bot = new SkilledBot(seed);
      const f = new Set<string>();
      let chain = '';
      while (sim.state.bossesDefeated === 0 && sim.state.tick < 60 * 120) {
        sim.state.alive = true;
        sim.step(bot.input(sim));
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
      for (const k of f) seen[k] = (seen[k] ?? 0) + 1;
    }
  return { mean: (k: string): number => (sum[k] ?? 0) / (2 * N), seen: (k: string): number => (seen[k] ?? 0) / (2 * N), share: (...ks: string[]): number => ks.reduce((a, k) => a + (sum[k] ?? 0), 0) / total };
}

describe('the new moves are really seen (first encounter, every U3b block on)', () => {
  it('Toller, Hard: about two chains per fight, both variants, a peal in most fights, an echo in some; no attack crowds the others out', { timeout: 120_000 }, () => {
    const m = measure('toller', 'hard');
    expect(m.share('peal', 'echo', 'chains')).toBeGreaterThan(0.2); // 200 seeds: 26% (15% before U3c)
    expect(m.mean('chains')).toBeGreaterThanOrEqual(1.5);
    expect(m.seen('chains')).toBeGreaterThanOrEqual(0.75);
    expect(m.seen('iron')).toBeGreaterThanOrEqual(0.45);
    expect(m.seen('break')).toBeGreaterThanOrEqual(0.45);
    expect(m.mean('peal')).toBeGreaterThanOrEqual(0.8); // 200 seeds: 1.15
    expect(m.mean('echo')).toBeGreaterThanOrEqual(0.25); // 0.45
    for (const k of ['peal', 'echo', 'chains']) expect(m.mean(k)).toBeLessThanOrEqual(4);
    for (const [k, min] of [['toll', 1], ['knell', 1], ['pendulum', 0.75]] as const) expect(m.mean(k)).toBeGreaterThanOrEqual(min); // pendulum 1.3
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
