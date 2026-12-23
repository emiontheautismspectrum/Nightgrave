/**
 * The Monk's palm (src/render/monkPalm.ts, palmView.ts; FEATURES.newHeroes, dark): the hand of a parry is the sim's zone,
 * whole on the first active tick and there exactly while the sim parries, with and without the effects v2 layer and under
 * every setting. First the pure geometry, then the real GameScene on tests/fake_phaser.ts.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { withFeatures } from '../src/data/features';
import type { HeroDef } from '../src/data/heroes';
import { FX_DEPTH } from '../src/render/fxV2';
import { PixelBuf } from '../src/render/heroPixels';
import { zoneGeom, type ArcGeom } from '../src/render/knightArc';
import { echoPixels, PALM, PALM_COLORS, PALM_SHADED, palmPixels, thumbSide } from '../src/render/monkPalm';
import { makeParams, type SimParams } from '../src/sim/params';
import { inParryZone } from '../src/sim/parryZone';
import { isParryActive, parryActiveTicks, parryCooldownLeft } from '../src/sim/sim';
import type { Projectile, SimState } from '../src/sim/state';
import { fakeBrowser, type FakeObject } from './fake_phaser';
import { startScene, type LookRun, type Scene } from './look_tools';

vi.mock('phaser', async () => ({ default: (await import('./fake_phaser')).Phaser }));
beforeAll(() => fakeBrowser());

const NEW = withFeatures('newHeroes');
const MONK = makeParams('hard', 'monk', NEW);
const DEG = Math.PI / 180;
const norm = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
interface Px { x: number; y: number; col: number; a: number }
const list = (b: PixelBuf): Px[] => Array.from({ length: b.n }, (_, i) => ({ x: b.x[i]!, y: b.y[i]!, col: b.col[i]!, a: b.a[i]! }));
const PLACES = [[240, 135], [240.3, 135.7], [200.9, 100.1]] as const;
/** The Monk, and two other cones the data might get: the hand follows the HeroDef. */
const CONES: [string, SimParams, HeroDef][] = [
  ['the Monk', MONK, NEW.newHeroes.monk],
  ...([[80, 30], [100, 45]] as const).map(([arc, r]): [string, SimParams, HeroDef] => {
    const monk: HeroDef = { ...NEW.newHeroes.monk, parry: { ...NEW.newHeroes.monk.parry, arcDegrees: arc, radius: r } };
    return [`${arc} degrees at ${r} px`, makeParams('hard', 'monk', { ...NEW, newHeroes: { ...NEW.newHeroes, monk } }), monk];
  }),
];
const at = (p: SimParams, deg: number, [x, y]: readonly [number, number] = PLACES[1]): ArcGeom => zoneGeom(p, x, y, Math.cos(deg * DEG), Math.sin(deg * DEG))!;
const hand = (g: ArcGeom, side = 1, k = 1): Px[] => {
  const b = new PixelBuf();
  palmPixels(b, g, side, k, 1, false);
  expect(b.n).toBeLessThan(PixelBuf.CAP);
  return list(b);
};

describe('the hand is the sim zone', () => {
  for (const [name, p, def] of CONES)
    it(`${name}: it reaches aim -+ arc / 2 at the radius and nothing beyond, for every aim and sub-pixel position`, () => {
      const half = (def.parry.arcDegrees / 2) * DEG;
      for (let deg = 0; deg < 360; deg += 7)
        for (const place of PLACES)
          for (const side of [1, -1]) {
            const g = at(p, deg, place);
            const [ax, ay] = [Math.cos(deg * DEG), Math.sin(deg * DEG)];
            let [lo, hi, far, out] = [0, 0, 0, 0];
            for (const q of hand(g, side)) {
              const [dx, dy] = [q.x + 0.5 - g.cx, q.y + 0.5 - g.cy];
              const off = norm(Math.atan2(dy, dx) - deg * DEG);
              [lo, hi, far] = [Math.min(lo, off), Math.max(hi, off), Math.max(far, Math.hypot(dx, dy))];
              if (inParryZone(g.cx, g.cy, ax, ay, q.x + 0.5, q.y + 0.5, 0.001, p) < 0) out++;
            }
            expect(out).toBe(0); // no pixel claims more than the sim gives
            expect(Math.max(-lo, hi)).toBeLessThanOrEqual(half + 1e-9);
            expect(far).toBeLessThanOrEqual(def.parry.radius + 1e-9);
            const px = Math.SQRT2 / g.r;
            expect(Math.abs(norm(lo + deg * DEG - g.start))).toBeLessThan(px);
            expect(Math.abs(norm(hi + deg * DEG - g.end))).toBeLessThan(px);
            expect(far).toBeGreaterThan(def.parry.radius - 1);
          }
    });

  it('has no hole: from his body to the edge every whole pixel of the zone is there, each once', () => {
    for (const [, p] of CONES)
      for (let deg = 0; deg < 360; deg += 11) {
        const g = at(p, deg);
        const px = hand(g);
        const keys = new Set(px.map((q) => `${q.x},${q.y}`));
        expect(keys.size).toBe(px.length);
        const half = (g.end - g.start) / 2;
        const holes: string[] = [];
        for (let y = Math.floor(g.cy - g.r); y <= g.cy + g.r; y++)
          for (let x = Math.floor(g.cx - g.r); x <= g.cx + g.r; x++) {
            const [dx, dy] = [x + 0.5 - g.cx, y + 0.5 - g.cy];
            const d = Math.hypot(dx, dy);
            const inside = d <= g.r - 0.01 && d >= PALM.inner + 0.01 && Math.abs(norm(Math.atan2(dy, dx) - deg * DEG)) < half - 0.001;
            if (inside && !keys.has(`${x},${y}`)) holes.push(`${x},${y}`);
          }
        expect(holes, `${deg} deg`).toEqual([]);
      }
  });

  it('it is a hand: five fingers with dark gaps between them near the edge, one hand below, the thumb apart', () => {
    for (const place of PLACES)
      for (const side of [1, -1])
        for (let deg = 0; deg < 360; deg += 15) {
          const g = at(MONK, deg, place);
          const strong = new Map(hand(g, side).filter((q) => q.a > 0.5).map((q) => [`${q.x},${q.y}`, q.col]));
          /** How many bright strokes an arc at this share of the reach crosses (at least 1 px wide: it may clip the corner of a pixel). */
          const bright = (share: number): number => {
            let n = 0;
            let wide = 0;
            for (let a = g.start + 0.02; a <= g.end - 0.02; a += 0.005) {
              const c = strong.get(`${Math.floor(g.cx + Math.cos(a) * g.r * share)},${Math.floor(g.cy + Math.sin(a) * g.r * share)}`);
              const before = wide;
              wide = c !== undefined && PALM_COLORS[c] !== 0x0b0d12 ? wide + 0.005 * g.r * share : 0;
              if (before < 1 && wide >= 1) n++;
            }
            return n;
          };
          const where = `${deg} deg, side ${side}, ${place}`;
          expect(bright(0.72), where).toBe(5);
          expect(bright(0.84), where).toBe(4); // the thumb is the short one
          expect(bright(0.4), where).toBe(1);
        }
  });

  it('the thumb points up the screen, to the right and to the left alike', () => {
    expect([thumbSide(1), thumbSide(0.3), thumbSide(0), thumbSide(-0.3), thumbSide(-1)]).toEqual([1, 1, 1, -1, -1]);
  });

  it('gold, amber, bone and a dark outline; never violet, red or teal, also where it goes dark', () => {
    const [G, A, B, K] = [0xffd86b, 0xffb347, 0xd9d2c0, 0x0b0d12];
    const dark = [K, 0x2b221d, 0x5e4b34];
    expect([...new Set(PALM_COLORS)].every((c) => [G, A, B, K].includes(c))).toBe(true);
    expect(PALM_SHADED).toHaveLength(PALM_COLORS.length);
    expect(PALM_SHADED.every((c) => dark.includes(c))).toBe(true);
    const seen = hand(at(MONK, 30)).filter((q) => q.a > 0.5);
    const gold = seen.filter((q) => PALM_COLORS[q.col] === G || PALM_COLORS[q.col] === A).length;
    expect(gold / seen.length).toBeGreaterThan(0.5);
  });

  it('shrinking it stays inside the zone and gets smaller tick by tick; the smaller hands of its growth lie inside the full one', () => {
    const g = at(MONK, 30);
    const full = new Set(hand(g).map((q) => `${q.x},${q.y}`));
    let last = Infinity;
    for (const k of [1, 0.9, 0.7, 0.5]) {
      const px = hand(g, 1, k);
      expect(px.length).toBeLessThan(last);
      last = px.length;
      expect(px.every((q) => full.has(`${q.x},${q.y}`))).toBe(true);
    }
    for (const k of PALM.echoes) {
      const b = new PixelBuf();
      echoPixels(b, g, 1, k, 1);
      expect(b.n).toBeGreaterThan(40);
      for (const q of list(b)) expect(full.has(`${q.x},${q.y}`)).toBe(true);
    }
  });
});

describe('in the game', () => {
  const run = (fx: boolean, extra: Partial<LookRun> = {}): LookRun => ({ seed: 20261102, hero: 'monk', preview: { features: NEW, ...(fx ? { fx } : {}) }, ...extra });
  const layer = (s: Scene): FakeObject | undefined => s.drawList().find((o) => o.type === 'Graphics' && o.depth === PALM.depth && o.cmds.length > 0);
  type View = { info(): { geom: ArcGeom; phase: string } | null; propBox(): number[] | null };
  const view = (s: Scene): View => (s as unknown as { palm: View }).palm;
  const pixels = (o?: FakeObject): Map<string, { c: number; a: number }> => {
    const out = new Map<string, { c: number; a: number }>();
    let [c, a] = [0, 0];
    for (const q of (o?.cmds ?? []) as (readonly unknown[])[]) {
      if (q[0] === 'fillStyle') [c, a] = [Number(q[1]), Number(q[2])];
      if (q[0] === 'fillRect') for (let i = 0; i < Number(q[3]); i++) out.set(`${Number(q[1]) + i},${Number(q[2])}`, { c, a });
    }
    return out;
  };
  const shot = (st: SimState, o: Partial<Projectile>): Projectile => ({
    id: 90000 + st.tick, kind: 'orb_small', x: 0, y: 0, vx: 0, vy: 0, radius: 4, parryable: true, born: st.tick - 60, speed: 0, homing: 0, turnC: 1, turnS: 0,
    expires: -1, fadeEnd: -1, boss: 0, armor: 0, crackedBy: -1, safeUntil: -1, ...o,
  });
  const SETTINGS: Record<string, unknown>[] = [{}, { effects: 'low' }, { reducedFlashes: true }, { effects: 'low', reducedFlashes: true }];

  it('lies under every telegraph, threat, pickup, prop and the hero', () => {
    expect(PALM.depth).toBeLessThan(3);
    expect(PALM.depth).toBeGreaterThanOrEqual(FX_DEPTH.parts); // over the marks on the floor
  });

  for (const fx of [false, true])
    for (const settings of SETTINGS)
      it(`fx ${fx ? 'on' : 'off'}, ${JSON.stringify(settings)}: the whole zone on every tick of a pulse, from the first one on, and never else`, async () => {
        const r = await startScene(run(fx, { settings }));
        const p = r.scene.sim.params;
        const soft = !!settings.reducedFlashes;
        let [pulses, active, firsts] = [0, 0, 0];
        for (let i = 0; i < 1500 && r.scene.sim.state.alive; i++) {
          const st = r.tick();
          if (!st.alive) break;
          const now = isParryActive(st, p);
          expect(view(r.scene).info()!.phase === 'pulse', `tick ${st.tick}`).toBe(now);
          const drawn = pixels(layer(r.scene));
          expect(drawn.size, `tick ${st.tick}`).toBeGreaterThan(0); // at rest: the two ticks
          const zone = hand(zoneGeom(p, st.hero.x, st.hero.y, st.hero.aimX, st.hero.aimY)!, 1).map((q) => `${q.x},${q.y}`);
          if (now) {
            active++;
            if (st.events.some((e) => e.type === 'parry_start')) firsts++;
            expect(zone.filter((k) => !drawn.has(k)), `tick ${st.tick}: missing`).toEqual([]);
            const inZone = new Set(zone);
            expect([...drawn.keys()].filter((k) => !inZone.has(k)), `tick ${st.tick}: outside the zone`).toEqual([]);
            expect(Math.max(...[...drawn.values()].map((q) => q.a))).toBeCloseTo(soft ? PALM.soft : PALM.opacity, 5);
          } else expect(Math.max(...[...drawn.values()].map((q) => q.a))).toBeLessThanOrEqual(Math.fround(Math.max(PALM.tick, PALM.collapse)));
          if (st.events.some((e) => e.type === 'parry_start')) pulses++;
        }
        expect(pulses).toBeGreaterThan(5);
        expect(firsts).toBe(pulses);
        expect(active).toBeGreaterThanOrEqual(pulses * 5);
      }, 30_000);

  it('grows: the first ticks of a pulse show smaller hands on it, the smallest one gone first; none with low effects or reduced flashes', async () => {
    for (const settings of SETTINGS) {
      const r = await startScene(run(false, { idle: true, settings }));
      r.tick();
      const st = r.scene.sim.state;
      st.projectiles.length = 0;
      st.hero.parryStart = st.tick;
      const bone: number[] = [];
      for (let i = 0; i < 5; i++) {
        r.tick(); // (the pulse was put in after its own tick: these are its ticks 1 .. 5)
        st.projectiles.length = 0;
        expect(view(r.scene).info()!.phase).toBe('pulse');
        bone.push([...pixels(layer(r.scene)).values()].filter((q) => q.c === 0xd9d2c0).length);
      }
      if (Object.keys(settings).length) expect(new Set(bone).size, JSON.stringify(settings)).toBe(1);
      else {
        expect(bone[0]).toBeGreaterThan(bone[1]!);
        expect(bone[1]).toBeGreaterThan(bone[2]!);
        expect(bone[2]).toBeGreaterThan(bone[3]!);
        expect(bone[4]).toBe(bone[3]);
      }
    }
  });

  it('then shrinks and fades, dithered: it blocks no more; at rest only the two ticks at the ends of the zone are left', async () => {
    const r = await startScene(run(false, { idle: true }));
    r.tick();
    const st = r.scene.sim.state;
    const p = r.scene.sim.params;
    st.projectiles.length = 0;
    st.hero.parryStart = st.tick;
    const phases: string[] = [];
    const size: number[] = [];
    for (let i = 0; i < 40; i++) {
      r.tick();
      st.projectiles.length = 0;
      const phase = view(r.scene).info()!.phase;
      phases.push(phase);
      const px = pixels(layer(r.scene));
      if (phase === 'collapse') {
        size.push(px.size);
        // every other pixel only (the ticks aside)
        const body = [...px.keys()].map((k) => k.split(',').map(Number)).filter(([x, y]) => Math.hypot(x! + 0.5 - st.hero.x, y! + 0.5 - st.hero.y) < 30);
        expect(new Set(body.map(([x, y]) => (x! + y!) & 1)).size).toBe(1);
      }
      if (phase === 'idle') expect(px.size).toBeLessThanOrEqual(2 * PALM.tickPx);
    }
    expect(phases.filter((x) => x === 'pulse').length).toBe(parryActiveTicks(st, p) - 1); // (the pulse was put in after its own tick)
    expect(phases.filter((x) => x === 'collapse').length).toBe(PALM.collapseTicks);
    expect(size.every((n, i) => !i || n <= size[i - 1]!)).toBe(true);
    expect(size.at(-1)!).toBeLessThan(size[0]! * 0.6);
    expect(phases.at(-1)).toBe('idle');
  });

  it('the ticks at rest: 1 px wide, at both ends of the zone, faint; dimmer while the parry recovers', async () => {
    const r = await startScene(run(false, { idle: true }));
    r.tick();
    const st = r.scene.sim.state;
    const p = r.scene.sim.params;
    st.projectiles.length = 0;
    const h = st.hero;
    const look = (): number[] => {
      const px = pixels(layer(r.scene));
      expect(px.size).toBeLessThanOrEqual(2 * PALM.tickPx);
      expect(px.size).toBeGreaterThanOrEqual(2 * PALM.tickPx - 2);
      const g = zoneGeom(p, h.x, h.y, h.aimX, h.aimY)!;
      let [a, b] = [0, 0];
      for (const k of px.keys()) {
        const [x, y] = k.split(',').map(Number) as [number, number];
        const ang = Math.atan2(y + 0.5 - g.cy, x + 0.5 - g.cx);
        const d = Math.hypot(y + 0.5 - g.cy, x + 0.5 - g.cx);
        expect(d).toBeGreaterThan(g.r - PALM.tickPx - 1);
        expect(d).toBeLessThan(g.r + 1);
        if (Math.abs(norm(ang - g.start)) < 0.05) a++;
        if (Math.abs(norm(ang - g.end)) < 0.05) b++;
      }
      expect([a, b].every((n) => n >= PALM.tickPx - 1)).toBe(true);
      expect(a + b).toBe(px.size);
      return [...new Set([...px.values()].map((q) => Math.round(q.a * 1000) / 1000))];
    };
    expect(look()).toEqual([PALM.tick]);
    st.hero.parryStart = st.tick;
    for (let i = 0; i < parryActiveTicks(st, p) + PALM.collapseTicks; i++) {
      r.tick();
      st.projectiles.length = 0;
    }
    expect(parryCooldownLeft(st, p)).toBeGreaterThan(10);
    expect(look()).toEqual([PALM.tickDim]);
    while (parryCooldownLeft(st, p) > 0) {
      expect(look()).toEqual([PALM.tickDim]);
      r.tick();
      st.projectiles.length = 0;
    }
    expect(look()).toEqual([PALM.tick]);
    expect(PALM.tickDim).toBeLessThan(PALM.tick);
    expect(PALM.tick).toBeLessThanOrEqual(0.5);
  });

  it('goes dark round a threat in front of it, never gold against violet or red', async () => {
    for (const kind of ['orb_small', 'blade'] as const) {
      const r = await startScene(run(false, { idle: true }));
      r.tick();
      const st = r.scene.sim.state;
      st.projectiles.length = 0;
      const [x, y] = [st.hero.x + 24 * st.hero.aimX, st.hero.y + 24 * st.hero.aimY];
      st.projectiles.push(shot(st, { kind, parryable: kind !== 'blade', armor: kind === 'blade' ? 0 : 9, x, y }));
      st.hero.parryStart = st.tick;
      r.tick();
      const reach = (kind === 'blade' ? 8 : 3) + 3;
      const o = st.projectiles[0]!;
      const near = [...pixels(layer(r.scene))].filter(([k]) => { const [a, b] = k.split(',').map(Number) as [number, number]; return Math.hypot(a + 0.5 - Math.round(o.x), b + 0.5 - Math.round(o.y)) < reach; });
      expect(near.length).toBeGreaterThan(60);
      for (const [k, q] of near) expect(PALM_SHADED.includes(q.c), `${kind} ${k}: ${q.c.toString(16)}`).toBe(true);
    }
  });

  it('is his only parry look: no golden shield, no violet arc; the Knight keeps his, the Wisp and the Mage have neither', async () => {
    for (const fx of [false, true])
      for (const hero of ['knight', 'wisp', 'mage', 'monk'] as const) {
        const r = await startScene(run(fx, { hero }));
        for (let i = 0; i < 200; i++) r.tick();
        const s = r.scene as unknown as { palm: unknown; fx2?: { shield: { info(): unknown } } };
        const arc = r.scene.drawList().find((o) => o.type === 'Graphics' && o.depth === 999.5 && o.cmds.length > 0);
        expect(!!s.palm, hero).toBe(hero === 'monk');
        expect(!!s.fx2?.shield.info(), hero).toBe(fx && hero === 'knight');
        expect(!!arc, hero).toBe(!fx && hero === 'knight');
      }
  });

  it('is chosen by the sim hero, not by a borrowed skin', async () => {
    const knight = await startScene(run(false, { hero: 'knight', preview: { features: NEW, skin: 'monk' } }));
    const monk = await startScene(run(false, { preview: { features: NEW, skin: 'knight' } }));
    for (const r of [knight, monk]) r.tick();
    expect((knight.scene as unknown as { palm: unknown }).palm).toBeNull();
    expect(view(monk.scene).info()).not.toBeNull();
  });

  it('props over a pulse turn translucent (not over the ticks at rest); dead or in a new run nothing of it is left', async () => {
    const r = await startScene(run(false, { idle: true }));
    r.tick();
    const st = r.scene.sim.state;
    st.projectiles.length = 0;
    expect(view(r.scene).propBox()).toBeNull();
    st.hero.parryStart = st.tick;
    r.tick();
    const box = view(r.scene).propBox()!;
    const g = zoneGeom(r.scene.sim.params, st.hero.x, st.hero.y, st.hero.aimX, st.hero.aimY)!;
    for (const a of [g.start, (g.start + g.end) / 2, g.end]) {
      const [x, y] = [g.cx + Math.cos(a) * (g.r - 1), g.cy + Math.sin(a) * (g.r - 1)];
      expect(box[0]! <= x && x <= box[2]! && box[1]! <= y && y <= box[3]!).toBe(true);
    }
    expect(box[4]).toBe(-1); // on the floor: behind every prop
    st.projectiles.push(shot(st, { kind: 'blade', parryable: false, radius: 7, x: st.hero.x, y: st.hero.y }));
    r.tick();
    expect(st.alive).toBe(false);
    r.tick();
    expect(layer(r.scene)).toBeUndefined();
    expect(view(r.scene).propBox()).toBeNull();
    (r.scene as unknown as { newRun(): void }).newRun();
    r.tick();
    expect(view(r.scene).info()!.phase).toBe('idle');
  });
});
