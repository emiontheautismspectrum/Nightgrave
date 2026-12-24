// FX_V2: the situations the adversarial review found (a death in the middle of a move, a threat beside a pickup, the hero
// at the wall during a peal, a control switched in mid-run, violet without a threat).
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { withFeatures } from '../src/data/features';
import { dailySeed } from '../src/daily';
import { FX_COL, FX_DEPTH } from '../src/render/fxV2';
import type { ForceAttack } from '../src/sim/boss';
import type { Projectile, SimState } from '../src/sim/state';
import { save } from '../src/storage';
import { fakeBrowser, type FakeObject } from './fake_phaser';
import { startScene, type LookRun, type Scene } from './look_tools';

vi.mock('phaser', async () => ({ default: (await import('./fake_phaser')).Phaser }));
beforeAll(() => fakeBrowser());

const flagged = withFeatures('bosses', 'bossOrder', 'bossMotion', 'bossMoves');
const normal: LookRun = { seed: dailySeed('2026-11-02'), hero: 'knight', preview: { features: withFeatures(), fx: true, light: false } };
const fight = (force: Omit<ForceAttack, 'pattern'> & { pattern?: ForceAttack['pattern'] }, date = '2026-11-25'): LookRun => ({
  seed: dailySeed(date), hero: 'knight', startWave: 3,
  preview: { features: flagged, firstBoss: force.boss, ...(force.pattern ? { forceAttack: force as ForceAttack } : {}), fx: true, light: false },
});

const projectile = (st: SimState, o: Partial<Projectile>): Projectile => ({
  id: 90000 + st.tick, kind: 'orb_small', x: 0, y: 0, vx: 0, vy: 0, radius: 4, parryable: true, born: st.tick - 60, speed: 0, homing: 0, turnC: 1, turnS: 0,
  expires: -1, fadeEnd: -1, boss: 0, armor: 0, crackedBy: -1, safeUntil: -1, ...o,
});
// (two things are no effects and stay under every control: the Knight's magic shield, which is his parry zone, tests/knight_shield.test.ts,
// and the small glow under every threat, tests/threat_rim.test.ts)
const layer = (s: Scene): FakeObject[] => s.drawList().filter((o) => (o.depth >= 2 && o.depth < 3 && o.depth !== FX_DEPTH.shield && o.depth !== FX_DEPTH.rim) || Math.abs(o.depth - 996.9) < 1e-3);
const cmds = (s: Scene): readonly (readonly unknown[])[] => layer(s).filter((o) => o.type === 'Graphics').flatMap((o) => o.cmds as unknown[][]);
const rects = (s: Scene): number => cmds(s).filter((c) => c[0] === 'fillRect').length;

/** Play until `when`, then put a blade on the hero every tick until he dies. */
async function dieWhen(r: LookRun, when: (st: SimState) => boolean): Promise<{ scene: Scene; tick: () => SimState }> {
  const run = await startScene(r);
  const st = (): SimState => run.scene.sim.state;
  for (let i = 0; i < 4000 && !when(st()); i++) run.tick();
  expect(when(st()), 'the moment came').toBe(true);
  for (let i = 0; i < 60 && st().alive; i++) {
    st().projectiles.push(projectile(st(), { kind: 'blade', parryable: false, radius: 5, x: st().hero.x, y: st().hero.y, id: 91000 + i }));
    run.tick();
  }
  expect(st().alive).toBe(false);
  st().projectiles.length = 0; // (the keep-out round them would hide what is looked for)
  return run;
}

describe('a death in the middle of something', () => {
  it('in a dash: the streak goes out', async () => {
    const run = await dieWhen(normal, (st) => st.hero.dashStart >= 0 && st.tick - st.hero.dashStart === 2);
    for (let i = 0; i < 400; i++) run.tick();
    expect(rects(run.scene)).toBe(0);
  });

  for (const [name, f, date] of [['soulfire', { boss: 'lich', pattern: 'soulfire' }, '2026-11-17'], ['a sinking Thorn Mother', { boss: 'thorn', pattern: undefined }, '2026-11-04']] as const)
    for (const parity of [0, 1])
      it(`in ${name} (${parity ? 'odd' : 'even'} tick): nothing is emitted any more`, async () => {
        const busy = (st: SimState): boolean => {
          const a = st.boss?.attack;
          return !!a && st.tick % 2 === parity && (f.pattern === 'soulfire' ? a.pattern === 'soulfire' && st.tick > a.windStart + 6 : a.tpIn > a.tpOut && st.tick > a.tpOut + 2 && st.tick < a.windStart - 8);
        };
        const run = await dieWhen(fight(f, date), busy);
        for (let i = 0; i < 400; i++) run.tick();
        expect(rects(run.scene)).toBe(0);
      });
});

describe('threats and the raised things', () => {
  it('the pickup glow yields to any threat beside the pickup, also next to a caster and over a sigil', async () => {
    const run = await startScene(normal);
    while (!run.scene.sim.state.pickup) run.tick();
    const st = run.scene.sim.state;
    const pk = st.pickup!;
    const glow = (): boolean => run.scene.drawList().some((o) => /^fx_glow_(teal|gold)/.test(o.frame));
    // (alone on the floor)
    st.projectiles.length = st.casters.length = st.sigils.length = 0;
    st.hero.x = pk.x > 240 ? 80 : 400;
    run.tick();
    expect(glow()).toBe(true);
    for (const [dx, dy] of [[0, -8], [14, 0], [-10, 12]] as const) {
      st.projectiles.push(projectile(st, { x: pk.x + dx, y: pk.y + dy }));
      run.tick();
      expect(glow(), `orb at ${dx},${dy}`).toBe(false);
      st.projectiles.length = 0;
    }
    st.sigils.push({ id: 95000, x: pk.x - 11, y: pk.y + 19, r: 16, start: st.tick - 40, fill: st.tick - 2, end: st.tick + 60, gone: st.tick + 80 });
    run.tick();
    expect(glow(), 'a blood sigil under it').toBe(false);
  });

  it('a hero raised beside a pickup keeps his order with the projectiles round him', async () => {
    const run = await startScene({ ...normal, idle: true });
    while (!run.scene.sim.state.pickup && run.scene.sim.state.alive) {
      run.scene.sim.state.projectiles.length = 0;
      run.tick();
    }
    const st = run.scene.sim.state;
    const pk = st.pickup!;
    st.projectiles.length = st.casters.length = 0;
    st.hero.x = pk.x;
    st.hero.y = pk.y + 22;
    const orb = projectile(st, { x: pk.x + 14, y: pk.y + 34 });
    st.projectiles.push(orb);
    for (let i = 0; i < 12; i++) run.tick(); // (it fades in)
    const L = run.scene.drawList();
    const hero = L.find((o) => /^knight_/.test(o.frame) && o.depth > 9)!;
    const drawn = L.find((o) => /^orb_small/.test(o.frame) && o.x === Math.round(orb.x))!;
    expect(hero.depth).toBeGreaterThan(997);
    expect(drawn.depth).toBeGreaterThan(hero.depth);
  });

  it('the peal frame leaves the hero at the wall free', async () => {
    const run = await startScene(fight({ boss: 'toller', pattern: 'peal' }));
    let seen = 0;
    for (let i = 0; i < 2200 && run.scene.sim.state.alive; i++) {
      const st = run.tick();
      const h = st.hero;
      if (st.events.some((e) => e.type === 'boss_ring')) {
        h.x = 53; // (drawn there from the next frame on)
        continue;
      }
      const top = run.scene.drawList().find((o) => o.type === 'Graphics' && Math.abs(o.depth - 996.9) < 1e-3);
      const px = (top?.cmds ?? []).filter((c) => c[0] === 'fillRect').map((c) => c.map(Number));
      if (px.length > 100) seen++;
      for (const [, x, y] of px) expect(Math.abs(x! - h.x) < 8 && Math.abs(y! - (h.y - 4)) < 8, `pixel ${x},${y} on the hero ${h.x},${h.y}`).toBe(false);
    }
    expect(seen).toBeGreaterThan(10);
  });
});

it('violet is drawn only while something violet threatens (all chain ends, soulfire)', async () => {
  let ends = 0;
  let violet = 0;
  for (const [f, date] of [[{ boss: 'toller', pattern: 'chains', chain: 'break' }, '2026-11-10'], [{ boss: 'toller', pattern: 'chains', chain: 'break' }, '2026-11-07'], [{ boss: 'lich', pattern: 'soulfire' }, '2026-11-17']] as const) {
    const run = await startScene(fight(f, date));
    let fire = -1000;
    for (let i = 0; i < 2200 && run.scene.sim.state.alive; i++) {
      const st = run.tick();
      if (st.events.some((e) => e.type === 'chain_free')) ends++;
      if (st.boss?.attack?.pattern === 'soulfire') fire = st.tick;
      const v = cmds(run.scene).some((c) => c[0] === 'fillStyle' && (c[1] === FX_COL.violet || c[1] === FX_COL.violetDark));
      if (!v) continue;
      violet++;
      expect(!!st.chain || st.tick - fire < 30, `tick ${st.tick} of ${date}`).toBe(true);
    }
  }
  expect(ends).toBeGreaterThan(0);
  expect(violet).toBeGreaterThan(10);
});

it('a control switched in the middle of a run stops what is under way', async () => {
  const run = await startScene(normal);
  while (!run.scene.sim.state.events.some((e) => e.type === 'parry_hit')) run.tick();
  run.tick();
  expect(rects(run.scene)).toBeGreaterThan(50);
  save().settings.effects = 'low';
  run.tick();
  expect(rects(run.scene)).toBe(0);
  save().settings.effects = 'high';
});

it('one shockwave per pulse, however many ticks its kills are spread over', async () => {
  const run = await startScene(normal);
  const fx = (run.scene as unknown as { fx2: { ring(...a: number[]): void } }).fx2;
  const waves = new Map<number, number>();
  const ring = fx.ring.bind(fx);
  fx.ring = (...a) => {
    if (a[2] === 9 && a[3] === 20) {
      const p = run.scene.sim.state.hero.parryStart;
      waves.set(p, (waves.get(p) ?? 0) + 1);
    }
    ring(...a);
  };
  for (let i = 0; i < 1500 && run.scene.sim.state.alive; i++) run.tick();
  expect(waves.size).toBeGreaterThan(10);
  expect(Math.max(...waves.values())).toBe(1);
});
