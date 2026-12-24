/**
 * The edge markers of the effects look (they come with FX_V2; pure, no Phaser; render-only): the raw list of
 * src/render/edgeMarkers.ts with neighbours merged, and the shapes to draw. The old look draws the raw list itself.
 *
 * THE PROMISE (tests/marker_view.test.ts asserts it on every tick of whole bot runs): every raw marker is drawn, or a
 * drawn marker of its colour with size >= its size lies within `reach` on the same edge of the window. So:
 * - a cluster is a HEAD (a raw marker, drawn at its own place and angle) and members near it; it has the size of its
 *   largest member at once, whoever is the head;
 * - neighbours within `merge` always join. Over the caps the least urgent clusters fold into a more urgent neighbour
 *   within `reach`; one that has none stays, and the cap yields;
 * - a red marker of size 3 and the boss are never folded by a cap (they only join a head within `merge`); a wall's gap
 *   never joins anything (it says WHERE it is safe).
 * No flicker: a member stays with its head until it is out of reach, and a head is replaced only when it is gone, meets
 * a more urgent head, or a member has been a size more urgent for `swapTicks`. A cap never touches a marker that has been
 * drawn for less than `holdTicks` (it would blink), nor gives an older one's place to such a newcomer: it yields for that
 * moment.
 */
import type { ViewRect } from './camera';
import { MARKER_INSET, type EdgeMarker } from './edgeMarkers';

export interface MarkerRules {
  /** Markers of one colour this near along the edge (world px) become one. */
  merge: number;
  /** The farthest a marker may lie from the one that stands for it (reached by folding over a cap and by drifting). */
  reach: number;
  /** Hysteresis (world px): a fold needs this much less than `reach`; an urgent member may drift this much past `merge`. */
  slack: number;
  /** A member must be a size more urgent than its head for this long to take its place. */
  swapTicks: number;
  /** A drawn marker is not folded, nor given an older one's place, before it has been drawn this long. */
  holdTicks: number;
  /** Drawn markers per window edge and in total, where the promise allows it. */
  perEdge: number;
  total: number;
}

export const MARKER_RULES: MarkerRules = { merge: 14, reach: 48, slack: 4, swapTicks: 10, holdTicks: 6, perEdge: 3, total: 5 };

export interface DrawMarker extends EdgeMarker {
  /** How many raw markers it stands for (itself included). */
  count: number;
}

export type Edge = 'left' | 'right' | 'top' | 'bottom';

/** The edge of the window a marker sits on (a corner belongs to its side edge). */
export function edgeOf(m: { x: number; y: number }, v: ViewRect): Edge {
  const l = Math.abs(m.x - v.x0 - MARKER_INSET);
  const r = Math.abs(v.x1 - MARKER_INSET - m.x);
  const t = Math.abs(m.y - v.y0 - MARKER_INSET);
  const b = Math.abs(v.y1 - MARKER_INSET - m.y);
  // (the inset lines are computed twice from the window: equal up to rounding)
  const side = Math.min(l, r);
  if (side <= Math.min(t, b) + 1e-6) return l <= r ? 'left' : 'right';
  return t <= b ? 'top' : 'bottom';
}

/** What the clusters remember from tick to tick, by marker key. */
export class MarkerMemory {
  tick = -1;
  /** Its head, since when it outranks that head (-1: it does not), and since when it is drawn itself (heads). */
  of = new Map<string, { head: string; rise: number; since: number }>();
}

export interface MarkerLive {
  hero: { x: number; y: number };
  tick: number;
  memory: MarkerMemory;
}

interface Node {
  m: EdgeMarker;
  /** Edge and colour: only markers of one lane may stand for each other. */
  lane: string;
  edge: Edge;
  /** Position along the edge. */
  at: number;
  /** Distance of the source from the hero. */
  far: number;
  alone: boolean;
  head: Node;
  rise: number;
  /** Heads: the tick from which this place is drawn, and is it drawn for the first time now? */
  since: number;
  fresh: boolean;
}

/** Most urgent first: size, then the nearest source, then the key (never the order of the list). */
const urgency = (a: Node, b: Node): number => b.m.size - a.m.size || a.far - b.far || (a.m.key < b.m.key ? -1 : a.m.key > b.m.key ? 1 : 0);

/** Merge the raw markers of one tick. Without `live` there is no memory: every cluster is formed afresh. */
export function clusterMarkers(markers: readonly EdgeMarker[], rect: ViewRect, rules: MarkerRules, live?: MarkerLive): DrawMarker[] {
  // (without a hero position the middle of the window stands in for it: the camera follows the hero)
  const hero = live?.hero ?? { x: (rect.x0 + rect.x1) / 2, y: (rect.y0 + rect.y1) / 2 };
  const memory = live?.memory;
  const tick = live?.tick ?? 0;
  if (memory && tick < memory.tick) memory.of.clear(); // a new run
  const nodes = markers.map((m): Node => {
    const edge = edgeOf(m, rect);
    const n = { m, edge, lane: edge + m.color, at: edge === 'left' || edge === 'right' ? m.y : m.x, far: Math.hypot(m.sx - hero.x, m.sy - hero.y), alone: m.key.startsWith('g'), rise: -1, since: tick, fresh: true } as Node;
    n.head = n;
    return n;
  });
  nodes.sort(urgency);

  const heads = new Set<Node>();
  const gap = (a: Node, b: Node): number => (a.lane === b.lane && !a.alone && !b.alone ? Math.abs(a.at - b.at) : Infinity);
  const urgent = (n: Node): boolean => n.m.key === 'b' || (n.m.color === 'red' && n.m.size === 3);
  /** How far a member may drift from its head before it leaves it. */
  const leash = (n: Node): number => (urgent(n) ? rules.merge + rules.slack : rules.reach);
  const nearest = (n: Node, max: number, ok: (h: Node) => boolean = () => true): Node | null => {
    let best: Node | null = null;
    for (const h of heads) if (h !== n && gap(n, h) <= max && ok(h) && (!best || gap(n, h) < gap(n, best) || (gap(n, h) === gap(n, best) && urgency(h, best) < 0))) best = h;
    return best;
  };
  const membersOf = (h: Node): Node[] => nodes.filter((n) => n.head === h);
  const join = (n: Node, h: Node): void => {
    n.head = h;
    n.rise = -1;
  };
  /**
   * Give every node of the list (most urgent first) a head: a near one, or itself. Nodes that lost the same head stay
   * together: the first one's new head is the others' too, as far as the leash goes (no swarm of short-lived markers).
   */
  const settle = (list: Node[], lost: (n: Node) => string | undefined): void => {
    const heirs = new Map<string, Node>();
    for (const n of list) {
      const from = lost(n);
      const heir = from === undefined ? undefined : heirs.get(from);
      const h = heir && gap(n, heir) <= leash(n) ? heir : nearest(n, rules.merge);
      join(n, h ?? n);
      if (!h) heads.add(n);
      if (from !== undefined && !heir) heirs.set(from, n.head);
    }
  };
  /** `h` stops being a head and joins `to`; the members that `to` does not reach look for another one. */
  const dissolve = (h: Node, to: Node): void => {
    const all = membersOf(h);
    heads.delete(h);
    heads.add(to);
    join(to, to);
    const lost: Node[] = [];
    for (const n of all) if (n !== to) gap(n, to) <= leash(n) ? join(n, to) : lost.push(n);
    settle(lost, () => h.m.key);
  };

  // 1. who was together stays together, as long as the head is there and in reach; the others look for a head
  const old = new Map<string, Node>();
  if (memory)
    for (const n of nodes)
      if (memory.of.get(n.m.key)?.head === n.m.key && !old.has(n.m.key)) {
        old.set(n.m.key, n);
        n.since = memory.of.get(n.m.key)!.since;
        n.fresh = false;
        heads.add(n);
      }
  settle(
    nodes.filter((n) => {
      if (heads.has(n)) return false;
      const was = memory?.of.get(n.m.key);
      const h = was && old.get(was.head);
      if (!h || gap(n, h) > leash(n)) return true;
      n.head = h;
      n.rise = was.rise;
      return false;
    }),
    (n) => memory?.of.get(n.m.key)?.head,
  );
  // 2. a member that has outranked its head long enough takes its place
  for (const n of nodes) n.rise = n.m.size > n.head.m.size ? (n.rise < 0 ? tick : n.rise) : -1;
  for (const h of [...heads]) {
    const next = heads.has(h) ? membersOf(h).find((n) => n.rise >= 0 && tick - n.rise >= rules.swapTicks) : undefined;
    if (!next) continue;
    [next.since, next.fresh] = [h.since, h.fresh];
    dissolve(h, next);
  }
  // 3. heads that have come together merge into the more urgent one
  for (const h of [...heads].sort(urgency).reverse()) {
    const to = nearest(h, rules.merge, (o) => urgency(o, h) < 0);
    if (to) dissolve(h, to);
  }
  // 4. over a cap: the least urgent cluster (of equal ones the youngest) whose every member finds another head in reach
  // that is itself at least as urgent folds, and so on (so a fold never starts a swap)
  const settled = (h: Node): boolean => tick - h.since >= rules.holdTicks;
  const sizeOf = (h: Node): EdgeMarker['size'] => membersOf(h).reduce<EdgeMarker['size']>((s, n) => (n.m.size > s ? n.m.size : s), 1);
  const fold = (edge?: Edge): boolean => {
    const list = [...heads].filter((h) => !edge || h.edge === edge).sort((a, b) => sizeOf(a) - sizeOf(b) || +b.fresh - +a.fresh || b.since - a.since || urgency(b, a));
    for (const h of list) {
      const all = membersOf(h);
      if (h.alone || all.some(urgent) || !(h.fresh || settled(h))) continue;
      const to = all.map((n) => nearest(n, rules.reach - rules.slack, (o) => o !== h && o.m.size >= n.m.size && (h.fresh || settled(o))));
      if (to.some((t) => !t)) continue;
      heads.delete(h);
      all.forEach((n, i) => join(n, to[i]!));
      return true;
    }
    return false;
  };
  const count = (edge: Edge): number => [...heads].filter((h) => h.edge === edge).length;
  for (const edge of ['left', 'right', 'top', 'bottom'] as const) while (count(edge) > rules.perEdge && fold(edge));
  while (heads.size > rules.total && fold());

  if (memory) {
    memory.tick = tick;
    memory.of.clear();
    for (const n of nodes) memory.of.set(n.m.key, { head: n.head.m.key, rise: n.rise, since: n.since });
  }
  // what must not be covered comes last (on top): lethal over parryable, a wall's gap over all; then the most urgent
  const rank = (n: Node): number => (n.alone ? 3 : n.m.color === 'red' ? 2 : n.m.color === 'bone' ? 1 : 0);
  return [...heads].sort((a, b) => rank(a) - rank(b) || sizeOf(a) - sizeOf(b) || urgency(b, a)).map((h) => ({ ...h.m, size: sizeOf(h), count: membersOf(h).length }));
}

// ------------------------------------------------------------------ the look

/** Marker colours (tools/nglib/palette.py): [fill, outline]. The fills are those of the old markers. */
const COLORS: Readonly<Record<EdgeMarker['color'], readonly [number, number]>> = {
  violet: [0x9b6bff, 0x3d2a78],
  red: [0xd12b3a, 0x6e1423],
  bone: [0xd9d2c0, 0x3a4558],
};
/** Side of a pip (world px). */
const PIP = 2;

type Tri = [number, number, number, number, number, number];
export interface MarkerShape {
  tri: Tri;
  outline: Tri;
  /** Top-left corners of the pips. */
  pips: [number, number][];
}

/** The triangle moved outwards by `d` px on every side. */
function grow(t: Tri, d: number): Tri {
  const turn = Math.sign((t[2] - t[0]) * (t[5] - t[1]) - (t[4] - t[0]) * (t[3] - t[1]));
  const side = (i: number): [number, number, number] => {
    const [ax, ay, bx, by] = [t[i % 6]!, t[(i + 1) % 6]!, t[(i + 2) % 6]!, t[(i + 3) % 6]!];
    const l = Math.hypot(bx - ax, by - ay);
    const [nx, ny] = [(turn * (by - ay)) / l, (turn * (ax - bx)) / l];
    return [nx, ny, nx * ax + ny * ay + d]; // nx * x + ny * y = c, moved out by d
  };
  const out: number[] = [];
  for (const i of [0, 2, 4]) {
    const [a, b, c] = side(i + 4);
    const [e, f, g] = side(i);
    const det = a * f - b * e;
    out.push((c * f - b * g) / det, (a * g - c * e) / det);
  }
  return out as Tri;
}

/** One marker: the old triangle, a 1 px darker outline, and a pip (two for three or more) behind it when it is merged. */
export function markerShape(m: DrawMarker): MarkerShape {
  const len = 3 + m.size * 2;
  const w = 1.5 + m.size;
  const dx = Math.cos(m.ang);
  const dy = Math.sin(m.ang);
  const r = Math.round;
  const tri: Tri = [
    r(m.x + dx * len * 0.6), r(m.y + dy * len * 0.6),
    r(m.x - dx * len * 0.4 - dy * w), r(m.y - dy * len * 0.4 + dx * w),
    r(m.x - dx * len * 0.4 + dy * w), r(m.y - dy * len * 0.4 - dx * w),
  ];
  const back = len * 0.4 + 3.5;
  const pips = (m.count > 2 ? [-2.5, 2.5] : m.count > 1 ? [0] : []).map((k): [number, number] => [r(m.x - dx * back - dy * k - PIP / 2), r(m.y - dy * back + dx * k - PIP / 2)]);
  return { tri, outline: grow(tri, 1), pips };
}

/** What the markers are drawn with (Phaser's Graphics). */
export interface MarkerPen {
  fillStyle(color: number, alpha: number): unknown;
  fillTriangle(x0: number, y0: number, x1: number, y1: number, x2: number, y2: number): unknown;
  fillRect(x: number, y: number, w: number, h: number): unknown;
}

/** Still pictures: nothing pulses or moves by itself, so EFFECTS LOW and REDUCED FLASHES have nothing to change. */
export function drawMarkers(g: MarkerPen, list: readonly DrawMarker[]): void {
  for (const m of list) {
    const { tri, outline, pips } = markerShape(m);
    const [fill, edge] = COLORS[m.color];
    g.fillStyle(edge, 1);
    g.fillTriangle(...outline);
    for (const [x, y] of pips) g.fillRect(x - 1, y - 1, PIP + 2, PIP + 2);
    g.fillStyle(fill, 1);
    g.fillTriangle(...tri);
    for (const [x, y] of pips) g.fillRect(x, y, PIP, PIP);
  }
}
