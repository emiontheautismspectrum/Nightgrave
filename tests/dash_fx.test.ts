/**
 * The dash of the Knight (the shield ram) and of the Monk (the ink cloud): src/render/dashFx.ts, dashArt.ts, dashFxView.ts.
 * They are drawn only while FEATURES.newHeroes is on; the describe block at the end holds both states of the flag.
 * First the pure half, then the real GameScene on tests/fake_phaser.ts. (What a dash DOES is the sim's and is not here.)
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import atlas from '../assets/atlas/nightgrave.json';
import { FEATURES, withFeatures } from '../src/data/features';
import type { HeroId } from '../src/data/heroes';
import { CLOUDS, INK, SMALL_CLOUD } from '../src/render/dashArt';
import { cloudAt, cloudBody, cloudFloor, DASH_FX, DASH_COLORS, DashTrack, ghostAt, ramFloor, ramShield, ramShown } from '../src/render/dashFx';
import { DashFxView } from '../src/render/dashFxView';
import { PixelBuf } from '../src/render/heroPixels';
import { spriteHalf } from '../src/render/keepOut';
import { SHIELD_ART } from '../src/render/shieldArt';
import { makeParams, type SimParams } from '../src/sim/params';
import { clampToArena, isDashing, isInvulnerable, Sim } from '../src/sim/sim';
import type { Caster, Projectile, SimState } from '../src/sim/state';
import { fakeBrowser, type FakeObject } from './fake_phaser';
import { describeObject, startScene, type LookRun, type Scene } from './look_tools';
import { decode } from './png';

vi.mock('phaser', async () => ({ default: (await import('./fake_phaser')).Phaser }));
beforeAll(() => fakeBrowser());

const NEW = withFeatures('newHeroes');
const DEG = Math.PI / 180;
const EIGHT = [0, 45, 90, 135, 180, 225, 270, 315];
type Dasher = 'knight' | 'monk';
interface Px { x: number; y: number; col: number; a: number }
const list = (b: PixelBuf): Px[] => Array.from({ length: b.n }, (_, i) => ({ x: b.x[i]!, y: b.y[i]!, col: b.col[i]!, a: b.a[i]! }));
const key = (q: { x: number; y: number }): string => `${q.x},${q.y}`;
const box = (px: { x: number; y: number }[]): [number, number, number, number] => [Math.min(...px.map((q) => q.x)), Math.min(...px.map((q) => q.y)), Math.max(...px.map((q) => q.x)) + 1, Math.max(...px.map((q) => q.y)) + 1];

/** A dash in the real sim (no threats), tick by tick: what is drawn after each of them. */
interface Shot { age: number; x: number; y: number; dashing: boolean; safe: boolean; ram: boolean; body: Px[]; floor: Px[]; track: DashTrack; st: SimState; place: ReturnType<typeof cloudAt>; ghosts: ([number, number, number] | null)[] }
function play(hero: Dasher, deg: number, o: { at?: [number, number]; steady?: boolean; ticks?: number; params?: Partial<SimParams>; after?: (st: SimState, age: number) => void } = {}): Shot[] {
  const sim = new Sim(1, 'hard', { hero, features: NEW, spawner: false });
  const p = Object.assign(sim.params, o.params);
  const st = sim.state;
  const t = new DashTrack();
  [st.hero.x, st.hero.y] = clampToArena(...(o.at ?? [240, 135]), p); // (where a hero can stand)
  const move = { cursor: false, mx: Math.round(Math.cos(deg * DEG) * 100), my: Math.round(Math.sin(deg * DEG) * 100), buttons: 0 };
  t.follow(st, p);
  const out: Shot[] = [];
  for (let i = 0; i < (o.ticks ?? 40); i++) {
    sim.step(i ? { ...move, mx: 0, my: 0 } : { ...move, buttons: 2 });
    o.after?.(st, i + 1);
    t.follow(st, p);
    const draw = (f: (b: PixelBuf) => void): Px[] => {
      const b = new PixelBuf();
      f(b);
      expect(b.n).toBeLessThan(PixelBuf.CAP);
      return list(b);
    };
    out.push({
      age: st.tick - st.hero.dashStart, x: Math.round(st.hero.x), y: Math.round(st.hero.y), dashing: isDashing(st, p), safe: isInvulnerable(st, p), track: t, st, place: cloudAt(st, p, t), ghosts: [0, 1].map((k) => { const g = ghostAt(st, t, k); return g && [g.x, g.y, g.a]; }), ram: hero === 'knight' && ramShown(st, p, t),
      body: draw((b) => (hero === 'knight' ? ramShield(b, st, p, t) : cloudBody(b, st, p, t, !!o.steady))),
      floor: draw((b) => (o.steady && hero === 'knight' ? undefined : hero === 'knight' ? ramFloor(b, st, p, t) : cloudFloor(b, st, p, t, !!o.steady))),
    });
  }
  return out;
}
const MONK = makeParams('hard', 'monk', NEW);
const KNIGHT = makeParams('hard', 'knight');

describe('the shield ram', () => {
  it('comes forward within 3 ticks to 14 px ahead of him, in all eight directions, and travels with him', () => {
    for (const deg of EIGHT) {
      const shots = play('knight', deg);
      const art = SHIELD_ART[deg / 45]!;
      const ahead = shots.filter((s) => s.dashing).map((s) => {
        expect(s.body, `${deg} deg, tick ${s.age}`).toHaveLength(art.col.length); // the whole shield, solid
        expect(new Set(s.body.map((q) => q.a))).toEqual(new Set([1]));
        const b = box(s.body);
        const [dx, dy] = [b[0] + (art.w >> 1) - s.x, b[1] + (art.h >> 1) - s.y - DASH_FX.chest];
        expect(Math.abs(dx * Math.sin(deg * DEG) - dy * Math.cos(deg * DEG))).toBeLessThan(1); // on the line of the dash
        return dx * Math.cos(deg * DEG) + dy * Math.sin(deg * DEG);
      });
      expect(ahead[0]!).toBeGreaterThan(3);
      expect(ahead[1]!).toBeGreaterThan(ahead[0]!);
      for (const d of ahead.slice(2)) expect(Math.abs(d - 14), `${deg} deg`).toBeLessThan(0.8);
    }
  });

  it('is behind his body exactly when he dashes up the screen', () => {
    for (const deg of EIGHT) expect(play('knight', deg, { ticks: 1 })[0]!.track.behind, `${deg}`).toBe([225, 270, 315].includes(deg));
  });

  it('when the dash is over it fades where it stopped, within 6 ticks, also when he walks on', () => {
    const shots = play('knight', 0, { after: (st, age) => { if (age > KNIGHT.dashTicks) st.hero.x += 5; } });
    const over = shots.filter((s) => !s.dashing);
    const last = shots.filter((s) => s.dashing).at(-1)!;
    const at = box(over[0]!.body);
    expect(at[0] - box(last.body)[0]).toBe(over[0]!.x - last.x); // (the last step of the dash)
    let a = 1;
    for (const s of over.slice(0, 6)) {
      expect(box(s.body)).toEqual(at);
      expect(s.body[0]!.a).toBeLessThan(a);
      a = s.body[0]!.a;
      expect(s.ram).toBe(true);
    }
    expect(a).toBeGreaterThan(0);
    for (const s of over.slice(6)) expect([s.body.length, s.ram]).toEqual([0, false]);
  });

  it('behind him: short speed lines, strokes where the air splits, dust that stays on the floor; no arc, ring or glow', () => {
    for (const deg of EIGHT) {
      const [ux, uy] = [Math.cos(deg * DEG), Math.sin(deg * DEG)];
      const shots = play('knight', deg);
      const mid = shots[6]!;
      const along = mid.floor.map((q) => (q.x - mid.x) * ux + (q.y - mid.y - DASH_FX.chest) * uy);
      expect(along.filter((d) => d < -9).length, `${deg} deg: lines`).toBeGreaterThan(25);
      expect(Math.min(...along)).toBeGreaterThan(-60);
      expect(along.filter((d) => d > 9).length, `${deg} deg: strokes`).toBeGreaterThan(5);
      expect(Math.max(...along)).toBeLessThan(14 + 16);
      for (const s of shots) expect(s.floor.every((q) => q.a <= 0.85)).toBe(true);
      // what is left when the dash is over is dust: it does not move, it only gets less, and it lies along the way he came
      const left = shots.filter((s) => s.age > KNIGHT.dashTicks);
      expect(left[0]!.floor.length, `${deg} deg: dust`).toBeGreaterThan(5);
      for (let i = 1; i < left.length; i++) {
        const had = new Set(left[i - 1]!.floor.map(key));
        expect(left[i]!.floor.every((q) => had.has(key(q)))).toBe(true);
      }
      expect(left.at(-1)!.floor).toEqual([]);
    }
  });

  it('two faint silhouettes stand where he was 2 and 4 ticks ago, and are gone soon after the dash', () => {
    const all = play('knight', 0, { ticks: 24 });
    const xs = [240, ...all.map((s) => s.x)];
    const shots = all.map((s) => s.ghosts);
    expect(shots[0]).toEqual([null, null]);
    for (let i = 4; i < 11; i++) {
      expect([shots[i]![0]![0], shots[i]![1]![0]]).toEqual([xs[i + 1 - 2], xs[i + 1 - 4]]);
      expect(shots[i]![0]![2]).toBeLessThanOrEqual(0.4);
      expect(shots[i]![1]![2]).toBeLessThan(shots[i]![0]![2]);
    }
    for (const s of shots.slice(KNIGHT.dashTicks + 4)) expect(s).toEqual([null, null]);
  });

  it('a wall that stops him ends the lines and the strokes at once: only dust and the shield are left', () => {
    for (const at of [[430, 135], [405, 135]] as [number, number][]) {
      const shots = play('knight', 0, { at });
      const stop = shots.findIndex((s, i) => i > 0 && s.x === shots[i - 1]!.x);
      expect(stop).toBeLessThan(KNIGHT.dashTicks - 2);
      for (const s of shots.slice(stop)) for (const q of s.floor) expect(q.y, `from ${at[0]}, tick ${s.age}`).toBeGreaterThanOrEqual(s.y); // (at his feet, not behind his back)
      expect(shots[KNIGHT.dashTicks - 2]!.body.length).toBeGreaterThan(0);
    }
  });
});

describe('the ink cloud', () => {
  const FRAMES = atlas.frames as unknown as Record<string, { frame: { x: number; y: number; w: number; h: number }; spriteSourceSize: { x: number; y: number } }>;
  const sheet = decode('assets/atlas/nightgrave.png');
  /** The drawn pixels of a frame of the Monk, from his sim position. */
  const sprite = (name: string, flip: boolean): Px[] => {
    const { frame: f, spriteSourceSize: s } = FRAMES[name]!;
    const out: Px[] = [];
    for (let j = 0; j < f.h; j++)
      for (let i = 0; i < f.w; i++) {
        const o = ((f.y + j) * sheet.w + f.x + i) * 4;
        if (!sheet.px[o + 3]) continue;
        const x = s.x + i - 10;
        out.push({ x: flip ? -1 - x : x, y: s.y + j - 16, col: sheet.px.readUIntBE(o, 3), a: 1 });
      }
    return out;
  };
  const VIEW: Record<number, [string, boolean]> = { 0: ['', false], 45: ['', false], 90: ['_dn', false], 135: ['', true], 180: ['', true], 225: ['', true], 270: ['_up', false], 315: ['', false] };

  it('INVARIANT: from the end of the dash i-frames on nothing lies over him, whatever the numbers of the dash are', () => {
    for (const params of [{}, { dashInvuln: 1 }, { dashInvuln: 2 }, { dashInvuln: 5 }, { dashInvuln: 12 }, { dashInvuln: 20 }, { dashTicks: 6, dashInvuln: 7 }, { dashTicks: 20, dashInvuln: 9 }])
      for (const steady of [false, true])
        for (const deg of EIGHT)
          for (const s of play('monk', deg, { params, steady })) {
            const what = `${JSON.stringify(params)}, ${deg} deg, tick ${s.age}`;
            if (!s.safe || !s.dashing) expect(s.body, what).toEqual([]);
            else expect(s.body.length, what).toBeGreaterThan(0);
            expect(s.place === 'over', what).toBe(s.safe && s.dashing);
          }
  });

  it('closes round him within 3 ticks: then only the gold eye and a faint top of the head are seen', () => {
    for (const deg of EIGHT) {
      const [view, flip] = VIEW[deg]!;
      const shots = play('monk', deg).filter((s) => s.safe && s.dashing);
      const sizes = shots.map((s) => s.body.length);
      expect(sizes[0]!).toBeLessThan(sizes[1]!);
      expect(sizes[1]!).toBeLessThan(sizes[2]!);
      for (const s of shots.slice(2)) {
        const cloud = new Map(s.body.map((q) => [`${q.x - s.x},${q.y - s.y}`, q]));
        for (const f of [0, 1]) for (const q of sprite(`monk_dash${view}_${f}`, flip)) expect(cloud.has(key(q)), `${deg} deg, tick ${s.age}, frame ${f}, ${key(q)}`).toBe(true);
        // the eye: gold where the sprite has it, and nowhere else
        const gold = s.body.filter((q) => [INK.gold, INK.amber].includes(q.col as never)).map((q) => ({ x: q.x - s.x, y: q.y - s.y }));
        const eye = new Set(sprite(`monk_dash${view}_0`, flip).filter((q) => q.col === 0xffd86b || q.col === 0xffb347).map(key));
        expect(gold.length).toBeGreaterThan(0);
        for (const q of gold) expect(eye.has(key(q)), `${deg} deg: the eye at ${key(q)}`).toBe(true);
        expect(s.body.filter((q) => q.col === INK.hood).length).toBeGreaterThan(4);
        expect(s.body.every((q) => q.a === 1)).toBe(true); // crisp: no soft alpha
      }
    }
  });

  it('the drawings: one closed ink outline, white on top, grey below, no checkerboard', () => {
    for (const [name, c] of [...CLOUDS.side, ...CLOUDS.front, ...SMALL_CLOUD].map((c, i) => [`cloud ${i}`, c] as const)) {
      const at = new Map(Array.from(c.col, (q, i) => [`${c.dx[i]},${c.dy[i]}`, q]));
      const mean = (col: number): number => { const ys = Array.from(c.col, (q, i) => (q === col ? c.dy[i]! : NaN)).filter((y) => !Number.isNaN(y)); return ys.reduce((t, v) => t + v, 0) / ys.length; };
      expect(mean(INK.white), name).toBeLessThan(mean(INK.light));
      expect(mean(INK.light), name).toBeLessThan(mean(INK.grey));
      c.col.forEach((q, i) => {
        if (q === INK.ink) return;
        for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) expect(at.has(`${c.dx[i]! + x!},${c.dy[i]! + y!}`), `${name}: open at ${c.dx[i]},${c.dy[i]}`).toBe(true);
      });
      // no pixel stands alone among four others of one other tone, as in a dither
      const lone = Array.from(c.col, (q, i) => {
        const four = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([x, y]) => at.get(`${c.dx[i]! + x!},${c.dy[i]! + y!}`));
        return four[0] !== undefined && four[0] !== q && four.every((v) => v === four[0]);
      }).filter(Boolean).length;
      expect(lone / c.col.length, name).toBeLessThan(0.03);
    }
    // the family of the palm: ink, white and greys, and the gold of the eye
    for (const [i, c] of DASH_COLORS.entries()) {
      const rgb = [c >> 16, (c >> 8) & 255, c & 255];
      if (i !== INK.gold && i !== INK.amber) expect(Math.max(...rgb) - Math.min(...rgb), `${i}`).toBeLessThanOrEqual(30);
    }
  });

  it('left is the mirror image of right on every tick', () => {
    for (const deg of [0, 45, 315])
      play('monk', deg).forEach((s, i) => {
        const m = play('monk', 180 - deg, { ticks: i + 1 })[i]!;
        for (const part of ['body', 'floor'] as const) expect(s[part].map((q) => `${479 - q.x},${q.y},${q.col}`).sort(), `${deg}, tick ${s.age}`).toEqual(m[part].map(({ x, y, col }) => `${x},${y},${col}`).sort());
      });
  });

  it('puffs stay behind along the way, shrink and are gone within 13 ticks', () => {
    for (const deg of EIGHT) {
      const shots = play('monk', deg);
      const t = shots.at(-1)!.track;
      expect(t.puffs, `${deg}`).toBeGreaterThanOrEqual(3);
      for (let k = 0; k < t.puffs; k++) expect(Math.hypot(t.puffX[k]! - 240, t.puffY[k]! - 135) - k * DASH_FX.puffGap).toBeLessThan(1.5);
      // round the first of them, once the cloud is far away
      const near = shots.map((s) => (s.age < 6 ? [] : s.floor.filter((q) => Math.hypot(q.x - t.puffX[0]!, q.y - t.puffY[0]! + 2) < 9)).length);
      expect(near[6]!, `${deg}`).toBeGreaterThan(0);
      for (const s of shots) if (s.age > t.puffAt[t.puffs - 1]! + 13) expect(s.floor).toEqual([]);
      expect(near.slice(t.puffAt[0]! + 13).every((n) => n === 0)).toBe(true);
    }
  });

  it('after the dash it breaks into small balls that drift apart and are gone within 8 ticks', () => {
    for (const deg of EIGHT) {
      const shots = play('monk', deg).filter((s) => !s.dashing);
      const ring = (s: Shot): Px[] => s.floor.filter((q) => Math.hypot(q.x - s.x, q.y - s.y + 7) < 30 && (q.x - s.x) * Math.cos(deg * DEG) + (q.y - s.y + 7) * Math.sin(deg * DEG) > 5);
      const n = shots.slice(0, 9).map((s) => ring(s).length);
      expect(n[0]!, `${deg}`).toBeGreaterThan(40);
      expect(n[7]!).toBeLessThan(n[0]! / 2);
      expect(n[8]!).toBe(0);
      const far = (s: Shot): number => Math.max(...ring(s).map((q) => (q.x - s.x) * Math.cos(deg * DEG) + (q.y - s.y + 7) * Math.sin(deg * DEG)));
      expect(far(shots[4]!)).toBeGreaterThanOrEqual(far(shots[0]!) - 2.5); // (smaller, but further out)
    }
  });

  it('reduced: a smaller cloud without a trail and without balls', () => {
    for (const deg of EIGHT) {
      const full = play('monk', deg);
      play('monk', deg, { steady: true }).forEach((s, i) => {
        if (s.safe && s.dashing && s.age >= 3) expect(s.body.length).toBeLessThan(full[i]!.body.length * 0.8);
        if (!s.dashing) expect(s.floor).toEqual([]);
        if (s.floor.length) expect(Math.max(...s.floor.map((q) => Math.hypot(q.x - s.x, q.y - s.y + 7)))).toBeLessThan(18);
      });
    }
  });
});

describe('both', () => {
  it('a dash into a wall: nothing is left behind where he never was', () => {
    for (const [at, deg] of [[[432, 135], 0], [[48, 135], 180], [[240, 27], 270], [[240, 243], 90], [[428, 135], 0], [[432, 27], 315]] as const) {
      const how = `${at} to ${deg}`;
      const [k, m] = [play('knight', deg, { at: [...at] }), play('monk', deg, { at: [...at] })];
      expect(k.some((s) => s.body.length > 0)).toBe(true);
      expect(m.some((s) => s.body.length > 0)).toBe(true);
      expect(m.at(-1)!.track.puffs, how).toBe(0);
      const [ux, uy] = [Math.cos(deg * DEG), Math.sin(deg * DEG)];
      for (const s of k) for (const q of s.floor) expect((q.x - s.x) * ux + (q.y - s.y - DASH_FX.chest) * uy, `${how}, tick ${s.age}`).toBeGreaterThan(-16);
      for (const s of k) expect(s.ghosts, how).toEqual([null, null]);
    }
  });

  it('a parry, a death and a new run leave nothing; a new dash starts over', () => {
    for (const hero of ['knight', 'monk'] as const)
      for (let when = 1; when <= 20; when++) {
        for (const s of play(hero, 0, { after: (st, age) => { if (age === when) st.hero.parryStart = st.tick - 1; } })) if (s.age >= when) expect([s.body, s.floor, s.ram], `${hero}, parry on tick ${when}, ${s.age}`).toEqual([[], [], false]);
        for (const s of play(hero, 0, { after: (st, age) => { if (age === when) st.alive = false; } })) if (s.age >= when) expect([s.body, s.floor], `${hero}, death on tick ${when}`).toEqual([[], []]);
        const again = play(hero, 0, { after: (st, age) => { if (age === when) st.hero.dashStart = st.tick - 1; } }).filter((s) => s.st.hero.dashStart >= 0)[when - 1]!;
        expect(again.age).toBe(1);
        expect(again.floor.filter((q) => Math.hypot(q.x - again.x, q.y - again.y + 7) > 30)).toEqual([]);
      }
  });

  it('a parry pressed just before the dash keeps its own shield: the ram waits until the pulse is over', () => {
    const shots = play('knight', 0, { after: (st, age) => { if (age === 1) st.hero.parryStart = st.hero.dashStart - 3; } });
    expect(shots.map((s) => s.ram).indexOf(true)).toBe(KNIGHT.parryActive - 3 - 1);
  });
});

// ---------------------------------------------------------------- in the game

type Inner = Scene & { dashFx: DashFxView | null; fx2: { shield: { info(): object | null } } | null; hero: FakeObject; arcGfx: FakeObject; driver: { togglePause?(): void; paused: boolean }; newRun(): void; cfg: { devHero?: HeroId } };
interface Hands { scene: Inner; st: () => SimState; tick: (n?: number, ms?: number) => void; go: { cursor: boolean; mx: number; my: number; buttons: number }; body: () => Map<string, { c: number; a: number }>; floor: () => Map<string, { c: number; a: number }> }
const pixels = (o: FakeObject | undefined): Map<string, { c: number; a: number }> => {
  const out = new Map<string, { c: number; a: number }>();
  let c = 0;
  let a = 1;
  for (const q of o?.cmds ?? []) {
    if (q[0] === 'fillStyle') [c, a] = [q[1] as number, q[2] as number];
    if (q[0] === 'fillRect') for (let i = 0; i < (q[3] as number); i++) out.set(`${(q[1] as number) + i},${q[2]}`, { c, a });
  }
  return out;
};
async function hands(hero: HeroId, o: Partial<LookRun> & { fx?: boolean; skin?: HeroId; dark?: boolean } = {}): Promise<Hands> {
  const { fx, skin, dark, ...r } = o;
  const run = await startScene({ seed: 5, hero, ...r, preview: { features: dark ? withFeatures() : NEW, ...(fx ? { fx } : {}), ...(skin ? { skin } : {}) } });
  const { InputCollector } = await import('../src/render/input');
  const go = { cursor: false, mx: 0, my: 0, buttons: 0 };
  InputCollector.prototype.sample = () => {
    const i = { ...go };
    go.buttons = 0;
    return i;
  };
  const scene = run.scene as unknown as Inner;
  const st = (): SimState => scene.sim.state;
  const mine = (st0: SimState): void => {
    st0.projectiles = st0.projectiles.filter((q) => q.id >= 9000);
    st0.telegraphs.length = st0.casters.length = 0;
  };
  const part = (k: 'body' | 'floor') => () => {
    const g = scene.dashFx && (scene.dashFx as unknown as Record<string, FakeObject>)[k];
    return g ? pixels(g) : new Map();
  };
  return { scene, st, go, tick: (n = 1, ms) => { for (let i = 0; i < n; i++) { mine(st()); run.tick(ms); } }, body: part('body'), floor: part('floor') };
}
const dash = (h: Hands, deg = 0): void => void Object.assign(h.go, { mx: Math.round(100 * Math.cos(deg * DEG)), my: Math.round(100 * Math.sin(deg * DEG)), buttons: 2 });
const shot = (st: SimState, o: Partial<Projectile>): Projectile => ({ id: 9000 + st.projectiles.length, kind: 'orb_small', x: 0, y: 0, vx: 0, vy: 0, radius: 0.1, parryable: true, born: st.tick - 100, speed: 0, homing: 0, turnC: 1, turnS: 0, expires: -1, fadeEnd: -1, boss: 0, armor: 0, crackedBy: -1, safeUntil: -1, ...o });

describe('in the game', () => {
  for (const fx of [false, true]) {
    const what = fx ? 'with effects v2' : 'without effects v2';
    it(`${what}: the ram shield, and never a second shield; no old trail, streak or dithered ghost`, async () => {
      const h = await hands('knight', { fx });
      h.tick(3);
      const parryShield = (): boolean => (fx ? !!h.scene.fx2!.shield.info() : h.scene.arcGfx.cmds.length > 0);
      expect([parryShield(), h.body().size]).toEqual([true, 0]);
      dash(h);
      let seen = 0;
      for (let i = 0; i < 40; i++) {
        h.tick();
        const ram = h.body().size > 0;
        if (ram) seen++;
        expect(parryShield(), `tick ${i + 1}`).toBe(!ram);
        expect(h.scene.drawList().filter((o) => /^(fx_ghost|knight_cloak_trail|dash_trail)/.test(o.frame))).toEqual([]);
      }
      expect(seen).toBe(KNIGHT.dashTicks - 1 + DASH_FX.fade);
    });

    it(`${what}: the Monk is behind nothing once a hit can kill him`, async () => {
      for (const deg of EIGHT) {
        const h = await hands('monk', { fx });
        h.tick(3);
        dash(h, deg);
        let covered = 0;
        for (let i = 0; i < 40; i++) {
          h.tick();
          if (isInvulnerable(h.st(), h.scene.sim.params)) covered += h.body().size > 0 ? 1 : 0;
          else expect(h.body().size, `${deg} deg, tick ${i + 1}`).toBe(0);
          for (const o of h.scene.drawList()) if ((o as unknown) === (h.scene.dashFx as unknown as { floor: FakeObject }).floor) expect(o.depth).toBeLessThan(3);
          expect(h.scene.hero.alpha).toBe(1);
          expect(h.scene.drawList().filter((o) => /^(fx_ghost|knight_cloak_trail)/.test(o.frame))).toEqual([]);
        }
        expect(covered).toBe(MONK.dashInvuln - 1);
      }
    });

    it(`${what}: no pixel of it lies on or right beside a threat, a caster, a telegraph, the pickup or a parry spark`, async () => {
      for (const hero of ['knight', 'monk'] as const)
        for (const kind of ['orb_small', 'orb_armored', 'blade', 'wraith'] as const) {
          const free = await hands(hero, { fx });
          free.tick(3);
          dash(free);
          let cut = 0;
          for (let i = 0; i < 30; i++) {
            free.tick();
            cut += free.body().size + free.floor().size;
          }
          const h = await hands(hero, { fx });
          h.tick(3);
          const st = h.st();
          dash(h);
          const [x, y] = [st.hero.x, st.hero.y];
          // above him and below him on the screen (a y-sorted effect would cover the first kind), on his way and round him
          for (const [dx, dy] of [[14, -12], [30, 3], [52, -7], [70, -16], [96, -10]]) st.projectiles.push(shot(st, { kind, parryable: kind !== 'blade', armor: 9, x: x + dx!, y: y + dy! }));
          st.pickup = { kind: 'slow', x: x + 40, y: y - 12, until: st.tick + 500 } as unknown as SimState['pickup'];
          for (let i = 0; i < 30; i++) {
            h.tick();
            expect(st.alive).toBe(true);
            for (const m of [h.body(), h.floor()])
              for (const k of m.keys()) {
                const [px, py] = k.split(',').map(Number) as [number, number];
                for (const o of [...st.projectiles, ...(st.pickup ? [{ x: st.pickup.x, y: st.pickup.y, kind: null }] : [])])
                  expect(Math.hypot(px + 0.5 - Math.round(o.x), py + 0.5 - Math.round(o.y)), `${hero}, ${o.kind}, tick ${i + 1}, ${k}`).toBeGreaterThan((o.kind ? spriteHalf(o.kind) : 7) + 3);
              }
            cut -= h.body().size + h.floor().size;
          }
          expect(cut, `${hero}, ${kind}`).toBeGreaterThan(100); // (it would have been there)
        }
    });
  }

  it('a caster, a telegraph, a blood sigil, a beam, a boss and a spark cut it out too', async () => {
    for (const hero of ['knight', 'monk'] as const) {
      const h = await hands(hero);
      h.tick(3);
      dash(h);
      const st = h.st();
      const at = { x: st.hero.x + 26, y: st.hero.y - 2 };
      h.tick(2);
      const stage: [string, () => void, number][] = [
        ['a caster', () => st.casters.push({ kind: 'stalker', source: 0, x: at.x, y: at.y, start: 0, appear0: 0, appear: 0, fire: 1e9, end: 1e9, born: 0 } as unknown as Caster), 8],
        ['a telegraph', () => st.telegraphs.push({ rune: 0, x: at.x, y: at.y - 6, start: st.tick - 1, fire: st.tick + 500 } as never), 6],
        ['a sigil', () => st.sigils.push({ id: 1, x: at.x, y: at.y - 6, r: 16, start: 0, fill: 1, end: 1e9, gone: 1e9 }), 16],
        ['a beam', () => st.beams.push({ serial: 1, x: at.x, y: at.y - 60, dirX: 0, dirY: 1, turnC: 1, turnS: 0, start: 0, end: 1e9, halfWidth: 2, length: 120 }), 2],
        ['a boss', () => void (st.boss = { kind: 'lich', x: at.x, y: at.y, attack: null, hp: 5, maxHp: 12 } as never), 8],
        ['a spark', () => h.scene.dashFx!.onEvent({ type: 'parry_hit', id: 1, x: at.x, y: at.y - 6, points: 0, multiplier: 1, perfect: false, multAfter: 1 }, st), 2],
      ];
      for (const [name, put, r] of stage) {
        const v = h.scene.dashFx!;
        const again = (): number => {
          (v as unknown as { drawn: number }).drawn = -1;
          v.draw(st, h.scene.sim.params, false);
          return [...h.body().keys(), ...h.floor().keys()].filter((k) => { const [px, py] = k.split(',').map(Number) as [number, number]; return Math.hypot(px + 0.5 - at.x, py + 0.5 - at.y + 6) <= r; }).length;
        };
        st.casters.length = st.telegraphs.length = st.sigils.length = st.beams.length = 0;
        st.boss = null;
        if (name !== 'a spark') expect(again(), `${hero}: before ${name}`).toBeGreaterThan(0);
        put();
        expect(again(), `${hero}: ${name}`).toBe(0);
      }
    }
  });

  it('low effects, reduced flashes and reduced motion: the Knight has the shield only, the Monk the small cloud only', async () => {
    for (const [settings, motion] of [[{ effects: 'low' }, false], [{ reducedFlashes: true }, false], [{}, true]] as const) {
      fakeBrowser({ reducedMotion: motion });
      for (const fx of [false, true]) {
        const k = await hands('knight', { settings, fx });
        k.tick(3);
        dash(k);
        let shield = 0;
        for (let i = 0; i < 40; i++) {
          k.tick();
          shield += k.body().size > 0 ? 1 : 0;
          expect(k.floor().size).toBe(0);
          expect((k.scene.dashFx as unknown as { ghosts: FakeObject[] }).ghosts.some((g) => g.visible)).toBe(false);
        }
        expect(shield).toBe(KNIGHT.dashTicks - 1 + DASH_FX.fade);
        const m = await hands('monk', { settings, fx });
        m.tick(3);
        dash(m);
        for (let i = 0; i < 40; i++) {
          m.tick();
          if (!isDashing(m.st(), MONK)) expect(m.floor().size + m.body().size).toBe(0);
        }
      }
    }
    fakeBrowser();
  });

  it('only for the hero in his own skin; the Wisp and the Mage have none of it', async () => {
    for (const [hero, skin, on] of [['knight', undefined, true], ['monk', undefined, true], ['wisp', undefined, false], ['mage', undefined, false], ['knight', 'monk', false], ['monk', 'knight', false], ['wisp', 'knight', false], ['knight', 'wisp', false]] as const) {
      const h = await hands(hero, skin ? { skin } : {});
      h.tick(3);
      dash(h);
      expect(() => h.tick(30)).not.toThrow();
      expect(!!h.scene.dashFx, `${hero} as ${skin}`).toBe(on);
    }
  });

  it('a restart, a change of the hero and a death in the middle of a dash leave nothing', async () => {
    for (const hero of ['knight', 'monk'] as const) {
      const h = await hands(hero);
      h.tick(3);
      dash(h);
      h.tick(5);
      expect(h.body().size).toBeGreaterThan(0);
      h.scene.newRun();
      expect([h.body().size, h.floor().size]).toEqual([0, 0]);
      h.tick(3);
      expect([h.body().size, h.floor().size]).toEqual([0, 0]);
      dash(h);
      h.tick(9);
      const st = h.st();
      st.projectiles.push(shot(st, { kind: 'blade', parryable: false, radius: 6, x: st.hero.x + 7, y: st.hero.y }));
      h.tick(1);
      expect(st.alive).toBe(false);
      expect([h.body().size, h.floor().size]).toEqual([0, 0]);
      expect((h.scene.dashFx as unknown as { ghosts: FakeObject[] }).ghosts.some((g) => g.visible)).toBe(false);
      const old = h.scene.dashFx as unknown as { body: FakeObject; floor: FakeObject; ghosts: FakeObject[] };
      const n = h.scene.children.list.length;
      h.scene.cfg.devHero = 'wisp';
      h.scene.newRun();
      expect(h.scene.dashFx).toBeNull();
      expect([old.body, old.floor, ...old.ghosts].some((o) => o.active)).toBe(false);
      expect(h.scene.children.list.length).toBeLessThan(n + 3);
    }
  });

  it('the picture belongs to the tick: the same at 30, 60 and 144 frames a second, frozen while no tick comes', async () => {
    for (const hero of ['knight', 'monk'] as const) {
      const film = async (hz: number): Promise<Map<number, string>> => {
        const h = await hands(hero);
        h.tick(3);
        dash(h, 45);
        const v = h.scene.dashFx as unknown as { body: FakeObject; floor: FakeObject; ghosts: FakeObject[] };
        const out = new Map<number, string>();
        const from = h.st().tick;
        while (h.st().tick < from + 34) {
          h.tick(1, 1000 / hz);
          const now = [v.body, v.floor, ...v.ghosts.filter((g) => g.visible)].map(describeObject).join('\n');
          const age = h.st().tick - from;
          if (out.has(age)) expect(now, `${hero}, ${hz} Hz, tick ${age}`).toBe(out.get(age)); // a frame without a tick changes nothing
          out.set(age, now);
        }
        return out;
      };
      const sixty = await film(60);
      for (const hz of [30, 144]) for (const [age, s] of await film(hz)) if (age > 0) expect(s, `${hero}, ${hz} Hz, tick ${age}`).toBe(sixty.get(age));
    }
  });
});

describe('the flag (FEATURES.newHeroes)', () => {
  /** What is drawn in one dash of the Knight: ticks with each thing. */
  const film = async (o: Parameters<typeof hands>[1]) => {
    const h = await hands('knight', o);
    h.tick(3);
    dash(h);
    const n = { ram: 0, trail: 0, ghosts: 0, noShield: 0 };
    for (let i = 0; i < 40; i++) {
      h.tick();
      const L = h.scene.drawList();
      if (h.body().size) n.ram++;
      if (L.some((q) => q.frame.startsWith('knight_cloak_trail'))) n.trail++;
      if (L.some((q) => q.frame.startsWith('fx_ghost_knight'))) n.ghosts++;
      if (!(o?.fx ? h.scene.fx2!.shield.info() : h.scene.arcGfx.cmds.length)) n.noShield++;
    }
    return { ...n, view: !!h.scene.dashFx };
  };

  it('is off in production, and a run without a preview has the old dash', async () => {
    expect(FEATURES.newHeroes.enabled).toBe(false);
    const run = await startScene({ seed: 5, hero: 'knight', idle: true });
    run.tick();
    expect((run.scene as unknown as Inner).dashFx).toBeNull();
  });

  for (const fx of [false, true]) {
    const what = fx ? 'with effects v2' : 'without effects v2';
    it(`off, ${what}: the cloak trail, ${fx ? 'the afterimages, ' : ''}and the shield of his zone in every tick; nothing of the ram`, async () => {
      const f = await film({ fx, dark: true });
      expect([f.view, f.ram, f.noShield]).toEqual([false, 0, 0]);
      expect(f.trail).toBeGreaterThan(5);
      if (fx) expect(f.ghosts).toBeGreaterThan(10);
      else expect(f.ghosts).toBe(0);
    });

    it(`on, ${what}: the ram, no shield at his zone meanwhile, and nothing of the old dash`, async () => {
      const ram = KNIGHT.dashTicks - 1 + DASH_FX.fade;
      expect(await film({ fx })).toEqual({ view: true, ram, noShield: ram, trail: 0, ghosts: 0 });
    });
  }

  it("the Monk's skin follows it too: the old trail while it is off, nothing borrowed while it is on", async () => {
    for (const dark of [true, false]) {
      const f = await film({ skin: 'monk', dark });
      expect([f.view, f.trail > 0], `off: ${dark}`).toEqual([false, dark]);
    }
  });
});
