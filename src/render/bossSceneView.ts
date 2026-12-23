/**
 * Draws the boss scene (src/render/bossScene.ts: the rules, the phases and every number) for the FX_V2 layer; created by
 * FxView only, so it is as dark as that. Everything is made once; a tick and a frame allocate nothing.
 *
 * Everything on the floor lies below the ground telegraphs (depth < 3), i.e. under every threat, prop and the hero. The
 * few pictures above that (birds, the eyes in the trees, the flame in a lamp) are not drawn where a threat, a telegraph
 * or the hero is.
 */
import type Phaser from 'phaser';
import type { SimParams } from '../sim/params';
import type { SimEvent, SimState } from '../sim/state';
import { ARENA_PROPS, ATLAS, frame, type SpriteName } from './assets';
import { useNewBossArt } from './bossArt';
import {
  BIRDS, birdX, birdY, BossScene, bump, COLD_MIST, coldX, coldY, EDGE_MIST, eyeFrame, EYES, lampOrder, lean, MIST_OF_LICH, RIPPLES, rippleTrip, rippleX, SCENE, vineFrame, VINES,
  WISP_RISE, WISPS, wispCount, wispTrip,
} from './bossScene';
import { FX_COL, FX_DEPTH, fogLane, type FxModes } from './fxV2';

type Img = Phaser.GameObjects.Image;

export interface SceneHost {
  /** The far tree lines and their parallax factors. */
  forest: readonly { sprite: Phaser.GameObjects.TileSprite; k: number }[];
  /** The still pictures of the floor and the forest. */
  floor: readonly { setTint(c: number): unknown }[];
  /** The game's props (their places and their translucency). */
  props: readonly { s: Phaser.GameObjects.Sprite; x0: number; y0: number }[];
  /** Is the box clear of every threat and telegraph (and of the hero, when he is given)? */
  free: (x0: number, y0: number, x1: number, y1: number, hero?: { x: number; y: number }) => boolean;
  /** One small square of a bright effect (not drawn next to a threat). */
  dot: (x: number, y: number, col: number, size: number) => void;
}

const DEPTH = { mist: 2.21, vines: 2.23, ripples: 2.25, flare: 2.3, eyes: 1003, birds: 996 } as const;
/** Where the flame stands in each lamp's glass [x, y in its sprite]. */
const GLASS: Partial<Record<string, readonly [number, number]>> = { gas_lamp_0: [5, 4], gas_lamp_short: [8, 3], hunter_wagon: [5, 10], cabin_window: [3, 2] };

const VINE = [[0, 1, 2, 3].map((i) => frame('fx_vine_side', i)), [0, 1, 2, 3].map((i) => frame('fx_vine_low', i))] as const;
const EYE = [0, 1, 2].map((i) => frame('fx_eyes', i));
const WISP = [0, 1, 2].map((i) => frame('fx_wisp', i));
const RIPPLE = [0, 1, 2].map((i) => frame('fx_ripple', i));
const BIRD = [[0, 1, 2, 1].map((i) => frame('fx_bird', i)), [0, 1, 2, 1].map((i) => frame('fx_bird_small', i))] as const;
const FLAME = [0, 1].map((i) => frame('fx_lamp_flame', i));

export class BossSceneView {
  readonly scene: BossScene;
  /** The tint of the floor now (a grey: the dusk). A tint costs nothing; a dark layer over the whole screen did 1.2 ms on a phone. */
  private tint = 0xffffff;
  /** The turn of each lamp (lamps are in the order of the light pools; they go out from left to right). */
  private readonly turn: number[] = [];
  private readonly flares: Img[] = [];
  private readonly flames: Img[] = [];
  /** The dark pane over the lit window of the cabin, and the lamp it belongs to. */
  private pane: Img | null = null;
  private paneLamp = 0;
  private paneProp: Phaser.GameObjects.Sprite | null = null;
  /** The two crows of the gallows: the game's sprites, and a still copy that can fade. */
  private readonly crows: { s: Phaser.GameObjects.Sprite; copy: Img }[] = [];
  private readonly birds: Img[] = [];
  private readonly mist: Img[] = [];
  private readonly cold: Img[] = [];
  private readonly vines: Img[] = [];
  private readonly eyes: Img[] = [];
  private readonly ripples: Img[] = [];
  private readonly wisps: Img[] = [];
  /** Has the scene moved the forest / hidden anything that it has to put back? */
  private bent = false;
  private shown = false;
  /** How far each pair of eyes and each ripple is there (0..1: they make room for a threat), and its rest before it comes back. */
  private readonly there = new Float32Array(EYES.length + RIPPLES.length).fill(1);
  private readonly rest = new Float32Array(EYES.length + RIPPLES.length);
  private last = 0;
  private dt = 0;

  constructor(scene: Phaser.Scene, private readonly host: SceneHost, lights: readonly Img[]) {
    const img = (name: SpriteName, f: number, depth: number, x = 0, y = 0): Img => scene.add.image(x, y, ATLAS, frame(name, f)).setDepth(depth).setVisible(false);
    this.scene = new BossScene(lights.length);
    lampOrder(lights).forEach((lamp, i) => (this.turn[lamp] = i));
    const find = (x: number, y: number): Phaser.GameObjects.Sprite | null => host.props.find((q) => q.x0 === x && q.y0 === y)?.s ?? null;
    for (const p of ARENA_PROPS.props) {
      const glass = GLASS[p.sprite];
      if (glass) {
        const l = lights[this.flares.length]!; // (the pools were made from the same list, in the same order)
        if (p.sprite === 'cabin_window') {
          this.pane = img('cabin_window', 1, 10 + p.baseY + 0.1, p.x, p.y).setOrigin(0);
          this.paneLamp = this.flares.length;
          this.paneProp = find(p.x, p.y);
        }
        this.flames.push(img('fx_lamp_flame', 0, 10 + p.baseY + 0.2, p.x + glass[0], p.y + glass[1]));
        this.flares.push(img('fx_lamp_flare', 0, DEPTH.flare, l.x, l.y));
      } else if (p.sprite === 'crow') {
        const s = find(p.x, p.y);
        if (s) this.crows.push({ s, copy: img('crow', 0, 10 + p.baseY, p.x, p.y).setOrigin(0).setFlipX(p.flip) });
      }
    }
    for (const b of BIRDS) this.birds.push(img(b[5] ? 'fx_bird_small' : 'fx_bird', 0, DEPTH.birds));
    for (const [i, [x, y]] of EDGE_MIST.entries()) this.mist.push(img('fx_mist', i & 1, DEPTH.mist, x, y));
    for (let i = 0; i < COLD_MIST.length; i++) this.cold.push(img('fx_mist', 2, DEPTH.mist).setFlipX(i > 0));
    for (const [kind, x, y, flip] of VINES) this.vines.push(img(kind ? 'fx_vine_low' : 'fx_vine_side', 0, DEPTH.vines, x, y).setFlipX(flip));
    for (const [x, y] of EYES) this.eyes.push(img('fx_eyes', 0, DEPTH.eyes, x, y));
    for (const r of RIPPLES) this.ripples.push(img('fx_ripple', 0, DEPTH.ripples).setFlipX(r[0] < 0));
    for (let i = 0; i < WISPS.length; i++) this.wisps.push(img('fx_wisp', 0, FX_DEPTH.ghost));
  }

  reset(): void {
    this.scene.reset();
    this.there.fill(1);
    this.rest.fill(0);
    this.clear();
  }

  /** Nothing of the scene is on the screen, and the game's own objects are as it left them. */
  private clear(): void {
    if (this.shown) {
      this.shown = false;
      this.dusk(0);
      this.pane?.setVisible(false);
      for (const list of [this.flares, this.flames, this.birds, this.mist, this.cold, this.vines, this.eyes, this.ripples, this.wisps]) for (const o of list) o.setVisible(false);
      for (const c of this.crows) {
        c.copy.setVisible(false);
        c.s.setVisible(true);
      }
    }
  }

  onEvent(e: SimEvent, st: SimState): void {
    if (st.boss?.kind === 'toller' && (e.type === 'boss_toll' || e.type === 'boss_ring' || e.type === 'boss_intro')) this.scene.stroke();
  }

  /** Once per tick of the layer's clock. */
  step(st: SimState, p: SimParams, m: FxModes): void {
    this.scene.step(st, p, m.lamps !== 'full');
    if (m.lamps === 'off' && m.clearing === 'off' && m.signature === 'off') this.scene.blank();
  }

  /** How bright lamp `i` is (1 = as always). */
  lamp(i: number, m: FxModes): number {
    return m.lamps === 'off' ? 1 : this.scene.lamps[this.turn[i]!]!;
  }

  /** The two outer rows of the ground fog grow denser. */
  fogLift(y: number, m: FxModes): number {
    return m.clearing === 'off' || (y > 60 && y < 210) ? 1 : 1 + (SCENE.fogLift - 1) * this.scene.stir;
  }

  /** How far a bell stroke moves the fog at `x`. */
  push(x: number, m: FxModes): number {
    return m.signature === 'full' && this.scene.kind === 'toller' ? this.scene.push(x) : 0;
  }

  draw(st: SimState, p: SimParams, m: FxModes, now: number): void {
    const s = this.scene;
    const on = s.active;
    this.dt = Math.max(0, now - this.last);
    this.last = now;
    this.forest(st, p, m, on);
    if (!on || (m.lamps === 'off' && m.clearing === 'off' && m.signature === 'off')) return this.clear();
    this.shown = true;
    this.drawLamps(st, m);
    this.drawClearing(st, m, now);
    const sig = m.signature;
    this.drawVines(sig !== 'off' && s.kind === 'thorn', sig === 'full');
    this.drawEyes(sig !== 'off' && s.kind === 'eye', sig === 'full');
    this.drawRipples(st, sig !== 'off' && s.kind === 'toller', sig === 'full');
    this.drawCold(st, sig !== 'off' && s.kind === 'lich', sig === 'full', useNewBossArt(p), now);
  }

  // ---------------------------------------------------------------- A: the lamps

  /** The floor and the forest `k` (0..1) of the way into the dusk. */
  private dusk(k: number): void {
    const c = Math.round(255 * (1 - SCENE.dusk * k)) * 0x10101;
    if (c === this.tint) return;
    this.tint = c;
    for (let i = 0; i < this.host.floor.length; i++) this.host.floor[i]!.setTint(c);
  }

  private drawLamps(st: SimState, m: FxModes): void {
    const s = this.scene;
    const on = m.lamps !== 'off';
    this.dusk(on ? s.gloom : 0);
    if (this.pane) {
      const dark = 1 - this.lamp(this.paneLamp, m);
      // (the window fades when somebody is behind it: the pane is gone by then)
      const a = dark * Math.max(0, 2 * (this.paneProp?.alpha ?? 1) - 1);
      this.pane.setVisible(a > 0).setAlpha(a);
    }
    for (let i = 0; i < this.flares.length; i++) {
      const f = m.lamps === 'full' ? s.flare(this.turn[i]!) : 0;
      this.flares[i]!.setVisible(f > 0.02).setAlpha(SCENE.flare * f);
      const o = this.flames[i]!;
      o.setVisible(f > 0.15 && this.host.free(o.x - 3, o.y - 3, o.x + 3, o.y + 3, st.hero)).setFrame(FLAME[f > 0.5 ? 0 : 1]!);
    }
  }

  // ---------------------------------------------------------------- B: the clearing

  /** The far tree lines: their parallax (as the game sets it) plus the sway, and the lean of the Thorn Mother's forest. */
  private forest(st: SimState, p: SimParams, m: FxModes, on: boolean): void {
    const bend = on && m.signature === 'full' ? lean(this.scene) : 0;
    const sways = on && m.clearing === 'full';
    if (!sways && bend === 0 && !this.bent) return;
    this.bent = sways || bend !== 0;
    for (let i = 0; i < this.host.forest.length; i++) {
      const { sprite, k } = this.host.forest[i]!;
      const q = 1 - bend / 240; // both sides come nearer to the middle, which stands still
      sprite.tileScaleX = q;
      sprite.tilePositionX = Math.round((st.hero.x - p.cx) * k) + (sways ? this.scene.sway(i) : 0) + (bend ? 240 - 240 / q : 0);
    }
  }

  private drawClearing(st: SimState, m: FxModes, now: number): void {
    const s = this.scene;
    const full = m.clearing === 'full';
    const on = m.clearing !== 'off';
    for (let i = 0; i < this.crows.length; i++) {
      const c = this.crows[i]!;
      // quiet: the crows only fade (their own sprites belong to the game: a still copy does it)
      const fades = on && !full && s.stir > 0;
      const a = fades ? 1 - s.stir / SCENE.hold : 0;
      c.s.setVisible(!on || (full ? !s.away[i] : !fades));
      c.copy.setVisible(a > 0).setAlpha(Math.max(0, a) * c.s.alpha);
    }
    for (let i = 0; i < this.birds.length; i++) {
      const o = this.birds[i]!;
      const u = full ? s.birdTrip(i) : -1;
      if (u < 0) {
        o.setVisible(false);
        continue;
      }
      const x = Math.round(birdX(i, u));
      const y = Math.round(birdY(i, u));
      o.setPosition(x, y).setFrame(BIRD[BIRDS[i]![5]][((now >> 2) + i) & 3]!);
      o.setFlipX(BIRDS[i]![2] > 0 !== (s.phase === 'relief')).setVisible(this.host.free(x - 6, y - 4, x + 6, y + 4, st.hero));
    }
    for (let i = 0; i < this.mist.length; i++) {
      const o = this.mist[i]!;
      const [x, y] = EDGE_MIST[i]!;
      const a = on && !(s.kind === 'lich' && MIST_OF_LICH.includes(i)) ? SCENE.mist * Math.min(1, s.stir) * fogLane(y, st.hero.y) : 0;
      o.setVisible(a > 0.01).setAlpha(a).setPosition(Math.round(x + (full ? 5 * Math.sin(now / 150 + i * 1.7) : 0) + this.push(x, m)), y);
    }
  }

  // ---------------------------------------------------------------- C: the signatures

  private drawVines(on: boolean, full: boolean): void {
    for (let i = 0; i < this.vines.length; i++) {
      const o = this.vines[i]!;
      const f = !on ? -1 : full ? vineFrame(this.scene, i) : this.scene.sign > 0 ? 3 : -1;
      o.setVisible(f >= 0);
      if (f >= 0) o.setFrame(VINE[VINES[i]![0]]![f]!).setAlpha(full ? 1 : this.scene.sign);
    }
  }

  /**
   * How far picture `i` is there. It starts to fade when a threat comes near and returns slowly, some time after: it never
   * blinks. One that a threat reaches all the same (a telegraph may begin on it) is gone at once: the threat goes first.
   */
  private yields(i: number, x: number, y: number, rx: number, ry: number, hero?: { x: number; y: number }): number {
    const near = 16;
    const free = this.host.free;
    let v = this.there[i]!;
    if (!free(x - rx - near, y - ry - near, x + rx + near, y + ry + near, hero)) {
      v = free(x - rx, y - ry, x + rx, y + ry, hero) ? Math.max(0, v - this.dt / SCENE.yieldOut) : 0;
      this.rest[i] = SCENE.yieldRest;
    } else if (this.rest[i]! > 0) this.rest[i] = this.rest[i]! - this.dt;
    else v = Math.min(1, v + this.dt / SCENE.yieldIn);
    return (this.there[i] = v);
  }

  private drawEyes(on: boolean, full: boolean): void {
    for (let i = 0; i < this.eyes.length; i++) {
      const o = this.eyes[i]!;
      const f = !on ? -1 : full ? eyeFrame(this.scene, i) : this.scene.sign > 0 ? 2 : -1;
      const a = f < 0 ? 0 : this.yields(i, o.x, o.y, 6, 2) * (full ? 1 : this.scene.sign);
      o.setVisible(a > 0);
      if (a > 0) o.setFrame(EYE[f]!).setAlpha(a);
    }
  }

  private drawRipples(st: SimState, on: boolean, full: boolean): void {
    const s = this.scene;
    for (let i = 0; i < this.ripples.length; i++) {
      const o = this.ripples[i]!;
      // quiet: the first two streaks lie still and fade in and out
      const u = !on ? -1 : full ? rippleTrip(s, i) : i < 2 && s.sign > 0 ? 0.25 : -1;
      if (u < 0) {
        o.setVisible(false);
        continue;
      }
      const x = Math.round((full && s.phase !== 'dread' ? s.x : s.x0) + rippleX(i, u));
      const y = Math.round((full && s.phase !== 'dread' ? s.y : s.y0) + RIPPLES[i]![1]);
      const a = this.yields(EYES.length + i, x, y, 23, 3, st.hero) * (full ? Math.min(1, 6 * u, 2.4 * (1 - u)) : 0.7 * s.sign);
      o.setPosition(x, y).setFrame(RIPPLE[Math.min(2, Math.floor(u * 3))]!).setAlpha(a).setVisible(a > 0);
    }
  }

  private drawCold(st: SimState, on: boolean, full: boolean, king: boolean, now: number): void {
    const s = this.scene;
    for (let i = 0; i < this.cold.length; i++) {
      const o = this.cold[i]!;
      const x = coldX(s.x0, COLD_MIST[i]![0]);
      const y = coldY(s.y0, COLD_MIST[i]![1]);
      const a = on ? SCENE.cold * s.sign * s.gloom * fogLane(y, st.hero.y) : 0;
      o.setVisible(a > 0.01).setAlpha(a).setPosition(x, y);
    }
    const pale = wispCount(king);
    for (let i = 0; i < this.wisps.length; i++) {
      const o = this.wisps[i]!;
      const u = on && full ? wispTrip(s, i) : -1;
      if (u < 0) {
        o.setVisible(false);
        continue;
      }
      const x = coldX(s.x0, WISPS[i]![0]);
      const y = coldY(s.y0, WISPS[i]![1]) + 8 - Math.round(WISP_RISE * u);
      o.setVisible(i < pale && this.host.free(x - 4, y - 8, x + 4, y + 8, st.hero)).setPosition(x, y).setFrame(WISP[((now >> 3) + i) % 3]!).setAlpha(0.85 * bump(u));
      if (i >= pale && (u < 0.7 || now & 1)) this.host.dot(x + Math.round(2 * Math.sin(now / 9 + i)), y, FX_COL.teal, u < 0.5 ? 2 : 1);
    }
  }
}
