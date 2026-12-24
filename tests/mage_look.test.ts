/**
 * How the Mage's rules are seen (FEATURES.newHeroes): her ward on the floor with its remaining time
 * (src/render/mageWard.ts, wardView.ts) and her blink. With and without the effects v2 layer and under every setting: with
 * low effects or reduced flashes it is steadier, never hidden. First the pure picture, then the real GameScene on
 * tests/fake_phaser.ts.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import manifest from '../assets/atlas/manifest.json';
import { FEATURES, withFeatures } from '../src/data/features';
import { SoundDiffer } from '../src/render/audioLogic';
import { FX_DEPTH } from '../src/render/fxV2';
import { PixelBuf } from '../src/render/heroPixels';
import { wardFloor, wardFrame, WARD_COLORS, WARD_LOOK, WARD_SHADED, wardStrokes } from '../src/render/mageWard';
import { heroLamps } from '../src/render/shellParts';
import { BTN_DASH, BTN_PARRY } from '../src/sim/input';
import { makeParams } from '../src/sim/params';
import { isInvulnerable, isParryActive } from '../src/sim/sim';
import type { Projectile, SimEvent, SimState, Ward } from '../src/sim/state';
import { fakeBrowser, type FakeObject } from './fake_phaser';
import { startScene, type LookRun, type Scene } from './look_tools';

vi.mock('phaser', async () => ({ default: (await import('./fake_phaser')).Phaser }));
beforeAll(() => fakeBrowser());

const NEW = withFeatures('newHeroes');
const MAGE = makeParams('hard', 'mage', NEW);
const A = MAGE.ability as Extract<typeof MAGE.ability, { kind: 'ward' }>;
interface Px { x: number; y: number; col: number; a: number }
const list = (b: PixelBuf): Px[] => Array.from({ length: b.n }, (_, i) => ({ x: b.x[i]!, y: b.y[i]!, col: b.col[i]!, a: b.a[i]! }));
const strokes = (share: number, cx = 240, cy = 135): Px[] => {
  const b = new PixelBuf();
  wardStrokes(b, cx, cy, share, 1);
  return list(b);
};
const keys = (px: readonly { x: number; y: number }[]): Set<string> => new Set(px.map((q) => `${q.x},${q.y}`));

describe('the picture of a ward', () => {
  it('a clock of eight strokes round the glyph, each apart from the next: no closed ring like a blood sigil', () => {
    const px = strokes(1);
    const left = keys(px);
    expect(left.size).toBe(px.length);
    let groups = 0;
    while (left.size) {
      groups++;
      const todo = [[...left][0]!];
      left.delete(todo[0]!);
      while (todo.length) {
        const [x, y] = todo.pop()!.split(',').map(Number) as [number, number];
        for (let dx = -1; dx <= 1; dx++)
          for (let dy = -1; dy <= 1; dy++) {
            const k = `${x + dx},${y + dy}`;
            if (left.delete(k)) todo.push(k);
          }
      }
    }
    expect(groups).toBe(8);
    for (const q of px) {
      const d = Math.hypot(q.x + 0.5 - 240, q.y + 0.5 - 135);
      expect(d).toBeGreaterThanOrEqual(11.5); // outside the glyph's own ring (assets: mage_ward, 24 x 24, ring to 10.5)
      expect(d).toBeLessThan(14);
    }
  });

  it('the strokes go out clockwise from the top, in step with the time that is left', () => {
    const full = strokes(1);
    let last = keys(full);
    for (let left = 119; left >= 0; left--) {
      const now = strokes(left / 120);
      const k = keys(now);
      expect([...k].every((x) => last.has(x))).toBe(true); // nothing comes back
      expect(Math.abs(now.length / full.length - left / 120)).toBeLessThan(0.05);
      // what is left lies on the far side of the hand
      for (const q of now) {
        const turn = ((Math.atan2(q.x + 0.5 - 240, -(q.y + 0.5 - 135)) / (2 * Math.PI)) + 1) % 1; // 0 = the top, clockwise
        expect(turn).toBeGreaterThanOrEqual(1 - left / 120 - 1e-6);
      }
      last = k;
    }
    expect(last.size).toBe(0);
  });

  it('its faint floor is the reach of the sim, pixel by pixel', () => {
    const b = new PixelBuf();
    wardFloor(b, 240, 135, A.radius, 1);
    const k = keys(list(b));
    expect(k.size).toBe(b.n);
    for (let y = 120; y < 150; y++) for (let x = 225; x < 255; x++) expect(k.has(`${x},${y}`), `${x},${y}`).toBe(Math.hypot(x + 0.5 - 240, y + 0.5 - 135) <= A.radius);
    expect(WARD_LOOK.floor).toBeLessThanOrEqual(0.2); // no filled disc: that is a sigil (red) or a coin (gold)
  });

  it('bone and amber: never violet (a rune, a shot), red (a sigil), teal or the gold of a coin', () => {
    expect(WARD_COLORS).toEqual([0xffb347, 0xd9d2c0]);
    expect(WARD_SHADED).toHaveLength(WARD_COLORS.length);
    for (const c of WARD_SHADED) expect(Math.max(c >> 16, (c >> 8) & 255, c & 255)).toBeLessThan(0x70);
  });

  it('the glyph pulses slowly by the ticks; with reduced flashes it stands still on its full ring', () => {
    const f = Array.from({ length: 80 }, (_, i) => wardFrame(i, false));
    expect(new Set(f)).toEqual(new Set([0, 1, 2, 3]));
    expect(f[0]).toBe(1); // it starts on the brightest one
    expect(f.filter((x, i) => i > 0 && x !== f[i - 1]).length).toBeLessThanOrEqual(8); // 6 frames a second
    expect(new Set(Array.from({ length: 80 }, (_, i) => wardFrame(i, true)))).toEqual(new Set([1]));
    expect(manifest.sprites.mage_ward.frames).toBe(4);
  });
});

const run = (fx: boolean, extra: Partial<LookRun> = {}): LookRun => ({ seed: 20261102, hero: 'mage', preview: { features: NEW, ...(fx ? { fx } : {}) }, ...extra });
const SETTINGS: Record<string, unknown>[] = [{}, { effects: 'low' }, { reducedFlashes: true }, { effects: 'low', reducedFlashes: true }];
const glyphs = (s: Scene): FakeObject[] => s.drawList().filter((o) => o.visible && /^mage_ward_\d$/.test(o.frame));
/** What a ward kill pays at x1. */
const POINTS = FEATURES.newHeroes.mage.ability.kind === 'ward' ? FEATURES.newHeroes.mage.ability.killPoints : NaN;
const layer = (s: Scene): FakeObject | undefined => s.drawList().find((o) => o.type === 'Graphics' && o.depth === WARD_LOOK.depth && o.cmds.length > 0);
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
/** A ward on the floor, `age` ticks old. */
const put = (st: SimState, x: number, y: number, age = 0): Ward => (st.ward = { x, y, until: st.tick + A.ticks - age, pulse: st.tick - age });
type ViewOf = { propBox(): number[] | null };
const view = (s: Scene): ViewOf | null => (s as unknown as { ward: ViewOf | null }).ward;

/** The scene with a hero who does what the test presses, and nothing else in the arena but what the test puts there. */
async function hands(r: LookRun, dir = 1): Promise<{ scene: Scene; tick: (...put: Partial<Projectile>[]) => SimState; dash(): void; parry(): void; clear(): void }> {
  const { scene, tick } = await startScene({ ...r, idle: true });
  const { InputCollector } = await import('../src/render/input');
  let buttons = 0;
  InputCollector.prototype.sample = () => {
    const i = { cursor: false, mx: buttons === BTN_DASH ? 100 * dir : 0, my: 0, buttons };
    buttons = 0;
    return i;
  };
  const clear = (): void => {
    const st = scene.sim.state;
    st.projectiles.length = st.telegraphs.length = st.casters.length = 0;
  };
  tick();
  clear();
  return {
    scene,
    /** One tick, with these shots in the arena for just as long. */
    tick: (...put) => {
      const st = scene.sim.state;
      put.forEach((o, i) => st.projectiles.push(shot(st, { id: 95000 + st.tick * 10 + i, ...o })));
      tick();
      clear();
      return st;
    },
    dash: () => (buttons = BTN_DASH),
    parry: () => (buttons = BTN_PARRY),
    clear,
  };
}

describe('the ward in the game', () => {
  it('lies under every telegraph, threat, pickup, prop and the hero', () => {
    expect(WARD_LOOK.depth).toBeLessThan(3);
    expect(WARD_LOOK.depth).toBeGreaterThanOrEqual(FX_DEPTH.parts);
  });

  for (const fx of [false, true])
    for (const settings of SETTINGS)
      it(`fx ${fx ? 'on' : 'off'}, ${JSON.stringify(settings)}: there on every tick of its life, with the time it has left; gone soon after it`, async () => {
        const r = await startScene(run(fx, { settings, seed: 1 }));
        const full = strokes(1).length;
        let [sets, ticks, gone] = [0, 0, 99];
        const frames = new Map<number, Set<string>>();
        for (let i = 0; i < 1800 && r.scene.sim.state.alive; i++) {
          const st = r.tick();
          sets += st.events.filter((e) => e.type === 'ward_set').length;
          const w = st.ward;
          const px = pixels(layer(r.scene));
          const g = glyphs(r.scene);
          if (w) {
            ticks++;
            gone = 0;
            const [x, y] = [Math.round(w.x), Math.round(w.y)];
            const it = g.filter((o) => o.x === x && o.y === y && o.alpha === 1);
            expect(it.length, `tick ${st.tick}`).toBe(1);
            expect(it[0]!.depth).toBeGreaterThan(WARD_LOOK.depth);
            expect(it[0]!.depth).toBeLessThan(3);
            frames.set(w.pulse, (frames.get(w.pulse) ?? new Set()).add(it[0]!.frame));
            const time = strokes((w.until - st.tick) / A.ticks, x, y);
            expect(time.length).toBeGreaterThanOrEqual(((w.until - st.tick) / A.ticks) * full - full * 0.05);
            const drawn = time.filter((q) => px.has(`${q.x},${q.y}`)).length;
            expect(drawn, `tick ${st.tick}`).toBe(time.length);
            const floor = new PixelBuf();
            wardFloor(floor, x, y, A.radius, 1);
            expect(px.size, `tick ${st.tick}`).toBe(time.length + floor.n); // and nothing else
          } else {
            gone++;
            expect(px.size).toBe(0);
            if (gone > WARD_LOOK.fadeTicks) expect(g).toEqual([]);
            for (const o of g) expect(o.alpha).toBeLessThan(1);
          }
        }
        expect(sets).toBeGreaterThan(5);
        expect(ticks).toBeGreaterThan(200);
        const steady = [...frames.values()].filter((s) => s.size === 1).length;
        if (settings.reducedFlashes) expect(steady).toBe(frames.size);
        else expect(steady).toBeLessThan(frames.size);
      }, 30_000);

  it('a new ward takes the place of the last one, which fades where it was', async () => {
    const r = await hands(run(false));
    const st = r.scene.sim.state;
    const pulse = (): void => {
      r.parry();
      r.tick({ x: st.hero.x + 16, y: st.hero.y });
      expect(st.events.map((e) => e.type)).toContain('ward_set');
    };
    pulse();
    const first = Math.round(st.ward!.x);
    expect(glyphs(r.scene).map((o) => [o.x, o.y, o.alpha])).toEqual([[first, Math.round(st.ward!.y), 1]]);
    st.hero.x += 50;
    for (let i = 0; i < r.scene.sim.params.parryCooldown; i++) r.tick(); // (the parry recovers, the ward still stands)
    expect(Math.round(st.ward!.x)).toBe(first);
    pulse();
    const at = (x: number): FakeObject | undefined => glyphs(r.scene).find((o) => o.x === x);
    expect(at(Math.round(st.ward!.x))!.alpha).toBe(1);
    expect(st.ward!.x).toBeGreaterThan(first + 40);
    const alphas: number[] = [];
    for (let i = 0; i <= WARD_LOOK.fadeTicks; i++) {
      alphas.push(at(first)?.alpha ?? 0);
      r.tick();
    }
    expect(alphas[0]).toBeGreaterThan(0.4);
    expect(alphas.every((a, i) => !i || a < alphas[i - 1]!)).toBe(true);
    expect(alphas.at(-1)).toBe(0);
  });

  it('a ward that takes a shot on the very tick it is set is still seen to go out', async () => {
    const r = await hands(run(false));
    const { x, y } = r.scene.sim.state.hero;
    r.parry();
    // the pulse takes all but one of them, the ward it leaves the last
    const shots = [{ x: x + 12, y }, { x: x - 12, y }, { x, y: y + 12 }, { x, y: y - 12 }].slice(0, r.scene.sim.params.parryMaxKills + 1);
    const st = r.tick(...shots);
    expect(st.projectiles).toHaveLength(0);
    expect(st.events.map((e) => e.type).filter((e) => e.startsWith('ward'))).toEqual(['ward_set', 'ward_kill']);
    expect(st.ward).toBeNull();
    expect(glyphs(r.scene).map((o) => [o.x, o.y])).toEqual([[Math.round(x), Math.round(y)]]);
    expect(layer(r.scene)).toBeUndefined();
  });

  it('a shot it takes: a spark where the shot was, its points as a popup, the sound of the trail', async () => {
    for (const settings of SETTINGS) {
      const r = await hands(run(false, { settings }));
      const st = r.scene.sim.state;
      put(st, 300, 100);
      r.tick({ x: 305, y: 102 });
      expect(st.events.filter((e) => e.type === 'ward_kill')).toHaveLength(1);
      const sparks = r.scene.drawList().filter((o) => o.frame.startsWith('parry_spark'));
      expect(sparks.length, JSON.stringify(settings)).toBe(settings.effects === 'low' ? 0 : 1);
      if (sparks[0]) expect([sparks[0].x, sparks[0].y]).toEqual([305, 102]);
      expect(r.scene.drawList().filter((o) => o.text === `+${POINTS}`)).toHaveLength(1);
      expect(st.ward).toBeNull();
    }
    const d = new SoundDiffer();
    const m = { multiplier: 100, projectiles: [] };
    const ev = (e: SimEvent): string[] => d.tick(m, [e], 0);
    expect(ev({ type: 'ward_set', x: 1, y: 1 })).toEqual(['guard_gain']);
    expect(ev({ type: 'ward_kill', id: 1, x: 1, y: 1, points: 10 })).toEqual(['trail']);
    expect(ev({ type: 'ward_end', x: 1, y: 1 })).toEqual([]);
  });

  it('goes dark round a threat over it', async () => {
    const r = await hands(run(false));
    put(r.scene.sim.state, 300, 100, 1);
    r.tick({ kind: 'blade', parryable: false, x: 312, y: 100 });
    const near = [...pixels(layer(r.scene))].filter(([k]) => { const [x, y] = k.split(',').map(Number) as [number, number]; return Math.hypot(x + 0.5 - 312, y + 0.5 - 100) < 9; });
    expect(near.length).toBeGreaterThan(20);
    for (const [k, q] of near) expect(WARD_SHADED.includes(q.c), k).toBe(true);
    const far = [...pixels(layer(r.scene))].filter(([k]) => Number(k.split(',')[0]) < 296);
    for (const [k, q] of far) expect(WARD_COLORS.includes(q.c), k).toBe(true);
  });

  it('only a hero with a ward has it, whatever the skin; a prop over it turns translucent; a new run starts without', async () => {
    for (const hero of ['knight', 'wisp', 'mage', 'monk'] as const) {
      const r = await startScene(run(false, { hero, preview: { features: NEW, skin: 'mage' } }));
      r.tick();
      expect(!!view(r.scene), hero).toBe(hero === 'mage');
    }
    const r = await hands(run(false, { preview: { features: NEW, skin: 'knight' } }));
    expect(view(r.scene)!.propBox()).toBeNull();
    put(r.scene.sim.state, 300, 100);
    r.tick();
    const b = view(r.scene)!.propBox()!;
    expect([b[0]! <= 288, b[1]! <= 88, b[2]! >= 312, b[3]! >= 112, b[4]]).toEqual([true, true, true, true, -1]);
    (r.scene as unknown as { newRun(): void }).newRun();
    r.tick();
    expect(glyphs(r.scene)).toEqual([]);
    expect(layer(r.scene)).toBeUndefined();
  });

  it('the effects v2 layer keeps its own lights off the ward', async () => {
    const r = await hands(run(true));
    const keep = (r.scene as unknown as { fx2: { keep: { hit(x: number, y: number): boolean } } }).fx2.keep;
    expect(keep.hit(300, 100)).toBe(false);
    put(r.scene.sim.state, 300, 100);
    r.tick();
    expect(keep.hit(300, 100)).toBe(true);
    expect(keep.hit(312, 100)).toBe(true);
  });
});

it('the lamp of the phone shell: lit while a ward stands', async () => {
  const r = await hands(run(false));
  const on: boolean[] = [];
  const lamps = heroLamps(A).map((kind) => ({ kind }));
  const s = r.scene as unknown as { shellView: unknown; drawShell(touch: boolean): void };
  s.shellView = { parts: { lamps }, cap: () => {}, capOf: () => ({ x: 0, y: 0, w: 40, h: 40 }), pressed: () => false, lamp: (i: number, lit: boolean) => (on[i] = lit), knobAt: () => {} };
  const lit = (): string[] => {
    s.drawShell(false);
    return lamps.filter((_, i) => on[i]).map((l) => l.kind);
  };
  expect(lit()).toEqual(['dash']);
  put(r.scene.sim.state, 300, 100);
  expect(lit()).toEqual(['dash', 'ward']);
  r.scene.sim.state.alive = false;
  expect(lit()).toEqual([]);
});

it('the flare of her parry burns behind her, so she is never hidden by it; the Wisp is a flame himself: his is in front, as ever', async () => {
  for (const hero of ['mage', 'wisp'] as const) {
    const r = await hands(run(false, { hero }));
    r.parry();
    r.tick();
    const { hero: body, pulse } = r.scene as unknown as Record<'hero' | 'pulse', FakeObject>;
    expect(pulse.visible, hero).toBe(true);
    expect(pulse.depth > body.depth, hero).toBe(hero === 'wisp');
    const shadow = r.scene.drawList().find((o) => o.frame.startsWith('hero_shadow'))!;
    expect(pulse.depth).toBeGreaterThan(shadow.depth);
  }
});

describe('the blink in the game', () => {
  const body = (s: Scene): FakeObject => (s as unknown as { hero: FakeObject }).hero;

  it('the motes stay where she vanished; she stands at once where she lands, coming together while nothing can hurt her', async () => {
    for (const dir of [1, -1]) {
      const r = await hands(run(false), dir);
      const st = r.scene.sim.state;
      const p = r.scene.sim.params;
      const from = [Math.round(st.hero.x), Math.round(st.hero.y)];
      r.dash();
      r.tick();
      const jump = st.events.find((e) => e.type === 'blink') as Extract<SimEvent, { type: 'blink' }>;
      expect(Math.abs(jump.x1 - jump.x0)).toBeCloseTo(FEATURES.newHeroes.mage.dashDistance, 5);
      const flash = r.scene.drawList().filter((o) => o.frame.startsWith('mage_blink_flash'));
      expect(flash.map((o) => [o.x, o.y])).toEqual([from]);
      expect(body(r.scene).x).toBe(Math.round(jump.x1));
      let held = 0;
      while (isInvulnerable(st, p, true)) {
        expect(body(r.scene).anims.currentAnim!.key).toBe('mage_blink');
        expect(body(r.scene).anims.currentFrame!.index).toBe(3); // "the motes come together again": she is never a mere streak
        expect(body(r.scene).flipX).toBe(dir < 0);
        held++;
        r.tick();
      }
      expect(held).toBe(p.dashInvuln - 1); // (what is seen after a tick is what holds in the next one)
      expect(body(r.scene).anims.currentAnim!.key).toBe('mage_idle');
      for (let i = 0; i < 20; i++) r.tick();
      expect(r.scene.drawList().filter((o) => o.frame.startsWith('mage_blink_flash'))).toEqual([]);
    }
  });

  it('a parry right after a blink shows her cast at once', async () => {
    const r = await hands(run(false));
    r.dash();
    r.tick();
    r.tick();
    expect(body(r.scene).anims.currentAnim!.key).toBe('mage_blink');
    r.parry();
    r.tick();
    expect(isParryActive(r.scene.sim.state, r.scene.sim.params)).toBe(true);
    for (let i = 0; i < 6; i++) {
      expect(body(r.scene).anims.currentAnim!.key).toBe('mage_cast');
      r.tick();
    }
  });

  it('a dash is drawn as ever: its trail where the Wisp is after the first step', async () => {
    const r = await hands(run(false, { hero: 'wisp' }));
    r.dash();
    r.tick();
    const st = r.scene.sim.state;
    const t = r.scene.drawList().filter((o) => o.frame.startsWith('dash_trail'));
    expect(t.map((o) => [o.x, o.y])).toEqual([[st.hero.x, st.hero.y]]);
    let n = 0;
    while (body(r.scene).anims.currentAnim!.key === 'wisp_dash') {
      n++;
      r.tick();
    }
    expect(n).toBe(r.scene.sim.params.dashTicks - 1);
  });
});
