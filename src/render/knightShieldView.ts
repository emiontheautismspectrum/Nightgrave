/**
 * Draws the magic shield of an ARC hero (rules, art and numbers: src/render/knightShield.ts). Part of the FX_V2 layer:
 * FxView creates it, so a production bundle has none of it while the switch is off.
 *
 * ONE Graphics at FX_DEPTH.shield, below 3: under every threat, telegraph, pickup, prop and the hero's own body, wherever
 * they are. A prop over it turns translucent, as over the hero (GameScene.updateTranslucency asks for `box`). Where a
 * threat or a pickup is in front of it the shield goes dark round it, so gold never lies against violet or red.
 */
import type Phaser from 'phaser';
import { heroDef } from '../data/heroes';
import type { SimParams } from '../sim/params';
import type { SimEvent, SimState } from '../sim/state';
import { FX_DEPTH, KeepOut, spriteHalf, stampThreats, type FxControls, type FxModes } from './fxV2';
import { arcGeom, type ArcGeom } from './knightArc';
import {
  bandPixels, bashPixels, collapseK, COLORS, flashing, PixelBuf, SHADED, SHIELD, shieldBob, shieldFill, shieldPhase, shieldPixels, ShieldPose, SHIELD_ART, tickPixels,
  type ShieldArt, type ShieldPhase,
} from './knightShield';

/** Threats near the hero that are looked at one by one (more than there can ever be round him). */
const NEAR = 64;

export class KnightShieldView {
  private readonly g: Phaser.GameObjects.Graphics;
  private readonly pose = new ShieldPose();
  private readonly buf = new PixelBuf();
  /** Hazards on the ground (sigils, runes, beams...) in the coarse grid; projectiles and the pickup one by one. */
  private readonly ground = new KeepOut();
  private readonly nx = new Float32Array(NEAR);
  private readonly ny = new Float32Array(NEAR);
  private readonly nr = new Float32Array(NEAR);
  private near = 0;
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
  private readonly box: [number, number, number, number, number] = [0, 0, 0, 0, -1];

  constructor(scene: Phaser.Scene) {
    this.g = scene.add.graphics().setDepth(FX_DEPTH.shield);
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
  propBox(): [number, number, number, number, number] | null {
    return this.geom ? this.box : null;
  }

  draw(st: SimState, p: SimParams, c: FxControls, m: FxModes): void {
    const h = st.hero;
    const geom = st.alive ? arcGeom(heroDef(st.heroId), h.x, h.y, h.aimX, h.aimY, this.geomBuf) : null;
    const look = (c.flashes ? 1 : 0) | (c.motion ? 2 : 0) | (m.bash === 'off' ? 4 : m.bash === 'quiet' ? 8 : 0);
    if (st.tick === this.drawn && look === this.look && !!geom === !!this.geom) return;
    this.drawn = st.tick;
    this.look = look;
    this.geom = geom;
    this.buf.n = 0;
    if (geom) this.compose(st, p, geom, c, m);
    this.flush();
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
    this.stamp(st, p);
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
    const { box: b, buf } = this;
    b[0] = cx - (art.w >> 1);
    b[1] = cy - (art.h >> 1);
    b[2] = cx + (art.w >> 1);
    b[3] = cy + (art.h >> 1) + 1;
    for (let i = from; i < to; i++) {
      b[0] = Math.min(b[0], buf.x[i]!);
      b[1] = Math.min(b[1], buf.y[i]!);
      b[2] = Math.max(b[2], buf.x[i]! + 1);
      b[3] = Math.max(b[3], buf.y[i]! + 1);
    }
  }

  /** What may be in front of the shield now. */
  private stamp(st: SimState, p: SimParams): void {
    const h = st.hero;
    this.near = 0;
    for (const o of st.projectiles) this.add(h, o.x, o.y, spriteHalf(o.kind));
    if (st.pickup) this.add(h, st.pickup.x, st.pickup.y, 7);
    stampThreats(this.ground, st, p, null, false);
  }

  private add(h: { x: number; y: number }, x: number, y: number, r: number): void {
    if (this.near >= NEAR || Math.abs(x - h.x) > 60 || Math.abs(y - h.y) > 60) return;
    this.nx[this.near] = Math.round(x);
    this.ny[this.near] = Math.round(y);
    this.nr[this.near++] = (r + SHIELD.halo) * (r + SHIELD.halo);
  }

  private threatened(x: number, y: number): boolean {
    for (let i = 0; i < this.near; i++) {
      const dx = x + 0.5 - this.nx[i]!;
      const dy = y + 0.5 - this.ny[i]!;
      if (dx * dx + dy * dy <= this.nr[i]!) return true;
    }
    return this.ground.hit(x, y);
  }

  /** The pixels of the list as whole-pixel runs (equal neighbours in a row become one rectangle). */
  private flush(): void {
    const { g, buf } = this;
    g.clear();
    let col = -1;
    let a = -1;
    let x0 = 0;
    let y0 = 0;
    let w = 0;
    for (let i = 0; i < buf.n; i++) {
      const x = buf.x[i]!;
      const y = buf.y[i]!;
      const c = this.threatened(x, y) ? SHADED[buf.col[i]!]! : buf.col[i]!;
      const alpha = buf.a[i]!;
      const same = c === col && alpha === a;
      if (w > 0 && same && y === y0 && x === x0 + w) {
        w++;
        continue;
      }
      if (w > 0) g.fillRect(x0, y0, w, 1);
      if (!same) g.fillStyle(COLORS[(col = c)]!, (a = alpha));
      x0 = x;
      y0 = y;
      w = 1;
    }
    if (w > 0) g.fillRect(x0, y0, w, 1);
  }

  /** For the test hook (dev / smoke builds): the zone as drawn, or null. */
  info(): { geom: ArcGeom; phase: ShieldPhase; pixels: number; sector: number } | null {
    return this.geom && { geom: this.geom, phase: this.phase, pixels: this.buf.n, sector: this.pose.sector };
  }
}
