// Stage U5c, the author's five corrections of the effects v2 preview: no red on boss waves, smaller glows, no ring on a
// rune, the Wisp's dash as in production, smaller combat effects. The real GameScene runs on tests/fake_phaser.ts.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import atlas from '../assets/atlas/nightgrave.json';
import { RUNES } from '../src/data/arena';
import { withFeatures } from '../src/data/features';
import type { HeroId } from '../src/data/heroes';
import { dailySeed } from '../src/daily';
import type { ForceAttack } from '../src/sim/boss';
import { FX, FX_DEPTH } from '../src/render/fxV2';
import { spriteHalf } from '../src/render/keepOut';
import { RIM } from '../src/render/threatRim';
import type { SkinId } from '../src/render/heroViews';
import type { BossKind, SimEvent, SimState } from '../src/sim/state';
import { fakeBrowser, type FakeObject } from './fake_phaser';
import { startScene, type LookRun, type Scene } from './look_tools';
import { decode } from './png';

vi.mock('phaser', async () => ({ default: (await import('./fake_phaser')).Phaser }));
beforeAll(() => fakeBrowser());

const flagged = withFeatures('bosses', 'bossOrder', 'bossMotion', 'bossMoves');
const FRAMES = atlas.frames as unknown as Record<string, { frame: { x: number; y: number; w: number; h: number }; spriteSourceSize: { x: number; y: number }; sourceSize: { w: number; h: number } }>;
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
      if (!st.events.some((e) => e.type === 'guard_break') && L.some((o) => o.type === 'Graphics' && o.depth !== FX_DEPTH.shield && o.cmds.some((c) => c[0] === 'fillStyle' && c[1] === 0xd9d2c0))) out.streak++;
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

/**
 * The red rectangles of the shade under the threats (threatRim.ts) that do not lie inside the reach of an unparryable
 * projectile, of a blood sigil or of a root hedge; any other red fill of it (not blood_dark) too.
 */
function strayRed(o: FakeObject, st: SimState): unknown[] {
  const spots = [
    ...st.projectiles.filter((q) => !q.parryable).map((q) => [Math.round(q.x), Math.round(q.y), spriteHalf(q.kind) + RIM.px] as const),
    ...st.sigils.map((q) => [Math.round(q.x), Math.round(q.y), 16 + RIM.px] as const),
  ];
  const out: unknown[] = [];
  let col = -1;
  for (const c of o.cmds) {
    if (c[0] === 'fillStyle') col = Number(c[1]);
    if (c[0] !== 'fillRect' || !reddish(col)) continue;
    const [x, y, w, h] = c.slice(1).map(Number) as [number, number, number, number];
    // pixel by pixel: overlapping shades are drawn as one, so a rectangle may run over several threats
    for (let j = y; j < y + h; j++)
      for (let i = x; i < x + w; i++) {
        // (a hedge: a band across the arena, its posts the widest)
        const hedge = (st.walls ?? []).some((q) => {
          const a = q.axis === 'x' ? i : j;
          return a >= Math.round(q.pos) - 6 - RIM.px && a < Math.round(q.pos) + 6 + RIM.px;
        });
        if (col !== RIM.red || !(hedge || spots.some(([px, py, r]) => i >= px - r && i < px + r && j >= py - r && j < py + r))) out.push([st.tick, col, i, j]);
      }
  }
  return out;
}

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
    ['lich, production', { ...fight('lich', '2026-11-17', 'knight'), preview: { features: withFeatures(), firstBoss: 'lich', fx: true } }],
    ['toller, reduced flashes', { ...fight('toller', '2026-11-25', 'knight'), settings: { reducedFlashes: true } }],
    ['toller, effects low', { ...fight('toller', '2026-11-25', 'knight'), settings: { effects: 'low' } }],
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
          if (o.type === 'Graphics' && Math.abs(o.depth - FX_DEPTH.rim) < 1e-9) {
            const stray = strayRed(o, st);
            expect(stray, 'the shade under the threats: red with no unparryable threat there').toEqual([]);
            continue;
          }
          const used = o.type === 'Graphics' ? o.cmds.filter((c) => c[0] === 'fillStyle' || c[0] === 'lineStyle').map((c) => Number(c[c[0] === 'fillStyle' ? 1 : 2])) : colours(o.frame);
          if (o.tint !== 0xffffff) used.push(o.tint);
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

  /** Play a run; at every parry, the rings the layer spawns anywhere but round the hero. */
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

  it('prefers-reduced-motion: no ring near any rune', async () => {
    fakeBrowser({ reducedMotion: true });
    try {
      const r = await parries('knight', 'none');
      expect(r.near).toBeGreaterThan(5);
      expect(r.stray).toEqual([]);
    } finally {
      fakeBrowser();
    }
  });

  it('a pickup lying on a rune appears and is taken without a cue; beside it the motes come, never a ring', async () => {
    const run = await startScene({ seed: dailySeed('2026-11-02'), hero: 'knight', preview: { features: withFeatures(), fx: true } });
    const fx = (run.scene as unknown as { fx2: { rings: Ring[]; parts: { count: number }; quiet(): void; onEvent(e: SimEvent, st: SimState): void } }).fx2;
    run.tick();
    const st = run.scene.sim.state;
    /** [rings, motes] of each appear and take over every rune, the pickup `dx` px beside it. */
    const cue = (dx: number): [number, number][] =>
      RUNES.flatMap((r) => {
        const at = { id: 1, kind: 'slow' as const, x: r.x + dx, y: r.y };
        st.pickup = { ...at, born: st.tick, expires: st.tick + 600 } as unknown as SimState['pickup'];
        return ([{ type: 'pickup_spawn', ...at }, { type: 'pickup_take', ...at }] as unknown as SimEvent[]).map((e): [number, number] => {
          fx.quiet();
          fx.onEvent(e, st);
          return [fx.rings.filter((q) => q.at >= 0).length, fx.parts.count];
        });
      });
    for (const dx of [0, 8]) expect(cue(dx).flat()).toEqual(cue(dx).flat().map(() => 0));
    expect(cue(16).map((q) => q[0])).toEqual(cue(16).map(() => 0));
    expect(Math.min(...cue(16).map((q) => q[1]))).toBeGreaterThan(0);
  });
});

describe('2. the glow under a flying threat is small and faint', () => {
  /** [opaque pixels, reach from the centre, the densest 4 x 4 cell] of the glows before stage U5c. */
  const BEFORE: Record<string, [number, number, number]> = {
    fx_glow_violet_0: [42, 10.6, 0.25], fx_glow_violet_1: [49, 11.9, 0.25], fx_glow_violet_2: [61, 13.3, 0.25], fx_glow_blood_0: [38, 12.3, 0.19], fx_glow_blood_1: [43, 13.4, 0.19],
  };
  const points = (name: string): [number, number][] => {
    const { frame: { x, y, w, h }, spriteSourceSize: at, sourceSize } = FRAMES[name]!; // (the atlas stores it trimmed)
    expect(sourceSize, name).toEqual({ w: 28, h: 28 });
    const out: [number, number][] = [];
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (sheet.px[((y + j) * sheet.w + x + i) * 4 + 3]) out.push([at.x + i, at.y + j]);
    return out;
  };

  it('at most 55% of the area it had, fewer pixels, half as dense at its peak, and still there', () => {
    for (const [name, [px, reach, peak]] of Object.entries(BEFORE)) {
      const p = points(name);
      expect(p.length, name).toBeGreaterThanOrEqual(8);
      expect(p.length / px, `${name}: pixels`).toBeLessThanOrEqual(0.55);
      const r = Math.max(...p.map(([x, y]) => Math.hypot(x - 13.5, y - 13.5)));
      expect((r / reach) ** 2, `${name}: area`).toBeLessThanOrEqual(0.55);
      let dense = 0;
      for (let y = 0; y <= 24; y++) for (let x = 0; x <= 24; x++) dense = Math.max(dense, p.filter(([a, b]) => a >= x && a < x + 4 && b >= y && b < y + 4).length / 16);
      expect(dense / peak, `${name}: peak`).toBeLessThanOrEqual(0.7);
    }
  });

  it('the glows of the hero and the pickup are the old ones', () => {
    expect(['fx_glow_hero_0', 'fx_glow_hero_1'].map((n) => { const { w, h } = FRAMES[n]!.frame; return [w, h]; })).toEqual([[29, 29], [31, 31]]);
    expect(['fx_glow_teal_0', 'fx_glow_teal_1', 'fx_glow_teal_2', 'fx_glow_gold_0', 'fx_glow_gold_1', 'fx_glow_gold_2'].map((n) => points(n).length)).toEqual([48, 75, 92, 48, 75, 92]);
  });

  it('two glows never pile up: at the smallest distance the layer allows they share no pixel, and it keeps that distance', async () => {
    const sets = Object.keys(BEFORE).map((n) => new Set(points(n).map(([x, y]) => x * 100 + y)));
    for (const a of sets)
      for (const b of sets)
        for (let dx = 0; dx < 28; dx++)
          for (let dy = -27; dy < 28; dy++) {
            if (dx < FX.glowGap && Math.abs(dy) < FX.glowGap) continue;
            for (const q of a) if (b.has(q - dx * 100 - dy) && (q % 100) - dy >= 0 && (q % 100) - dy < 28) expect.fail(`two glows ${dx},${dy} apart share a pixel`);
          }
    const run = await startScene({ seed: dailySeed('2026-11-05'), hero: 'knight', startWave: 8, preview: { features: withFeatures(), fx: true } });
    let most = 0;
    for (let i = 0; i < 900 && run.scene.sim.state.alive; i++) {
      run.tick();
      const g = layer(run.scene).filter((o) => /^fx_glow_(violet|blood)/.test(o.frame));
      most = Math.max(most, g.length);
      g.forEach((a, k) => g.slice(k + 1).forEach((b) => expect(Math.abs(a.x - b.x) >= FX.glowGap || Math.abs(a.y - b.y) >= FX.glowGap).toBe(true)));
    }
    expect(most).toBeGreaterThan(8);
  });
});

describe('5. the combat effects reach about a third less far', () => {
  /** How far each effect reached (px from its centre: rings, and particles over their whole life) before stage U5c. */
  const BEFORE: Record<string, number> = {
    parry: 30, 'perfect parry': 46, 'trail kill': 22.5, 'guard break': 29.5, death: 39.5, 'boss intro': 96, 'boss death': 96,
    'pickup cue': 22, 'pickup take': 27.8, 'ring cut': 33, 'chain bind': 40, 'chain free': 38.7, arrival: 43.8,
  };
  /** (the boss's own body hides the middle of his arrival: its motes shrink less, or none would be seen) */
  // (death: the dissolve follows the body of the hero, and the new Wisp is 16 x 18, two rows taller than the Wisp of BEFORE)
  const LIMIT: Record<string, number> = { arrival: 0.85, death: 0.8 };
  type Pool = { life: Int16Array; x: Float32Array; y: Float32Array; step(): void };
  type Layer = { quiet(): void; onEvent(e: SimEvent, st: SimState): void; parts: Pool; rings: { at: number; x: number; y: number; r0: number; r1: number }[] };

  async function reaches(skin: 'knight' | 'wisp'): Promise<Record<string, number>> {
    const run = await startScene({ seed: dailySeed('2026-11-25'), hero: 'knight', startWave: 3, preview: { features: flagged, firstBoss: 'toller', fx: true, skin } });
    while (!run.scene.sim.state.boss) run.tick();
    for (let i = 0; i < 5; i++) run.tick();
    const fx = (run.scene as unknown as { fx2: Layer }).fx2;
    const st = run.scene.sim.state;
    const h = st.hero;
    const at = { id: 1, x: h.x, y: h.y - 2 };
    const pickup = { id: 1, kind: 'slow', x: h.x, y: h.y - 2, born: st.tick, expires: st.tick + 600 } as unknown as NonNullable<SimState['pickup']>;
    st.pickup = pickup;
    const boss = st.boss!;
    const B = { x: boss.x, y: boss.y + 4 };
    const list: [string, unknown, { x: number; y: number }][] = [
      ['parry', { type: 'parry_hit', ...at, points: 25, multiplier: 1, perfect: false, multAfter: 1 }, at],
      ['perfect parry', { type: 'parry_hit', ...at, points: 25, multiplier: 1, perfect: true, multAfter: 1 }, at],
      ['trail kill', { type: 'trail_kill', ...at, points: 10 }, at],
      ['guard break', { type: 'guard_break', ...at }, at],
      ['death', { type: 'death', ...at, by: 1 }, at],
      ['boss intro', { type: 'boss_intro', kind: 'toller' }, B],
      ['boss death', { type: 'boss_defeated', kind: 'toller', x: boss.x, y: boss.y, points: 1000, charges: 1 }, B],
      ['pickup cue', { type: 'pickup_spawn', id: 1, kind: 'slow' }, at],
      ['pickup take', { type: 'pickup_take', ...at, kind: 'slow' }, at],
      ['ring cut', { type: 'ring_cut', ...at, paid: true }, at],
      ['chain bind', { type: 'chain_bind', kind: 'iron' }, { x: h.x, y: h.y - 3 }],
      ['chain free', { type: 'chain_free', how: 'dash' }, { x: h.x, y: h.y - 3 }],
      ['arrival', { type: 'boss_teleport', x: boss.x, y: boss.y }, { x: boss.x, y: boss.y - 6 }],
    ];
    const out: Record<string, number> = {};
    for (const [name, e, c] of list) {
      let far = 0;
      for (let k = 0; k < 12; k++) {
        fx.quiet();
        fx.onEvent({ type: 'parry_start' } as SimEvent, st); // (a new pulse: its shockwave comes again)
        fx.onEvent(e as SimEvent, st);
        for (const r of fx.rings) if (r.at >= 0) far = Math.max(far, r.r0, r.r1);
        for (let t = 0; t < 100; t++) {
          for (let i = 0; i < fx.parts.life.length; i++) if (fx.parts.life[i]! > 0) far = Math.max(far, Math.hypot(fx.parts.x[i]! - c.x, fx.parts.y[i]! - c.y));
          fx.parts.step();
        }
      }
      out[name] = Math.round(far * 10) / 10;
    }
    return out;
  }

  it('every one of them, measured on the real layer', async () => {
    // (the 16 x 18 body of the Wisp; the Knight of BEFORE was 16 x 16)
    const now = await reaches('wisp');
    expect(Object.keys(now)).toEqual(Object.keys(BEFORE));
    // (not below a half either: an effect has to stay readable)
    for (const [k, v] of Object.entries(now)) expect([v / BEFORE[k]! <= (LIMIT[k] ?? 0.75), v / BEFORE[k]! >= 0.5], `${k}: ${BEFORE[k]} -> ${v}`).toEqual([true, true]);
  });

  it('the 24 x 24 Knight: only the embers of his death reach further (they start all over a bigger body), still less than before', async () => {
    const [small, big] = [await reaches('wisp'), await reaches('knight')];
    const { death, ...rest } = big;
    expect(rest).toEqual((({ death: _d, ...r }) => r)(small));
    expect(death! / BEFORE.death!, `death: ${BEFORE.death} -> ${death}`).toBeLessThanOrEqual(0.95);
  });

  /** Of the motes alive on each tick, how many the keep-out of the boss and his cue leaves visible. */
  async function seen(kind: 'lich' | 'toller', force: ForceAttack | null, from: (e: SimEvent[], st: SimState) => boolean, ticks: number): Promise<[seen: number, alive: number][]> {
    const date = kind === 'lich' ? '2026-11-17' : '2026-11-25';
    const run = await startScene({ seed: dailySeed(date), hero: 'knight', startWave: 3, preview: { features: flagged, firstBoss: kind, ...(force ? { forceAttack: force } : {}), fx: true } });
    const fx = (run.scene as unknown as { fx2: { parts: Pool & { flags: Uint8Array }; keep: { hit(x: number, y: number): boolean } } }).fx2;
    const out: [number, number][] = [];
    let on = false;
    for (let i = 0; i < 3000 && out.length < ticks && run.scene.sim.state.alive; i++) {
      const st = run.tick();
      if (!(on ||= from(st.events, st))) continue;
      const b = st.boss!;
      const n: [number, number] = [0, 0];
      for (let k = 0; k < fx.parts.life.length; k++) {
        const [x, y] = [fx.parts.x[k]!, fx.parts.y[k]!];
        if (fx.parts.life[k]! <= 0 || fx.parts.flags[k] !== 0 || Math.hypot(x - b.x, y - b.y + 10) > 60) continue;
        n[1]++;
        if (!fx.keep.hit(Math.round(x), Math.round(y))) n[0]++;
      }
      out.push(n);
    }
    expect(out.length).toBe(ticks);
    return out;
  }

  it('the motes of an arrival are seen for as long as they fly, not hidden behind the boss', async () => {
    for (const kind of ['lich', 'toller'] as const) {
      const n = await seen(kind, null, (e) => e.some((x) => x.type === 'boss_teleport'), 22);
      expect(Math.min(...n.map((q) => q[0])), `${kind}: ${n.join(' ')}`).toBeGreaterThanOrEqual(4);
    }
  });

  it('most motes drawn into the soulfire are seen', async () => {
    const n = await seen('lich', { boss: 'lich', pattern: 'soulfire' }, (_, st) => st.boss?.attack?.pattern === 'soulfire' && st.tick >= st.boss.attack.windStart + 22, 20);
    const [visible, alive] = [0, 1].map((k) => n.reduce((s, q) => s + q[k]!, 0)) as [number, number];
    expect(alive).toBeGreaterThan(80);
    expect(visible / alive, n.join(' ')).toBeGreaterThan(0.75);
  });

  it('the first stage of a fissure already shows a lit lip outside the crack of the hand itself', () => {
    const at = (name: string): Map<string, number> => {
      const { frame: f, spriteSourceSize: o, sourceSize: z } = FRAMES[name]!;
      const m = new Map<string, number>();
      for (let j = 0; j < f.h; j++) for (let i = 0; i < f.w; i++) {
        const q = ((f.y + j) * sheet.w + f.x + i) * 4;
        if (sheet.px[q + 3]) m.set(`${o.x + i - z.w / 2},${o.y + j - z.h / 2}`, sheet.px.readUIntBE(q, 3));
      }
      return m;
    };
    const hand = at('grasp_crack_0');
    const lit = [...at('fx_ground_crack_0')].filter(([k, c]) => c !== 0x0b0d12 && !hand.has(k)).length;
    expect(lit).toBeGreaterThanOrEqual(8);
  });

  it('the bands of the edge pulse are whole pixels', async () => {
    const run = await startScene({ seed: dailySeed('2026-11-25'), hero: 'knight', startWave: 3, preview: { features: flagged, firstBoss: 'toller', fx: true } });
    let drawn = 0;
    for (let i = 0; i < 900 && run.scene.sim.state.alive; i++) {
      run.tick();
      for (const c of (run.scene as unknown as { fx2: { edge: FakeObject } }).fx2.edge.cmds) if (c[0] === 'fillRect') {
        drawn++;
        expect(c.slice(1).every((v) => Number.isInteger(v)), c.join(' ')).toBe(true);
      }
    }
    expect(drawn).toBeGreaterThan(0);
  });
});
