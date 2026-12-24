/** The automatic drop to low effects (src/render/perfWatch.ts): fast enough on a slow device, never by a hitch, never undone. */
import { describe, expect, it } from 'vitest';
import { PERF, PerfWatch } from '../src/render/perfWatch';

/** Seconds until it drops on frames of `ms(i)` milliseconds; null = not within `limit` seconds. */
function dropAfter(ms: (i: number) => number, limit = 600): number | null {
  const w = new PerfWatch();
  for (let i = 0, t = 0; t < limit * 1000; i++) {
    t += ms(i);
    if (w.frame(ms(i))) return t / 1000;
  }
  return null;
}

describe('PerfWatch', () => {
  it('leaves the effects of a device that keeps up: 60, 120 and 50 Hz, with jitter', () => {
    for (const hz of [120, 60, 50]) expect(dropAfter((i) => 1000 / hz + Math.sin(i) * 1.5), `${hz} Hz`).toBeNull();
  });

  it('drops fast on a slow one: 30 fps within 1.2 s, 40 fps within 2 s, 45 fps within 4 s', () => {
    expect(dropAfter(() => 1000 / 30)).toBeLessThan(1.2);
    expect(dropAfter(() => 1000 / 40)).toBeLessThan(2);
    expect(dropAfter(() => 1000 / 45)).toBeLessThan(4);
  });

  it('does not need every frame to be slow: 40 fps with a quick frame every half a second', () => {
    expect(dropAfter((i) => (i % 20 ? 25 : 16))).toBeLessThan(2.5);
  });

  it('does not count a hitch: 200 ms every 5 s, or two in a row', () => {
    expect(dropAfter((i) => (i % 300 === 200 ? 200 : 1000 / 60))).toBeNull();
    expect(dropAfter((i) => (i === 200 || i === 201 ? 200 : 1000 / 60))).toBeNull();
  });

  it('the price of the narrow line, as docs/LIGHT_V2.md says it: a slow screen counts as a slow device', () => {
    expect(dropAfter(() => 1000 / 48)).toBeLessThan(10); // a screen of 48 Hz
    const hitch = (hz: number, ms: number, frames = 1): number | null => dropAfter((i) => (i >= 1000 && i < 1000 + frames ? ms : 1000 / hz));
    expect([hitch(50, 70), hitch(60, 199), hitch(60, 199, 2)]).toEqual([null, null, null]);
    expect([hitch(50, 100), hitch(60, 199, 3)]).toEqual([expect.any(Number), expect.any(Number)]);
  });

  it('is never undone, and says so only once', () => {
    const w = new PerfWatch();
    let said = 0;
    for (let i = 0; i < 300; i++) said += Number(w.frame(33));
    for (let i = 0; i < 36000; i++) said += Number(w.frame(i % 600 < 300 ? 8 : 33));
    expect([w.dropped, said]).toEqual([true, 1]);
  });

  it('starts from a good frame rate', () => {
    const w = new PerfWatch();
    expect(w.frame(200)).toBe(false);
    expect(PERF.slowMs).toBeGreaterThan(20);
  });
});
