/**
 * Draws the Mage's ward (the picture and its numbers: src/render/mageWard.ts). GameScene creates it for a run whose hero
 * has the ability `ward`, whatever the effects layer and the settings are: with reduced flashes its glyph stands still, it
 * is never hidden. Everything is a function of the sim state and its ticks: a paused run is frozen.
 *
 * On the floor, below every threat, telegraph, pickup, prop and the hero; a prop over it turns translucent.
 */
import type Phaser from 'phaser';
import type { SimParams } from '../sim/params';
import type { SimEvent, SimState } from '../sim/state';
import { ATLAS, frame } from './assets';
import { FloorInk, type FloorBox } from './heroPixels';
import { wardFloor, wardFrame, WARD_COLORS, WARD_LOOK, WARD_SHADED, wardStrokes } from './mageWard';

/** A ward as the view knows it: its place, and the pulse that left it (there is one ward to a pulse). */
interface Known { x: number; y: number; pulse: number }

export class WardView {
  private readonly g: Phaser.GameObjects.Graphics;
  private readonly ink: FloorInk;
  private readonly glyph: Phaser.GameObjects.Sprite;
  /** The glyph of the ward before, fading. */
  private readonly last: Phaser.GameObjects.Sprite;
  private known: Known | null = null;
  private goneAt = -Infinity;
  private drawn = -1;
  private still = false;
  private readonly box: FloorBox = [0, 0, 0, 0, -1];

  constructor(scene: Phaser.Scene) {
    this.g = scene.add.graphics().setDepth(WARD_LOOK.depth);
    this.ink = new FloorInk(this.g, WARD_COLORS, WARD_SHADED, WARD_LOOK.halo);
    const glyph = (f: number) => scene.add.sprite(0, 0, ATLAS, frame('mage_ward', f)).setDepth(WARD_LOOK.depth + 0.01).setVisible(false);
    this.last = glyph(WARD_LOOK.ember);
    this.glyph = glyph(WARD_LOOK.bright);
  }

  /** A new run: nothing of the old one stays. */
  reset(): void {
    this.known = null;
    this.goneAt = -Infinity;
    this.drawn = -1;
    this.g.clear();
    this.glyph.setVisible(false);
    this.last.setVisible(false);
  }

  destroy(): void {
    for (const o of [this.g, this.glyph, this.last]) o.destroy();
  }

  /** The place of the ward, for the props in front of it; null = there is none. */
  propBox(): FloorBox | null {
    return this.known && this.box;
  }

  /** (A ward may be set and take its shot within one tick: only the event tells of it.) */
  onEvent(e: SimEvent, st: SimState): void {
    if (e.type === 'ward_set') this.know(st, { x: e.x, y: e.y, pulse: st.hero.parryStart });
  }

  /** The ward that is there now; the one before it starts to fade. */
  private know(st: SimState, w: Known | null | undefined): void {
    const k = this.known;
    if (k && k.pulse !== w?.pulse) {
      this.last.setPosition(k.x, k.y);
      this.goneAt = st.tick;
    }
    this.known = w ? { x: Math.round(w.x), y: Math.round(w.y), pulse: w.pulse } : null;
  }

  /** `still`: reduced flashes or reduced motion. */
  draw(st: SimState, p: SimParams, still: boolean): void {
    if (st.tick === this.drawn && still === this.still) return;
    this.drawn = st.tick;
    this.still = still;
    const w = st.ward;
    this.know(st, w);
    const { buf } = this.ink;
    buf.n = 0;
    const k = this.known;
    if (w && k && p.ability.kind === 'ward') {
      const { x, y } = k;
      this.ink.stamp(st, p, x, y);
      wardFloor(buf, x, y, p.ability.radius, WARD_LOOK.floor);
      wardStrokes(buf, x, y, (w.until - st.tick) / p.ability.ticks, WARD_LOOK.stroke);
      this.glyph.setPosition(x, y).setFrame(frame('mage_ward', wardFrame(st.tick - w.pulse, still)));
      const r = WARD_LOOK.to;
      [this.box[0], this.box[1], this.box[2], this.box[3]] = [x - r, y - r, x + r, y + r];
    }
    this.glyph.setVisible(!!k);
    this.ink.flush();
    const out = (st.tick - this.goneAt + 1) / (WARD_LOOK.fadeTicks + 1);
    this.last.setVisible(out < 1).setAlpha(WARD_LOOK.fade * Math.max(0, 1 - out));
  }
}
