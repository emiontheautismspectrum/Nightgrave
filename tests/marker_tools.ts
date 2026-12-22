/**
 * Bot runs seen through the zoomed phone camera, tick by tick, for tests/marker_view.test.ts and
 * tools/bot/marker_report.ts: the marker list the old code draws, the window and the hero. Not part of the game.
 */
import type { Features } from '../src/data/features';
import type { HeroId } from '../src/data/heroes';
import { PORTRAIT } from '../src/data/view';
import { FollowCam, type ViewRect } from '../src/render/camera';
import { edgeMarkers, type EdgeMarker } from '../src/render/edgeMarkers';
import { edgeOf, type DrawMarker } from '../src/render/markerView';
import { portraitLayout } from '../src/render/portraitLayout';
import type { ForceAttack } from '../src/sim/boss';
import { Sim } from '../src/sim/sim';
import type { BossKind } from '../src/sim/state';
import { portraitGameSize } from '../src/web/screen';
import { immortalStep } from '../tools/bot/immortal';
import { SkilledBot } from './skilled';

/** CSS viewport and devicePixelRatio of real phones in portrait. */
export const PHONES: Readonly<Record<string, readonly [number, number, number]>> = {
  'iPhone 14': [390, 844, 3], 'Pixel 7': [412, 915, 2.625], '375x667': [375, 667, 2], '360x800': [360, 800, 3],
};

/** The follow camera of a phone's portrait run (the numbers GameScene uses). */
export function phoneCam(name: string): FollowCam {
  const [vw, vh, dpr] = PHONES[name]!;
  const P = portraitGameSize(vw, vh, dpr);
  const L = portraitLayout(P.w, P.h, P.k, dpr, false);
  return new FollowCam({ viewW: L.view.w / L.zoom, viewH: L.view.h / L.zoom, worldW: 480, worldH: 270, deadZone: PORTRAIT.deadZone, lead: PORTRAIT.lead, follow: PORTRAIT.follow, followReduced: PORTRAIT.followReduced });
}

export interface MarkerRun {
  seed: number;
  hero: HeroId;
  ticks: number;
  phone?: string;
  startWave?: number;
  features?: Features;
  firstBoss?: BossKind;
  forceAttack?: ForceAttack;
  /** The run goes on after a death (the killer is taken away): whole boss fights. */
  immortal?: boolean;
  /** Stop once the first boss is beaten. */
  oneFight?: boolean;
  reduced?: boolean;
}

export interface MarkerTick {
  tick: number;
  rect: ViewRect;
  hero: { x: number; y: number };
  /** What the old code draws. */
  raw: EdgeMarker[];
  boss: boolean;
}

/** Every tick of one bot run, as the phone's camera sees it. */
export function* markerTicks(r: MarkerRun): Generator<MarkerTick> {
  const sim = new Sim(r.seed, 'hard', {
    hero: r.hero, ...(r.startWave ? { startWave: r.startWave } : {}), ...(r.features ? { features: r.features } : {}),
    ...(r.firstBoss ? { firstBoss: r.firstBoss } : {}), ...(r.forceAttack ? { forceAttack: r.forceAttack } : {}),
  });
  const bot = new SkilledBot(r.seed);
  const cam = phoneCam(r.phone ?? 'iPhone 14');
  const s = sim.state;
  cam.reset(s.hero.x, s.hero.y);
  let last = { x: s.hero.x, y: s.hero.y };
  while (s.alive && s.tick < r.ticks && !(r.oneFight && s.bossesDefeated > 0)) {
    const h = s.hero;
    const mv = Math.hypot(h.x - last.x, h.y - last.y);
    cam.step(1000 / 60, h.x, h.y, mv > 0.3 ? { x: (h.x - last.x) / mv, y: (h.y - last.y) / mv } : null, !!r.reduced);
    last = { x: h.x, y: h.y };
    const rect = cam.rect();
    yield { tick: s.tick, rect, hero: last, raw: edgeMarkers(s, sim.params, rect, PORTRAIT.horizonTicks), boss: !!s.boss };
    if (r.immortal) immortalStep(sim, bot.input(sim), () => {});
    else sim.step(bot.input(sim));
  }
}

/** Distance between two markers along the edge they share (Infinity on different edges). */
export function alongEdge(a: EdgeMarker, b: EdgeMarker, rect: ViewRect): number {
  const e = edgeOf(a, rect);
  if (e !== edgeOf(b, rect)) return Infinity;
  return Math.abs(e === 'left' || e === 'right' ? a.y - b.y : a.x - b.x);
}

/**
 * THE FAIRNESS INVARIANT: every marker the old code draws is drawn itself at its own or a larger size, or a drawn marker
 * of its colour with size >= its size lies within `reach` on the same edge. Returns the markers for which it fails.
 */
export function hidden(raw: EdgeMarker[], drawn: DrawMarker[], rect: ViewRect, reach: number): EdgeMarker[] {
  return raw.filter((m) => !drawn.some((d) => d.color === m.color && d.size >= m.size && ((d.key === m.key && d.x === m.x && d.y === m.y) || alongEdge(m, d, rect) <= reach)));
}
