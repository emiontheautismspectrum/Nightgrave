/**
 * The Monk's palm (src/render/monkPalm.ts, palmArt.ts, palmView.ts; FEATURES.newHeroes): one open hand in black, white
 * and grey that flies out along the aim, strikes at the far edge of the zone, lies there spent for a moment and dissolves. It shows the strike and is no
 * outline of the zone (what the sim destroys: tests/new_heroes_sim.test.ts). First the drawings and the pure half, then the
 * real GameScene on tests/fake_phaser.ts.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import atlas from '../assets/atlas/nightgrave.json';
import { withFeatures } from '../src/data/features';
import { FX_DEPTH } from '../src/render/fxV2';
import { PixelBuf } from '../src/render/heroPixels';
import { zoneGeom, type ArcGeom } from '../src/render/knightArc';
import { PALM, palmBox, PALM_COLORS, PALM_LOOKS, palmMirrored, palmPixels, palmPlace, PALM_READY, palmSector, PALM_SHADED, PalmStrike, PALM_WAIT } from '../src/render/monkPalm';
import { CLOUD_ART, PALM_ART, PALM_VIEWS, type PalmArt, type PalmLook } from '../src/render/palmArt';
import { makeParams } from '../src/sim/params';
import { isParryActive, parryActiveTicks, parryCooldownLeft, Sim } from '../src/sim/sim';
import type { Caster, Projectile, SimState } from '../src/sim/state';
import { fakeBrowser, type FakeObject } from './fake_phaser';
import { startScene, type LookRun, type Scene } from './look_tools';
import { decode } from './png';

vi.mock('phaser', async () => ({ default: (await import('./fake_phaser')).Phaser }));
beforeAll(() => fakeBrowser());

const NEW = withFeatures('newHeroes');
const MONK = makeParams('hard', 'monk', NEW);
const DEG = Math.PI / 180;
const norm = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
interface Px { x: number; y: number; col: number; a: number }
const list = (b: PixelBuf): Px[] => Array.from({ length: b.n }, (_, i) => ({ x: b.x[i]!, y: b.y[i]!, col: b.col[i]!, a: b.a[i]! }));
const key = (q: { x: number; y: number }): string => `${q.x},${q.y}`;
const PLACES = [[240, 135], [240.3, 135.7], [200.9, 100.1]] as const;
/** The colours of the hand itself; the ones after them are the faint ones (afterimages, clouds). */
const SOLID = 4;
/** The live ticks of a parry (an ember charge or two make it longer), then those of its end: [age, over]. */
const LIVE = [1, 2, 3, 4, 5, 6, 7].map((age) => [age, 0] as const);
const LINGER = PALM.hold + PALM.dissolve;
const LINGER_STEADY = PALM.quickHold + PALM.quick;
const END = Array.from({ length: LINGER }, (_, i) => [6 + i, 1 + i] as const);

/** A parry pressed at `place` with the aim at `deg`. */
const aimed = (deg: number, [x, y]: readonly [number, number] = PLACES[0]): PalmStrike => {
  const st = new Sim(1, 'hard', { hero: 'monk', features: NEW }).state;
  Object.assign(st.hero, { x, y, aimX: Math.cos(deg * DEG), aimY: Math.sin(deg * DEG), parryStart: st.tick });
  const s = new PalmStrike();
  s.follow(st, MONK);
  return s;
};
const picture = (s: PalmStrike, age: number, over = 0, steady = false, opacity = 1): Px[] => {
  const b = new PixelBuf();
  palmPixels(b, s, age, over, steady, opacity);
  expect(b.n).toBeLessThan(PixelBuf.CAP);
  return list(b);
};
const solid = (px: Px[]): Px[] => px.filter((q) => q.col < SOLID);
const box = (px: { x: number; y: number }[]): [number, number, number, number] => [Math.min(...px.map((q) => q.x)), Math.min(...px.map((q) => q.y)), Math.max(...px.map((q) => q.x)) + 1, Math.max(...px.map((q) => q.y)) + 1];

describe('the drawings', () => {
  const rows = (a: PalmArt): number[][] => {
    const g = Array.from({ length: a.h }, () => Array<number>(a.w).fill(-1));
    a.c.forEach((c, i) => (g[a.y[i]!]![a.x[i]!] = c));
    return g;
  };
  const shade = (c: number): number => ((c >> 16) + ((c >> 8) & 255) + (c & 255)) / 3;
  const light = (a: PalmArt): number => {
    const lit = [...a.c].filter((c) => c > 0).map((c) => shade(PALM_COLORS[c]!));
    return lit.reduce((t, v) => t + v, 0) / lit.length;
  };

  it('five views in three sizes, each one upright open hand with a closed dark outline', () => {
    expect(PALM_VIEWS).toHaveLength(5);
    for (const view of PALM_VIEWS)
      PALM_ART[view].forEach((a, size) => {
        const g = rows(a);
        const at = (x: number, y: number): number => g[y]?.[x] ?? -1;
        const where = `${view} ${size}`;
        expect(a.h, where).toBe([16, 26, 37][size]);
        expect(a.w, where).toBeLessThanOrEqual([12, 22, 32][size]!);
        // one piece: no loose pixel
        const seen = new Set<string>();
        for (const todo: [number, number][] = [[a.x[0]!, a.y[0]!]]; todo.length; ) {
          const [x, y] = todo.pop()!;
          if (at(x, y) < 0 || seen.has(`${x},${y}`)) continue;
          seen.add(`${x},${y}`);
          for (let i = 0; i < 9; i++) todo.push([x + (i % 3) - 1, y + Math.floor(i / 3) - 1]);
        }
        expect(seen.size, where).toBe(a.c.length);
        // the outline has no gap
        const open = [...a.c].filter((c, i) => c > 0 && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => at(a.x[i]! + dx!, a.y[i]! + dy!) < 0));
        expect(open, where).toEqual([]);
        if (!size) return; // (the small hand has its fingers closed)
        // the fingers are up: a row crosses four of them, further down the thumb is the fifth, then comes the one palm
        const strokes = g.map((r) => r.filter((c, x) => c > 0 && !((r[x - 1] ?? -1) > 0)).length);
        const four = strokes.indexOf(4);
        const five = strokes.indexOf(5);
        expect(four / a.h, where).toBeLessThan(0.3);
        expect(five, where).toBeGreaterThan(four);
        expect(five / a.h, where).toBeLessThan(0.5);
        expect(Math.max(...strokes), where).toBe(5);
        expect(Math.min(...strokes.slice(five, Math.round(a.h * 0.8))), where).toBeLessThanOrEqual(2);
      });
  });

  it('white, greys and ink only: no gold, violet, red or teal, also where it goes dark; the back of the hand is a shade darker', () => {
    for (const c of [...PALM_COLORS, ...PALM_SHADED.filter((q) => q >= 0)]) {
      const rgb = [c >> 16, (c >> 8) & 255, c & 255];
      expect(Math.max(...rgb) - Math.min(...rgb), c.toString(16)).toBeLessThanOrEqual(30);
    }
    expect(shade(PALM_COLORS[PALM_READY]!)).toBeGreaterThan(245);
    // dark: none of it brighter than the stone of the floor (#262e3d); what is faint is not there at all
    expect(PALM_SHADED).toHaveLength(PALM_COLORS.length);
    for (const c of PALM_SHADED) expect(c < 0 || shade(c) <= shade(0x262e3d)).toBe(true);
    expect(PALM_SHADED.slice(SOLID)).toEqual(PALM_COLORS.slice(SOLID).map(() => -1));
    for (const size of [0, 1, 2] as const) {
      expect(light(PALM_ART.up[size])).toBeLessThan(light(PALM_ART.down[size]) - 10);
      expect(light(PALM_ART.upSide[size])).toBeLessThan(light(PALM_ART.side[size]) - 10);
    }
  });
});

describe('which hand, where', () => {
  const EIGHT: [number, PalmLook, boolean][] = [
    [0, 'side', false], [45, 'downSide', false], [90, 'down', false], [135, 'downSide', true],
    [180, 'side', true], [225, 'upSide', true], [270, 'up', false], [315, 'upSide', false],
  ];
  it('the right view for all eight aims, each over its 45 degrees; the ones to the left are mirrored', () => {
    for (const [deg, look, mirrored] of EIGHT)
      for (const off of [-22, -9, 0, 9, 22]) {
        const s = aimed(deg + off);
        expect([PALM_LOOKS[s.sector], palmMirrored(s.sector)], `${deg + off}`).toEqual([look, mirrored]);
        // and the picture IS that drawing, every pixel of it once
        const px = solid(picture(s, 5));
        const art = PALM_ART[look][2];
        const [x0, y0] = box(px);
        const want = new Map(Array.from(art.c, (c, i) => [`${x0 + (mirrored ? art.w - 1 - art.x[i]! : art.x[i]!)},${y0 + art.y[i]!}`, c]));
        expect(px).toHaveLength(want.size);
        expect(px.filter((q) => want.get(key(q)) !== q.col), `${deg + off}`).toEqual([]);
      }
  });

  it('left is the exact mirror image of right, on every tick', () => {
    for (const deg of [-66, -45, -20, 0, 20, 45, 66])
      for (const [age, over] of [...LIVE, ...END]) {
        const flip = (q: Px): string => `${2 * PLACES[0][0] - 1 - q.x},${q.y},${q.col},${q.a}`;
        const same = (q: Px): string => `${key(q)},${q.col},${q.a}`;
        expect(picture(aimed(deg), age, over).map(flip).sort(), `${deg}, tick ${age}`).toEqual(picture(aimed(180 - deg), age, over).map(same).sort());
      }
  });

  it('its middle flies out along the aim to the strike on tick 4, holds there and is never farther from him than the zone reaches', () => {
    for (const place of PLACES)
      for (let deg = 0; deg < 360; deg += 3) {
        const s = aimed(deg, place);
        const [ux, uy] = [Math.cos(deg * DEG), Math.sin(deg * DEG)];
        const along: number[] = [];
        const height: number[] = [];
        for (const [age, over] of [...LIVE, ...END]) {
          const at = palmPlace(s, age, over, false, { size: 0, dx: 0, dy: 0 });
          const { w, h } = PALM_ART[PALM_LOOKS[s.sector]!][at.size]!;
          const [ox, oy] = [(palmMirrored(s.sector) ? -1 : 1) * (at.dx - (w >> 1) + w / 2), at.dy - (h >> 1) + h / 2];
          const where = `${deg} deg at ${place}, tick ${age}`;
          if (!over) {
            const b = box(solid(picture(s, age)));
            expect([(b[0] + b[2]) / 2, (b[1] + b[3]) / 2], where).toEqual([s.x + ox, s.y + oy]); // that IS the middle of what is drawn
          }
          expect(Math.hypot(s.x + ox - place[0], s.y + oy - place[1]), where).toBeLessThanOrEqual(MONK.parryRadius);
          expect(Math.abs(ox * uy - oy * ux), where).toBeLessThanOrEqual(Math.SQRT2 + 1e-9); // (on whole pixels, and the middle of an odd drawing is half a pixel off)
          along.push(ox * ux + oy * uy);
          height.push(h);
        }
        for (const i of [1, 2, 3]) expect(along[i]! - along[i - 1]!, `${deg} deg, tick ${i + 1}`).toBeGreaterThan(1);
        expect(height.slice(0, 4)).toEqual([26, 26, 26, 37]); // it does not only move: it grows
        expect(new Set(along.slice(3, LIVE.length + PALM.hold)).size).toBe(1); // (the hold too: it stands still)
        for (let i = LIVE.length; i < along.length; i++) expect(along[i]! - along[3]!).toBeGreaterThanOrEqual(-0.75);
        expect(along.at(-1)! - along[3]!).toBeLessThanOrEqual(PALM.drift + 1);
        // full size at the far edge: the hand reaches it and hardly beyond
        const far = Math.max(...solid(picture(s, 4)).map((q) => (q.x + 0.5 - place[0]) * ux + (q.y + 0.5 - place[1]) * uy));
        expect(far, `${deg} deg`).toBeGreaterThan(MONK.parryRadius - 4);
        expect(far, `${deg} deg`).toBeLessThan(MONK.parryRadius + 9);
      }
  });

  it('starts as the medium hand, well on its way; full size arrives with the strike on tick 4', () => {
    const s = aimed(0);
    const at = (age: number): object => ({ ...palmPlace(s, age, 0, false, { size: 0, dx: 0, dy: 0 }) });
    expect([1, 2, 3, 4, 5].map(at)).toEqual([{ size: 1, dx: 21, dy: 0 }, { size: 1, dx: 23, dy: 0 }, { size: 1, dx: 26, dy: 0 }, { size: 2, dx: 29, dy: 0 }, { size: 2, dx: 29, dy: 0 }]);
  });
});

describe('the picture', () => {
  /** The box of afterimage `i` (0 = the small hand, 1 = the medium one). */
  const ghostBox = (s: PalmStrike, i: number): [number, number, number, number] => {
    const [size, way] = PALM.ghosts[i]!;
    const look = PALM_LOOKS[s.sector]!;
    const { w, h } = PALM_ART[look][size]!;
    const mirrored = palmMirrored(s.sector);
    const x = Math.round((mirrored ? -s.ux : s.ux) * PALM.reach[look] * way) - (w >> 1);
    const y = s.y + Math.round(s.uy * PALM.reach[look] * way) - (h >> 1);
    return mirrored ? [s.x - x - w, y, s.x - x, y + h] : [s.x + x, y, s.x + x + w, y + h];
  };

  it('the afterimages: the small hand at 45% of the way and the medium one at 72%, 30% and 45% strong on tick 4, 10% less on every tick, also when the parry is over', () => {
    for (let deg = 0; deg < 360; deg += 45) {
      const s = aimed(deg);
      const look = PALM_LOOKS[s.sector]!;
      const strike = new Set(solid(picture(s, 4)).map(key));
      const clouds = new Set(picture(s, 12).filter((q) => q.col >= SOLID).map(key));
      for (const [age, over] of [[4, 0], [5, 0], [6, 0], [6, 1], [7, 2]] as const) {
        const want = new Map<string, number>();
        for (const [i, [size, alpha]] of ([[0, 0.3], [1, 0.45]] as const).entries()) {
          const art = PALM_ART[look][size]!;
          const b = ghostBox(s, i);
          expect([[0, 0.45], [1, 0.72]][i]).toEqual(PALM.ghosts[i]!.slice(0, 2));
          art.c.forEach((c, n) => {
            const k = `${palmMirrored(s.sector) ? b[2] - 1 - art.x[n]! : b[0] + art.x[n]!},${b[1] + art.y[n]!}`;
            if (c > 0 && !strike.has(k) && !clouds.has(k)) want.set(k, alpha - 0.1 * (age - 4)); // (the medium one is put down last here: it lies on top)
          });
        }
        const got = picture(s, age, over).filter((q) => q.col >= SOLID && !clouds.has(key(q)));
        expect(got.map(key).sort(), `${deg} deg, tick ${age}`).toEqual([...want].filter(([, a]) => a >= 0.03).map(([k]) => k).sort());
        for (const q of got) expect(q.a, `${deg} deg, tick ${age}`).toBeCloseTo(want.get(key(q))!, 5);
      }
    }
  });

  it('at the strike two afterimages and two clouds are behind the hand: faint, fading, never over it', () => {
    for (let deg = 0; deg < 360; deg += 15) {
      const s = aimed(deg);
      for (const age of [1, 2, 3]) expect(picture(s, age).every((q) => q.col < SOLID)).toBe(true);
      // the clouds: all that is faint when the afterimages are gone; one on each side of the wrist, low
      const late = picture(s, 12).filter((q) => q.col >= SOLID);
      const clouds = new Set(late.map(key));
      const hand = box(solid(picture(s, 12)));
      for (const side of [-1, 1]) {
        const part = late.filter((q) => (q.x + 0.5 - (hand[0] + hand[2]) / 2) * side > 0);
        expect(part.length, `${deg} deg, cloud ${side}`).toBeGreaterThan(20);
        expect(part.length).toBeLessThanOrEqual(CLOUD_ART.c.length);
        expect(Math.min(...part.map((q) => q.y))).toBeGreaterThan((hand[1] + hand[3]) / 2 + 8);
      }
      let last = Infinity;
      for (const age of [4, 5, 6, 7, 8, 9, 10]) {
        const px = picture(s, age);
        expect(new Set(px.map(key)).size, `${deg} deg, tick ${age}`).toBe(px.length); // no pixel twice: nothing adds up
        const faint = px.filter((q) => q.col >= SOLID);
        expect(faint.filter((q) => clouds.has(key(q)))).toHaveLength(late.length);
        expect(Math.max(...faint.map((q) => q.a))).toBeLessThanOrEqual(Math.fround(0.45));
        const ghosts = faint.filter((q) => !clouds.has(key(q))).reduce((t, q) => t + q.a, 0);
        expect(ghosts, `${deg} deg, tick ${age}`).toBeLessThan(last || 1e-9);
        last = ghosts;
      }
      expect(last).toBe(0);
    }
  });

  it('no arc, no ring and no edge: nothing is drawn beside the hand, its two afterimages and its two clouds', () => {
    const r = MONK.parryRadius;
    for (let deg = 0; deg < 360; deg += 5) {
      const s = aimed(deg);
      const boxes = [...[1, 2, 3, 4].map((age) => box(solid(picture(s, age)))), ghostBox(s, 0), ghostBox(s, 1)];
      const [x0, y0, x1, y1] = boxes[3]!;
      const mid = Math.floor((x0 + x1) / 2);
      boxes.push([mid - PALM.cloudX - CLOUD_ART.w - 2, y0 + 18 + PALM.cloudY - 1, mid + PALM.cloudX + CLOUD_ART.w + 2, y1 + 4]);
      for (const [age, over] of [...LIVE, ...END]) {
        const px = picture(s, age, over);
        const d = over ? PALM.drift : 0;
        expect(px.filter((q) => !boxes.some((b) => q.x >= b[0] - d && q.x < b[2] + d && q.y >= b[1] - d && q.y < b[3] + d)), `${deg} deg, tick ${age}`).toEqual([]);
        // the edge of the zone, its arc and its two sides: a hand crosses them, but none of them is drawn as a line
        const drawn = new Set(px.map(key));
        const share = (n: number, at: (k: number) => [number, number]): number => Array.from({ length: n }, (_, i) => at((i + 0.5) / n)).filter(([x, y]) => drawn.has(`${Math.floor(x)},${Math.floor(y)}`)).length / n;
        for (const off of [-0.5, -1.5])
          expect(share(60, (k) => { const a = (deg - 45 + 90 * k) * DEG; return [240 + Math.cos(a) * (r + off), 135 + Math.sin(a) * (r + off)]; }), `${deg} deg, tick ${age}`).toBeLessThan(0.6);
        for (const side of [-45, 45]) expect(share(30, (k) => [240 + Math.cos((deg + side) * DEG) * (r - 1) * k, 135 + Math.sin((deg + side) * DEG) * (r - 1) * k]), `${deg} deg, tick ${age}`).toBeLessThan(0.6);
      }
    }
  });

  it('when the parry is over the hand lies where it struck, spent: whole and still for 14 ticks, at 65% of its live opacity; so do the clouds', () => {
    expect([PALM.hold, PALM.held]).toEqual([14, 0.65]);
    for (let deg = 0; deg < 360; deg += 45) {
      const s = aimed(deg);
      const live = picture(s, 12, 0, false, 0.9); // (12: the afterimages are gone)
      for (let over = 1; over <= 14; over++) {
        const px = picture(s, 12 + over, over, false, 0.9);
        expect(px.map((q) => [key(q), q.col]), `${deg} deg, ${over} over`).toEqual(live.map((q) => [key(q), q.col]));
        px.forEach((q, i) => expect(q.a).toBeCloseTo(live[i]!.a * 0.65, 5));
      }
    }
  });

  it('then it dissolves in place within 16 ticks: ever fewer and fainter pixels of the same hand and clouds, after the last one nothing', () => {
    expect([PALM.dissolve, PALM.drift]).toEqual([16, 2]);
    for (let deg = 0; deg < 360; deg += 45) {
      const s = aimed(deg);
      /** Pixels in the drawing's own grid (it still drifts a px or two outwards). */
      const own = (over: number, faint: boolean): Px[] => {
        const at = palmPlace(s, 12 + over, over, false, { size: 0, dx: 0, dy: 0 });
        return picture(s, 12 + over, over).filter((q) => q.col >= SOLID === faint).map((q) => ({ ...q, x: q.x - (palmMirrored(s.sector) ? -at.dx : at.dx), y: q.y - at.dy }));
      };
      for (const faint of [false, true]) {
        const first = own(14, faint);
        const strongest = (px: Px[]): number => Math.max(...px.map((q) => q.a));
        let had = first;
        for (let over = 15; over <= 30; over++) {
          const now = own(over, faint);
          const before = new Set(had.map(key));
          const where = `${deg} deg, ${over} over`;
          expect(now.length, where).toBeGreaterThan(0);
          if (faint) { // (the hand no longer covers what is behind it: a cloud may show through its holes)
            expect(strongest(now), where).toBeLessThan(strongest(had));
          } else {
            // 16 steps of dither, one of them has to last to the end: the last tick is only fainter
            if (over < 30) expect(now.length, where).toBeLessThan(had.length);
            expect(now.every((q) => before.has(key(q))), where).toBe(true); // what is gone stays gone: it never sparkles
            expect(now[0]!.a, where).toBeLessThan(had[0]!.a);
          }
          had = now;
        }
        expect(own(15, faint).length).toBeGreaterThan(first.length * 0.85); // it begins gently, from the held picture
        expect(strongest(own(15, faint))).toBeGreaterThan(strongest(first) * 0.9);
        expect(had.length).toBeLessThan(first.length * 0.15);
      }
      expect(picture(s, 43, 31)).toEqual([]);
      const far = (over: number): number => { const at = palmPlace(s, 12 + over, over, false, { size: 0, dx: 0, dy: 0 }); return Math.hypot(at.dx, at.dy); };
      expect(far(30) - far(14)).toBeGreaterThan(1);
      expect(far(30) - far(14)).toBeLessThan(3);
    }
  });

  it('steady (low effects, reduced flashes): the full hand at the strike from the first tick on, no flight, nothing behind it, held for 8 ticks, a plain fade within 8 more', () => {
    expect([PALM.quickHold, PALM.quick]).toEqual([8, 8]);
    for (let deg = 0; deg < 360; deg += 45) {
      const s = aimed(deg);
      const still = picture(s, 1, 0, true);
      expect(still).toEqual(solid(picture(s, 4)));
      for (const [age] of LIVE) expect(picture(s, age, 0, true)).toEqual(still);
      let last = 1;
      for (let over = 1; over <= 16; over++) {
        const px = picture(s, 5 + over, over, true);
        expect(px.map(key)).toEqual(still.map(key));
        if (over <= 8) expect(px[0]!.a).toBeCloseTo(0.65, 5);
        else expect(px[0]!.a).toBeLessThan(last - 0.05);
        last = px[0]!.a;
      }
      expect(last).toBeLessThan(0.1);
      expect(picture(s, 22, 17, true)).toEqual([]);
    }
    expect(PALM.opacity).toBeCloseTo(0.9, 1);
    expect(PALM.soft).toBeLessThan(PALM.opacity - 0.2); // (reduced flashes: a white hand that pops up is one)
  });
});

describe('in the game', () => {
  const run = (fx: boolean, extra: Partial<LookRun> = {}): LookRun => ({ seed: 20261102, hero: 'monk', preview: { features: NEW, fx, light: false }, ...extra });
  const layer = (s: Scene): FakeObject | undefined => s.drawList().find((o) => o.type === 'Graphics' && o.depth === PALM.depth && o.cmds.length > 0);
  type View = { info(): { geom: ArcGeom; phase: string; sector: number } | null; propBox(): number[] | null };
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
  /** A run in which he stands still, one tick old, nothing flies. */
  const still = async (fx = false, extra: Partial<LookRun> = {}): Promise<{ r: Awaited<ReturnType<typeof startScene>>; st: SimState; tick: () => void }> => {
    const r = await startScene(run(fx, { idle: true, ...extra }));
    r.tick();
    const st = r.scene.sim.state;
    st.projectiles.length = 0;
    return { r, st, tick: () => { r.tick(); st.projectiles.length = 0; } };
  };
  const AT_REST = 2 * PALM.tickPx;

  it('lies under every telegraph, threat, pickup, prop and the hero', () => {
    expect(PALM.depth).toBeLessThan(3);
    expect(PALM.depth).toBeGreaterThanOrEqual(FX_DEPTH.parts); // over the marks on the floor
  });

  for (const fx of [false, true])
    for (const settings of SETTINGS)
      it(`fx ${fx ? 'on' : 'off'}, ${JSON.stringify(settings)}: the hand of the pressed aim on every tick of a parry, where he is; after it nothing but the ticks`, async () => {
        const r = await startScene(run(fx, { settings }));
        const p = r.scene.sim.params;
        const steady = Object.keys(settings).length > 0;
        const last = steady ? LINGER_STEADY : LINGER;
        const s = new PalmStrike(); // by the test's own book-keeping: the aim of the press, his place while the parry is live
        let [pulses, active, ends, over] = [0, 0, 0, 1e9];
        for (let i = 0; i < 1500 && r.scene.sim.state.alive; i++) {
          const st = r.tick();
          if (!st.alive) break;
          const now = isParryActive(st, p);
          if (st.events.some((e) => e.type === 'parry_start')) {
            pulses++;
            [s.sector, s.ux, s.uy] = [palmSector(st.hero.aimX, st.hero.aimY), st.hero.aimX, st.hero.aimY];
          }
          if (now) [s.x, s.y] = [Math.round(st.hero.x), Math.round(st.hero.y) + PALM.chest];
          over = now ? 0 : over + 1;
          expect(view(r.scene).info()!.phase, `tick ${st.tick}`).toBe(now ? 'pulse' : over <= last ? 'collapse' : 'idle');
          const drawn = pixels(layer(r.scene));
          const want = over <= last ? picture(s, st.tick - st.hero.parryStart, over, steady, settings.reducedFlashes ? PALM.soft : PALM.opacity) : [];
          // (what is faint is left out round a threat)
          expect(want.filter((q) => q.col < SOLID && !drawn.has(key(q))), `tick ${st.tick}: missing`).toEqual([]);
          const all = new Set(want.map(key));
          expect([...drawn.keys()].filter((k) => !all.has(k)).length, `tick ${st.tick}: something else`).toBeLessThanOrEqual(now ? 0 : AT_REST);
          if (over > last) expect(drawn.size).toBeGreaterThan(0);
          if (now) {
            active++;
            expect(Math.max(...[...drawn.values()].map((q) => q.a))).toBeCloseTo(settings.reducedFlashes ? PALM.soft : PALM.opacity, 5);
          } else if (over === 1) ends++;
        }
        expect(pulses).toBeGreaterThan(5);
        expect(ends).toBeGreaterThan(5);
        expect(active).toBeGreaterThanOrEqual((pulses - 1) * 5);
      }, 30_000);

  it('is the same picture on a slow and on a fast display: a press between two frames is not missed', async () => {
    const film = async (...ms: number[]): Promise<Map<number, string>> => {
      const r = await startScene(run(false));
      const out = new Map<number, string>();
      for (let i = 0; r.scene.sim.state.alive && r.scene.sim.state.tick < 700; i++) {
        const st = r.tick(ms[i % ms.length]!);
        if (st.alive && st.tick > 0 && st.tick < 700) out.set(st.tick, JSON.stringify(layer(r.scene)?.cmds));
      }
      return out;
    };
    // (slow: 20 frames per second and a stutter; the automatic drop to low effects, which is another picture, is held back)
    Object.assign(globalThis.window, { __ngNoDrop: true });
    const [slow, usual, fast] = [await film(50, 65, 50, 5), await film(1000 / 60 + 1e-6), await film(1000 / 144)];
    Object.assign(globalThis.window, { __ngNoDrop: false });
    expect(slow.size).toBeLessThan(usual.size / 2);
    expect(slow.size).toBeGreaterThan(150);
    for (const other of [slow, fast]) for (const [t, cmds] of other) expect(cmds, `tick ${t}`).toBe(usual.get(t));
  });

  it('holds its view and its way when he turns, goes along with him while the parry is live and stays on the floor after it', async () => {
    const { r, st, tick } = await still();
    const h = st.hero;
    [h.aimX, h.aimY] = [0, 1];
    h.parryStart = st.tick;
    tick();
    const [hx, hy] = [h.x, h.y];
    const middle = (): [number, number] => {
      const b = box([...pixels(layer(r.scene))].filter(([, q]) => PALM_COLORS.slice(0, SOLID).includes(q.c) && q.a > 0.5).map(([k]) => { const [x, y] = k.split(',').map(Number); return { x: x!, y: y! }; }));
      return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
    };
    [h.aimX, h.aimY] = [1, 0]; // he turns to the right and runs
    for (let i = 0; i < 4; i++) {
      h.x += 6;
      tick();
    }
    expect(view(r.scene).info()!.sector).toBe(2);
    expect(isParryActive(st, r.scene.sim.params)).toBe(true);
    expect(middle()).toEqual([hx + 24, hy + PALM.chest + PALM.reach.down + 0.5]);
    for (let i = 0; i < 2; i++) {
      h.x += 6;
      tick();
    }
    expect(view(r.scene).info()!.phase).toBe('collapse');
    for (let i = 0; i < PALM.hold; i++) {
      expect(middle(), `held, tick ${i}`).toEqual([hx + 24, hy + PALM.chest + PALM.reach.down + 0.5]);
      h.x -= 3; // (he runs over it and turns again)
      [h.aimX, h.aimY] = [i % 2, 1 - (i % 2)];
      tick();
    }
    for (let i = 1; i < PALM.dissolve; i++) {
      expect(view(r.scene).info(), `dissolving, tick ${i}`).toMatchObject({ phase: 'collapse', sector: 2 });
      const [x0, , x1] = view(r.scene).propBox()!;
      expect((x0! + x1!) / 2).toBe(hx + 24);
      h.x -= 3;
      tick();
    }
  });

  it('a pulse that only cracked a shell dissolves like any other (he is ready again at once); the next press takes its place', async () => {
    const { r, st, tick } = await still();
    st.hero.parryStart = st.tick;
    [st.hero.parryHit, st.hero.parryScored] = [true, false]; // (the short cooldown)
    const p = r.scene.sim.params;
    const phases: string[] = [];
    for (let i = 0; i < 50; i++) {
      tick();
      phases.push(view(r.scene).info()!.phase);
      if (phases.at(-1) === 'collapse') expect(pixels(layer(r.scene)).size).toBeGreaterThan(AT_REST);
      if (phases.at(-1) === 'idle') expect(pixels(layer(r.scene)).size).toBeLessThanOrEqual(AT_REST);
    }
    expect(parryCooldownLeft(st, p)).toBe(0);
    expect(phases.filter((x) => x === 'pulse')).toHaveLength(parryActiveTicks(st, p) - 1); // (the pulse was put in after its own tick)
    expect(phases.filter((x) => x === 'collapse')).toHaveLength(LINGER);
    expect(phases.at(-1)).toBe('idle');
    for (const age of [parryActiveTicks(st, p), 9, 19, 20, 34]) { // (from the first tick of the hold to the last ones of the dissolve)
      [st.hero.aimX, st.hero.aimY] = [0, -1];
      st.hero.parryStart = st.tick + 1 - age;
      tick();
      expect(view(r.scene).info(), `${age}`).toMatchObject({ phase: 'collapse', sector: 6 });
      [st.hero.aimX, st.hero.aimY] = [1, 0];
      st.hero.parryStart = st.tick;
      tick();
      const px = pixels(layer(r.scene));
      expect(px.size, `${age}`).toBe(PALM_ART.side[1].c.length); // the first hand of the new one, nothing of the old one
      expect(Math.min(...[...px.values()].map((q) => q.a))).toBeCloseTo(PALM.opacity, 5);
    }
  });

  it('the ticks at rest: 1 px wide, at both ends of the zone, faint; white when ready, grey and dim while the parry recovers', async () => {
    const { r, st, tick } = await still();
    const p = r.scene.sim.params;
    const h = st.hero;
    const look = (): [number, number][] => {
      const px = pixels(layer(r.scene));
      expect(px.size).toBeLessThanOrEqual(AT_REST);
      expect(px.size).toBeGreaterThanOrEqual(AT_REST - 2);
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
      return [...new Set([...px.values()].map((q) => `${q.c} ${Math.round(q.a * 1000) / 1000}`))].map((q) => q.split(' ').map(Number) as [number, number]);
    };
    const [ready, wait] = [[[PALM_COLORS[PALM_READY], PALM.tick]], [[PALM_COLORS[PALM_WAIT], PALM.tickDim]]];
    expect(look()).toEqual(ready);
    h.parryStart = st.tick;
    for (let i = 0; i < parryActiveTicks(st, p) + LINGER; i++) tick();
    expect(parryCooldownLeft(st, p)).toBeGreaterThan(10);
    while (parryCooldownLeft(st, p) > 0) {
      expect(look()).toEqual(wait);
      tick();
    }
    expect(look()).toEqual(ready);
    expect(PALM.tickDim).toBeLessThan(PALM.tick);
    expect(PALM.tick).toBeLessThanOrEqual(0.5);
  });

  it('goes dark round a threat in front of it, and its clouds and afterimages are not there at all: nothing bright against violet or red', async () => {
    const strike = PALM.reach.side;
    for (const [dx, dy, what] of [[strike, -4, 'the hand'], [strike - 14, 11, 'a cloud'], [strike - 16, -4, 'the afterimages']] as const)
      for (const kind of ['orb_small', 'orb_armored', 'blade', 'wraith'] as const) {
        const { r, st } = await still();
        const o = shot(st, { kind, parryable: kind !== 'blade', armor: 9, radius: 0.1, crackedBy: st.tick, x: st.hero.x + dx, y: st.hero.y + dy });
        st.hero.parryStart = st.tick;
        st.projectiles.push(o);
        const reach = { orb_small: 3, orb_armored: 5, blade: 8, wraith: 8 }[kind] + 3;
        let [dark, faint] = [0, 0];
        for (let i = 0; i < 6 + LINGER; i++) {
          r.tick();
          expect(st.projectiles).toContain(o);
          Object.assign(o, { x: st.hero.x + dx, y: st.hero.y + dy });
          for (const [k, q] of pixels(layer(r.scene))) {
            const [x, y] = k.split(',').map(Number) as [number, number];
            const near = Math.hypot(x + 0.5 - Math.round(o.x), y + 0.5 - Math.round(o.y)) < reach;
            if (near) expect(PALM_SHADED.slice(0, SOLID), `${what}, ${kind}, tick ${i + 1}, ${k}`).toContain(q.c);
            if (near) dark++;
            else if (q.a < 0.4) faint++;
          }
        }
        expect(dark, `${what}, ${kind}`).toBeGreaterThan(30);
        expect(faint).toBeGreaterThan(0);
      }
  });

  it('a threat that flies through the hand while it lies there takes the dark with it, tick by tick: the hand is still, its dark is not', async () => {
    for (const settings of [{}, { reducedFlashes: true }]) {
      const { r, st, tick } = await still(false, { settings });
      const h = st.hero;
      h.parryStart = st.tick;
      for (let i = 0; i < 6; i++) tick();
      const [x0, y0, x1, y1] = view(r.scene).propBox() as [number, number, number, number];
      const y = Math.round((y0 + y1) / 2);
      const o = shot(st, { kind: 'orb_small', armor: 9, radius: 0.1, x: x0 - 8, y });
      st.projectiles.push(o);
      const end = 'reducedFlashes' in settings ? LINGER_STEADY : LINGER;
      const step = (x1 - x0 + 16) / end;
      const seen = new Set<string>();
      let back = 0;
      for (let i = 1; i < end - 1; i++) {
        o.x += step;
        r.tick();
        expect(view(r.scene).info()!.phase).toBe('collapse');
        let dark = '';
        for (const [k, q] of pixels(layer(r.scene))) {
          const [px, py] = k.split(',').map(Number) as [number, number];
          const d = Math.hypot(px + 0.5 - Math.round(o.x), py + 0.5 - Math.round(o.y));
          if (d < 6) expect(PALM_SHADED, `tick ${i}, ${k}`).toContain(q.c);
          if (d > 9 && PALM_COLORS.slice(1).includes(q.c) && px < o.x && Math.abs(py - y) < 3) back++; // white again behind it
          if (PALM_SHADED.slice(1).includes(q.c)) dark += k;
        }
        seen.add(dark);
      }
      expect(seen.size).toBeGreaterThan(end / 2);
      expect(back).toBeGreaterThan(50);
    }
  });

  it('looks for threats all over the hand and at both ticks, for every aim, also when he has run far away from the hand', async () => {
    for (let deg = 0; deg < 360; deg += 45) {
      const { r, st, tick } = await still();
      const h = st.hero;
      [h.aimX, h.aimY] = [Math.cos(deg * DEG), Math.sin(deg * DEG)];
      h.parryStart = st.tick;
      for (let i = 0; i < 6; i++) tick();
      const [x0, y0, x1, y1] = view(r.scene).propBox() as [number, number, number, number];
      [h.x, h.y] = [h.x - h.aimX * 107, h.y - h.aimY * 107];
      // blades just outside its corners and edges, one in the middle, one at each tick
      const spots = [-1, 0, 1].flatMap((i) => [-1, 0, 1].map((j) => [(x0 + x1) / 2 + i * ((x1 - x0) / 2 + 5), (y0 + y1) / 2 + j * ((y1 - y0) / 2 + 5)] as const));
      const g = zoneGeom(r.scene.sim.params, h.x, h.y, h.aimX, h.aimY)!;
      for (const a of [g.start, g.end]) spots.push([g.cx + Math.cos(a) * (g.r + 4), g.cy + Math.sin(a) * (g.r + 4)]);
      for (const [x, y] of spots) st.projectiles.push(shot(st, { kind: 'blade', parryable: false, radius: 0.1, x, y }));
      const dark = spots.map(() => 0);
      for (let i = 0; i < LINGER + 4; i++) {
        r.tick();
        expect([st.alive, st.projectiles.length]).toEqual([true, spots.length]);
        for (const [k, q] of pixels(layer(r.scene))) {
          const [x, y] = k.split(',').map(Number) as [number, number];
          spots.forEach((o, n) => {
            if (Math.hypot(x + 0.5 - Math.round(o[0]), y + 0.5 - Math.round(o[1])) >= 11) return;
            expect(PALM_SHADED, `${deg} deg, blade ${n}, tick ${i}, ${k}`).toContain(q.c);
            dark[n]!++;
          });
        }
      }
      expect(view(r.scene).info()!.phase).toBe('idle');
      expect(dark.filter((n) => n > 0).length, `${deg} deg`).toBeGreaterThanOrEqual(7); // (the hand is not square: it has no pixels in some corners)
      expect(Math.min(...dark.slice(-2))).toBeGreaterThan(14); // both ticks, on every tick
    }
  });

  /** Where the violet and red pixels of the sprites in front of the palm are, for the frames that fit `name`. */
  const FRAMES = atlas.frames as unknown as Record<string, { frame: { x: number; y: number; w: number; h: number } }>;
  const glow = (s: Scene, sheet: ReturnType<typeof decode>, name: RegExp): string[] =>
    s.drawList().filter((o) => o.tex === 'ng' && name.test(o.frame) && o.depth > PALM.depth && o.alpha > 0).flatMap((o) => {
      const { x, y, w, h } = FRAMES[o.anims.currentAnim && o.anims.currentFrame ? `${o.anims.currentAnim.key}_${o.anims.currentFrame.index - 1}` : o.frame]!.frame;
      const [left, top] = [Math.round(o.x - w * o.originX), Math.round(o.y - h * o.originY)];
      const out: string[] = [];
      for (let j = 0; j < h; j++)
        for (let i = 0; i < w; i++) {
          const at = ((y + j) * sheet.w + x + (o.flipX ? w - 1 - i : i)) * 4;
          if (sheet.px[at + 3] && [0x9b6bff, 0x3d2a78, 0xd12b3a, 0x6e1423].includes(sheet.px.readUIntBE(at, 3))) out.push(`${left + i},${top + j}`);
        }
      return out;
    });
  /** How many bright pixels of the hand touch one of `spots`, and how many of its dark ones do. */
  const touching = (s: Scene, spots: string[]): [number, number] => {
    const px = pixels(layer(s));
    let [bright, dark] = [0, 0];
    for (const k of new Set(spots)) {
      const [x, y] = k.split(',').map(Number) as [number, number];
      for (const q of [[x, y], [x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]].map((o) => px.get(o.join()))) if (q) PALM_SHADED.includes(q.c) ? dark++ : bright++;
    }
    return [bright, dark];
  };

  it('goes dark round a caster too: the portal, the shade and its smoke, the eyes of a stalker among the trees', async () => {
    const sheet = decode('assets/atlas/nightgrave.png');
    for (const [kind, deg] of [['shade', 0], ['shade', 90], ['shade', 180], ['shade', 270], ['stalker', 180]] as const) {
      const { r, st, tick } = await still();
      const h = st.hero;
      const at = st.tick;
      if (kind === 'stalker') [h.x, h.y] = [60, 139]; // (beside the hollow in the left edge)
      [h.aimX, h.aimY] = [Math.cos(deg * DEG), Math.sin(deg * DEG)];
      const c: Caster = {
        id: 9900, kind, source: kind === 'shade' ? -1 : 5, x: Math.round(h.x + h.aimX * 30), y: Math.round(h.y + h.aimY * 30) + 4,
        start: at, appear0: at + 15, appear: at + 39, castStart: at + 60, fire: at + 75, end: at + 99, attack: 'orbFan',
      };
      st.casters.push(c);
      const seen: Record<string, number> = {};
      while (st.tick < c.end) {
        if ((st.tick - at) % 36 === 0) h.parryStart = st.tick;
        tick();
        for (const name of kind === 'shade' ? ['portal_ignite', 'shade_', 'portal_smoke'] : ['forest_eyes']) {
          const [bright, dark] = touching(r.scene, glow(r.scene, sheet, new RegExp(`^${name}`)));
          expect(bright, `${kind}, ${deg} deg, ${name}, ${st.tick - at} ticks`).toBe(0);
          seen[name] = (seen[name] ?? 0) + dark;
        }
      }
      for (const [name, n] of Object.entries(seen)) expect(n, `${kind}, ${deg} deg, ${name}`).toBeGreaterThan(30);
    }
  });

  it('goes dark round a boss with an attack on its way, and is white behind him again after it', async () => {
    const sheet = decode('assets/atlas/nightgrave.png');
    for (const [firstBoss, name] of [['eye', /^eye_sentinel_charge/], ['lich', /^lich_king_(cast|teleport)/]] as const) {
      const { r, st, tick } = await still(false, { startWave: 3, preview: { features: NEW, firstBoss, fx: false, light: false } });
      const h = st.hero;
      const sim = r.scene.sim as unknown as { step(i: unknown): void };
      const step = sim.step.bind(sim);
      sim.step = (i) => { // (he cannot die: he stands in the middle of every attack)
        step(i);
        if (!st.alive) [st.alive, st.deathTick, st.events] = [true, -1, st.events.filter((e) => e.type !== 'death')];
      };
      while (!st.boss?.attack && st.tick < 3000) tick();
      let [glowing, calm, dark] = [0, 0, 0];
      for (let i = 0; i < 300; i++) {
        const b = st.boss!;
        [h.x, h.y] = [b.x - 30, b.y - 4];
        if (i % 36 === 0) h.parryStart = st.tick;
        [h.aimX, h.aimY] = [1, 0];
        tick();
        expect(st.alive).toBe(true);
        const [bright, n] = touching(r.scene, glow(r.scene, sheet, name));
        if (st.boss?.attack) {
          expect(bright, `${firstBoss}, tick ${st.tick}`).toBe(0);
          dark += n;
          glowing++;
        } else if ([...pixels(layer(r.scene)).values()].some((q) => q.c === PALM_COLORS[1] && q.a > 0.5)) calm++;
      }
      expect(glowing, firstBoss).toBeGreaterThan(40);
      expect(dark, firstBoss).toBeGreaterThan(100);
      expect(calm, firstBoss).toBeGreaterThan(10);
    }
  });

  it('goes dark round the post of a hedge that stands outside the arena, where the hand hangs over the edge', async () => {
    const hedge = { id: 77, dir: 1 as const, startPos: 0, endPos: 1000, start: 0, move: 0, speed: 0, gapHalf: 22, halfWidth: 3 };
    for (const [axis, high, deg] of [['x', false, -90], ['x', true, 90], ['y', false, 180], ['y', true, 0]] as const) {
      const { r, st, tick } = await still(false, { preview: { features: withFeatures('newHeroes', 'thorn'), fx: false, light: false } });
      const p = r.scene.sim.params;
      const h = st.hero;
      const [lo, hi] = axis === 'x' ? [p.y0, p.y1] : [p.x0, p.x1];
      const gap = high ? hi - 22 : lo + 22;
      const post = high ? hi + 4 : lo - 4; // its middle
      const [along, across] = [axis === 'x' ? 240 : 135, high ? hi - 26 : lo + 26];
      [h.x, h.y] = axis === 'x' ? [along, across] : [across, along];
      [h.aimX, h.aimY] = [Math.cos(deg * DEG), Math.sin(deg * DEG)];
      st.walls = [{ ...hedge, axis, pos: along, gap }];
      h.parryStart = st.tick;
      let dark = 0;
      let white = 0;
      for (let i = 0; i < 6 + LINGER; i++) {
        tick();
        expect([st.alive, st.walls.length]).toEqual([true, 1]);
        for (const [k, q] of pixels(layer(r.scene))) {
          const [x, y] = k.split(',').map(Number) as [number, number];
          const [a, b] = axis === 'x' ? [x, y] : [y, x];
          if (Math.abs(b + 0.5 - post) >= 5 || Math.abs(a + 0.5 - along) >= 7) {
            if (PALM_COLORS.slice(1).includes(q.c)) white++;
            continue;
          }
          expect(PALM_SHADED, `${axis}, ${high ? 'high' : 'low'}, tick ${i + 1}, ${k}`).toContain(q.c); // on the post (12 x 8 px) and next to it
          dark++;
        }
      }
      expect(dark, `${axis}, ${high ? 'high' : 'low'}`).toBeGreaterThan(200);
      expect(white, `${axis}, ${high ? 'high' : 'low'}`).toBeGreaterThan(200);
    }
  });

  it('the labels of a kill keep off the hand wherever in the zone the shot died, if nothing else is in the way: bone and amber cannot be read on white', async () => {
    const { InputCollector } = await import('../src/render/input');
    for (let deg = 0; deg < 360; deg += 45)
      for (const [side, far] of [[-40, 36], [0, 20], [40, 36]] as const) {
        const { r, st, tick } = await still();
        const h = st.hero;
        const a = (deg + side) * DEG;
        [h.aimX, h.aimY] = [Math.cos(deg * DEG), Math.sin(deg * DEG)];
        st.projectiles.push(shot(st, { x: h.x + Math.cos(a) * far, y: h.y + Math.sin(a) * far }));
        const idle = InputCollector.prototype.sample;
        InputCollector.prototype.sample = () => ({ cursor: false, mx: 0, my: 0, buttons: 1 });
        r.tick();
        InputCollector.prototype.sample = idle;
        for (let i = 0; i < 6 + LINGER; i++) {
          const labels = r.scene.drawList().filter((o) => o.type === 'Text' && o.depth < 2000 && /^(\+\d|X\d|PERFECT)/.test(o.text));
          if (i < 12) expect(labels.length, `${deg} deg`).toBe(2);
          const under = [...pixels(layer(r.scene))].filter(([k, q]) => {
            const [x, y] = k.split(',').map(Number) as [number, number];
            return q.a > 0.5 && !PALM_SHADED.includes(q.c) && labels.some((o) => { const b = o.getBounds(); return x >= b.x && x < b.right && y >= b.y && y < b.bottom; });
          });
          expect(under.length, `${deg} deg, a shot ${side} deg aside, tick ${i + 1}: ${labels.map((o) => o.text).join(' ')}`).toBe(0);
          tick();
        }
      }
  });

  it('goes dark round the place where a shot just died, while its spark burns there; not with low effects: there is no spark', async () => {
    for (const settings of [{}, { effects: 'low' }]) {
      const { r, st, tick } = await still(false, { settings });
      const [x, y] = [st.hero.x + PALM.reach.side, st.hero.y + PALM.chest];
      st.projectiles.push(shot(st, { x, y }));
      const { InputCollector } = await import('../src/render/input');
      const idle = InputCollector.prototype.sample;
      InputCollector.prototype.sample = () => ({ cursor: false, mx: 0, my: 0, buttons: 1 });
      r.tick(); // the press: it dies at once
      InputCollector.prototype.sample = idle;
      expect(st.events.some((e) => e.type === 'parry_hit')).toBe(true);
      let marked = 0;
      for (let i = 0; i < 12; i++) {
        tick();
        const px = pixels(layer(r.scene));
        const near = [...px].filter(([k]) => { const [a, b] = k.split(',').map(Number) as [number, number]; return Math.hypot(a + 0.5 - Math.round(x), b + 0.5 - Math.round(y)) < PALM.sparkTo; });
        if (near.length && near.every(([, q]) => PALM_SHADED.includes(q.c))) marked++;
      }
      expect(marked > 0).toBe(!('effects' in settings));
      // the next run is over the same ticks soon: nothing of it is left there
      (r.scene as unknown as { newRun(): void }).newRun();
      r.tick();
      const next = r.scene.sim.state;
      next.hero.parryStart = next.tick;
      for (let i = 0; i < 12; i++) {
        next.projectiles.length = 0;
        r.tick();
        expect(next.tick).toBeLessThan(17);
        expect([...pixels(layer(r.scene)).values()].filter((q) => q.c !== PALM_COLORS[0] && PALM_SHADED.includes(q.c))).toEqual([]);
      }
    }
  });

  it('is his only parry look: no golden shield, no violet arc, no shockwave ring; the Knight keeps his, the Wisp and the Mage have neither', async () => {
    for (const fx of [false, true])
      for (const hero of ['knight', 'wisp', 'mage', 'monk'] as const) {
        const r = await startScene(run(fx, { hero }));
        const s = r.scene as unknown as { palm: unknown; fx2?: { shield: { info(): unknown }; ring(...a: number[]): void } };
        let [waves, hits] = [0, 0];
        if (s.fx2) {
          const ring = s.fx2.ring.bind(s.fx2);
          s.fx2.ring = (...a) => {
            if (r.scene.sim.state.events.some((e) => e.type === 'parry_hit')) waves++;
            ring(...a);
          };
        }
        for (let i = 0; i < 600 && r.scene.sim.state.alive; i++) if (r.tick().events.some((e) => e.type === 'parry_hit')) hits++;
        expect(hits, hero).toBeGreaterThan(0);
        expect(waves > 0, hero).toBe(fx && hero !== 'monk');
        if (!r.scene.sim.state.alive) continue;
        const arc = r.scene.drawList().find((o) => o.type === 'Graphics' && o.depth === 999.5 && o.cmds.length > 0);
        expect(!!s.palm, hero).toBe(hero === 'monk');
        expect(!!s.fx2?.shield.info(), hero).toBe(fx && hero === 'knight');
        expect(!!arc, hero).toBe(!fx && hero === 'knight');
      }
  }, 30_000);

  it('is chosen by the sim hero, not by a borrowed skin', async () => {
    const knight = await startScene(run(false, { hero: 'knight', preview: { features: NEW, skin: 'monk', fx: false, light: false } }));
    const monk = await startScene(run(false, { preview: { features: NEW, skin: 'knight', fx: false, light: false } }));
    for (const r of [knight, monk]) r.tick();
    expect((knight.scene as unknown as { palm: unknown }).palm).toBeNull();
    expect(view(monk.scene).info()).not.toBeNull();
  });

  it('props over the strike turn translucent (not over the ticks at rest)', async () => {
    const { r, st, tick } = await still();
    expect(view(r.scene).propBox()).toBeNull();
    st.hero.parryStart = st.tick;
    tick();
    const early = [...view(r.scene).propBox()!];
    for (let i = 0; i < 3; i++) tick();
    const hand = [...pixels(layer(r.scene))].filter(([, q]) => q.a > 0.8).map(([k]) => { const [x, y] = k.split(',').map(Number); return { x: x!, y: y! }; });
    expect(view(r.scene).propBox()).toEqual([...box(hand), -1]); // (-1: on the floor, behind every prop)
    expect(early).toEqual([...box(hand), -1]); // from the first tick on: no prop fades twice
    // as long as there is anything of it
    while (view(r.scene).info()!.phase !== 'idle') {
      expect(view(r.scene).propBox()).toEqual(early);
      tick();
    }
    expect(st.tick - st.hero.parryStart).toBe(parryActiveTicks(st, r.scene.sim.params) + LINGER);
    expect(view(r.scene).propBox()).toBeNull();
  });

  it('from a real press to its last pixel: 5 pictures live (the one after the 6th tick of the parry is the first of the hold), 14 held, 16 dissolving; steady 5, 8 and 8; labels keep clear of it exactly as long', async () => {
    const { InputCollector } = await import('../src/render/input');
    for (const [settings, want] of [[{}, 35], [{ effects: 'low' }, 21], [{ reducedFlashes: true }, 21]] as const) {
      const { r, st, tick } = await still(false, { settings });
      const idle = InputCollector.prototype.sample;
      InputCollector.prototype.sample = () => ({ cursor: false, mx: 0, my: 0, buttons: 1 });
      tick();
      InputCollector.prototype.sample = idle;
      let there = 0;
      for (let i = 0; i < 60; i++) {
        if (i) tick();
        const hand = pixels(layer(r.scene)).size > AT_REST;
        if (hand) there++;
        const avoid: unknown[] = [];
        const palm = (r.scene as unknown as { palm: { tick(s: SimState, p: unknown): void; labelsClear(a: unknown[]): void } }).palm;
        palm.tick(st, r.scene.sim.params); // (what the labels of this tick were placed by)
        palm.labelsClear(avoid);
        expect(avoid, `${JSON.stringify(settings)}, tick ${i + 1}`).toHaveLength(hand ? 1 : 0);
      }
      expect(there, JSON.stringify(settings)).toBe(want);
    }
  });

  it('goes with the Monk: a new run with another hero in the middle of the hold or the dissolve has no hand', async () => {
    const { save } = await import('../src/storage');
    for (const age of [10, 28]) {
      const { r, st, tick } = await still();
      st.hero.parryStart = st.tick;
      for (let i = 0; i < age; i++) tick();
      expect(pixels(layer(r.scene)).size).toBeGreaterThan(AT_REST);
      save().hero = 'knight';
      (r.scene as unknown as { newRun(): void }).newRun();
      r.scene.update(r.scene.time.now, 0);
      expect(r.scene.sim.state.heroId).toBe('knight');
      expect(layer(r.scene)).toBeUndefined();
      expect(view(r.scene)).toBeNull();
    }
  });

  it('leaves nothing behind: dead, in a new run and in a paused one', async () => {
    for (const age of [1, 4, 9, 19, 20, 33]) { // (the flight, the strike, the hold, the dissolve)
      const { r, st, tick } = await still(true);
      const scene = r.scene as unknown as { newRun(): void; driver: { pause(why: string): void } };
      st.hero.parryStart = st.tick;
      for (let i = 0; i < age; i++) tick();
      expect(pixels(layer(r.scene)).size).toBeGreaterThan(AT_REST);
      // paused: the same picture for as long as it takes
      scene.driver.pause('menu');
      const frozen = JSON.stringify(layer(r.scene)!.cmds);
      for (let i = 0; i < 40; i++) r.tick();
      expect(JSON.stringify(layer(r.scene)!.cmds)).toBe(frozen);
      // a new run in the middle of it
      scene.newRun();
      r.scene.update(r.scene.time.now, 0);
      expect(view(r.scene).info()!.phase).toBe('idle');
      expect(pixels(layer(r.scene)).size).toBeLessThanOrEqual(AT_REST);
      // death in the middle of the next one
      const next = r.scene.sim.state;
      r.tick();
      next.projectiles.length = 0;
      next.hero.parryStart = next.tick;
      for (let i = 0; i < age; i++) {
        r.tick();
        next.projectiles.length = 0;
      }
      next.projectiles.push(shot(next, { kind: 'blade', parryable: false, radius: 7, x: next.hero.x, y: next.hero.y }));
      r.tick();
      expect(next.alive).toBe(false);
      for (let i = 0; i < 3; i++) {
        expect(layer(r.scene), `dead on tick ${age}`).toBeUndefined();
        expect(view(r.scene).propBox()).toBeNull();
        r.tick();
      }
    }
  });
});
