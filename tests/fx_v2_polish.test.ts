// Stage U5c, the author's five corrections of the effects v2 preview: no red on boss waves, smaller glows, no ring on a
// rune, the Wisp's dash as in production, smaller combat effects. The real GameScene runs on tests/fake_phaser.ts.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import atlas from '../assets/atlas/nightgrave.json';
import { RUNES } from '../src/data/arena';
import { withFeatures } from '../src/data/features';
import type { HeroId } from '../src/data/heroes';
import { dailySeed } from '../src/daily';
import type { ForceAttack } from '../src/sim/boss';
import type { SkinId } from '../src/render/heroViews';
import type { BossKind, SimEvent, SimState } from '../src/sim/state';
import { fakeBrowser, type FakeObject } from './fake_phaser';
import { startScene, type LookRun, type Scene } from './look_tools';
import { decode } from './png';

vi.mock('phaser', async () => ({ default: (await import('./fake_phaser')).Phaser }));
beforeAll(() => fakeBrowser());

const flagged = withFeatures('bosses', 'bossOrder', 'bossMotion', 'bossMoves');
const FRAMES = atlas.frames as unknown as Record<string, { frame: { x: number; y: number; w: number; h: number } }>;
const sheet = decode('assets/atlas/nightgrave.png');

/** The colours of an atlas frame. */
const cache = new Map<string, number[]>();
function colours(name: string): number[] {
  let c = cache.get(name);
  if (c) return c;
  const { x, y, w, h } = FRAMES[name]!.frame;
  const seen = new Set<number>();
  for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) if (sheet.px[(j * sheet.w + i) * 4 + 3]) seen.add(sheet.px.readUIntBE((j * sheet.w + i) * 4, 3));
  cache.set(name, (c = [...seen]));
  return c;
}

/** The effects layer's own objects: everything between the floor and the telegraphs, its fx_ sprites, the pickup's cues. */
const layer = (s: Scene): FakeObject[] => s.drawList().filter((o) => o.frame.startsWith('fx_') || (o.type === 'Graphics' && ((o.depth >= 2 && o.depth < 3) || Math.abs(o.depth - 996.9) < 1e-3)));

/** Red, crimson, blood or ember red: hue from 330 to 25 degrees and not a grey or a dark brown. */
function reddish(c: number): boolean {
  const [r, g, b] = [c >> 16, (c >> 8) & 255, c & 255];
  const [hi, lo] = [Math.max(r, g, b), Math.min(r, g, b)];
  if (r !== hi || (hi - lo) / Math.max(1, hi) < 0.4) return false;
  const hue = (60 * (g - b)) / (hi - lo);
  return hue <= 25 && hue >= -30;
}

describe("4. the Wisp's dash is the one of production", () => {
  /** What the layer adds to the dashes of one run: ticks with an afterimage, ticks with the pale streak. */
  async function dashes(hero: HeroId, extra: Partial<LookRun> & { skin?: SkinId } = {}): Promise<{ n: number; ghosts: number; streak: number }> {
    const { skin, ...r } = extra;
    const run = await startScene({ seed: dailySeed('2026-11-02'), hero, ...r, preview: { features: withFeatures(), fx: true, ...(skin ? { skin } : {}) } });
    const out = { n: 0, ghosts: 0, streak: 0 };
    let last = -100;
    for (let i = 0; i < 2400 && run.scene.sim.state.alive; i++) {
      const st = run.tick();
      if (st.events.some((e) => e.type === 'dash_start')) [out.n, last] = [out.n + 1, st.tick];
      if (st.tick - last > 40) continue;
      const L = layer(run.scene);
      if (L.some((o) => o.frame.startsWith('fx_ghost'))) out.ghosts++;
      if (!st.events.some((e) => e.type === 'guard_break') && L.some((o) => o.type === 'Graphics' && o.cmds.some((c) => c[0] === 'fillStyle' && c[1] === 0xd9d2c0))) out.streak++;
    }
    return out;
  }

  const CASES: [string, HeroId, Partial<LookRun> & { skin?: SkinId }][] = [
    ['the Wisp', 'wisp', {}], ['the Wisp, reduced flashes', 'wisp', { settings: { reducedFlashes: true } }], ['the Wisp, effects low', 'wisp', { settings: { effects: 'low' } }],
    ['the Wisp drawn as the Mage (?skin=mage)', 'wisp', { skin: 'mage' }], ['the Knight drawn as the Wisp (?skin=wisp)', 'knight', { skin: 'wisp' }],
  ];
  for (const [name, hero, extra] of CASES)
    it(`${name}: no afterimage and no streak`, async () => {
      const d = await dashes(hero, extra);
      expect(d.n).toBeGreaterThan(0);
      expect([d.ghosts, d.streak]).toEqual([0, 0]);
    });

  it('the Knight keeps his afterimages and his streak', async () => {
    const d = await dashes('knight');
    expect(d.ghosts).toBeGreaterThan(20);
    expect(d.streak).toBeGreaterThan(10);
  });

  it('the cut-out sprites of the Wisp are gone from the atlas', () => {
    expect(Object.keys(FRAMES).filter((n) => n.startsWith('fx_ghost_')).map((n) => n.replace(/_\d+$/, ''))).toEqual(['fx_ghost_knight', 'fx_ghost_knight']);
  });
});

describe('1. no red on boss waves', () => {
  it('the rule knows the reds of the palette from its warm and neutral tones', () => {
    for (const c of [0x6e1423, 0xd12b3a, 0xff7a2f]) expect(reddish(c), c.toString(16)).toBe(true);
    for (const c of [0xffb347, 0xffd86b, 0xd9d2c0, 0x7f93b8, 0x5e4b34, 0x2b221d, 0x9b6bff, 0x3d2a78, 0x0b0d12]) expect(reddish(c), c.toString(16)).toBe(false);
  });

  const fight = (kind: BossKind, date: string, hero: HeroId, force?: ForceAttack): LookRun => ({
    seed: dailySeed(date), hero, startWave: 3, preview: { features: kind === 'eye' ? withFeatures() : flagged, firstBoss: kind, ...(force ? { forceAttack: force } : {}), fx: true },
  });
  const FIGHTS: [string, LookRun][] = [
    ['eye, knight', fight('eye', '2026-11-03', 'knight')], ['eye, wisp', fight('eye', '2026-11-03', 'wisp')],
    ['thorn', fight('thorn', '2026-11-04', 'wisp')], ['toller', fight('toller', '2026-11-25', 'knight')], ['lich', fight('lich', '2026-11-17', 'wisp')],
    ['lich, grasp', fight('lich', '2026-11-17', 'knight', { boss: 'lich', pattern: 'grasp' })],
    ['eye, a hero who stands still', { ...fight('eye', '2026-11-03', 'knight'), idle: true }],
  ];
  for (const [name, r] of FIGHTS)
    it(`${name}: the intro, the fight and the death have no red effect but the glow of an unparryable threat`, async () => {
      const run = await startScene(r);
      const fx = (run.scene as unknown as { fx2: { onEvent(e: SimEvent, st: SimState): void } }).fx2;
      const red = new Set<string>();
      let intro = 0;
      let fought = 0;
      const look = (): void => {
        const st = run.scene.sim.state;
        for (const o of layer(run.scene)) {
          if (o.frame.startsWith('fx_glow_blood')) {
            expect(st.projectiles.some((q) => !q.parryable && Math.round(q.x) === o.x && Math.round(q.y) === o.y), 'a red glow without its threat').toBe(true);
            continue;
          }
          const used = o.type === 'Graphics' ? o.cmds.filter((c) => c[0] === 'fillStyle' || c[0] === 'lineStyle').map((c) => Number(c[c[0] === 'fillStyle' ? 1 : 2])) : colours(o.frame);
          for (const c of used) if (reddish(c)) red.add(`${o.frame || 'drawn in code'} at depth ${o.depth}: ${c.toString(16)}`);
        }
      };
      for (let i = 0; i < 2400 && run.scene.sim.state.alive; i++) {
        const st = run.tick();
        if (!st.boss) continue;
        if (st.tick < st.boss.introEnd) intro++;
        else fought++;
        look();
      }
      // the end of the fight, whatever the bot did: the boss falls beside the hero, his guard breaks, a trail burns, he dies
      const st = run.scene.sim.state;
      const at = { x: 240, y: 120, id: 1 };
      for (const e of [{ type: 'boss_defeated', kind: 'eye', points: 1000, charges: 1, ...at }, { type: 'trail_kill', points: 10, ...at }, { type: 'guard_break', ...at }, { type: 'death', by: 1, ...at }] as SimEvent[]) {
        fx.onEvent(e, st);
        for (let i = 0; i < 30; i++) {
          run.tick();
          look();
        }
      }
      expect(intro).toBeGreaterThan(20);
      expect(fought).toBeGreaterThan(30);
      expect([...red]).toEqual([]);
    }, 30000);
});

describe('3. a rune stone never answers a parry', () => {
  /** How far from a rune a parry used to be answered. */
  const REACH = 58;
  type Ring = { at: number; x: number; y: number };

  /** Play a run; at every parry, what the layer spawns: rings (anywhere but round the hero) and pixels round the runes. */
  async function parries(hero: HeroId, telegraph: 'none' | 'nearest', settings: Record<string, unknown> = {}): Promise<{ near: number; stray: string[] }> {
    const run = await startScene({ seed: dailySeed('2026-11-02'), hero, settings, preview: { features: withFeatures(), fx: true } });
    const fx = (run.scene as unknown as { fx2: { rings: Ring[]; onEvent(e: SimEvent, st: SimState): void } }).fx2;
    const out = { near: 0, stray: [] as string[] };
    const before = new Set<string>();
    const key = (r: Ring): string => `${r.at} ${r.x} ${r.y}`;
    const onEvent = fx.onEvent.bind(fx);
    fx.onEvent = (e, st) => {
      if (e.type !== 'parry_hit') return onEvent(e, st);
      const d = RUNES.map((r, i) => [Math.hypot(r.x - e.x, r.y - e.y), i] as const).sort((a, b) => a[0] - b[0]);
      const [dist, rune] = d[0]!;
      if (dist < REACH) out.near++;
      const real = st.telegraphs;
      const tele = { ...real[0], id: 99000, rune, x: RUNES[rune]!.x, y: RUNES[rune]!.y } as SimState['telegraphs'][number];
      st.telegraphs = telegraph === 'nearest' ? [...real, tele] : [];
      before.clear();
      for (const r of fx.rings) before.add(key(r));
      onEvent(e, st);
      st.telegraphs = real;
      // (the one ring a parry may have is the shockwave: its centre is the hero, wherever he stands)
      for (const r of fx.rings)
        if (!before.has(key(r)) && !(r.x === st.hero.x && r.y === st.hero.y - 2) && RUNES.some((q) => Math.hypot(q.x - r.x, q.y - r.y) <= REACH)) out.stray.push(`tick ${st.tick}: a ring at ${r.x},${r.y}`);
    };
    for (let i = 0; i < 1500 && run.scene.sim.state.alive; i++) run.tick();
    return out;
  }

  for (const hero of ['knight', 'wisp'] as const)
    for (const telegraph of ['none', 'nearest'] as const)
      for (const [name, settings] of [['no control', {}], ['reduced flashes', { reducedFlashes: true }], ['effects low', { effects: 'low' }]] as const)
        it(`${hero}, ${telegraph === 'none' ? 'the rune is at rest' : 'the nearest rune is a live telegraph'}, ${name}: no ring near any rune`, async () => {
          const r = await parries(hero, telegraph, settings);
          expect(r.near).toBeGreaterThan(5);
          expect(r.stray).toEqual([]);
        });
});
