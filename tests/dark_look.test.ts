/**
 * The flag-off look still works. With every switch of 0.11.0 turned back off (the feature blocks, FX_V2, LIGHT_V2, and
 * OVER_BOSS, which lifts what a boss body would hide; mocked in this file only) the REAL GameScene draws, tick by tick, exactly what the game drew BEFORE any of it was built:
 * tests/fixtures/look_dark.json and look_dark_phone.json were recorded with the code of `main` before stage U5 and are
 * never recorded again. So whatever is different in the look of production comes from a switch; what each of them changes
 * is tests/release_look.test.ts.
 * The one exception: the two runs that meet the Lich (`lich`; on the phone `wisp`) were recorded again when the first Lich's
 * sprites left the atlas (0.11.0). Compared object by object with 0.10.0, all 2400 frames differ in his body and in the alpha
 * of the props he stands behind, and in nothing else.
 */
import { describe, expect, it, vi } from 'vitest';
import { dailySeed } from '../src/daily';
import { FEATURES, withFeatures } from '../src/data/features';
import { FX_V2 } from '../src/render/fxV2';
import { LIGHT_V2 } from '../src/render/lightV2';
import { tuningHash } from '../src/sim/replay';
import { portraitGameSize, setScreen } from '../src/web/screen';
import { fakeBrowser } from './fake_phaser';
import { lookFixture, lookOf, phoneLookOf, startScene, type LookCase } from './look_tools';
import { ALL_DARK } from './pins';

vi.mock('phaser', async () => ({ default: (await import('./fake_phaser')).Phaser }));
vi.mock('../src/data/features', async (real) => {
  const m = await real<typeof import('../src/data/features')>();
  return { ...m, FEATURES: m.withFeatures() };
});
vi.mock('../src/render/fxV2', async (real) => ({ ...(await real<object>()), FX_V2: false }));
vi.mock('../src/render/overBoss', async (real) => ({ ...(await real<object>()), OVER_BOSS: false }));
vi.mock('../src/render/lightV2', async (real) => ({ ...(await real<object>()), LIGHT_V2: false }));
fakeBrowser();

it('every switch is off here: no layer, no new dash, the fingerprint of 0.10.0', async () => {
  expect([FX_V2, LIGHT_V2]).toEqual([false, false]);
  expect(tuningHash(FEATURES)).toBe(ALL_DARK.fingerprint);
  const { scene } = await startScene({ seed: 1, hero: 'knight' });
  expect(scene).toMatchObject({ fx2: null, light2: null, dashFx: null });
  expect(tuningHash(scene.sim.features)).toBe(ALL_DARK.fingerprint);
});

describe('the full view', () => {
  const CASES: Record<string, LookCase> = {
    knight: { seed: dailySeed('2026-11-02'), hero: 'knight', ticks: 1800 },
    wisp: { seed: dailySeed('2026-11-02'), hero: 'wisp', ticks: 1800 },
    // a run that ends by itself: the death, the panel, the tweens after it
    death: { seed: 77, hero: 'knight', idle: true, ticks: 1500 },
    // the bosses of 0.10.0 (the Eye on wave 4, the Lich on wave 8)
    eye: { seed: dailySeed('2026-11-03'), hero: 'wisp', startWave: 3, ticks: 1900 },
    lich: { seed: 9, hero: 'knight', startWave: 7, ticks: 1200 },
    low: { seed: dailySeed('2026-11-02'), hero: 'knight', ticks: 900, settings: { effects: 'low' } },
    reduced: { seed: dailySeed('2026-11-02'), hero: 'wisp', ticks: 900, settings: { reducedFlashes: true, shake: false } },
  };
  const golden = lookFixture('look_dark.json', false);
  for (const [name, c] of Object.entries(CASES)) it(name, async () => golden.check(name, await lookOf(c)));
});

describe('a phone in portrait', () => {
  const flagged = withFeatures('bosses', 'bossOrder', 'bossMotion', 'bossMoves', 'knot', 'briar');
  const CASES: Record<string, LookCase> = {
    knight: { seed: dailySeed('2026-11-02'), hero: 'knight', ticks: 1500 },
    wisp: { seed: 11, hero: 'wisp', startWave: 6, ticks: 1200 },
    eye: { seed: dailySeed('2026-11-03'), hero: 'wisp', startWave: 3, ticks: 1200 },
    reduced: { seed: dailySeed('2026-11-02'), hero: 'knight', ticks: 600, settings: { reducedFlashes: true, effects: 'low' } },
    // the new rules without the effects: red walls and bone gaps, still the old markers
    thorn: { seed: dailySeed('2026-11-04'), hero: 'knight', startWave: 3, ticks: 900, preview: { features: flagged, firstBoss: 'thorn' } },
  };
  const golden = lookFixture('look_dark_phone.json', false);
  for (const [name, c] of Object.entries(CASES))
    it(name, async () => {
      Object.assign(globalThis.window, { innerWidth: 390, innerHeight: 844, devicePixelRatio: 3 });
      setScreen({ cssPerPx: 4 / 3, phone: true, portrait: true, portraitSize: portraitGameSize(390, 844, 3), safe: { t: 0, b: 0, l: 0, r: 0 } });
      // the old markers: a dark disc under every triangle
      const got = await phoneLookOf(c, (o) => o.cmds.filter((m) => m[0] === 'fillCircle').length);
      expect(got.marks).toBeGreaterThan(50); // the run really had markers on the screen
      golden.check(name, got);
    });
});
