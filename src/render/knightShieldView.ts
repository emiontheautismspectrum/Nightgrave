/**
 * Draws the magic shield of an ARC hero (rules, art and numbers: src/render/knightShield.ts). Part of the FX_V2 layer:
 * FxView creates it, so a production bundle has none of it while the switch is off.
 *
 * ONE Graphics at FX_DEPTH.shield, below 3: under every threat, telegraph, pickup, prop and the hero's own body, wherever
 * they are. A prop over it turns translucent, as over the hero (GameScene.updateTranslucency asks for `box`). Where a
 * threat or a pickup is in front of it the shield goes dark round it, so gold never lies against violet or red.
 */
import type Phaser from 'phaser';
import type { SimParams } from '../sim/params';
import type { SimEvent, SimState } from '../sim/state';
import { FX_DEPTH, type FxControls, type FxModes } from './fxV2';
import { FloorInk, pixelBox, type FloorBox } from './heroPixels';
import { ownView } from './heroViews';
import { zoneGeom, type ArcGeom } from './knightArc';
import {
  bandPixels, bashPixels, collapseK, COLORS, flashing, SHADED, SHIELD, shieldBob, shieldFill, shieldPhase, shieldPixels, ShieldPose, SHIELD_ART, tickPixels,
  type ShieldArt, type ShieldPhase,
} from './knightShield';

export class KnightShieldView {
  private readonly g: Phaser.GameObjects.Graphics;
  private readonly pose = new ShieldPose();
  private readonly ink: FloorInk;
  private readonly buf;
  private readonly geomBuf: ArcGeom = { cx: 0, cy: 0, r: 0, start: 0, end: 0 };
  private readonly tickBuf: ArcGeom = { cx: 0, cy: 0, r: 0, start: 0, end: 0 };
  private geom: ArcGeom | null = null;
  private phase: ShieldPhase = 'idle';
  /** The bash of the current pulse: the tick of its first kill (-1 = none yet) and its direction. */
  private bashAt = -1;
  private bashAngle = 0;
  /** What was drawn last: nothing is drawn again while none of it changes (a pause, a faster display). */
  private drawn = -1;
  private look = -1;
  private readonly box: FloorBox = [0, 0, 0, 0, -1];

  constructor(scene: Phaser.Scene) {
    this.g = scene.add.graphics().setDepth(FX_DEPTH.shield);
    this.ink = new FloorInk(this.g, COLORS, SHADED.map((i) => COLORS[i]!), SHIELD.halo);
    this.buf = this.ink.buf;
  }

  /** A new run: nothing of the old one stays. */
  reset(): void {
    this.pose.reset();
    this.bashAt = -1;
    this.drawn = -1;
    this.geom = null;
    this.g.clear();
  }

  /** (A knot burnt by a trail ends in the same words as a parried one: a burning trail is no bash.) */
  onEvent(e: SimEvent, st: SimState): void {
    if (e.type === 'parry_start') this.bashAt = -1;
    else if ((e.type === 'parry_hit' || (e.type === 'knot_end' && e.how === 'parry' && !st.trail.length)) && this.bashAt < 0) {
      this.bashAt = st.tick;
      this.bashAngle = Math.atan2(st.hero.aimY, st.hero.aimX);
    }
  }

  tick(st: SimState): void {
    this.pose.tick(st.hero.aimX, st.hero.aimY);
  }

  /** The place of the shield and of its band, for the props in front of it (base -1: every prop is); null = no shield. */
  propBox(): FloorBox | null {
    return this.geom ? this.box : null;
  }

  /** `ram`: the shield is ahead of him in a dash (dashFx.ts), so there is none here: never two. */
  draw(st: SimState, p: SimParams, c: FxControls, m: FxModes, ram: boolean): void {
    const h = st.hero;
    const geom = st.alive && !ram && ownView(st.heroId).parryLook === 'shield' ? zoneGeom(p, h.x, h.y, h.aimX, h.aimY, this.geomBuf) : null;
    const look = (c.flashes ? 1 : 0) | (c.motion ? 2 : 0) | (m.bash === 'off' ? 4 : m.bash === 'quiet' ? 8 : 0);
    if (st.tick === this.drawn && look === this.look && !!geom === !!this.geom) return;
    this.drawn = st.tick;
    this.look = look;
    this.geom = geom;
    this.buf.n = 0;
    if (geom) this.compose(st, p, geom, c, m);
    this.ink.flush();
  }

  private compose(st: SimState, p: SimParams, g: ArcGeom, c: FxControls, m: FxModes): void {
    const h = st.hero;
    const { pose, buf } = this;
    if (pose.sector < 0) this.tick(st); // drawn before the first tick of the run
    const phase = (this.phase = shieldPhase(st, p));
    const half = (g.end - g.start) / 2;
    const art = SHIELD_ART[pose.sector]!;
    const cx = Math.round(h.x) + pose.x;
    const cy = Math.round(h.y) + pose.y;
    this.ink.stamp(st, p, h.x, h.y);
    if (phase === 'pulse') {
      bandPixels(buf, g, half, g.r, c.flashes ? SHIELD.bandSoft : SHIELD.band, !c.flashes && flashing(st), false);
      this.place(cx, cy, art, 0, buf.n);
    } else {
      // at rest the ticks move with the body, whole pixel by whole pixel, and hold the aim: the zone itself is `g`
      const t = this.tickBuf;
      t.cx = Math.round(h.x);
      t.cy = Math.round(h.y);
      t.r = g.r;
      tickPixels(buf, t, pose.angle - half, SHIELD.tickAlpha);
      tickPixels(buf, t, pose.angle + half, SHIELD.tickAlpha);
      const from = buf.n;
      const k = phase === 'collapse' ? collapseK(st, p) : 1;
      if (k < 1) bandPixels(buf, g, half * (1 - 0.75 * k), g.r - 4 * k, (c.flashes ? SHIELD.collapseSoft : SHIELD.collapse) * (1 - k), false, true);
      this.place(cx, cy, art, from, buf.n);
      // the shield is back in the second half of the collapse
      const back = Math.max(0, 2 * k - 1);
      if (back > 0) shieldPixels(buf, art, cx, cy + shieldBob(st.tick, c.motion), shieldFill(st, p), SHIELD.opacity * back);
    }
    const age = st.tick - this.bashAt;
    if (this.bashAt >= 0 && age >= 0 && age < SHIELD.bashTicks && m.bash !== 'off') bashPixels(buf, h.x, h.y, this.bashAngle, g.r, age, m.bash === 'full', phase === 'pulse');
  }

  /** The box of the shield (where it would be without the bob: a prop must not fade in and out with it) and of the band's pixels. */
  private place(cx: number, cy: number, art: ShieldArt, from: number, to: number): void {
    const b = this.box;
    b[0] = cx - (art.w >> 1);
    b[1] = cy - (art.h >> 1);
    b[2] = cx + (art.w >> 1);
    b[3] = cy + (art.h >> 1) + 1;
    pixelBox(b, this.buf, from, to);
  }

  /** For the test hook (dev / smoke builds): the zone as drawn, or null. */
  info(): { geom: ArcGeom; phase: ShieldPhase; pixels: number; sector: number } | null {
    return this.geom && { geom: this.geom, phase: this.phase, pixels: this.buf.n, sector: this.pose.sector };
  }
}
