// Stage U5b: the clustered edge markers of the effects look (src/render/markerView.ts).
import { describe, expect, it } from 'vitest';
import { withFeatures } from '../src/data/features';
import type { ViewRect } from '../src/render/camera';
import type { EdgeMarker } from '../src/render/edgeMarkers';
import { clusterMarkers, drawMarkers, edgeOf, MARKER_RULES as R, MarkerMemory, markerShape, type DrawMarker, type MarkerRules } from '../src/render/markerView';
import { alongEdge, hidden, markerTicks, PHONES, type MarkerRun } from './marker_tools';

const V: ViewRect = { x0: 100, y0: 20, x1: 300, y1: 260 };
const HERO = { x: 200, y: 140 };
type Color = EdgeMarker['color'];

/** A marker on the right edge at height y; its source `beyond` px outside. */
const right = (key: string, y: number, color: Color = 'violet', size: EdgeMarker['size'] = 1, beyond = 20): EdgeMarker => ({ key, x: V.x1 - 6, y, sx: V.x1 + beyond, sy: y, ang: 0, color, size });
const top = (key: string, x: number, color: Color = 'violet', size: EdgeMarker['size'] = 1): EdgeMarker => ({ key, x, y: V.y0 + 6, sx: x, sy: V.y0 - 20, ang: -Math.PI / 2, color, size });
const keys = (l: { key: string }[]): string[] => l.map((m) => m.key).sort();
const noCap: MarkerRules = { ...R, perEdge: 99, total: 99 };

describe('clusters', () => {
  it('knows the edge a marker sits on', () => {
    expect(edgeOf(right('a', 100), V)).toBe('right');
    expect(edgeOf(top('a', 200), V)).toBe('top');
    expect(edgeOf({ ...top('a', 200), y: V.y1 - 6 }, V)).toBe('bottom');
    expect(edgeOf({ ...right('a', 100), x: V.x0 + 6 }, V)).toBe('left');
  });

  it('a lone marker is drawn as it is', () => {
    const m = right('p1', 100, 'red', 2);
    expect(clusterMarkers([m], V, R)).toEqual([{ ...m, count: 1 }]);
    expect(clusterMarkers([], V, R)).toEqual([]);
  });

  it('neighbours of one colour become one marker at the most urgent member, with its size and the count', () => {
    const got = clusterMarkers([right('p1', 100), right('p2', 108, 'violet', 3), right('p3', 100 + R.merge + 8, 'violet', 2)], V, R);
    expect(got).toEqual([{ ...right('p2', 108, 'violet', 3), count: 3 }]);
  });

  it('equal sizes: the source nearest the hero leads, whatever the order of the list', () => {
    const a = right('p1', 100, 'violet', 2, 60);
    const b = right('p2', 106, 'violet', 2, 10);
    for (const l of [[a, b], [b, a]]) expect(clusterMarkers(l, V, R).map((m) => [m.key, m.count])).toEqual([['p2', 2]]);
  });

  it('colours never merge, nor do different edges', () => {
    const l = [right('p1', 100), right('p2', 100, 'red'), right('r3', 100, 'bone', 2), top('p4', V.x1 - 7)];
    expect(keys(clusterMarkers(l, V, noCap))).toEqual(['p1', 'p2', 'p4', 'r3']);
  });

  it('farther apart than the merge distance: two markers while there is room', () => {
    expect(keys(clusterMarkers([right('p1', 100), right('p2', 100 + R.merge + 1)], V, R))).toEqual(['p1', 'p2']);
    expect(clusterMarkers([right('p1', 100), right('p2', 100 + R.merge)], V, R)).toHaveLength(1);
  });

  it('every gap of a wall keeps its own marker (it says where it is safe)', () => {
    const l = [right('g1', 100, 'bone', 3), right('g2', 104, 'bone', 3), right('r3', 102, 'bone', 2)];
    expect(keys(clusterMarkers(l, V, R))).toEqual(['g1', 'g2', 'r3']);
  });
});

describe('caps', () => {
  /** Four violet markers on one edge, pairs too far apart to merge but near enough to fold. */
  const crowd = (): EdgeMarker[] => {
    const step = Math.floor((R.merge + R.reach - R.slack) / 2);
    return [0, 1, 2, 3].map((i) => right(`p${i}`, 60 + i * step, 'violet', i === 1 ? 1 : 2));
  };

  it('over the cap of an edge the least urgent marker folds into its neighbour, which counts it', () => {
    const got = clusterMarkers(crowd(), V, R);
    expect(keys(got)).toEqual(['p0', 'p2', 'p3']);
    expect(got.reduce((a, m) => a + m.count, 0)).toBe(4);
    expect(clusterMarkers(crowd(), V, noCap)).toHaveLength(4);
  });

  it('the cap yields: a surplus marker with no neighbour in reach stays', () => {
    const l = [0, 1, 2, 3, 4].map((i) => right(`p${i}`, 30 + i * (R.reach + 5)));
    expect(clusterMarkers(l, V, R)).toHaveLength(5);
  });

  it('a fold keeps `slack` in hand: farther than reach - slack it does not start', () => {
    const rules = { ...R, perEdge: 1 };
    const two = (d: number) => clusterMarkers([right('p1', 60, 'violet', 2), right('p2', 60 + d)], V, rules);
    expect(two(R.reach - R.slack)).toHaveLength(1);
    expect(two(R.reach - R.slack + 1)).toHaveLength(2);
  });

  it('a marker folds only into a head that is itself at least as urgent (not one that only has an urgent member)', () => {
    const memory = new MarkerMemory();
    const rules = { ...R, perEdge: 1 };
    const [a, b] = [right('p1', 110), right('p2', 100)]; // p1 leads: nearer
    clusterMarkers([a, b], V, rules, { hero: HERO, tick: 0, memory });
    const got = clusterMarkers([a, { ...b, size: 3 }, right('p3', 75, 'violet', 2)], V, rules, { hero: HERO, tick: 1, memory });
    expect(got.map((m) => [m.key, m.size])).toEqual([['p3', 2], ['p1', 3]]);
  });

  it('the total cap folds on every edge', () => {
    const step = R.merge + 1;
    const l = [right('a1', 60), right('a2', 60 + step), right('a3', 200), top('b1', 150), top('b2', 150 + step), top('b3', 250)];
    expect(clusterMarkers(l, V, R)).toHaveLength(R.total);
  });

  it('never folds a red marker of size 3, the boss or a gap: the cap yields', () => {
    const step = R.merge + 1;
    const red = [0, 1, 2, 3, 4, 5].map((i) => right(`p${i}`, 40 + i * step, 'red', 3));
    expect(clusterMarkers(red, V, R)).toHaveLength(6);
    const boss = [right('b', 60, 'violet', 1), ...[1, 2, 3, 4].map((i) => right(`p${i}`, 60 + i * step, 'violet', 2))];
    expect(keys(clusterMarkers(boss, V, R))).toContain('b');
    const gaps = [1, 2, 3, 4, 5, 6].map((i) => right(`g${i}`, 40 + 3 * i, 'bone', 3));
    expect(clusterMarkers(gaps, V, R)).toHaveLength(6);
  });
});

describe('what lies on top', () => {
  it('a lethal marker is never under a parryable one, a gap is never under anything', () => {
    // the Eye fires its beam while it winds up the next attack: two markers on one pixel
    const beam = { ...right('m6', 100, 'red', 3), sx: 330 };
    const boss = { ...right('b', 100, 'violet', 3), sx: 330 };
    for (const l of [[beam, boss], [boss, beam]]) expect(clusterMarkers(l, V, R).map((m) => m.key)).toEqual(['b', 'm6']);
    expect(clusterMarkers([right('g1', 120, 'bone', 3, 20), right('p1', 120, 'red', 3, 5), right('r2', 120, 'bone', 2), right('p3', 120, 'violet', 3, 1)], V, R).map((m) => m.key)).toEqual(['p3', 'r2', 'p1', 'g1']);
  });

  it('inside a colour the most urgent is drawn last', () => {
    expect(clusterMarkers([right('p1', 60, 'violet', 3), right('p2', 120, 'violet', 1), right('p3', 180, 'violet', 2)], V, R).map((m) => m.key)).toEqual(['p2', 'p3', 'p1']);
  });
});

describe('the fairness invariant', () => {
  /** A list as bad as it gets: many markers of all kinds, crowded together. */
  function randomList(rnd: () => number, n: number): EdgeMarker[] {
    const pick = <T>(l: readonly T[]): T => l[Math.floor(rnd() * l.length)]!;
    return Array.from({ length: n }, (_, i) => {
      const color = pick(['violet', 'violet', 'red', 'bone'] as const);
      const key = i === 0 ? 'b' : color === 'bone' && rnd() < 0.5 ? `g${i}` : `p${i}`;
      const size = pick([1, 2, 3] as const);
      const beyond = 1 + rnd() * 150;
      const [w, h] = [V.x1 - V.x0 - 12, V.y1 - V.y0 - 12];
      const t = rnd() < 0.1 ? pick([0, 1]) : rnd(); // corners too
      const side = pick([0, 1, 2, 3]);
      const [x, y] = side < 2 ? [side ? V.x1 - 6 : V.x0 + 6, V.y0 + 6 + t * h] : [V.x0 + 6 + t * w, side === 2 ? V.y0 + 6 : V.y1 - 6];
      const ang = Math.atan2(y - HERO.y, x - HERO.x);
      return { key, x, y, sx: x + Math.cos(ang) * beyond, sy: y + Math.sin(ang) * beyond, ang, color, size };
    });
  }
  const dice = (seed: number) => () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;

  function check(raw: EdgeMarker[], drawn: DrawMarker[], rect: ViewRect): void {
    expect(hidden(raw, drawn, rect, R.reach)).toEqual([]);
    // the urgent ones never lose more than the plain merge distance; a gap loses nothing
    expect(hidden(raw.filter((m) => m.key === 'b' || (m.color === 'red' && m.size === 3)), drawn, rect, R.merge + R.slack)).toEqual([]);
    expect(raw.filter((m) => m.key.startsWith('g') && !drawn.some((d) => d.key === m.key))).toEqual([]);
    // nothing is invented and nothing is counted twice
    for (const d of drawn) expect(raw.some((m) => m.key === d.key && m.x === d.x && m.y === d.y && m.color === d.color && m.ang === d.ang)).toBe(true);
    expect(drawn.reduce((a, d) => a + d.count, 0)).toBe(raw.length);
  }

  it('holds on 4000 random lists', () => {
    const rnd = dice(5);
    for (let i = 0; i < 4000; i++) {
      const raw = randomList(rnd, 1 + Math.floor(rnd() * 24));
      check(raw, clusterMarkers(raw, V, R), V);
    }
  });

  it('holds with memory on random lists that move, vanish, change size and colour', () => {
    const rnd = dice(9);
    for (let run = 0; run < 60; run++) {
      const memory = new MarkerMemory();
      let raw = randomList(rnd, 14);
      for (let tick = 0; tick < 200; tick += 1 + Math.floor(rnd() * 3)) {
        check(raw, clusterMarkers(raw, V, R, { hero: HERO, tick, memory }), V);
        const next = randomList(rnd, 14);
        raw = raw.flatMap((m, i) => (rnd() < 0.03 ? [] : rnd() < 0.05 ? [next[i % 14]!] : [{ ...m, ...(m.x === V.x0 + 6 || m.x === V.x1 - 6 ? { y: Math.min(V.y1 - 6, Math.max(V.y0 + 6, m.y + rnd() * 6 - 3)) } : {}), ...(rnd() < 0.05 ? { size: next[i % 14]!.size } : {}) }]));
        raw = raw.filter((m, i) => raw.findIndex((q) => q.key === m.key) === i);
        if (raw.length < 6) raw = randomList(rnd, 14);
      }
    }
  });

  const flags = withFeatures('bosses', 'bossOrder', 'bossMotion', 'bossMoves', 'knot', 'briar', 'patternPack');
  const RUNS: [string, Omit<MarkerRun, 'seed' | 'hero'>][] = [
    ['waves 6+ (production rules)', { startWave: 6, ticks: 2400, immortal: true }],
    ['waves 6+ (every dark block)', { startWave: 6, ticks: 2400, immortal: true, features: flags }],
    ...(['eye', 'lich', 'thorn', 'toller'] as const).map((k): [string, Omit<MarkerRun, 'seed' | 'hero'>] => [`boss ${k}`, { startWave: 3, ticks: 3600, immortal: true, oneFight: true, features: flags, firstBoss: k }]),
    ['a whole run from wave 0', { ticks: 3600 }],
  ];
  for (const [name, o] of RUNS)
    it(`holds on every tick of bot runs: ${name}`, { timeout: 120_000 }, () => {
      let markers = 0;
      let merged = 0;
      [1, 7, 42, 1234, 99991, 31337].forEach((seed, i) => {
        for (const hero of ['knight', 'wisp'] as const) {
          const memory = new MarkerMemory();
          for (const t of markerTicks({ seed, hero, ...o, phone: Object.keys(PHONES)[i % 4]!, reduced: i % 2 === 1 })) {
            const drawn = clusterMarkers(t.raw, t.rect, R, { hero: t.hero, tick: t.tick, memory });
            check(t.raw, drawn, t.rect);
            markers += t.raw.length;
            merged += t.raw.length - drawn.length;
          }
        }
      });
      expect(markers).toBeGreaterThan(1000);
      expect(merged).toBeGreaterThan(100);
    });
});

describe('stable clusters', () => {
  const live = () => {
    const memory = new MarkerMemory();
    return (l: EdgeMarker[], tick: number, rules = R) => clusterMarkers(l, V, rules, { hero: HERO, tick, memory });
  };

  it('the head is kept until another member is a size more urgent for swapTicks; the size follows at once', () => {
    const at = live();
    expect(at([right('p1', 100, 'violet', 2), right('p2', 106)], 0).map((m) => m.key)).toEqual(['p1']);
    // equally urgent and nearer: no swap, ever
    for (let t = 1; t < 40; t++) expect(at([right('p1', 100, 'violet', 2, 50), right('p2', 106, 'violet', 2, 5)], t)[0]!.key).toBe('p1');
    const l = [right('p1', 100, 'violet', 2), right('p2', 106, 'violet', 3)];
    for (let t = 40; t < 40 + R.swapTicks; t++) expect(at(l, t)[0]).toMatchObject({ key: 'p1', size: 3, count: 2 });
    expect(at(l, 40 + R.swapTicks)[0]).toMatchObject({ key: 'p2', size: 3, count: 2 });
  });

  it('a size that flickers never swaps the head', () => {
    const at = live();
    at([right('p1', 100, 'violet', 2), right('p2', 106)], 0);
    for (let t = 1; t < 200; t++) expect(at([right('p1', 100, 'violet', 2), right('p2', 106, 'violet', t % 7 ? 3 : 2)], t)[0]!.key).toBe('p1');
  });

  it('two markers that drift about the merge distance merge once and stay merged', () => {
    const at = live();
    let changes = 0;
    let n = 0;
    for (let t = 0; t < 120; t++) {
      const got = at([right('p1', 100, 'violet', 2), right('p2', 100 + R.merge + Math.sin(t + 1) * 1.5)], t);
      if (got.length !== n) changes++;
      n = got.length;
    }
    expect([changes, n]).toEqual([2, 1]); // (it starts apart, then one merge)
  });

  it('several frames in one tick, a pause and a new run', () => {
    const at = live();
    const l = [right('p1', 100, 'violet', 2), right('p2', 106)];
    at(l, 500);
    const up = [right('p1', 100, 'violet', 2), right('p2', 106, 'violet', 3)];
    for (let i = 0; i < 50; i++) expect(at(up, 501)[0]!.key).toBe('p1'); // time stands still: no swap
    expect(at(up, 0)[0]!.key).toBe('p2'); // the tick went back: a new run remembers nothing
  });

  it('a head that is gone hands over to the most urgent member that is left', () => {
    const at = live();
    at([right('p1', 100, 'violet', 3), right('p2', 104), right('p3', 108, 'violet', 2)], 0);
    expect(at([right('p2', 104), right('p3', 108, 'violet', 2)], 1)).toEqual([{ ...right('p3', 108, 'violet', 2), count: 2 }]);
  });

  /** How often a marker that was drawn disappears although its raw marker is still there, after less than holdTicks. */
  const blinks = (frames: (t: number) => EdgeMarker[], ticks: number): number => {
    const at = live();
    const born = new Map<string, number>();
    let n = 0;
    for (let t = 0; t < ticks; t++) {
      const l = frames(t);
      const now = new Set(at(l, t).map((m) => m.key));
      for (const [k, b] of born) if (!now.has(k)) (born.delete(k), l.some((m) => m.key === k) && t - b < R.holdTicks && n++);
      for (const k of now) if (!born.has(k)) born.set(k, t);
    }
    return n;
  };

  it('over a cap an established marker does not give way to a newcomer, however near its source', () => {
    const at = live();
    const old = [right('p1', 60, 'violet', 2, 40), right('p2', 140, 'violet', 2, 40), right('p3', 220, 'violet', 2, 40)];
    for (let t = 0; t < 30; t++) at(old, t);
    for (let t = 30; t < 80; t++) expect(keys(at(t % 2 ? [...old, right('p9', 115, 'violet', 2, 5)] : old, t))).toEqual(['p1', 'p2', 'p3']);
    // a more urgent newcomer is drawn too (the cap yields) and takes over only once it has lasted
    const big = [...old, right('p8', 115, 'violet', 3, 5)];
    for (let t = 80; t < 80 + R.holdTicks; t++) expect(keys(at(big, t))).toEqual(['p1', 'p2', 'p3', 'p8']);
    expect(keys(at(big, 80 + R.holdTicks))).toEqual(['p1', 'p3', 'p8']);
  });

  it('a red marker between two sizes and a marker on a corner do not blink', () => {
    const three = [right('p1', 60, 'red', 3), right('p2', 150, 'red', 3), right('p3', 220, 'red', 3)];
    expect(blinks((t) => [...three, right('p4', 90, 'red', t % 2 ? 3 : 2)], 100)).toBe(0);
    const rest = [right('p1', 60, 'violet', 2), right('p2', 120, 'violet', 2), right('p3', 180, 'violet', 2)];
    expect(blinks((t) => [...rest, t % 2 ? { ...top('p4', V.x1 - 6), y: V.y0 + 6.5 } : { ...top('p4', V.x1 - 6.5) }], 100)).toBe(0);
  });

  it('a cluster stays one cluster when its head is gone, also when it had been folded over a cap', () => {
    const [a, b, c] = [right('p1', 60, 'violet', 3), right('p2', 60 + R.merge + 6), right('p3', 60 + 2 * R.merge + 12)];
    const rules = { ...R, perEdge: 1 };
    const at = live();
    expect(at([a, b, c], 0, rules)).toHaveLength(1);
    // p1 enters the view: p2 and p3 are 20 px apart, but were one marker a tick ago
    expect(at([b, c], 1, R).map((m) => [m.key, m.count])).toEqual([['p3', 2]]);
  });
});

describe('the look', () => {
  type Tri = readonly [number, number, number, number, number, number];
  const at = (deg: number, size: EdgeMarker['size'], count = 1, color: Color = 'violet'): DrawMarker => ({ key: 'p1', x: 200.4, y: 100.7, sx: 0, sy: 0, ang: (deg * Math.PI) / 180, color, size, count });
  const area = (t: Tri): number => ((t[2] - t[0]) * (t[5] - t[1]) - (t[4] - t[0]) * (t[3] - t[1])) / 2;
  /** The smallest distance from the point to the triangle's edges, positive inside. */
  const depth = (t: Tri, x: number, y: number): number => {
    const s = Math.sign(area(t));
    return Math.min(...[0, 2, 4].map((i) => {
      const [ax, ay, bx, by] = [t[i]!, t[i + 1]!, t[(i + 2) % 6]!, t[(i + 3) % 6]!];
      return (s * ((bx - ax) * (y - ay) - (by - ay) * (x - ax))) / Math.hypot(bx - ax, by - ay);
    }));
  };

  it('the triangle is the old one (place, angle, size); the outline lies 1 px outside every side of it', () => {
    for (const size of [1, 2, 3] as const)
      for (let deg = 0; deg < 360; deg += 5) {
        const m = at(deg, size);
        const { tri, outline } = markerShape(m);
        const [len, w, dx, dy, r] = [3 + size * 2, 1.5 + size, Math.cos(m.ang), Math.sin(m.ang), Math.round];
        expect(tri).toEqual([
          r(m.x + dx * len * 0.6), r(m.y + dy * len * 0.6),
          r(m.x - dx * len * 0.4 - dy * w), r(m.y - dy * len * 0.4 + dx * w),
          r(m.x - dx * len * 0.4 + dy * w), r(m.y - dy * len * 0.4 - dx * w),
        ]);
        expect(Math.abs(area(tri))).toBeGreaterThan(3);
        for (const i of [0, 2, 4]) expect(depth(outline, tri[i]!, tri[i + 1]!)).toBeCloseTo(1, 6);
      }
  });

  it('pips: none, one, at most two, behind the triangle (towards the hero) and clear of it', () => {
    for (const size of [1, 2, 3] as const)
      for (let deg = 0; deg < 360; deg += 5) {
        expect([1, 2, 3, 9].map((n) => markerShape(at(deg, size, n)).pips.length)).toEqual([0, 1, 2, 2]);
        const m = at(deg, size, 3);
        const { tri, pips } = markerShape(m);
        for (const [x, y] of pips) {
          for (const [cx, cy] of [[x, y], [x + 2, y], [x, y + 2], [x + 2, y + 2]] as const) expect(depth(tri, cx, cy)).toBeLessThan(0);
          expect((x + 1 - m.x) * Math.cos(m.ang) + (y + 1 - m.y) * Math.sin(m.ang)).toBeLessThan(0);
        }
        expect(Math.hypot(pips[0]![0] - pips[1]![0], pips[0]![1] - pips[1]![1])).toBeGreaterThanOrEqual(3);
      }
  });

  it('draws each marker as outline, triangle, pips: palette colours, opaque, no disc', () => {
    const cmds: [string, ...number[]][] = [];
    const pen = new Proxy({}, { get: (_t, k: string) => (...a: number[]) => (cmds.push([k, ...a]), pen) }) as Parameters<typeof drawMarkers>[0];
    drawMarkers(pen, [at(0, 1), at(90, 3, 2, 'red'), at(10, 3, 1, 'bone')]);
    expect(new Set(cmds.map((c) => c[0]))).toEqual(new Set(['fillStyle', 'fillTriangle', 'fillRect']));
    expect(cmds.filter((c) => c[0] === 'fillStyle').map((c) => [c[1], c[2]])).toEqual([[0x3d2a78, 1], [0x9b6bff, 1], [0x6e1423, 1], [0xd12b3a, 1], [0x3a4558, 1], [0xd9d2c0, 1]]);
  });
});
