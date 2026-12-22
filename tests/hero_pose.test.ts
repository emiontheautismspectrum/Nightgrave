/** The pure timing of the hero's poses (src/render/heroPose.ts). In the real scene: tests/hero_pose_rates.test.ts. */
import { expect, it } from 'vitest';
import { HeroPose, MOVED_PX, ticksOf, wantPose } from '../src/render/heroPose';
import { STEP_MS } from '../src/render/runDriver';

it('moving is a question, not a step: asking twice, or feeding a tick twice, changes nothing', () => {
  const p = new HeroPose(10, 10);
  expect([p.moved(), p.moving()]).toEqual([false, false]);
  p.tick(1, 12, 10);
  p.tick(1, 12, 10);
  expect([p.moving(), p.moving(), p.moved(), p.moved()]).toEqual([true, true, true, true]);
  expect(p.step).toEqual({ x: 2, y: 0 });
  p.tick(2, 12, 10);
  expect([p.moved(), p.moving(), p.moving()]).toEqual([false, true, true]); // the hold
  p.tick(3, 12, 10);
  expect(p.moving()).toBe(false);
});

it('the threshold is per tick', () => {
  const p = new HeroPose(0, 0);
  for (let t = 1; t < 50; t++) {
    p.tick(t, t * MOVED_PX * 0.9, 0); // a creep never runs, however far he gets
    expect(p.moving()).toBe(false);
  }
});

it('a parry pose lasts its ticks, stands still in a hit pause, and shows every frame equally long', () => {
  const shown = (hits: number[]): string => {
    const p = new HeroPose(0, 0);
    p.tick(100, 0, 0);
    p.parry(9);
    let out = '';
    for (let t = 100; t === 100 || p.parrying(); ) {
      if (hits.includes(t)) p.hit(4);
      out += p.parryFrame(3);
      p.tick(++t, 0, 0);
    }
    return out;
  };
  expect(shown([])).toBe('000111222');
  expect(shown([100])).toBe('0000000111222');
  expect(shown([105])).toBe('0001111111222');
  expect(shown([102, 103, 105])).toBe('0000000111222'); // hits in a pause do not add up
  expect(shown([100, 104])).toBe('00000000000111222'); // a hit right after it does
});

it('no pause for a skin without one; no pose before the first parry', () => {
  const p = new HeroPose(0, 0);
  expect(p.parrying()).toBe(false);
  p.tick(1, 0, 0);
  p.parry(2);
  p.hit(0);
  p.tick(2, 0, 0);
  expect([p.parrying(), p.parryFrame(2)]).toEqual([true, 1]);
  p.tick(3, 0, 0);
  expect([p.parrying(), p.parryFrame(2)]).toEqual([false, 1]);
});

it('durations become whole ticks', () => {
  expect([150, 200, 60, 0, 1].map((ms) => ticksOf(ms, STEP_MS))).toEqual([9, 12, 4, 0, 1]);
});

it('a dash wins, a parry holds, a skin without a run glides', () => {
  const s = { dashing: false, parrying: false, moving: true, hasRun: true };
  expect(wantPose(s)).toBe('run');
  expect(wantPose({ ...s, moving: false })).toBe('idle');
  expect(wantPose({ ...s, hasRun: false })).toBe('idle');
  expect(wantPose({ ...s, parrying: true })).toBeNull();
  expect(wantPose({ ...s, parrying: true, dashing: true })).toBe('dash');
});
