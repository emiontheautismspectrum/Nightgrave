/**
 * maxPossibleScore (the server's plausibility bound) with the new heroes (FEATURES.newHeroes): the ward term, the per-hero
 * parry and dash cooldowns, and real bot runs of all four heroes, which must never reach it. With the flag off the bound is
 * the production one (tests/new_heroes.test.ts).
 */
import { describe, expect, it } from 'vitest';
import { withFeatures, type Features, type NewHeroes } from '../src/data/features';
import { heroIds, HEROES } from '../src/data/heroes';
import { TUNING } from '../src/data/tuning';
import { maxPossibleScore } from '../src/shared/maxScore';
import { BTN_PARRY, NEUTRAL_INPUT } from '../src/sim/input';
import { Sim, spawnProjectile } from '../src/sim/sim';
import { botInput } from './bot';
import { SkilledBot } from './skilled';

const NEW = withFeatures('newHeroes');
const ALL = withFeatures('newHeroes', 'patternPack', 'knot', 'briar', 'bosses', 'bossOrder', 'bossMotion', 'bossMoves');
const TOP = TUNING.multiplier.cap * TUNING.pickups.doubleScore.factor;
/** The new-heroes variant with some numbers of the Mage changed (tests only). */
const withMage = (mage: Partial<NewHeroes['mage']>): Features => ({ ...NEW, newHeroes: { ...NEW.newHeroes, mage: { ...NEW.newHeroes.mage, ...mage } } });

describe('maxPossibleScore bounds the new heroes', () => {
  it('real runs of all four heroes stay below it at every second, with and without every other dark block', () => {
    let best = 0;
    for (const f of [NEW, ALL])
      for (const hero of heroIds(f))
        for (let seed = 1; seed <= 6; seed++) {
          const skilled = new SkilledBot(seed, true, seed % 2 === 0);
          for (const play of [(sim: Sim) => skilled.input(sim), (sim: Sim) => botInput(sim)]) {
            const sim = new Sim(seed * 7919, 'hard', { hero, features: f });
            while (sim.state.alive && sim.state.tick < 60 * 150) {
              sim.step(play(sim));
              if (sim.state.tick % 60 === 0) expect(sim.score).toBeLessThanOrEqual(maxPossibleScore(sim.state.tick, f));
            }
            expect(sim.score).toBeLessThanOrEqual(maxPossibleScore(sim.state.tick, f));
            if (sim.state.tick > 600) best = Math.max(best, sim.score / maxPossibleScore(sim.state.tick, f));
          }
        }
    expect(best).toBeGreaterThan(0.02); // the runs were real ones
    expect(best).toBeLessThan(0.5);
  }, 60_000);

  it('one ward kill per successful pulse is part of the bound', () => {
    // a ward worth a fortune shows whether the term is there at all: one pulse, then one shot into the ward
    const rich = withMage({ ability: { kind: 'ward', seconds: 2, radius: 9, killPoints: 5000 } });
    const sim = new Sim(1, 'hard', { hero: 'mage', features: rich, spawner: false });
    const h = sim.state.hero;
    spawnProjectile(sim.state, sim.params, 'orb_small', h.x + 12, h.y, 0, 0);
    sim.step({ ...NEUTRAL_INPUT, buttons: BTN_PARRY });
    for (let i = 0; i < 8; i++) sim.step({ ...NEUTRAL_INPUT }); // the pulse is over
    spawnProjectile(sim.state, sim.params, 'orb_small', h.x + 8, h.y, 0, 0);
    sim.step({ ...NEUTRAL_INPUT });
    expect(sim.score).toBeGreaterThan(5000);
    expect(sim.score).toBeLessThanOrEqual(maxPossibleScore(sim.state.tick, rich));
    // exactly: killPoints x the top multiplier for every pulse the shortest recovery allows, and no less than the trail
    const n = 3600;
    const pulses = Math.ceil(n / Math.round(TUNING.parry.cooldownSeconds * 60));
    const none = withMage({ ability: { kind: 'none' } });
    const trail = HEROES.wisp.ability.kind === 'trail' ? HEROES.wisp.ability.maxKills * HEROES.wisp.ability.killPoints * TOP * (Math.floor(n / 180) + 1) : 0;
    expect(maxPossibleScore(n, rich) - (maxPossibleScore(n, none) - trail)).toBe(5000 * TOP * pulses);
  });

  it('a hero who pulses or dashes sooner than the common cooldown raises it, a slower one never lowers it', () => {
    const n = 3600;
    const base = maxPossibleScore(n, NEW);
    const P = NEW.newHeroes.mage.parry;
    expect(maxPossibleScore(n, withMage({ parry: { ...P, cooldownSeconds: 0.3 } }))).toBeGreaterThan(base);
    expect(maxPossibleScore(n, withMage({ parry: { ...P, cooldownSeconds: 5 } }))).toBe(base);
    const burns = { ability: HEROES.wisp.ability, dashCooldownSeconds: 1 } as const;
    expect(maxPossibleScore(n, withMage(burns))).toBeGreaterThan(maxPossibleScore(n, withMage({ ...burns, dashCooldownSeconds: 3 })));
    expect(maxPossibleScore(n, withMage({ ...burns, dashCooldownSeconds: 9 }))).toBe(maxPossibleScore(n, withMage({ ...burns, dashCooldownSeconds: 3 })));
  });

  it('with the flag on it is never below the production bound', () => {
    for (const t of [0, 1, 600, 3600, 36000]) expect(maxPossibleScore(t, NEW)).toBeGreaterThanOrEqual(maxPossibleScore(t));
  });
});
