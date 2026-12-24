/**
 * Draws the dash of the Knight and of the Monk (rules, places and numbers: src/render/dashFx.ts, the drawings: dashArt.ts,
 * shieldArt.ts). GameScene creates it for a run whose hero has a `dashLook` and wears his own skin, whatever the effects
 * layer is. Everything is a function of the sim's ticks: a paused run is frozen.
 *
 * TWO Graphics: what lies on the floor is below every threat, telegraph, pickup and prop; the shield and the closed cloud
 * stand in the y-sorted world with his body, where a depth alone would let them cover a shot that is higher up the screen.
 * So both are CUT OUT round every threat, telegraph, caster, boss, pickup and parry spark (`FloorInk` with no dark colours).
 */
import type Phaser from 'phaser';
import type { SimParams } from '../sim/params';
import type { SimEvent, SimState } from '../sim/state';
import { ATLAS, frame, MANIFEST, type SpriteName } from './assets';
import { cloudBody, cloudFloor, DASH_COLORS, DashTrack, ghostAt, ramFloor, ramShield, ramShown } from './dashFx';
import { FloorInk, pixelBox, SparkSpots, type FloorBox, type PixelBuf } from './heroPixels';
import { FEET_Y, type HeroView } from './heroViews';
import { COLORS } from './shieldArt';

/** Under the palm and the sparks of effects v2, over its glows and fog; the silhouettes just below. */
const D_FLOOR = 2.75;
/** The y-sorted world (GameScene D_YSORT) and his sprite in it (+ 4, his shadow + 3.9). */
const D_BODY = 10 + 4;
/** Free space round a threat, px beyond its sprite, as round the golden shield; and round a spark (4 x 4 px, 16 ticks). */
const HALO = 4.5;
const SPARK = { ticks: 16, r: 4.6 };

export class DashFxView {
  readonly body: Phaser.GameObjects.Graphics;
  private readonly floor: Phaser.GameObjects.Graphics;
  private readonly ghosts: Phaser.GameObjects.Image[] = [];
  private readonly bodyInk: FloorInk;
  private readonly floorInk: FloorInk;
  private readonly track = new DashTrack();
  private readonly sparks = new SparkSpots();
  /** The frames of his dash as seen now, and whether they are mirrored. */
  private key = '';
  private frames: string[] = [];
  private flip = false;
  /** What was drawn last: nothing is drawn again while none of it changes (a pause, a faster display). */
  private drawn = -1;
  private look = -1;
  private readonly box: FloorBox = [0, 0, 0, 0, 0];
  private boxed = false;

  constructor(scene: Phaser.Scene, readonly kind: NonNullable<HeroView['dashLook']>) {
    this.floor = scene.add.graphics().setDepth(D_FLOOR).setVisible(false);
    this.body = scene.add.graphics().setVisible(false);
    if (kind === 'ram') for (let i = 0; i < 2; i++) this.ghosts.push(scene.add.image(0, 0, ATLAS, frame('knight_dash')).setOrigin(0.5, 1).setDepth(D_FLOOR - 0.01).setVisible(false));
    const cols = kind === 'ram' ? COLORS : DASH_COLORS;
    const none = cols.map(() => -1);
    this.bodyInk = new FloorInk(this.body, cols, none, HALO, 'all');
    this.floorInk = new FloorInk(this.floor, cols, none, HALO, 'all');
  }

  /** A new run: nothing of the old one stays. */
  reset(): void {
    this.track.reset();
    this.sparks.clear();
    this.wipe();
    this.drawn = this.look = -1;
  }

  destroy(): void {
    this.floor.destroy();
    this.body.destroy();
    for (const g of this.ghosts) g.destroy();
  }

  /** Once per sim tick, after the hero turned: a slow display must not miss a step of the way. `key`: his dash seen from his side. */
  tick(st: SimState, p: SimParams, key: string): void {
    this.track.follow(st, p);
    const age = this.track.age(st);
    if (!age || age > p.dashTicks) return;
    this.flip = this.track.ux < 0 && !/_(dn|up)$/.test(key);
    if (key === this.key) return;
    this.key = key;
    this.frames = Array.from({ length: MANIFEST.sprites[key as SpriteName].frames }, (_, i) => frame(key as SpriteName, i));
  }

  onEvent(e: SimEvent, st: SimState): void {
    if (e.type === 'parry_hit' || e.type === 'guard_break') this.sparks.add(e.x, e.y, st.tick);
  }

  /** The ram shield is drawn now: the shield at the edge of his zone is not. */
  ramming(st: SimState, p: SimParams): boolean {
    return this.kind === 'ram' && ramShown(st, p, this.track);
  }

  /** The place of the shield or the cloud, for the props in front of it; null = there is none. */
  propBox(): FloorBox | null {
    return this.boxed ? this.box : null;
  }

  /** `steady`: low effects, reduced flashes or reduced motion. */
  draw(st: SimState, p: SimParams, steady: boolean): void {
    const age = this.track.age(st);
    const look = age ? (steady ? 1 : 2) : 0;
    // (every frame, like the hero's own: effects v2 lifts both above a pickup close by)
    if (age) this.body.setDepth(D_BODY + this.y(age) + (this.kind === 'ram' && this.track.behind ? -0.05 : 0.15));
    if (look === this.look && (!look || st.tick === this.drawn)) return;
    this.drawn = st.tick;
    this.look = look;
    if (!age) return this.wipe();
    this.body.setVisible(true);
    this.floor.setVisible(true);
    const t = this.track;
    const body = this.bodyInk.buf;
    const floor = this.floorInk.buf;
    body.n = floor.n = 0;
    if (this.kind === 'ram') {
      ramShield(body, st, p, t);
      if (!steady) ramFloor(floor, st, p, t);
    } else {
      cloudBody(body, st, p, t, steady);
      cloudFloor(floor, st, p, t, steady);
    }
    const at = Math.min(age, t.n);
    this.place(body, this.y(age));
    this.cut(this.bodyInk, st, p, at);
    this.cut(this.floorInk, st, p, at);
    this.silhouettes(st, p, steady);
  }

  /** The row he stands on, or stood on when the dash was over. */
  private y(age: number): number {
    return Math.round(this.track.y[Math.min(age, this.track.n)]!);
  }

  /** The list on the screen, without what would lie on or beside a threat. (Its two places: where he is and where he came from.) */
  private cut(ink: FloorInk, st: SimState, p: SimParams, at: number): void {
    if (ink.buf.n) {
      const t = this.track;
      ink.stamp(st, p, t.x[at]!, t.y[at]!, t.x[0]!, t.y[0]!);
      this.sparks.mark(ink, st.tick, SPARK.ticks, SPARK.r, SPARK.r);
    }
    ink.flush();
  }

  private place(buf: PixelBuf, y: number): void {
    this.boxed = buf.n > 0;
    if (!this.boxed) return;
    const b = this.box;
    b[0] = b[1] = 1e9;
    b[2] = b[3] = -1e9;
    b[4] = y + 4;
    pixelBox(b, buf, 0, buf.n);
  }

  private silhouettes(st: SimState, p: SimParams, steady: boolean): void {
    for (let k = 0; k < this.ghosts.length; k++) {
      const g = steady ? null : ghostAt(st, this.track, k);
      const img = this.ghosts[k]!.setVisible(!!g && this.frames.length > 0);
      if (!img.visible || !g) continue;
      // (the frame of that tick, from the ticks and not from the clock of the animation)
      const f = Math.min(this.frames.length - 1, Math.floor((g.tick * this.frames.length) / p.dashTicks));
      img.setFrame(this.frames[f]!).setPosition(g.x, g.y + FEET_Y).setAlpha(g.a).setFlipX(this.flip);
    }
  }

  private wipe(): void {
    this.bodyInk.buf.n = this.floorInk.buf.n = 0;
    this.body.clear().setVisible(false);
    this.floor.clear().setVisible(false);
    this.boxed = false;
    for (const g of this.ghosts) g.setVisible(false);
  }
}
