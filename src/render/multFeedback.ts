/**
 * Multiplier and Double Score feedback as pure logic (no Phaser): HUD colours by tier, the slow blink before the
 * multiplier resets, where a floating label may go without covering the hero or an approaching projectile.
 * Render-only: it reads sim state and never writes it.
 */
import type { SimParams } from '../sim/params';
import type { SimState } from '../sim/state';
import { FEET_Y } from './heroViews';

/** Palette colours (the same values as C in ui.ts; kept here so this module has no Phaser import). */
const C = { bone: '#d9d2c0', gold: '#ffd86b' } as const;

/** HUD multiplier colour: x1 white (bone), x2+ amber, x4+ gold. `mult` in hundredths. */
export function multColor(mult: number): string {
  if (mult >= 400) return C.gold;
  if (mult >= 200) return '#ffb347';
  return C.bone;
}

/** Floating label colours: a normal step amber, a PERFECT one gold; parry points gold under Double Score. */
export const LABEL = { step: '#ffb347', perfect: C.gold, points: C.bone, pointsDouble: C.gold } as const;

/** Labels fade within this time (ms). */
export const LABEL_MS = 600;

/** Ticks left before the multiplier resets (Infinity when it is at the start value or never stepped). */
export function resetTicksLeft(s: SimState, p: SimParams): number {
  if (s.multiplier === p.multStart || s.lastParryTick < 0) return Infinity;
  return Math.max(0, s.lastParryTick + p.multReset - s.tick);
}

/**
 * HUD multiplier alpha: a slow blink (period ~0.5 s) during the last second before the reset, so the player knows to
 * parry. Reduced flashes: never blinks.
 */
export function decayAlpha(s: SimState, p: SimParams, nowMs: number, reduced: boolean): number {
  if (reduced) return 1;
  const left = resetTicksLeft(s, p);
  if (left > 60) return 1;
  return Math.floor(nowMs / 250) % 2 === 0 ? 1 : 0.4;
}

/** Double Score is active (the same rule as the sim's isDouble). */
export const doubleActive = (s: SimState): boolean => s.tick < s.doubleUntil;

/** The area a label must stay inside (world px): the arena, or the camera window in the zoomed portrait view. */
export interface LabelBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

/** What a label keeps clear of: a point with 6 px round it, or a box `w` px wide and 2 `r` high; `n` = what touching it counts (1). */
export interface LabelAvoid {
  x: number;
  y: number;
  w?: number;
  r?: number;
  n?: number;
}

/** Ticks a label is on screen (LABEL_MS at 60 Hz): a projectile is avoided along its path for that long. */
const LABEL_TICKS = Math.ceil((LABEL_MS / 1000) * 60);

/**
 * Where a label near the hero goes (its centre). Candidates in order: above the hero, below it, then up-left / up-right
 * / down-left / down-right, clamped inside `b`; the first whose box (text width x 8 px, + 6 px of margin) touches
 * nothing wins, else the one touching the fewest. "Nothing" = no projectile anywhere along its path for the label's
 * lifetime, no telegraph (rune, caster, sigil, the boss) and no `avoid` box (this tick's kills, the other label).
 * `size` = the hero's sprite (HeroView.size): the labels above it move up with a taller one. `beside`: two more places,
 * left and right of the hero (the Monk: his hand takes one side of him).
 */
export function labelSpot(s: SimState, b: LabelBounds, avoid: readonly LabelAvoid[] = [], widthPx = 64, size: readonly [number, number] = [16, 16], beside = false): { x: number; y: number } {
  const h = s.hero;
  const pts: { x: number; y: number; r: number; w: number; n?: number }[] = [];
  for (const pr of s.projectiles)
    for (let k = 0; k <= LABEL_TICKS; k += 4) pts.push({ x: pr.x + pr.vx * k, y: pr.y + pr.vy * k, r: pr.radius, w: 0 });
  for (const t of s.telegraphs) pts.push({ x: t.x, y: t.y, r: 8, w: 0 });
  for (const c of s.casters) pts.push({ x: c.x, y: c.y, r: 10, w: 0 });
  for (const g of s.sigils) pts.push({ x: g.x, y: g.y, r: g.r, w: 0 });
  if (s.boss) pts.push({ x: s.boss.x, y: s.boss.y, r: 14, w: 0 });
  for (const a of avoid) pts.push({ x: a.x, y: a.y, r: a.r ?? 6, w: a.w ?? 0, n: a.n });
  const half = widthPx / 2;
  const top = FEET_Y - size[1]; // the sprite's top edge from h.y: -12 for a 16 px sprite
  const cands: [number, number][] = [
    [0, top - 10], [0, 16], [-half - 6, top - 6], [half + 6, top - 6], [-half - 6, 14], [half + 6, 14],
  ];
  if (beside) cands.push([-half - 10, -4], [half + 10, -4]);
  let best: { x: number; y: number; n: number } | null = null;
  for (const [dx, dy] of cands) {
    const x = Math.min(b.maxX - half, Math.max(b.minX + half, h.x + dx));
    const y = h.y + dy;
    if (y - 4 < b.minY || y + 4 > b.maxY) continue;
    // never on the hero sprite
    if (Math.abs(x - h.x) < half + size[0] / 2 && Math.abs(y - (h.y - (size[1] / 2 - FEET_Y))) < 4 + size[1] / 2 + 2) continue;
    let n = 0;
    for (const q of pts) if (Math.abs(q.x - x) <= half + 6 + (q.w ? q.w / 2 : q.r) && Math.abs(q.y - y) <= 4 + 6 + q.r) n += q.n ?? 1;
    if (!best || n < best.n) best = { x, y, n };
    if (n === 0) break;
  }
  const r = best ?? { x: Math.min(b.maxX - half, Math.max(b.minX + half, h.x)), y: Math.max(b.minY + 4, h.y + top - 10) };
  return { x: Math.round(r.x), y: Math.round(r.y) };
}
