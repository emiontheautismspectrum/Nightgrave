/**
 * Stage H0 in the REAL GameScene (tests/fake_phaser.ts), with an atlas that also holds a pretend Mage: 16 x 24, with
 * front and back sets. Proves the wiring no art uses yet: the feet line, the views, frame-true turns, no mirrored front.
 */
import { beforeEach, expect, it, vi } from 'vitest';
import type { FakeObject } from './fake_phaser';
import { withFeatures } from '../src/data/features';
import { TUNING } from '../src/data/tuning';
import { fakeBrowser } from './fake_phaser';
import { startScene, type Scene } from './look_tools';

const MAGE = { idle: 6, run: 8, cast: 4, blink: 3 };
vi.mock('phaser', async () => ({ default: (await import('./fake_phaser')).Phaser }));
vi.mock('../assets/atlas/manifest.json', async (orig) => {
  const m = structuredClone((await orig<{ default: { sprites: Record<string, object> } }>()).default);
  for (const [a, frames] of Object.entries({ idle: 6, run: 8, cast: 4, blink: 3 })) for (const d of ['', '_dn', '_up']) m.sprites[`mage_${a}${d}`] = { w: 16, h: 24, frames, group: 'gameplay' };
  m.sprites.mage_death = { w: 16, h: 24, frames: 8, group: 'gameplay' };
  return { ...m, default: m };
});
vi.mock('../assets/atlas/nightgrave.json', async (orig) => {
  const m = structuredClone((await orig<{ default: { frames: Record<string, object> } }>()).default);
  for (const a of ['idle', 'run', 'cast', 'blink', 'death']) for (const d of ['', '_dn', '_up']) for (let i = 0; i < 8; i++) m.frames[`mage_${a}${d}_${i}`] = { sourceSize: { w: 16, h: 24 } };
  return { ...m, default: m };
});
beforeEach(() => fakeBrowser());

type Input = { cursor: boolean; mx: number; my: number; buttons: number };
type Inner = { hero: FakeObject; cfg: object; pose: string; face: string };
const PARRY = 1;
const DASH = 2;

/** The Mage's look over a sim hero, steered by hand; no threat ever comes near. */
async function mage(hero: 'knight' | 'wisp' = 'wisp', hitbox = false) {
  const run = await startScene({ seed: 5, hero, preview: { features: withFeatures(), skin: 'mage', hitbox } });
  const { InputCollector } = await import('../src/render/input');
  const go = { cursor: false, mx: 0, my: 0, buttons: 0 };
  InputCollector.prototype.sample = () => {
    const i: Input = { ...go };
    go.buttons = 0;
    return i;
  };
  const inner = run.scene as unknown as Inner;
  const tick = (mx: number, my: number, n = 1, buttons = 0): FakeObject => {
    for (let i = 0; i < n; i++) {
      Object.assign(go, { mx, my, buttons: i === 0 ? buttons : 0 });
      run.scene.sim.state.projectiles.length = run.scene.sim.state.casters.length = run.scene.sim.state.telegraphs.length = 0;
      run.tick();
    }
    return inner.hero;
  };
  return { ...run, inner, tick, st: () => run.scene.sim.state };
}
const key = (o: FakeObject): string => o.frame.replace(/_\d+$/, '');

it('stands on the feet line in his own size, and every animation of the atlas is built at the rate of its side set', async () => {
  const m = await mage();
  const o = m.tick(0, 0, 2);
  const h = m.st().hero;
  expect([o.originX, o.originY, o.width, o.height]).toEqual([0.5, 1, 16, 24]);
  expect([o.x, o.y]).toEqual([Math.round(h.x), Math.round(h.y) + 4]);
  const defs = (m.scene as unknown as Scene & { anims: { defs: Map<string, { frames: number; frameRate: number; repeat: number }> } }).anims.defs;
  for (const [a, frames] of Object.entries(MAGE)) for (const d of ['', '_dn', '_up']) expect(defs.get(`mage_${a}${d}`)).toEqual({ ...defs.get(`mage_${a}`)!, frames });
  expect(defs.get('mage_cast')!.repeat).toBe(0);
  expect(defs.get('mage_run_up')!.repeat).toBe(-1);
});

it('walks towards where he goes: front, back, side; standing keeps the view; only the side is mirrored', async () => {
  const m = await mage();
  expect(key(m.tick(0, 100, 3))).toBe('mage_run_dn');
  expect(key(m.tick(0, 0, 3))).toBe('mage_idle_dn');
  expect(key(m.tick(0, -100, 3))).toBe('mage_run_up');
  expect(key(m.tick(-100, 0, 3))).toBe('mage_run');
  expect(m.inner.hero.flipX).toBe(true);
  const o = m.tick(-10, -100, 3); // up and a little left: the sim faces left, the back view is not mirrored
  expect(m.st().hero.facing).toBe(-1);
  expect([key(o), o.flipX]).toEqual(['mage_run_up', false]);
});

it('a turn keeps the frame of a loop', async () => {
  const m = await mage();
  m.tick(100, 0, 4);
  Object.assign(m.inner.hero.anims, { currentFrame: { index: 6 }, accumulator: 40, nextTick: 83 });
  const o = m.tick(0, 100);
  expect(key(o)).toBe('mage_run_dn');
  expect(o.anims).toMatchObject({ currentFrame: { index: 6 }, accumulator: 40, nextTick: 83 });
});

it('a parry looks along the aim, from its first frame, and holds that view for the whole pose', async () => {
  const m = await mage();
  m.tick(0, 100, 6);
  const o = m.tick(0, 0, 1, PARRY);
  expect(o.frame).toBe('mage_cast_dn_0');
  const plays: string[] = [];
  const play = o.play.bind(o);
  o.play = (k) => (plays.push(typeof k === 'string' ? k : k.key), play(k));
  m.tick(100, 0, 8); // he runs to the right meanwhile
  expect(plays).toEqual([]);
  expect(key(o)).toBe('mage_cast_dn');
  expect(key(m.tick(100, 0, 12))).toBe('mage_run');
});

it('a dash looks along the dash; a death is the side view', async () => {
  const m = await mage();
  m.tick(100, 0, 3);
  const o = m.tick(0, -100, 1, DASH);
  expect(o.frame).toBe('mage_blink_up_0');
  for (let i = 0; i < 10; i++) expect(key(m.tick(100, 0))).toBe('mage_blink_up'); // (a dash cannot be steered)
  const seen = new Set<string>();
  const n = await mage();
  n.tick(100, 0, 3);
  n.tick(0, -100, 1, DASH);
  for (let i = 0; i < 20; i++) seen.add(key(n.tick(0, -100)));
  expect(seen).toContain('mage_run_up');
  expect([...seen].filter((k) => !k.endsWith('_up'))).toEqual([]); // not one frame of the side view from before the dash
  (m.scene as unknown as { onDeath(): void }).onDeath();
  expect(o.frame).toBe('mage_death_0');
});

it('the look never changes the run: the same inputs give the same sim with either skin', async () => {
  const walk = async (skin?: 'mage') => {
    const r = await startScene({ seed: 11, hero: 'knight', ...(skin ? { preview: { features: withFeatures(), skin } } : { preview: { features: withFeatures() } }) });
    for (let i = 0; i < 900; i++) r.tick();
    const { events: _e, ...st } = r.scene.sim.state;
    return JSON.stringify(st);
  };
  expect(await walk('mage')).toBe(await walk());
});

it('the hurtbox ring lies round the sim position, not round the sprite, and only when asked for', async () => {
  const ring = (s: Scene) => s.drawList().filter((o) => o.type === 'Graphics' && o.cmds.some((c) => c[0] === 'fillStyle' && c[1] === 0xd9d2c0 && c[2] === 0.6));
  const off = await mage();
  off.tick(0, 0);
  expect(ring(off.scene)).toEqual([]);
  const on = await mage('knight', true);
  on.tick(70, 30, 5);
  const [g] = ring(on.scene);
  const h = on.st().hero;
  const px = g!.cmds.filter((c) => c[0] === 'fillRect').map((c) => c.map(Number));
  expect(px.length).toBeGreaterThanOrEqual(16);
  for (const [, x, y, w, k] of px) {
    expect([w, k]).toEqual([1, 1]);
    expect(Math.abs(Math.hypot(x! + 0.5 - h.x, y! + 0.5 - h.y) - TUNING.hero.radius)).toBeLessThan(0.75);
  }
});

it('a preview skin is a dev run: no replay, nothing saved', async () => {
  const m = await mage();
  m.tick(0, 0, 3);
  const scene = m.scene as unknown as { onDeath(): void; lastReplay: unknown };
  const before = JSON.stringify((await import('../src/storage')).save());
  scene.onDeath();
  expect(scene.lastReplay).toBeNull();
  expect(JSON.stringify((await import('../src/storage')).save())).toBe(before);
});

it('production: a pose is started when it begins and never again (as many plays as poses, plus the turns of a loop)', async () => {
  for (const [hero, poses] of [['knight', 5], ['wisp', 4]] as const) {
    const run = await startScene({ seed: 77, hero });
    const o = (run.scene as unknown as Inner).hero;
    const plays: string[] = [];
    const play = o.play.bind(o);
    o.play = (k) => (plays.push(typeof k === 'string' ? k : `${k.key} (turned)`), play(k));
    let presses = 0;
    for (let i = 0; i < 1500 && run.scene.sim.state.alive; i++) presses += run.tick().events.filter((e) => e.type === 'parry_start' || e.type === 'dash_start').length;
    expect(plays.length).toBeGreaterThan(presses);
    const name = (k: string): string => k.replace(' (turned)', '');
    const pose = (k: string): string => name(k).replace(/_(dn|up)$/, '');
    expect(new Set(plays.map(pose)).size).toBeLessThanOrEqual(poses);
    plays.forEach((k, i) => {
      const last = plays[i - 1] ?? '';
      if (/_(idle|run)$/.test(pose(k))) expect(name(k), `play ${i}`).not.toBe(name(last)); // a loop never starts over
      // only the Knight has other sides to turn to, and only a loop turns: into another view of the same pose
      if (k.endsWith('(turned)')) expect([hero, pose(k)], `play ${i}: ${k}`).toEqual(['knight', expect.stringMatching(/_(idle|run)$/)]);
    });
    expect(plays.filter((k) => /_(parry|pulse|dash)$/.test(pose(k))).length).toBeLessThanOrEqual(presses * 2); // (a dash goes on after a parry in it)
  }
});
