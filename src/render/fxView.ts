/**
 * The FX_V2 layer (docs/ASSETS_SPEC.md "Effects v2"): draws the new effects from sim state and events. Render-only: it
 * reads the sim and never writes it. GameScene creates it when FX_V2 is on (the dev preview: ?fx=0 / ?fx=2); with the switch
 * off a production bundle has none of this file. The rules that keep threats readable are in fxV2.ts (depths, the keep-out grid).
 *
 * Time = sim ticks (a paused run is frozen); after the death the embers go on by frame time. Everything is pooled:
 * sprites are created once, particles live in typed arrays, one Graphics object draws the small pixels.
 */
import type Phaser from 'phaser';
import { isDashing } from '../sim/sim';
import type { SimParams } from '../sim/params';
import type { SimEvent, SimState } from '../sim/state';
import type { LabelBounds } from './multFeedback';
import { RUNES } from '../data/arena';
import { ARENA_PROPS, ATLAS, frame, type SpriteName } from './assets';
import { bossLook } from './bossArt';
import { FEET_Y, ownView, type HeroView } from './heroViews';
import { WARD_LOOK } from './mageWard';
import {
  FX, FX_COL, FX_DEPTH, FxDice, fogLane, fxModes, glowFrame, KeepOut, nearMiss, Particles, P_FADE, P_FALL, P_AIR, P_MOTE, P_TOP, PICKUP_DEPTH, pulseShape,
  spriteHalf, stampThreats, type FxControls, type FxModes,
} from './fxV2';
import { BossSceneView, type SceneHost } from './bossSceneView';
import { KnightShieldView } from './knightShieldView';
import { RIM, threatRims } from './threatRim';
import type { ViewRect } from './camera';
import type { EdgeMarker } from './edgeMarkers';
import { clusterMarkers, drawMarkers, MARKER_RULES, MarkerMemory, type MarkerPen } from './markerView';

type Img = Phaser.GameObjects.Image;

/** What the layer needs of the scene besides sim state. */
export interface FxHost {
  /** The three controls, as GameScene applies them (the automatic drop to low effects included). */
  controls: () => FxControls;
  /** The visible part of the world (the arena, or the camera window of the zoomed portrait view). */
  view: () => { x0: number; y0: number; x1: number; y1: number };
  /** The look of the hero in this run (its size, its afterimage). */
  hero: () => HeroView;
  /** The new dashes are drawn (dashFx.ts, FEATURES.newHeroes): the layer adds no afterimage and no streak of its own. */
  newDash: () => boolean;
  /** The Knight's shield is ahead of him in a dash (dashFx.ts), so it is not at the edge of his zone. */
  ram: () => boolean;
  /** The game's own objects whose DEPTH the layer changes while a pickup lies near them (nothing else of them). */
  pickup: Phaser.GameObjects.Sprite;
  pickupGlow: Phaser.GameObjects.Sprite;
  orbs: ReadonlyMap<number, Phaser.GameObjects.Sprite>;
  heroParts: readonly Deep[];
  /** The HUD score (pulsed when a popup had no free place) and its tweens. */
  score: Label;
  /** The far tree lines and the props: the boss scene moves the ones and hides the crows among the others. */
  forest: SceneHost['forest'];
  /** The still pictures of the floor and the forest: the dusk of a boss fight tints them. */
  floor: SceneHost['floor'];
  props: SceneHost['props'];
}
type Deep = { depth: number; setDepth(d: number): unknown };
type Label = Phaser.GameObjects.GameObject & { x: number; y: number; width: number; height: number; setVisible(v: boolean): unknown; setScale(k: number): unknown };

export class FxView {
  private readonly parts = new Particles();
  private readonly keep = new KeepOut();
  private readonly dice = new FxDice();
  /** Small bright pixels: under every threat. */
  private readonly g: Phaser.GameObjects.Graphics;
  /** The pickup's own cues, at the pickup's depth (masked by the keep-out grid and the hero's box). */
  private readonly top: Phaser.GameObjects.Graphics;
  private readonly edge: Phaser.GameObjects.Graphics;
  /** The dark rim under every threat (src/render/threatRim.ts): in every mode, it is what keeps them readable. */
  private readonly rim: Phaser.GameObjects.Graphics;
  private readonly pickGlow: Img;
  private readonly glows: Img[] = [];
  private readonly heroGlow: Img;
  private readonly banks: { img: Img; x: number; y: number; v: number }[] = [];
  private readonly lights: Img[] = [];
  private readonly details: Img[] = [];
  /** The arena reacts to a boss (src/render/bossScene.ts). */
  private readonly boss: BossSceneView;
  /** The golden shield of an arc hero, in place of the old violet arc (src/render/knightShield.ts). */
  readonly shield: KnightShieldView;
  /** Ticks of the layer's clock since the death that the boss scene has not made yet. */
  private owed = 0;
  /** Live popups: hidden as soon as a threat or the hero comes near them. */
  private readonly labels: (Label | null)[] = Array.from({ length: 6 }, () => null);
  private modes: FxModes = fxModes({ low: false, flashes: false, motion: false });
  /** The layer's clock (ticks), its value when the state was last drawn, and the frame time left after a death. */
  private now = 0;
  private rest = 0;
  private edgeAt = -1000;
  private edgeK = 0;
  private windSeen = -1;
  /** The tick of the last shockwave (one per pulse) and the last dash with its afterimages. */
  private waveAt = -1;
  private dash: { x: number; y: number; at: number; end: number; flip: boolean } | null = null;
  private readonly ghosts: { img: Img; at: number }[] = [];
  private ghostNext = 0;
  /** The boss moves: the boss's last spot, the ring's frame and cut, the chain's kind. */
  private bossX = 0;
  private bossY = 0;
  private cueTick = -1;
  private frameAt = -1000;
  private frameLines = 1;
  private cutAt = -1000;
  private cutId = -1;
  private chainKind: 'iron' | 'break' = 'iron';
  private readonly tips: Img[] = [];
  private readonly fissures: Img[] = [];
  private readonly scars = Array.from({ length: 6 }, () => ({ x: 0, y: 0, at: -1000 }));
  private scarNext = 0;
  private marks = new MarkerMemory();
  /** Expanding rings (a fixed pool). */
  private readonly rings = Array.from({ length: FX.rings }, () => ({ at: -1, ticks: 1, x: 0, y: 0, r0: 0, r1: 0, col: 0, step: 1, top: false }));

  constructor(private readonly scene: Phaser.Scene, private readonly host: FxHost) {
    const img = (name: SpriteName, depth: number, x = 0, y = 0): Img => scene.add.image(x, y, ATLAS, frame(name)).setDepth(depth).setVisible(false);
    this.g = scene.add.graphics().setDepth(FX_DEPTH.parts).setName('fx_v2_layer');
    this.edge = scene.add.graphics().setDepth(FX_DEPTH.edge);
    this.rim = scene.add.graphics().setDepth(FX_DEPTH.rim);
    this.shield = new KnightShieldView(scene);
    this.top = scene.add.graphics().setDepth(PICKUP_DEPTH - 0.1);
    this.pickGlow = img('fx_glow_gold', PICKUP_DEPTH - 0.05);
    this.heroGlow = img('fx_glow_hero', FX_DEPTH.hero);
    for (let i = 0; i < FX.glows; i++) this.glows.push(img('fx_glow_violet', FX_DEPTH.glow));
    for (let i = 0; i < 5; i++) this.ghosts.push({ img: img('fx_ghost_knight', FX_DEPTH.ghost), at: -1000 });
    for (let i = 0; i < TIPS.length; i++) this.tips.push(img('fx_root_tip', FX_DEPTH.ghost));
    for (let i = 0; i < 8; i++) this.fissures.push(img('fx_ground_crack', FX_DEPTH.ghost));
    // two fog layers: banks on fixed rows, one layer drifting right, the other left and slower
    for (const [row, y] of [40, 92, 178, 228].entries())
      for (let k = 0; k < 2; k++) {
        const b = img('fx_fog', FX_DEPTH.fog, 0, y).setFrame(frame('fx_fog', (row + k) & 1));
        this.banks.push({ img: b, x: 60 + row * 97 + k * 250, y, v: row & 1 ? -0.045 : 0.075 });
      }
    for (const p of ARENA_PROPS.props)
      if (LAMPS[p.sprite]) this.lights.push(img('fx_light', FX_DEPTH.light, Math.round(p.x + p.w / 2), p.baseY + LAMPS[p.sprite]!));
    for (const [name, f, x, y, flip] of DETAILS) this.details.push(img(name, FX_DEPTH.detail, x, y).setFrame(frame(name, f)).setFlipX(flip));
    this.boss = new BossSceneView(scene, { forest: host.forest, floor: host.floor, props: host.props, free: (x0, y0, x1, y1, hero) => !this.keep.touches(x0, y0, x1, y1) && !(hero && this.heroIn(hero, x0, y0, x1, y1)), dot: (x, y, col, size) => {
      this.g.fillStyle(col, 1);
      this.px(this.g, x, y, size);
    } }, this.lights);
  }

  /** Does the box touch the hero's sprite? */
  private heroIn(h: { x: number; y: number }, x0: number, y0: number, x1: number, y1: number): boolean {
    const [w, t] = this.host.hero().size;
    return x1 > h.x - w / 2 - 2 && x0 < h.x + w / 2 + 2 && y1 > h.y + FEET_Y - t - 2 && y0 < h.y + FEET_Y + 2;
  }

  /** How bright lamp `i` is now (1 = as always); the light layer asks too. */
  lampLevel(i: number): number {
    return this.boss.lamp(i, this.modes);
  }

  /** Everything that is under way stops at once. */
  private quiet(): void {
    this.parts.clear();
    for (const r of this.rings) r.at = -1;
    for (const g of this.ghosts) g.at = -1000;
    for (const g of this.scars) g.at = -1000;
    this.edgeAt = this.frameAt = this.cutAt = -1000;
    this.dash = null;
  }

  /** A new run (also an instant restart): nothing of the old one stays. */
  reset(seed: number): void {
    this.modes = fxModes(this.host.controls());
    this.dice.seed(seed);
    this.quiet();
    this.boss.reset();
    this.shield.reset();
    this.owed = 0;
    this.marks = new MarkerMemory();
    this.now = 0;
    this.rest = 0;
    this.windSeen = -1;
    this.waveAt = -1;
    this.cueTick = -1;
    this.g.clear();
    this.top.clear();
    this.edge.clear();
    this.labels.fill(null);
    this.scene.tweens.killTweensOf(this.host.score);
    this.host.score.setScale(1);
  }

  // ---------------------------------------------------------------- events and ticks

  onEvent(e: SimEvent, st: SimState): void {
    const m = this.modes;
    const h = st.hero;
    this.boss.onEvent(e, st);
    this.shield.onEvent(e, st);
    switch (e.type) {
      case 'parry_hit':
        if (m.parry !== 'off') this.parry(h.x, h.y - 2, e.x, e.y, e.perfect, m.parry === 'full', ownView(st.heroId).parryLook !== 'palm');
        break;
      case 'parry_start':
        this.waveAt = -1;
        break;
      case 'trail_kill':
      case 'ward_kill':
        if (m.parry !== 'off') this.sparks(e.x, e.y, m.parry === 'full' ? 4 : 2, FX_COL.gold, FX_COL.amber, 0.95);
        break;
      case 'guard_break':
        if (m.parry === 'off') break;
        this.sparks(e.x, e.y, m.parry === 'full' ? 10 : 4, FX_COL.bone, FX_COL.amber, 1.2);
        if (m.parry === 'full') this.ring(h.x, h.y - 2, 8, 16, 16, FX_COL.bone);
        break;
      case 'dash_start':
        // (never for a hero whose own dash is enough, whatever his skin, nor for the skin of one)
        if (!this.host.newDash() && ownView(st.heroId).ghost && this.host.hero().ghost) this.dash = { x: h.x, y: h.y, at: this.now, end: -1, flip: e.dirX < 0 };
        break;
      case 'death':
        if (m.death !== 'off') this.dissolve(e.x, e.y, m.death === 'full' ? 34 : 10);
        break;
      case 'boss_intro':
        if (st.boss && m.boss !== 'off') this.flourish(st.boss.x, st.boss.y + 4, false, m.boss === 'full');
        break;
      case 'boss_defeated':
        if (m.boss !== 'off') this.flourish(e.x, e.y + 4, true, m.boss === 'full');
        break;
      case 'boss_teleport':
      case 'boss_ring':
      case 'ring_cut':
      case 'chain_bind':
      case 'chain_free':
      case 'boss_grasp':
        this.cueEvent(e, st);
        break;
      case 'pickup_spawn':
        // the pickup draws itself together: a dotted ring closes on its spot, motes fall in
        if (st.pickup && m.pickupCue !== 'off') this.cue(st.pickup.x, st.pickup.y, st.pickup.kind === 'slow' ? FX_COL.teal : FX_COL.gold, true, m.pickupCue === 'full');
        break;
      case 'pickup_take':
        if (m.pickupCue !== 'off') this.cue(e.x, e.y, e.kind === 'slow' ? FX_COL.teal : FX_COL.gold, false, m.pickupCue === 'full');
        break;
      default:
        break;
    }
  }

  /** Sparks flying out of a point (over the pool's cap they are simply missing). */
  private sparks(x: number, y: number, n: number, a: number, b: number, speed: number): void {
    const turn = this.dice.span(0, Math.PI * 2);
    for (let i = 0; i < n; i++) {
      const q = turn + (2 * Math.PI * (i + this.dice.span(-0.3, 0.3))) / n;
      const v = speed * this.dice.span(0.6, 1.1);
      this.parts.add(x + Math.cos(q) * 3, y + Math.sin(q) * 3, Math.cos(q) * v, Math.sin(q) * v, this.dice.span(14, 26), i % 2 ? a : b, i % 3 === 0 ? 2 : 1, P_FADE);
    }
  }

  /**
   * A successful parry: sparks where the projectile died and one shockwave per pulse from the hero (PERFECT: two, wider);
   * `wave` = false: none (the Monk's strike goes one way, with no ring anywhere).
   */
  private parry(hx: number, hy: number, x: number, y: number, perfect: boolean, full: boolean, wave: boolean): void {
    this.sparks(x, y, full ? (perfect ? 10 : 6) : 3, FX_COL.gold, FX_COL.amber, perfect ? 1.6 : 1.15);
    if (!full || !wave) return;
    if (this.waveAt < 0) this.ring(hx, hy, 9, 20, 16, FX_COL.amber);
    this.waveAt = this.now;
    if (perfect) {
      this.ring(hx, hy, 9, 31, 22, FX_COL.gold);
      this.ring(hx, hy, 8, 25, 22, FX_COL.amber, 2, 5);
    }
  }

  /** The hero falls apart into embers that rise and go out. */
  private dissolve(x: number, y: number, n: number): void {
    const [w, h] = this.host.hero().size;
    for (let i = 0; i < n; i++) {
      const c = this.dice.next();
      this.parts.add(x + this.dice.span(2 - w / 2, w / 2 - 2), y + this.dice.span(FEET_Y + 2 - h, FEET_Y), this.dice.span(-0.33, 0.33), this.dice.span(-1.25, -0.27), this.dice.span(30, 95),
        c < 0.25 ? FX_COL.gold : c < 0.75 ? FX_COL.amber : FX_COL.dry, i % 4 === 0 ? 2 : 1, P_FADE);
    }
  }

  /** A boss arrives (pale dust rings from its feet) or falls (gold and bone burst). */
  private flourish(x: number, y: number, fell: boolean, full: boolean): void {
    if (fell) this.sparks(x, y, full ? 28 : 10, FX_COL.gold, FX_COL.bone, 2.3);
    else this.sparks(x, y, full ? 16 : 8, FX_COL.moon, FX_COL.stone, 1.6);
    if (!full) return;
    const [a, b] = fell ? [FX_COL.gold, FX_COL.amber] : [FX_COL.moon, FX_COL.stone];
    this.ring(x, y, 14, 64, 44, a, 2); // (always dotted: a closed ring is the Toller's attack)
    this.ring(x, y, 14, 49, 44, b, 3, 9);
  }

  // ---------------------------------------------------------------- the new bosses' moves

  /** Cues of the boss moves. */
  private cueEvent(e: SimEvent, st: SimState): void {
    const b = st.boss;
    if (!b) return;
    const h = st.hero;
    const full = this.modes.cue === 'full';
    switch (e.type) {
      case 'boss_teleport': {
        // the Lich King scatters into pale motes where he left and gathers from them where he appears (the Toller too)
        if (!full) break;
        for (let i = 0; i < 14; i++) {
          const a = (2 * Math.PI * i) / 14;
          const [cx, cy] = [Math.cos(a), Math.sin(a)];
          this.parts.add(this.bossX + cx * 12, this.bossY - 8 + cy * 17, cx * 0.47, cy * 0.33 - 0.2, this.dice.span(20, 34), i & 1 ? FX_COL.moon : FX_COL.bone, 1, P_FADE);
        }
        // (they close in from his two sides: his body hides whatever flies over it)
        for (let i = 0; i < 10; i++) {
          const s = i & 1 ? 1 : -1;
          const dy = (i >> 1) * 6 - 12;
          this.parts.add(e.x + s * (36 - (dy * dy) / 48), e.y - 6 + dy, -s * 0.42, 0, 24, i % 4 < 2 ? FX_COL.moon : FX_COL.bone);
        }
        break;
      }
      case 'boss_ring':
        // the peal: the edge of the view answers with a pale frame that crumbles; the echo with a double one
        this.frameAt = this.now;
        this.frameLines = e.echo ? 2 : 1;
        break;
      case 'ring_cut':
        this.cutAt = this.now;
        this.cutId = e.id;
        if (full) this.sparks(e.x, e.y, 10, FX_COL.gold, FX_COL.bone, 1.45);
        break;
      case 'chain_bind': {
        // the chain closes: rings tighten round the hero (IRON grey, PARRY-BREAK violet)
        const [a, c] = e.kind === 'iron' ? [FX_COL.moon, FX_COL.stone] : [FX_COL.violet, FX_COL.violetDark];
        this.chainKind = e.kind;
        if (full) {
          this.ring(h.x, h.y - 3, 24, 12, 14, a);
          this.ring(h.x, h.y - 3, 28, 13, 20, c, 1, 3);
        } else this.ring(h.x, h.y - 3, 13, 13, 24, a, 2);
        break;
      }
      case 'chain_free': {
// (never violet: the chain, the only parryable thing here, is already gone)
        const [a, c] = this.chainKind === 'iron' ? [FX_COL.moon, FX_COL.bone] : [FX_COL.gold, FX_COL.bone];
        for (const r of this.rings) if (r.col === FX_COL.violet || r.col === FX_COL.violetDark) r.at = -1; // a bind still closing
        // the links fly apart; a chain that merely ran out just drops
        if (full) this.sparks(h.x, h.y - 3, e.how === 'time' ? 6 : 12, a, c, e.how === 'time' ? 0.7 : 1.7);
        if (e.how !== 'time') this.ring(h.x, h.y - 3, full ? 9 : 14, full ? 20 : 14, 18, a, full ? 1 : 2);
        break;
      }
      case 'boss_grasp':
        // the burst leaves its fissures for a moment
        this.scars[this.scarNext++ % this.scars.length] = { x: e.x, y: e.y, at: this.now };
        break;
      default:
        break;
    }
  }

  /** Shows the pool's next fissure; returns how many are used. */
  private crack(n: number, x: number, y: number, f: number): number {
    if (n >= this.fissures.length) return n;
    this.fissures[n]!.setVisible(true).setPosition(Math.round(x), Math.round(y) + 2).setFrame(FISSURE[f]!);
    return n + 1;
  }

  /** The still and moving cues of the current boss move, from sim state alone. */
  private drawCues(st: SimState, m: FxModes): void {
    let tips = 0;
    let cracks = 0;
    const b = st.boss;
    const t = st.tick;
    const full = m.cue === 'full';
    if (b) {
      const a = b.attack;
      const fresh = st.alive && this.now !== this.cueTick; // one helping of particles per tick, not per frame
      if (b.kind === 'thorn' && b.deathTick < 0) {
        // the ground opens round her hem while she sinks (tips grow), and before she stands again (they go back)
        const moving = a && a.tpIn > a.tpOut && t < a.windStart;
        const intro = t < b.introEnd;
        if (moving || intro) {
          const k = intro ? 1 - (t - b.start) / Math.max(1, b.introEnd - b.start) : t <= a!.tpIn ? (t - a!.tpOut) / (a!.tpIn - a!.tpOut) : 1 - (t - a!.tpIn) / Math.max(1, a!.windStart - a!.tpIn);
          const f = Math.max(0, Math.min(3, Math.floor(k * 4)));
          for (let i = 0; i < TIPS.length; i++) {
            const [dx, dy] = TIPS[i]!;
            this.tips[tips++]!.setVisible(true).setPosition(Math.round(b.x) + dx, Math.round(b.y) + 34 + dy).setFrame(TIP[Math.max(0, f - (i & 1))]!).setFlipX(dx > 0);
          }
          if (full && fresh && t % 2 === 0) {
            const s = this.dice.next() < 0.5 ? -1 : 1;
            this.parts.add(b.x + s * this.dice.span(18, 28), b.y + 40, s * this.dice.span(0.13, 0.6), this.dice.span(-1.2, -0.55), 34, this.dice.next() < 0.5 ? FX_COL.dry : FX_COL.stone, 1 + (t & 2) / 2, P_FALL);
          }
        }
      }
      if (b.kind === 'lich' && a && b.deathTick < 0) {
        if (a.pattern === 'soulfire' && t >= a.windStart && t <= a.fire && full && fresh && t % 2 === 0) {
          // embers of the violet fire are drawn in from both sides and from above (they stop short of its own flames)
          const side = Math.floor(this.dice.next() * 3) - 1;
          const off = this.dice.span(-15, 15);
          this.parts.add(b.x + (side ? side * 37 : off), b.y - 15 + (side ? off : -37), -side * 0.65, side ? 0 : 0.65, 22, t & 2 ? FX_COL.violet : FX_COL.violetDark);
        }
        if (a.pattern === 'grasp' && t >= a.windStart && t <= a.fire) for (const [x, y] of a.points) cracks = this.crack(cracks, x, y, Math.min(2, Math.floor(((t - a.windStart) / Math.max(1, a.fire - a.windStart)) * 3)));
      }
      if (b.pending) for (const e of b.pending) if (e.op === 'grasp') cracks = this.crack(cracks, e.x, e.y, 2);
      for (const s of this.scars) if (this.now - s.at < 40) cracks = this.crack(cracks, s.x, s.y, 3);
      this.cueTick = this.now;
      this.bossX = b.x;
      this.bossY = b.y;
    }
    for (let i = tips; i < this.tips.length; i++) this.tips[i]!.setVisible(false);
    for (let i = cracks; i < this.fissures.length; i++) this.fissures[i]!.setVisible(false);
    this.maskHero = st.hero; // (both lie above him)
    this.drawFrame(m);
    this.drawCut(st, full);
    this.maskHero = null;
  }

  /** The peal / echo: a pale line along the edge of the view that crumbles (quiet: one steady dotted line). */
  private drawFrame(m: FxModes): void {
    const age = this.now - this.frameAt;
    if (age < 0 || age >= 30) return;
    const { x0, y0, x1, y1 } = this.host.view();
    const g = this.top;
    const step = m.cue === 'full' ? (age < 10 ? 2 : age < 20 ? 4 : 7) : 4;
    g.fillStyle(FX_COL.bone, 1);
    for (let l = 0; l < this.frameLines; l++) {
      const d = 1 + l * 3;
      for (let x = x0 + d; x < x1 - d; x += step) {
        this.px(g, x, y0 + d);
        this.px(g, x, y1 - d - 1);
      }
      for (let y = y0 + d; y < y1 - d; y += step) {
        this.px(g, x0 + d, y);
        this.px(g, x1 - d - 1, y);
      }
    }
  }

  /** The opening a parry cut into the Toller's ring: bright posts on both of its sides that travel with the ring. */
  private drawCut(st: SimState, full: boolean): void {
    const age = this.now - this.cutAt;
    const ring = age >= 0 && age < 60 ? st.rings?.find((q) => q.id === this.cutId) : undefined;
    if (!ring) return;
    const g = this.top;
    g.fillStyle(full && age < 10 ? FX_COL.gold : FX_COL.amber, 1);
    const post = Math.min(0.2, 5 / Math.max(8, ring.r)); // the posts stand just inside the opening
    for (const q of ring.gaps) {
      const half = Math.atan2(q.sin, q.cos);
      const mid = Math.atan2(q.y, q.x);
      if (half <= post) continue;
      for (const s of [-1, 1]) {
        const a = mid + s * (half - post);
        for (let d = -3; d <= 3; d++) {
          const x = Math.round(ring.x + Math.cos(a) * (ring.r + d));
          const y = Math.round(ring.y + Math.sin(a) * (ring.r + d));
          if (projectileNear(st, x, y, 12)) continue;
          if (this.onHero(st.hero, x, y)) continue;
          g.fillRect(x, y, full ? 2 : 1, full ? 2 : 1); // (the keep-out grid marks the whole circle, its openings too: checked by hand here)
        }
      }
    }
  }

  // ---------------------------------------------------------------- pickups

  /** The pickup's cue: appearing (a ring closes, motes fall in) or taken (motes fly out; the gold ring is the game's). */
  private cue(x: number, y: number, col: number, appear: boolean, full: boolean): void {
    if (RUNES.some((r) => Math.hypot(r.x - x, r.y - y) < FX.runeClear)) return; // (a circle there reads as a rune burst)
    const n = full ? (appear ? 8 : 14) : 5;
    for (let i = 0; i < n; i++) {
      const a = (2 * Math.PI * (i + 0.5 * this.dice.next())) / n;
      const v = full ? this.dice.span(0.6, 1) : 0.33;
      const [cx, cy] = [Math.cos(a), Math.sin(a)];
      if (appear) this.parts.add(x + cx * 14, y + cy * 14, -cx * v, -cy * v, 16, col, 1, P_TOP);
      else this.parts.add(x + cx * 6, y + cy * 6, cx * v, cy * v, this.dice.span(18, 30), col, full && i % 3 === 0 ? 2 : 1, P_TOP | P_FADE);
    }
    if (!full) return;
    if (appear) {
      this.ring(x, y, 15, 8, 26, col, 2, 0, true);
      this.ring(x, y, 8, 11, 16, col, 3, 26, true);
    } else if (col === FX_COL.teal) this.ring(x, y, 8, 16, 20, col, 1, 0, true);
  }

  // ---------------------------------------------------------------- popups

  /**
   * Where a popup may go (its centre): the game's own choice, else above / below / beside the hero, the first place that
   * touches no threat, no telegraph, no other popup and nothing of the hero's parry zone. A hero with the golden shield
   * walks into what is in front of him, and amber cannot be read on gold: those places come last. No such place: no popup
   * (null), the HUD score pulses instead.
   */
  popup(st: SimState, p: SimParams, b: LabelBounds, x: number, y: number, w: number): { x: number; y: number } | null {
    this.stamp(st, p);
    const h = st.hero;
    const R = p.parryRadius + 3;
    const half = w / 2;
    const guard = this.shield.propBox() !== null;
    for (let k = guard ? 0 : 5; k < 10; k++) {
      const i = k % 5;
      const cx = Math.round(Math.max(b.minX + half, Math.min(b.maxX - half, i === 0 ? x : i === 3 ? h.x - R - half - 1 : i === 4 ? h.x + R + half + 1 : h.x)));
      const cy = Math.round(i === 0 ? y : i === 1 ? h.y - R - 5 : i === 2 ? h.y + R + 5 : h.y);
      if (cy - 4 < b.minY || cy + 4 > b.maxY) continue;
      if (k < 5 && (cx - h.x) * h.aimX + (cy - h.y) * h.aimY > 1) continue; // in front of him: the second round
      // the distance from the hero to the label's box: outside his zone
      const dx = Math.max(0, Math.abs(cx - h.x) - half);
      const dy = Math.max(0, Math.abs(cy - h.y) - 4);
      if (dx * dx + dy * dy < R * R) continue;
      if (this.keep.touches(cx - half, cy - 4, cx + half, cy + 4) || this.overLabel(cx, cy, half)) continue;
      return { x: cx, y: cy };
    }
    if (this.modes.score === 'full') {
      this.scene.tweens.killTweensOf(this.host.score);
      this.host.score.setScale(1);
      this.scene.tweens.add({ targets: this.host.score, scale: 1.25, duration: 90, yoyo: true, onComplete: () => this.host.score.setScale(1) });
    }
    return null;
  }

  private overLabel(x: number, y: number, half: number): boolean {
    return this.labels.some((o) => !!o && o.active && Math.abs(o.x - x) < half + o.width / 2 + 4 && Math.abs(o.y - y) < 14);
  }

  watch(o: Label): void {
    let i = this.labels.findIndex((q) => !q || !q.active);
    if (i < 0) i = 0;
    this.labels[i] = o;
  }

  private drawLabels(st: SimState): void {
    const h = st.hero;
    const [sw, sh] = this.host.hero().size;
    for (let i = 0; i < this.labels.length; i++) {
      const o = this.labels[i];
      if (!o) continue;
      if (!o.active) {
        this.labels[i] = null; // it faded out on its own
        continue;
      }
      const [hw, hh] = [o.width / 2, o.height / 2]; // origin 0.5
      const hero = st.alive && Math.abs(o.x - h.x) < hw + sw / 2 && Math.abs(o.y - (h.y - (sh / 2 - FEET_Y))) < hh + sh / 2;
      if (!hero && !this.keep.touches(o.x - hw, o.y - hh, o.x + hw, o.y + hh)) continue;
      o.setVisible(false); // it never comes back: its message is in the HUD
      this.labels[i] = null;
    }
  }

  /** Once per sim tick, after its events. */
  tick(st: SimState, p: SimParams): void {
    this.now++;
    this.parts.step();
    this.shield.tick(st);
    const m = this.modes;
    const d = this.dash;
    if (d && d.end < 0) {
      if (!isDashing(st, p)) d.end = this.now;
      if (m.dash === 'full' ? this.now - d.at > 3 && (this.now - d.at) % 3 === 1 : m.dash === 'quiet' && this.now - d.at === 1) {
        const g = this.ghosts[this.ghostNext++ % this.ghosts.length]!;
        g.at = this.now;
        g.img.setFrame(GHOST[0]!);
        g.img.setPosition(Math.round(st.hero.x), Math.round(st.hero.y) + FEET_Y - g.img.height / 2).setFlipX(d.flip);
      }
    }
    if (m.motes !== 'off' && this.now % (m.motes === 'full' ? 9 : 18) === 0) this.mote();
    this.boss.step(st, p, m);
    // a few more pale specks while the clearing stirs
    if (m.clearing === 'full' && m.motes === 'full' && this.boss.scene.stir > 0.7 && this.now % 14 === 0) {
      const { x0, y0, x1, y1 } = this.host.view();
      const d = this.dice;
      this.parts.add(d.span(x0, x1), d.span(y0, y1), d.span(-0.3, 0.3), d.span(-0.22, -0.05), d.span(80, 130), FX_COL.moon, 1, P_AIR | P_FADE);
    }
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
      this.owed++;
      this.parts.step();
    }
  }

  /** One more mote: an ember rising from a lamp, or a pale speck that drifts over the clearing. */
  private mote(): void {
    const d = this.dice;
    const { x0, y0, x1, y1 } = this.host.view();
    if (d.next() < 0.4) {
      const i = Math.floor(d.next() * this.lights.length);
      const l = this.lights[i];
      if (l && this.lampLevel(i) > 0.8) this.parts.add(l.x + d.span(-9, 9), l.y + d.span(-8, 0), d.span(-0.06, 0.06), d.span(-0.26, -0.12), d.span(110, 220), d.next() < 0.3 ? FX_COL.amber : FX_COL.dry, 1, P_MOTE | P_FADE);
    } else this.parts.add(d.span(x0, x1), d.span(y0, y1), d.span(-0.1, 0.16), d.span(-0.1, 0.03), d.span(150, 280), d.next() < 0.5 ? FX_COL.moon : FX_COL.dry, 1, P_MOTE | P_FADE);
  }

  private pulse(k: number): void {
    this.edgeAt = this.now;
    this.edgeK = k;
  }

  private ring(x: number, y: number, r0: number, r1: number, ticks: number, col: number, step = 1, delay = 0, top = false): void {
    const r = this.rings.find((q) => q.at < 0 || this.now - q.at >= q.ticks);
    if (r) Object.assign(r, { at: this.now + delay, ticks, x, y, r0, r1, col, step, top });
  }

  // ---------------------------------------------------------------- drawing

  draw(st: SimState, p: SimParams): void {
    const c = this.host.controls();
    const m = fxModes(c);
    if (m !== this.modes) this.quiet(); // a control was switched in the middle of a run (or the automatic drop fired)
    this.modes = m;
    for (; this.owed > 0; this.owed--) if (!st.alive) this.boss.step(st, p, m);
    this.stamp(st, p);
    this.g.clear();
    this.top.clear();
    this.drawLabels(st);
    this.drawPickup(st, m);
    this.drawGround(st, m);
    this.drawGlows(st, m);
    this.rim.clear();
    threatRims(st, p, this.rimRect);
    this.drawEdge(m);
    this.drawCues(st, m);
    this.drawDash(st, m);
    this.drawRings(st);
    this.drawParticles(st);
    this.maskHero = null;
    this.boss.draw(st, p, m, this.now);
    this.shield.draw(st, p, c, m, this.host.ram());
  }

  private stamp(st: SimState, p: SimParams): void {
    const b = st.boss;
    stampThreats(this.keep, st, p, b ? bossLook(b.kind).box : null);
    if (st.ward) this.keep.spot(st.ward.x, st.ward.y, WARD_LOOK.to); // (not a threat, but it must stay as readable)
  }

  /**
   * The pickup above every prop with a coloured glow and a slow pulse (its place and its blink are the game's). A
   * projectile or the hero close to it is raised above it, so it hides neither; next to anything bigger (a caster, a
   * boss, a knot, a wall, a boss move's cue) it goes back to its place among the y-sorted world.
   */
  private drawPickup(st: SimState, m: FxModes): void {
    const pk = st.pickup;
    const on = !!pk;
    this.pickGlow.setVisible(on);
    if (!pk) return;
    const { pickup, pickupGlow, orbs, heroParts } = this.host;
    pickupGlow.setVisible(false); // the new glow replaces the old ring
    const f = m.pickup === 'full' ? PULSE[(st.tick >> 4) & 3]! : 1;
    this.pickGlow.setPosition(pk.x, pk.y).setFrame((pk.kind === 'slow' ? GLOW_TEAL : GLOW_GOLD)[f]!);
    // the bright glow would swallow the edge of a threat beside it: it waits until the threat is gone
    if (this.keep.touches(pk.x - GLOW_R, pk.y - GLOW_R, pk.x + GLOW_R, pk.y + GLOW_R)) this.pickGlow.setVisible(false);
    if (pickupCrowded(st, pk.x, pk.y)) {
      this.pickGlow.setDepth(pickup.depth - 1);
      return;
    }
    pickup.setDepth(PICKUP_DEPTH);
    this.pickGlow.setDepth(PICKUP_DEPTH - 0.05);
    const h = st.hero;
    const [sw, sh] = this.host.hero().size;
    const hero = Math.abs(h.x - pk.x) < 18 + sw / 2 && Math.abs(h.y - pk.y) < 12 + sh;
    for (const pr of st.projectiles) {
      const near = 16 + spriteHalf(pr.kind);
      // (also the ones round a raised hero: they keep their order with him)
      if ((Math.abs(pr.x - pk.x) < near && Math.abs(pr.y - pk.y) < near) || (hero && Math.abs(pr.x - h.x) < near + 14 && Math.abs(pr.y - h.y) < near + 14)) raise(orbs.get(pr.id));
    }
    if (hero) for (const o of heroParts) raise(o);
  }

  private drawGround(st: SimState, m: FxModes): void {
    for (const d of this.details) d.setVisible(m.ground !== 'off');
    for (let i = 0; i < this.lights.length; i++) {
      const l = this.lights[i]!.setVisible(m.light !== 'off').setAlpha(this.lampLevel(i));
      // a gentle flicker: each lamp is a little smaller now and then (never all at once)
      l.setFrame(LIGHT[m.light === 'full' && ((((this.now >> 3) + i * 5) * 7) >> 2) % 5 === 0 ? 0 : 1]!);
    }
    const drift = m.fog === 'full' ? this.now : 0;
    for (const b of this.banks) {
      const a = m.fog === 'off' ? 0 : FX.fog.alpha * fogLane(b.y, st.hero.y) * this.boss.fogLift(b.y, m);
      b.img.setVisible(a > 0);
      if (a <= 0) continue;
      const span = 500; // the arena and a bank's width: it wraps outside
      const x = (((b.x + drift * b.v) % span) + span) % span;
      b.img.setAlpha(a).setPosition(Math.round(x + this.boss.push(x, m)) - 10, b.y);
    }
  }

  private readonly rimRect = (x: number, y: number, w: number, h: number, k: number): void => {
    this.rim.fillStyle(FX_COL.bg0, RIM.alpha * k).fillRect(x, y, w, h);
  };

  private drawGlows(st: SimState, m: FxModes): void {
    let n = 0;
    if (m.glow !== 'off')
      for (const pr of st.projectiles) {
        if (n >= FX.glows) break;
        if (st.tick - pr.born < FX.glowDelayTicks || (pr.expires >= 0 && st.tick >= pr.expires)) continue; // fading in / out
        const [x, y] = [Math.round(pr.x), Math.round(pr.y)];
        if (this.glowNear(x, y, n)) continue; // two overlapping glows would be too dense to read the threats on them
        const red = pr.kind === 'blade';
        const f = red ? (m.glow === 'full' ? (st.tick >> 3) & 1 : 0) : glowFrame(pr.kind);
        this.glows[n++]!.setVisible(true).setFrame(red ? GLOW_RED[f]! : GLOW_VIOLET[f]!).setPosition(x, y);
      }
    for (let i = n; i < FX.glows; i++) this.glows[i]!.setVisible(false);
    this.heroGlow.setVisible(st.alive && m.glow !== 'off').setPosition(Math.round(st.hero.x), Math.round(st.hero.y) + 2)
      .setFrame(GLOW_HERO[m.glow === 'full' ? (st.tick >> 5) & 1 : 0]!);
  }

  private glowNear(x: number, y: number, n: number): boolean {
    for (let i = 0; i < n; i++) if (Math.abs(this.glows[i]!.x - x) < FX.glowGap && Math.abs(this.glows[i]!.y - y) < FX.glowGap) return true;
    for (const l of this.lights) if (l.visible && l.alpha > 0.5 && Math.abs(l.x - x) < 32 && Math.abs(l.y - y) < 17) return true; // a lamp's pool lights the ground already
    return false;
  }

  /** Afterimages on the floor along the dash and a thinning pale streak (`dash` is set only for a hero who has them). */
  private drawDash(st: SimState, m: FxModes): void {
    for (const g of this.ghosts) {
      const age = this.now - g.at;
      const on = m.dash !== 'off' && age < GHOST_TICKS;
      g.img.setVisible(on);
      if (on) g.img.setFrame(GHOST[age < GHOST_TICKS / 2 ? 0 : 1]!);
    }
    const d = this.dash;
    if (d && d.end < 0 && !st.alive) d.end = this.now; // (he died in the dash: the sim's ticks, which end it, have stopped)
    if (!d || m.dash !== 'full') return;
    const age = d.end < 0 ? 0 : this.now - d.end;
    if (age >= 10) return void (this.dash = null);
    const h = st.hero;
    if (d.end < 0) [this.tipX, this.tipY] = [h.x, h.y];
    const len = Math.hypot(this.tipX - d.x, this.tipY - d.y);
    if (len < 4) return;
    const [ux, uy] = [(this.tipX - d.x) / len, (this.tipY - d.y) / len];
    const gap = 2 + (age >> 1);
    for (let k = -1; k <= 1; k++) {
      this.g.fillStyle(k === 0 ? FX_COL.bone : FX_COL.moon, 1);
      for (let s = len / 3 + age * 2 + (k & 1) * 4; s < len - 6; s += gap) this.px(this.g, Math.round(d.x + ux * s - uy * k * 3), Math.round(d.y + uy * s + ux * k * 3));
    }
  }
  private tipX = 0;
  private tipY = 0;

  /** The dark pulse of the edge: four nested steps of bg0 along the border of what is visible (under every threat). */
  private drawEdge(m: FxModes): void {
    const g = this.edge;
    g.clear();
    const k = m.edge === 'off' ? 0 : pulseShape(this.now - this.edgeAt, FX.edge.ticks) * this.edgeK * (m.edge === 'quiet' ? 0.5 : 1);
    if (k <= 0) return;
    const { x0, y0, x1, y1 } = this.host.view();
    g.fillStyle(FX_COL.bg0, k);
    for (let i = 4; i >= 1; i--) {
      const d = Math.round((FX.edge.depthPx * i) / 4);
      g.fillRect(x0, y0, x1 - x0, d).fillRect(x0, y1 - d, x1 - x0, d).fillRect(x0, y0 + d, d, y1 - y0 - 2 * d).fillRect(x1 - d, y0 + d, d, y1 - y0 - 2 * d);
    }
  }

  /** Set while the pickup's cues are drawn (they lie above the hero): his box stays free. */
  private maskHero: { x: number; y: number } | null = null;

  /** Is (x, y) on the hero's sprite or right beside it? */
  private onHero(at: { x: number; y: number }, x: number, y: number): boolean {
    const [w, h] = this.host.hero().size;
    return Math.abs(x - at.x) < w / 2 + 2 && Math.abs(y - (at.y - (h / 2 - 5))) < h / 2 + 4;
  }

  /** One pixel (or a small square) of a bright effect, unless a threat is near. */
  private px(g: Phaser.GameObjects.Graphics, x: number, y: number, size = 1): void {
    if (this.maskHero && this.onHero(this.maskHero, x, y)) return;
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

  private drawRings(st: SimState): void {
    for (const r of this.rings) {
      const age = this.now - r.at;
      if (r.at < 0 || age < 0 || age >= r.ticks) continue;
      const k = age / r.ticks;
      const g = r.top ? this.top : this.g;
      this.maskHero = r.top ? st.hero : null;
      g.fillStyle(r.col, 1);
      // it thins out as it spreads (no alpha: the pixel art fades by dropping pixels)
      this.circle(g, r.x, r.y, r.r0 + (r.r1 - r.r0) * (1 - (1 - k) * (1 - k)), r.step + (k > 0.55 ? 1 : 0) + (k > 0.8 ? 2 : 0));
    }
  }

  private drawParticles(st: SimState): void {
    const q = this.parts;
    if (q.count === 0) return;
    let col = -1;
    let last: Phaser.GameObjects.Graphics | null = null;
    const motes = this.modes.motes === 'off'; // (switched off in the middle of a run: gone at once)
    for (let i = 0; i < FX.particles; i++) {
      if (!q.shown(i) || (motes && q.flags[i]! & P_MOTE)) continue;
      const top = (q.flags[i]! & P_TOP) !== 0;
      const g = top ? this.top : this.g;
      if (q.col[i] !== col || g !== last) g.fillStyle((col = q.col[i]!), 1);
      last = g;
      this.maskHero = top ? st.hero : null;
      this.px(g, Math.round(q.x[i]!), Math.round(q.y[i]!), q.size[i]);
    }
  }

  /** The edge markers of the zoomed phone view, merged (src/render/markerView.ts); returns how many are drawn. */
  markers(g: MarkerPen, raw: readonly EdgeMarker[], rect: ViewRect, st: SimState): number {
    const list = clusterMarkers(raw, rect, MARKER_RULES, { hero: st.hero, tick: st.tick, memory: this.marks });
    drawMarkers(g, list);
    return list.length;
  }

  /** Numbers for the tests and the performance script. */
  stats(): { parts: number; motes: number; rings: number; glows: number; scene: { phase: string; k: number; gloom: number }; modes: FxModes } {
    const { phase, k, gloom } = this.boss.scene;
    return { scene: { phase, k, gloom }, parts: this.parts.count, motes: this.parts.motes, rings: this.rings.filter((r) => r.at >= 0 && this.now - r.at < r.ticks).length, glows: this.glows.filter((o) => o.visible).length, modes: this.modes };
  }
}

const TIP = [0, 1, 2, 3].map((i) => frame('fx_root_tip', i));
/** Three stages under a live hand, then the scar it leaves (all stone: the red of the hand is its own crack ring). */
const FISSURE = [0, 1, 2, 3].map((i) => frame('fx_ground_crack', i));
/** The root tips round the Thorn Mother's hem [dx, dy]. */
const TIPS: readonly (readonly [number, number])[] = [[-26, 0], [-19, 6], [-10, 9], [10, 9], [19, 6], [26, 0]];
const GHOST_TICKS = 16;
const GHOST = [0, 1].map((i) => frame('fx_ghost_knight', i));
const GLOW_VIOLET = [0, 1, 2].map((i) => frame('fx_glow_violet', i));
const GLOW_RED = [0, 1].map((i) => frame('fx_glow_blood', i));
const GLOW_TEAL = [0, 1, 2].map((i) => frame('fx_glow_teal', i));
const GLOW_GOLD = [0, 1, 2].map((i) => frame('fx_glow_gold', i));
/** The reach of the pickup's glow at its widest. */
const GLOW_R = 14;
/** The pickup's slow pulse (frame per 16 ticks): about one breath per second. */
const PULSE = [0, 1, 2, 1];
const GLOW_HERO = [0, 1].map((i) => frame('fx_glow_hero', i));
const LIGHT = [0, 1].map((i) => frame('fx_light', i));

function projectileNear(st: SimState, x: number, y: number, d: number): boolean {
  for (const o of st.projectiles) if (Math.abs(o.x - x) < d && Math.abs(o.y - y) < d) return true;
  return false;
}

/** Lift an object of the y-sorted world above the raised pickup, keeping its order among the lifted ones. */
function raise(o: Deep | undefined): void {
  if (o && o.depth < PICKUP_DEPTH) o.setDepth(PICKUP_DEPTH + 0.2 + o.depth / 2000);
}

/** Is something bigger than a projectile at the pickup's place (then it stays in the y-sorted world)? */
export function pickupCrowded(st: SimState, x: number, y: number): boolean {
  const near = (ox: number, oy: number, rx: number, ry: number): boolean => Math.abs(ox - x) < rx + 14 && Math.abs(oy - y) < ry + 14;
  for (const c of st.casters) if (near(c.x, c.y - 9, 10, 13)) return true;
  if (st.knots) for (const k of st.knots) if (near(k.x, k.y, 6, 6)) return true;
  if (st.walls) for (const w of st.walls) if (Math.abs(w.pos - (w.axis === 'x' ? x : y)) < 20) return true;
  const b = st.boss;
  if (!b) return false;
  if (near(b.x, b.y + 4, 26, 42)) return true;
  if (b.attack) for (const [px, py] of b.attack.points) if (near(px, py, 12, 12)) return true;
  if (b.pending) for (const e of b.pending) if ('x' in e && near(e.x, e.y, 12, 12)) return true;
  return false;
}

/** Props that light the ground, and how far below their base the pool lies. */
export const LAMPS: Partial<Record<string, number>> = { gas_lamp_0: -2, gas_lamp_short: -2, hunter_wagon: 6, cabin_window: 2 };

/** Ground details [sprite, frame, x, y, flipped]: fixed places outside the calm zone, clear of the rune stones. */
const DETAILS: readonly (readonly ['fx_crack' | 'fx_dust', number, number, number, boolean])[] = [
  ['fx_crack', 0, 86, 72, false], ['fx_crack', 1, 152, 58, false], ['fx_crack', 2, 246, 50, false], ['fx_crack', 3, 306, 58, true],
  ['fx_crack', 1, 402, 178, true], ['fx_crack', 0, 356, 192, true], ['fx_crack', 2, 74, 150, true], ['fx_crack', 3, 108, 204, false],
  ['fx_crack', 0, 200, 222, false], ['fx_crack', 2, 292, 214, false], ['fx_crack', 1, 410, 86, false],
  ['fx_dust', 0, 146, 108, false], ['fx_dust', 1, 88, 120, false], ['fx_dust', 2, 176, 64, false], ['fx_dust', 0, 222, 60, true],
  ['fx_dust', 1, 132, 188, true], ['fx_dust', 2, 240, 212, false], ['fx_dust', 1, 62, 196, false],
];
