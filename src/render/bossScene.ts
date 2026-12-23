/**
 * THE ARENA REACTS TO A BOSS (stage U5d, part of the FX_V2 layer: dark, render-only; docs/ASSETS_SPEC.md "Boss scene").
 * One scene in four moments, `none -> dread -> fight -> relief -> none`:
 *   A. the lamps die, a dusk falls on the floor; when the boss is dead they return one after another;
 *   B. the clearing comes alive (birds leave, the far trees sway, mist gathers at the edges), then calms;
 *   C. every boss has a signature of its own.
 *
 * This file is the pure half (no Phaser, no PRNG): the state machine and every place, path and frame as a function of it.
 * src/render/bossSceneView.ts draws. Two rules shape the numbers:
 *  - the scene carries mood, never information: nothing here reads an attack, and everything that happens in `dread` is
 *    over BEFORE introEnd (the first wind-up may start on that very tick); in `fight` the picture only holds;
 *  - no red, no violet; teal only for the Lich King's flames.
 */
import { ticks, type SimParams } from '../sim/params';
import type { BossKind, SimState } from '../sim/state';

export type ScenePhase = 'none' | 'dread' | 'fight' | 'relief';

export const SCENE = {
  /** What is left of a lamp's pool during the fight. */
  lampLow: 0.15,
  /** The dusk: how much darker the floor and the forest get (nothing that stands or moves on them, nor the hero's light). */
  dusk: 0.22,
  /** Sway and mist in the fight, as a share of their peak in the dread. */
  hold: 0.55,
  /** Alpha of the mist at the edges, of the Lich's cold mist, of the lamp's flare, and the lift of the two outer rows of fog, at their peak. */
  mist: 0.4,
  cold: 0.26,
  flare: 0.6,
  fogLift: 1.25,
  /** Sway of the far tree lines (px) and its period (ticks). */
  swayPx: 2,
  swayTicks: 260,
  /** The Thorn Mother: how far the far trees at the edge of the screen lean in (px). */
  leanPx: 3,
  /** The small echo of the signature: the last ticks of the intro, and the first after the boss fell. */
  echoTicks: 32,
  /** A scene that is cut short (the hero died) fades out in this many ticks of the layer's clock. */
  outTicks: 40,
  /** The fog moves away from a bell stroke: this far (px), this fast (px per tick), for this long at each place. */
  pushPx: 7,
  pushSpeed: 2.2,
  pushTicks: 46,
  /** The most a lamp changes per tick with reduced flashes or motion. */
  slow: 0.025,
  /** An eye or a ripple that makes room for a threat: it fades out this fast, stays away this long and fades in again (ticks). */
  yieldOut: 8,
  yieldRest: 30,
  yieldIn: 30,
} as const;

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
/** Smooth 0..1. */
export const ease = (v: number): number => {
  const q = clamp01(v);
  return q * q * (3 - 2 * q);
};
/** 0 -> 1 -> 0 over 0..1. */
export const bump = (v: number): number => (v <= 0 || v >= 1 ? 0 : Math.sin(Math.PI * v));

// ------------------------------------------------------------------ the state machine

/** Where the sim is in the scene (`k`: progress through the phase, 0..1). Writes into `out`: no allocation per tick. */
export function scenePhase(st: SimState, p: SimParams, out: { phase: ScenePhase; k: number }): void {
  const b = st.boss;
  const t = st.tick;
  out.phase = 'none';
  out.k = 0;
  if (!st.alive) return; // the run is over: so is the scene
  if (b && b.deathTick < 0) {
    const intro = t < b.introEnd;
    out.phase = intro ? 'dread' : 'fight';
    out.k = clamp01(intro ? (t - b.start) / Math.max(1, b.introEnd - b.start) : 1 - b.remaining / Math.max(1, b.segments));
  } else if (b || st.breakUntil > t) {
    // the sim's own pause after a boss (breakUntil) is the length of the relief; it outlives the body
    out.phase = 'relief';
    out.k = clamp01(1 - (st.breakUntil - t) / ticks(p.bosses.breakSeconds));
  }
}

/** Progress (0..1) of lamp `i` of `n` through its going out (dread) or its return (relief). `still`: all of them together. */
export function lampTurn(phase: 'dread' | 'relief', k: number, i: number, n: number, still: boolean): number {
  if (still) return clamp01(k / 0.96); // one slow, even fade
  if (phase === 'dread') return ease((k - 0.04 - (0.4 * i) / Math.max(1, n)) / 0.5);
  const each = 0.9 / Math.max(1, n);
  return ease((k - 0.06 - each * i) / each);
}

/** The fixed order of the lamps: from left to right (then from top to bottom). */
export const lampOrder = (at: readonly { readonly x: number; readonly y: number }[]): number[] => at.map((_, i) => i).sort((a, b) => at[a]!.x - at[b]!.x || at[a]!.y - at[b]!.y);

const LAMPS_MAX = 8;
/** A stroke needs up to 230 ticks to pass the farthest bank of fog, and a peal strikes every 30. */
const STROKES = 10;

/**
 * The scene of one run. `step` once per sim tick (and per tick of the layer's clock after a death: the sim stands still
 * then). Every level starts a phase from where the last one left it, so a boss that dies in its intro, a new boss in the
 * relief or a run that ends in the fight never makes a lamp jump.
 */
export class BossScene {
  phase: ScenePhase = 'none';
  /** Progress through the phase, and its age in ticks. */
  k = 0;
  age = 0;
  kind: BossKind = 'eye';
  /** The spot where the boss came (dread) and where it is now. */
  x0 = 0;
  y0 = 0;
  x = 0;
  y = 0;
  /** 1 = a lamp is as always. */
  readonly lamps = new Float32Array(LAMPS_MAX).fill(1);
  /** 0..1: the dusk, the stir of the clearing, how far the signature has grown. */
  gloom = 0;
  stir = 0;
  sign = 0;
  /** Progress through the current echo of the signature, or -1. */
  echo = -1;
  /** The layer's clock, and the last bell strokes on it (when, and where the bell was). */
  now = 0;
  private readonly strokes = new Float64Array(STROKES).fill(-1e6);
  private readonly strokeX = new Float64Array(STROKES);
  private strokeNext = 0;
  /** Which birds are away, and when they left (the layer's clock). */
  readonly away = new Uint8Array(4);
  private readonly left = new Float64Array(4);
  private readonly from = { lamps: new Float32Array(LAMPS_MAX), gloom: 0, stir: 0, sign: 0 };
  private readonly at = { phase: 'none' as ScenePhase, k: 0 };
  private start = -1;
  /** The levels run from `from` at progress `k0` of the phase (0, or where a control was switched) to its end. */
  private k0 = 0;
  private still = false;

  constructor(readonly lampCount: number) {}

  reset(): void {
    this.phase = 'none';
    this.k = this.age = this.gloom = this.stir = this.sign = this.now = this.k0 = 0;
    this.echo = this.start = -1;
    this.lamps.fill(1);
    this.strokes.fill(-1e6);
    this.away.fill(0);
  }

  /** Is anything of the scene still to be seen? */
  get active(): boolean {
    if (this.phase !== 'none' || this.gloom > 0 || this.stir > 0 || this.sign > 0) return true;
    for (let i = 0; i < this.lampCount; i++) if (this.lamps[i]! < 1) return true;
    return false;
  }

  /** A bell stroke at the boss: the fog will move away from it once. */
  stroke(): void {
    const i = this.strokeNext++ % STROKES;
    this.strokes[i] = this.now;
    this.strokeX[i] = this.x;
  }

  /** The levels go on from where they are now. */
  private rebase(k: number): void {
    const F = this.from;
    F.lamps.set(this.lamps);
    F.gloom = this.gloom;
    F.stir = this.stir;
    F.sign = this.sign;
    this.k0 = Math.min(k, 0.999);
  }

  /** The layer is switched off (EFFECTS LOW): nothing is lit or dimmed, so that it comes up from there when it is back. */
  blank(): void {
    this.lamps.fill(1);
    this.gloom = this.stir = this.sign = 0;
    this.rebase(this.k);
  }

  step(st: SimState, p: SimParams, still: boolean): void {
    const at = this.at;
    const F = this.from;
    const b = st.boss;
    const n = this.lampCount;
    this.now++;
    scenePhase(st, p, at);
    this.age++;
    if (at.phase !== this.phase || (b && b.start !== this.start && at.phase !== 'none')) {
      this.phase = at.phase;
      this.age = 0;
      this.rebase(0);
      if (b) this.start = b.start;
      if (b && at.phase !== 'relief') {
        if (b.kind !== this.kind) F.sign = this.sign = 0; // (another boss's signature does not grow on from the last one's)
        this.kind = b.kind;
        this.x0 = b.x;
        this.y0 = b.y;
      }
    }
    if (still !== this.still) this.rebase(at.k);
    this.still = still;
    if (b) {
      this.x = b.x;
      this.y = b.y;
    }
    this.k = at.k;
    const k = this.kk;
    this.echo = -1;
    this.flock();
    const out = 1 / SCENE.outTicks;
    switch (this.phase) {
      case 'dread': {
        for (let i = 0; i < n; i++) this.lampTo(i, F.lamps[i]! + (SCENE.lampLow - F.lamps[i]!) * lampTurn('dread', k, i, n, still), still);
        this.gloom = F.gloom + (1 - F.gloom) * ease(k / 0.95);
        this.stir = k < 0.6 ? F.stir + (1 - F.stir) * ease(k / 0.6) : 1 + (SCENE.hold - 1) * ease((k - 0.6) / 0.36);
        this.sign = F.sign + (1 - F.sign) * ease(k / 0.8);
        const left = b ? b.introEnd - st.tick : 0;
        if (left <= SCENE.echoTicks) this.echo = 1 - left / SCENE.echoTicks;
        break;
      }
      case 'fight':
        // it holds; (only a scene that was not there yet, e.g. a control switched back on, comes up)
        for (let i = 0; i < n; i++) this.lamps[i] = Math.max(SCENE.lampLow, this.lamps[i]! - out);
        this.gloom = Math.min(1, this.gloom + out);
        this.stir = this.stir > SCENE.hold ? Math.max(SCENE.hold, this.stir - out) : Math.min(SCENE.hold, this.stir + out);
        this.sign = Math.min(1, this.sign + out);
        break;
      case 'relief':
        for (let i = 0; i < n; i++) this.lampTo(i, F.lamps[i]! + (1 - F.lamps[i]!) * lampTurn('relief', k, i, n, still), still);
        this.gloom = F.gloom * (1 - ease(k / 0.96));
        this.stir = F.stir * (1 - ease(k / 0.9));
        this.sign = F.sign * (1 - ease((k - 0.12) / 0.7));
        if (this.age < SCENE.echoTicks) this.echo = this.age / SCENE.echoTicks;
        break;
      default:
        for (let i = 0; i < n; i++) this.lamps[i] = Math.min(1, this.lamps[i]! + out);
        this.gloom = Math.max(0, this.gloom - out);
        this.stir = Math.max(0, this.stir - out);
        this.sign = Math.max(0, this.sign - out);
    }
  }

  /** Progress from `k0` to the end of the phase. */
  private get kk(): number {
    return this.k0 > 0 ? clamp01((this.k - this.k0) / (1 - this.k0)) : this.k;
  }

  private lampTo(i: number, v: number, still: boolean): void {
    const l = this.lamps[i]!;
    this.lamps[i] = still ? Math.max(l - SCENE.slow, Math.min(l + SCENE.slow, v)) : v;
  }

  private flock(): void {
    // (a run that ended: they stay away until the rest has faded)
    if (this.phase === 'none') return void (this.active || this.away.fill(0));
    for (let i = 0; i < BIRDS.length; i++) {
      if (this.phase === 'relief') {
        if (this.age >= BIRD_HOME + i * 8) this.away[i] = 0;
      } else if (!this.away[i] && this.age >= BIRDS[i]![4]) {
        this.away[i] = 1;
        this.left[i] = this.now;
      }
    }
  }

  /**
   * Where bird `i` is on its way: 0 = at home, 1 = far away; -1 = there is none in the air (at home, or gone). They leave
   * in the dread and come back in the relief.
   */
  birdTrip(i: number): number {
    if (!this.away[i]) return -1;
    const u = this.phase === 'relief' ? (BIRD_HOME + i * 8 - this.age) / BIRD_TICKS : (this.now - this.left[i]!) / BIRD_TICKS;
    return u >= 0 && u < 1 ? u : -1;
  }

  /** The flare of lamp `i` while it returns (0..1; 0 outside the relief, and for a lamp that was never out). */
  flare(i: number): number {
    return this.phase === 'relief' ? bump(lampTurn('relief', this.kk, i, this.lampCount, false)) * clamp01(2 * (1 - this.from.lamps[i]!)) : 0;
  }

  /** How far the fog at `x` is pushed aside by the bell strokes (px, away from the bell; each stroke passes once). */
  push(x: number): number {
    let s = 0;
    for (let i = 0; i < STROKES; i++) {
      const d = x - this.strokeX[i]!; // (the bell may move on: the swell does not)
      s += bump((this.now - this.strokes[i]! - Math.abs(d) / SCENE.pushSpeed) / SCENE.pushTicks) * Math.max(-1, Math.min(1, d / 20));
    }
    return SCENE.pushPx * Math.max(-1, Math.min(1, s));
  }

  /** The sideways shift of a far tree line (whole px; the two lines are out of phase). */
  sway(line: number): number {
    return Math.round(this.stir * SCENE.swayPx * Math.sin((2 * Math.PI * this.now) / SCENE.swayTicks + line * 1.1)) + 0;
  }
}

// ------------------------------------------------------------------ the clearing

/**
 * The birds that leave: [home x, y, px per tick x, y, tick of the dread, small]. The first two are the crows of the
 * gallows (their sprites are hidden while they are away), the others come out of the crowns. In the relief they come
 * back the same way. Their lines keep clear of the middle of the clearing.
 */
export const BIRDS: readonly (readonly [number, number, number, number, number, 0 | 1])[] = [
  [138, 99, -2.1, -1.5, 6, 0], [156, 99, -1.5, -1.9, 16, 0], [352, 34, 1.9, -0.75, 10, 1], [318, 30, 1.5, -0.95, 24, 1],
];
export const BIRD_TICKS = 76;
/** The return: the first lands this many ticks after the boss fell, the next ones 8 ticks apart. */
const BIRD_HOME = 88;

export const birdX = (i: number, u: number): number => BIRDS[i]![0] + BIRDS[i]![2] * u * BIRD_TICKS;
export const birdY = (i: number, u: number): number => BIRDS[i]![1] + BIRDS[i]![3] * u * BIRD_TICKS - 5 * bump(u);

/** Banks of mist at the edges of the clearing [x, y] (they fade in and drift a little, and never lie across the hero). */
export const EDGE_MIST: readonly (readonly [number, number])[] = [[92, 38], [212, 34], [392, 40], [74, 122], [408, 128], [98, 224], [226, 236], [372, 230]];

// ------------------------------------------------------------------ the signatures

/** Thorn Mother: vines from the edges [sprite 0 = from the side, 1 = from below, x, y of the centre, flipped]. */
export const VINES: readonly (readonly [0 | 1, number, number, boolean])[] = [[0, 80, 128, false], [0, 400, 208, true], [1, 214, 224, false], [1, 318, 224, true]];
const VINE_FRAMES = 4;
/** How far the far trees lean in (whole px at the edge of the screen). */
export const lean = (s: BossScene): number => (s.kind === 'thorn' ? Math.round(SCENE.leanPx * s.sign) : 0);
/** The frame of vine `i` (-1 = none yet): they grow one a little after the other; the echo draws them back for a moment. */
export function vineFrame(s: BossScene, i: number): number {
  const f = Math.min(VINE_FRAMES, Math.floor((s.sign * 1.24 - i * 0.08) * VINE_FRAMES)) - 1;
  return f === VINE_FRAMES - 1 && s.echo > 0.25 && s.echo < 0.75 ? f - 1 : f;
}

/** Eye Sentinel: pairs of eyes in the dark trees [x, y], in the order they open (clear of the hollows and the HUD). */
export const EYES: readonly (readonly [number, number])[] = [[18, 70], [455, 60], [34, 104], [468, 150], [12, 148], [446, 118], [30, 36], [450, 204]];
/** 0 slit, 1 half open, 2 open, -1 shut: one pair after another; the echo is a slow blink of two of them. */
export function eyeFrame(s: BossScene, i: number): number {
  const q = s.sign * (EYES.length + 0.6) - i;
  const f = q <= 0 ? -1 : q < 0.22 ? 0 : q < 0.5 ? 1 : 2;
  if (f < 2 || s.echo < 0 || i % 5 !== 0) return f;
  const e = Math.abs(s.echo - 0.5);
  return e < 0.14 ? 0 : e < 0.3 ? 1 : 2;
}

/** Toller: flat streaks of a ripple in the ground fog [side, y under the bell, delay in ticks]: open lines, never a ring. */
export const RIPPLES: readonly (readonly [-1 | 1, number, number])[] = [[-1, 30, 0], [1, 30, 0], [-1, 43, 14], [1, 43, 14]];
export const RIPPLE_TICKS = 64;
const RIPPLE_NEAR = 46;
/** Progress of streak `i` (-1 = none): all four at the start of the dread; in an echo only the first pair, faster. */
export function rippleTrip(s: BossScene, i: number): number {
  if (s.phase === 'dread' && s.echo < 0) {
    const u = (s.age - 4 - RIPPLES[i]![2]) / RIPPLE_TICKS;
    return u >= 0 && u < 1 ? u : -1;
  }
  return i < 2 && s.echo >= 0 && s.echo < 1 ? s.echo : -1;
}
export const rippleX = (i: number, u: number): number => RIPPLES[i]![0] * (RIPPLE_NEAR + 72 * (1 - (1 - u) * (1 - u)));

/**
 * The Lich: banks of cold mist where he rose, and pale wisps [x, tick of the dread], both beside and before him: [x, y]
 * from his spot, y toward the middle of the clearing (he rises at its edge).
 */
export const COLD_MIST: readonly (readonly [number, number])[] = [[-50, 18], [50, 21], [-2, 40]];
export const WISPS: readonly (readonly [number, number, number])[] = [[-38, 40, 8], [36, 44, 18], [-62, 34, 30], [60, 36, 40]];
/** The banks of EDGE_MIST that stay away while the Lich is here: his own mist may lie there (mist over mist would be too bright). */
export const MIST_OF_LICH: readonly number[] = [3, 4];
/** The place of an offset from the spot (x0, y0): mirrored toward the middle, and the whole group inside the arena. */
export const coldX = (x0: number, dx: number): number => Math.round(Math.max(130, Math.min(350, x0)) + dx);
export const coldY = (y0: number, dy: number): number => Math.round(y0 > 135 ? y0 - 8 - dy : y0 + dy);
export const WISP_TICKS = 46;
export const WISP_RISE = 34;
/** The Lich King has two of the wisps; the other two are motes of his own flame (teal). */
export const wispCount = (king: boolean): number => (king ? 2 : 4);
/** Progress of wisp `i` (-1 = none); the echo is a single one. */
export function wispTrip(s: BossScene, i: number): number {
  if (s.phase === 'dread' && s.echo < 0) {
    const u = (s.age - WISPS[i]![2]) / WISP_TICKS;
    return u >= 0 && u < 1 ? u : -1;
  }
  return i === 0 && s.echo >= 0 && s.echo < 1 ? s.echo : -1;
}
