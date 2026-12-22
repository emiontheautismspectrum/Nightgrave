/**
 * The FX_V2 layer (docs/ASSETS_SPEC.md "Effects v2"): draws the new effects from sim state and events. Render-only: it
 * reads the sim and never writes it. GameScene creates it only when FX_V2 is on (or for ?fx=2 in the dev preview);
 * otherwise this file is dead code. The rules that keep threats readable are in fxV2.ts (depths, the keep-out grid).
 *
 * Time = sim ticks (a paused run is frozen); after the death the embers go on by frame time. Everything is pooled:
 * sprites are created once, particles live in typed arrays, one Graphics object draws the small pixels.
 */
import type Phaser from 'phaser';
import { RUNES } from '../data/arena';
import { isDashing } from '../sim/sim';
import type { SimParams } from '../sim/params';
import type { SimEvent, SimState } from '../sim/state';
import { ARENA_PROPS, ATLAS, frame, type SpriteName } from './assets';
import { bossLook, useNewBossArt } from './bossArt';
import {
  FX, FX_COL, FX_DEPTH, FxDice, fogLane, fxModes, glowFrame, KeepOut, nearMiss, Particles, P_FADE, P_FALL, P_MOTE, P_TOP, PICKUP_DEPTH, pulseShape,
  spriteHalf, stampThreats, type FxControls, type FxModes,
} from './fxV2';

type Img = Phaser.GameObjects.Image;

/** What the layer needs of the scene besides sim state. */
export interface FxHost {
  /** The three controls, as GameScene applies them (the automatic drop to low effects included). */
  controls: () => FxControls;
  /** The visible part of the world (the arena, or the camera window of the zoomed portrait view). */
  view: () => { x0: number; y0: number; x1: number; y1: number };
}

export class FxView {
  private readonly parts = new Particles();
  private readonly keep = new KeepOut();
  private readonly dice = new FxDice();
  /** Small bright pixels: under every threat. */
  private readonly g: Phaser.GameObjects.Graphics;
  private readonly edge: Phaser.GameObjects.Graphics;
  private readonly glows: Img[] = [];
  private readonly heroGlow: Img;
  private readonly banks: { img: Img; x: number; y: number; v: number }[] = [];
  private readonly lights: Img[] = [];
  private readonly details: Img[] = [];
  private modes: FxModes = fxModes({ low: false, flashes: false, motion: false });
  /** The layer's clock (ticks), its value when the state was last drawn, and the frame time left after a death. */
  private now = 0;
  private rest = 0;
  private edgeAt = -1000;
  private edgeK = 0;
  private windSeen = -1;
  /** Expanding rings (a fixed pool). */
  private readonly rings = Array.from({ length: FX.rings }, () => ({ at: -1, ticks: 1, x: 0, y: 0, r0: 0, r1: 0, col: 0, step: 1, top: false }));

  constructor(private readonly scene: Phaser.Scene, private readonly host: FxHost) {
    const img = (name: SpriteName, depth: number, x = 0, y = 0): Img => scene.add.image(x, y, ATLAS, frame(name)).setDepth(depth).setVisible(false);
    this.g = scene.add.graphics().setDepth(FX_DEPTH.parts).setName('fx_v2_layer');
    this.edge = scene.add.graphics().setDepth(FX_DEPTH.edge);
    this.heroGlow = img('fx_glow_hero', FX_DEPTH.hero);
    for (let i = 0; i < FX.glows; i++) this.glows.push(img('fx_glow_violet', FX_DEPTH.glow));
    // two fog layers: banks on fixed rows, one layer drifting right, the other left and slower
    for (const [row, y] of [40, 92, 178, 228].entries())
      for (let k = 0; k < 2; k++) {
        const b = img('fx_fog', FX_DEPTH.fog, 0, y).setFrame(frame('fx_fog', (row + k) & 1));
        this.banks.push({ img: b, x: 60 + row * 97 + k * 250, y, v: row & 1 ? -0.045 : 0.075 });
      }
    for (const p of ARENA_PROPS.props)
      if (LAMPS[p.sprite]) this.lights.push(img('fx_light', FX_DEPTH.light, Math.round(p.x + p.w / 2), p.baseY + LAMPS[p.sprite]!));
    for (const [name, f, x, y, flip] of DETAILS) this.details.push(img(name, FX_DEPTH.detail, x, y).setFrame(frame(name, f)).setFlipX(flip));
  }

  /** A new run (also an instant restart): nothing of the old one stays. */
  reset(seed: number): void {
    this.dice.seed(seed);
    this.parts.clear();
    for (const r of this.rings) r.at = -1;
    this.now = 0;
    this.rest = 0;
    this.edgeAt = -1000;
    this.windSeen = -1;
    this.g.clear();
    this.edge.clear();
  }

  // ---------------------------------------------------------------- events and ticks

  onEvent(e: SimEvent, st: SimState): void {
    if (e.type === 'parry_hit') this.answer(st, e.x, e.y);
  }

  /** Once per sim tick, after its events. */
  tick(st: SimState, p: SimParams): void {
    this.now++;
    this.parts.step();
    const m = this.modes;
    if (m.edge !== 'off') {
      const a = st.boss?.attack;
      if (a && st.tick >= a.windStart && a.windStart !== this.windSeen) {
        this.windSeen = a.windStart;
        this.pulse(FX.edge.telegraph);
      }
      if (this.now - this.edgeAt >= FX.edge.cooldown && st.alive && nearMiss(st, p)) this.pulse(FX.edge.nearMiss);
    }
  }

  /** Real time after the death: the layer's clock goes on (the sim stands still). */
  after(ms: number): void {
    this.rest = Math.min(6, this.rest + ms / (1000 / 60));
    while (this.rest >= 1) {
      this.rest--;
      this.now++;
      this.parts.step();
    }
  }

  private pulse(k: number): void {
    this.edgeAt = this.now;
    this.edgeK = k;
  }

  private ring(x: number, y: number, r0: number, r1: number, ticks: number, col: number, step = 1, delay = 0, top = false): void {
    const r = this.rings.find((q) => q.at < 0 || this.now - q.at >= q.ticks);
    if (r) Object.assign(r, { at: this.now + delay, ticks, x, y, r0, r1, col, step, top });
  }

  /** The nearest resting rune stone answers a parry: a warm ring spreads from it (never one that is a telegraph). */
  private answer(st: SimState, x: number, y: number): void {
    const m = this.modes.rune;
    if (m === 'off') return;
    let best = -1;
    let d: number = FX.runeReach;
    RUNES.forEach((r, i) => {
      const q = Math.hypot(r.x - x, r.y - y);
      if (q < d && !st.telegraphs.some((t) => t.rune === i)) [best, d] = [i, q];
    });
    if (best < 0) return;
    const r = RUNES[best]!;
    if (m === 'quiet') return this.ring(r.x, r.y, 8, 8, 26, FX_COL.dry, 2);
    this.ring(r.x, r.y, 7, 13, 26, FX_COL.amber, 3);
    this.ring(r.x, r.y, 7, 9, 34, FX_COL.dry, 2);
  }

  // ---------------------------------------------------------------- drawing

  draw(st: SimState, p: SimParams): void {
    const m = (this.modes = fxModes(this.host.controls()));
    const b = st.boss;
    stampThreats(this.keep, st, p, b ? bossLook(b.kind, useNewBossArt(p)).box : null);
    this.g.clear();
    this.drawGround(st, m);
    this.drawGlows(st, m);
    this.drawEdge(m);
    this.drawRings();
    this.drawParticles();
  }

  private drawGround(st: SimState, m: FxModes): void {
    for (const d of this.details) d.setVisible(m.ground !== 'off');
    for (let i = 0; i < this.lights.length; i++) {
      const l = this.lights[i]!.setVisible(m.light !== 'off');
      // a gentle flicker: each lamp is a little smaller now and then (never all at once)
      l.setFrame(LIGHT[m.light === 'full' && ((((this.now >> 3) + i * 5) * 7) >> 2) % 5 === 0 ? 0 : 1]!);
    }
    const drift = m.fog === 'full' ? this.now : 0;
    for (const b of this.banks) {
      const a = m.fog === 'off' ? 0 : FX.fog.alpha * fogLane(b.y, st.hero.y);
      b.img.setVisible(a > 0);
      if (a <= 0) continue;
      const span = 500; // the arena and a bank's width: it wraps outside
      const x = (((b.x + drift * b.v) % span) + span) % span;
      b.img.setAlpha(a).setPosition(Math.round(x) - 10, b.y);
    }
  }

  private drawGlows(st: SimState, m: FxModes): void {
    let n = 0;
    if (m.glow !== 'off')
      for (const pr of st.projectiles) {
        if (n >= FX.glows) break;
        if (st.tick - pr.born < FX.glowDelayTicks || (pr.expires >= 0 && st.tick >= pr.expires)) continue; // fading in / out
        const red = pr.kind === 'blade';
        const f = red ? (m.glow === 'full' ? (st.tick >> 3) & 1 : 0) : glowFrame(pr.kind);
        this.glows[n++]!.setVisible(true).setFrame(red ? GLOW_RED[f]! : GLOW_VIOLET[f]!).setPosition(Math.round(pr.x), Math.round(pr.y));
      }
    for (let i = n; i < FX.glows; i++) this.glows[i]!.setVisible(false);
    this.heroGlow.setVisible(st.alive && m.glow !== 'off').setPosition(Math.round(st.hero.x), Math.round(st.hero.y) + 2)
      .setFrame(GLOW_HERO[m.glow === 'full' ? (st.tick >> 5) & 1 : 0]!);
  }

  /** The dark pulse of the edge: four nested steps of bg0 along the border of what is visible (under every threat). */
  private drawEdge(m: FxModes): void {
    const g = this.edge;
    g.clear();
    const k = m.edge === 'off' ? 0 : pulseShape(this.now - this.edgeAt, FX.edge.ticks) * this.edgeK * (m.edge === 'quiet' ? 0.5 : 1);
    if (k <= 0) return;
    const { x0, y0, x1, y1 } = this.host.view();
    g.fillStyle(FX_COL.bg0, k);
    for (let i = 4; i >= 1; i--) {
      const d = (FX.edge.depthPx * i) / 4;
      g.fillRect(x0, y0, x1 - x0, d).fillRect(x0, y1 - d, x1 - x0, d).fillRect(x0, y0 + d, d, y1 - y0 - 2 * d).fillRect(x1 - d, y0 + d, d, y1 - y0 - 2 * d);
    }
  }

  /** One pixel (or a small square) of a bright effect, unless a threat is near. */
  private px(g: Phaser.GameObjects.Graphics, x: number, y: number, size = 1): void {
    if (!this.keep.hit(x, y) && (size === 1 || !this.keep.hit(x + size - 1, y + size - 1))) g.fillRect(x, y, size, size);
  }

  /** A 1 px circle; `step` > 1 = dotted (every step-th pixel). */
  private circle(g: Phaser.GameObjects.Graphics, x: number, y: number, r: number, step: number): void {
    const n = Math.max(8, Math.ceil(2 * Math.PI * r));
    let lx = 1e9;
    let ly = 1e9;
    for (let i = 0, k = 0; i < n; i++) {
      const a = (2 * Math.PI * i) / n;
      const qx = Math.round(x + Math.cos(a) * r);
      const qy = Math.round(y + Math.sin(a) * r);
      if (qx === lx && qy === ly) continue;
      lx = qx;
      ly = qy;
      if (k++ % step === 0) this.px(g, qx, qy);
    }
  }

  private drawRings(): void {
    for (const r of this.rings) {
      const age = this.now - r.at;
      if (r.at < 0 || age < 0 || age >= r.ticks) continue;
      const k = age / r.ticks;
      this.g.fillStyle(r.col, 1);
      // it thins out as it spreads (no alpha: the pixel art fades by dropping pixels)
      this.circle(this.g, r.x, r.y, r.r0 + (r.r1 - r.r0) * (1 - (1 - k) * (1 - k)), r.step + (k > 0.55 ? 1 : 0) + (k > 0.8 ? 2 : 0));
    }
  }

  private drawParticles(): void {
    const q = this.parts;
    if (q.count === 0) return;
    let col = -1;
    for (let i = 0; i < FX.particles; i++) {
      if (!q.shown(i)) continue;
      if (q.col[i] !== col) this.g.fillStyle((col = q.col[i]!), 1);
      this.px(this.g, Math.round(q.x[i]!), Math.round(q.y[i]!), q.size[i]);
    }
  }

  /** Numbers for the tests and the performance script. */
  stats(): { parts: number; motes: number; rings: number; glows: number; modes: FxModes } {
    return { parts: this.parts.count, motes: this.parts.motes, rings: this.rings.filter((r) => r.at >= 0 && this.now - r.at < r.ticks).length, glows: this.glows.filter((o) => o.visible).length, modes: this.modes };
  }
}

const GLOW_VIOLET = [0, 1, 2].map((i) => frame('fx_glow_violet', i));
const GLOW_RED = [0, 1].map((i) => frame('fx_glow_blood', i));
const GLOW_HERO = [0, 1].map((i) => frame('fx_glow_hero', i));
const LIGHT = [0, 1].map((i) => frame('fx_light', i));

/** Props that light the ground, and how far below their base the pool lies. */
const LAMPS: Partial<Record<string, number>> = { gas_lamp_0: -2, gas_lamp_short: -2, hunter_wagon: 6, cabin_window: 2 };

/** Ground details [sprite, frame, x, y, flipped]: fixed places outside the calm zone, clear of the rune stones. */
const DETAILS: readonly (readonly ['fx_crack' | 'fx_dust', number, number, number, boolean])[] = [
  ['fx_crack', 0, 86, 72, false], ['fx_crack', 1, 152, 58, false], ['fx_crack', 2, 246, 50, false], ['fx_crack', 3, 306, 58, true],
  ['fx_crack', 1, 402, 178, true], ['fx_crack', 0, 356, 192, true], ['fx_crack', 2, 74, 150, true], ['fx_crack', 3, 108, 204, false],
  ['fx_crack', 0, 200, 222, false], ['fx_crack', 2, 292, 214, false], ['fx_crack', 1, 410, 86, false],
  ['fx_dust', 0, 146, 108, false], ['fx_dust', 1, 88, 120, false], ['fx_dust', 2, 176, 64, false], ['fx_dust', 0, 222, 60, true],
  ['fx_dust', 1, 132, 188, true], ['fx_dust', 2, 240, 212, false], ['fx_dust', 1, 62, 196, false],
];
