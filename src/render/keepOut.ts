/**
 * Where the threats are (pure: no Phaser): a coarse map of everything that can hurt or warns of it, for whatever must keep
 * clear of them or go dark in front of them: the effects v2 layer, the golden shield and the looks of the new heroes.
 */
import { HOLLOWS } from '../data/arena';
import type { SimParams } from '../sim/params';
import type { Caster, Projectile, SimState } from '../sim/state';

/** Free space kept round every threat (px beyond its sprite). */
export const KEEP_OUT = 4;

const CELL = 4;
const GW = 480 / CELL;
const GH = Math.ceil(270 / CELL);

/** A coarse map (4 px cells) of everything that can hurt or warns of it: bright effect pixels are not drawn there. */
export class KeepOut {
  private readonly cells = new Uint8Array(GW * GH);

  clear(): void {
    this.cells.fill(0);
  }

  /** Mark every cell the box touches. */
  box(x0: number, y0: number, x1: number, y1: number): void {
    const a = Math.max(0, Math.floor(x0 / CELL));
    const b = Math.min(GW - 1, Math.floor(x1 / CELL));
    const c = Math.max(0, Math.floor(y0 / CELL));
    const d = Math.min(GH - 1, Math.floor(y1 / CELL));
    for (let y = c; y <= d; y++) for (let x = a; x <= b; x++) this.cells[y * GW + x] = 1;
  }

  spot(x: number, y: number, r: number): void {
    this.box(x - r, y - r, x + r, y + r);
  }

  line(x0: number, y0: number, x1: number, y1: number, r: number): void {
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / CELL));
    for (let i = 0; i <= n; i++) this.spot(x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n, r);
  }

  ring(x: number, y: number, radius: number, r: number): void {
    const n = Math.max(8, Math.ceil((2 * Math.PI * radius) / CELL));
    for (let i = 0; i < n; i++) {
      const a = (2 * Math.PI * i) / n;
      this.spot(x + Math.cos(a) * radius, y + Math.sin(a) * radius, r);
    }
  }

  hit(x: number, y: number): boolean {
    const cx = (x / CELL) | 0;
    const cy = (y / CELL) | 0;
    return x >= 0 && y >= 0 && cx < GW && cy < GH && this.cells[cy * GW + cx] === 1;
  }

  /** Does any marked cell touch the box? */
  touches(x0: number, y0: number, x1: number, y1: number): boolean {
    const a = Math.max(0, Math.floor(x0 / CELL));
    const b = Math.min(GW - 1, Math.floor(x1 / CELL));
    const c = Math.max(0, Math.floor(y0 / CELL));
    const d = Math.min(GH - 1, Math.floor(y1 / CELL));
    for (let y = c; y <= d; y++) for (let x = a; x <= b; x++) if (this.cells[y * GW + x]) return true;
    return false;
  }
}

/** Half the size of a projectile's sprite (its silhouette, not its hit radius). */
export function spriteHalf(kind: Projectile['kind']): number {
  switch (kind) {
    case 'blade':
    case 'wraith':
      return 8;
    case 'orb_small':
      return 3;
    case 'rune_shard':
    case 'orb_split':
      return 4;
    default:
      return 5;
  }
}

/**
 * What is violet of a caster as it is drawn now (GameScene.drawCasters), in circles: a shade's portal ring (36 x 18 px), its
 * body (16 x 20 px) and the smoke it goes up in; the eyes of a stalker still among the trees (up to 7 px outside its
 * hollow). The stalker itself is black.
 */
export function casterCircles(c: Caster, tick: number, circle: (x: number, y: number, r: number) => void): void {
  if (c.kind === 'stalker') {
    const h = HOLLOWS[c.source];
    if (h && tick < c.appear0) circle(h.x, h.y, 11);
    return;
  }
  if (tick < c.appear) for (let i = -1; i <= 1; i++) circle(c.x + 9 * i, c.y - 1, 9);
  if (tick < c.appear0) return;
  circle(c.x, c.y - 4, 8);
  circle(c.x, c.y - 8, 8);
  if (tick >= c.fire) circle(c.x, c.y - 23, 8);
}

/**
 * Mark every threat and every telegraph of the current state: projectiles, runes, casters, sigils, knots, walls, beams,
 * the Toller's rings and chain, and the boss with its wind-up cues. `bodies` = false: only what lies on the ground or is
 * drawn as a line (no projectiles, no casters).
 */
export function stampThreats(g: KeepOut, st: SimState, p: SimParams, bossBox: readonly [number, number, number, number] | null, bodies = true): void {
  const K = KEEP_OUT;
  g.clear();
  if (bodies) for (const pr of st.projectiles) g.spot(Math.round(pr.x), Math.round(pr.y), spriteHalf(pr.kind) + K);
  for (const t of st.telegraphs) g.spot(t.x, t.y, 6 + K);
  if (bodies) for (const c of st.casters) g.box(c.x - 10 - K, c.y - 22 - K, c.x + 10 + K, c.y + 5 + K);
  for (const s of st.sigils) g.spot(s.x, s.y, 16 + K);
  if (st.knots) for (const k of st.knots) g.spot(k.x, k.y, 6 + K);
  if (st.walls)
    for (const w of st.walls) {
      // the band and the posts of its gap (8 px along the band: one of them stands outside the arena when the gap is at its
      // edge), and the bone marks of the gap on the two edges it passes
      const across = w.axis === 'x';
      const from = Math.min(across ? p.y0 : p.x0, w.gap - w.gapHalf - 8) - K;
      const to = Math.max(across ? p.y1 : p.x1, w.gap + w.gapHalf + 8) + K;
      if (across) g.box(w.pos - 6 - K, from, w.pos + 6 + K, to);
      else g.box(from, w.pos - 6 - K, to, w.pos + 6 + K);
      g.spot(across ? p.x0 - 2 : w.gap, across ? w.gap : p.y0 - 2, 3 + K);
      g.spot(across ? p.x1 + 2 : w.gap, across ? w.gap : p.y1 + 2, 3 + K);
    }
  for (const b of st.beams) g.line(b.x, b.y, b.x + b.dirX * b.length, b.y + b.dirY * b.length, 2 + K);
  if (st.rings) for (const r of st.rings) g.ring(r.x, r.y, r.r, r.halfWidth + K);
  const b = st.boss;
  if (!b) return;
  if (bossBox) g.box(b.x + bossBox[0] - K, b.y + bossBox[1] - K, b.x + bossBox[2] + K, b.y + bossBox[3] + K);
  const a = b.attack;
  if (a) {
    for (const [x, y] of a.points) g.spot(x, y, 12 + K);
    if (a.pattern === 'beam' || a.pattern === 'pendulum') g.line(b.x, b.y, b.x + a.dirX * 440, b.y + a.dirY * 440, 1 + K);
    else if (a.pattern === 'lash') g.line(b.x, b.y, b.x + a.dirX * 140, b.y + a.dirY * 140, 1 + K);
    else if (a.pattern === 'knell' || a.pattern === 'peal' || a.pattern === 'echo') g.spot(b.x, b.y, 23 + K);
    else if (a.pattern === 'soulfire') g.spot(b.x, b.y - 15, 20 + K);
    else if (a.pattern === 'hedge') g.box(b.x - 28 - K, b.y + 38 - K, b.x + 28 + K, b.y + 47 + K);
  }
  if (b.pending) for (const e of b.pending) if ('x' in e) g.spot(e.x, e.y, 12 + K);
  const c = st.chain;
  if (c) {
    if (!c.bound) g.spot(c.x, c.y, c.r + K);
    g.line(b.x, b.y, c.bound ? st.hero.x : c.x, c.bound ? st.hero.y : c.y, 4 + K);
  }
}
