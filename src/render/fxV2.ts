/**
 * FX_V2: effects and atmosphere of the 0.11.0 look (render-only, docs/ASSETS_SPEC.md "Effects v2"). DARK: while the
 * constant is false a production run creates none of the new objects and draws exactly the old look
 * (tests/fx_v2_look.test.ts, tests-e2e/fx_compare.cjs), and the whole layer is dead code in the bundle. The cut-over is
 * this one line. The dev preview turns it on with `?fx=2` (src/web/devPreview.ts).
 */
export const FX_V2: boolean = false;

/** Can the layer exist in this build at all? (dev server and smoke-test builds: behind ?fx=2.) */
export const FX_BUILD = FX_V2 || import.meta.env.DEV || import.meta.env.VITE_SMOKE === '1';

/**
 * This file is the pure half (no Phaser): which effect runs in which form, the particle pool, the keep-out grid round
 * the threats, the near-miss rule. src/render/fxView.ts draws. Nothing here writes sim state or uses the sim's PRNG.
 *
 * READABILITY IS STRUCTURAL:
 * 1. every world effect is drawn at a depth below the ground telegraphs (FX_DEPTH < 3), i.e. under every threat,
 *    telegraph, prop, the hero and the edge markers: it can never cover one of their pixels;
 * 2. the only things above that are the pickup with its glow and cues (harmless; a threat near them is drawn over
 *    them) and the boss moves' cues; both, like every bright particle and ring, are masked by the keep-out grid: no
 *    bright effect pixel is drawn within KEEP_OUT px of a threat's sprite;
 * 3. the glow of a threat is the dark shade of its own colour (violet_dark / blood_dark);
 * 4. red means "unparryable": no effect is red (nor crimson, blood or ember red) but the glow under a blade. FX_COL has no
 *    red at all (tests/fx_v2_polish.test.ts scans the boss fights);
 * 5. the ground runes belong to the rune bursts: no effect is centred on a rune stone (a circle there would read as a
 *    telegraph). A pickup lying on one keeps only its glow; the shockwave of a parry is round the hero, wherever he stands.
 */
import type { SimParams } from '../sim/params';
import type { Projectile, SimState } from '../sim/state';

// ------------------------------------------------------------------ the controls

export type FxMode = 'full' | 'quiet' | 'off';
/** The three existing controls: EFFECTS LOW (the setting or the automatic drop), REDUCED FLASHES, prefers-reduced-motion. */
export interface FxControls {
  low: boolean;
  flashes: boolean;
  motion: boolean;
}

/**
 * What each control does to each effect: its quiet form or off (never `full`: no effect ignores a control). With more
 * than one control on, the quietest form wins. Quiet = still or dimmer: no flicker, no pulse, no travel, fewer pieces.
 */
export const FX_RULES = {
  /** Glow under projectiles, the hero, the pickup. Quiet: no flicker, no pulse. */
  glow: { low: 'off', flashes: 'quiet', motion: 'quiet' },
  /** Dark pulse of the arena edge (near miss, boss telegraph). Quiet: half as deep. */
  edge: { low: 'off', flashes: 'off', motion: 'quiet' },
  /** The two ground fog layers. Quiet: they do not drift. */
  fog: { low: 'off', flashes: 'quiet', motion: 'quiet' },
  /** Cracks and bone dust (still pictures; the quiet form is the same picture). */
  ground: { low: 'off', flashes: 'quiet', motion: 'quiet' },
  /** The pickup drawn above props with its glow. Quiet: a steady glow (never off: it is what makes it findable). */
  pickup: { low: 'quiet', flashes: 'quiet', motion: 'quiet' },
  /** The pickup's appear cue and take burst. Quiet: a few motes, no ring. */
  pickupCue: { low: 'off', flashes: 'quiet', motion: 'off' },
  /** Parry shockwave and sparks. Quiet: a few sparks, no ring. */
  parry: { low: 'off', flashes: 'quiet', motion: 'off' },
  /** The flash of a shield parry (`knight_bash`; the shield and its band are information and no effect: knightShield.ts). */
  bash: { low: 'off', flashes: 'off', motion: 'quiet' },
  /** The Knight's dash: afterimages and a streak (never the Wisp's: hers is the game's own). Quiet: one afterimage, no streak. */
  dash: { low: 'off', flashes: 'quiet', motion: 'off' },
  /** The hero's death: embers. Quiet: a few. */
  death: { low: 'off', flashes: 'quiet', motion: 'off' },
  /** Boss intro and boss death flourishes. Quiet: a few motes, no rings. */
  boss: { low: 'off', flashes: 'quiet', motion: 'off' },
  /** The pulse of the HUD score when a popup had no free place. */
  score: { low: 'off', flashes: 'off', motion: 'off' },
  /** Cues of the new boss moves (blocks FEATURES.bosses / bossMoves). Quiet: the still picture, no particles, no pulse. */
  cue: { low: 'quiet', flashes: 'quiet', motion: 'quiet' },
  /** Floating embers and motes. Quiet: half as many. */
  motes: { low: 'off', flashes: 'quiet', motion: 'off' },
  /** Pools of light under the lamps. Quiet: steady. */
  light: { low: 'off', flashes: 'quiet', motion: 'quiet' },
  // the boss scene (src/render/bossScene.ts)
  /** The lamps die and return, the dusk. Quiet: one slow fade, all lamps together, no flare. */
  lamps: { low: 'off', flashes: 'quiet', motion: 'quiet' },
  /** Birds, sway, the mist at the edges, extra motes. Quiet: only fades (the crows, the mist), nothing flies or sways. */
  clearing: { low: 'off', flashes: 'quiet', motion: 'quiet' },
  /** What each boss does to the clearing. Quiet: a still picture that fades in and out. */
  signature: { low: 'off', flashes: 'quiet', motion: 'quiet' },
} as const satisfies Record<string, { low: FxMode; flashes: FxMode; motion: FxMode }>;
export type FxEffect = keyof typeof FX_RULES;
export type FxModes = Readonly<Record<FxEffect, FxMode>>;

const RANK: Record<FxMode, number> = { full: 0, quiet: 1, off: 2 };

/** All eight combinations of the controls, computed once (no allocation per frame). */
const MODES: FxModes[] = /* @__PURE__ */ Array.from({ length: 8 }, (_, bits) => {
  const out = {} as Record<FxEffect, FxMode>;
  for (const k of Object.keys(FX_RULES) as FxEffect[]) {
    let m: FxMode = 'full';
    for (const [bit, key] of [[1, 'low'], [2, 'flashes'], [4, 'motion']] as const) {
      const r = FX_RULES[k][key];
      if (bits & bit && RANK[r] > RANK[m]) m = r;
    }
    out[k] = m;
  }
  return out;
});
export const fxModes = (c: FxControls): FxModes => MODES[(c.low ? 1 : 0) | (c.flashes ? 2 : 0) | (c.motion ? 4 : 0)]!;

// ------------------------------------------------------------------ numbers

/** Draw order of the layer: all below the ground telegraphs (GameScene D_GROUND_TELE = 3). */
export const FX_DEPTH = { detail: 2, light: 2.1, fog: 2.2, edge: 2.4, hero: 2.5, glow: 2.6, ghost: 2.7, parts: 2.8, shield: 2.95 } as const;
/** The pickup, raised above every y-sorted prop; a threat or the hero near it is raised above it in turn. */
export const PICKUP_DEPTH = 997;

/** Palette colours the layer draws in code (tools/nglib/palette.py). No red and no ember orange: red is the unparryable threats' alone. */
export const FX_COL = {
  bg0: 0x0b0d12, stone: 0x3a4558, bone: 0xd9d2c0, amber: 0xffb347, gold: 0xffd86b, teal: 0x4fd1c5,
  moon: 0x7f93b8, dry: 0x5e4b34, earth: 0x2b221d, violet: 0x9b6bff, violetDark: 0x3d2a78,
} as const;

export const FX = {
  /** Particles alive at once, and how many of them the atmosphere may hold. */
  particles: 96,
  motes: 24,
  /** Glow sprites under projectiles (the pool; further projectiles just have none). */
  glows: 64,
  /** No second glow within this distance (px, per axis) of one that is drawn: two of them then share no pixel. */
  glowGap: 18,
  rings: 12,
  /** Free space kept round every threat by the bright effects (px beyond its sprite). */
  keepOut: 4,
  /** A projectile gets its glow once its own fade-in (120 ms) is over. */
  glowDelayTicks: 8,
  /** A pickup closer than this to a rune stone has no cue: only its sprite and its glow show it (px). */
  runeClear: 12,
  edge: { depthPx: 14, ticks: 26, nearMiss: 0.3, telegraph: 0.22, cooldown: 45 },
  /** A lethal projectile that passed with less than this gap (px) between the edges is a near miss. */
  nearMissPx: 7,
  fog: { alpha: 0.5, laneClear: 26, laneFull: 56 },
} as const;

// ------------------------------------------------------------------ dice

/** The layer's own dice (never the sim's PRNG, never Math.random: the review pictures are reproducible). */
export class FxDice {
  private s = 0x2f6e2b1;
  seed(n: number): void {
    this.s = (n ^ 0x2f6e2b1) >>> 0;
  }
  /** [0, 1) */
  next(): number {
    this.s = (Math.imul(this.s, 1664525) + 1013904223) >>> 0;
    return this.s / 4294967296;
  }
  /** [a, b) */
  span(a: number, b: number): number {
    return a + (b - a) * this.next();
  }
}

// ------------------------------------------------------------------ particles

/** Particle flags. */
export const P_MOTE = 1; // belongs to the atmosphere's share
export const P_TOP = 2; // drawn at the pickup's depth (the pickup's cues only)
export const P_FALL = 4; // dirt: pulled down
export const P_FADE = 8; // flickers out (skips every other tick) in its last third
export const P_AIR = 16; // keeps its speed like a mote, outside the atmosphere's share (the boss scene's few extra ones)

/** A fixed pool (typed arrays: no allocation after the start). A full pool drops the new particle. */
export class Particles {
  readonly x = new Float32Array(FX.particles);
  readonly y = new Float32Array(FX.particles);
  readonly vx = new Float32Array(FX.particles);
  readonly vy = new Float32Array(FX.particles);
  readonly life = new Int16Array(FX.particles);
  readonly max = new Int16Array(FX.particles);
  readonly col = new Int32Array(FX.particles);
  readonly size = new Uint8Array(FX.particles);
  readonly flags = new Uint8Array(FX.particles);
  count = 0;
  motes = 0;

  clear(): void {
    this.life.fill(0);
    this.count = this.motes = 0;
  }

  add(x: number, y: number, vx: number, vy: number, life: number, col: number, size = 1, flags = 0): boolean {
    if (this.count >= FX.particles) return false;
    if (flags & P_MOTE && this.motes >= FX.motes) return false;
    for (let i = 0; i < FX.particles; i++) {
      if (this.life[i]! > 0) continue;
      this.x[i] = x;
      this.y[i] = y;
      this.vx[i] = vx;
      this.vy[i] = vy;
      this.life[i] = this.max[i] = Math.max(1, Math.round(life));
      this.col[i] = col;
      this.size[i] = size;
      this.flags[i] = flags;
      this.count++;
      if (flags & P_MOTE) this.motes++;
      return true;
    }
    return false;
  }

  /** One tick (1/60 s). */
  step(): void {
    if (this.count === 0) return;
    for (let i = 0; i < FX.particles; i++) {
      if (this.life[i]! <= 0) continue;
      this.x[i] = this.x[i]! + this.vx[i]!;
      this.y[i] = this.y[i]! + this.vy[i]!;
      const f = this.flags[i]!;
      if (f & P_FALL) this.vy[i] = this.vy[i]! + 0.06;
      else if (!(f & (P_MOTE | P_AIR))) {
        this.vx[i] = this.vx[i]! * 0.94;
        this.vy[i] = this.vy[i]! * 0.94;
      }
      if (--this.life[i]! <= 0) {
        this.count--;
        if (f & P_MOTE) this.motes--;
      }
    }
  }

  /** Is particle `i` drawn on this tick? */
  shown(i: number): boolean {
    const l = this.life[i]!;
    return l > 0 && !(this.flags[i]! & P_FADE && l * 3 < this.max[i]! && l & 1);
  }
}

// ------------------------------------------------------------------ the keep-out grid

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

/** Which glow a projectile has: [red, frame of the violet glow (by size)]. */
export const glowFrame = (kind: Projectile['kind']): number => (kind === 'wraith' ? 2 : spriteHalf(kind) >= 5 ? 1 : 0);

/**
 * Mark every threat and every telegraph of the current state: projectiles, runes, casters, sigils, knots, walls, beams,
 * the Toller's rings and chain, and the boss with its wind-up cues. `bodies` = false: only what lies on the ground or is
 * drawn as a line (no projectiles, no casters).
 */
export function stampThreats(g: KeepOut, st: SimState, p: SimParams, bossBox: readonly [number, number, number, number] | null, bodies = true): void {
  const K = FX.keepOut;
  g.clear();
  if (bodies) for (const pr of st.projectiles) g.spot(Math.round(pr.x), Math.round(pr.y), spriteHalf(pr.kind) + K);
  for (const t of st.telegraphs) g.spot(t.x, t.y, 6 + K);
  if (bodies) for (const c of st.casters) g.box(c.x - 10 - K, c.y - 22 - K, c.x + 10 + K, c.y + 5 + K);
  for (const s of st.sigils) g.spot(s.x, s.y, 16 + K);
  if (st.knots) for (const k of st.knots) g.spot(k.x, k.y, 6 + K);
  if (st.walls)
    for (const w of st.walls)
      if (w.axis === 'x') g.box(w.pos - 6 - K, p.y0, w.pos + 6 + K, p.y1);
      else g.box(p.x0, w.pos - 6 - K, p.x1, w.pos + 6 + K);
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

// ------------------------------------------------------------------ small rules

/** Fog: 0 inside the hero's lane, rising to 1 far from it. A bank is never drawn across the hero. */
export function fogLane(bankY: number, heroY: number): number {
  const d = Math.abs(bankY - heroY);
  const { laneClear, laneFull } = FX.fog;
  return d <= laneClear ? 0 : Math.min(1, (d - laneClear) / (laneFull - laneClear));
}

/**
 * Did a projectile just pass the hero closely? True on the ticks right after its closest approach (receding, the gap
 * between the edges under nearMissPx). Young ones (a split's pieces, a burst next to him) do not count.
 */
export function nearMiss(st: SimState, p: SimParams): boolean {
  const h = st.hero;
  for (const pr of st.projectiles) {
    if (st.tick - pr.born < 20 || pr.expires >= 0 && st.tick >= pr.expires) continue;
    const dx = pr.x - h.x;
    const dy = pr.y - h.y;
    const reach = pr.radius + p.heroRadius + FX.nearMissPx;
    if (dx * dx + dy * dy < reach * reach && dx * pr.vx + dy * pr.vy > 0) return true;
  }
  return false;
}

/** A dark / bright edge pulse: rises in the first quarter, then falls (0..1) by its age in ticks. */
export function pulseShape(age: number, ticks: number): number {
  if (age < 0 || age >= ticks) return 0;
  const k = age / ticks;
  return k < 0.25 ? k * 4 : 1 - (k - 0.25) / 0.75;
}
