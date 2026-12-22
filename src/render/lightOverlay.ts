/**
 * PROTOTYPE A of the light layer: a canvas at DISPLAY resolution over the game canvas (`?light=a`). It lies above
 * everything the game draws, so every threat, telegraph, the hero and the popups must be cut out of it, it must hide under
 * menus and panels, stay inside the world window and follow the camera by hand.
 */
import type Phaser from 'phaser';
import type { SimParams } from '../sim/params';
import type { SimState } from '../sim/state';
import { ARENA_PROPS } from './assets';
import { bossLook, useNewBossArt } from './bossArt';
import { KeepOut, stampThreats, type FxControls } from './fxV2';
import { LAMPS } from './fxView';
import { bakeBeam, bakePool, LIGHT, LIGHT_DIR, lightModes, sway } from './lightV2';

export interface OverlayHost {
  controls: () => FxControls;
  /** The world window on the game canvas (game px), its zoom and the world point in its corner. */
  window: () => { x: number; y: number; w: number; h: number; zoom: number; wx: number; wy: number };
  /** A menu, a card or a panel is open. */
  covered: () => boolean;
}

export class LightOverlay {
  readonly canvas = document.createElement('canvas');
  private readonly ctx = this.canvas.getContext('2d')!;
  private readonly moon = tex(128, 128, bakePool(128, LIGHT.moon));
  private readonly warm = tex(128, 128, bakePool(128, LIGHT.warm));
  private readonly beam = tex(64, 256, bakeBeam(64, 256));
  private readonly mask = Object.assign(document.createElement('canvas'), { width: 120, height: 68 });
  private readonly keep = new KeepOut();

  constructor(private readonly scene: Phaser.Scene, private readonly host: OverlayHost) {
    Object.assign(this.canvas.style, { position: 'absolute', left: '0', top: '0', pointerEvents: 'none', imageRendering: 'auto' });
    scene.game.canvas.parentElement!.append(this.canvas);
    scene.events.once('shutdown', () => this.canvas.remove());
  }

  draw(st: SimState, p: SimParams): void {
    const c = this.ctx;
    const game = this.scene.game.canvas;
    const dpr = window.devicePixelRatio || 1;
    const css = parseFloat(game.style.width) || game.width;
    const [w, h] = [Math.round(css * dpr), Math.round((css * dpr * game.height) / game.width)];
    if (this.canvas.width !== w || this.canvas.height !== h) {
      Object.assign(this.canvas, { width: w, height: h });
      Object.assign(this.canvas.style, { width: `${w / dpr}px`, height: `${h / dpr}px` });
    }
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, w, h);
    const m = lightModes(this.host.controls());
    if (m.sheen === 'off' || this.host.covered()) return;
    const V = this.host.window();
    const k = w / game.width;
    c.save();
    c.beginPath();
    c.rect(V.x * k, V.y * k, V.w * k, V.h * k);
    c.clip();
    const z = k * V.zoom;
    const [ox, oy] = [V.x * k - V.wx * z, V.y * k - V.wy * z];
    const world = (): void => c.setTransform(z, 0, 0, z, ox, oy);
    world();
    c.imageSmoothingEnabled = true;
    const spot = (t: HTMLCanvasElement, x: number, y: number, rx: number, ry: number, a: number): void => {
      c.globalAlpha = a;
      c.drawImage(t, x - rx, y - ry, 2 * rx, 2 * ry);
    };
    const { sheen: S, lamp: L, hero: H, boss: B } = LIGHT;
    spot(this.moon, S.x, S.y, S.rx, S.ry, S.k);
    LIGHT.beams.forEach((b, i) => {
      const s = m.shafts === 'full' ? sway(i, st.tick) : 0;
      c.translate(b.x + s * LIGHT_DIR.y, -s * LIGHT_DIR.x);
      c.rotate((-LIGHT.angleDeg * Math.PI) / 180);
      c.globalAlpha = b.k;
      c.drawImage(this.beam, -b.half, 0, 2 * b.half, b.len);
      world();
    });
    for (const q of ARENA_PROPS.props) if (LAMPS[q.sprite] !== undefined) spot(this.warm, Math.round(q.x + q.w / 2), q.baseY + LAMPS[q.sprite]!, L.rx, L.ry, L.k);
    if (st.alive) spot(this.warm, st.hero.x, st.hero.y + 2, H.r, H.r, H.k);
    const b = st.boss;
    if (b) spot(this.moon, b.x, b.y + bossLook(b.kind, useNewBossArt(p)).box[3] - 6, B.rx, B.ry, B.k);
    // cut out every threat, telegraph, the boss and the hero (4 px cells, softened by the scaling)
    stampThreats(this.keep, st, p, b ? bossLook(b.kind, useNewBossArt(p)).box : null);
    this.keep.box(st.hero.x - 10, st.hero.y - 16, st.hero.x + 10, st.hero.y + 8);
    const mc = this.mask.getContext('2d')!;
    const im = mc.createImageData(120, 68);
    const cells = this.keep['cells'];
    for (let i = 0; i < cells.length; i++) im.data[4 * i + 3] = cells[i]! * 255;
    mc.putImageData(im, 0, 0);
    c.globalCompositeOperation = 'destination-out';
    c.globalAlpha = 1;
    c.drawImage(this.mask, 0, 0, 480, 272);
    c.globalCompositeOperation = 'source-over';
    c.restore();
  }
}

function tex(w: number, h: number, px: Uint8ClampedArray<ArrayBuffer>): HTMLCanvasElement {
  const c = Object.assign(document.createElement('canvas'), { width: w, height: h });
  c.getContext('2d')!.putImageData(new ImageData(px, w, h), 0, 0);
  return c;
}
