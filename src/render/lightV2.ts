/**
 * LIGHT_V2: an "HD-2D" light layer over the pixel art (render-only, docs/LIGHT_V2.md). ON since 0.11.0.
 *
 * THE EMERGENCY SWITCH: if players report slowness, this one line set to false is a release of its own (0.11.1): the layer
 * is then dead code in the bundle, nothing else changes, the fingerprint stays (docs/RELEASE_0_11_0.md). The dev
 * preview overrides it with `?light=0` / `?light=1` (src/web/devPreview.ts).
 */
export const LIGHT_V2: boolean = true;

/** Can the layer exist in this build at all? (With LIGHT_V2 off: only the dev server and smoke-test builds, behind ?light=1.) */
export const LIGHT_BUILD = LIGHT_V2 || import.meta.env.DEV || import.meta.env.VITE_SMOKE === '1';

/**
 * This file is the pure half (no Phaser): what each setting does to each element, the geometry and the falloff, the baked
 * light textures. src/render/lightView.ts draws. Nothing here reads a threat: light carries mood, never information.
 *
 * READABILITY IS STRUCTURAL: the light on the floor is a BLEND TOWARDS a dark light colour, never an addition. Dark
 * stone is lifted most, stone that is already as bright as the light not at all, and lights that overlap cannot add up
 * beyond it. tools/check_readability.py measures every threat, the heroes and the bosses on the lit floor at every
 * position in the arena.
 */
import type { FxControls } from './fxV2';

export type LightMode = 'full' | 'still' | 'off';

/** What each control does to each element. `still`: the same light, but nothing drifts, grows or pulses. */
export const LIGHT_RULES = {
  /** The broad cool gradient from the upper left (never moves). */
  sheen: { low: 'off', flashes: 'still', motion: 'still' },
  /** The diagonal moonbeams on the floor. */
  shafts: { low: 'off', flashes: 'still', motion: 'still' },
  /** Dust crossing the beams: it is nothing but movement. */
  motes: { low: 'off', flashes: 'off', motion: 'off' },
  /** Warm pools at the lamps (always steady). */
  lamps: { low: 'off', flashes: 'still', motion: 'still' },
  /** The warm pool at the hero. Still: it does not answer the parry. */
  hero: { low: 'off', flashes: 'still', motion: 'still' },
  /** The pale pool under a boss. Still: it has its full size from the start and only comes up softly. */
  boss: { low: 'off', flashes: 'still', motion: 'still' },
} as const satisfies Record<string, Record<keyof FxControls, LightMode>>;
export type LightElement = keyof typeof LIGHT_RULES;
export type LightModes = Readonly<Record<LightElement, LightMode>>;

const RANK: Record<LightMode, number> = { full: 0, still: 1, off: 2 };
const MODES: LightModes[] = /* @__PURE__ */ Array.from({ length: 8 }, (_, bits) => {
  const out = {} as Record<LightElement, LightMode>;
  for (const k of Object.keys(LIGHT_RULES) as LightElement[]) {
    let m: LightMode = 'full';
    for (const [bit, key] of [[1, 'low'], [2, 'flashes'], [4, 'motion']] as const) {
      const r = LIGHT_RULES[k][key];
      if (bits & bit && RANK[r] > RANK[m]) m = r;
    }
    out[k] = m;
  }
  return out;
});
/** The modes for the current settings (shared objects: no allocation per frame). */
export const lightModes = (c: FxControls): LightModes => MODES[(c.low ? 1 : 0) | (c.flashes ? 2 : 0) | (c.motion ? 4 : 0)]!;

// ------------------------------------------------------------------ numbers

export const LIGHT = {
  /**
   * The light colours on the floor. `moon` (sheen, boss) and `warm` (lamps, hero) may lie anywhere, so they are no
   * brighter than the brightest stones of the floor. `shaft` is brighter: the beams fall only where the floor is dark
   * (between the altar's plaza and the two pale slabs right of the centre) and are strongest there.
   */
  moon: [35, 43, 62],
  warm: [64, 36, 14],
  shaft: [58, 70, 94],
  /** Every beam falls at this angle from the vertical, from the upper left to the lower right. */
  angleDeg: 30,
  /** Beams: where the axis crosses y = 0, half width, length, strength (world px, 0..1). */
  beams: [
    { x: -26, half: 19, len: 290, k: 0.33 },
    { x: 152, half: 24, len: 300, k: 0.31 },
    { x: 268, half: 21, len: 185, k: 0.32 },
  ],
  /** The drift: a slow sway across the beam (px, ticks per radian). */
  sway: 4,
  swayTicks: 420,
  sheen: { x: 130, y: 40, rx: 330, ry: 230, k: 0.26 },
  lamp: { rx: 40, ry: 24, k: 0.62 },
  hero: { r: 27, k: 0.5, parry: 0.12 },
  /** `ticks`: how long it takes to come up under the body (it goes down twice as fast). */
  boss: { rx: 62, ry: 34, k: 0.32, ticks: 24 },
  motes: 18,
  /** Together with the effects layer (production has both), whose fog banks lift the floor too, everything is this much weaker. */
  withFx: 0.5,
} as const;

const RAD = (LIGHT.angleDeg * Math.PI) / 180;
/** The direction the light travels. */
export const LIGHT_DIR = { x: Math.sin(RAD), y: Math.cos(RAD) } as const;

// ------------------------------------------------------------------ falloff

/** A pool of light: 1 in the centre, 0 at distance 1, flat at both ends (no visible rim). */
export function pool(d: number): number {
  if (d >= 1) return 0;
  const q = 1 - d * d;
  return q * q;
}

/** Across a beam (0 = its axis, 1 = its edge): a bright core with soft sides, so that it reads as a shaft and not as haze. */
export function edge(u: number): number {
  const q = Math.min(1, Math.max(0, (1 - u) / 0.62));
  return q * q * (3 - 2 * q);
}

/** A beam: `u` across (-1..1), `v` along (0..1). Soft edges, a few faint streaks, brightest past the middle. */
export function beam(u: number, v: number): number {
  if (u <= -1 || u >= 1 || v <= 0 || v >= 1) return 0;
  const streak = 0.84 + 0.16 * Math.cos(u * 9.4 + 1.1);
  const start = v < 0.5 ? 0.12 + 1.76 * v : 1;
  const ends = Math.min(1, v / 0.06, (1 - v) / 0.45);
  return edge(Math.abs(u)) * streak * start * ends * ends * (3 - 2 * ends);
}

/** The sway of beam `i` at a tick (px across the beam); 0 when it stands still. */
export const sway = (i: number, tick: number): number => LIGHT.sway * Math.sin(tick / LIGHT.swayTicks + i * 2.1);

/** The light of beam `i` at a point of the world. */
export function beamAt(i: number, x: number, y: number, shift = 0): number {
  const b = LIGHT.beams[i]!;
  const dx = x - b.x;
  const v = (dx * LIGHT_DIR.x + y * LIGHT_DIR.y) / b.len;
  const u = (dx * LIGHT_DIR.y - y * LIGHT_DIR.x - shift) / b.half;
  return beam(u, v) * b.k;
}

/** The sheen at a point of the world. */
export const sheenAt = (x: number, y: number): number => pool(Math.hypot((x - LIGHT.sheen.x) / LIGHT.sheen.rx, (y - LIGHT.sheen.y) / LIGHT.sheen.ry)) * LIGHT.sheen.k;

/** One light over another. */
export const over = (a: number, b: number): number => a + b - a * b;

/** All beams at a point, each moved by `shift` px across. */
export function shaftsAt(x: number, y: number, shift = 0): number {
  let a = 0;
  for (let i = 0; i < LIGHT.beams.length; i++) a = over(a, beamAt(i, x, y, shift));
  return a;
}

// ------------------------------------------------------------------ textures

/** RGBA pixels (straight alpha) of a light: the colour everywhere, the falloff in the alpha. */
export function bake(w: number, h: number, col: readonly [number, number, number], f: (x: number, y: number) => number): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0, i = 0; y < h; y++)
    for (let x = 0; x < w; x++, i += 4) {
      out[i] = col[0];
      out[i + 1] = col[1];
      out[i + 2] = col[2];
      out[i + 3] = Math.round(255 * f((x + 0.5) / w, (y + 0.5) / h));
    }
  return out;
}
/** The round pool and the beam over their unit squares. */
export const bakePool = (n: number, col: readonly [number, number, number]) => bake(n, n, col, (x, y) => pool(Math.hypot(2 * x - 1, 2 * y - 1)));
export const bakeBeam = (w: number, h: number) => bake(w, h, LIGHT.shaft, (x, y) => beam(2 * x - 1, y));
