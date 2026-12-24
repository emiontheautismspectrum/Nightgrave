/**
 * A boss body never hides a threat or the hero (pure: no Phaser; render-only, it reads places and depths and nothing else).
 *
 * A body is a tall sprite: the Toller and the Thorn Mother stand on their hem, 38 and 42 px below the point their shots leave
 * from, and the Eye hovers over everything. Sorted like a prop such a body covers its own shots, and a hero who stands in
 * front of its middle. So the body keeps its place among the props, and what must be read (every shot, bloom, hedge, knot,
 * sigil and caster) and the hero come just over it as soon as they are near it. Where a shot flies does not matter, only
 * where it is.
 *
 * It is information, not an effect: no setting and no automatic drop takes it away. The constant exists for
 * tests/dark_look.test.ts, which draws the game of 0.10.0.
 */
export const OVER_BOSS = true;

/**
 * How near a body (px between the two pictures) something is lifted. The bigger reach of what may lie over something else
 * keeps the order where it matters: over a lifted sigil or caster (`floor`, up to 32 px wide) the hero is lifted too, and near a lifted hero (at
 * most 28 px) every shot is. The one exception errs on the side of the threat: a shot near a body, over a hero who is just too far
 * from it, is drawn over him also when it is behind him.
 */
export const REACH = { floor: 1, hero: 34, shot: 64 } as const;

/**
 * The depth of something near a body of depth `top`: all that lay under it moves into the one step above it, in the same order as
 * before (depths of the y-sorted world are at least 3), and what lay higher stays.
 */
export const liftOver = (depth: number, top: number): number => (depth >= top + 1 ? depth : top + depth / (top + 1));

/** A picture on the screen: [x0, y0, x1, y1] and its depth. */
export interface Body {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  depth: number;
}
type Placed = { x: number; y: number; width: number; height: number; originX: number; originY: number; depth: number };

/** The whole frame of a sprite (never its opaque part: so it holds for every pose). */
export function bodyOf(o: Placed): Body {
  const [x0, y0] = [o.x - o.width * o.originX, o.y - o.height * o.originY];
  return { x0, y0, x1: x0 + o.width, y1: y0 + o.height, depth: o.depth };
}

/** The depth of the highest body within `reach` px of the picture `o`, or -1. */
export function bodyNear(bodies: readonly Body[], o: Placed, reach: number): number {
  const [x0, y0] = [o.x - o.width * o.originX - reach, o.y - o.height * o.originY - reach];
  const [x1, y1] = [x0 + o.width + 2 * reach, y0 + o.height + 2 * reach];
  let top = -1;
  for (const b of bodies) if (b.x0 < x1 && b.x1 > x0 && b.y0 < y1 && b.y1 > y0 && b.depth > top) top = b.depth;
  return top;
}
