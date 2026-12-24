/**
 * Draws the Monk's palm (rules, places and numbers: src/render/monkPalm.ts, the drawings: palmArt.ts). GameScene creates it
 * for a run whose hero has `parryLook: 'palm'` (src/render/heroViews.ts), whatever the effects layer and the settings are:
 * with low effects or reduced flashes it is steadier, never hidden. Everything is a function of the sim's ticks: a paused
 * run is frozen.
 *
 * ONE Graphics below every threat, telegraph, pickup, prop and the hero; a prop over a parry turns translucent. The hand
 * goes dark round a threat in front of it and round the place where a shot just died, so its spark can be seen on white.
 */
import type Phaser from 'phaser';
import type { SimParams } from '../sim/params';
import { parryActiveTicks, parryCooldownLeft } from '../sim/sim';
import type { SimEvent, SimState } from '../sim/state';
import { endTick, FloorInk, type FloorBox, type ParryPhase } from './heroPixels';
import { zoneGeom, type ArcGeom } from './knightArc';
import { PALM, palmAge, palmBox, PALM_COLORS, palmLinger, palmPixels, PALM_READY, PALM_SHADED, PalmStrike, PALM_WAIT } from './monkPalm';
import type { LabelAvoid } from './multFeedback';

/** Places where shots died that are remembered at once (a pulse destroys at most eight; the knots and rings it cuts come on top). */
const DEATHS = 16;

export class PalmView {
  private readonly g: Phaser.GameObjects.Graphics;
  private readonly ink: FloorInk;
  private readonly strike = new PalmStrike();
  private readonly geomBuf: ArcGeom = { cx: 0, cy: 0, r: 0, start: 0, end: 0 };
  private readonly tickBuf: ArcGeom = { cx: 0, cy: 0, r: 0, start: 0, end: 0 };
  private geom: ArcGeom | null = null;
  private phase: ParryPhase = 'idle';
  /** The aim the two ticks show (NaN = none yet). */
  private angle = NaN;
  /** Where shots died lately: x, y, tick (a ring, no garbage). */
  private readonly deaths = new Float64Array(DEATHS * 3);
  private deathNext = 0;
  /** What was drawn last: nothing is drawn again while none of it changes (a pause, a faster display). */
  private drawn = -1;
  private look = -1; // (settings: above 0 = steady)
  private readonly box: FloorBox = [0, 0, 0, 0, -1];

  constructor(scene: Phaser.Scene) {
    this.g = scene.add.graphics().setDepth(PALM.depth);
    this.ink = new FloorInk(this.g, PALM_COLORS, PALM_SHADED, PALM.halo, true);
    this.deaths.fill(-1e9);
  }

  /** A new run: nothing of the old one stays. */
  reset(): void {
    this.angle = NaN;
    this.strike.reset();
    this.deaths.fill(-1e9);
    this.drawn = -1;
    this.geom = null;
    this.phase = 'idle';
    this.g.clear();
  }

  destroy(): void {
    this.g.destroy();
  }

  /** Once per sim tick, before its events: a slow display must not miss the tick of a press. */
  tick(st: SimState, p: SimParams): void {
    this.strike.follow(st, p);
    this.turn(Math.atan2(st.hero.aimY, st.hero.aimX));
    this.phase = !st.alive ? 'idle' : this.phaseOf(st, p, this.look > 0);
  }

  onEvent(e: SimEvent, st: SimState): void {
    if (e.type !== 'parry_hit') return;
    const i = this.deathNext * 3;
    this.deaths[i] = e.x;
    this.deaths[i + 1] = e.y;
    this.deaths[i + 2] = st.tick;
    this.deathNext = (this.deathNext + 1) % DEATHS;
  }

  /** `pulse` exactly while the sim parries; then `collapse` as long as the hand lies there and dissolves, also if the parry is ready again at once (a cracked shell). */
  private phaseOf(st: SimState, p: SimParams, steady: boolean): ParryPhase {
    const over = palmAge(st) - parryActiveTicks(st, p);
    return over < 0 ? 'pulse' : over < palmLinger(steady) ? 'collapse' : 'idle';
  }

  /** The place of a parry's hand, for the props in front of it; null = there is none. */
  propBox(): FloorBox | null {
    return this.geom && this.phase !== 'idle' ? palmBox(this.strike, this.box) : null;
  }

  /** Bone and amber labels cannot be read on a white hand: they keep clear of it (but first of the shots and of each other). */
  labelsClear(avoid: LabelAvoid[]): void {
    if (this.phase === 'idle') return;
    const [x0, y0, x1, y1] = palmBox(this.strike, this.box);
    avoid.push({ x: (x0 + x1) / 2, y: (y0 + y1) / 2, w: x1 - x0 - 8, r: (y1 - y0) / 2 - 4, n: 0.5 });
  }

  /** `soft`: reduced flashes or reduced motion; `low`: low effects. */
  draw(st: SimState, p: SimParams, soft: boolean, low: boolean): void {
    const h = st.hero;
    const geom = st.alive ? zoneGeom(p, h.x, h.y, h.aimX, h.aimY, this.geomBuf) : null;
    const look = (soft ? 1 : 0) | (low ? 2 : 0);
    if (st.tick === this.drawn && look === this.look && !!geom === !!this.geom) return;
    this.drawn = st.tick;
    this.look = look;
    this.geom = geom;
    this.ink.buf.n = 0;
    if (geom) this.compose(st, p, geom, soft, low);
    this.ink.flush();
  }

  private compose(st: SimState, p: SimParams, g: ArcGeom, soft: boolean, low: boolean): void {
    const steady = soft || low;
    const age = palmAge(st);
    if (Number.isNaN(this.angle)) this.tick(st, p); // (the first picture of a run comes before its first tick)
    this.phase = this.phaseOf(st, p, steady);
    // (the ticks are where he is, a spent hand where he struck: threats that move over it are looked up on every tick)
    const hand = this.phase === 'idle' ? st.hero : this.strike;
    this.ink.stamp(st, p, st.hero.x, st.hero.y, hand.x, hand.y);
    for (let i = 0; i < DEATHS * 3 && !low; i += 3) {
      const k = (st.tick - this.deaths[i + 2]!) / PALM.spark;
      if (k >= 0 && k < 1) this.ink.mark(this.deaths[i]!, this.deaths[i + 1]!, PALM.sparkFrom + (PALM.sparkTo - PALM.sparkFrom) * k);
    }
    if (this.phase !== 'idle')
      palmPixels(this.ink.buf, this.strike, age, Math.max(0, age - parryActiveTicks(st, p) + 1), steady, soft ? PALM.soft : PALM.opacity);
    if (this.phase !== 'pulse') this.ticks(st, p, g);
  }

  /** The two ticks hold the aim they show until it is clearly another one: they never tremble by a pixel. */
  private turn(aim: number): void {
    const off = Math.abs(aim - this.angle);
    if (!(Math.min(off, 2 * Math.PI - off) <= PALM.turn)) this.angle = aim;
  }

  /** At rest: they move with the body, whole pixel by whole pixel (the zone itself is `g`). */
  private ticks(st: SimState, p: SimParams, g: ArcGeom): void {
    const half = (g.end - g.start) / 2;
    const t = this.tickBuf;
    t.cx = Math.round(st.hero.x);
    t.cy = Math.round(st.hero.y);
    t.r = g.r;
    const wait = parryCooldownLeft(st, p) > 0;
    const col = wait ? PALM_WAIT : PALM_READY;
    const alpha = wait ? PALM.tickDim : PALM.tick;
    endTick(this.ink.buf, t, this.angle - half, PALM.tickPx, col, alpha);
    endTick(this.ink.buf, t, this.angle + half, PALM.tickPx, col, alpha);
  }

  /** For the tests and the test hook (dev / smoke builds): the zone and the strike as drawn, or null. */
  info(): { geom: ArcGeom; phase: ParryPhase; pixels: number; sector: number } | null {
    return this.geom && { geom: this.geom, phase: this.phase, pixels: this.ink.buf.n, sector: this.strike.sector };
  }
}
