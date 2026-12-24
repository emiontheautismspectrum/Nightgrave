/**
 * The look of PRODUCTION, frozen: the REAL GameScene runs on tests/fake_phaser.ts with the switches of the build and no
 * preview; every tick its display list and its object count are hashed (tests/look_tools.ts `lookOf`) and compared with
 * tests/fixtures/look_production.json. A change that is MEANT to change the production look records it again:
 *   RECORD_LOOK=1 npx vitest run tests/fx_v2_look.test.ts tests/marker_look.test.ts
 * (Once more within 0.11.0, the fights only: src/render/overBoss.ts lifts what a boss body would hide. Nothing but the
 * order differs: tests/over_boss.test.ts.)
 * Recorded again for 0.11.0, which turned on everything built dark; that nothing else changed is
 * tests/dark_look.test.ts: with every switch off the scene still draws the fixture recorded before all of it.
 */
import { expect, it, vi } from 'vitest';
import { dailySeed } from '../src/daily';
import { fakeBrowser } from './fake_phaser';
import { lookFixture, lookOf, startScene, type LookCase } from './look_tools';

vi.mock('phaser', async () => ({ default: (await import('./fake_phaser')).Phaser }));
fakeBrowser();

/** (the boss of a run comes from its seed: these days bring the four of them first) */
const FIRST = { eye: '2026-11-03', lich: '2026-11-05', thorn: '2026-11-04', toller: '2026-11-07' } as const;
const fight = (boss: keyof typeof FIRST, hero: LookCase['hero']): LookCase => ({ seed: dailySeed(FIRST[boss]), hero, startWave: 3, ticks: 1500 });
const CASES: Record<string, LookCase> = {
  knight: { seed: dailySeed('2026-11-02'), hero: 'knight', ticks: 1800 },
  wisp: { seed: dailySeed('2026-11-02'), hero: 'wisp', ticks: 1800 },
  mage: { seed: dailySeed('2026-11-02'), hero: 'mage', ticks: 1800 },
  monk: { seed: dailySeed('2026-11-02'), hero: 'monk', ticks: 1800 },
  // a run that ends by itself: the death, the panel, the tweens after it
  death: { seed: 77, hero: 'knight', idle: true, ticks: 1500 },
  eye: fight('eye', 'wisp'),
  lich: fight('lich', 'knight'),
  thorn: fight('thorn', 'mage'),
  toller: fight('toller', 'monk'),
  low: { seed: dailySeed('2026-11-02'), hero: 'knight', ticks: 900, settings: { effects: 'low' } },
  reduced: { seed: dailySeed('2026-11-02'), hero: 'wisp', ticks: 900, settings: { reducedFlashes: true, shake: false } },
};

const golden = lookFixture('look_production.json', true);
for (const [name, c] of Object.entries(CASES))
  it(`production look: ${name}`, async () => golden.check(name, await lookOf(c)));

it('the fights of the fixture are those of the four bosses', async () => {
  for (const [boss, date] of Object.entries(FIRST)) {
    const { scene, tick } = await startScene({ seed: dailySeed(date), hero: 'knight', startWave: 3 });
    for (let i = 0; i < 120; i++) tick();
    expect(scene.sim.state.boss?.kind).toBe(boss);
  }
});
