/**
 * The hero's poses do not depend on the refresh rate: the REAL GameScene (tests/fake_phaser.ts) runs the same sim ticks at
 * 60 / 90 / 120 / 144 Hz (and at 30 and 240) and must show the same pose on every tick. Two bugs from before this test:
 * above 60 Hz the Knight's run fell back to idle on every render frame without a sim tick, and a parry that hit in the
 * second half of its pulse lost its last frames.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { withFeatures } from '../src/data/features';
import type { HeroId } from '../src/data/heroes';
import type { SkinId } from '../src/render/heroViews';
import { spawnProjectile } from '../src/sim/waves';
import { fakeBrowser, type FakeObject } from './fake_phaser';
import { startScene } from './look_tools';

vi.mock('phaser', async () => ({ default: (await import('./fake_phaser')).Phaser }));
beforeEach(() => fakeBrowser());

const PARRY = 1;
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

/** Play `ticks` sim ticks, steered by `go(tick)`, on a display of `hz`; no threat comes near but the orbs asked for. */
async function show(hz: number, ticks: number, go: (tick: number) => Go, hero: HeroId = 'knight', skin?: SkinId): Promise<Shown> {
  const { scene, tick } = await startScene({ seed: 5, hero, preview: { features: withFeatures(), ...(skin ? { skin } : {}) } });
  const { InputCollector } = await import('../src/render/input');
  InputCollector.prototype.sample = () => {
    const st = scene.sim.state;
    const g = go(st.tick + 1);
    st.projectiles.length = st.casters.length = st.telegraphs.length = 0;
    if (g.orb) spawnProjectile(st, scene.sim.params, 'orb_small', st.hero.x + 12 * st.hero.aimX, st.hero.y + 12 * st.hero.aimY, 0, 0);
    return { cursor: false, mx: g.mx ?? 0, my: g.my ?? 0, buttons: g.buttons ?? 0 };
  };
  const o = (scene as unknown as { hero: FakeObject }).hero;
  const out: Shown = { at: new Map(), plays: [] };
  const play = o.play.bind(o);
  o.play = (k) => (out.plays.push([scene.sim.state.tick, typeof k === 'string' ? k : k.key]), play(k));
  while (scene.sim.state.tick < ticks) {
    const t = tick(1000 / hz + 1e-6).tick;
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
