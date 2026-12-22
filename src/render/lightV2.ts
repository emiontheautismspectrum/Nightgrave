/**
 * LIGHT_V2: an "HD-2D" light layer over the pixel art (render-only experiment, docs/LIGHT_V2.md). DARK: while the
 * constant is false a production run creates none of it and draws exactly the old look, and the layer is dead code in the
 * bundle. The dev preview turns it on with `?light=1` (src/web/devPreview.ts).
 */
export const LIGHT_V2: boolean = false;

/** Can the layer exist in this build at all? (dev server and smoke-test builds: behind ?light=1.) */
export const LIGHT_BUILD = LIGHT_V2 || import.meta.env.DEV || import.meta.env.VITE_SMOKE === '1';

/**
 * This file is the pure half (no Phaser): what each setting does to each element, the geometry and the falloff, the baked
 * light textures. src/render/lightView.ts draws. Nothing here reads a threat: light carries mood, never information.
 *
 * READABILITY IS STRUCTURAL: the light on the floor is a BLEND TOWARDS a dark light colour, never an addition. Dark
 * stone is lifted most, stone that is already as bright as the light not at all, and lights that overlap cannot add up
 * beyond it: whatever overlaps, the floor under a threat stays about as dark as LIGHT.moon / LIGHT.warm
 * (tools/check_readability.py measures it).
 */
import type { FxControls } from './fxV2';

export type LightMode = 'full' | 'still' | 'off';

/** What each control does to each element. `still`: the same light, but nothing drifts, grows or pulses. */
export const LIGHT_RULES = {
  /** The broad cool gradient from the upper left (never moves). */
  sheen: { low: 'off', flashes: 'still', motion: 'still' },
  /** The diagonal moonbeams, on the floor and on the props. */
  shafts: { low: 'off', flashes: 'still', motion: 'still' },
  /** Dust crossing the beams: it is nothing but movement. */
  motes: { low: 'off', flashes: 'off', motion: 'off' },
  /** Warm pools at the lamps (always steady). */
  lamps: { low: 'off', flashes: 'still', motion: 'still' },
  /** The warm pool at the hero. Still: it does not answer the parry. */
  hero: { low: 'off', flashes: 'still', motion: 'still' },
  /** The pale pool under a boss. Still: it has its full size from the start. */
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
  /** The two light colours on the floor: neutral moonlight and lamp amber, both dark (see the top of the file). */
  moon: [44, 52, 68],
  warm: [74, 44, 16],
  /** Every beam falls at this angle from the vertical, from the upper left to the lower right. */
  angleDeg: 30,
  /** Beams: where the axis crosses y = 0, half width, length, strength (world px, 0..1). */
  beams: [
    { x: 34, half: 27, len: 285, k: 0.62 },
    { x: 150, half: 36, len: 330, k: 0.7 },
    { x: 292, half: 24, len: 270, k: 0.6 },
  ],
  /** The drift: a slow sway across the beam (px, ticks per radian). */
  sway: 5,
  swayTicks: 420,
  sheen: { x: 130, y: 40, rx: 330, ry: 230, k: 0.3 },
  lamp: { rx: 40, ry: 24, k: 0.8 },
  hero: { r: 27, k: 0.55, parry: 0.15 },
  boss: { rx: 62, ry: 34, k: 0.55 },
  /** How much of its own colour a prop inside a beam (or by a lamp) gains. */
  props: 0.55,
  motes: 18,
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

/** A beam: `u` across (-1..1), `v` along (0..1). Soft edges, a few faint streaks, gathering fast and thinning out. */
export function beam(u: number, v: number): number {
  if (u <= -1 || u >= 1 || v <= 0 || v >= 1) return 0;
  const streak = 0.86 + 0.14 * Math.cos(u * 9.4 + 1.1);
  const start = v < 0.14 ? v / 0.14 : 1;
  const end = v < 0.45 ? 1 : 1 - (v - 0.45) / 0.55;
  return pool(Math.abs(u)) * streak * start * end * end * (3 - 2 * end);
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

/** One light over another (both blend towards the same colour). */
export const over = (a: number, b: number): number => a + b - a * b;

/** All moonlight at a point (the beams at rest). */
export function moonAt(x: number, y: number): number {
  let a = sheenAt(x, y);
  for (let i = 0; i < LIGHT.beams.length; i++) a = over(a, beamAt(i, x, y));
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
export const bakeBeam = (w: number, h: number) => bake(w, h, LIGHT.moon, (x, y) => beam(2 * x - 1, y));
