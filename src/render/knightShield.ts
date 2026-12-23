/**
 * The golden magic shield of an ARC hero (effects v2, docs/ASSETS_SPEC.md "The magic shield"): the pure half, no Phaser,
 * unit-tested by tests/knight_shield.test.ts. src/render/knightShieldView.ts draws it; with FX_V2 off the old arc of
 * src/render/knightArc.ts + GameScene is drawn instead.
 *
 * Everything is a function of the SIM STATE (ticks, position, aim, cooldown), so a paused run is frozen, a restart
 * starts clean and the picture is the same at every refresh rate. The zone is always the one of `arcGeom`: the band of a
 * parry and the two ticks at rest cannot disagree with it.
 */
import type { SimParams } from '../sim/params';
import { parryActiveTicks, parryCooldownLeft, parryCooldownOf } from '../sim/sim';
import type { SimState } from '../sim/state';
import type { ArcGeom } from './knightArc';

/** Look numbers (not `as const`: tests-e2e/shield_shots.cjs puts three opacities side by side). */
export const SHIELD = {
  /** The floating shield, ready. */
  opacity: 0.7,
  /** The part of it that is not recharged yet, as a share of `opacity`. */
  dim: 0.4,
  /** The two ticks at the ends of the zone: length (px) and opacity. */
  tickPx: 3,
  tickAlpha: 0.5,
  /** The band of a live parry; `soft` = with reduced flashes. */
  band: 0.95,
  bandSoft: 0.6,
  /** Its thickness (px) at the ends and in the middle, and how long it is lit up (ticks; never with reduced flashes). */
  bandEnds: 4,
  bandMiddle: 7,
  flashTicks: 2,
  /** The band shrinks back into the shield (ticks); it is this strong at most, and dithered: it blocks no more. */
  collapseTicks: 8,
  collapse: 0.4,
  collapseSoft: 0.25,
  /** The bob: 1 px down for half of this many ticks. */
  bobTicks: 96,
  /** Dark halo on the shield round a threat or a pickup in front of it (px beyond its sprite: past the 3 px ring its contrast is measured on). */
  halo: 4.5,
  /** The last tick of the bash (4 frames at 22 fps, as `knight_bash` in src/render/assets.ts). */
  bashTicks: 11,
};

/** Colour indices of the art; COLORS holds the palette values (`field` = the gold half of the bone field). */
export const COL = { outline: 0, gold: 1, amber: 2, bone: 3, dry: 4, earth: 5, field: 6 } as const;
export const COLORS: readonly number[] = [0x0b0d12, 0xffd86b, 0xffb347, 0xd9d2c0, 0x5e4b34, 0x2b221d, 0xffd86b];
/** The same art where a threat is in front of it: its lit rim stays readable, everything else goes dark. */
export const SHADED: readonly number[] = [COL.outline, COL.dry, COL.earth, COL.earth, COL.outline, COL.outline, COL.earth];

// ---------------------------------------------------------------- the art

/**
 * The shield in his own hand (tools/nglib/knight.py: SHIELD, SHIELD_TURNED, SHIELD_BACK), drawn twice as large and a
 * bit more golden: a kite with a heavy gold rim that turns amber and dry on its shaded side, a bone field, the gold tree
 * crest; from behind its dark inside with two straps. A 1 px dark outline is added round it. G gold, A amber, B bone, W dry, E earth.
 */
const ART: Record<ShieldShape, readonly string[]> = {
  front: [
    '...GGGGGGGGGA...',
    '.GGGGGGGGGGGGAA.',
    'GGGBBBBBBBBBBGAA',
    'GGBBBBBBBBBBBGAA',
    'GGBBBBBAABBBBGAW',
    'GGBBBBAGGWBBBGAW',
    'GGBBBAGGGAWBBGAW',
    'GGBBAGGGGAAWBGAW',
    'GGBBAGGGGAAWBGAW',
    'GGBBBAGGAAWBGGAW',
    'GGBBBBAAAWBBGGAW',
    '.GGBBBBAWBBBGAW.',
    '.GGBBBBAWBBGGAW.',
    '.GGBBBBAWBBGGAW.',
    '..GGBBAAAWBGAW..',
    '..GGBBBBBBGGAW..',
    '...GGBBBBGGAW...',
    '....GGBBGGAW....',
    '.....GGGAAW.....',
    '.......AW.......',
  ],
  quarter: [
    '...GGGGGGA...',
    '.GGGGGGGGGAA.',
    'GGGBBBBBBBGAA',
    'GGBBBBBBBBGAA',
    'GGBBBBABBBGAW',
    'GGBBBAGWBBGAW',
    'GGBBAGGAWBGAW',
    'GGBAGGGAAWGAW',
    'GGBAGGGAAWGAW',
    'GGBBAGAAWBGAW',
    'GGBBBAAWBBGAW',
    '.GGBBBAWBBGAW',
    '.GGBBBAWBGGAW',
    '.GGBBBAWBGAW.',
    '..GGBAAAWGAW.',
    '..GGBBBBGGAW.',
    '...GGBBBGAW..',
    '....GGBGAW...',
    '.....GGAAW...',
    '.......AW....',
  ],
  side: [
    '...GGGGA..',
    '.GGGGGGAA.',
    'GGBBBBGGAA',
    'GGBBBBBGAA',
    'GGBBBBBGAW',
    'GGBBAGBGAW',
    'GGBAGGWGAW',
    'GGBAGGAWAW',
    'GGBAGGAWAW',
    'GGBBAAWGAW',
    'GGBBBAWGAW',
    'GGBBBAWGAW',
    '.GGBBAWGAW',
    '.GGBBAWGAW',
    '.GGBBAAGAW',
    '..GGBBGGAW',
    '..GGBBGAW.',
    '...GGBGAW.',
    '....GGAAW.',
    '......AW..',
  ],
  back: [
    '...GGGGGGGGGG...',
    '.GGGGGGGGGGGGGA.',
    'GGGWWWWWWWWWWGGA',
    'GGWWWWWWWWWWEEGA',
    'GGWWWWWWWWWEEEGA',
    'GGAAAAAAAAAAAAGA',
    'GGWWEEEEEEEEEEGA',
    'GGWWWWWWWWEEEEGA',
    'GGWWWWWWWEEEEEGA',
    'GGWWWWWWEEEEEEGA',
    'GGAAAAAAAAAAAAGA',
    '.GGEEEEEEEEEEGA.',
    '.GGWWWEEEEEEEGA.',
    '.GGWWEEEEEEEEGA.',
    '..GGWEEEEEEEGA..',
    '..GGEEEEEEEEGA..',
    '...GGEEEEEEGA...',
    '....GGEEEEGA....',
    '.....GGGGGA.....',
    '.......GA.......',
  ],
  backQuarter: [
    '...GGGGGGG...',
    '.GGGGGGGGGGA.',
    'GGGWWWWWWWGGA',
    'GGWWWWWWWEEGA',
    'GGWWWWWWWEEGA',
    'GGAAAAAAAAAGA',
    'GGWEEEEEEEEGA',
    'GGWWWWWWEEEGA',
    'GGWWWWWEEEEGA',
    'GGWWWWEEEEEGA',
    'GGAAAAAAAAAGA',
    '.GGEEEEEEEEGA',
    '.GGWWEEEEEEGA',
    '.GGWEEEEEEGA.',
    '..GGEEEEEEGA.',
    '..GGEEEEEGGA.',
    '...GGEEEEGA..',
    '....GGEEGA...',
    '.....GGGGA...',
    '.......GA....',
  ],
};
export type ShieldShape = 'front' | 'quarter' | 'side' | 'back' | 'backQuarter';

/** One picture: offset from its centre and colour of every opaque pixel, row by row. */
export interface ShieldArt {
  w: number;
  h: number;
  dx: Int8Array;
  dy: Int8Array;
  col: Uint8Array;
}

/** Rows -> pixels with a 1 px outline round them; `flip` mirrors (never rotates: every pixel stays whole). */
function bake(rows: readonly string[], flip: boolean): ShieldArt {
  const w = rows[0]!.length + 2;
  const h = rows.length + 2;
  const at = (x: number, y: number): string => rows[y - 1]?.[(flip ? w - 1 - x : x) - 1] ?? '.';
  // the bone field turns gold on its shaded side (a stepped slant, as light falls on the whole game from the top left)
  const dawn = (x: number, y: number): boolean => 2 * (flip ? w - 1 - x : x) + y < w + 13;
  const dx: number[] = [];
  const dy: number[] = [];
  const col: number[] = [];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const c = at(x, y);
      if (c === '.' && at(x - 1, y) === '.' && at(x + 1, y) === '.' && at(x, y - 1) === '.' && at(x, y + 1) === '.') continue;
      dx.push(x - (w >> 1));
      dy.push(y - (h >> 1));
      col.push(c === 'G' ? COL.gold : c === 'A' ? COL.amber : c === 'B' ? (dawn(x, y) ? COL.bone : COL.field) : c === 'W' ? COL.dry : c === 'E' ? COL.earth : COL.outline);
    }
  return { w, h, dx: Int8Array.from(dx), dy: Int8Array.from(dy), col: Uint8Array.from(col) };
}

/** What is seen of the shield in each of the eight directions, clockwise from the right (screen: y down). */
const SECTORS: readonly (readonly [ShieldShape, boolean])[] = [
  ['side', false], ['quarter', false], ['front', false], ['quarter', true], ['side', true], ['backQuarter', true], ['back', false], ['backQuarter', false],
];
export const SHIELD_ART: readonly ShieldArt[] = /* @__PURE__ */ SECTORS.map(([s, f]) => bake(ART[s], f));

// ---------------------------------------------------------------- where it floats

/** Beyond the middle between two of the eight views the aim must go this much further (share of 45 degrees). */
const TURN_HYSTERESIS = 0.15;
/** The offset follows the aim in whole pixels, once it is this far off (0.5 = plain rounding: it would tremble). */
const MOVE_HYSTERESIS = 0.7;
/** The ticks at rest turn once the aim is this far off (radians: half a pixel at the edge of the zone). */
const TICK_HYSTERESIS = 0.022;

/** Which of the eight views; near the border between two of them the last one stays (-1 = there is none yet). */
export function pickSector(prev: number, aimX: number, aimY: number): number {
  const a = Math.atan2(aimY, aimX) / (Math.PI / 4);
  if (!Number.isFinite(a)) return Math.max(0, prev);
  if (prev >= 0) {
    const d = Math.abs(a - prev) % 8;
    if (Math.min(d, 8 - d) <= 0.5 + TURN_HYSTERESIS) return prev;
  }
  return ((Math.round(a) % 8) + 8) % 8;
}

/** Its centre from the hero's position (px): in front of his chest to the sides, below his feet, over his head. */
export const floatX = (aimX: number): number => aimX * 17;
export const floatY = (aimY: number): number => -7 + aimY * (aimY > 0 ? 22 : 15);

/** The view and the whole-pixel offset, moved on once per sim tick. */
export class ShieldPose {
  sector = -1;
  x = 0;
  y = 0;
  /** The aim that the two ticks show. */
  angle = 0;
  private fresh = true;

  reset(): void {
    this.fresh = true;
    this.sector = -1;
  }
  tick(aimX: number, aimY: number): void {
    this.sector = pickSector(this.sector, aimX, aimY);
    const x = floatX(aimX);
    const y = floatY(aimY);
    if (!Number.isFinite(x + y)) return;
    const a = Math.atan2(aimY, aimX);
    const off = Math.abs(a - this.angle);
    if (this.fresh || Math.min(off, 2 * Math.PI - off) > TICK_HYSTERESIS) this.angle = a;
    if (this.fresh || Math.abs(x - this.x) > MOVE_HYSTERESIS) this.x = Math.round(x);
    if (this.fresh || Math.abs(y - this.y) > MOVE_HYSTERESIS) this.y = Math.round(y);
    this.fresh = false;
  }
}

// ---------------------------------------------------------------- when

export type ShieldPhase = 'idle' | 'pulse' | 'collapse';
const parryAge = (st: SimState): number => st.tick - st.hero.parryStart;

/** The band is there exactly while the sim's own `isParryActive` holds; then it shrinks for `collapseTicks`. */
export function shieldPhase(st: SimState, p: SimParams): ShieldPhase {
  const over = parryAge(st) - parryActiveTicks(st, p);
  // (a pulse that only cracked a shell is ready again before the band is gone: ready = the full shield, at once)
  return over < 0 ? 'pulse' : over < SHIELD.collapseTicks && parryCooldownLeft(st, p) > 0 ? 'collapse' : 'idle';
}
/** How far it has shrunk: 0 < k < 1 during the collapse. */
export const collapseK = (st: SimState, p: SimParams): number => (parryAge(st) - parryActiveTicks(st, p) + 1) / (SHIELD.collapseTicks + 1);
/** Is the band lit up (the first ticks of a pulse)? */
export const flashing = (st: SimState): boolean => parryAge(st) <= SHIELD.flashTicks;

/** How much of the shield is recharged: 0..1, exactly 1 when the parry is ready. */
export function shieldFill(st: SimState, p: SimParams): number {
  const left = parryCooldownLeft(st, p);
  return left <= 0 ? 1 : Math.max(0, 1 - left / parryCooldownOf(st, p));
}
export const shieldBob = (tick: number, still: boolean): number => (!still && tick % SHIELD.bobTicks >= SHIELD.bobTicks / 2 ? 1 : 0);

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

/** The floating shield centred on the whole pixel (cx, cy): its lower `fill` share at `alpha`, the rest dim. */
export function shieldPixels(out: PixelBuf, art: ShieldArt, cx: number, cy: number, fill: number, alpha: number): void {
  for (let i = 0; i < art.col.length; i++) {
    const dy = art.dy[i]!;
    const lit = (art.h >> 1) - dy <= fill * art.h; // the bottom row = 1, the top row = h
    out.add(cx + art.dx[i]!, cy + dy, art.col[i]!, lit ? alpha : alpha * SHIELD.dim);
  }
}

/**
 * The band: every whole pixel whose centre lies in the zone of `g` (distance <= r, angle <= half), at most `middle` px
 * thick in the middle and `ends` px at the ends. `half` and `r` < the zone's own while it shrinks; `lit` = the flash,
 * `sieve` = every other pixel only.
 */
export function bandPixels(out: PixelBuf, g: ArcGeom, half: number, r: number, alpha: number, lit: boolean, sieve: boolean): void {
  const mid = (g.start + g.end) / 2;
  const ax = Math.cos(mid);
  const ay = Math.sin(mid);
  const cosHalf = Math.cos(half);
  const { bandEnds, bandMiddle } = SHIELD;
  const y1 = Math.floor(g.cy + r);
  const x1 = Math.floor(g.cx + r);
  for (let y = Math.floor(g.cy - r); y <= y1; y++)
    for (let x = Math.floor(g.cx - r); x <= x1; x++) {
      if (sieve && (x + y) & 1) continue;
      const dx = x + 0.5 - g.cx;
      const dy = y + 0.5 - g.cy;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d > r || d < r - bandMiddle) continue;
      const dot = (dx * ax + dy * ay) / d;
      if (dot < cosHalf) continue;
      const depth = r - d;
      const thick = bandEnds + ((bandMiddle - bandEnds) * (dot - cosHalf)) / (1 - cosHalf);
      if (depth > thick) continue;
      const end = (half - Math.acos(Math.min(1, dot))) * d < 1.2; // a gold post closes each end
      const c = depth < 1.2 || end ? COL.gold : depth > thick - 1 ? COL.outline : lit ? COL.bone : depth < 2.4 ? COL.bone : depth > thick - 2.4 ? COL.amber : COL.gold;
      out.add(x, y, c, alpha);
    }
}

/** A tick at one end of the zone (`a` = g.start or g.end): 1 px wide, from the zone's edge inwards. */
export function tickPixels(out: PixelBuf, g: ArcGeom, a: number, alpha: number): void {
  let lx = NaN;
  let ly = NaN;
  for (let i = 0; i < SHIELD.tickPx; i++) {
    const x = Math.floor(g.cx + Math.cos(a) * (g.r - 0.5 - i));
    const y = Math.floor(g.cy + Math.sin(a) * (g.r - 0.5 - i));
    if (x !== lx || y !== ly) out.add(x, y, COL.gold, alpha);
    lx = x;
    ly = y;
  }
}

/**
 * The bash: `knight_bash` (tools/nglib/effects.py) drawn in code, pixel by pixel at any angle, because the sprite faces
 * right only and a turned one would smear. The same four frames: a bone, then gold arc flash with an amber edge that
 * moves outwards, then chips of bone and amber. Its arcs end at the edge of the zone (radius `r` round (cx, cy)).
 * `chips` = false (reduced motion): nothing flies. `solid` = false (the sim parries no more): after the first frame the
 * arc is dithered, so that it does not look like a band that still blocks.
 */
export function bashPixels(out: PixelBuf, cx: number, cy: number, angle: number, r: number, age: number, chips = true, solid = true): void {
  const f = Math.min(3, Math.floor((age * 4) / SHIELD.bashTicks));
  const ax = Math.cos(angle);
  const ay = Math.sin(angle);
  const ox = cx + ax * (r - 12);
  const oy = cy + ay * (r - 12);
  const R = 7 + f * 2;
  if (f < 3) {
    const cosWide = Math.cos(0.9 - f * 0.1);
    for (let y = Math.floor(oy - R - 2); y <= oy + R + 2; y++)
      for (let x = Math.floor(ox - R - 2); x <= ox + R + 2; x++) {
        if (f > 0 && !solid && (x + y) & 1) continue;
        const dx = x + 0.5 - ox;
        const dy = y + 0.5 - oy;
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d < R - 2.6 || d > R + 1.2 || dx * ax + dy * ay < cosWide * d) continue;
        out.add(x, y, d > R ? COL.amber : f === 0 ? COL.bone : COL.gold, 1);
      }
  }
  if (f === 0 || !chips) return;
  for (let k = 0; k < 7; k++) {
    if (f === 3 && k & 1) continue;
    const q = angle + (k - 3) * 0.3;
    const rr = Math.min(14, R + 2 + f + (k & 1));
    const x = Math.floor(ox + Math.cos(q) * rr);
    const y = Math.floor(oy + Math.sin(q) * rr);
    out.add(x, y, k & 1 ? COL.bone : COL.amber, 1);
    if (f < 3) out.add(x + 1, y, k & 1 ? COL.bone : COL.amber, 1);
  }
}
