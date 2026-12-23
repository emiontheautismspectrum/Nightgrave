/**
 * Draws the Monk's palm (rules, shape and numbers: src/render/monkPalm.ts). GameScene creates it for a run whose hero has
 * `parryLook: 'palm'` (src/render/heroViews.ts), whatever the effects layer and the settings are: with low effects or
 * reduced flashes it is steadier, never hidden. Everything is a function of the sim state: a paused run is frozen.
 *
 * ONE Graphics below every threat, telegraph, pickup, prop and the hero; a prop over a parry turns translucent.
 */
import type Phaser from 'phaser';
import type { SimParams } from '../sim/params';
import { parryCooldownLeft } from '../sim/sim';
import type { SimState } from '../sim/state';
import { collapseShare, endTick, FloorInk, parryPhase, pixelBox, type FloorBox, type ParryPhase } from './heroPixels';
import { zoneGeom, type ArcGeom } from './knightArc';
import { echoPixels, PALM, palmAge, PALM_COLORS, palmPixels, PALM_SHADED, PALM_TICK, thumbSide } from './monkPalm';

export class PalmView {
  private readonly g: Phaser.GameObjects.Graphics;
  private readonly ink: FloorInk;
  private readonly geomBuf: ArcGeom = { cx: 0, cy: 0, r: 0, start: 0, end: 0 };
  private readonly tickBuf: ArcGeom = { cx: 0, cy: 0, r: 0, start: 0, end: 0 };
  private geom: ArcGeom | null = null;
  private phase: ParryPhase = 'idle';
  /** The aim the two ticks show (NaN = none yet); which way the hand of the current parry is mirrored. */
  private angle = NaN;
  private side = 1;
  private pressed = NaN;
  /** What was drawn last: nothing is drawn again while none of it changes (a pause, a faster display). */
  private drawn = -1;
  private look = -1;
  private readonly box: FloorBox = [0, 0, 0, 0, -1];

  constructor(scene: Phaser.Scene) {
    this.g = scene.add.graphics().setDepth(PALM.depth);
    this.ink = new FloorInk(this.g, PALM_COLORS, PALM_SHADED, PALM.halo);
  }

  /** A new run: nothing of the old one stays. */
  reset(): void {
    this.angle = NaN;
    this.pressed = NaN;
    this.drawn = -1;
    this.geom = null;
    this.g.clear();
  }

  destroy(): void {
    this.g.destroy();
  }

  /** The place of a parry's hand, for the props in front of it; null = there is none. */
  propBox(): FloorBox | null {
    return this.geom && this.phase !== 'idle' ? this.box : null;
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
    const h = st.hero;
    const { buf } = this.ink;
    this.ink.stamp(st, p, h.x, h.y);
    if (this.pressed !== h.parryStart) {
      this.pressed = h.parryStart;
      this.side = thumbSide(h.aimX); // held for the whole parry: the hand never turns over in it
    }
    const phase = (this.phase = parryPhase(st, p, PALM.collapseTicks));
    if (phase === 'pulse') {
      const alpha = soft ? PALM.soft : PALM.opacity;
      palmPixels(buf, g, this.side, 1, alpha, false);
      // it is whole from the first tick on (the sim parries from the first tick on): its growth is drawn over it
      const age = palmAge(st);
      if (!soft && !low) PALM.echoes.forEach((k, i) => (age <= i + 1 ? echoPixels(buf, g, this.side, k, PALM.echo * (1 - 0.2 * age)) : 0));
    } else {
      if (phase === 'collapse') {
        const k = collapseShare(st, p, PALM.collapseTicks);
        palmPixels(buf, g, this.side, 1 - (1 - PALM.shrunk) * k, PALM.collapse * (soft ? 0.6 : 1) * (1 - k), true);
      }
      this.ticks(st, p, g);
    }
    if (phase === 'idle') return;
    this.box[0] = this.box[1] = Infinity;
    this.box[2] = this.box[3] = -Infinity;
    pixelBox(this.box, buf, 0, buf.n);
  }

  /** At rest: they move with the body, whole pixel by whole pixel, and hold the aim (the zone itself is `g`). */
  private ticks(st: SimState, p: SimParams, g: ArcGeom): void {
    const aim = (g.start + g.end) / 2;
    const off = Math.abs(aim - this.angle);
    if (!(Math.min(off, 2 * Math.PI - off) <= PALM.turn)) this.angle = aim;
    const half = (g.end - g.start) / 2;
    const t = this.tickBuf;
    t.cx = Math.round(st.hero.x);
    t.cy = Math.round(st.hero.y);
    t.r = g.r;
    const alpha = parryCooldownLeft(st, p) > 0 ? PALM.tickDim : PALM.tick;
    endTick(this.ink.buf, t, this.angle - half, PALM.tickPx, PALM_TICK, alpha);
    endTick(this.ink.buf, t, this.angle + half, PALM.tickPx, PALM_TICK, alpha);
  }

  /** For the tests and the test hook (dev / smoke builds): the zone as drawn, or null. */
  info(): { geom: ArcGeom; phase: ParryPhase; pixels: number } | null {
    return this.geom && { geom: this.geom, phase: this.phase, pixels: this.ink.buf.n };
  }
}
