// The LIGHT_V2 layer in the REAL GameScene (tests/fake_phaser.ts): it lies under everything that matters, obeys every
// setting, follows the scene, and changes nothing but itself.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { withFeatures } from '../src/data/features';
import { dailySeed } from '../src/daily';
import { LIGHT } from '../src/render/lightV2';
import { fakeBrowser, type FakeObject } from './fake_phaser';
import { describeObject, startScene, type LookRun, type Scene } from './look_tools';

vi.mock('phaser', async () => ({ default: (await import('./fake_phaser')).Phaser }));
beforeEach(() => fakeBrowser());

const SEED = dailySeed('2026-11-02');
const base: LookRun = { seed: SEED, hero: 'knight', preview: { features: withFeatures(), light: true } };
const toller: LookRun = { seed: dailySeed('2026-11-25'), hero: 'knight', startWave: 3, preview: { features: withFeatures('bosses', 'bossOrder', 'bossMotion', 'bossMoves'), firstBoss: 'toller', light: true } };
type View = { sheen: FakeObject; beams: FakeObject[]; lamps: FakeObject[]; hero: FakeObject; boss: FakeObject; dust: FakeObject; lit: { img: FakeObject; of: FakeObject }[]; stats(): { motes: number } };
const layer = (s: Scene): View => (s as unknown as { light2: View }).light2;
const mine = (s: Scene): Set<FakeObject> => {
  const v = layer(s);
  return new Set([v.sheen, ...v.beams, ...v.lamps, v.hero, v.boss, v.dust, ...v.lit.map((q) => q.img)]);
};

it('without ?light=1 the layer does not exist', async () => {
  const { scene } = await startScene({ ...base, preview: { features: withFeatures() } });
  expect(layer(scene)).toBeNull();
});

it('everything else in the scene is drawn exactly as without it, through a run, a death and a restart', async () => {
  const [a, b] = [await startScene({ ...base, idle: true, preview: { features: withFeatures() } }), await startScene({ ...base, idle: true })];
  const own = mine(b.scene);
  let died = 0;
  for (let i = 0; i < 1500 && died < 60; i++) {
    if (!a.tick().alive) died++;
    b.tick();
    expect(b.scene.drawList().filter((o) => !own.has(o)).map(describeObject)).toEqual(a.scene.drawList().map(describeObject));
  }
  expect(died).toBe(60);
  expect(layer(b.scene).hero.visible).toBe(false); // no hero, no light round him
});

it('floor light lies under every telegraph and threat; the light of a prop is drawn right after the prop', async () => {
  const run = await startScene(toller);
  const v = layer(run.scene);
  for (const o of [v.sheen, ...v.beams, ...v.lamps, v.hero, v.boss, v.dust]) expect(o.depth).toBeLessThan(3);
  expect(v.lit.length).toBeGreaterThan(5);
  for (let i = 0; i < 700 && run.scene.sim.state.alive; i++) {
    run.tick();
    if (i % 50) continue;
    const L = run.scene.children.list;
    for (const q of v.lit) {
      expect(q.img.depth).toBe(q.of.depth);
      expect(L.indexOf(q.img)).toBe(L.indexOf(q.of) + 1);
      expect([q.img.x, q.img.y, q.img.frame, q.img.flipX]).toEqual([q.of.x, q.of.y, q.of.frame, q.of.flipX]);
      if (q.of.alpha < 0.9) expect(q.img.visible && q.img.alpha > 0).toBe(false); // it hides something: no light on it
    }
  }
});

it('the hero light follows him and answers a parry by a little; the boss light grows in the intro and is never ahead of the body', async () => {
  const run = await startScene(toller);
  const v = layer(run.scene);
  const [alphas, sizes] = [new Set<number>(), new Set<number>()];
  let seen = 0;
  for (let i = 0; i < 1000 && run.scene.sim.state.alive; i++) {
    const st = run.tick();
    expect([v.hero.x, v.hero.y]).toEqual([Math.round(st.hero.x), Math.round(st.hero.y) + 2]);
    alphas.add(v.hero.alpha);
    expect(v.hero.alpha).toBeLessThanOrEqual(LIGHT.hero.k + LIGHT.hero.parry + 1e-9);
    const body = (run.scene as unknown as { bossView: { body: FakeObject } }).bossView.body;
    if (v.boss.visible) {
      seen++;
      expect(body.visible).toBe(true);
      expect(v.boss.alpha).toBeLessThanOrEqual(LIGHT.boss.k * body.alpha + 1e-9);
      sizes.add(v.boss.drawn![0]);
    }
  }
  expect(alphas.size).toBeGreaterThan(3);
  expect(sizes.size).toBeGreaterThan(3);
  expect(seen).toBeGreaterThan(100);
});

describe('settings, in the running scene', () => {
  const CASES = { none: {}, low: { effects: 'low' }, flashes: { reducedFlashes: true }, motion: {} };
  for (const [name, settings] of Object.entries(CASES))
    it(name, async () => {
      fakeBrowser({ reducedMotion: name === 'motion' });
      const run = await startScene({ ...toller, settings });
      const v = layer(run.scene);
      const shown = new Set<FakeObject>();
      const beams = new Set<string>();
      const hero = new Set<number>();
      const boss = new Set<string>();
      let motes = 0;
      for (let i = 0; i < 900 && run.scene.sim.state.alive; i++) {
        run.tick();
        for (const o of mine(run.scene)) if (o.visible && (o !== v.dust || o.cmds.length)) shown.add(o);
        beams.add(v.beams.map((b) => `${b.x} ${b.y}`).join());
        hero.add(v.hero.alpha);
        if (v.boss.visible) boss.add(String(v.boss.drawn));
        motes = Math.max(motes, v.stats().motes);
      }
      if (name === 'low') return void expect([shown.size, motes]).toEqual([0, 0]);
      for (const o of [v.sheen, ...v.beams, ...v.lamps, v.hero, v.boss]) expect(shown.has(o)).toBe(true);
      if (name === 'none') expect([beams.size > 100, hero.size > 3, boss.size > 3, motes > 3 && motes <= LIGHT.motes]).toEqual([true, true, true, true]);
      else expect([beams.size, hero.size, boss.size, motes, shown.has(v.dust)]).toEqual([1, 1, 1, 0, false]);
    });

  it('the automatic drop to low effects takes the layer away', async () => {
    const run = await startScene(base);
    for (let i = 0; i < 30; i++) run.tick();
    expect(layer(run.scene).sheen.visible).toBe(true);
    for (let i = 0; i < 1500 && layer(run.scene).sheen.visible; i++) run.tick(60); // a very slow device
    for (const o of mine(run.scene)) expect(o.visible && (o.type !== 'Graphics' || o.cmds.length > 0)).toBe(false);
  });

  it('with the effects layer: one light per lamp and one at the hero, not two', async () => {
    const run = await startScene({ ...base, preview: { features: withFeatures(), light: true, fx: true } });
    for (let i = 0; i < 200; i++) {
      run.tick();
      expect(run.scene.drawList().filter((o) => /^fx_(light|glow_hero)/.test(o.frame))).toEqual([]);
    }
    const low = await startScene({ ...base, preview: { features: withFeatures(), fx: true } });
    for (let i = 0; i < 20; i++) low.tick();
    expect(low.scene.drawList().filter((o) => /^fx_(light|glow_hero)/.test(o.frame)).length).toBeGreaterThan(1);
  });
});
