/**
 * The Monk's palm (FEATURES.newHeroes; docs/ASSETS_SPEC.md "The palm and the ward"): the pure half, no Phaser, unit-tested by
 * tests/monk_palm.test.ts. src/render/palmView.ts draws it, with and without the effects v2 layer: it is the only way to
 * read his parry.
 *
 * A golden magic hand that IS the sim's zone (`zoneGeom`): wrist at his body, five fingers fanned out to the edge, a faint
 * web between them, a rim along the edge and a post at each end. The hand is laid out in shares of the zone (`u` = angle
 * from the aim / half the arc, `v` = distance / radius), so another HeroDef only stretches it. Whole pixels at any angle.
 */
import type { SimState } from '../sim/state';
import type { PixelBuf } from './heroPixels';
import type { ArcGeom } from './knightArc';

/** Look numbers. */
export const PALM = {
  /** Below every threat, telegraph (3), pickup, prop and the hero, over the marks on the floor. */
  depth: 2.95,
  /** The hand of a live parry; `soft` = with reduced flashes. */
  opacity: 0.85,
  soft: 0.6,
  /** The web between the fingers, as a share of it. */
  web: 0.16,
  /** It starts this far from his centre (px: under his body). */
  inner: 7,
  /** The growth: smaller outlines (shares of the hand) on it, one less every tick; not with low effects or reduced flashes. */
  echoes: [0.42, 0.6, 0.8],
  echo: 0.75,
  /** Then it shrinks to `shrunk` and fades (ticks), dithered: it stops nothing any more. */
  collapseTicks: 8,
  collapse: 0.6,
  shrunk: 0.45,
  /** At rest: a tick at each end of the zone, its length (px) and opacity: ready, and while the parry recovers. */
  tickPx: 3,
  tick: 0.5,
  tickDim: 0.25,
  /** The ticks turn once the aim is this far off (radians: half a pixel at the edge of the zone). */
  turn: 0.013,
  /** Dark round a threat or a pickup in front of it (px beyond its sprite), as the golden shield. */
  halo: 4.5,
};

/** Colour indices: dark outline, gold, amber (shaded side, creases, web), bone (lit side, the outlines of its growth). */
const COL = { outline: 0, gold: 1, amber: 2, bone: 3 } as const;
export const PALM_COLORS: readonly number[] = [0x0b0d12, 0xffd86b, 0xffb347, 0xd9d2c0];
/** The same where a threat is in front of it: the hand can still be read, nothing bright lies against violet or red. */
export const PALM_SHADED: readonly number[] = [0x0b0d12, 0x5e4b34, 0x2b221d, 0x5e4b34];

/** The hand as thick lines: from (u, v) with half its thickness to (u, v), shares of the zone; the thumb is the last. */
const HAND: readonly (readonly [number, number, number, number, number, number])[] = [
  [0.1, 0.27, 0.135, -0.22, 0.45, 0.165], [0.1, 0.27, 0.135, 0.34, 0.44, 0.15], [-0.22, 0.45, 0.165, 0.34, 0.44, 0.15], // the palm
  [-0.33, 0.54, 0.083, -0.42, 0.895, 0.077], [-0.03, 0.57, 0.085, -0.05, 0.92, 0.079], [0.25, 0.55, 0.083, 0.33, 0.895, 0.076], [0.52, 0.49, 0.075, 0.71, 0.83, 0.067],
  [-0.3, 0.33, 0.115, -0.86, 0.68, 0.085],
];
/** The creases of the palm: from (u, v) to (u, v). */
const CREASES: readonly (readonly [number, number, number, number])[] = [
  [-0.42, 0.5, -0.12, 0.47], [-0.12, 0.47, 0.2, 0.5], [0.2, 0.5, 0.46, 0.53],
  [-0.42, 0.46, -0.05, 0.38], [-0.05, 0.38, 0.45, 0.4],
  [-0.4, 0.43, -0.18, 0.33], [-0.18, 0.33, -0.02, 0.24],
];

/** The thumb points up the screen: which way the hand is mirrored for this aim. */
export const thumbSide = (aimX: number): 1 | -1 => (aimX < -0.01 ? -1 : 1);

// the hand in px along the aim, for one call (no garbage per frame): start, direction, 1 / length^2, both half thicknesses
const N = 6;
const lines = new Float64Array((HAND.length + CREASES.length) * 7);
function lay(r: number, half: number, side: number): void {
  let i = 0;
  const put = (u0: number, v0: number, t0: number, u1: number, v1: number, t1: number): void => {
    const x0 = v0 * r * Math.cos(u0 * half);
    const y0 = side * v0 * r * Math.sin(u0 * half);
    const dx = v1 * r * Math.cos(u1 * half) - x0;
    const dy = side * v1 * r * Math.sin(u1 * half) - y0;
    for (const q of [x0, y0, dx, dy, 1 / (dx * dx + dy * dy), t0 * r, (t1 - t0) * r]) lines[i++] = q;
  };
  for (const [a, b, c, d, e, f] of HAND) put(a, b, c, d, e, f);
  for (const [a, b, c, d] of CREASES) put(a, b, 0, c, d, 0);
}
/** Signed distance (px) from a point along the aim to lines `from` .. `to` of the hand: negative = inside. */
function distance(x: number, y: number, from: number, to: number): number {
  let best = Infinity;
  for (let i = from * 7; i < to * 7; i += 7) {
    const px = x - lines[i]!;
    const py = y - lines[i + 1]!;
    const dx = lines[i + 2]!;
    const dy = lines[i + 3]!;
    const t = Math.max(0, Math.min(1, (px * dx + py * dy) * lines[i + 4]!));
    const qx = px - dx * t;
    const qy = py - dy * t;
    best = Math.min(best, Math.sqrt(qx * qx + qy * qy) - lines[i + N - 1]! - lines[i + N]! * t);
  }
  return best;
}

/**
 * Every whole pixel of the zone of `g`, `k` times as large (1 = the zone itself), whose centre lies in it: visits
 * (x, y, along the aim, across it, distance to the edge, distance to the nearer end), row by row.
 */
function sector(g: ArcGeom, k: number, visit: (x: number, y: number, along: number, across: number, rim: number, end: number) => void): void {
  const mid = (g.start + g.end) / 2;
  const half = (g.end - g.start) / 2;
  const ax = Math.cos(mid);
  const ay = Math.sin(mid);
  const edge = Math.cos(half) - 5e-10; // (a pixel centre exactly on a straight side belongs to the zone)
  const r = g.r * k;
  const y1 = Math.floor(g.cy + r);
  const x1 = Math.floor(g.cx + r);
  for (let y = Math.floor(g.cy - r); y <= y1; y++)
    for (let x = Math.floor(g.cx - r); x <= x1; x++) {
      const dx = x + 0.5 - g.cx;
      const dy = y + 0.5 - g.cy;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d > r || d < PALM.inner) continue;
      const along = dx * ax + dy * ay;
      if (along < edge * d) continue;
      visit(x, y, along, dy * ax - dx * ay, r - d, (half - Math.acos(Math.min(1, along / d))) * d);
    }
}

/**
 * The hand in the zone of `g`, `k` times as large. `side` = thumbSide; `sieve` = every other pixel only. Lit from the top
 * left like the whole game: a pixel is bone where the hand falls away towards the light, amber where it does so away from it.
 */
export function palmPixels(out: PixelBuf, g: ArcGeom, side: number, k: number, alpha: number, sieve: boolean): void {
  const mid = (g.start + g.end) / 2;
  const lx = -0.9 * (Math.cos(mid) + Math.sin(mid));
  const ly = 0.9 * (Math.sin(mid) - Math.cos(mid));
  const palm = HAND.length;
  lay(g.r * k, (g.end - g.start) / 2, side);
  sector(g, k, (x, y, along, across, rim, end) => {
    if (sieve && (x + y) & 1) return;
    const s = distance(along, across, 0, palm);
    let c: number = COL.gold;
    let a = alpha;
    if (s <= -0.2) {
      const lit = s > -1.7 ? distance(along + lx, across + ly, 0, palm) - s : 0;
      if (s < -1.6 && distance(along, across, palm, palm + CREASES.length) < 0.55) c = COL.amber;
      else if (lit > 0.55) c = COL.bone;
      else if (lit < -0.55) c = COL.amber;
    } else if (s <= 0.9) c = COL.outline;
    else if (rim >= 1.1 && (end >= 1.1 || rim >= 5)) {
      c = COL.amber;
      a = alpha * (rim < 2.1 ? 0.5 : PALM.web);
    }
    out.add(x, y, c, a);
  });
}

/** The outline of the hand `k` times as large: a stage of its growth, drawn over the full one. */
export function echoPixels(out: PixelBuf, g: ArcGeom, side: number, k: number, alpha: number): void {
  lay(g.r * k, (g.end - g.start) / 2, side);
  sector(g, k, (x, y, along, across) => {
    if (Math.abs(distance(along, across, 0, HAND.length)) < 0.55) out.add(x, y, COL.bone, alpha);
  });
}

/** The colour of the ticks at the ends of the zone. */
export const PALM_TICK = COL.gold;

/** How many ticks ago the parry was pressed. */
export const palmAge = (st: SimState): number => st.tick - st.hero.parryStart;
