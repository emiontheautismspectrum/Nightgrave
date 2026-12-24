/**
 * No boss body ever hides a threat or the hero (src/render/overBoss.ts). The REAL GameScene plays whole fights with all four
 * bosses; at sampled ticks a grid of threats of every kind and the hero is laid over the body (and round it) and the scene
 * draws that state. What counts is the display list itself: whatever overlaps a body must be drawn after it, in every pose,
 * also in the frames of a teleport, a sink, a hit and a death. The order of depths does not know where a shot flies, so
 * "in every direction" is "at every place".
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import manifest from '../assets/atlas/manifest.json';
import { FEATURES } from '../src/data/features';
import { liftOver, REACH } from '../src/render/overBoss';
import type { BossKind, Projectile, ProjectileKind, SimState } from '../src/sim/state';
import { fakeBrowser, type FakeObject } from './fake_phaser';
import { describeObject, startScene, type LookRun, type Scene } from './look_tools';

vi.mock('phaser', async () => ({ default: (await import('./fake_phaser')).Phaser }));
/** (the lift can be turned off here, to compare) */
const lift = vi.hoisted(() => ({ on: true }));
vi.mock('../src/render/overBoss', async (real) => Object.defineProperty({ ...(await real<object>()) }, 'OVER_BOSS', { get: () => lift.on, enumerable: true }));
beforeAll(() => fakeBrowser());
afterEach(() => void (lift.on = true));

const FAMILY: Record<BossKind, string> = { eye: 'eye_sentinel', lich: 'lich_king', thorn: 'thorn_mother', toller: 'toller' };
/** (the embers of the soulfire are an effect in front of the Lich, not his body) */
const rowsOf = (f: string): string[] => Object.keys(manifest.sprites).filter((k) => k.startsWith(`${f}_`) && k !== 'lich_king_soulfire').sort();
const BODY = new RegExp(`^(${Object.values(FAMILY).flatMap(rowsOf).join('|')})_\\d+$`);
const THREAT = /^(orb_|rune_shard|wraith|blade|blood_sigil|root_bloom|briar_|hex_knot|portal_ignite|shade_|stalker_)/;
const SHOT = /^(orb_|rune_shard|wraith|blade)/;
const HERO = /^(knight|wisp|mage|monk)_/;
const KINDS: ProjectileKind[] = ['blade', 'orb_small', 'orb_large', 'rune_shard', 'wraith', 'orb_armored', 'orb_split'];

const box = (o: FakeObject): [number, number, number, number] => {
  const b = o.getBounds();
  return [b.x, b.y, b.right, b.bottom];
};
const cross = (a: FakeObject, b: FakeObject): boolean => {
  const [p, q] = [box(a), box(b)];
  return p[0] < q[2] && q[0] < p[2] && p[1] < q[3] && q[1] < p[3];
};

/** What a body hides in the picture of now. */
function hidden(scene: Scene): string[] {
  // (a sprite laid down just now still fades in: its place in the order counts all the same; one that has left the sim only
  // fades out and harms nobody)
  const live = new Set((scene as unknown as { orbs: Map<number, FakeObject> }).orbs.values());
  const list = scene.children.list.filter((o) => o.visible && (!SHOT.test(o.frame) || live.has(o))).sort((a, b) => a.depth - b.depth || a.seq - b.seq);
  const out: string[] = [];
  const hero = list.findIndex((o) => HERO.test(o.frame) && o.type === 'Sprite' && o.originY === 1);
  list.forEach((o, i) => {
    // among themselves they keep the order of the floor: he never covers a shot that is nearer to the viewer than he is, and
    // what burns on the ground covers neither him nor a shot
    if (hero < 0 || !cross(o, list[hero]!)) return;
    if (SHOT.test(o.frame) && o.y + o.height / 2 > scene.sim.state.hero.y + 5 && i < hero) out.push(`${o.frame} under the hero`);
    if (/^blood_sigil/.test(o.frame) && i > hero) out.push(`the hero under ${o.frame}`);
  });
  list.forEach((body, i) => {
    if (!BODY.test(body.frame)) return;
    for (const o of list.slice(0, i))
      if ((THREAT.test(o.frame) || (HERO.test(o.frame) && o.type === 'Sprite')) && cross(o, body)) out.push(`${o.frame} under ${body.frame}`);
  });
  return out;
}

let id = 1e6;
const shot = (kind: ProjectileKind, x: number, y: number, tick: number): Projectile =>
  ({ id: id++, kind, x, y, vx: 0, vy: -1, radius: 4, parryable: kind !== 'blade', born: tick - 60, expires: -1, fadeEnd: -1, armor: kind === 'orb_armored' ? 1 : 0, boss: 0 }) as unknown as Projectile;

/** Draw the state of now with threats and the hero laid over the body at (x, y); the state is put back afterwards. */
function probe(scene: Scene, x: number, y: number, n: number, look: (s: Scene) => void): void {
  const st = scene.sim.state;
  const draw = (): void => (scene as unknown as { draw(): void }).draw();
  const keep = { projectiles: st.projectiles, sigils: st.sigils, casters: st.casters, hero: [st.hero.x, st.hero.y] };
  st.projectiles = [];
  for (let dy = -44; dy <= 48; dy += 12)
    for (let dx = -24; dx <= 24; dx += 12) st.projectiles.push(shot(KINDS[(st.projectiles.length + n) % KINDS.length]!, x + dx, y + dy, st.tick));
  st.sigils = [{ id: id++, x: x + ((n % 5) - 2) * 12, y: y + ((n % 7) - 3) * 14, r: 14, start: st.tick - 60, fill: st.tick - 20, end: st.tick + 20, gone: st.tick + 40 }] as SimState['sigils'];
  // a caster of the wave before, who still finishes: both kinds, in each of his phases (telegraph, rise, idle, cast, dissolve)
  const at = [5, 15, 25, 35, 45][n % 5]!;
  const start = st.tick - at;
  st.casters = [{ id: id++, kind: n % 2 ? 'shade' : 'stalker', source: -1, x: x + ((n % 3) - 1) * 10, y: y + ((n % 6) - 2) * 10, start,
    appear0: start + 10, appear: start + 20, castStart: start + 30, fire: start + 40, end: start + 50, attack: 'orbFan' }] as unknown as SimState['casters'];
  // the hero: 12 px under the centre (the report), then all over the body
  [st.hero.x, st.hero.y] = n % 4 === 0 ? [x, y + 12] : [x + ((n % 7) - 3) * 8, y - 40 + ((n * 5) % 12) * 8];
  draw();
  look(scene);
  Object.assign(st, { projectiles: keep.projectiles, sigils: keep.sigils, casters: keep.casters });
  [st.hero.x, st.hero.y] = keep.hero as [number, number];
  draw();
}

/** (it is information: the quietest settings do not take it away) */
const QUIET = { effects: 'low', reducedFlashes: true, shake: false };
const RUNS: Record<BossKind, LookRun['hero']> = { eye: 'wisp', lich: 'knight', thorn: 'mage', toller: 'monk' };

it('the lift keeps the order: everything between the floor and the body comes just over the body, the rest stays', () => {
  for (const top of [100, 212.5, 998]) {
    let last = top;
    for (let d = 3; d < 1010; d += 0.25) {
      const now = liftOver(d, top);
      expect(now).toBeGreaterThan(last);
      if (d >= top + 1) expect(now).toBe(d);
      else expect(now).toBeLessThan(top + 1);
      last = now;
    }
  }
  // the reach: over whatever is lifted, all that can lie over IT is lifted too (a sigil is 32 px wide, a hero at most 28)
  expect(REACH.hero).toBeGreaterThanOrEqual(REACH.floor + 32);
  expect(REACH.shot).toBeGreaterThanOrEqual(REACH.hero + 28);
});

it('a threat that stays on the floor goes back to its place when the body has moved on', async () => {
  const { scene, tick } = await startScene({ seed: 1, hero: 'knight', startWave: 3, preview: { features: FEATURES, firstBoss: 'toller' } });
  while (!tick().boss) continue;
  const st = scene.sim.state;
  const draw = (): void => (scene as unknown as { draw(): void }).draw();
  st.sigils = [{ id: id++, x: st.boss!.x, y: st.boss!.y + 10, r: 14, start: st.tick - 60, fill: st.tick - 20, end: st.tick + 200, gone: st.tick + 240 }];
  const sigil = (): FakeObject => scene.children.list.find((o) => /^blood_sigil/.test(o.frame))!;
  for (let i = 0; i < 5; i++) draw();
  const up = sigil().depth;
  const body = scene.children.list.find((o) => o.visible && BODY.test(o.frame))!;
  expect(up).toBeGreaterThan(body.depth);
  expect(up).toBeLessThan(body.depth + 0.5); // (drawn five times: it does not climb)
  st.boss!.x += 160;
  draw();
  expect(sigil().depth).toBe(4);
});

describe('a boss body never hides a threat or the hero', () => {
  for (const kind of Object.keys(RUNS) as BossKind[])
    it(`${kind}: every pose, every place`, { timeout: 120_000 }, async () => {
      const seen = new Set<string>();
      const bad = new Map<string, number>();
      const want = rowsOf(FAMILY[kind]);
      const cast = new Set<string>();
      let probes = 0;
      for (let seed = 1; seed <= 12 && seen.size < want.length; seed++) {
        const { scene, tick } = await startScene({ seed, hero: RUNS[kind], startWave: 3, preview: { features: FEATURES, firstBoss: kind }, ...(kind === 'lich' ? { settings: QUIET } : {}) });
        let met = false;
        for (let i = 0; i < 4000; i++) {
          const st = tick();
          if (!st.alive || (met && !st.boss)) break;
          if (!st.boss) continue;
          met = true;
          // what the fight itself brings (blooms, hedges, blades, rings of orbs), every tick
          for (const h of hidden(scene)) bad.set(h, (bad.get(h) ?? 0) + 1);
          if (i % 5) continue;
          for (const o of scene.drawList().filter((q) => BODY.test(q.frame))) {
            seen.add(o.frame.replace(/_\d+$/, ''));
            // (the centre of the body: the sim position, and for a figure left behind by a teleport its own)
            probe(scene, o.x, o.y, probes++, (s) => {
              for (const h of hidden(s)) bad.set(h, (bad.get(h) ?? 0) + 1);
              for (const q of s.drawList()) if (/^(portal_ignite|shade_|stalker_)/.test(q.frame)) cast.add(q.frame.replace(/_\d+$/, ''));
            });
          }
        }
      }
      expect([...seen].sort()).toEqual(want); // every row of the atlas was on the screen
      expect(probes).toBeGreaterThan(200);
      expect([...cast].sort()).toEqual(['portal_ignite', 'shade_cast', 'shade_dissolve', 'shade_idle', 'shade_rise', 'stalker_cast', 'stalker_emerge', 'stalker_idle', 'stalker_vanish']);
      expect([...bad.keys()].sort().slice(0, 12), `${bad.size} pairs in ${probes} pictures`).toEqual([]);
    });
});

describe('it changes the order and nothing else', () => {
  for (const kind of Object.keys(RUNS) as BossKind[])
    it(`${kind}: the same pictures at the same places in a whole fight`, { timeout: 60_000 }, async () => {
      const film = async (on: boolean): Promise<{ all: string[]; depths: Map<string, number>[] }> => {
        lift.on = on;
        const { scene, tick } = await startScene({ seed: 3, hero: RUNS[kind], startWave: 3, preview: { features: FEATURES, firstBoss: kind } });
        const out = { all: [] as string[], depths: [] as Map<string, number>[] };
        for (let i = 0; i < 900 && tick().alive; i++) {
          const list = scene.children.list.filter((o) => o.visible);
          out.all.push(list.map((o) => describeObject(o).replace(/ d[\d.-]+ /, ' ')).join('\n'));
          out.depths.push(new Map(list.map((o, k) => [`${k} ${o.type} ${o.frame}`, o.depth])));
        }
        return out;
      };
      const [off, on] = [await film(false), await film(true)];
      expect(on.all).toEqual(off.all);
      const moved = new Set<string>();
      on.depths.forEach((m, i) => m.forEach((d, k) => d !== off.depths[i]!.get(k) && moved.add(k.replace(/^\d+ (Sprite |Image )?/, '').replace(/_\d+$/, ''))));
      expect(moved.size).toBeGreaterThan(0);
      expect([...moved].filter((k) => !THREAT.test(k) && !HERO.test(k) && !/^(hero_shadow|parry_|edge_gap|portal_smoke|forest_|Graphics )/.test(k))).toEqual([]);
    });
});
