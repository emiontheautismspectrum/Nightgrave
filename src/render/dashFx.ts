/**
 * How the Knight and the Monk DASH (docs/ASSETS_SPEC.md "The dashes"): the pure half, no Phaser, unit-tested by
 * tests/dash_fx.test.ts. DARK: only while FEATURES.newHeroes is on (GameScene.newDash). src/render/dashFxView.ts draws it, with and without the effects v2 layer. The Wisp's and the
 * Mage's dashes are none of this (HeroView.dashTrail).
 *
 * - The Knight RAMS: his golden shield comes forward, goes ahead of him and fades where the dash ends. A picture only: it
 *   blocks nothing.
 * - The Monk vanishes in an INK CLOUD. It is over him only while nothing can hurt him: `cloudAt` asks the sim's numbers. When
 *   the i-frames are over and the dash is not, the same cloud goes on BEHIND him, a shade darker; after the dash it breaks up.
 *
 * Everything is a function of the SIM STATE per tick, so a paused run is frozen and the picture is the same at every
 * refresh rate. Whole pixels, no garbage.
 */
import type { SimParams } from '../sim/params';
import { isParryActive } from '../sim/sim';
import type { SimState } from '../sim/state';
import { BALLS, CLOUDS, INK, PUFFS, SMALL_CLOUD, type CloudArt } from './dashArt';
import type { PixelBuf } from './heroPixels';
import { palmMirrored, palmSector } from './monkPalm';
import { COL, SHIELD_ART } from './shieldArt';

/** Look numbers. */
export const DASH_FX = {
  /** The middle of his body: px down the screen from the sim position. */
  chest: -7,
  /** The middle of the shield ahead of his chest (px): on ticks 1 and 2, then for the rest of the dash. */
  forward: [6, 11],
  ahead: 14,
  /** After the dash it fades in place (ticks). */
  fade: 6,
  /** Speed lines: [px across (+ = down), px behind his chest, length, opacity]. */
  lines: [[-12, 4, 22, 0.65], [-9, 9, 15, 0.4], [-1, 14, 10, 0.3], [3, 12, 14, 0.3], [10, 8, 23, 0.55]] as readonly (readonly [number, number, number, number])[],
  /** Strokes where the air splits round the shield: opacity and length (px). */
  stroke: 0.8,
  strokePx: 4,
  /** Two silhouettes: how many ticks behind him, how opaque, and gone when they are this close to him (px). */
  ghostLag: [2, 4],
  ghostAlpha: [0.36, 0.18],
  ghostNear: 5,
  /** Dust: how long a speck lies (ticks: from, and up to this many more), and its opacity. */
  dustLife: 7,
  dustMore: 6,
  dust: 0.5,
  /** Puffs of the cloud: one for every so many px of the way, once he is `puffLate` px past the spot; how many ticks they last. */
  puffGap: 18,
  puffLate: 14,
  puffLife: 13,
  /** The cloud breaks into balls: gone within this many ticks after the dash; px they drift apart per tick. */
  balls: 8,
  drift: 0.9,
};

/** The colours of INK (dashArt.ts): the family of the palm, his gold eye, and the three tones of the cloud behind him. */
export const DASH_COLORS: readonly number[] = [0x0b0d12, 0xfffcf2, 0xdad7ce, 0xb4b8c2, 0x848ea2, 0x9da3b2, 0xffd86b, 0xffb347, 0xb4b8c2, 0x848ea2, 0x5c6475];
/** INK -> the same cloud behind him: his bone robe must stand out against it. */
const FAR: readonly number[] = [INK.ink, INK.farWhite, INK.farLight, INK.farGrey, INK.farGrey, INK.farLight, INK.farLight, INK.farLight, INK.farWhite, INK.farLight, INK.farGrey];

/** The balls round his chest when the cloud breaks: px right (ahead of him), px down, radius. */
const RING: readonly (readonly [number, number, number])[] = [[13, -1, 4], [8, -11, 3.5], [-6, -11, 3.5], [-13, -3, 4.5], [-6, 8, 4], [7, 9, 4.5]];

const MAX_TICKS = 64;
const MAX_PUFFS = 8;

/** The dash that is drawn: its direction and its way, tick by tick. */
export class DashTrack {
  ux = 1;
  uy = 0;
  /** Which of the eight directions (0 = right, clockwise, y down). */
  sector = 0;
  /** He dashes up the screen: what is ahead of him is behind his body. */
  behind = false;
  /** Where he was: before the dash (0), after its first tick (1) ... `n`. */
  readonly x = new Float32Array(MAX_TICKS + 1);
  readonly y = new Float32Array(MAX_TICKS + 1);
  n = 0;
  /** The way so far (px); less than the dash is long when a wall stops him. */
  way = 0;
  /** How far he came in the last tick of it (px): nothing once a wall has stopped him. */
  pace = 0;
  /** The spots of the puffs and the tick of the dash each one appears on. */
  readonly puffX = new Float32Array(MAX_PUFFS);
  readonly puffY = new Float32Array(MAX_PUFFS);
  readonly puffAt = new Uint8Array(MAX_PUFFS);
  puffs = 0;
  private start = NaN;
  /** The age at which the last speck of it is gone. */
  private end = 0;
  private off = true;
  private tick = -1;
  private lastX = 0;
  private lastY = 0;

  reset(): void {
    this.start = NaN;
    this.off = true;
    this.tick = -1;
  }

  /** Once per sim tick (again in the same tick: nothing changes). */
  follow(st: SimState, p: SimParams): void {
    if (st.tick === this.tick) return;
    const h = st.hero;
    const first = this.tick < 0;
    this.tick = st.tick;
    if (h.dashStart !== this.start) this.begin(st, p, first);
    // a parry ends the picture for good: his shield or his hand is what counts now
    if (h.parryStart >= this.start || !st.alive) this.off = true;
    if (!this.off && this.n < Math.min(p.dashTicks, MAX_TICKS)) this.step(h.x, h.y);
    this.lastX = h.x;
    this.lastY = h.y;
  }

  private begin(st: SimState, p: SimParams, first: boolean): void {
    const h = st.hero;
    this.start = h.dashStart;
    this.end = p.dashTicks + Math.max(DASH_FX.fade, DASH_FX.balls, DASH_FX.puffLife, DASH_FX.dustLife + DASH_FX.dustMore);
    this.off = st.tick - h.dashStart !== 1; // (not from its first tick on: a run that is looked at from its middle)
    this.ux = h.dashDirX;
    this.uy = h.dashDirY;
    this.sector = palmSector(h.dashDirX, h.dashDirY);
    this.behind = this.sector >= 5;
    this.n = this.way = this.pace = this.puffs = 0;
    this.x[0] = first ? h.x : this.lastX;
    this.y[0] = first ? h.y : this.lastY;
  }

  private step(x: number, y: number): void {
    const [x0, y0] = [this.x[this.n]!, this.y[this.n]!];
    const d = Math.hypot(x - x0, y - y0);
    this.n++;
    this.x[this.n] = x;
    this.y[this.n] = y;
    this.way += d;
    this.pace = d;
    while (this.puffs < MAX_PUFFS && this.way >= this.puffs * DASH_FX.puffGap + DASH_FX.puffLate) this.puff();
  }

  /** The next puff: its spot lies on the way, `puffs` x `puffGap` px from the start. */
  private puff(): void {
    let left = this.puffs * DASH_FX.puffGap;
    let i = 1;
    let d = 0;
    for (; i <= this.n; i++, left -= d) {
      d = Math.hypot(this.x[i]! - this.x[i - 1]!, this.y[i]! - this.y[i - 1]!);
      if (d >= left) break;
    }
    const k = d > 0 ? left / d : 0;
    this.puffX[this.puffs] = this.x[i - 1]! + (this.x[i]! - this.x[i - 1]!) * k;
    this.puffY[this.puffs] = this.y[i - 1]! + (this.y[i]! - this.y[i - 1]!) * k;
    this.puffAt[this.puffs++] = this.n;
  }

  /** How many ticks ago it began (1 = the first picture); 0 = there is none to draw. */
  age(st: SimState): number {
    const h = st.hero;
    if (this.off || !st.alive || h.dashStart !== this.start || h.parryStart >= this.start) return 0;
    const age = st.tick - this.start;
    return age < this.end ? Math.max(0, age) : 0;
  }
}

// ---------------------------------------------------------------- the Knight

/** Is the ram shield there (then the shield at the edge of his zone is not)? A pulse that was pressed before the dash goes first. */
export function ramShown(st: SimState, p: SimParams, t: DashTrack): boolean {
  const age = t.age(st);
  return age > 0 && age < p.dashTicks + DASH_FX.fade && !isParryActive(st, p);
}

/** px from his chest to the middle of the shield. */
const reach = (age: number): number => DASH_FX.forward[age - 1] ?? DASH_FX.ahead;

/** The ram shield, in front of his body or (`behind`) behind it. The only part with low or reduced effects. */
export function ramShield(out: PixelBuf, st: SimState, p: SimParams, t: DashTrack): void {
  if (!ramShown(st, p, t)) return;
  const age = t.age(st);
  const over = age - p.dashTicks + 1;
  const alpha = over > 0 ? 1 - over / (DASH_FX.fade + 1) : 1;
  const at = Math.min(age, t.n);
  const d = reach(age);
  const cx = Math.round(t.x[at]!) + Math.round(t.ux * d);
  const cy = Math.round(t.y[at]!) + DASH_FX.chest + Math.round(t.uy * d);
  const art = SHIELD_ART[t.sector]!;
  for (let i = 0; i < art.col.length; i++) out.add(cx + art.dx[i]!, cy + art.dy[i]!, art.col[i]!, alpha);
}

/** A line of whole pixels along the dash: from `a` to `b` px (+ = ahead) of (cx, cy), `across` px beside it (+ = down the screen). */
function stroke(out: PixelBuf, t: DashTrack, cx: number, cy: number, across: number, a: number, b: number, col: number, alpha: number): void {
  const s = t.ux < 0 ? -1 : 1;
  const step = 1 / Math.max(Math.abs(t.ux), Math.abs(t.uy));
  const x0 = cx - t.uy * s * across;
  const y0 = cy + t.ux * s * across;
  for (let d = a; d < b; d += step) out.add(Math.round(x0 + t.ux * d), Math.round(y0 + t.uy * d), col, alpha);
}

/** What lies on the floor behind and round him: dust, speed lines, the strokes at the shield. */
export function ramFloor(out: PixelBuf, st: SimState, p: SimParams, t: DashTrack): void {
  const age = t.age(st);
  if (!age) return;
  dust(out, t, age);
  if (age > p.dashTicks || t.pace < 1) return;
  const at = Math.min(age, t.n);
  const cx = Math.round(t.x[at]!);
  const cy = Math.round(t.y[at]!) + DASH_FX.chest;
  const live = age < p.dashTicks;
  // (never longer than the way he came: against a wall there are none)
  for (const [across, back, len, a] of DASH_FX.lines) {
    const end = Math.min(back + len, t.way + 2);
    const mid = back + len * 0.6;
    const k = live ? a : a / 2;
    if (end > back) stroke(out, t, cx, cy, across, -Math.min(mid, end), -back, COL.bone, k);
    if (end > mid) stroke(out, t, cx, cy, across, -end, -mid, COL.bone, k * 0.55);
  }
  if (!live || age < 2 || !ramShown(st, p, t) || t.way < DASH_FX.puffLate) return;
  // the box of the shield as the dash sees it: half its width across, half its length ahead (its corners are round)
  const art = SHIELD_ART[t.sector]!;
  const [ax, ay] = [Math.abs(t.ux), Math.abs(t.uy)];
  const round = t.sector & 1 ? 0.78 : 1;
  const wide = ((ax * art.h + ay * art.w) / 2) * round;
  const long = ((ax * art.w + ay * art.h) / 2) * round;
  const d = reach(age);
  for (let side = -1; side <= 1; side += 2) {
    stroke(out, t, cx, cy, side * (wide + 1), d + long * 0.3, d + long * 0.3 + DASH_FX.strokePx, COL.gold, DASH_FX.stroke);
    stroke(out, t, cx, cy, side * (wide - 3), d + long + 1, d + long + DASH_FX.strokePx, COL.bone, DASH_FX.stroke);
  }
}

/** Two specks for every tick he moved in: they lie where his feet were and go out one by one. */
function dust(out: PixelBuf, t: DashTrack, age: number): void {
  for (let i = 1; i <= Math.min(t.n, age); i++) {
    const dx = t.x[i]! - t.x[i - 1]!;
    const dy = t.y[i]! - t.y[i - 1]!;
    if (Math.abs(dx) + Math.abs(dy) < 2) continue;
    for (let j = 0; j < 2; j++) {
      const q = (i * 7 + j * 11) % 13;
      const k = (age - i) / (DASH_FX.dustLife + (q % (DASH_FX.dustMore + 1)));
      if (k >= 1) continue;
      const x = Math.round(t.x[i - 1]! + dx * (0.25 + j / 2)) + (q % 5) - 2;
      const y = Math.round(t.y[i - 1]! + dy * (0.25 + j / 2)) + 1 + (q % 3);
      const a = DASH_FX.dust * (1 - 0.6 * k);
      out.add(x, y, COL.bone, a);
      if (q & 1) out.add(x + 1, y, COL.bone, a);
      if (q % 4 === 0) out.add(x, y - 1, COL.bone, a);
    }
  }
}

/** One silhouette: where it stands, how opaque it is, and the tick of the dash its frame is from. The same object every time. */
export interface Ghost {
  x: number;
  y: number;
  a: number;
  tick: number;
}
const ghost: Ghost = { x: 0, y: 0, a: 0, tick: 0 };
/** Silhouette `k` (0, 1) of his own dash frame; null = not now, or it would stand in him (a wall, the end of the dash). */
export function ghostAt(st: SimState, t: DashTrack, k: number): Ghost | null {
  const age = t.age(st);
  const tick = age - DASH_FX.ghostLag[k]!;
  if (!age || tick < 0) return null;
  const at = Math.min(tick, t.n);
  const now = Math.min(age, t.n);
  if (Math.hypot(t.x[at]! - t.x[now]!, t.y[at]! - t.y[now]!) < DASH_FX.ghostNear) return null;
  ghost.x = Math.round(t.x[at]!);
  ghost.y = Math.round(t.y[at]!);
  ghost.a = DASH_FX.ghostAlpha[k]!;
  ghost.tick = tick;
  return ghost;
}

// ---------------------------------------------------------------- the Monk

/**
 * Where his cloud is: `over` him ONLY while he dashes and the dash i-frames hold (the rule of the sim's `isInvulnerable`: the
 * picture of a tick is what the next hit test meets), then `behind` him until the dash is over, then `balls`.
 */
export type CloudPlace = 'over' | 'behind' | 'balls';
export function cloudAt(st: SimState, p: SimParams, t: DashTrack): CloudPlace | null {
  const age = t.age(st);
  if (!age) return null;
  if (age < p.dashTicks) return age < p.dashInvuln ? 'over' : 'behind';
  return age < p.dashTicks + DASH_FX.balls ? 'balls' : null;
}

/** One drawing round (cx, cy), mirrored for a dash to the left (his middle line lies between two pixels). */
function stamp(out: PixelBuf, art: CloudArt, cx: number, cy: number, mirrored: boolean, cols: readonly number[] | null): void {
  for (let i = 0; i < art.col.length; i++) {
    const dx = art.dx[i]!;
    const c = art.col[i]!;
    out.add(cx + (mirrored ? -1 - dx : dx), cy + art.dy[i]!, cols ? cols[c]! : c, 1);
  }
}

function cloud(out: PixelBuf, t: DashTrack, age: number, stage: number, steady: boolean, back: number, cols: readonly number[] | null): void {
  const view = t.sector === 2 ? 'front' : t.sector === 6 ? 'back' : 'side';
  const art = steady ? SMALL_CLOUD[view === 'side' ? 0 : view === 'front' ? 1 : 2]! : CLOUDS[view][stage]!;
  const at = Math.min(age, t.n);
  const mirrored = palmMirrored(t.sector);
  stamp(out, art, Math.round(t.x[at]!) - Math.round(t.ux * back), Math.round(t.y[at]!) - Math.round(t.uy * back), mirrored, cols);
}

/** The cloud over him. */
export function cloudBody(out: PixelBuf, st: SimState, p: SimParams, t: DashTrack, steady: boolean): void {
  if (cloudAt(st, p, t) !== 'over') return;
  const age = t.age(st);
  cloud(out, t, age, age < 3 ? age - 1 : age < 5 ? 2 : 3, steady, 0, null);
}

/** What lies on the floor, under him: the puffs, the cloud when it is behind him, the balls. */
export function cloudFloor(out: PixelBuf, st: SimState, p: SimParams, t: DashTrack, steady: boolean): void {
  const age = t.age(st);
  if (!age) return;
  if (!steady)
    for (let k = 0; k < t.puffs; k++) {
      const old = age - t.puffAt[k]!;
      if (old < 0 || old >= DASH_FX.puffLife) continue;
      stamp(out, PUFFS[old < 4 ? 0 : old < 7 ? 1 : old < 10 ? 2 : old < 12 ? 3 : 4]!, Math.round(t.puffX[k]!), Math.round(t.puffY[k]!) - 2, palmMirrored(t.sector), null);
    }
  const place = cloudAt(st, p, t);
  if (place === 'behind') {
    const since = age - p.dashInvuln;
    cloud(out, t, age, since < 2 ? 3 : 1, steady, steady ? 0 : Math.min(4, 2 + since), FAR);
  } else if (place === 'balls' && !steady) {
    const over = age - p.dashTicks;
    const at = Math.min(age, t.n);
    const mirrored = palmMirrored(t.sector);
    for (let i = 0; i < RING.length; i++) {
      const [dx, dy, r] = RING[i]!;
      const k = 1 + (DASH_FX.drift * over) / Math.hypot(dx, dy);
      const left = Math.max(1, r * Math.sqrt(1 - over / DASH_FX.balls));
      const ox = Math.round(dx * k);
      stamp(out, BALLS[Math.round((left - 1) * 2)]!, Math.round(t.x[at]!) + (mirrored ? -ox : ox), Math.round(t.y[at]!) + DASH_FX.chest + Math.round(dy * k), mirrored, null);
    }
  }
}
