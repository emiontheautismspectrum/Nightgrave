/**
 * The Monk's palm (FEATURES.newHeroes; docs/ASSETS_SPEC.md "The palm and the ward"): the pure half, no Phaser, unit-tested by
 * tests/monk_palm.test.ts. src/render/palmView.ts draws it, with and without the effects v2 layer: it is the only way to
 * read his parry.
 *
 * One large open hand in ink, white and grey that flies out along the aim and pushes the shots away. It SHOWS the strike,
 * it is not the outline of the zone: the sim destroys shots anywhere in its cone (`inParryZone`) from the first tick on,
 * and every one of them keeps its own hit feedback. No arc, ring, edge or glow.
 *
 * Everything is a function of the SIM STATE per tick, so a paused run is frozen and the picture is the same at every
 * refresh rate. Whole pixels, no garbage; the drawings are in palmArt.ts.
 */
import type { SimParams } from '../sim/params';
import { isParryActive } from '../sim/sim';
import type { SimState } from '../sim/state';
import type { FloorBox, PixelBuf } from './heroPixels';
import { CLOUD_ART, PALM_ART, type PalmArt, type PalmLook } from './palmArt';

/** Look numbers. */
export const PALM = {
  /** Below every threat, telegraph (3), pickup, prop and the hero, over the marks on the floor. */
  depth: 2.95,
  /** The hand; `soft` = with reduced flashes or reduced motion. */
  opacity: 0.9,
  soft: 0.6,
  /** It starts at his chest: px down the screen from the sim position. */
  chest: -4,
  /** The middle of the full hand at the strike, px from the chest along the aim: its far side lies at the edge of the zone. */
  reach: { side: 29, downSide: 28, down: 28, upSide: 27, up: 27 } as Readonly<Record<PalmLook, number>>,
  /** The flight on ticks 1, 2, 3: size of the hand (index into PALM_ART) and share of the way. From tick 4 on it strikes: full, all the way. */
  flight: [[1, 0.72], [1, 0.81], [1, 0.9]] as readonly (readonly [number, number])[],
  /** Two afterimages lie behind the strike, the small hand and the medium one: size, share of the way, opacity on tick 4; and what each tick takes. */
  ghosts: [[0, 0.45, 0.3], [1, 0.72, 0.45]] as readonly (readonly [number, number, number])[],
  ghostFade: 0.1,
  /** Two clouds at the wrist from the strike on: opacity of their lines and of the inside; px from the middle of the hand to their inner and upper edge. */
  cloud: 0.45,
  cloudFill: 0.14,
  cloudX: 7,
  cloudY: 13,
  /** When the parry is over it stops nothing any more: it lies where it struck, whole, for `hold` ticks, spent: at this share of its live opacity... */
  hold: 14,
  held: 0.65,
  /** ...then it dissolves there (ticks), dithered, a last px or two outwards. */
  dissolve: 16,
  drift: 2,
  /** Low effects, reduced flashes or reduced motion: no flight, it stands at the strike at once; these ticks of hold, then of a plain fade. */
  quickHold: 8,
  quick: 8,
  /** At rest: a tick at each end of the zone, its length (px) and opacity: white when ready, grey and dim while the parry recovers. */
  tickPx: 3,
  tick: 0.5,
  tickDim: 0.35,
  /** The ticks turn once the aim is this far off (radians: half a pixel at the edge of the zone). */
  turn: 0.013,
  /** Dark round a threat or a pickup in front of it (px beyond its sprite), like the golden shield... */
  halo: 4.5,
  /** ...and round the place where a shot just died: a gold spark burns there (parry_spark: 16 ticks). Radius at first and at last. */
  spark: 16,
  sparkFrom: 4.6,
  sparkTo: 2.6,
};

/** Colour indices: the ink, white, light and grey of the drawings, and the two tones of what is faint (afterimages, clouds). */
const COL = { ink: 0, white: 1, light: 2, grey: 3, faint: 4, faintGrey: 5 } as const;
export const PALM_COLORS: readonly number[] = [0x0b0d12, 0xfffcf2, 0xdad7ce, 0x848ea2, 0xdad7ce, 0x848ea2];
/** The same where a threat is in front of it: the hand can still be made out, nothing bright lies against violet or red. -1 = not there. */
export const PALM_SHADED: readonly number[] = [0x0b0d12, 0x262e3d, 0x1c2230, 0x131720, -1, -1];
/** The ticks at the ends of the zone: ready, recovering. */
export const PALM_READY = COL.white;
export const PALM_WAIT = COL.grey;

// ---------------------------------------------------------------- which hand, where

/** The eight directions (0 = right, clockwise, y down), the drawing of each, and which of them are mirrored: the left ones. */
export const palmSector = (aimX: number, aimY: number): number => Math.round(Math.atan2(aimY, aimX) / (Math.PI / 4)) & 7;
export const PALM_LOOKS: readonly PalmLook[] = ['side', 'downSide', 'down', 'downSide', 'side', 'upSide', 'up', 'upSide'];
export const palmMirrored = (sector: number): boolean => sector >= 3 && sector <= 5;

/**
 * The parry that is drawn. Its direction is the aim it was pressed with, held to the end (the hand never turns over);
 * its place goes with him while the sim parries and stays on the floor when that is over.
 */
export class PalmStrike {
  sector = 0;
  /** The aim, and his chest (whole px). */
  ux = 1;
  uy = 0;
  x = 0;
  y = 0;
  private start = NaN;

  reset(): void {
    this.start = NaN;
  }

  /** Once per sim tick (again in the same tick: nothing changes). */
  follow(st: SimState, p: SimParams): void {
    const h = st.hero;
    if (h.parryStart !== this.start) {
      this.start = h.parryStart;
      this.sector = palmSector(h.aimX, h.aimY);
      this.ux = h.aimX;
      this.uy = h.aimY;
    } else if (!isParryActive(st, p)) return;
    this.x = Math.round(h.x);
    this.y = Math.round(h.y) + PALM.chest;
  }
}

/** Where a hand is: the middle of its drawing (px from the chest; the left half of the aims is mirrored after that) and its size. */
export interface PalmPlace {
  size: number;
  dx: number;
  dy: number;
}
/** `way` = share of the way to the strike, `push` = px beyond it. */
function put(s: PalmStrike, size: number, way: number, push: number, out: PalmPlace): PalmPlace {
  const d = PALM.reach[PALM_LOOKS[s.sector]!] * way + push;
  out.size = size;
  out.dx = Math.round((palmMirrored(s.sector) ? -s.ux : s.ux) * d);
  out.dy = Math.round(s.uy * d);
  return out;
}

/** How many ticks the hand is still there when the parry is over: the hold, then the dissolve (`steady`: the fade). */
export const palmLinger = (steady: boolean): number => (steady ? PALM.quickHold + PALM.quick : PALM.hold + PALM.dissolve);
/** How much of the hand is left `over` ticks after the end of the parry: 1 to the end of the hold, then less on every tick, 0 = nothing. */
function palmLeft(over: number, steady: boolean): number {
  const k = over - (steady ? PALM.quickHold : PALM.hold);
  return k <= 0 ? 1 : Math.max(0, 1 - k / ((steady ? PALM.quick : PALM.dissolve) + 1));
}

/** The hand `age` ticks after the press (1 = the first picture), `over` ticks after the end of the parry (0 = it is live). */
export function palmPlace(s: PalmStrike, age: number, over: number, steady: boolean, out: PalmPlace): PalmPlace {
  const f = steady || over > 0 ? undefined : PALM.flight[Math.max(1, age) - 1];
  if (f) return put(s, f[0], f[1], 0, out);
  return put(s, 2, 1, steady ? 0 : Math.round((PALM.drift * Math.max(0, over - PALM.hold)) / PALM.dissolve), out);
}

// ---------------------------------------------------------------- pixels

/** Ordered dither, fixed to the drawing: a pixel that is gone stays gone. */
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

/** The pixels of this picture that are taken (px from the chest): the hand, its clouds and its afterimages never add up. */
const SPAN = 128;
const taken = new Uint32Array(SPAN * SPAN);
let picture = 0;

/** One drawing round (dx, dy), itself `turned` over or not. `cols` = the colour of each ink of the art (-1 = left out), `sieve` = how many of 16 pixels are gone. */
function stamp(out: PixelBuf, s: PalmStrike, art: PalmArt, dx: number, dy: number, turned: boolean, cols: readonly number[], alpha: number, alphaGrey: number, sieve: number): void {
  const mirrored = palmMirrored(s.sector);
  const x0 = dx - (art.w >> 1);
  const y0 = dy - (art.h >> 1);
  for (let i = 0; i < art.c.length; i++) {
    const col = cols[art.c[i]!]!;
    const px = art.x[i]!;
    const py = art.y[i]!;
    if (col < 0 || BAYER[((py & 3) << 2) | (px & 3)]! < sieve) continue;
    let x = x0 + (turned ? art.w - 1 - px : px);
    if (mirrored) x = -1 - x; // (his middle line lies between two pixels)
    const y = y0 + py;
    const at = (y + SPAN / 2) * SPAN + x + SPAN / 2;
    if (taken[at] === picture) continue;
    taken[at] = picture;
    out.add(s.x + x, s.y + y, col, col === COL.faintGrey ? alphaGrey : alpha);
  }
}
const SOLID = [COL.ink, COL.white, COL.light, COL.grey];
const FAINT = [-1, COL.faint, COL.faint, COL.faintGrey];
const here: PalmPlace = { size: 0, dx: 0, dy: 0 };

/** The whole picture of a parry: the hand, then what is behind it (arguments: `palmPlace`); `opacity` of the hand. */
export function palmPixels(out: PixelBuf, s: PalmStrike, age: number, over: number, steady: boolean, opacity: number): void {
  const left = palmLeft(over, steady);
  if (left <= 0) return;
  const held = over > 0 ? PALM.held : 1;
  picture++;
  const art = PALM_ART[PALM_LOOKS[s.sector]!];
  palmPlace(s, age, over, steady, here);
  const { size, dx, dy } = here;
  const sieve = steady ? 0 : Math.min(15, (1 - left) * 16); // (the last 16th of the pixels lasts to the last tick)
  const alpha = opacity * held * (steady ? left : 0.5 + 0.5 * left);
  stamp(out, s, art[size]!, dx, dy, false, SOLID, alpha, alpha, sieve);
  const struck = age - PALM.flight.length;
  if (steady || struck < 1) return;
  const cx = PALM.cloudX + (CLOUD_ART.w >> 1);
  const cy = dy + PALM.cloudY + (CLOUD_ART.h >> 1);
  const cloud = held * left;
  stamp(out, s, CLOUD_ART, dx - cx - 1, cy, false, FAINT, PALM.cloud * cloud, PALM.cloudFill * cloud, sieve);
  stamp(out, s, CLOUD_ART, dx + cx, cy, true, FAINT, PALM.cloud * cloud, PALM.cloudFill * cloud, sieve);
  for (let i = PALM.ghosts.length - 1; i >= 0; i--) {
    const f = PALM.ghosts[i]!;
    const a = f[2] - PALM.ghostFade * (struck - 1);
    if (a < 0.03) continue;
    put(s, f[0], f[1], 0, here);
    stamp(out, s, art[f[0]]!, here.dx, here.dy, false, FAINT, a, a, 0);
  }
}

/** The place of the strike on the floor, the same for the whole parry: [x0, y0, x1, y1]. */
export function palmBox(s: PalmStrike, b: FloorBox): FloorBox {
  const { w, h } = PALM_ART[PALM_LOOKS[s.sector]!][2];
  put(s, 2, 1, 0, here);
  const x0 = here.dx - (w >> 1);
  b[0] = s.x + (palmMirrored(s.sector) ? -x0 - w : x0);
  b[1] = s.y + here.dy - (h >> 1);
  b[2] = b[0] + w;
  b[3] = b[1] + h;
  return b;
}

/** How many ticks ago the parry was pressed. */
export const palmAge = (st: SimState): number => st.tick - st.hero.parryStart;
