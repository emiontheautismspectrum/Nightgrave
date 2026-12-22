/**
 * The LIGHT_V2 layer (docs/LIGHT_V2.md): soft light drawn INSIDE the game's own display list, below every telegraph,
 * threat and the hero, so it can never cover one. Render-only: it reads the sim and never writes it. GameScene creates it
 * only when LIGHT_V2 is on (or for ?light=1 in the dev preview); otherwise this file is dead code.
 */
import type Phaser from 'phaser';
import type { SimParams } from '../sim/params';
import type { SimState } from '../sim/state';
import { ARENA_PROPS } from './assets';
import { bossLook, useNewBossArt } from './bossArt';
import { FxDice, KeepOut, P_MOTE, Particles, stampThreats, type FxControls } from './fxV2';
import { LAMPS, type FxView } from './fxView';
import { bakeBeam, bakePool, LIGHT, LIGHT_BUILD, LIGHT_DIR, lightModes, over, pool, sheenAt, shaftsAt, sway, type LightElement } from './lightV2';

type Img = Phaser.GameObjects.Image;
export interface LightHost {
  controls: () => FxControls;
  /** The boss's body: the light under it is as visible as the body itself. */
  boss: Phaser.GameObjects.Sprite;
  props: readonly { s: Phaser.GameObjects.Sprite }[];
  /** The effects layer (?fx=2) when it is on: its dithered light at the lamps and the hero gives way. */
  fx: () => FxView | null | undefined;
}

/** Above the fog banks and the blood-moon tint of the effects layer (the light stays neutral), below everything that matters. */
const DEPTH = 2.35;
/** Review sheets and tests: switch single elements off (`window.__ngLight.shafts = false`). */
export const lightDebug: Record<LightElement | 'props', boolean> = { sheen: true, shafts: true, motes: true, lamps: true, hero: true, boss: true, props: true };
if (LIGHT_BUILD && typeof window !== 'undefined') (window as unknown as { __ngLight?: object }).__ngLight = lightDebug;

export class LightView {
  private readonly sheen: Img;
  private readonly beams: Img[];
  private readonly lamps: Img[];
  private readonly hero: Img;
  private readonly boss: Img;
  private readonly lit: { img: Img; of: Phaser.GameObjects.Sprite }[] = [];
  private readonly dust: Phaser.GameObjects.Graphics;
  private readonly parts = new Particles();
  private readonly keep = new KeepOut();
  private readonly dice = new FxDice();
  private tick = -1;

  constructor(private readonly scene: Phaser.Scene, private readonly host: LightHost) {
    texture(scene, 'light_v2_moon', 128, 128, bakePool(128, LIGHT.moon));
    texture(scene, 'light_v2_warm', 128, 128, bakePool(128, LIGHT.warm));
    texture(scene, 'light_v2_beam', 64, 256, bakeBeam(64, 256));
    const img = (key: string, x: number, y: number, w: number, h: number, a: number): Img => scene.add.image(x, y, key).setDisplaySize(w, h).setDepth(DEPTH).setAlpha(a);
    const { sheen: S, lamp: L, hero: H, boss: B } = LIGHT;
    this.sheen = img('light_v2_moon', S.x, S.y, 2 * S.rx, 2 * S.ry, S.k);
    this.beams = LIGHT.beams.map((b) => img('light_v2_beam', b.x, 0, 2 * b.half, b.len, b.k).setOrigin(0.5, 0).setRotation((-LIGHT.angleDeg * Math.PI) / 180));
    const at = ARENA_PROPS.props.filter((p) => LAMPS[p.sprite] !== undefined).map((p) => [Math.round(p.x + p.w / 2), p.baseY + LAMPS[p.sprite]!] as const);
    this.lamps = at.map(([x, y]) => img('light_v2_warm', x, y, 2 * L.rx, 2 * L.ry, L.k));
    this.boss = img('light_v2_moon', 0, 0, 2 * B.rx, 2 * B.ry, B.k).setVisible(false);
    this.hero = img('light_v2_warm', 0, 0, 2 * H.r, 2 * H.r, H.k);
    this.dust = scene.add.graphics().setDepth(2.9);
    // props inside a beam or by a lamp: a copy of the sprite in its own place, added to it (light x its own colour)
    if (scene.game.renderer?.type !== 1)
      for (const { s } of host.props) {
        const c = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([fx, fy]) => {
          const [x, y] = [s.x + fx! * s.width, s.y + fy! * s.height];
          const m = over(shaftsAt(x, y) * 1.5, sheenAt(x, y) * 0.5);
          let w = 0;
          for (const [lx, ly] of at) w = over(w, pool(Math.hypot((x - lx) / L.rx, (y - ly + 6) / (1.6 * L.ry))) * 0.7);
          const v = (a: number, b: number): number => Math.min(255, Math.round(255 * LIGHT.props * (m * a + w * b)));
          return (v(0.85, 1) << 16) | (v(0.95, 0.62) << 8) | v(1.15, 0.2);
        });
        if (c.every((q) => (q & 255) < 14 && q >> 16 < 14)) continue;
        const img = scene.add.image(s.x, s.y, s.texture.key, s.frame as unknown as string).setOrigin(0).setFlipX(s.flipX).setDepth(s.depth).setBlendMode(1).setTint(c[0]!, c[1], c[2], c[3]);
        // the same depth and the next place in the list: whatever is drawn over the prop is drawn over its light too
        scene.children.moveTo(img, scene.children.getIndex(s) + 1);
        this.lit.push({ of: s, img });
      }
  }

  draw(st: SimState, p: SimParams): void {
    const m = lightModes(this.host.controls());
    const D = lightDebug;
    const on = (k: LightElement): boolean => m[k] !== 'off' && D[k];
    this.sheen.setVisible(on('sheen'));
    this.beams.forEach((b, i) => {
      const s = m.shafts === 'full' ? sway(i, st.tick) : 0;
      b.setVisible(on('shafts')).setPosition(LIGHT.beams[i]!.x + s * LIGHT_DIR.y, -s * LIGHT_DIR.x);
    });
    for (const l of this.lamps) l.setVisible(on('lamps'));
    const fx = this.host.fx();
    // (bracket access: they are private to FxView, which sets them again every frame)
    if (fx && on('lamps')) for (const o of fx['lights']) o.setVisible(false);
    if (fx && on('hero')) fx['heroGlow'].setVisible(false);
    for (const q of this.lit) {
      // a prop that fades because something is behind it gets no light: nothing is added over what it hides
      const a = Math.max(0, (q.of.alpha - 0.9) * 10);
      q.img.setVisible(a > 0 && on('shafts') && D.props).setAlpha(a);
      if (q.img.visible && q.img.frame !== q.of.frame) q.img.setFrame(q.of.frame);
    }
    const h = st.hero;
    const since = st.tick - h.parryStart;
    const glow = m.hero === 'full' && h.parryStart >= 0 && since >= 0 && since < 18 ? 1 - since / 18 : 0;
    this.hero.setVisible(st.alive && on('hero')).setPosition(Math.round(h.x), Math.round(h.y) + 2).setAlpha(LIGHT.hero.k + LIGHT.hero.parry * glow);
    const b = st.boss;
    const body = this.host.boss;
    this.boss.setVisible(!!b && body.visible && on('boss'));
    if (b) {
      const k = m.boss === 'full' ? Math.min(1, (st.tick - b.start) / Math.max(1, b.introEnd - b.start)) : 1;
      this.boss.setPosition(Math.round(b.x), Math.round(b.y) + bossLook(b.kind, useNewBossArt(p)).box[3] - 6).setAlpha(LIGHT.boss.k * k * body.alpha).setDisplaySize(2 * LIGHT.boss.rx * (0.5 + 0.5 * k), 2 * LIGHT.boss.ry * (0.5 + 0.5 * k));
    }
    this.motes(st, p, on('motes'));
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
      stampThreats(this.keep, st, p, b ? bossLook(b.kind, useNewBossArt(p)).box : null);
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

  stats(): { motes: number; lit: number } {
    return { motes: this.parts.count, lit: this.lit.length };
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
