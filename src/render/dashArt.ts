/**
 * The drawings of the Monk's dash (rules and numbers: src/render/dashFx.ts): an ink cloud, the puffs it leaves and the
 * balls it breaks into, of the same family as his palm (palmArt.ts): a 1 px ink outline, white on top, a light body, a
 * grey underside, small curls. Every one is a few overlapping circles, baked once into whole opaque pixels: hard edges,
 * no alpha, no dither.
 *
 * All offsets of the clouds are px from the Monk's SIM position (his chest is 7 px above it); a cloud covers every pixel
 * of his dash frames in every view (tests/dash_fx.test.ts), so that only the eye and the hood drawn INTO it are seen.
 */

/** Indices into the first DASH_COLORS (dashFx.ts). The `far` three: the same cloud one shade darker, while it is behind him. */
export const INK = { ink: 0, white: 1, light: 2, curl: 3, grey: 4, hood: 5, gold: 6, amber: 7, farWhite: 8, farLight: 9, farGrey: 10 } as const;

/** One drawing: the offset and the colour of every pixel, row by row. */
export interface CloudArt {
  dx: Int8Array;
  dy: Int8Array;
  col: Uint8Array;
}
type Circle = readonly [x: number, y: number, r: number];
/** A small spiral: 3/4 of a circle, open at `gap` (radians). */
type Curl = readonly [x: number, y: number, r: number, gap: number];
type Dot = readonly [x: number, y: number, col: number];

const SPAN = 24;

function bake(lobes: readonly Circle[], curls: readonly Curl[] = [], hood: Circle | null = null, eye: readonly Dot[] = []): CloudArt {
  const inside = (x: number, y: number): boolean => lobes.some(([cx, cy, r]) => (x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= r * r - 0.3); // (no spur on top of a circle)
  /** How many px of cloud lie beyond (x, y) that way (as far as it matters). */
  const depth = (x: number, y: number, sx: number, sy: number): number => {
    let n = 0;
    while (n < 9 && inside(x + sx * (n + 1), y + sy * (n + 1))) n++;
    return n;
  };
  const top = Math.min(...lobes.map(([, y, r]) => y - r));
  const tall = Math.max(...lobes.map(([, y, r]) => y + r)) - top;
  const rim = Math.max(1, Math.round(tall * 0.12));
  const shade = Math.max(1, Math.round(tall * 0.2));
  const tone = (x: number, y: number): number => {
    for (const [ex, ey, c] of eye) if (x === ex && y === ey) return c;
    const under = depth(x, y, 0, 1);
    const right = depth(x, y, 1, 0);
    if (under < shade || (right < shade / 2 && y + 0.5 > top + tall / 2)) return INK.grey;
    // (a dome: down to the row of the eye)
    if (hood && y <= eye[0]![1] && (x + 0.5 - hood[0]) ** 2 + (y + 0.5 - hood[1]) ** 2 <= hood[2] ** 2) return INK.hood;
    if (depth(x, y, 0, -1) < rim || (depth(x, y, -1, 0) < rim - 1 && y + 0.5 < top + tall * 0.7)) return INK.white;
    for (const [cx, cy, r, gap] of curls) {
      const [dx, dy] = [x + 0.5 - cx, y + 0.5 - cy];
      const off = Math.abs(Math.atan2(dy, dx) - gap);
      if (Math.abs(Math.hypot(dx, dy) - r) < 0.72 && Math.min(off, 2 * Math.PI - off) > 0.7) return INK.curl;
    }
    // each lobe is a ball of its own: the lower right of the one in front lies in a soft shade
    for (let i = lobes.length - 1; i >= 0 && lobes.length > 3; i--) {
      const [cx, cy, r] = lobes[i]!;
      const [u, v] = [(x + 0.5 - cx) / r, (y + 0.5 - cy) / r];
      if (u * u + v * v <= 1) return u * 0.45 + v * 0.9 > 0.52 ? INK.curl : u * 0.45 + v * 0.9 < -0.72 ? INK.white : INK.light;
    }
    return INK.light;
  };
  const dx: number[] = [];
  const dy: number[] = [];
  const col: number[] = [];
  for (let y = -SPAN; y < SPAN; y++)
    for (let x = -SPAN; x < SPAN; x++) {
      const on = inside(x, y);
      if (!on && !inside(x - 1, y) && !inside(x + 1, y) && !inside(x, y - 1) && !inside(x, y + 1)) continue;
      dx.push(x);
      dy.push(y);
      col.push(on ? tone(x, y) : INK.ink);
    }
  return { dx: Int8Array.from(dx), dy: Int8Array.from(dy), col: Uint8Array.from(col) };
}

/** What is seen of him: his profile, his face (dashing down) or the knot of his band (dashing up). */
export type CloudView = 'side' | 'front' | 'back';
const EYE: Record<CloudView, readonly Dot[]> = {
  side: [[1, -11, INK.amber], [2, -11, INK.gold], [3, -11, INK.gold], [4, -11, INK.amber]],
  front: [[-3, -10, INK.gold], [-2, -10, INK.amber], [1, -10, INK.amber], [2, -10, INK.gold]],
  back: [[2, -11, INK.amber]],
};
const HOOD: Record<CloudView, Circle> = { side: [2, -13, 4], front: [0, -12, 4], back: [0, -13, 4] };

/** The cloud seen from the side leans back a little; from the front and from behind it is even. */
const SIDE: readonly Circle[] = [[-5, -11, 6.5], [4.5, -13, 6.5], [-11, -5.5, 5.5], [11, -7, 5.5], [-1, -6, 9], [7.5, -1, 5.5], [-7.5, 0, 5], [0.5, 1, 5.5]];
const EVEN: readonly Circle[] = [[-5.5, -12, 6.5], [5, -12.5, 6.5], [-11, -6, 5.5], [11, -6.5, 5.5], [0, -7, 9], [7.5, -0.5, 5.5], [-7.5, 0, 5.5], [0, 1, 5.5]];
const CURLS_SIDE: readonly Curl[] = [[-8.5, -5.5, 3, 0.6], [8.5, -5, 3, -2.4], [0, -3, 3, 1.4]];
const CURLS_EVEN: readonly Curl[] = [[-8.5, -5.5, 3, 0.4], [8.5, -5.5, 3, 2.8], [0, -3, 3, -1.6]];

/** The lobes with radii x `k`, spread x `s` round his chest. */
const grow = (lobes: readonly Circle[], k: number, s = 1): Circle[] => lobes.map(([x, y, r]) => [x * s, (y + 7) * s - 7, r * k]);
const roll = (curls: readonly Curl[], k: number, s = 1): Curl[] => curls.map(([x, y, r, g]) => [x * s, (y + 7) * s - 7, r * s, Math.atan2(Math.sin(g + k), Math.cos(g + k))]);

/** Closing (balls round him, then nearly shut), shut, and shut a moment later: the curls have rolled on. */
const stages = (v: CloudView): readonly CloudArt[] => {
  const [lobes, curls] = v === 'side' ? [SIDE, CURLS_SIDE] : [EVEN, CURLS_EVEN];
  return [bake(grow(lobes, 0.48, 1.05)), bake(grow(lobes, 0.8), [], null, EYE[v]), bake(lobes, curls, HOOD[v], EYE[v]), bake(lobes, roll(curls, 1.6), HOOD[v], EYE[v])];
};
export const CLOUDS: Readonly<Record<CloudView, readonly CloudArt[]>> = /* @__PURE__ */ (() => ({ side: stages('side'), front: stages('front'), back: stages('back') }))();
/** With reduced effects: one small shut cloud (side, front, back). */
export const SMALL_CLOUD: readonly CloudArt[] = /* @__PURE__ */ (['side', 'front', 'back'] as const).map((v) => (v === 'side' ? bake(grow(SIDE, 0.8, 0.72), roll(CURLS_SIDE, 0, 0.72), HOOD[v], EYE[v]) : bake(grow(EVEN, 0.8, 0.72), roll(CURLS_EVEN, 0, 0.72), HOOD[v], EYE[v])));

/** What stays behind, from its first ticks to its last: two lobes, two smaller ones, a ball, a small ball, a speck. */
export const PUFFS: readonly CloudArt[] = /* @__PURE__ */ (() => [bake([[-4, 0.5, 3.5], [2, -1, 5], [6.5, 1.5, 2.8]]), bake([[-3, 0.5, 2.8], [1.5, -0.5, 3.8]]), bake([[0, 0, 3]]), bake([[0, 0, 2]]), bake([[0.5, 0.5, 1.1]])])();
/** Balls by radius: 1, 1.5, ... 5 px. */
export const BALLS: readonly CloudArt[] = /* @__PURE__ */ Array.from({ length: 9 }, (_, i) => bake([[0, 0, 1 + i / 2]]));
