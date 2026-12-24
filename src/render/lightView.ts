/**
 * The LIGHT_V2 layer (docs/LIGHT_V2.md): soft light drawn INSIDE the game's own display list, all of it below
 * depth 3, where the telegraphs begin: it lies between the floor and everything that stands or moves on it, so no pixel of
 * a threat, a prop or the hero can change. Render-only: it reads the sim and never writes it. GameScene creates it
 * when LIGHT_V2 is on (the dev preview: ?light=0 / ?light=1); with the switch off a production bundle has none of this file.
 */
import type Phaser from 'phaser';
import type { SimParams } from '../sim/params';
import type { SimState } from '../sim/state';
import { ARENA_PROPS } from './assets';
import { bossLook } from './bossArt';
import { FxDice, KeepOut, P_MOTE, Particles, stampThreats, type FxControls } from './fxV2';
import { LAMPS, type FxView } from './fxView';
import { bakeBeam, bakePool, LIGHT, LIGHT_DIR, lightModes, shaftsAt, sway, type LightElement } from './lightV2';

type Img = Phaser.GameObjects.Image;
export interface LightHost {
  controls: () => FxControls;
  /** The boss's body: the light under it comes after it has appeared, never before. */
  boss: Phaser.GameObjects.Sprite;
  /** The effects layer when it is on: its dithered light at the lamps and the hero gives way. */
  fx: () => FxView | null | undefined;
}

/** Above the fog banks of the effects layer, below everything that matters. */
const DEPTH = 2.35;
/** Review sheets and tests: switch single elements off (`window.__ngLight.shafts = false`). */
export const lightDebug: Record<LightElement, boolean> = { sheen: true, shafts: true, motes: true, lamps: true, hero: true, boss: true };
// (not LIGHT_BUILD: that is true in production)
if ((import.meta.env.DEV || import.meta.env.VITE_SMOKE === '1') && typeof window !== 'undefined') (window as unknown as { __ngLight?: object }).__ngLight = lightDebug;

export class LightView {
  private readonly sheen: Img;
  private readonly beams: Img[];
  private readonly lamps: Img[];
  private readonly hero: Img;
  private readonly boss: Img;
  private readonly dust: Phaser.GameObjects.Graphics;
  private readonly parts = new Particles();
  private readonly keep = new KeepOut();
  private readonly dice = new FxDice();
  private tick = -1;
  /** The boss's pool: where it lies and how far it has come up (0..1). */
  private readonly aura = { x: 0, y: 0, up: 0 };

  constructor(private readonly scene: Phaser.Scene, private readonly host: LightHost) {
    texture(scene, 'light_v2_moon', 128, 128, bakePool(128, LIGHT.moon));
    texture(scene, 'light_v2_warm', 128, 128, bakePool(128, LIGHT.warm));
    texture(scene, 'light_v2_beam', 64, 256, bakeBeam(64, 256));
    const img = (key: string, x: number, y: number, w: number, h: number, a: number): Img => scene.add.image(x, y, key).setDisplaySize(w, h).setDepth(DEPTH).setAlpha(a);
    const { sheen: S, lamp: L, hero: H, boss: B } = LIGHT;
    this.sheen = img('light_v2_moon', S.x, S.y, 2 * S.rx, 2 * S.ry, S.k);
    this.beams = LIGHT.beams.map((b) => img('light_v2_beam', b.x, 0, 2 * b.half, b.len, b.k).setOrigin(0.5, 0).setRotation((-LIGHT.angleDeg * Math.PI) / 180));
    this.lamps = ARENA_PROPS.props.filter((p) => LAMPS[p.sprite] !== undefined).map((p) => img('light_v2_warm', Math.round(p.x + p.w / 2), p.baseY + LAMPS[p.sprite]!, 2 * L.rx, 2 * L.ry, L.k));
    this.boss = img('light_v2_moon', 0, 0, 2 * B.rx, 2 * B.ry, B.k).setVisible(false);
    this.hero = img('light_v2_warm', 0, 0, 2 * H.r, 2 * H.r, H.k);
    this.dust = scene.add.graphics().setDepth(2.9);
  }

  draw(st: SimState, p: SimParams): void {
    const m = lightModes(this.host.controls());
    const D = lightDebug;
    const on = (k: LightElement): boolean => m[k] !== 'off' && D[k];
    const fx = this.host.fx();
    const dim = fx ? LIGHT.withFx : 1;
    this.sheen.setVisible(on('sheen')).setAlpha(LIGHT.sheen.k * dim);
    this.beams.forEach((b, i) => {
      const s = m.shafts === 'full' ? sway(i, st.tick) : 0;
      b.setVisible(on('shafts')).setAlpha(LIGHT.beams[i]!.k * dim).setPosition(LIGHT.beams[i]!.x + s * LIGHT_DIR.y, -s * LIGHT_DIR.x);
    });
    this.lamps.forEach((l, i) => l.setVisible(on('lamps')).setAlpha(LIGHT.lamp.k * dim * (fx ? fx.lampLevel(i) : 1))); // (the lamps die for a boss)
    // (bracket access: they are private to FxView, which sets them again every frame)
    if (fx && on('lamps')) for (const o of fx['lights']) o.setVisible(false);
    if (fx && on('hero')) fx['heroGlow'].setVisible(false);
    const h = st.hero;
    const since = st.tick - h.parryStart;
    const glow = m.hero === 'full' && h.parryStart >= 0 && since >= 0 && since < 18 ? 1 - since / 18 : 0;
    this.hero.setVisible(st.alive && on('hero')).setPosition(Math.round(h.x), Math.round(h.y) + 2).setAlpha((LIGHT.hero.k + LIGHT.hero.parry * glow) * dim);
    this.bossPool(st, p, m.boss === 'full', on('boss'), dim);
    this.motes(st, p, on('motes'));
  }

  /**
   * It comes up under a boss that stands there and goes down where it no longer is, then moves: after a teleport it follows
   * the body and never leads it, and it never jumps at full strength.
   */
  private bossPool(st: SimState, p: SimParams, full: boolean, on: boolean, dim: number): void {
    const { x: ox, y: oy } = this.aura;
    const q = this.aura;
    const b = st.boss;
    const body = this.host.boss;
    const steps = Math.max(0, st.tick - this.tick);
    if (st.tick < this.tick) q.up = 0; // a new run
    const there = !!b && body.visible;
    const x = b ? Math.round(b.x) : ox;
    const y = b ? Math.round(b.y) + bossLook(b.kind).box[3] - 6 : oy;
    if (there && (q.up === 0 || Math.hypot(x - ox, y - oy) < 12)) {
      q.x = x;
      q.y = y;
      q.up = Math.min(body.alpha, q.up + steps / LIGHT.boss.ticks);
    } else q.up = Math.max(0, q.up - (2 * steps) / LIGHT.boss.ticks);
    const k = full && b ? Math.min(1, (st.tick - b.start) / Math.max(1, b.introEnd - b.start)) : 1;
    this.boss.setVisible(on && q.up > 0).setPosition(q.x, q.y).setAlpha(LIGHT.boss.k * q.up * k * dim).setDisplaySize(LIGHT.boss.rx * (1 + k), LIGHT.boss.ry * (1 + k));
  }

  /** Dust in the beams: the particle pool of the effects layer, one step per sim tick, never next to a threat. */
  private motes(st: SimState, p: SimParams, on: boolean): void {
    const q = this.parts;
    if (st.tick < this.tick) {
      q.clear();
      this.dice.seed(st.tick);
    }
    this.dust.clear();
    if (!on) q.clear();
    else {
      for (let n = Math.min(4, st.tick - this.tick); n > 0; n--) {
        q.step();
        if (q.count >= LIGHT.motes || (st.tick - n) % 10 !== 0) continue;
        const d = this.dice;
        const b = LIGHT.beams[Math.floor(d.next() * LIGHT.beams.length)]!;
        const [v, u] = [d.span(0.1, 0.8) * b.len, d.span(-0.9, 0.9) * b.half];
        q.add(b.x + LIGHT_DIR.x * v + LIGHT_DIR.y * u, LIGHT_DIR.y * v - LIGHT_DIR.x * u, d.span(-0.02, 0.1), d.span(-0.03, 0.07), d.span(220, 420), 0x7f93b8, 1, P_MOTE);
      }
      const b = st.boss;
      stampThreats(this.keep, st, p, b ? bossLook(b.kind).box : null);
      for (let i = 0; i < q.life.length; i++) {
        if (q.life[i]! <= 0) continue;
        const x = Math.round(q.x[i]!);
        const y = Math.round(q.y[i]!);
        const age = q.life[i]! / q.max[i]!;
        const a = Math.min(1, 4 * age, 4 * (1 - age)) * Math.min(1, 2.4 * shaftsAt(x, y));
        if (a > 0.05 && !this.keep.hit(x, y)) this.dust.fillStyle(0x7f93b8, a).fillRect(x, y, 1, 1);
      }
    }
    this.tick = st.tick;
  }

  stats(): { motes: number } {
    return { motes: this.parts.count };
  }
}

/** One light texture, smooth when scaled (the only textures of the game that are). Made once per game. */
function texture(scene: Phaser.Scene, key: string, w: number, h: number, px: Uint8ClampedArray<ArrayBuffer>): void {
  if (scene.textures.exists(key)) return;
  const t = scene.textures.createCanvas(key, w, h);
  if (!t) return;
  t.context.putImageData(new ImageData(px, w, h), 0, 0);
  t.refresh();
  t.setFilter(0); // Phaser.Textures.FilterMode.LINEAR
}
