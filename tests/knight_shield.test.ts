/**
 * The golden magic shield of an arc hero (src/render/knightShield.ts, knightShieldView.ts; only with effects v2): its band
 * is the sim's parry zone, it is there exactly while the sim parries, and it never hides what matters. First the pure
 * geometry, then the real GameScene on tests/fake_phaser.ts.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { FEATURES } from '../src/data/features';
import { HEROES, type HeroDef } from '../src/data/heroes';
import { dailySeed } from '../src/daily';
import { arcGeom, type ArcGeom } from '../src/render/knightArc';
import {
  bandPixels, bashPixels, COL, collapseK, COLORS, pickSector, PixelBuf, SHADED, SHIELD, shieldBob, shieldFill, shieldPhase, shieldPixels, ShieldPose, SHIELD_ART, tickPixels,
} from '../src/render/knightShield';
import { FX_DEPTH } from '../src/render/fxV2';
import { makeParams } from '../src/sim/params';
import { inParryZone } from '../src/sim/parryZone';
import { createState, isParryActive, parryActiveTicks, parryCooldownLeft } from '../src/sim/sim';
import type { Projectile, SimState } from '../src/sim/state';
import { save } from '../src/storage';
import { fakeBrowser, type FakeObject } from './fake_phaser';
import { startScene, type LookRun, type Scene } from './look_tools';

vi.mock('phaser', async () => ({ default: (await import('./fake_phaser')).Phaser }));
beforeAll(() => fakeBrowser());

const K = HEROES.knight;
const DEG = Math.PI / 180;
const norm = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
/** Another arc hero than the Knight: a changed HeroDef changes the shield. */
const withArc = (arcDegrees: number, radius = K.parry.radius): HeroDef => ({ ...K, parry: { ...K.parry, arcDegrees, radius } });
const ARCS: [string, HeroDef][] = [['the Knight', K], ['90 degrees', withArc(90)], ['a wide arc', withArc(220, 26)]];
interface Px { x: number; y: number; col: number; a: number }
const list = (b: PixelBuf): Px[] => Array.from({ length: b.n }, (_, i) => ({ x: b.x[i]!, y: b.y[i]!, col: b.col[i]!, a: b.a[i]! }));
const band = (g: ArcGeom): Px[] => {
  const b = new PixelBuf();
  bandPixels(b, g, (g.end - g.start) / 2, g.r, 1, false, false);
  expect(b.n).toBeLessThan(PixelBuf.CAP);
  return list(b);
};
const PLACES = [[240, 135], [240.3, 135.7], [200.9, 100.1]] as const;

describe('the band of a parry is the sim zone', () => {
  for (const [name, def] of ARCS)
    it(`${name}: it spans aim -+ arc / 2 at the parry radius, for every aim and sub-pixel position`, () => {
      const p = { ...makeParams('hard', 'knight'), parryRadius: def.parry.radius, parryArcDegrees: def.parry.arcDegrees };
      const half = (def.parry.arcDegrees / 2) * DEG;
      for (let deg = 0; deg < 360; deg += 7)
        for (const [hx, hy] of PLACES) {
          const [ax, ay] = [Math.cos(deg * DEG), Math.sin(deg * DEG)];
          const g = arcGeom(def, hx, hy, ax, ay)!;
          let [lo, hi, far] = [0, 0, 0];
          for (const q of band(g)) {
            const [dx, dy] = [q.x + 0.5 - hx, q.y + 0.5 - hy];
            const off = norm(Math.atan2(dy, dx) - deg * DEG);
            const d = Math.hypot(dx, dy);
            // no pixel claims more than the zone (its nominal edge, without the size of the projectile)
            expect(d).toBeLessThanOrEqual(g.r + 1e-9);
            expect(Math.abs(off)).toBeLessThanOrEqual(half + 1e-9);
            [lo, hi, far] = [Math.min(lo, off), Math.max(hi, off), Math.max(far, d)];
          }
          // and it reaches both endpoints of arcGeom and its radius to within a pixel (its diagonal)
          const px = Math.SQRT2 / g.r;
          expect(Math.abs(norm(lo + deg * DEG - g.start))).toBeLessThan(px);
          expect(Math.abs(norm(hi + deg * DEG - g.end))).toBeLessThan(px);
          expect(far).toBeGreaterThan(g.r - 1);
        }
      if (def !== K) return;
      const g = arcGeom(K, 240.3, 135.7, 0.6, 0.8)!;
      for (const q of band(g)) expect(inParryZone(240.3, 135.7, 0.6, 0.8, q.x + 0.5, q.y + 0.5, 0.001, p)).toBeGreaterThanOrEqual(0);
    });

  it('has no hole: every whole pixel along the zone between its ends is there, each once', () => {
    for (const [, def] of ARCS)
      for (let deg = 0; deg < 360; deg += 11) {
        const g = arcGeom(def, 240.3, 135.7, Math.cos(deg * DEG), Math.sin(deg * DEG))!;
        const px = band(g);
        const keys = new Set(px.map((q) => `${q.x},${q.y}`));
        expect(keys.size).toBe(px.length);
        for (let a = g.start + 0.06; a < g.end - 0.06; a += 0.02) {
          const [x, y] = [Math.floor(g.cx + Math.cos(a) * (g.r - 2)), Math.floor(g.cy + Math.sin(a) * (g.r - 2))];
          expect(keys.has(`${x},${y}`), `${deg} deg at ${a}`).toBe(true);
        }
      }
  });

  it('the two ticks at rest lie at the ends of the same zone', () => {
    for (const [, def] of ARCS)
      for (let deg = 0; deg < 360; deg += 13) {
        const g = arcGeom(def, 240.3, 135.7, Math.cos(deg * DEG), Math.sin(deg * DEG))!;
        for (const end of [g.start, g.end]) {
          const b = new PixelBuf();
          tickPixels(b, g, end, SHIELD.tickAlpha);
          expect(b.n).toBeGreaterThanOrEqual(SHIELD.tickPx - 1);
          expect(b.n).toBeLessThanOrEqual(SHIELD.tickPx);
          for (const q of list(b)) {
            // the pixel holds a point of the zone's side
            const [dx, dy] = [q.x + 0.5 - g.cx, q.y + 0.5 - g.cy];
            expect(Math.abs(Math.sin(norm(Math.atan2(dy, dx) - end))) * Math.hypot(dx, dy)).toBeLessThanOrEqual(Math.SQRT1_2 + 1e-9);
            expect(Math.hypot(dx, dy)).toBeLessThanOrEqual(g.r + Math.SQRT1_2);
          }
        }
      }
  });
});

describe('when it is there', () => {
  const state = (o: Partial<SimState['hero']> = {}, tick = 1000): SimState => {
    const st = createState(1, 'hard', 'knight');
    st.tick = tick;
    Object.assign(st.hero, o);
    return st;
  };
  const p = makeParams('hard', 'knight');

  it('the band stands exactly while the sim parries, with every ember charge, then shrinks for 6 to 10 ticks and is gone', () => {
    expect(SHIELD.collapseTicks).toBeGreaterThanOrEqual(6);
    expect(SHIELD.collapseTicks).toBeLessThanOrEqual(10);
    const windows = new Set<number>();
    for (let charges = 0; charges <= 6; charges++) {
      const st = state({}, 100);
      st.emberCharges = charges;
      st.hero.parryStart = 100;
      const active = parryActiveTicks(st, p);
      windows.add(active);
      for (let age = 0; age < active + SHIELD.collapseTicks + 5; age++) {
        st.tick = 100 + age;
        const phase = shieldPhase(st, p);
        expect(phase === 'pulse', `age ${age}`).toBe(isParryActive(st, p));
        expect(phase).toBe(age < active ? 'pulse' : age < active + SHIELD.collapseTicks ? 'collapse' : 'idle');
        if (phase === 'collapse') expect([collapseK(st, p) > 0, collapseK(st, p) < 1]).toEqual([true, true]);
      }
    }
    expect(windows.size).toBeGreaterThan(1);
  });

  it('at rest it is full when the parry is ready, dim right after a pulse, and fills back without a step down', () => {
    const st = state({ parryStart: 100 }, 100);
    let last = -1;
    for (; parryCooldownLeft(st, p) > 0; st.tick++) {
      const f = shieldFill(st, p);
      expect(f).toBeGreaterThanOrEqual(last);
      expect(f).toBeLessThan(1);
      last = f;
    }
    expect(last).toBeGreaterThan(0.95);
    expect(shieldFill(st, p)).toBe(1);
    // drawn: the full one has no dim pixel; half of it has as many rows of each; none is brighter than ready
    const art = SHIELD_ART[2]!;
    const alphas = (fill: number): number[] => {
      const b = new PixelBuf();
      shieldPixels(b, art, 0, 0, fill, SHIELD.opacity);
      return list(b).map((q) => q.a);
    };
    const near = (v: number, a: number): boolean => Math.abs(v - a) < 1e-6;
    expect(alphas(1).every((a) => near(a, SHIELD.opacity))).toBe(true);
    expect(alphas(0).every((a) => near(a, SHIELD.opacity * SHIELD.dim))).toBe(true);
    const half = alphas(0.5);
    expect(half.slice(0, 20).every((a) => near(a, SHIELD.opacity * SHIELD.dim)) && half.slice(-10).every((a) => near(a, SHIELD.opacity))).toBe(true);
  });

  it('the bob is one pixel, slow, and none with reduced motion', () => {
    const seen = Array.from({ length: 2 * SHIELD.bobTicks }, (_, t) => shieldBob(t, false));
    expect(new Set(seen)).toEqual(new Set([0, 1]));
    expect(seen.filter((v, i) => i && v !== seen[i - 1]).length).toBeLessThanOrEqual(4);
    expect(Array.from({ length: 200 }, (_, t) => shieldBob(t, true)).every((v) => v === 0)).toBe(true);
  });
});

describe('the picture', () => {
  const RESERVED = [0x9b6bff, 0x3d2a78, 0xd12b3a, 0x6e1423, 0x3fd0c9]; // violet = parry it, blood = do not, teal = slow time

  it('is about as large as the Knight, gold with a dark outline, and has no reserved colour', () => {
    for (const art of SHIELD_ART) {
      expect(art.h).toBeGreaterThanOrEqual(20);
      expect(art.h).toBeLessThanOrEqual(24);
      const n = (c: number): number => art.col.reduce((k, v) => k + (v === c ? 1 : 0), 0);
      expect(n(COL.outline)).toBeGreaterThan(40);
      expect(n(COL.gold) + n(COL.amber) + n(COL.field)).toBeGreaterThan(n(COL.bone));
      expect(n(COL.gold)).toBeGreaterThan(n(COL.amber));
    }
    for (const c of COLORS) {
      expect(RESERVED).not.toContain(c);
      const [r, b] = [c >> 16, c & 255];
      if (c !== COLORS[COL.outline]) expect(r, c.toString(16)).toBeGreaterThan(b); // warm
    }
  });

  it('a violet or red body in front of it keeps its contrast: the shield is dark there (at 85%, the strongest of the three)', () => {
    const lin = (v: number): number => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
    const lum = (c: number): number => 0.2126 * lin(c >> 16) + 0.7152 * lin((c >> 8) & 255) + 0.0722 * lin(c & 255);
    const over = (c: number, floor: number, a: number): number => [16, 8, 0].reduce((s, k) => s + (Math.round(((c >> k) & 255) * a + ((floor >> k) & 255) * (1 - a)) << k), 0);
    const FLOOR = 0x262e3d; // stone_dark, the lightest tone the floor may have
    for (const [body, need] of [[0x9b6bff, 3], [0xd12b3a, 2.5]] as const)
      for (const art of SHIELD_ART) {
        let light = 0;
        for (const c of art.col) light += lum(over(COLORS[SHADED[c]!]!, FLOOR, 0.85));
        expect((lum(body) + 0.05) / (light / art.col.length + 0.05)).toBeGreaterThan(need);
      }
  });

  it('the eight views are mirrored in pairs, never turned', () => {
    const rows = (i: number, flip: boolean): string => {
      const { dx, dy, col } = SHIELD_ART[i]!;
      const [lo, hi] = [Math.min(...dx), Math.max(...dx)];
      return Array.from(dx, (x, k) => `${flip ? hi - x : x - lo},${dy[k]!},${col[k]!}`).sort().join(' ');
    };
    for (const [a, b] of [[0, 4], [1, 3], [5, 7]] as const) expect(rows(a, false)).toBe(rows(b, true));
    expect(new Set([0, 1, 2, 6, 7].map((i) => rows(i, false))).size).toBe(5);
  });

  it('does not tremble: an aim that shakes at a border between two views or two pixels changes nothing', () => {
    for (let deg = 0; deg < 360; deg += 0.5) {
      const pose = new ShieldPose();
      pose.tick(Math.cos(deg * DEG), Math.sin(deg * DEG));
      const at = `${pose.sector} ${pose.x} ${pose.y}`;
      const seen = new Set<string>();
      for (let i = 0; i < 40; i++) {
        const a = (deg + (i % 2 ? 0.4 : -0.4)) * DEG;
        pose.tick(Math.cos(a), Math.sin(a));
        if (i > 1) seen.add(`${pose.sector} ${pose.x} ${pose.y}`);
      }
      expect(seen.size, `${deg} deg, was ${at}`).toBe(1);
    }
  });

  it('a steady turn passes all eight views in order, and a bad aim keeps the last one', () => {
    let s = -1;
    const seen: number[] = [];
    for (let deg = 0; deg <= 360; deg++) {
      const n = pickSector(s, Math.cos(deg * DEG), Math.sin(deg * DEG));
      if (n !== s) seen.push(n);
      s = n;
    }
    expect(seen).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 0]);
    expect(pickSector(3, NaN, 0)).toBe(3);
    expect(pickSector(-1, NaN, NaN)).toBe(0);
    const pose = new ShieldPose();
    pose.tick(1, 0);
    pose.tick(NaN, NaN);
    expect([pose.sector, pose.x, pose.y]).toEqual([0, 17, -7]);
  });

  it('never covers the hurtbox: neither the shield, nor the band, nor the bash', () => {
    for (let deg = 0; deg < 360; deg += 3) {
      const [ax, ay] = [Math.cos(deg * DEG), Math.sin(deg * DEG)];
      const pose = new ShieldPose();
      pose.tick(ax, ay);
      const b = new PixelBuf();
      for (const bob of [0, 1]) shieldPixels(b, SHIELD_ART[pose.sector]!, pose.x, pose.y + bob, 1, 1);
      const g = arcGeom(K, 0, 0, ax, ay)!;
      bandPixels(b, g, (g.end - g.start) / 2, g.r, 1, false, false);
      for (let age = 0; age < SHIELD.bashTicks; age++) bashPixels(b, 0, 0, Math.atan2(ay, ax), g.r, age);
      for (const q of list(b)) expect(Math.hypot(q.x + 0.5, q.y + 0.5), `${deg} deg`).toBeGreaterThan(3);
    }
  });

  it('the bash points along the aim, moves outwards and ends', () => {
    for (let deg = 0; deg < 360; deg += 15) {
      const far = [0, 3, 6].map((age) => {
        const b = new PixelBuf();
        bashPixels(b, 0, 0, deg * DEG, K.parry.radius, age, false);
        const px = list(b);
        expect(px.length).toBeGreaterThan(10);
        const m = px.reduce((s, q) => [s[0] + q.x + 0.5, s[1] + q.y + 0.5] as [number, number], [0, 0] as [number, number]);
        expect(Math.abs(norm(Math.atan2(m[1], m[0]) - deg * DEG))).toBeLessThan(0.12);
        return Math.hypot(...m) / px.length;
      });
      expect(far[0]!).toBeLessThan(far[1]!);
      expect(far[1]!).toBeLessThan(far[2]!);
    }
    const b = new PixelBuf();
    bashPixels(b, 0, 0, 0, K.parry.radius, SHIELD.bashTicks - 1, false);
    expect(b.n).toBe(0); // (the last frame is chips only, and reduced motion has none)
  });
});

describe('in the game', () => {
  const run = (fx: boolean, extra: Partial<LookRun> = {}): LookRun => ({ seed: dailySeed('2026-11-02'), hero: 'knight', preview: { features: FEATURES, fx }, ...extra });
  const shield = (s: Scene): FakeObject | undefined => s.drawList().find((o) => o.type === 'Graphics' && o.depth === FX_DEPTH.shield);
  const oldArc = (s: Scene): FakeObject | undefined => s.drawList().find((o) => o.type === 'Graphics' && o.depth === 999.5);
  const cmds = (o?: FakeObject): (readonly unknown[])[] => (o?.cmds ?? []) as (readonly unknown[])[];
  const rects = (o?: FakeObject): number => cmds(o).filter((c) => c[0] === 'fillRect').length;
  const opaque = (o?: FakeObject): number => cmds(o).filter((c) => c[0] === 'fillStyle' && c[2] === 1).length;
  type View = { info(): { geom: ArcGeom; phase: string } | null; propBox(): number[] | null };
  const view = (s: Scene): View => (s as unknown as { fx2: { shield: View } }).fx2.shield;
  const shot = (st: SimState, o: Partial<Projectile>): Projectile => ({
    id: 90000 + st.tick, kind: 'orb_small', x: 0, y: 0, vx: 0, vy: 0, radius: 4, parryable: true, born: st.tick - 60, speed: 0, homing: 0, turnC: 1, turnS: 0,
    expires: -1, fadeEnd: -1, boss: 0, armor: 0, crackedBy: -1, safeUntil: -1, ...o,
  });

  it('with effects v2 off the old arc is drawn and no shield; on: the shield and no arc; the Wisp has neither', async () => {
    const off = await startScene(run(false));
    const on = await startScene(run(true));
    const wisp = await startScene(run(true, { hero: 'wisp' }));
    for (let i = 0; i < 400; i++) {
      for (const r of [off, on, wisp]) r.tick();
      if (!on.scene.sim.state.alive) break;
      expect(rects(oldArc(off.scene))).toBeGreaterThan(20);
      expect(shield(off.scene)).toBeUndefined();
      expect(rects(oldArc(on.scene))).toBe(0);
      expect(rects(shield(on.scene))).toBeGreaterThan(20);
      expect(rects(shield(wisp.scene))).toBe(0);
      expect(view(wisp.scene).propBox()).toBeNull();
    }
  });

  it('lies under every threat, telegraph, pickup, prop and the hero', async () => {
    const r = await startScene(run(true, { startWave: 4 }));
    for (let i = 0; i < 900 && r.scene.sim.state.alive; i++) {
      r.tick();
      for (const o of r.scene.drawList()) if (/^(orb_|rune_|wraith_|blade_|blood_|pickup_|portal_|knight_|shade_|stalker_)/.test(o.frame)) expect(o.depth, o.frame).toBeGreaterThan(FX_DEPTH.shield);
    }
  });

  for (const settings of [{}, { effects: 'low' }, { reducedFlashes: true }] as Record<string, unknown>[])
    it(`the band is whole on the first tick of a pulse and there while it lasts; the bash only after a kill (${JSON.stringify(settings)})`, async () => {
      const r = await startScene(run(true, { settings }));
      let [pulses, kills, whiffs, active] = [0, 0, 0, false];
      let killed = false;
      let bashed = false;
      const seen = { hit: 0, whiff: 0 };
      const close = (): void => {
        if (!pulses) return;
        if (killed) [kills, seen.hit] = [kills + 1, seen.hit + (bashed ? 1 : 0)];
        else [whiffs, seen.whiff] = [whiffs + 1, seen.whiff + (bashed ? 1 : 0)];
      };
      for (let i = 0; i < 2400 && r.scene.sim.state.alive; i++) {
        const st = r.tick();
        const p = r.scene.sim.params;
        if (st.events.some((e) => e.type === 'parry_start')) {
          close();
          [pulses, killed, bashed] = [pulses + 1, false, false];
        }
        if (st.events.some((e) => e.type === 'parry_hit')) killed = true;
        const now = isParryActive(st, p);
        const o = shield(r.scene);
        expect(view(r.scene).info()!.phase === 'pulse').toBe(now);
        const alpha = Math.fround(settings.reducedFlashes ? SHIELD.bandSoft : SHIELD.band);
        const strong = cmds(o).some((c) => c[0] === 'fillStyle' && Math.abs(Number(c[2]) - alpha) < 1e-6);
        expect(strong, `tick ${st.tick}`).toBe(now);
        if (opaque(o)) bashed = true;
        active ||= now;
      }
      close();
      expect(active && kills > 5).toBe(true);
      expect(seen.whiff).toBe(0);
      expect(seen.hit).toBe(Object.keys(settings).length ? 0 : kills);
      expect(whiffs + kills).toBe(pulses);
    });

  it('a whiff has a band, its collapse and nothing else', async () => {
    const r = await startScene(run(true, { idle: true }));
    r.tick();
    const st = r.scene.sim.state;
    st.projectiles.length = 0;
    st.hero.parryStart = st.tick;
    const phases: string[] = [];
    for (let i = 0; i < 30; i++) {
      r.tick();
      st.projectiles.length = 0;
      phases.push(view(r.scene).info()!.phase);
      expect(opaque(shield(r.scene))).toBe(0);
    }
    const active = parryActiveTicks(st, r.scene.sim.params);
    expect(phases.filter((x) => x === 'pulse').length).toBe(active - 1); // (the pulse was put in after its own tick)
    expect(phases.filter((x) => x === 'collapse').length).toBe(SHIELD.collapseTicks);
    expect(phases[29]).toBe('idle');
  });

  it('goes dark round a threat and the pickup in front of it', async () => {
    const r = await startScene(run(true, { idle: true }));
    for (let i = 0; i < 5; i++) r.tick();
    const st = r.scene.sim.state;
    const bright = [COLORS[COL.gold], COLORS[COL.amber], COLORS[COL.bone]];
    const { x, y } = st.hero;
    st.projectiles.push(shot(st, { x: x + 34, y: y - 7, vx: -0.6 }));
    let checked = 0;
    for (let i = 0; i < 12; i++) {
      r.tick();
      const o = st.projectiles.find((q) => q.id > 90000);
      if (!o) break;
      let col = 0;
      for (const c of cmds(shield(r.scene))) {
        if (c[0] === 'fillStyle') col = Number(c[1]);
        if (c[0] !== 'fillRect' || !bright.includes(col)) continue;
        for (let k = 0; k < Number(c[3]); k++) {
          checked++;
          expect(Math.hypot(Number(c[1]) + k + 0.5 - Math.round(o.x), Number(c[2]) + 0.5 - Math.round(o.y))).toBeGreaterThan(7);
        }
      }
    }
    expect(checked).toBeGreaterThan(100);
  });

  it('is frozen while nothing ticks, follows a control at once, and is redrawn only when something changed', async () => {
    const r = await startScene(run(true));
    while (view(r.scene).info()?.phase !== 'pulse') r.tick();
    const before = JSON.stringify(cmds(shield(r.scene)));
    const g = shield(r.scene) as unknown as { clear(): unknown };
    const clear = vi.spyOn(g, 'clear');
    for (let i = 0; i < 20; i++) r.tick(0); // frames without a tick, as in a pause or on a fast display
    expect(clear).not.toHaveBeenCalled();
    expect(JSON.stringify(cmds(shield(r.scene)))).toBe(before);
    save().settings.reducedFlashes = true;
    r.tick(0);
    expect(JSON.stringify(cmds(shield(r.scene)))).not.toBe(before);
    save().settings.reducedFlashes = false;
  });

  it('dead: nothing is left of it, and a new run starts with a clean one', async () => {
    const r = await startScene(run(true));
    const st = (): SimState => r.scene.sim.state;
    while (!st().events.some((e) => e.type === 'parry_hit')) r.tick();
    for (let i = 0; i < 90 && st().alive; i++) {
      st().projectiles.push(shot(st(), { kind: 'blade', parryable: false, radius: 5, x: st().hero.x, y: st().hero.y, id: 91000 + i }));
      r.tick();
    }
    expect(st().alive).toBe(false);
    for (let i = 0; i < 40; i++) {
      expect(rects(shield(r.scene))).toBe(0);
      expect(view(r.scene).info()).toBeNull();
      expect(view(r.scene).propBox()).toBeNull();
      r.tick();
    }
  });

  it('a prop over the shield turns translucent, as one over the hero', async () => {
    const r = await startScene(run(true, { idle: true }));
    const props = (r.scene as unknown as { props: { s: FakeObject; x0: number; y0: number; x1: number; y1: number; fade: number }[] }).props;
    const q = props.find((o) => o.y1 - o.y0 < 60 && o.x0 > 70 && o.x1 < 400 && o.y0 > 60 && o.y1 < 210)!;
    const st = r.scene.sim.state;
    // he stands below it and looks up at it: it is behind him, but the shield on the floor is behind it
    Object.assign(st.hero, { x: (q.x0 + q.x1) / 2, y: q.y1 + 14, aimX: 0, aimY: -1 });
    for (let i = 0; i < 20; i++) {
      st.projectiles.length = 0;
      r.tick();
    }
    expect(q.s.alpha).toBeCloseTo(q.fade, 5);
  });
});
