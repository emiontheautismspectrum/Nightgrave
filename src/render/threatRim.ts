/**
 * The small glow under every threat, the "rim" (pure: no Phaser; part of the effects layer, src/render/fxView.ts): a
 * tight halo on the floor in the dark shade of the threat's own colour (violet_dark: a parry takes it; blood_dark: it does
 * not). The layer and the light brighten the floor here and there; the rim takes most of that back right where it matters:
 * the floor round a threat stays darker than its signal colour. (Never that signal colour itself: a bright halo would eat
 * the contrast.) It lies above everything that shines on the floor and below everything that has to be read, so it changes
 * no pixel of a threat, a telegraph or the hero.
 * It is information, not an effect: no control and no automatic drop takes it away, and it never moves or blinks.
 * The numbers were chosen with tools/check_readability.py (every place of the arena) and tests-e2e/fx_audit.cjs (real runs).
 */
import type { SimParams } from '../sim/params';
import type { Projectile, SimState } from '../sim/state';
import { spriteHalf } from './keepOut';

export const RIM = {
  /** How far it reaches beyond the sprite (px); the contrast of a threat is measured against the 3 px round it. */
  px: 2,
  /** How much of the floor its shade takes over. */
  alpha: 0.35,
  /** violet_dark and blood_dark of the palette (tools/nglib/palette.py). */
  violet: 0x3d2a78,
  red: 0x6e1423,
  /** A new projectile and its rim come up together (ticks; GameScene fades a sprite in within 120 ms). */
  inTicks: 7,
} as const;

/** A disc of radius r in rows of whole pixels, equal rows in one rectangle: [x, y, width, height] round its centre. */
export function discRects(r: number): readonly (readonly [number, number, number, number])[] {
  const out: [number, number, number, number][] = [];
  for (let y = -r; y < r; y++) {
    const w = Math.round(Math.sqrt(Math.max(0, r * r - (y + 0.5) * (y + 0.5))));
    const last = out[out.length - 1];
    if (last && last[0] === -w) last[3]++;
    else if (w > 0) out.push([-w, y, 2 * w, 1]);
  }
  return out;
}
/** The same without the disc of radius `hole` in its middle. */
export function bandRects(r: number, hole: number): readonly (readonly [number, number, number, number])[] {
  const inner = discRects(hole);
  return discRects(r).flatMap(([x, y, w, h]) =>
    Array.from({ length: h }, (_, i) => y + i).flatMap((row): (readonly [number, number, number, number])[] => {
      const cut = inner.find((q) => row >= q[1] && row < q[1] + q[3]);
      return cut ? [[x, row, cut[0] - x, 1], [-cut[0], row, cut[0] - x, 1]] : [[x, row, w, 1]];
    }));
}
type Shape = ReturnType<typeof discRects>;
const DISCS: Shape[] = [];
const disc = (r: number): Shape => (DISCS[r] ??= discRects(r));
/** Half the size of a blood sigil, and the band under its outline while it only warns: its middle stays open. */
const SIGIL = 16;
let sigilBand: Shape | null = null;

/** How much of its rim a projectile has (0..1): it comes with its sprite and goes with its fade. */
function presence(pr: Projectile, tick: number): number {
  const come = Math.min(1, (tick - pr.born + 1) / RIM.inTicks);
  const go = pr.expires >= 0 && tick >= pr.expires ? Math.max(0, 1 - (tick - pr.expires) / Math.max(1, pr.fadeEnd - pr.expires)) : 1;
  return come * go;
}

/** What draws one rectangle of a rim: whole pixels, its strength (0..1) and its colour. */
export type RimRect = (x: number, y: number, w: number, h: number, k: number, col: number) => void;

/** Every rim of the state as rectangles. */
export function threatRims(st: SimState, p: SimParams, rect: RimRect): void {
  const put = (x: number, y: number, shape: Shape, k: number, col: number): void => {
    if (k > 0) for (const [dx, dy, w, h] of shape) rect(x + dx, y + dy, w, h, k, col);
  };
  for (const pr of st.projectiles) put(Math.round(pr.x), Math.round(pr.y), disc(spriteHalf(pr.kind) + RIM.px), presence(pr, st.tick), pr.parryable ? RIM.violet : RIM.red);
  for (const s of st.sigils)
    if (st.tick < s.end) put(Math.round(s.x), Math.round(s.y), st.tick < s.fill ? (sigilBand ??= bandRects(SIGIL + RIM.px, SIGIL - RIM.px)) : disc(SIGIL + RIM.px), 1, RIM.red);
  if (st.knots) for (const k of st.knots) put(Math.round(k.x), Math.round(k.y), disc(6 + RIM.px), 1, RIM.violet);
  if (st.walls)
    for (const w of st.walls) {
      if (st.tick < w.move) continue; // still outside the arena, dimmed
      // the band on both sides of its gap: tiles 8 px wide, a post 12 px wide at each end (src/render/huntsView.ts)
      const across = w.axis === 'x';
      const pos = Math.round(w.pos);
      const strip = (from: number, to: number, half: number): void => {
        if (to <= from) return;
        if (across) rect(pos - half, from, 2 * half, to - from, 1, RIM.red);
        else rect(from, pos - half, to - from, 2 * half, 1, RIM.red);
      };
      const [a, b] = [Math.round(w.gap - w.gapHalf - 4), Math.round(w.gap + w.gapHalf + 4)];
      strip(across ? p.y0 : p.x0, a - 4, 4 + RIM.px);
      strip(b + 4, across ? p.y1 : p.x1, 4 + RIM.px);
      strip(a - 4, a + 4 + RIM.px, 6 + RIM.px);
      strip(b - 4 - RIM.px, b + 4, 6 + RIM.px);
    }
}
