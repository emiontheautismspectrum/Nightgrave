// The LIGHT_V2 layer in the REAL GameScene (tests/fake_phaser.ts): it lies under everything that matters, obeys every
// setting, follows the scene, and changes nothing but itself. The layer alone (FX_V2 off) unless a test says otherwise;
// with every switch of production on: tests/weak_devices.test.ts.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { withFeatures } from '../src/data/features';
import { dailySeed } from '../src/daily';
import { ARENA_PROPS } from '../src/render/assets';
import { bossLook } from '../src/render/bossArt';
import { LAMPS } from '../src/render/fxView';
import { bakeBeam, bakePool, beam, beamAt, LIGHT, shaftsAt, sway } from '../src/render/lightV2';
import { LightView } from '../src/render/lightView';
import { fakeBrowser, type FakeObject } from './fake_phaser';
import { describeObject, startScene, type LookRun, type Scene } from './look_tools';

vi.mock('phaser', async () => ({ default: (await import('./fake_phaser')).Phaser }));
beforeEach(() => fakeBrowser());

const SEED = dailySeed('2026-11-02');
const base: LookRun = { seed: SEED, hero: 'knight', preview: { features: withFeatures(), light: true, fx: false } };
const toller: LookRun = { seed: dailySeed('2026-11-25'), hero: 'knight', startWave: 3, preview: { features: withFeatures('bosses', 'bossOrder', 'bossMotion', 'bossMoves'), firstBoss: 'toller', light: true, fx: false } };
type View = { sheen: FakeObject; beams: FakeObject[]; lamps: FakeObject[]; hero: FakeObject; boss: FakeObject; dust: FakeObject; stats(): { motes: number } };
const layer = (s: Scene): View => (s as unknown as { light2: View }).light2;
const mine = (s: Scene): Set<FakeObject> => {
  const v = layer(s);
  return new Set([v.sheen, ...v.beams, ...v.lamps, v.hero, v.boss, v.dust]);
};

it('it is there in production, and is not there without the switch', async () => {
  expect(layer((await startScene({ seed: SEED, hero: 'knight' })).scene)).not.toBeNull();
  expect(layer((await startScene({ ...base, preview: { features: withFeatures(), light: false } })).scene)).toBeNull();
});

it('everything else in the scene is drawn exactly as without it, through a run, a death and a restart', async () => {
  const [a, b] = [await startScene({ ...base, idle: true, preview: { ...base.preview!, light: false } }), await startScene({ ...base, idle: true })];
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

it('all of it lies under every telegraph, threat, prop and hero, whatever happens', async () => {
  const run = await startScene(toller);
  const own = mine(run.scene);
  for (let i = 0; i < 700 && run.scene.sim.state.alive; i++) {
    run.tick();
    const L = run.scene.drawList();
    const top = Math.max(...L.map((o, n) => (own.has(o) ? n : -1)));
    expect(top).toBeGreaterThan(0);
    for (const o of own) expect(o.depth).toBeLessThan(3);
    for (const o of L.slice(0, top)) expect(/^(orb|blade|rune_glow|wraith|briar|blood_sigil|chain|knight|portal|toller)/.test(o.frame), o.frame).toBe(false);
  }
});

it('every light lies where the pure half (and so the readability tool) says, as strong and as large', async () => {
  for (const fx of [false, true]) {
    const run = await startScene({ ...toller, preview: { ...toller.preview!, fx } });
    const v = layer(run.scene);
    const dim = fx ? LIGHT.withFx : 1;
    let places = 0;
    for (let i = 0; i < 700 && run.scene.sim.state.alive; i++) {
      const st = run.tick();
      const { sheen: S, lamp: L, hero: H, boss: B } = LIGHT;
      expect([v.sheen.tex, v.sheen.x, v.sheen.y, v.sheen.drawn, v.sheen.originX, v.sheen.originY]).toEqual(['light_v2_moon', S.x, S.y, [2 * S.rx, 2 * S.ry], 0.5, 0.5]);
      expect(v.sheen.alpha).toBeCloseTo(S.k * dim, 9);
      LIGHT.beams.forEach((b, n) => {
        const o = v.beams[n]!;
        expect([o.tex, o.drawn, o.originX, o.originY]).toEqual(['light_v2_beam', [2 * b.half, b.len], 0.5, 0]);
        expect(o.alpha).toBeCloseTo(b.k * dim, 9);
        // a point of the texture (u across, v along) lands in the world where beamAt expects it
        for (const [u, w] of [[0, 0.5], [0.6, 0.3], [-0.4, 0.7]] as const) {
          const [lx, ly] = [u * b.half, w * b.len];
          const [c, s] = [Math.cos(o.rotation), Math.sin(o.rotation)];
          expect(beamAt(n, o.x + lx * c - ly * s, o.y + lx * s + ly * c, sway(n, st.tick))).toBeCloseTo(beam(u, w) * b.k, 9);
        }
      });
      const lamps = ARENA_PROPS.props.filter((p) => LAMPS[p.sprite] !== undefined).map((p) => [Math.round(p.x + p.w / 2), p.baseY + LAMPS[p.sprite]!]);
      expect(lamps.length).toBeGreaterThan(2);
      expect(v.lamps.map((o) => [o.x, o.y])).toEqual(lamps);
      const fx2 = (run.scene as unknown as { fx2: { lampLevel(i: number): number } | null }).fx2;
      v.lamps.forEach((o, i) => {
        expect([o.tex, o.drawn]).toEqual(['light_v2_warm', [2 * L.rx, 2 * L.ry]]);
        expect(o.alpha).toBeCloseTo(L.k * dim * (fx2 ? fx2.lampLevel(i) : 1), 9); // (the lamps die for a boss: the effects layer)
      });
      expect([v.hero.tex, v.hero.x, v.hero.y, v.hero.drawn]).toEqual(['light_v2_warm', Math.round(st.hero.x), Math.round(st.hero.y) + 2, [2 * H.r, 2 * H.r]]);
      expect(v.hero.alpha).toBeGreaterThanOrEqual(H.k * dim - 1e-9);
      expect(v.hero.alpha).toBeLessThanOrEqual((H.k + H.parry) * dim + 1e-9);
      if (!v.boss.visible) continue;
      expect(v.boss.tex).toBe('light_v2_moon');
      expect(v.boss.alpha).toBeLessThanOrEqual(B.k * dim + 1e-9);
      expect(v.boss.drawn![0]).toBeLessThanOrEqual(2 * B.rx);
      const b = st.boss;
      if (b && v.boss.alpha > B.k * dim * 0.99) {
        // at full strength it lies under his feet
        places++;
        expect([v.boss.x, v.boss.y]).toEqual([Math.round(b.x), Math.round(b.y) + bossLook(b.kind).box[3] - 6]);
      }
    }
    expect(places).toBeGreaterThan(30);
  }
});

it('the boss light never jumps, never leads the body and never starts at full strength (teleports, death, a new run)', async () => {
  for (const kind of ['toller', 'lich'] as const) {
    const run = await startScene({ ...toller, seed: dailySeed(kind === 'lich' ? '2026-11-17' : '2026-11-25'), preview: { ...toller.preview!, firstBoss: kind } });
    const v = layer(run.scene);
    const body = (run.scene as unknown as { bossView: { body: FakeObject } }).bossView.body;
    let [last, x, y, moved, lit] = [0, 0, 0, 0, 0];
    let shown = false;
    for (let i = 0; i < 1100 && run.scene.sim.state.alive; i++) {
      const st = run.tick();
      if (body.visible) shown = true;
      const a = v.boss.visible ? v.boss.alpha : 0;
      if (a > 0) {
        lit++;
        expect(shown, 'light before the body').toBe(true);
        if (last > 0 && Math.hypot(v.boss.x - x, v.boss.y - y) > 12) expect.fail(`it jumped at tick ${st.tick}`);
        if (last === 0 && lit > 1 && Math.hypot(v.boss.x - x, v.boss.y - y) > 12) moved++;
        [x, y] = [v.boss.x, v.boss.y];
      }
      if (a > last) expect(body.visible, `it comes up without a body at tick ${st.tick}`).toBe(true);
      expect(Math.abs(a - last), `tick ${st.tick}`).toBeLessThan(LIGHT.boss.k * (2.5 / LIGHT.boss.ticks));
      last = a;
    }
    expect(lit).toBeGreaterThan(100);
    expect(moved, `${kind} teleported`).toBeGreaterThan(0);
  }
});

it('the hero light answers a parry by a little', async () => {
  const run = await startScene(base);
  const alphas = new Set<number>();
  for (let i = 0; i < 600 && run.scene.sim.state.alive; i++) {
    run.tick();
    alphas.add(layer(run.scene).hero.alpha);
  }
  expect(alphas.size).toBeGreaterThan(3);
});

it('dust stays in the beams, away from threats, and is gone after a restart', async () => {
  const run = await startScene(base);
  const v = layer(run.scene);
  const specks = (): number[][] => v.dust.cmds.filter((c) => c[0] === 'fillRect').map((c) => c.map(Number));
  let seen = 0;
  for (let i = 0; i < 900 && run.scene.sim.state.alive; i++) {
    const st = run.tick();
    for (const [, x, y] of specks()) {
      seen++;
      expect(shaftsAt(x!, y!)).toBeGreaterThan(0);
      for (const p of st.projectiles) expect(Math.hypot(p.x - x!, p.y - y!), `next to ${p.kind}`).toBeGreaterThan(4);
    }
  }
  expect(seen).toBeGreaterThan(500);
  expect(v.stats().motes).toBeGreaterThan(5);
  (run.scene as unknown as { newRun(): void }).newRun();
  run.tick();
  expect(run.scene.sim.state.tick).toBeLessThan(5);
  expect(v.stats().motes).toBeLessThanOrEqual(1);
});

it('the textures hold the right light and are the only smooth ones', () => {
  (globalThis as unknown as { ImageData: unknown }).ImageData = class { constructor(readonly data: Uint8ClampedArray, readonly width: number, readonly height: number) {} };
  const made: Record<string, { px?: Uint8ClampedArray; filter?: number }> = {};
  const chain: object = new Proxy({}, { get: () => () => chain });
  const scene = {
    add: { image: () => chain, graphics: () => chain },
    textures: { exists: () => false, createCanvas: (k: string) => { const t: (typeof made)[string] = (made[k] = {}); return { context: { putImageData: (d: { data: Uint8ClampedArray }) => void (t.px = d.data) }, refresh: () => {}, setFilter: (f: number) => void (t.filter = f) }; } },
  };
  new LightView(scene as never, { controls: () => ({ low: false, flashes: false, motion: false }), boss: {} as never, fx: () => null });
  expect(made).toEqual({
    light_v2_moon: { px: bakePool(128, LIGHT.moon), filter: 0 },
    light_v2_warm: { px: bakePool(128, LIGHT.warm), filter: 0 },
    light_v2_beam: { px: bakeBeam(64, 256), filter: 0 },
  });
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
    const low = await startScene({ ...base, preview: { features: withFeatures(), fx: true, light: false } });
    for (let i = 0; i < 20; i++) low.tick();
    expect(low.scene.drawList().filter((o) => /^fx_(light|glow_hero)/.test(o.frame)).length).toBeGreaterThan(1);
  });
});
