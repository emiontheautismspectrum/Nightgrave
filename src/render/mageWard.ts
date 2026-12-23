/**
 * The Mage's ward as drawn (pure: no Phaser, unit-tested by tests/mage_look.test.ts; WardView in src/render/wardView.ts puts
 * it on the screen). FEATURES.newHeroes, dark. It is the only way to read her rules, so it looks the same with and without
 * the effects v2 layer: her glyph (assets: `mage_ward`) on a faint floor that is exactly the reach of the sim, and round it
 * a clock of eight strokes that go out clockwise with the time the ward has left.
 *
 * It must not be taken for anything else on the ground: a rune telegraph is violet and sits on a rune stone, a blood sigil
 * is one closed red ring or a full red disc, a pickup is a small solid thing that bobs. This is bone and amber, open and
 * thin. The strokes mark where the centre of a shot is taken (the ward's reach + the shot's own 4 px).
 */
import type { PixelBuf } from './heroPixels';

export const WARD_LOOK = {
  /** Under every telegraph (3), over the marks on the floor; the glyph lies just above the strokes. */
  depth: 2.92,
  /** The strokes: how many, from .. to px round the centre, the gap between two of them (px) and their alpha. */
  strokes: 8,
  from: 12,
  to: 14,
  gap: 3,
  stroke: 0.9,
  /** The alpha of the floor. */
  floor: 0.14,
  /** A ward that is over (it took a shot, its time was up, a new one replaced it) fades in this many ticks, from this alpha. */
  fadeTicks: 10,
  fade: 0.7,
  /** Ticks per frame of the glyph (6 a second); its brightest frame, shown first and alone with reduced flashes; its last ember. */
  frameTicks: 10,
  bright: 1,
  ember: 3,
  /** Dark this far round the sprite of a threat over it (px). */
  halo: 4.5,
};

/** By colour index: the floor (amber), the strokes (bone); and the same under a threat. */
export const WARD_COLORS: readonly number[] = [0xffb347, 0xd9d2c0];
export const WARD_SHADED: readonly number[] = [0x0b0d12, 0x3a4558];
const [FLOOR, STROKE] = [0, 1];

/** The pixels of the strokes round (0, 0), in rows, each with its place on the clock (0 = the top, clockwise, < 1). */
const CLOCK: readonly (readonly [number, number, number])[] = (() => {
  const { from, to, strokes, gap } = WARD_LOOK;
  const out: [number, number, number][] = [];
  for (let y = -to; y < to; y++)
    for (let x = -to; x < to; x++) {
      const d = Math.hypot(x + 0.5, y + 0.5);
      if (d < from || d >= to) continue;
      const turn = (Math.atan2(x + 0.5, -(y + 0.5)) / (2 * Math.PI) + 1) % 1;
      const u = (turn * strokes) % 1; // where in its stroke
      if (Math.min(u, 1 - u) * ((2 * Math.PI * d) / strokes) >= gap / 2) out.push([x, y, turn]);
    }
  return out;
})();

/** What is left of the clock round the whole pixel corner (cx, cy); `share`: of the ward's time, 1 = all of it. */
export function wardStrokes(out: PixelBuf, cx: number, cy: number, share: number, alpha: number): void {
  if (!(share > 0)) return;
  for (const [x, y, turn] of CLOCK) if (turn >= 1 - share) out.add(cx + x, cy + y, STROKE!, alpha);
}

/** The floor under the glyph: every whole pixel within `r` px. */
export function wardFloor(out: PixelBuf, cx: number, cy: number, r: number, alpha: number): void {
  const n = Math.ceil(r);
  for (let y = -n; y < n; y++) for (let x = -n; x < n; x++) if (Math.hypot(x + 0.5, y + 0.5) <= r) out.add(cx + x, cy + y, FLOOR!, alpha);
}

/** The frame of the glyph on a ward `age` ticks old; `still`: reduced flashes. */
export const wardFrame = (age: number, still: boolean): number => (still ? WARD_LOOK.bright : (WARD_LOOK.bright + Math.floor(age / WARD_LOOK.frameTicks)) % 4);
