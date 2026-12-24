/**
 * Shared by the hero visuals that are drawn pixel by pixel on the floor: the golden shield of an arc hero
 * (src/render/knightShieldView.ts), the Monk's palm (palmView.ts) and the Mage's ward (wardView.ts). A pixel list without
 * garbage, the phases of a parry, the ticks at the ends of a zone, and FloorInk, which draws a list and lets it go dark
 * round a threat.
 */
import type Phaser from 'phaser';
import type { SimParams } from '../sim/params';
import { parryActiveTicks, parryCooldownLeft } from '../sim/sim';
import type { BossKind, SimState } from '../sim/state';
import { bossLook, useNewBossArt, type BossLook } from './bossArt';
import { casterCircles, KEEP_OUT, KeepOut, spriteHalf, stampThreats } from './keepOut';
import type { ArcGeom } from './knightArc';

// ---------------------------------------------------------------- when

/** A parry as drawn: `pulse` exactly while the sim's own `isParryActive` holds, then `collapse` for some ticks, else `idle`. */
export type ParryPhase = 'idle' | 'pulse' | 'collapse';
const parryAge = (st: SimState): number => st.tick - st.hero.parryStart;

export function parryPhase(st: SimState, p: SimParams, collapseTicks: number): ParryPhase {
  const over = parryAge(st) - parryActiveTicks(st, p);
  // (a pulse that only cracked a shell is ready again before the collapse is over: ready = at rest, at once)
  return over < 0 ? 'pulse' : over < collapseTicks && parryCooldownLeft(st, p) > 0 ? 'collapse' : 'idle';
}
/** How far the collapse is: 0 < k < 1. */
export const collapseShare = (st: SimState, p: SimParams, collapseTicks: number): number => (parryAge(st) - parryActiveTicks(st, p) + 1) / (collapseTicks + 1);

// ---------------------------------------------------------------- pixels

/** A fixed list of pixels (no garbage per frame); over its cap a pixel is simply missing. */
export class PixelBuf {
  static readonly CAP = 4096;
  readonly x = new Int16Array(PixelBuf.CAP);
  readonly y = new Int16Array(PixelBuf.CAP);
  readonly col = new Uint8Array(PixelBuf.CAP);
  readonly a = new Float32Array(PixelBuf.CAP);
  n = 0;
  add(x: number, y: number, col: number, a: number): void {
    if (this.n >= PixelBuf.CAP) return;
    this.x[this.n] = x;
    this.y[this.n] = y;
    this.col[this.n] = col;
    this.a[this.n++] = a;
  }
}

/** A tick at one end of a zone (`a` = g.start or g.end): 1 px wide, `len` px long, from the zone's edge inwards. */
export function endTick(out: PixelBuf, g: ArcGeom, a: number, len: number, col: number, alpha: number): void {
  let lx = NaN;
  let ly = NaN;
  for (let i = 0; i < len; i++) {
    const x = Math.floor(g.cx + Math.cos(a) * (g.r - 0.5 - i));
    const y = Math.floor(g.cy + Math.sin(a) * (g.r - 0.5 - i));
    if (x !== lx || y !== ly) out.add(x, y, col, alpha);
    lx = x;
    ly = y;
  }
}

/** Threats near a picture that are looked at one by one (more than there can ever be round it), and how near (px, either way). */
const NEAR = 128;
const NEAR_PX = 72;

/**
 * Draws a pixel list on ONE Graphics as whole-pixel runs. Where a threat, a telegraph or the pickup is in front of a
 * pixel it takes its dark colour, so gold or white never lies against violet or red (all of this is below them on the
 * floor); a dark colour below 0 leaves the pixel out there.
 */
export class FloorInk {
  readonly buf = new PixelBuf();
  /** Hazards on the ground (sigils, runes, beams...) in the coarse grid; projectiles and the pickup one by one. */
  private readonly ground = new KeepOut();
  private readonly nx = new Float32Array(NEAR);
  private readonly ny = new Float32Array(NEAR);
  private readonly nr = new Float32Array(NEAR);
  private near = 0;
  /** The two places of the picture. */
  private x = 0;
  private y = 0;
  private x2 = 0;
  private y2 = 0;
  /** The body of the boss met last (looked up once: no garbage). */
  private boss: BossKind | null = null;
  private body: BossLook['box'] | null = null;

  /**
   * `colors` / `dark`: the two colours of each colour index; `halo`: how far round a threat's sprite it is dark (px).
   * `figures`: also round the casters and a boss with an attack on its way, for a picture so bright that their glow needs it
   * (the white hand). 'all': round their whole bodies, always, for a picture that is not below them on the floor (a dash).
   */
  constructor(private readonly g: Phaser.GameObjects.Graphics, private readonly colors: readonly number[], private readonly dark: readonly number[], private readonly halo: number, private readonly figures: boolean | 'all' = false) {}

  /** What may be in front of a picture round (x, y), one part of which may lie round (x2, y2), now. */
  stamp(st: SimState, p: SimParams, x: number, y: number, x2 = x, y2 = y): void {
    this.near = 0;
    this.x = x;
    this.y = y;
    this.x2 = x2;
    this.y2 = y2;
    for (const o of st.projectiles) this.add(o.x, o.y, spriteHalf(o.kind));
    if (st.pickup) this.add(st.pickup.x, st.pickup.y, 7);
    const all = this.figures === 'all';
    const b = this.figures && (all || st.boss?.attack) ? st.boss : null;
    if (b && b.kind !== this.boss) this.body = bossLook((this.boss = b.kind), useNewBossArt(p)).box;
    stampThreats(this.ground, st, p, b && this.body, false);
    if (!this.figures) return;
    for (const c of st.casters) {
      casterCircles(c, st.tick, this.add);
      if (all) this.ground.box(c.x - 10 - KEEP_OUT, c.y - 22 - KEEP_OUT, c.x + 10 + KEEP_OUT, c.y + 5 + KEEP_OUT);
    }
  }

  /** Dark round something `r` px big at (x, y), if it is near the picture. */
  private readonly add = (x: number, y: number, r: number): void => {
    const near = Math.max(Math.abs(x - this.x), Math.abs(y - this.y)) <= NEAR_PX || Math.max(Math.abs(x - this.x2), Math.abs(y - this.y2)) <= NEAR_PX;
    if (near) this.mark(x, y, r + this.halo);
  };

  /** Dark within `r` px of (x, y) in this picture too (after `stamp`). */
  mark(x: number, y: number, r: number): void {
    if (this.near >= NEAR) return;
    this.nx[this.near] = Math.round(x);
    this.ny[this.near] = Math.round(y);
    this.nr[this.near++] = r * r;
  }

  private threatened(x: number, y: number): boolean {
    for (let i = 0; i < this.near; i++) {
      const dx = x + 0.5 - this.nx[i]!;
      const dy = y + 0.5 - this.ny[i]!;
      if (dx * dx + dy * dy <= this.nr[i]!) return true;
    }
    return this.ground.hit(x, y);
  }

  /** The pixels of the list as whole-pixel runs (equal neighbours in a row become one rectangle). */
  flush(): void {
    const { g, buf } = this;
    g.clear();
    let col = -1;
    let a = -1;
    let x0 = 0;
    let y0 = 0;
    let w = 0;
    for (let i = 0; i < buf.n; i++) {
      const x = buf.x[i]!;
      const y = buf.y[i]!;
      const c = (this.threatened(x, y) ? this.dark : this.colors)[buf.col[i]!]!;
      if (c < 0) continue;
      const alpha = buf.a[i]!;
      const same = c === col && alpha === a;
      if (w > 0 && same && y === y0 && x === x0 + w) {
        w++;
        continue;
      }
      if (w > 0) g.fillRect(x0, y0, w, 1);
      if (!same) g.fillStyle((col = c), (a = alpha));
      x0 = x;
      y0 = y;
      w = 1;
    }
    if (w > 0) g.fillRect(x0, y0, w, 1);
  }
}

/** Places where shots died that are remembered at once (a pulse destroys at most eight; the knots and rings it cuts come on top). */
const DEATHS = 16;

/** Where shots died lately (a ring, no garbage): a gold spark burns there (parry_spark: 16 ticks), which no picture may hide. */
export class SparkSpots {
  private readonly at = new Float64Array(DEATHS * 3).fill(-1e9);
  private next = 0;

  clear(): void {
    this.at.fill(-1e9);
  }
  add(x: number, y: number, tick: number): void {
    const i = this.next * 3;
    this.at[i] = x;
    this.at[i + 1] = y;
    this.at[i + 2] = tick;
    this.next = (this.next + 1) % DEATHS;
  }
  /** Keeps `ink` clear of them for `ticks`: a radius that goes from `from` to `to`. */
  mark(ink: FloorInk, tick: number, ticks: number, from: number, to: number): void {
    for (let i = 0; i < DEATHS * 3; i += 3) {
      const k = (tick - this.at[i + 2]!) / ticks;
      if (k >= 0 && k < 1) ink.mark(this.at[i]!, this.at[i + 1]!, from + (to - from) * k);
    }
  }
}

/** [x0, y0, x1, y1, base] of a picture on the floor: every prop over it is in front of it (base -1). */
export type FloorBox = [number, number, number, number, number];

/** The box of the pixels `from` .. `to` of a list, written into `b`. */
export function pixelBox(b: FloorBox, buf: PixelBuf, from: number, to: number): FloorBox {
  for (let i = from; i < to; i++) {
    b[0] = Math.min(b[0], buf.x[i]!);
    b[1] = Math.min(b[1], buf.y[i]!);
    b[2] = Math.max(b[2], buf.x[i]! + 1);
    b[3] = Math.max(b[3], buf.y[i]! + 1);
  }
  return b;
}
