/**
 * The hero's poses do not depend on the refresh rate: the REAL GameScene (tests/fake_phaser.ts) runs the same sim ticks at
 * 60 / 90 / 120 / 144 Hz (and at 30 and 240) and must show the same pose on every tick. Two bugs from before this test:
 * above 60 Hz the Knight's run fell back to idle on every render frame without a sim tick, and a parry that hit in the
 * second half of its pulse lost its last frames.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { withFeatures } from '../src/data/features';
import type { HeroId } from '../src/data/heroes';
import { HERO_VIEWS, SKIN_IDS, type SkinId } from '../src/render/heroViews';
import type { PauseReason, RunDriver } from '../src/render/runDriver';
import { spawnProjectile } from '../src/sim/waves';
import { fakeBrowser, type FakeObject } from './fake_phaser';
import { startScene } from './look_tools';

vi.mock('phaser', async () => ({ default: (await import('./fake_phaser')).Phaser }));
// the atlas also holds a pretend Mage and Monk, with front and back sets
const PRETEND = vi.hoisted(() => ({ mage: { w: 16, h: 24, anims: { idle: 6, run: 8, cast: 4, blink: 3, death: 8 } }, monk: { w: 20, h: 20, anims: { idle: 6, run: 8, parry: 4, dash: 3, death: 8 } } }));
const pretend = vi.hoisted(() => (add: (name: string, frames: number, w: number, h: number) => void): void => {
  for (const [skin, { w, h, anims }] of Object.entries(PRETEND)) for (const [a, n] of Object.entries(anims)) for (const d of a === 'death' ? [''] : ['', '_dn', '_up']) add(`${skin}_${a}${d}`, n, w, h);
});
vi.mock('../assets/atlas/manifest.json', async (orig) => {
  const m = structuredClone((await orig<{ default: { sprites: Record<string, object> } }>()).default);
  pretend((name, frames, w, h) => (m.sprites[name] = { w, h, frames, group: 'gameplay' }));
  return { ...m, default: m };
});
vi.mock('../assets/atlas/nightgrave.json', async (orig) => {
  const m = structuredClone((await orig<{ default: { frames: Record<string, object> } }>()).default);
  pretend((name, frames, w, h) => {
    for (let i = 0; i < frames; i++) m.frames[`${name}_${i}`] = { sourceSize: { w, h } };
  });
  return { ...m, default: m };
});
beforeEach(() => fakeBrowser());

const PARRY = 1;
const DASH = 2;
const HIGH = [90, 120, 144];

interface Go {
  mx?: number;
  my?: number;
  buttons?: number;
  /** A parryable orb inside the parry zone on this tick. */
  orb?: boolean;
}
interface Shown {
  /** What was on the screen after each tick: `key#frame` of every render frame that showed it, without repeats. */
  at: Map<number, string[]>;
  /** Every start of an animation: [tick, key]. */
  plays: [number, string][];
}

type Inner = { hero: FakeObject; driver: RunDriver; newRun(): void };
/** Called before every render frame; a number is that frame's delta (ms) instead of the display's. */
type Frame = (tick: number, scene: Inner) => number | void;

/** Play `ticks` sim ticks, steered by `go(tick)`, on a display of `hz`; no threat comes near but the orbs asked for. */
async function show(hz: number, ticks: number, go: (tick: number) => Go, hero: HeroId = 'knight', skin?: SkinId, before?: Frame): Promise<Shown> {
  const { scene, tick } = await startScene({ seed: 5, hero, preview: { features: withFeatures(), ...(skin ? { skin } : {}) } });
  const { InputCollector } = await import('../src/render/input');
  InputCollector.prototype.sample = () => {
    const st = scene.sim.state;
    const g = go(st.tick + 1);
    st.projectiles.length = st.casters.length = st.telegraphs.length = 0;
    if (g.orb) spawnProjectile(st, scene.sim.params, 'orb_small', st.hero.x + 12 * st.hero.aimX, st.hero.y + 12 * st.hero.aimY, 0, 0);
    return { cursor: false, mx: g.mx ?? 0, my: g.my ?? 0, buttons: g.buttons ?? 0 };
  };
  const inner = scene as unknown as Inner;
  const o = inner.hero;
  const out: Shown = { at: new Map(), plays: [] };
  const play = o.play.bind(o);
  o.play = (k) => (out.plays.push([scene.sim.state.tick, typeof k === 'string' ? k : k.key]), play(k));
  while (scene.sim.state.tick < ticks) {
    const t = tick(before?.(scene.sim.state.tick, inner) ?? 1000 / hz + 1e-6).tick;
    const now = `${o.anims.currentAnim!.key}#${o.anims.currentFrame!.index}`;
    const seen = out.at.get(t) ?? [];
    if (seen.at(-1) !== now) seen.push(now);
    out.at.set(t, seen);
  }
  expect(scene.sim.state.alive).toBe(true);
  return out;
}
const pose = (s: string): string => s.replace(/#\d+$/, '');
/** The poses shown on each tick, without the frame numbers of the loops (they run on the render clock). */
const poses = (s: Shown): [number, string[]][] => [...s.at].map(([t, l]) => [t, l.map(pose).filter((k, i, a) => k !== a[i - 1])]);
/** The ticks (inclusive) between which `key` was shown. */
const span = (s: Shown, key: string): [number, number] => {
  const on = [...s.at].filter(([, l]) => l.some((k) => pose(k) === key)).map(([t]) => t);
  return [Math.min(...on), Math.max(...on)];
};
/** The frame numbers shown of `key`, in order. */
const frames = (s: Shown, key: string): number[] => [...s.at.values()].flat().filter((k) => pose(k) === key).map((k) => Number(k.split('#')[1])).filter((f, i, a) => f !== a[i - 1]);

const walk = (t: number): Go => (t >= 10 ? { mx: 100 } : {});
const walkStop = (t: number): Go => (t >= 10 && t < 40 ? { mx: 100 } : {});

describe('a run', () => {
  it('60 Hz: starts once with the first step, ends with the last one', async () => {
    const s = await show(60, 70, walkStop);
    const later = s.plays.filter(([t]) => t > 3);
    expect(later.map(([, k]) => k)).toEqual(['knight_run', 'knight_idle']);
    expect(later[0]![0]).toBe(10);
    expect(later[1]![0]).toBeGreaterThanOrEqual(40);
    expect(later[1]![0]).toBeLessThanOrEqual(42);
  });

  it.each(HIGH)('%i Hz: a hero who keeps walking runs through all frames and never starts over', async (hz) => {
    const s = await show(hz, 60, walk);
    expect(s.plays.filter(([t]) => t > 3)).toEqual([[10, 'knight_run']]);
    for (const [t, l] of poses(s)) if (t >= 10) expect(l, `tick ${t}`).toEqual(['knight_run']);
    expect(frames(s, 'knight_run').slice(0, 7)).toEqual([1, 2, 3, 4, 5, 6, 1]);
  });

  it.each(HIGH)('%i Hz: walking and stopping shows what 60 Hz shows', async (hz) => {
    const [a, b] = [await show(60, 70, walkStop), await show(hz, 70, walkStop)];
    expect(b.plays.filter(([t]) => t > 3)).toEqual(a.plays.filter(([t]) => t > 3));
    for (const [t, l] of poses(b)) if (t > 3) expect(l, `tick ${t}`).toEqual(poses(a).find((x) => x[0] === t)![1]);
  });
});

describe('a parry pose', () => {
  // the press is on tick 20, the pulse is active on ticks 20..25; 3 frames at 20 fps = 9 ticks, + 4 for the 60 ms hit pause
  const parry = (hit: number | null) => (t: number): Go => ({ mx: 100, buttons: t === 20 ? PARRY : 0, orb: t === hit });
  const CASES: [string, number | null, number][] = [
    ['no hit', null, 28],
    ['a hit on the first tick', 20, 32],
    ['a hit in the middle', 23, 32],
    ['a hit on the last tick', 25, 32],
  ];
  for (const hz of [60, ...HIGH])
    it.each(CASES)(`${hz} Hz: %s: every frame is shown, then he runs on`, async (_n, hit, last) => {
      const s = await show(hz, 50, parry(hit));
      expect(frames(s, 'knight_parry')).toEqual([1, 2, 3]);
      expect(span(s, 'knight_parry')).toEqual([20, last]);
      expect(s.plays.filter(([t]) => t >= 20)).toEqual([[20, 'knight_parry'], [last + 1, 'knight_run']]);
    });
});

describe('every rate, every skin', () => {
  // steps of one pixel, a sharp turn, a parry with a late hit, a dash, a parry in the dash, a stop
  const script = (t: number): Go => ({
    mx: t < 10 ? 0 : t < 20 ? 40 : t < 30 ? -100 : t < 110 ? 100 : 0,
    my: t >= 60 && t < 110 ? 90 : 0,
    buttons: t === 40 || t === 104 ? PARRY : t === 75 ? DASH : 0,
    orb: t === 45 || t === 107,
  });
  /** Loops run on the render clock, the parry on the ticks: compare its frames too. */
  const looks = (s: Shown, parry: string) => [...s.at].map(([t, l]): [number, string[]] => [t, l.map((k) => (pose(k).startsWith(parry) ? k : pose(k))).filter((k, i, a) => k !== a[i - 1])]);
  for (const skin of SKIN_IDS)
    it(`${skin}: the same poses on every tick at 30, 60, 90, 120, 144 and 240 Hz`, async () => {
      const hero = skin === 'wisp' ? 'wisp' : 'knight';
      const parry = `${skin}_${HERO_VIEWS[skin].anims.parry}`;
      const ref = await show(60, 130, script, hero, skin);
      const want = new Map(looks(ref, parry));
      expect(new Set([...want.values()].map((l) => l.length))).toEqual(new Set([1]));
      expect(new Set([...want.values()].flat().map((k) => k.split('#')[0]!.replace(/_(dn|up)$/, ''))).size).toBe(HERO_VIEWS[skin].anims.run ? 4 : 3);
      const total = skin === 'knight' || skin === 'wisp' ? 3 : 4;
      const press = frames(ref, parry);
      expect(press.slice(0, total)).toEqual(Array.from({ length: total }, (_, i) => i + 1));
      for (const hz of [30, ...HIGH, 240]) {
        const s = await show(hz, 130, script, hero, skin);
        for (const [t, l] of looks(s, parry)) if (t > 0) expect(l, `${hz} Hz, tick ${t}`).toEqual(want.get(t));
        if (hz > 60) expect(s.at.size, `${hz} Hz`).toBeGreaterThanOrEqual(130);
        expect(s.plays, `${hz} Hz`).toEqual(ref.plays);
        expect(frames(s, parry).slice(0, total)).toEqual(press.slice(0, total));
      }
    });

  it('front and back: a run down and a parry up are the same at 60 and 144 Hz', async () => {
    const go = (t: number): Go => ({ my: t < 30 ? 100 : -100, buttons: t === 40 ? PARRY : 0 });
    const [a, b] = [await show(60, 70, go, 'knight', 'mage'), await show(144, 70, go, 'knight', 'mage')];
    expect(b.plays).toEqual(a.plays);
    expect(a.plays.map(([, k]) => k)).toEqual(expect.arrayContaining(['mage_run_dn', 'mage_run_up', 'mage_cast_up']));
  });
});

describe('moments', () => {
  it('a sharp turn (with its dust puff) does not stop the run', async () => {
    const s = await show(60, 60, (t) => ({ mx: Math.floor(t / 12) % 2 ? -100 : 100 }));
    expect(s.plays.filter(([, k]) => k === 'knight_run')).toHaveLength(1);
    expect(s.plays.at(-1)![1]).toBe('knight_run');
  });

  it('one still tick between two steps keeps the run, two do not', async () => {
    const gap = (n: number) => (t: number): Go => (t >= 20 && t < 20 + n ? {} : { mx: 100 });
    for (const hz of [60, 144]) {
      expect((await show(hz, 40, gap(1))).plays.filter(([t]) => t > 1)).toEqual([]);
      expect((await show(hz, 40, gap(2))).plays.filter(([t]) => t > 1)).toEqual([[21, 'knight_idle'], [22, 'knight_run']]);
    }
  });

  it('a dash cuts a parry pose, and the pose does not come back after it', async () => {
    for (const hz of [60, 120]) {
      const s = await show(hz, 45, (t) => ({ mx: 100, buttons: t === 20 ? PARRY : t === 23 ? DASH : 0, orb: t === 22 }));
      expect(s.plays.filter(([t]) => t >= 20).map(([, k]) => k)).toEqual(['knight_parry', 'knight_dash', 'knight_run']);
    }
  });

  it('a pause: the runner stands and runs on after it; a parry pose waits and then shows the rest', async () => {
    for (const hz of [60, 144]) {
      let left = 60;
      const hold = (at: number): Frame => (t, g) => {
        if (t !== at || left === 0) return;
        const why: PauseReason = 'menu';
        if (left-- === 60) g.driver.pause(why);
        if (left === 0) g.driver.resume(why);
      };
      const run = await show(hz, 50, walk, 'knight', undefined, hold(30));
      expect(run.plays.filter(([t]) => t > 3)).toEqual([[10, 'knight_run'], [30, 'knight_idle'], [31, 'knight_run']]);
      // the keys are up when he comes back: he stands at once, the hold does not outlive the pause
      left = 60;
      const stop = await show(hz, 50, (t) => (t >= 10 && t <= 30 ? { mx: 100 } : {}), 'knight', undefined, hold(30));
      expect(stop.plays.filter(([t]) => t > 3)).toEqual([[10, 'knight_run'], [30, 'knight_idle']]);
      left = 60;
      const parry = await show(hz, 50, (t) => ({ mx: 100, buttons: t === 20 ? PARRY : 0, orb: t === 25 }), 'knight', undefined, hold(24));
      expect(left).toBe(0);
      expect(frames(parry, 'knight_parry')).toEqual([1, 2, 3]);
      expect(span(parry, 'knight_parry')).toEqual([20, 32]);
    }
  });

  it('a tab that comes back after a minute: the pose goes on by the ticks that were made', async () => {
    let once = false;
    const s = await show(60, 60, (t) => ({ mx: 100, buttons: t === 20 ? PARRY : 0 }), 'knight', undefined, (t) => (t === 21 && !once ? ((once = true), 60_000) : undefined));
    expect(s.at.has(22)).toBe(false); // (at most five ticks in one frame)
    expect(span(s, 'knight_parry')).toEqual([20, 28]);
    expect(frames(s, 'knight_parry')).toEqual([1, 2, 3]);
    expect(s.plays.at(-1)).toEqual([29, 'knight_run']);
  });

  it('a new run starts standing, wherever the last one ended, also in the middle of a parry', async () => {
    let restarted = false;
    const after: string[] = [];
    await show(60, 40, (t) => (restarted ? {} : { mx: 100, buttons: t === 30 ? PARRY : 0 }), 'knight', undefined, (t, g) => {
      if (restarted) after.push(g.hero.anims.currentAnim!.key);
      else if (t === 32) {
        expect(g.hero.anims.currentAnim!.key).toBe('knight_parry');
        restarted = true;
        g.newRun();
      }
    });
    expect(after.length).toBeGreaterThan(30);
    expect(new Set(after)).toEqual(new Set(['knight_idle']));
  });
});
