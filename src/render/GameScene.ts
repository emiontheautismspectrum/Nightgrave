/**
 * The arena scene. It owns a Sim, feeds it one input frame per fixed 60 Hz tick and draws the result.
 * Rendering only READS sim state (and the per-tick event list); it never mutates it.
 */
import Phaser from 'phaser';
import { addText, setTextColor, setTextValue, snap, type UIText } from './text';
import { TITLE, VIEW_HEIGHT, VIEW_WIDTH } from '../config';
import { TICK_RATE, TUNING, type Difficulty } from '../data/tuning';
import { utcDateKey } from '../daily';
import { encodeReplay, type Replay } from '../sim/replay';
import { dashCooldownLeft, dashDirection, isDashing, isFading, isInvulnerable, isParryActive, parryCooldownLeft, parryCooldownOf, Sim } from '../sim/sim';
import { drawHeroFx } from './heroView';
import { arcGeom, arcPixels, type ArcGeom } from './knightArc';
import { heroDef } from '../data/heroes';
import { HeroPose, ticksOf, wantPose } from './heroPose';
import { DashFxView } from './dashFxView';
import { chevronAt, flipSide, heroAnchor, heroBox, HERO_VIEWS, ownView, pickFacing, poseKeys, ringPixels, type Facing, type HeroAnim, type HeroView, type PoseKeys, type SkinId } from './heroViews';
import { HOLLOWS, RUNES } from '../data/arena';
import type { BossKind, SimEvent } from '../sim/state';
import type { ForceAttack } from '../sim/boss';
import type { Features } from '../data/features';
import { bestScore, mergeFromDisk, persist, recordRun, save, shouldSaveRun } from '../storage';
import { ARENA_PROPS, ATLAS, MANIFEST, bgKey, createAnimations, frame, hasSprite, preloadAssets, type SpriteName } from './assets';
import { audio } from './audio';
import { pickMusic, SoundDiffer } from './audioLogic';
import { bodyNear, liftOver, OVER_BOSS, REACH } from './overBoss';
import { BossView } from './BossView';
import { online } from '../net/api';
import { SubmitPanel } from './SubmitPanel';
import { requestRelayout, setInRun } from '../web/runFlag';
import type { HeroId } from '../data/heroes';
import { boardOverlayOpen, openBoardOverlay } from '../web/boardOverlay';
import { PORTRAIT } from '../data/view';
import { portraitLayout, type PortraitLayout } from './portraitLayout';
import { heroLamps } from './shellParts';
import { SHELL_TEX, ShellView } from './shellView';
import { FollowCam } from './camera';
import { getScreen, onScreenChange } from '../web/screen';
import { textFieldFocused } from '../web/textFocus';
import { edgeMarkers, type EdgeMarker } from './edgeMarkers';
import { huntSprites } from './huntsView';
import { PalmView } from './palmView';
import { WardView } from './wardView';
import { FX_BUILD, FX_V2 } from './fxV2';
import { FxView } from './fxView';
import { LIGHT_BUILD, LIGHT_V2 } from './lightV2';
import { LightView } from './lightView';
import { decayAlpha, doubleActive, LABEL, LABEL_MS, labelSpot, multColor, type LabelAvoid, type LabelBounds } from './multFeedback';
import { emitAudioEvent } from './events';
import { InputCollector } from './input';
import { settingsPage, type MenuCtx } from './menus';
import { PerfWatch } from './perfWatch';
import { canRestart, isPortraitView, RunDriver, STEP_MS, type PauseReason } from './runDriver';
import { cardLines, ContextHints, getDevice, hintText } from './hints';
import { t as tr } from '../i18n';
import { fmtDayMonth, fmtDec, fmtInt } from '../i18n/format';
import { TouchModel, touchStick, type TouchButton, type TouchStick } from './touch';
import { C, hitPad, MenuView, onTap, type MenuPage } from './ui';

/** Top HUD band inside the arena width (x 48..432): score, multiplier, wave, ember, pickup timers, daily label, pause. */
const PAUSE_BTN = { x: 410, y: 5, w: 20, h: 16 };
const HUD_X = { score: 52, mult: 124, wave: 172, daily: 304 };
/** Zoomed phone-portrait HUD (two rows; the pause button top right comes from the portrait layout). */
const HUD_Z = { score: [4, 5], mult: [72, 5], wave: [120, 5], daily: [4, 18] } as const;
const FADE_MS = 120;
// draw order (CLAUDE.md "Arena"): ground < ground telegraphs < y-sorted world < fog/vignette/overhang < HUD
const D_GROUND_TELE = 3;
const D_YSORT = 10;
const D_FOG = 1000;
const D_HUD = 2000;
/** Translucency: props in front of an actor fade to this alpha (wide props a bit less), in ~100 ms. */
const FADE_ALPHA = 0.35;
const FADE_ALPHA_WIDE = 0.45;
const WIDE_PROP_PX = 40;
const FADE_PER_MS = (1 - FADE_ALPHA) / 100;
const FADE_PAD = 4;
const ARENA_RECT = MANIFEST.layout.arena as [number, number, number, number];
const OVERHANG_DEPTH = 8; // forest overhang reaches at most 8 px into the arena (arena_layout.OVERHANG_MAX)
/** Base y of the portal altar prop: the shade and its ignite telegraph draw in front of it. */
const ALTAR_BASE = ARENA_PROPS.props.find((p) => p.sprite === 'portal_altar')?.baseY ?? 0;
const FONT = '"Press Start 2P", monospace';

export type HeroKind = HeroId;

/** The page under the notch and the home indicator takes the shell's body colour while the shell is shown. */
function setShellPage(on: boolean): void {
  document.body.classList.toggle('shell', on);
}

export interface RunConfig {
  difficulty: Difficulty;
  hero: HeroKind;
  /** Dev only (`?hero=`, import.meta.env.DEV): overrides the saved hero for every run, never saved. */
  devHero?: HeroKind;
  /**
   * Called once per run. The seed source lives on the render side (crypto/clock are fine here, never in
   * src/sim). `label` is shown in the HUD (Hard: the UTC date the daily seed was derived from).
   */
  makeRun: () => { seed: number; label: string; date?: string };
  /** Dev only (previews/screenshots): start at this wave. Never set in production builds. Such runs are never saved. */
  startWave?: number;
  /**
   * Dev preview only (`npm run dev` with ?flags= / ?boss=, src/web/devPreview.ts): the run is simulated under these
   * variant flags and may force its first boss and that boss's attack. Never set in production builds; such a run has
   * no replay, is never saved, never submitted, never a best, and shows a PREVIEW tag. `fx`, `light`: the layer on or off
   * whatever FX_V2 / LIGHT_V2 say; `skin`: the look of another skin over the same sim hero; `hitbox`: the true hurtbox is
   * drawn (all render-only).
   */
  preview?: { features: Features; firstBoss?: BossKind; forceAttack?: ForceAttack; fx?: boolean; light?: boolean; relief?: boolean; skin?: SkinId; hitbox?: boolean };
  isTouch: () => boolean;
  /** Quit to the title screen. */
  quit: (scene: Phaser.Scene) => void;
}

export class GameScene extends Phaser.Scene {
  private cfg!: RunConfig;
  private sim!: Sim;
  private input2!: InputCollector;
  private driver!: RunDriver;
  private deadAt = 0;
  private runLabel = '';
  /** UTC date the run's seed was derived from (Hard): its daily best goes under this date, even across midnight. */
  private runDate = '';
  private runSeed = 0;
  private submit: SubmitPanel | null = null;
  private sounds = new SoundDiffer();
  private menu!: MenuView;
  private hint: Phaser.GameObjects.Container | null = null;
  private pauseBtn!: Phaser.GameObjects.Container;
  private touchGfx!: Phaser.GameObjects.Graphics;
  /** Dash direction chevron (render-only; the same pure rule the sim uses). */
  private chevron!: Phaser.GameObjects.Graphics;
  /** Parry zone (shield arc / ring), aim indicator, guard pips, ember trail (src/render/heroView.ts). */
  private heroFx!: Phaser.GameObjects.Graphics;
  /** The Knight's always-visible shield arc (one reused Graphics, redrawn only when it changes). */
  private arcGfx!: Phaser.GameObjects.Graphics;
  private arcPx: number[] = [];
  private arcKey = { x: NaN, y: NaN, ax: NaN, ay: NaN, pulse: false, reduced: false, on: false };
  /** The Monk's palm (src/render/palmView.ts) and the Mage's ward (wardView.ts); null for every other hero. */
  private palm: PalmView | null = null;
  /** The new dash of the Knight and of the Monk (src/render/dashFxView.ts); null for every other hero, in a borrowed skin and with FEATURES.newHeroes off. */
  private dashFx: DashFxView | null = null;
  /** The hero's own objects in the y-sorted world: effects v2 lifts them above a pickup close by. */
  private heroParts: (Phaser.GameObjects.GameObject & { depth: number; setDepth(d: number): unknown })[] = [];
  private ward: WardView | null = null;
  private touchIcons: Phaser.GameObjects.Image[] = [];
  /** The phone-portrait console shell (src/render/shellView.ts); visible only while the zoomed view has a shell. */
  private shellView!: ShellView;
  private pausePill!: Phaser.GameObjects.Image;
  /** The automatic drop to low effects: one per session (the scene is reused by every run). */
  private readonly perf = new PerfWatch();
  private mist: Phaser.GameObjects.Image | null = null;
  lastReplay: Replay | null = null;

  private hero!: Phaser.GameObjects.Sprite;
  /** The look of this run's hero (src/render/heroViews.ts), its sprite keys, and what is being shown of it. */
  private view!: HeroView;
  private poses!: PoseKeys;
  private pose: HeroAnim = 'idle';
  private face: Facing = 'side';
  /** Which pose and for how long, by sim ticks (src/render/heroPose.ts): never by render frames. */
  private timing = new HeroPose(0, 0);
  private declare hitboxGfx?: Phaser.GameObjects.Graphics;
  private shadow!: Phaser.GameObjects.Image;
  private pulse!: Phaser.GameObjects.Sprite;
  private reticle!: Phaser.GameObjects.Image;
  private fog!: Phaser.GameObjects.TileSprite;
  private runes: Phaser.GameObjects.Sprite[] = [];
  private runeOverlay: Phaser.GameObjects.Sprite[] = [];
  private overhang!: Phaser.GameObjects.Image;
  private ground!: Phaser.GameObjects.Image;
  private parallax: { sprite: Phaser.GameObjects.TileSprite; k: number }[] = [];
  /** Placed props, y-sorted with the actors; `alpha` eases toward 1 or the translucency target. */
  private props: { s: Phaser.GameObjects.Sprite; x0: number; y0: number; x1: number; y1: number; base: number; fade: number }[] = [];
  private casterViews = new Map<number, { body: Phaser.GameObjects.Sprite; tele: Phaser.GameObjects.Sprite; fx: Phaser.GameObjects.Sprite }>();
  private orbs = new Map<number, Phaser.GameObjects.Sprite>();
  /** Ids destroyed by a parry this frame: removed instantly (the spark replaces them), others fade out. */
  private parried = new Set<number>();
  private hudScore!: UIText;
  private hudMult!: UIText;
  /** Double Score: a small gold X2 tag next to the score, and a thin gold outline around the arena edge. */
  private hudX2!: UIText;
  private dblGfx!: Phaser.GameObjects.Graphics;
  /** Where this tick's parried projectiles died (their points popups): the multiplier label keeps clear of them. */
  private killsThisTick: LabelAvoid[] = [];
  private pointsThisTick = 0;
  /** Live floating labels and rings: removed on an instant restart. */
  private fx: Phaser.GameObjects.GameObject[] = [];
  private hudWave!: UIText;
  private hudDaily!: UIText;
  private banner!: UIText;
  private icons!: { parry: Phaser.GameObjects.Image; parryRing: Phaser.GameObjects.Image; dash: Phaser.GameObjects.Image; dashRing: Phaser.GameObjects.Image };
  private panel!: Phaser.GameObjects.Container;
  private panelText!: UIText;
  private bossView!: BossView;
  private vigOuter!: Phaser.GameObjects.Image;
  /** Zoomed phone-portrait view (render-only): on while a phone in portrait plays; menus use the full arena. */
  private zoomed = false;
  private portrait = false;
  /** Any tick of this run played with the zoomed view (replay / board metadata only). */
  private runZoomed = false;
  /** The portrait layout for the real screen (recomputed on a screen change or a left-handed switch). */
  private pl: PortraitLayout = this.portraitLayoutNow();
  private follow = this.makeFollow();
  private camLast = { x: 0, y: 0 };
  private uiCam: Phaser.Cameras.Scene2D.Camera | null = null;
  private markGfx!: Phaser.GameObjects.Graphics;
  private hudBand!: Phaser.GameObjects.Rectangle;
  private pauseRect: { x: number; y: number; w: number; h: number } = PAUSE_BTN;
  private boardBtn: UIText | null = null;
  private markerCount = 0;
  /** The effects v2 layer (src/render/fxV2.ts); null while FX_V2 is off or the dev preview turned it off (`?fx=0`). */
  private declare fx2: FxView | null;
  /** The light layer (src/render/lightV2.ts); null while LIGHT_V2 is off or the dev preview turned it off (`?light=0`). */
  private declare light2: LightView | null;
  private reducedMq = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;

  constructor() {
    super('game');
  }

  init(cfg: RunConfig): void {
    this.cfg = cfg;
  }

  preload(): void {
    preloadAssets(this);
  }

  create(): void {
    createAnimations(this);
    this.uiCam = null; // the camera manager destroyed the old one on shutdown (a scene restart reuses this instance)
    this.palm = null; // (likewise)
    this.dashFx = null;
    this.ward = null;
    this.zoomed = false;
    // the world / HUD camera split is assigned right before every render (objects created anywhere this frame too)
    this.events.on(Phaser.Scenes.Events.PRE_RENDER, this.filterCameras, this);
    this.buildArena();
    // y-sorted world: props, casters, hero, projectiles and effects all use depth = Y_SORT + base y
    this.takeView();
    this.shadow = this.add.image(0, 0, ATLAS, frame(this.view.shadow as SpriteName));
    this.hero = this.add.sprite(0, 0, ATLAS, frame(this.poses.idle.side as SpriteName)).setOrigin(0.5, 1); // y = the feet line
    this.pulse = this.add.sprite(0, 0, ATLAS, frame('parry_pulse')).setVisible(false);
    // fog, vignette and the thin near-forest overhang above the world, then telegraph copies, reticle, HUD
    // flat layers are palette-pure PNGs made translucent here (alphas shared with previews/checks via the manifest)
    const al: Record<string, number> = MANIFEST.layout.alphas;
    this.fog = this.add.tileSprite(0, 0, VIEW_WIDTH, VIEW_HEIGHT, bgKey('fog_overlay')).setOrigin(0).setDepth(D_FOG);
    this.fog.setAlpha(al.fog_overlay ?? 1);
    this.add.image(0, 0, bgKey('vignette')).setOrigin(0).setDepth(D_FOG + 1).setAlpha(al.vignette ?? 1);
    this.vigOuter = this.add.image(0, 0, bgKey('vignette_outer')).setOrigin(0).setDepth(D_FOG + 1).setAlpha(al.vignette_outer ?? 1);
    this.add.image(0, 0, bgKey('forest_near')).setOrigin(0).setDepth(D_FOG + 2);
    // the thin overhang reaching into the arena (<= 8 px) fades like a prop when an actor comes near the edge
    this.overhang = this.add.image(0, 0, bgKey('forest_overhang')).setOrigin(0).setDepth(D_FOG + 2);
    this.buildTelegraphOverlay();
    // the reticle is a world object (the cursor target), above fog and overhang, below the HUD
    this.reticle = this.add.image(0, 0, ATLAS, frame('cursor_reticle')).setDepth(D_FOG + 5);
    this.markGfx = this.add.graphics().setDepth(D_FOG + 6);
    // the shell's base image is the first HUD-depth object: every HUD object draws above it
    this.shellView = new ShellView(this, D_HUD);
    // dev / smoke-test builds only: the shell's layout, parts and baked canvas for tests-e2e/shell.cjs (never in a
    // production bundle: tests/prodbundle.test.ts)
    if (import.meta.env.DEV || import.meta.env.VITE_SMOKE === '1')
      (window as unknown as { __ngShell?: () => object }).__ngShell = () => ({
        visible: this.shellView.visible,
        bakes: this.shellView.bakes,
        textures: this.textures.getTextureKeys().length,
        layout: this.pl,
        parts: this.shellView.parts,
        canvas: this.textures.exists(SHELL_TEX) ? this.textures.get(SHELL_TEX).getSourceImage() : null,
        atlas: this.textures.get(ATLAS).getSourceImage(),
        frames: this.textures.get(ATLAS).getFrameNames().filter((n) => n.startsWith('shell_')).map((n) => { const f = this.textures.getFrame(ATLAS, n); return [n, f.cutX, f.cutY, f.cutWidth, f.cutHeight]; }),
        panel: this.panel.visible ? this.panel.getBounds() : null,
        body: getComputedStyle(document.body).backgroundColor,
        // HUD texts (non-empty, visible) and the pause target: the per-language overlap check (tests-e2e/layout.cjs)
        hud: [this.hudScore, this.hudMult, this.hudX2, this.hudWave, this.hudDaily].filter((o) => o.visible && o.text.trim() !== '').map((o) => { const b = o.getBounds(); return { text: o.text, box: [b.x, b.y, b.width, b.height] }; }),
        pauseHit: this.pauseHitRect(),
        W: this.scale.width,
        H: this.scale.height,
        base: { x: this.shellView.debugBase().x, y: this.shellView.debugBase().y, w: this.shellView.debugBase().width },
      });
    this.buildHud();
    this.bossView = new BossView(this, { ysort: D_YSORT, fog: D_FOG, hud: D_HUD }, this.vigOuter, this.banner, al.vignette_outer ?? 1);
    const st = save().settings;
    const touch = new TouchModel(touchOpts(st));
    this.input2 = new InputCollector(this, touch, {
      uiHit: (x, y) => this.uiHit(x, y),
      hero: () => this.sim.state.hero,
      onPause: () => this.togglePause(),
      onTouch: () => this.applyTouchLayout(),
      menuOpen: () => this.menu?.active === true,
      toWorld: (x, y) => {
        if (!this.zoomed) return [x, y];
        const w = this.cameras.main.getWorldPoint(x, y);
        return [w.x, w.y];
      },
    });
    this.menu = new MenuView(this, D_HUD + 10, 0.7);
    // the screen changed (rotation, browser bars, resize): the portrait layout, then the open menu
    // the screen changed (rotation, browser bars, resize): one path for the orientation, the layout and the panels
    const offScreen = onScreenChange(() => this.onResize());
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, offScreen);
    this.buildPauseButton();
    this.touchGfx = this.add.graphics().setDepth(D_HUD);
    this.chevron = this.add.graphics();
    this.heroFx = this.add.graphics();
    this.arcGfx = this.add.graphics();
    this.arcKey.on = false;
    this.arcKey.x = NaN;
    publishArc(null);
    this.touchIcons = [this.add.image(0, 0, ATLAS, frame('icon_parry')), this.add.image(0, 0, ATLAS, frame('icon_dash'))];
    for (const i of this.touchIcons) i.setDepth(D_HUD + 1);
    // auto-pause when the tab loses focus or becomes hidden, or the device rotates
    const onVis = () => {
      if (document.hidden) this.autoPause('hidden');
      else this.driver?.resume('hidden');
    };
    const onBlur = () => this.autoPause('blur');
    const onFocus = () => this.driver?.resume('blur');
    // a window resize while a board field is focused is the on-screen keyboard: never re-lay out under it (the page
    // layout re-measures once the focus leaves, src/web/textFocus.ts)
    const onOrient = () => {
      if (!textFieldFocused()) this.onResize();
    };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('blur', onBlur);
    window.addEventListener('focus', onFocus);
    window.addEventListener('resize', onOrient);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      setInRun(false);
      publishArc(null); // no run: no arc (title, menus)
      this.submit?.close();
      this.shellView.destroy();
      setShellPage(false);
      this.uiCam = null;
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('resize', onOrient);
      this.events.off(Phaser.Scenes.Events.PRE_RENDER, this.filterCameras, this); // the scene is reused on the next run
      if (this.zoomed) {
        this.zoomed = false;
        // back to the full 480x270 game for a landscape title (a portrait title sets its own size: no flicker of the
        // board panel and no extra board fetch in between)
        if (!getScreen().portrait) {
          this.scale.resize(VIEW_WIDTH, VIEW_HEIGHT);
          requestRelayout();
        }
      }
    });
    audio.setAmbience(true);
    this.heroParts = [this.hero, this.pulse, this.heroFx, this.chevron];
    const controls = () => ({ low: this.lowFx(), flashes: save().settings.reducedFlashes, motion: !!this.reducedMq?.matches });
    if (LIGHT_BUILD) this.light2 = this.cfg.preview?.light ?? LIGHT_V2 ? new LightView(this, { controls, boss: this.bossView['body'], fx: () => this.fx2 }) : null;
    if (FX_BUILD)
      this.fx2 = this.cfg.preview?.fx ?? FX_V2 ? new FxView(this, {
        controls,
        // (the layer moves these between depths; bracket access: BossView keeps them private)
        pickup: this.bossView['pickup'],
        pickupGlow: this.bossView['glow'],
        orbs: this.orbs,
        heroParts: this.heroParts,
        newDash: () => this.newDash(),
        ram: () => this.ramming(),
        score: this.hudScore,
        hero: () => this.view,
        forest: this.parallax,
        floor: [this.ground, ...(this.mist ? [this.mist] : []), ...this.parallax.map((l) => l.sprite)],
        props: this.props,
        // the edge of the screen: the arena, cut by the zoomed camera window
        view: () => {
          const [x0, y0, x1, y1] = ARENA_RECT;
          if (!this.zoomed) return { x0, y0, x1, y1 };
          const v = this.follow.rect();
          return { x0: Math.max(x0, Math.round(v.x0)), y0: Math.max(y0, Math.round(v.y0)), x1: Math.min(x1, Math.round(v.x1)), y1: Math.min(y1, Math.round(v.y1)) };
        },
      }) : null;
    this.applySettings();
    this.newRun();
    this.portrait = this.isPortrait();
    this.syncView();
  }

  // ------------------------------------------------------------------ pause, touch, settings

  private uiHit(x: number, y: number): boolean {
    if (this.menu?.active || this.hint || this.submit?.hit(x, y)) return true;
    if (this.boardBtn && this.boardBtn.visible) {
      const r = this.boardBtn.getBounds();
      const pd = hitPad(r.width, r.height, 6);
      if (x >= r.x - pd.x && x <= r.right + pd.x && y >= r.y - pd.y && y <= r.bottom + pd.y) return true;
    }
    const r = this.pauseHitRect();
    return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
  }

  /**
   * The pause button's touch target (game px, screen space): >= 44 CSS px on phones, grown upwards (off the top edge)
   * and sideways into the right margin, never down into the playfield. The same rect for Phaser and uiHit.
   */
  private pauseHitRect(): { x: number; y: number; w: number; h: number } {
    if (this.zoomed && this.pl.pauseHit) return this.pl.pauseHit; // the shell: a square >= 44 CSS px on the top plate
    const b = this.pauseRect;
    const pd = hitPad(b.w, b.h);
    const w = b.w + 2 * pd.x;
    const h = b.h + 2 * pd.y;
    const playTop = this.zoomed ? this.pl.view.y : 27;
    const bottom = Math.max(b.y + b.h, Math.min(b.y + b.h + pd.y, playTop - 1));
    const right = Math.min(this.scale.width, b.x + b.w + Math.max(pd.x, w - b.w - pd.x));
    return { x: right - w, y: bottom - h, w, h };
  }

  private buildPauseButton(): void {
    const b = PAUSE_BTN;
    const bg = this.add.rectangle(0, 0, b.w, b.h, 0x0b0d12, 0.6).setOrigin(0).setStrokeStyle(1, 0x3a4558);
    const t = addText(this, b.w / 2 - 7, b.h / 2 - 4, 'II', { color: C.bone });
    // the shell's pause pill (art, centred in its >= 44 CSS px target) replaces the plain box on the portrait shell
    this.pausePill = this.add.image(0, 0, ATLAS, frame('shell_pause')).setOrigin(0).setVisible(false);
    this.pauseBtn = this.add.container(b.x, b.y, [bg, t, this.pausePill]).setDepth(D_HUD + 1).setSize(b.w, b.h);
    // a separate invisible zone takes the taps (origin top-left: no container display-origin offset)
    this.pauseZone = this.add.zone(0, 0, 1, 1).setOrigin(0).setDepth(D_HUD + 1);
    this.setPauseHit();
    onTap(this.pauseZone, () => this.togglePause(), (down) => this.pauseBtn.setAlpha(down ? 0.6 : 1));
  }
  private pauseZone!: Phaser.GameObjects.Zone;

  /** The pause button's hit area: >= 44 CSS px on phones (the layout can change it: rotation, browser bars). */
  private setPauseHit(): void {
    const r = this.pauseHitRect();
    this.pauseZone.setPosition(r.x, r.y).setSize(r.w, r.h);
    const area = new Phaser.Geom.Rectangle(0, 0, r.w, r.h);
    if (this.pauseZone.input) this.pauseZone.input.hitArea = area;
    else this.pauseZone.setInteractive(area, Phaser.Geom.Rectangle.Contains);
  }

  /** The same portrait test as the page layout (safe-area-reduced viewport, phone). */
  private isPortrait(): boolean {
    const sc = getScreen();
    return sc.phone ? sc.portrait : isPortraitView(window.innerWidth, window.innerHeight, this.cfg.isTouch());
  }

  /** Rotating mid-run re-lays out and pauses: the player resumes deliberately (RESUME). */
  private onResize(): void {
    const p = this.isPortrait();
    if (p !== this.portrait) {
      this.portrait = p;
      if (this.driver && this.sim.state.alive && !this.hint) this.autoPause('rotate');
    }
    this.syncView();
    // a new portrait size (browser bars, keyboard): lay out again only when the layout really changed (the follow
    // camera keeps its state otherwise)
    if (this.zoomed && JSON.stringify(this.portraitLayoutNow()) !== JSON.stringify(this.pl)) this.setView(true);
    this.menu.relayout();
    this.submit?.relayout();
  }

  /** A phone in portrait always uses the portrait screen (run, pause menu, cards, death panel); landscape the arena. */
  private syncView(): void {
    const z = this.portrait;
    if (z !== this.zoomed) this.setView(z);
  }

  private portraitLayoutNow(): PortraitLayout {
    const ps = getScreen().portraitSize;
    return portraitLayout(ps.w, ps.h, ps.k, window.devicePixelRatio || 1, save().settings.leftHanded, PORTRAIT.zoom, undefined, TITLE);
  }

  private makeFollow(): FollowCam {
    const v = this.pl.view;
    return new FollowCam({
      viewW: v.w / this.pl.zoom, viewH: v.h / this.pl.zoom, worldW: VIEW_WIDTH, worldH: VIEW_HEIGHT,
      deadZone: PORTRAIT.deadZone, lead: PORTRAIT.lead, follow: PORTRAIT.follow, followReduced: PORTRAIT.followReduced,
    });
  }

  private setView(z: boolean): void {
    this.zoomed = z;
    if (z) {
      this.pl = this.portraitLayoutNow();
      this.follow = this.makeFollow();
    }
    const W = z ? this.pl.W : VIEW_WIDTH;
    const H = z ? this.pl.H : VIEW_HEIGHT;
    if (this.scale.width !== W || this.scale.height !== H) this.scale.resize(W, H);
    const cam = this.cameras.main;
    if (z) {
      const vp = this.pl.view;
      cam.setViewport(vp.x, vp.y, vp.w, vp.h).setZoom(this.pl.zoom);
      if (!this.uiCam) this.uiCam = this.cameras.add(0, 0, W, H, false, 'ui');
      // origin 0: an odd screen width / height must not put the HUD layer half a pixel off (a 1 px shift, a dark column)
      this.uiCam.setViewport(0, 0, W, H).setOrigin(0, 0).setScroll(0, 0).setVisible(true);
      const h = this.sim.state.hero;
      this.follow.reset(h.x, h.y);
      this.camLast = { x: h.x, y: h.y };
      this.placeCamera();
    } else {
      cam.setViewport(0, 0, W, H).setZoom(1).setScroll(0, 0);
      this.uiCam?.setVisible(false);
      for (const o of this.children.list) o.cameraFilter = 0;
      this.markGfx.clear();
    }
    this.input2.touch.view = z ? 'zoomed' : 'full';
    this.input2.touch.zoomedButtons = z ? this.pl.buttons : null;
    this.syncStick();
    this.input2.touch.rebase(); // a finger held across the switch must not jump by the change of screen space
    this.syncShell();
    this.layoutHud();
    this.relayoutHint();
    requestRelayout();
  }

  /** HUD, pause button, boss bar and banner for the current view (screen game px). */
  private layoutHud(): void {
    const z = this.zoomed;
    const shell = z && !!this.pl.shell;
    if (z) this.hudBand.setPosition(0, 0).setSize(this.pl.W, this.pl.hudH);
    else this.hudBand.setPosition(48, 4).setSize(384, 18);
    this.hudBand.setVisible(!shell); // the shell's top plate is the HUD's background
    const pos = (o: UIText, full: [number, number], zz: readonly [number, number]) => o.setPosition(...(z ? zz : full));
    pos(this.hudScore, [HUD_X.score, 9], HUD_Z.score);
    pos(this.hudMult, [HUD_X.mult, 9], HUD_Z.mult);
    pos(this.hudWave, [HUD_X.wave, 9], HUD_Z.wave);
    pos(this.hudDaily, [HUD_X.daily, 9], HUD_Z.daily);
    this.banner.setPosition(z ? this.pl.W / 2 : VIEW_WIDTH / 2, z ? this.pl.view.y + 34 : 70);
    this.pauseRect = z ? this.pl.pause : PAUSE_BTN;
    // the death panel and its BOARD button: centred on whichever screen is shown (the shell: never over the deck)
    this.panel.setPosition(this.scale.width / 2, this.panelCenterY());
    this.boardBtn?.setPosition(this.scale.width / 2, this.panelCenterY() - 62);
    this.pauseBtn.setPosition(this.pauseRect.x, this.pauseRect.y);
    const [pbg, pt] = this.pauseBtn.list as Phaser.GameObjects.GameObject[];
    (pbg as Phaser.GameObjects.Rectangle).setVisible(!shell);
    (pt as Phaser.GameObjects.Image).setVisible(!shell);
    this.pausePill.setVisible(shell);
    this.setPauseHit();
    this.bossView.setLayout(z, z ? this.pl.bar : undefined);
  }

  /** The shell's lamps for the current hero (Knight: one per guard charge; Wisp: the trail; Mage: the ward). */
  private shellKey = '';

  /**
   * Bake (or hide) the console shell for the current view: a phone in portrait with SHELL.enabled. Called on every
   * layout change (resize, rotation, Left-handed, a stick / drag switch, a new hero); a no-op when nothing changed.
   */
  private syncShell(force = false): void {
    const on = this.zoomed && !!this.pl.shell;
    setShellPage(on);
    if (!on) {
      this.shellView.hide();
      this.shellKey = '';
      return;
    }
    const o = { lamps: heroLamps(heroDef(this.cfg.hero, this.cfg.preview?.features).ability), stick: !!this.input2.touch.opts.stick, title: TITLE };
    const key = JSON.stringify([this.pl, o]);
    if (!force && key === this.shellKey && this.shellView.visible) return;
    this.shellKey = key;
    this.shellView.build(this.pl, o);
  }

  /** The death panel's centre: the middle of the screen; on the shell never lower than the deck allows. */
  private panelCenterY(): number {
    const H = this.scale.height;
    const G = this.zoomed ? this.pl.shell : null;
    return G ? Math.min(Math.round(H / 2), G.deckTop - 50) : H / 2; // the panel spans +- 48
  }

  /** Centre the Phaser camera on the follow camera (whole world px: crisp). */
  private placeCamera(): void {
    const cam = this.cameras.main;
    cam.centerOn(this.follow.x, this.follow.y);
    cam.setScroll(Math.round(cam.scrollX), Math.round(cam.scrollY));
  }

  /** Render-only camera follow + fairness edge markers + which camera draws what (world vs HUD). */
  private updateZoomed(delta: number): void {
    if (!this.zoomed || !this.uiCam) return;
    const st = this.sim.state;
    const h = st.hero;
    const mv = Math.hypot(h.x - this.camLast.x, h.y - this.camLast.y);
    const dir = mv > 0.3 ? { x: (h.x - this.camLast.x) / mv, y: (h.y - this.camLast.y) / mv } : null;
    this.camLast = { x: h.x, y: h.y };
    const reduced = save().settings.reducedFlashes || !!this.reducedMq?.matches;
    if (!this.driver.paused) this.follow.step(delta, h.x, h.y, dir, reduced);
    this.placeCamera();
    const g = this.markGfx;
    g.clear();
    this.markerCount = 0;
    if (st.alive) {
      const list = edgeMarkers(st, this.sim.params, this.follow.rect(), PORTRAIT.horizonTicks);
      if (FX_BUILD && this.fx2) this.markerCount = this.fx2.markers(g, list, this.follow.rect(), st);
      else this.drawEdgeMarkers(g, list);
    }
  }

  /** The markers without the effects (FX_V2 off): every one of them, on a dark disc. */
  private drawEdgeMarkers(g: Phaser.GameObjects.Graphics, list: EdgeMarker[]): void {
    for (const m of list) {
      this.markerCount++;
      const col = m.color === 'violet' ? 0x9b6bff : m.color === 'bone' ? 0xd9d2c0 : 0xd12b3a;
      const len = 3 + m.size * 2;
      const w = 1.5 + m.size;
      const dx = Math.cos(m.ang);
      const dy = Math.sin(m.ang);
      const r = (v: number) => Math.round(v);
      g.fillStyle(0x0b0d12, 0.85).fillCircle(r(m.x), r(m.y), Math.ceil(len / 2) + 2);
      g.fillStyle(col, 1).fillTriangle(
        r(m.x + dx * len * 0.6), r(m.y + dy * len * 0.6),
        r(m.x - dx * len * 0.4 - dy * w), r(m.y - dy * len * 0.4 + dx * w),
        r(m.x - dx * len * 0.4 + dy * w), r(m.y - dy * len * 0.4 - dx * w),
      );
    }
  }

  /** HUD objects (depth >= D_HUD) draw only on the fixed UI camera, the world only on the follow camera. */
  private filterCameras(): void {
    if (!this.zoomed || !this.uiCam) return;
    const mainId = this.cameras.main.id;
    const uiId = this.uiCam.id;
    for (const o of this.children.list) o.cameraFilter = (o as unknown as { depth: number }).depth >= D_HUD ? mainId : uiId;
  }

  /** Focus loss, hidden tab, rotation: pause and open the pause menu so the player resumes deliberately. */
  private autoPause(r: PauseReason): void {
    if (!this.driver || !this.sim.state.alive) return;
    this.input2.touch.releaseAll(); // hidden page / focus loss / rotation: no finger stays on the stick
    this.driver.pause(r);
    if (!this.menu.active) this.openPause();
  }

  private togglePause(): void {
    if (!this.sim.state.alive || this.hint) return;
    if (this.menu.active) this.closePause();
    else this.openPause();
  }

  private openPause(): void {
    this.driver.pause('menu');
    this.input2.clear();
    this.showPauseMenu();
  }

  private showPauseMenu(focus = 0): void {
    const page: MenuPage = {
      title: tr('pause.title'),
      top: 90,
      items: [
        { label: () => tr('pause.resume'), onActivate: () => this.closePause() },
        // restart or quit from pause discards the run: it is never saved as a best score
        { label: () => tr('pause.restart'), onActivate: () => (this.menu.hide(), this.newRun()) },
        { label: () => tr('pause.settings'), onActivate: () => this.menu.show(settingsPage(this.menuCtx(), () => this.showPauseMenu(2))) },
        { label: () => tr('pause.quit'), onActivate: () => this.cfg.quit(this) },
      ],
      onBack: () => this.closePause(),
    };
    this.menu.show(page, focus);
  }

  private menuCtx(): MenuCtx {
    return { menu: this.menu, isTouch: this.cfg.isTouch, inRun: true, onSettings: () => this.applySettings(), onShowTouchHint: () => (this.closePause(), this.showTouchHint()) };
  }

  private closePause(): void {
    this.menu.hide();
    this.input2.clear();
    // a missed focus/visibility event must never leave the run frozen after RESUME
    if (document.hasFocus()) this.driver.resume('blur');
    if (!document.hidden) this.driver.resume('hidden');
    this.driver.resume('rotate');
    this.driver.resume('menu');
  }

  private applySettings(): void {
    const st = save().settings;
    const t = this.input2.touch;
    const mirrored = t.opts.leftHanded !== st.leftHanded;
    const modeChanged = !!t.opts.stick !== (st.touchControls === 'stick');
    t.opts = touchOpts(st);
    if (modeChanged) t.releaseAll(); // switching Stick / Drag never leaves a finger holding the old control
    if (mirrored && this.zoomed) this.setView(true); // the portrait buttons and the stick move to the other corner
    this.syncStick();
    if (modeChanged && this.shellView) this.syncShell(); // Drag mode: the well is drawn empty
    const low = this.lowFx();
    this.fog.setVisible(!low);
    this.mist?.setVisible(!low);
  }

  private applyTouchLayout(): void {
    if (!save().settings.touchHintSeen && !this.hint && this.sim.state.alive && this.sim.state.tick === 0) this.showTouchHint();
  }

  /**
   * First run on this device: one card with the controls of the active device and the colour rule. Dismissed by any
   * input after 250 ms; the dismissing press is never used as a parry or dash (the run is paused, presses cleared).
   */
  /** The first-run card was laid out for the previous screen (e.g. the switch to the portrait view): lay it out again. */
  private relayoutHint(): void {
    if (!this.hint) return;
    if (this.hintDismiss) this.input.keyboard?.off('keydown', this.hintDismiss);
    this.hint.destroy();
    this.hint = null;
    this.showTouchHint();
  }

  private showTouchHint(): void {
    if (this.hint) return;
    this.driver.pause('hint');
    const lines = cardLines(getDevice(), save().settings.leftHanded, save().settings.touchControls !== 'drag');
    const W = this.scale.width;
    const H = this.scale.height;
    const bg = this.add.rectangle(0, 0, W, H, 0x0b0d12, 0.82).setOrigin(0);
    const t = addText(this, W / 2, H / 2, lines.join('\n'), { color: C.bone, align: 'center', lineSpacing: 5 }).setOrigin(0.5);
    if (t.width > W - 16) t.setMaxWidth(W - 16); // the narrow portrait screen: wrap
    snap(t);
    this.hint = this.add.container(0, 0, [bg, t, ...this.controlLabels()]).setDepth(D_HUD + 20);
    const shownAt = this.time.now;
    const dismiss = (e?: KeyboardEvent) => {
      if (e?.repeat) return; // a key held from the title (auto-repeat) must not close the card unread
      if (!this.hint || this.time.now - shownAt < 250) return; // the press that opened it must not also close it
      save().settings.touchHintSeen = true;
      persist();
      this.hint.destroy();
      this.hint = null;
      this.input.keyboard?.off('keydown', dismiss);
      this.input2.clear();
      this.driver.resume('hint');
    };
    this.hintDismiss = dismiss;
    this.hintPadArmed = false;
    bg.setInteractive().on('pointerup', dismiss);
    this.input.keyboard?.on('keydown', dismiss);
  }

  /**
   * First-run card on a touch device: the stick and the two buttons drawn again on top of the card with short labels
   * (MOVE / PARRY / DASH) next to them, so the player sees where to touch. Only while the card is shown.
   */
  private controlLabels(): Phaser.GameObjects.GameObject[] {
    if (getDevice() !== 'touch') return [];
    const out: Phaser.GameObjects.GameObject[] = [];
    const g = this.add.graphics();
    out.push(g);
    const t = this.input2.touch;
    if (!this.zoomed) this.syncStick();
    const mark = (x: number, y: number, r: number, label: string, b?: TouchButton) => {
      // a rectangular cap (the shell) is outlined as a rectangle, a round button as a circle
      const hh = b?.h !== undefined ? b.h / 2 : r;
      if (b?.w !== undefined && b.h !== undefined) g.lineStyle(1, 0xffd86b, 0.9).strokeRect(Math.round(x - b.w / 2) - 1.5, Math.round(y - b.h / 2) - 1.5, b.w + 3, b.h + 3);
      else g.lineStyle(1, 0xffd86b, 0.9).strokeCircle(x, y, r);
      const above = y - hh - 8 > 4;
      out.push(snap(addText(this, x, above ? y - hh - 7 : y + hh + 7, label, { color: C.gold }).setOrigin(0.5)));
    };
    const S = t.stickLayout;
    if (t.opts.stick && S) mark(S.x, S.y, S.r, tr('label.move'));
    for (const b of t.buttons()) mark(b.x, b.y, b.r, tr(b.id === 'parry' ? 'label.parry' : 'label.dash'), b);
    return out;
  }

  private hintDismiss: (() => void) | null = null;
  /** Gamepad buttons must be released once after the card opens (A held from PLAY must not close it). */
  private hintPadArmed = false;
  private ctxHints = new ContextHints(false);
  private ctxText: UIText | null = null;

  /** One-time contextual hints, shown away from the hero (never pausing, never covering him). */
  private contextHints(): void {
    const k = this.ctxHints.tick(this.sim.state);
    if (k) {
      this.ctxText?.destroy();
      let x = VIEW_WIDTH / 2;
      let y = this.sim.state.hero.y < 135 ? 222 : 36;
      if (this.zoomed) {
        // screen space of the portrait view: the far half of the world window
        const v = this.pl.view;
        const sy = v.y + (this.sim.state.hero.y - this.follow.rect().y0) * this.pl.zoom;
        x = this.pl.W / 2;
        y = sy < v.y + v.h / 2 ? v.y + v.h - 16 : v.y + 16;
      }
      const t = snap(addText(this, x, y, hintText(k), { color: k === 'parry' ? C.violet : '#d12b3a' }).setOrigin(0.5).setDepth(D_HUD));
      this.ctxText = t;
      this.tweens.add({ targets: t, alpha: 0, delay: 1400, duration: 300, onComplete: () => t.destroy() });
      // each hint is remembered on its own (a player who never meets a blade still sees 'PARRY!' only once)
      if (k === 'parry') save().settings.hintParrySeen = true;
      else save().settings.hintDashSeen = true;
      save().settings.hintsDone = save().settings.hintParrySeen && save().settings.hintDashSeen;
      persist();
    }
  }

  private buildArena(): void {
    const L = MANIFEST.layout;
    // far/mid forest: horizontally tileable, drifting slightly against the hero for parallax
    this.parallax = L.forest
      .filter((f) => f.parallax > 0)
      .map((f) => ({
        sprite: this.add.tileSprite(0, 0, VIEW_WIDTH, VIEW_HEIGHT, bgKey(f.name)).setOrigin(0),
        k: f.parallax,
      }));
    this.mist = this.add.image(0, 0, bgKey('forest_mist')).setOrigin(0).setAlpha(MANIFEST.layout.alphas.forest_mist ?? 1);
    this.ground = this.add.image(0, 0, bgKey('arena_ground')).setOrigin(0);
    // Runes rest on frame 0 (dim carved stone); they only glow as a rune-burst telegraph.
    this.runes = RUNES.map((r, g) => this.add.sprite(r.x, r.y, ATLAS, frame(`rune_glow_${g}` as SpriteName)));
    this.runes.forEach((r) => r.setDepth(D_GROUND_TELE));
    // Placed decor + landmarks, y-sorted with the actors by their base y (where they touch the ground)
    for (const p of ARENA_PROPS.props) {
      const s = this.add.sprite(p.x, p.y, ATLAS, frame(p.sprite as SpriteName, p.frame)).setOrigin(0).setFlipX(p.flip);
      s.setDepth(D_YSORT + p.baseY);
      if (p.anim) s.play({ key: p.anim, startFrame: (p.x + p.y) % MANIFEST.sprites[p.anim as SpriteName].frames });
      if (p.kind === 'eyes') {
        s.setDepth(D_FOG + 3); // ambient forest eyes glow above the overhang
        continue;
      }
      const fade = p.w > WIDE_PROP_PX ? FADE_ALPHA_WIDE : FADE_ALPHA;
      this.props.push({ s, x0: p.x, y0: p.y, x1: p.x + p.w, y1: p.y + p.h, base: p.baseY, fade });
    }
  }

  /** Telegraph copies drawn ABOVE the actors, so a hero standing on a rune still sees it light up. */
  private buildTelegraphOverlay(): void {
    this.runeOverlay = RUNES.map((r, g) =>
      this.add.sprite(r.x, r.y, ATLAS, frame(`rune_glow_${g}` as SpriteName)).setAlpha(0.65).setVisible(false).setDepth(D_FOG + 4),
    );
  }

  private buildHud(): void {
    // top band above the arena (y 4..22) on a subtle dark translucent strip
    this.hudBand = this.add.rectangle(48, 4, 384, 18, 0x0b0d12, 0.55).setOrigin(0).setDepth(D_HUD);
    // one baseline (y 9), fixed gaps
    this.hudScore = addText(this, HUD_X.score, 9, '');
    this.hudMult = addText(this, HUD_X.mult, 9, '', { color: C.bone });
    this.hudX2 = addText(this, 0, 9, tr('hud.x2'), { color: C.gold }).setVisible(false);
    this.dblGfx = this.add.graphics().setDepth(D_FOG + 1.5);
    // the HUD is as bright as the menu text (bone), crisp 8 px BitmapText on whole pixels, nothing drawn above it
    this.hudWave = addText(this, HUD_X.wave, 9, '', { color: C.bone });
    this.hudDaily = addText(this, HUD_X.daily, 9, '', { color: C.bone });
    this.banner = addText(this, VIEW_WIDTH / 2, 70, '').setOrigin(0.5).setAlpha(0);
    // ability cooldown icons in the left margin at the bottom (x 8..40, y 214..262); touch buttons replace them
    this.icons = {
      parry: this.add.image(24, 228, ATLAS, frame('icon_parry')),
      parryRing: this.add.image(24, 228, ATLAS, frame('icon_ring')),
      dash: this.add.image(24, 251, ATLAS, frame('icon_dash')),
      dashRing: this.add.image(24, 251, ATLAS, frame('icon_ring')),
    };
    const bg = this.add.rectangle(0, 0, 232, 96, 0x0b0d12, 0.92).setStrokeStyle(1, 0x3a4558);
    this.panelText = addText(this, 0, 0, '', { align: 'center', lineSpacing: 5 }).setOrigin(0.5);
    this.panel = this.add.container(VIEW_WIDTH / 2, VIEW_HEIGHT / 2, [bg, this.panelText]).setVisible(false);
    for (const o of [this.hudScore, this.hudMult, this.hudX2, this.hudWave, this.banner, this.hudDaily, this.panel, ...Object.values(this.icons)])
      o.setDepth(D_HUD);
  }

  /** A dev run (start wave or preview): never a real run. */
  private devRun(): boolean {
    return !!this.cfg.startWave || !!this.cfg.preview;
  }

  private newRun(): void {
    const run = this.cfg.makeRun();
    this.cfg.hero = this.cfg.devHero ?? save().hero;
    if (this.shellView && this.input2) this.syncShell(); // a new hero: its lamps (a no-op when nothing changed)
    // the hero is part of the run definition (it changes the rules); an instant restart keeps the selected hero
    this.sim = new Sim(run.seed, this.cfg.difficulty, {
      hero: this.cfg.hero,
      ...(this.cfg.startWave ? { startWave: this.cfg.startWave } : {}),
      ...(this.cfg.preview ? { features: this.cfg.preview.features, ...(this.cfg.preview.firstBoss ? { firstBoss: this.cfg.preview.firstBoss } : {}), ...(this.cfg.preview.forceAttack ? { forceAttack: this.cfg.preview.forceAttack } : {}) } : {}),
    });
    this.driver = new RunDriver(this.sim);
    this.runZoomed = false;
    for (const o of this.fx) {
      this.tweens.killTweensOf(o);
      o.destroy();
    }
    this.fx = [];
    this.tweens.killTweensOf(this.hudMult);
    this.hudMult.setScale(1).setAlpha(1);
    this.boardBtn?.destroy();
    this.boardBtn = null;
    this.sounds.reset();
    this.bossView.reset();
    if (FX_BUILD) this.fx2?.reset(run.seed);
    this.takeView();
    this.heroLooks();
    this.runLabel = run.label;
    this.runDate = run.date ?? utcDateKey(new Date());
    this.runSeed = run.seed;
    this.submit?.close();
    this.submit = null;
    setTextValue(this.hudDaily, this.cfg.preview ? tr('run.preview') : run.label);
    for (const s of this.orbs.values()) s.destroy();
    this.orbs.clear();
    for (const v of this.casterViews.values()) for (const o of [v.body, v.tele, v.fx]) o.destroy();
    for (const sp of this.sigilViews.values()) sp.destroy();
    this.sigilViews.clear();
    for (const sp of this.huntViews.values()) sp.destroy();
    this.huntViews.clear();
    this.casterViews.clear();
    for (const p of this.props) p.s.setAlpha(1);
    this.overhang.setAlpha(1);
    this.tweens.killTweensOf(this.banner);
    this.banner.setAlpha(0);
    this.input2.newRun();
    this.panel.setVisible(false);
    setInRun(true); // the page's board panel never fetches during a run
    this.ctxHints = new ContextHints(!save().settings.hintsDone);
    if (save().settings.hintParrySeen) this.ctxHints.shown.add('parry');
    if (save().settings.hintDashSeen) this.ctxHints.shown.add('dash');
    if (!save().settings.touchHintSeen && !this.hint) this.showTouchHint();
    this.hero.setVisible(true);
    this.timing = new HeroPose(this.sim.state.hero.x, this.sim.state.hero.y);
    this.playHero('idle');
    this.shadow.setVisible(true).setFrame(frame(this.view.shadow as SpriteName));
  }

  /** What only some heroes have drawn round them (their parry, their dash): made for a run with such a hero. */
  private heroLooks(): void {
    const fresh = <T extends PalmView | WardView>(had: T | null, wanted: boolean, make: () => T): T | null => {
      if (!wanted) had?.destroy();
      const v = wanted ? had ?? make() : null;
      v?.reset();
      return v;
    };
    this.palm = fresh(this.palm, ownView(this.sim.state.heroId).parryLook === 'palm', () => new PalmView(this));
    this.ward = fresh(this.ward, this.sim.params.ability.kind === 'ward', () => new WardView(this));
    const look = this.newDash() && this.view === ownView(this.sim.state.heroId) ? this.view.dashLook : null;
    if (this.dashFx && this.dashFx.kind !== look) {
      this.heroParts.splice(this.heroParts.indexOf(this.dashFx.body), 1);
      this.dashFx.destroy();
      this.dashFx = null;
    }
    if (look && !this.dashFx) this.heroParts.push((this.dashFx = new DashFxView(this, look)).body);
    this.dashFx?.reset();
  }

  /** The dash looks of 0.11.0 (`HeroView.dashLook`) came with the new heroes and share their switch. Off: every dash is the old one. */
  private newDash(): boolean {
    return this.sim.features.newHeroes.enabled === true;
  }

  /** The Knight's shield is ahead of him in a dash: the one at the edge of his zone is not drawn. */
  private ramming(): boolean {
    return !!this.dashFx?.ramming(this.sim.state, this.sim.params);
  }

  /** The look for this run: the hero's own skin (dev preview only: `?skin=` puts another one over the same sim hero). */
  private takeView(): void {
    const skin: SkinId = (import.meta.env.DEV ? this.cfg.preview?.skin : undefined) ?? this.cfg.hero;
    this.view = HERO_VIEWS[skin];
    this.poses = poseKeys(skin, hasSprite);
    this.face = 'side';
  }

  /** Start one of the hero's animations from its first frame, seen from the current facing. */
  private playHero(anim: HeroAnim): void {
    this.pose = anim;
    this.hero.play(this.poses[anim][this.face]);
  }

  /** The hero turned while a loop plays: the same loop goes on from the same frame, seen from the new side. */
  private turnHero(): void {
    const key = this.poses[this.pose][this.face];
    const a = this.hero.anims;
    if (a.currentAnim?.key === key) return;
    const { currentFrame, accumulator, nextTick } = a;
    this.hero.play({ key, startFrame: (currentFrame?.index ?? 1) - 1 }); // (Phaser counts a frame's index from 1)
    a.accumulator = accumulator;
    a.nextTick = nextTick;
  }

  /**
   * Which side of the hero is seen (render-only, from sim state): his movement, his dash, or the aim of a parry. The
   * parry's view is chosen at the press (`press`) and held while the pose lasts, so the pose never starts over.
   */
  private faceHero(press = false): void {
    const st = this.sim.state;
    const h = st.hero;
    const step = this.timing.step; // (not dirX / dirY: stale in a dash's last tick)
    const aim = { x: h.aimX, y: h.aimY };
    if (press) this.face = pickFacing(this.face, aim, aim, 'parry');
    else if (this.dashing()) this.face = pickFacing(this.face, { x: h.dashDirX, y: h.dashDirY }, aim, 'dash');
    else if (!this.parrying()) this.face = pickFacing(this.face, step, aim, this.timing.moved() ? 'move' : 'idle');
  }

  /** The parry pose is still being shown (it outlasts the pulse a little). */
  private parrying(): boolean {
    return (this.pose === 'parry' && this.timing.parrying()) || isParryActive(this.sim.state, this.sim.params);
  }

  /** The dash pose is due: while he dashes; a blink is over at once, its pose stays while nothing can hurt her (or until a parry). */
  private dashing(): boolean {
    const st = this.sim.state;
    const p = this.sim.params;
    return isDashing(st, p) || (p.blink && st.tick - st.hero.dashStart < p.dashInvuln && !this.parrying());
  }

  /** The effect sprite a dash leaves behind: a cloak, a streak of flame, the motes of a blink. */
  private dashTrail(x: number, y: number, flip: boolean): void {
    if (this.newDash() && this.view.dashLook) return;
    const trail = this.view.dashTrail as SpriteName;
    const t = this.add.sprite(x, y, ATLAS, frame(trail)).setFlipX(flip);
    t.setDepth(D_YSORT + y + 3);
    t.play(trail).once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => t.destroy());
  }

  /** After a sim tick and its events: turn the hero and pick his pose. */
  private poseHero(): void {
    const st = this.sim.state;
    if (!st.alive) return;
    this.faceHero();
    const want = wantPose({ dashing: this.dashing(), parrying: this.parrying(), moving: this.timing.moving(), hasRun: !!this.view.anims.run });
    if (want && want !== this.pose) this.playHero(want);
    else if (want) this.turnHero();
    if (this.pose === 'parry') this.showParryFrame();
  }

  /** The parry pose is shown frame by frame from the ticks, not from Phaser's clock: no display and no pause can cut it. */
  private showParryFrame(): void {
    const a = this.hero.anims;
    const frames = a.currentAnim?.frames;
    const f = frames?.[this.timing.parryFrame(frames.length)];
    if (f && f !== a.currentFrame) a.setCurrentFrame(f);
  }

  override update(_time: number, delta: number): void {
    this.input2.pollPad();
    this.syncView();
    if (this.hint && this.hintDismiss) {
      const gp = this.input.gamepad;
      const pad = gp && gp.total > 0 ? gp.pad1 : null;
      const any = !!pad && pad.buttons.some((b) => b.pressed);
      if (!any) this.hintPadArmed = true;
      else if (this.hintPadArmed) this.hintDismiss();
    }
    if (this.menu.active && this.menu.pollPad(delta) && this.sim.state.alive) this.closePause();
    this.watchPerf(delta);
    const st = this.sim.state;
    if (!st.alive) {
      // Presses during the guard are discarded every frame, so the press held at death cannot skip the panel.
      const confirmed = this.input2.takeConfirm();
      if (boardOverlayOpen()) this.menu.pollPad(delta); // gamepad B closes the board overlay
      if (confirmed && canRestart(this.time.now, this.deadAt) && !this.menu.active && !boardOverlayOpen()) this.newRun();
      if (FX_BUILD) this.fx2?.after(delta);
      this.draw();
      this.updateZoomed(delta);
      return;
    }
    // smoke-test builds only: tests can freeze real time and step ticks themselves (window.__ngStep)
    const manual = (import.meta.env.DEV || import.meta.env.VITE_SMOKE === '1') && (window as unknown as { __ngManual?: boolean }).__ngManual === true;
    if (!manual) this.driver.advance(delta, () => this.input2.sample(), this.onTick);
    audio.setMusic(pickMusic('run', this.sim.state, audio.current()));
    this.contextHints();
    // slow, small fog drift (a few px back and forth; the fog layer is full-screen and avoids the calm zone)
    this.fog.tilePositionX = Math.round(Math.sin(this.sim.state.tick / 600) * 4);
    const dx = this.sim.state.hero.x - this.sim.params.cx;
    for (const l of this.parallax) l.sprite.tilePositionX = Math.round(dx * l.k);
    this.draw();
    this.updateZoomed(delta);
  }

  private onTick = (): void => {
    if (this.zoomed) this.runZoomed = true;
    this.killsThisTick = [];
    this.pointsThisTick = 0;
    this.palm?.tick(this.sim.state, this.sim.params);
    if (this.sim.state.events.length) this.palm?.labelsClear(this.killsThisTick);
    this.timing.tick(this.sim.state.tick, this.sim.state.hero.x, this.sim.state.hero.y);
    for (const e of this.sim.state.events) this.onEvent(e);
    this.poseHero();
    this.dashFx?.tick(this.sim.state, this.sim.params, this.poses.dash[this.face]);
    if (this.pointsThisTick > 0) {
      // the points of this tick's parry, gold under Double Score, clear of projectiles, kills and the multiplier label
      const txt = `+${Math.round(this.pointsThisTick)}`;
      const at = labelSpot(this.sim.state, this.labelBounds(), this.killsThisTick, txt.length * 8, this.view.size, !!this.palm);
      this.floatLabel(txt, at.x, at.y, doubleActive(this.sim.state) ? LABEL.pointsDouble : LABEL.points);
    }
    if (FX_BUILD) this.fx2?.tick(this.sim.state, this.sim.params);
    for (const ev of this.sounds.tick(this.sim.state, this.sim.state.events, this.time.now)) emitAudioEvent(ev);
  };

  /** A slow device: low effects for the rest of the session (render only, never back; src/render/perfWatch.ts). */
  private watchPerf(delta: number): void {
    if (this.driver.paused) return;
    // (tests-e2e/perf.cjs holds the full look to measure it; dev and smoke builds only)
    if ((import.meta.env.DEV || import.meta.env.VITE_SMOKE === '1') && (window as unknown as { __ngNoDrop?: boolean }).__ngNoDrop) return;
    if (this.perf.frame(delta)) this.applySettings();
  }

  private lowFx(): boolean {
    return this.perf.dropped || save().settings.effects === 'low';
  }

  private vibrate(ms: number): void {
    try {
      if (save().settings.haptics && this.cfg.isTouch() && typeof navigator.vibrate === 'function') navigator.vibrate(ms);
    } catch {
      /* not supported */
    }
  }

  private onEvent(e: SimEvent): void {
    const h = this.sim.state.hero;
    this.bossView.onEvent(e, this.sim.state);
    this.palm?.onEvent(e, this.sim.state);
    this.ward?.onEvent(e, this.sim.state);
    this.dashFx?.onEvent(e, this.sim.state);
    if (FX_BUILD) this.fx2?.onEvent(e, this.sim.state);
    // ?relief=1 (a preview run only, never recorded or sent): the boss has two attacks left, so its end is soon to be seen
    // (not FX_BUILD: that is true in production once FX_V2 is)
    if ((import.meta.env.DEV || import.meta.env.VITE_SMOKE === '1') && this.cfg.preview?.relief && e.type === 'boss_intro' && this.sim.state.boss) this.sim.state.boss.remaining = 2;
    switch (e.type) {
      case 'parry_start': {
        // Knight: the pulse flash IS the shield arc (drawKnightArc: brighter and thicker while active, centred on the hero,
        // rotated to the aim); the Wisp gets its round flare pulse
        if (this.sim.params.parryFull) {
          const scale = Math.max(1, Math.round(this.sim.params.parryRadius / 12));
          this.pulse.setVisible(true).setScale(scale).play('parry_pulse');
          this.pulse.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => this.pulse.setVisible(false));
        }
        this.faceHero(true);
        this.playHero('parry');
        this.hero.anims.pause(); // showParryFrame moves it
        this.timing.parry(ticksOf(this.anims.get(this.poses.parry[this.face])?.duration ?? 0, STEP_MS));
        break;
      }
      case 'parry_hit':
        this.parried.add(e.id);
        // points float up from where the projectile was destroyed (gold while Double Score is on)
        // one points popup per tick (the sum of this tick's kills), placed after the events: see onTick
        this.killsThisTick.push({ x: e.x, y: e.y });
        this.pointsThisTick += e.points;
        if (!this.lowFx()) this.burst('parry_spark', e.x, e.y);
        // render-only hit-stop: the pose holds for a moment (the sim never pauses)
        if (this.pose === 'parry') this.timing.hit(ticksOf(this.view.hitPause, STEP_MS));
        else if (this.view.hitPause > 0 && this.hero.anims.isPlaying) {
          this.hero.anims.pause(); // (a pulse during a dash)
          this.time.delayedCall(this.view.hitPause, () => this.hero.anims.resume());
        }
        this.vibrate(12);
        break;
      case 'guard_break':
        // the full guard absorbed a hit: the projectile shatters, a short shake (the hero blinks through the i-frames)
        this.parried.add(e.id);
        this.burst('parry_spark', e.x, e.y);
        this.floatLabel(tr('label.guard'), h.x, h.y + this.view.labelY, LABEL.step);
        if (save().settings.shake) this.cameras.main.shake(90, this.reducedFx() ? 0.003 : 0.006);
        this.vibrate(40);
        break;
      case 'trail_kill':
      case 'ward_kill':
        this.parried.add(e.id);
        this.killsThisTick.push({ x: e.x, y: e.y });
        this.pointsThisTick += e.points;
        if (!this.lowFx()) this.burst('parry_spark', e.x, e.y);
        break;
      case 'dash_start':
        if (!this.sim.params.blink) this.dashTrail(h.x, h.y, e.dirX < 0);
        this.faceHero();
        this.playHero('dash');
        break;
      case 'blink': {
        // the motes stay where she vanished; she stands where she lands from the first tick on, so only the last frame of
        // the animation is shown there (it holds: see dashing())
        this.dashTrail(Math.round(e.x0), Math.round(e.y0), e.x1 < e.x0);
        const a = this.hero.anims;
        const last = a.currentAnim?.frames.at(-1);
        if (last) a.setCurrentFrame(last);
        a.pause();
        break;
      }
      case 'mult_step': {
        // a small label near the hero, away from the nearest projectile; the HUD multiplier pulses
        const m = fmtDec(e.multiplier, 2);
        const txt = e.perfect ? tr('label.perfect', { m }) : tr('label.mult', { m });
        const at = labelSpot(this.sim.state, this.labelBounds(), this.killsThisTick, txt.length * 8, this.view.size, !!this.palm);
        this.floatLabel(txt, at.x, at.y, e.perfect ? LABEL.perfect : LABEL.step);
        this.killsThisTick.push({ x: at.x, y: at.y, w: txt.length * 8 }); // the points popup keeps clear of it
        if (!this.reducedFx()) {
          this.tweens.killTweensOf(this.hudMult);
          this.hudMult.setScale(1);
          this.tweens.add({ targets: this.hudMult, scale: 1.25, duration: 90, yoyo: true, onComplete: () => this.hudMult.setScale(1) });
        }
        break;
      }
      case 'mult_reset':
        // a brief dim of the HUD multiplier (one fade, never a blink)
        this.tweens.killTweensOf(this.hudMult);
        this.hudMult.setScale(1).setAlpha(0.3);
        this.tweens.add({ targets: this.hudMult, alpha: 1, duration: 450 });
        break;
      case 'pickup_take':
        if (e.kind === 'double' && !this.reducedFx()) {
          // a short gold ring at the hero (not with reduced flashes / reduced motion)
          const ring = this.add.circle(Math.round(e.x), Math.round(e.y), 6).setStrokeStyle(1, 0xffd86b, 0.9).setDepth(D_FOG + 7);
          this.fx.push(ring);
          this.tweens.add({ targets: ring, scale: 3, alpha: 0, duration: 350, onComplete: () => this.dropFx(ring) });
        }
        break;
      case 'parry_whiff':
        // a miss must read as a miss: dim grey puff + soft low cue, no points
        this.burst('parry_fizzle', e.x, e.y - 2);
        break;
      case 'wave':
        if (e.wave > 0) {
          snap(setTextValue(this.banner, tr('banner.wave', { n: e.wave + 1 })).setAlpha(1));
          this.tweens.add({ targets: this.banner, alpha: 0, delay: 900, duration: 400 });
        }
        break;
      case 'death':
        this.vibrate(80);
        this.onDeath();
        break;
      default:
        break;
    }
  }

  /** A small world-space label that rises a few px and fades within LABEL_MS (render-only). */
  private floatLabel(text: string, x: number, y: number, color: string): void {
    if (FX_BUILD && this.fx2) {
      const at = this.fx2.popup(this.sim.state, this.sim.params, this.labelBounds(), x, y, text.length * 8);
      if (!at) return;
      ({ x, y } = at);
    }
    const t = snap(addText(this, Math.round(x), Math.round(y), text, { color }).setOrigin(0.5).setDepth(D_FOG + 7));
    this.fx.push(t);
    if (FX_BUILD) this.fx2?.watch(t);
    this.tweens.add({ targets: t, y: t.y - 8, alpha: 0, delay: LABEL_MS / 3, duration: (LABEL_MS * 2) / 3, onComplete: () => this.dropFx(t) });
  }

  private dropFx(o: Phaser.GameObjects.GameObject): void {
    this.fx = this.fx.filter((x) => x !== o);
    o.destroy();
  }

  /** Reduced flashes (setting) or the system's reduced-motion preference: no pulse, blink, breathing or ring. */
  private reducedFx(): boolean {
    return save().settings.reducedFlashes || !!this.reducedMq?.matches;
  }

  /** Labels stay inside the arena; in the zoomed portrait view also inside the camera window (clear of edge markers). */
  private labelBounds(): LabelBounds {
    const [x0, y0, x1, y1] = ARENA_RECT;
    const b = { minX: x0 + 2, maxX: x1 - 2, minY: y0 + 4, maxY: y1 - 4 };
    if (!this.zoomed) return b;
    const v = this.follow.rect();
    return { minX: Math.max(b.minX, v.x0 + 12), maxX: Math.min(b.maxX, v.x1 - 12), minY: Math.max(b.minY, v.y0 + 12), maxY: Math.min(b.maxY, v.y1 - 12) };
  }

  private burst(anim: SpriteName, x: number, y: number): void {
    const s = this.add.sprite(Math.round(x), Math.round(y), ATLAS, frame(anim)).setDepth(D_YSORT + y + 8);
    s.play(anim).once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => s.destroy());
  }

  private onDeath(): void {
    setInRun(false);
    const st = this.sim.state;
    this.deadAt = this.time.now;
    this.menu.hide();
    const hero = this.cfg.hero;
    this.syncView(); // the death panel is drawn on the full arena right away
    const view = this.runZoomed ? ('zoomed' as const) : ('full' as const);
    const meta = { input: [...this.input2.sources], view };
    // a dev start-wave or preview run is not a real run: no replay (neither is recorded) and never saved
    const dev = this.devRun();
    this.lastReplay = dev ? null : encodeReplay(st.seed, st.difficulty, hero, this.sim.log, meta);
    this.playHero('death');
    this.shadow.setVisible(false);
    this.burst('death_burst', st.hero.x, st.hero.y);
    if (save().settings.shake) this.cameras.main.shake(120, save().settings.reducedFlashes ? 0.004 : 0.01);
    const score = this.sim.score;
    const secs = st.survivalTicks / TICK_RATE;
    const d = this.cfg.difficulty;
    const prevBest = bestScore(save(), d);
    let isNew = false;
    if (shouldSaveRun('death', this.cfg.startWave, !!this.cfg.preview)) {
      mergeFromDisk(); // another tab may have saved scores meanwhile
      isNew = recordRun(save(), d, { score, hero, date: utcDateKey(new Date()), secs }, this.runDate).newRecord;
      persist();
    }
    if (isNew) emitAudioEvent('new_record');
    const best = Math.max(prevBest, dev ? 0 : score);
    this.panelText.setText(
      [
        isNew ? tr('death.newRecord') : tr('death.score', { score: fmtInt(score) }),
        isNew ? tr('death.score', { score: fmtInt(score) }) : tr('death.best', { best: fmtInt(best) }),
        tr('death.time', { secs: fmtDec(secs, 1), parries: st.parryCount }),
        tr('death.bosses', { n: st.bossesDefeated }),
        this.cfg.isTouch() ? tr('death.tapRetry') : tr('death.keyRetry'),
      ].join('\n'),
    );
    snap(setTextColor(this.panelText, isNew ? C.gold : C.bone));
    this.panel.setVisible(true);
    // phones: a Board button above the death panel opens the full-screen board overlay
    if (this.cfg.isTouch() && online()) {
      const b = snap(addText(this, this.scale.width / 2, this.panelCenterY() - 62, tr('death.board'), { color: C.gold }).setOrigin(0.5).setDepth(D_HUD + 6));
      const pd = hitPad(b.width, b.height, 6);
      b.setInteractive({ hitArea: new Phaser.Geom.Rectangle(-pd.x, -pd.y, b.width + 2 * pd.x, b.height + 2 * pd.y), hitAreaCallback: Phaser.Geom.Rectangle.Contains, useHandCursor: true });
      onTap(b, () => openBoardOverlay(), (down) => b.setAlpha(down ? 0.6 : 1));
      this.boardBtn = b;
    }
    this.input2.takeConfirm(); // ignore the press that was in flight when we died
    // Hard only, online, never a dev run: offer the board if the score would enter today's top 10
    if (d === 'hard' && online() && shouldSaveRun('death', this.cfg.startWave, !!this.cfg.preview)) {
      const sim = this.sim;
      this.submit = new SubmitPanel(this, D_HUD + 6, () => this.panelCenterY());
      void this.submit.offer({ date: this.runDate, seed: this.runSeed, score, hero, view, log: sim.log }, () => this.sim === sim);
    }
  }

  private draw(): void {
    const st = this.sim.state;
    const p = this.sim.params;
    const h = st.hero;
    const hx = Math.round(h.x);
    const hy = Math.round(h.y);
    this.hero.setPosition(...heroAnchor(h.x, h.y)).setDepth(D_YSORT + hy + 4);
    // guard i-frames (isInvulnerable: the same rule as the sim): the hero blinks; steady and dimmed with reduced flashes
    const guardIframes = st.alive && st.tick < h.guardInvulnUntil && isInvulnerable(st, p);
    this.hero.setAlpha(!guardIframes ? 1 : this.reducedFx() ? 0.6 : Math.floor(this.time.now / 70) % 2 ? 0.35 : 1);
    this.shadow.setPosition(hx, hy + 5).setDepth(D_YSORT + hy + 3.9);
    this.pulse.setPosition(hx, hy - 2).setDepth(D_YSORT + hy + (ownView(st.heroId).parryLook === 'halo' ? 3.95 : 4.1));
    this.drawCasters();
    this.drawSigils();
    this.drawHunts();
    this.bossView.draw(st, p, !(this.lowFx() || this.reducedFx()));
    this.drawChevron();
    this.drawKnightArc();
    this.palm?.draw(st, p, this.reducedFx(), this.lowFx());
    this.ward?.draw(st, p, this.reducedFx());
    this.dashFx?.draw(st, p, this.lowFx() || this.reducedFx());
    if (st.alive && this.driver.paused && this.pose === 'run') {
      this.timing.stand(); // no tick comes
      this.playHero('idle');
    }
    this.hero.setFlipX(flipSide(this.hero.anims.currentAnim?.key ?? '', h.facing));
    if (import.meta.env.DEV && this.cfg.preview?.hitbox) this.hitboxGfx = drawHitbox(this.hitboxGfx?.active ? this.hitboxGfx : this.add.graphics(), h.x, h.y);

    // projectiles: sync sprite pool with sim state by id
    const seen = new Set<number>();
    for (const pr of st.projectiles) {
      seen.add(pr.id);
      let s = this.orbs.get(pr.id);
      if (!s) {
        s = this.add.sprite(0, 0, ATLAS, frame(pr.kind)).play(pr.kind).setAlpha(0);
        this.tweens.add({ targets: s, alpha: 1, duration: FADE_MS }); // render-only fade-in at the rim
        this.orbs.set(pr.id, s);
      }
      s.setPosition(Math.round(pr.x), Math.round(pr.y)).setDepth(D_YSORT + pr.y + s.height / 2);
      if (pr.kind === 'wraith') s.setFlipX(pr.vx < 0);
      if (pr.kind === 'orb_armored' && pr.armor === 0 && s.anims.currentAnim?.key !== 'orb_armored_crack') s.play('orb_armored_crack');
      if (isFading(st, pr) && s.anims.currentAnim?.key !== 'wraith_fade') s.play('wraith_fade');
    }

    // runes: dim at rest, a 3-step violet ramp while a burst is being telegraphed
    const glow = new Map<number, number>();
    for (const t of st.telegraphs) glow.set(t.rune, 1 + Math.min(2, Math.floor(((st.tick - t.start) / (t.fire - t.start)) * 3)));
    this.runes.forEach((r, g) => r.setFrame(frame(`rune_glow_${g}` as SpriteName, glow.get(g) ?? 0)));
    this.runeOverlay.forEach((r, g) => {
      const f = glow.get(g);
      r.setVisible(f !== undefined);
      if (f !== undefined) r.setFrame(frame(`rune_glow_${g}` as SpriteName, f));
    });
    for (const [id, s] of this.orbs) {
      if (!seen.has(id)) {
        this.orbs.delete(id);
        if (this.parried.has(id) || !st.alive) s.destroy();
        else this.tweens.add({ targets: s, alpha: 0, duration: FADE_MS, onComplete: () => s.destroy() });
      }
    }
    this.parried.clear();
    if (FX_BUILD && this.fx2) {
      this.fx2.draw(st, p);
      if (import.meta.env.DEV || import.meta.env.VITE_SMOKE === '1') {
        const s = this.fx2.shield.info();
        publishArc(s && s.geom, s?.phase === 'pulse', s?.pixels, 1, s ? { shield: s.phase, sector: s.sector } : undefined);
      }
    }
    if (OVER_BOSS) this.liftOverBoss();
    if (LIGHT_BUILD) this.light2?.draw(st, p);
    this.updateTranslucency();

    const ptr = this.input.activePointer;
    const cur = this.input2.cursorPos();
    this.reticle.setVisible(!!cur && st.alive && !this.driver.paused).setPosition(Math.round(cur?.x ?? ptr.worldX), Math.round(cur?.y ?? ptr.worldY));
    this.hudScore.setText(fmtInt(this.sim.score, undefined, 8)); // the HUD score column: 8 characters
    this.hudMult.setText(tr('hud.mult', { m: fmtDec(st.multiplier / 100, 2) }));
    this.drawScoreFeedback();
    setTextValue(this.hudWave, st.wave >= 0 ? tr('hud.wave', { n: st.wave + 1 }) : '');
    setTextValue(this.hudDaily, this.cfg.preview ? tr('run.preview') : this.cfg.difficulty === 'hard' ? tr('hud.daily', { date: fmtDayMonth(this.runDate) }) : '');
    const touch = this.cfg.isTouch();
    for (const o of Object.values(this.icons)) o.setVisible(!touch);
    if (!touch) {
      this.cooldownIcon(this.icons.parry, this.icons.parryRing, 'icon_parry', parryCooldownLeft(st, p), parryCooldownOf(st, p));
      this.cooldownIcon(this.icons.dash, this.icons.dashRing, 'icon_dash', dashCooldownLeft(st, p), p.dashCooldown);
    }
    this.drawTouchButtons(touch);
    // read-only snapshot for the smoke tests (copies of plain numbers; nothing can be written back into the sim)
    // dev / smoke-test builds only (VITE_SMOKE=1): never in a production bundle, it would make bots trivial
    if (import.meta.env.DEV || import.meta.env.VITE_SMOKE === '1') (window as unknown as { __ngDebug?: object }).__ngDebug = {
      hero: st.heroId, x: st.hero.x, y: st.hero.y, tick: st.tick, alive: st.alive, parryStart: st.hero.parryStart, paused: this.driver.paused, low: this.lowFx(),
      menu: this.menu.active, hint: !!this.hint, dashStart: st.hero.dashStart, zoomed: this.zoomed, runZoomed: this.runZoomed,
      uiCam: !!this.uiCam && this.cameras.cameras.includes(this.uiCam) && this.uiCam.visible,
      game: [this.scale.width, this.scale.height], cam: this.zoomed ? Object.values(this.follow.rect()) : null, markers: this.markerCount,
      ...(this.fx2 ? { fx: this.fx2.stats() } : {}),
      ...(this.light2 ? { light: this.light2.stats() } : {}),
      looks: () => infoLooks({ arc: this.arcGfx, shield: this.fx2?.shield['g'], palm: this.palm?.['g'], ward: this.ward?.['g'], dash: this.dashFx?.body }, this.children.list),
      step: (n: number) => {
        for (let i = 0; i < n; i++) this.driver.advance(1000 / TICK_RATE, () => this.input2.sample(), this.onTick);
      },
      replay: () => JSON.stringify(this.sim.log),
      buttons: this.input2.touch.buttons().map((b) => ({ ...b })), pause: { ...this.pauseRect },
      submitStatus: this.submit?.statusText() ?? null,
      submitBoxes: this.submit?.debugBoxes() ?? null,
      panelBox: this.panel.visible ? (() => { const b = this.panelText.getBounds(); return [b.x, b.y, b.width, b.height]; })() : null,
      boardBtnBox: this.boardBtn?.active ? (() => { const b = this.boardBtn.getBounds(); const pd = hitPad(b.width, b.height, 6); return [b.x - pd.x, b.y - pd.y, b.width + 2 * pd.x, b.height + 2 * pd.y]; })() : null,
      stick: this.input2.touch.opts.stick && this.input2.touch.stickLayout ? { ...this.input2.touch.stickLayout } : null,
      mult: st.multiplier, guard: st.hero.guardCharges, aim: [st.hero.aimX, st.hero.aimY], trail: st.trail.length, dbl: st.tick < st.doubleUntil, pickup: st.pickup ? { x: st.pickup.x, y: st.pickup.y, kind: st.pickup.kind } : null,
      proj: st.projectiles.map((pr) => [pr.x, pr.y, pr.vx, pr.vy, pr.radius, pr.parryable ? 1 : 0]),
      // the boss's phases (tests-e2e/boss_art_shots.cjs picks its moments from them)
      boss: st.boss ? { kind: st.boss.kind, x: st.boss.x, y: st.boss.y, introEnd: st.boss.introEnd, dead: st.boss.deathTick >= 0, pattern: st.boss.attack?.pattern ?? null,
        phase: st.boss.attack ? [st.boss.attack.tpOut, st.boss.attack.tpIn, st.boss.attack.windStart, st.boss.attack.fire] : null,
        pending: st.boss.pending?.length ?? 0, rings: st.rings?.length ?? 0, chain: st.chain ? (st.chain.bound ? 'bound' : 'thrown') : null } : null,
    };
  }

  /**
   * Multiplier tier colour and the slow blink before its reset; Double Score: gold score, an X2 tag and a thin gold
   * outline around the arena edge (a slow, low-opacity breathing; constant with reduced flashes). Render-only.
   */
  private drawScoreFeedback(): void {
    const st = this.sim.state;
    // paused: no blink and no breathing (frozen like the run)
    const reduced = this.reducedFx() || this.driver.paused;
    setTextColor(this.hudMult, multColor(st.multiplier));
    if (!this.tweens.isTweening(this.hudMult)) this.hudMult.setAlpha(st.alive ? decayAlpha(st, this.sim.params, this.time.now, reduced) : 1);
    const dbl = st.alive && doubleActive(st);
    setTextColor(this.hudScore, dbl ? C.gold : C.bone);
    // the X2 tag follows the score; in the narrow portrait HUD it sits on the second row (never over the multiplier)
    if (this.zoomed) this.hudX2.setPosition(176, 18);
    else this.hudX2.setPosition(Math.round(this.hudScore.x + this.hudScore.width + 4), this.hudScore.y);
    this.hudX2.setVisible(dbl);
    const g = this.dblGfx;
    g.clear();
    if (dbl) {
      const [x0, y0, x1, y1] = ARENA_RECT;
      const a = reduced ? 0.2 : 0.16 + 0.08 * Math.sin(this.time.now / 400);
      g.lineStyle(1, 0xffd86b, a).strokeRect(x0 + 0.5, y0 + 0.5, x1 - x0 - 1, y1 - y0 - 1);
    }
  }

  /**
   * Small amber chevron ~10 px from the hero centre pointing where a dash would go right now (dashDirection: the same
   * function the sim uses). Bright when the dash is ready, dimmed on cooldown, hidden during the dash and after death.
   */
  private drawChevron(): void {
    const g = this.chevron;
    g.clear();
    const st = this.sim.state;
    const p = this.sim.params;
    // the true parry zone (sampled from the sim's zone function), the aim indicator, guard pips and the ember trail
    const fx = this.heroFx;
    fx.clear().setDepth(D_YSORT + st.hero.y + 4.2);
    drawHeroFx(fx, st, p, isParryActive(st, p), isDashing(st, p), this.time.now, this.reducedFx(), this.view.pipsY);
    this.dust(st);
    // an arc hero (Knight) has no chevron: its always-visible shield arc shows the aim instead
    if (!st.alive || isDashing(st, p) || !p.parryFull) return;
    const h = st.hero;
    const [dx, dy] = dashDirection(h, this.input2.peek(), p);
    const [ox, oy] = chevronAt(this.view, dx, dy);
    const cx = h.x + ox;
    const cy = h.y + oy;
    const px = -dy;
    const py = dx;
    const ready = dashCooldownLeft(st, p) === 0;
    g.setDepth(D_YSORT + h.y + 4.2);
    g.fillStyle(0xffb347, ready ? 1 : 0.35);
    // a 6 px chevron: tip ahead, two wings back (pixel-rounded vertices)
    const r = (v: number) => Math.round(v);
    g.fillTriangle(r(cx + dx * 3), r(cy + dy * 3), r(cx - dx * 2 + px * 3), r(cy - dy * 2 + py * 3), r(cx - dx * 2 - px * 3), r(cy - dy * 2 - py * 3));
    g.fillStyle(0x0b0d12, ready ? 1 : 0.35);
    g.fillTriangle(r(cx), r(cy), r(cx - dx * 3 + px * 2), r(cy - dy * 3 + py * 2), r(cx - dx * 3 - px * 2), r(cy - dy * 3 - py * 2));
  }

  /**
   * The Knight's shield arc, visible while the hero is alive in a run (also during dashes; frozen while paused),
   * but for the shield ram (dashFx.ts), and never with effects v2 (the golden shield stands there instead):
   * the nominal sim parry zone (src/render/knightArc.ts), 1 px crisp violet pixels, faint while idle with brighter end
   * pixels so the width reads; brighter and 2 px thick during the pulse (less bright with reduced flashes). It is drawn
   * above the props, below the fog, and redrawn only when the position, the aim or the pulse state changes.
   */
  private drawKnightArc(): void {
    if (FX_BUILD && this.fx2) return; // effects v2: the golden shield instead (src/render/knightShieldView.ts)
    const st = this.sim.state;
    const p = this.sim.params;
    const h = st.hero;
    const geom = st.alive && !this.ramming() && ownView(st.heroId).parryLook === 'shield' ? arcGeom(heroDef(st.heroId), h.x, h.y, h.aimX, h.aimY) : null;
    const pulse = !!geom && isParryActive(st, p);
    const reduced = this.reducedFx();
    const k = this.arcKey;
    const on = !!geom;
    if (on === k.on && (!on || (k.x === h.x && k.y === h.y && k.ax === h.aimX && k.ay === h.aimY && k.pulse === pulse && k.reduced === reduced))) return;
    Object.assign(k, { x: h.x, y: h.y, ax: h.aimX, ay: h.aimY, pulse, reduced, on });
    const g = this.arcGfx;
    g.clear();
    if (!geom) return publishArc(null);
    // above every y-sorted prop (a prop never hides part of the shield), below the fog; the 23 px arc clears a 16 px
    // sprite and only crosses the corners of a 24 px one
    g.setDepth(D_FOG - 0.5);
    const px = this.arcPx;
    const outer = arcPixels(geom, 0, px);
    const len = pulse ? arcPixels(geom, 1, px, outer) : outer;
    const VIOLET = 0x9b6bff;
    const body = pulse ? (reduced ? 0.6 : 0.9) : 0.3;
    const ends = pulse ? (reduced ? 0.75 : 1) : 0.6;
    for (let i = 0; i < len; i += 2) {
      const end = i === 0 || i === outer - 2;
      g.fillStyle(VIOLET, end ? ends : body).fillRect(px[i]!, px[i + 1]!, 1, 1);
    }
    publishArc(geom, pulse, len / 2, body);
  }

  private lastDir = { x: 1, y: 0, at: 0 };
  /** Small dust puffs on sharp direction changes (HeroView.dust, render-only). */
  private dust(st: { alive: boolean; hero: { x: number; y: number; dirX: number; dirY: number } }): void {
    if (!this.view.dust || !st.alive || this.lowFx()) return;
    const h = st.hero;
    const dot = h.dirX * this.lastDir.x + h.dirY * this.lastDir.y;
    if (dot < 0 && this.timing.moved() && this.time.now - this.lastDir.at > 150) {
      const d = this.add.sprite(Math.round(h.x - h.dirX * 4), Math.round(h.y + 4), ATLAS, frame('dust_puff')).setDepth(D_YSORT + h.y + 3.5);
      d.play('dust_puff').once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => d.destroy());
      this.lastDir.at = this.time.now;
    }
    this.lastDir.x = h.dirX;
    this.lastDir.y = h.dirY;
  }

  /** No body of a boss hides a threat or the hero: what is near it comes just over it (src/render/overBoss.ts). */
  private liftOverBoss(): void {
    const bodies = this.bossView.bodies();
    if (!bodies.length) return;
    const lift = (o: Phaser.GameObjects.Sprite, reach: number): void => {
      const top = bodyNear(bodies, o, reach);
      if (top >= 0) o.setDepth(liftOver(o.depth, top));
    };
    const top = bodyNear(bodies, this.hero, REACH.hero);
    if (top >= 0) for (const o of [this.shadow, ...this.heroParts]) o.setDepth(liftOver(o.depth, top));
    for (const pr of this.sim.state.projectiles) lift(this.orbs.get(pr.id)!, REACH.shot);
    for (const o of this.bossView.blooms()) lift(o, REACH.shot);
    for (const o of this.huntViews.values()) lift(o, REACH.shot);
    for (const o of this.sigilViews.values()) lift(o, REACH.floor);
    for (const v of this.casterViews.values()) for (const o of [v.body, v.tele, v.fx]) lift(o, REACH.floor);
  }

  private huntViews = new Map<string, Phaser.GameObjects.Sprite>();
  /**
   * The hunts (FEATURES.knot / briar; nothing while the blocks are off): hex knots with their fuse pips, briar lines
   * and their bone gap markers, from the pure draw list of huntsView.ts (frames from sim ticks).
   */
  private drawHunts(): void {
    const st = this.sim.state;
    if (!st.knots && !st.walls && this.huntViews.size === 0) return;
    const seen = new Set<string>();
    for (const h of huntSprites(st, this.sim.params)) {
      seen.add(h.key);
      let sp = this.huntViews.get(h.key);
      if (!sp) {
        sp = this.add.sprite(h.x, h.y, ATLAS, frame(h.name));
        this.huntViews.set(h.key, sp);
      }
      sp.setPosition(h.x, h.y).setFrame(frame(h.name, h.frame)).setAngle(h.angle).setAlpha(h.alpha)
        .setDepth(h.base < 0 ? D_GROUND_TELE + 2 : D_YSORT + h.base);
    }
    for (const [key, sp] of this.huntViews)
      if (!seen.has(key)) {
        sp.destroy();
        this.huntViews.delete(key);
      }
  }

  private sigilViews = new Map<number, Phaser.GameObjects.Sprite>();
  /** Blood sigils: thin red outline while telegraphed, filled while lethal, then fading (frames from sim ticks). */
  private drawSigils(): void {
    const st = this.sim.state;
    const t = st.tick;
    const seen = new Set<number>();
    for (const g of st.sigils) {
      seen.add(g.id);
      let sp = this.sigilViews.get(g.id);
      if (!sp) {
        sp = this.add.sprite(Math.round(g.x), Math.round(g.y), ATLAS, frame('blood_sigil'));
        this.sigilViews.set(g.id, sp);
      }
      const f = t < g.fill ? (t >> 3) & 1 : 2 + ((t >> 3) & 1);
      sp.setDepth(D_GROUND_TELE + 1).setFrame(frame('blood_sigil', f)).setAlpha(t >= g.end ? Math.max(0, 1 - (t - g.end) / Math.max(1, g.gone - g.end)) : 1);
    }
    for (const [id, sp] of this.sigilViews)
      if (!seen.has(id)) {
        sp.destroy();
        this.sigilViews.delete(id);
      }
  }

  /**
   * Where the fixed joystick is on the current screen: the portrait strip, or the landscape side margin (its size
   * follows the CSS scale). A held stick is re-anchored relatively (no jump) when the layout really changed.
   */
  private syncStick(): void {
    const t = this.input2.touch;
    const next: TouchStick = this.zoomed ? this.pl.stick : touchStick(save().settings.leftHanded);
    const cur = t.stickLayout;
    if (cur && cur.x === next.x && cur.y === next.y && cur.r === next.r && cur.zone === next.zone) return;
    t.stickLayout = next;
    if (cur && t.stickHeld()) t.rebase();
  }

  /**
   * The fixed joystick (Stick mode): a thin translucent base ring with four ticks, a brighter knob; always shown in a
   * run, dimmed while paused. Palette colours only (stone, dim blue, bone).
   */
  private drawStick(g: Phaser.GameObjects.Graphics): void {
    const t = this.input2.touch;
    const S = t.stickLayout;
    if (!t.opts.stick || !S) return;
    const dim = this.driver.paused ? 0.5 : 1;
    g.fillStyle(0x12161d, 0.35 * dim).fillCircle(S.x, S.y, S.r);
    g.lineStyle(1, 0x7f93b8, 0.55 * dim).strokeCircle(S.x, S.y, S.r);
    const tick = Math.max(3, Math.round(S.r * 0.12));
    g.lineStyle(1, 0x7f93b8, 0.6 * dim);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const)
      g.lineBetween(S.x + dx * (S.r - tick - 2), S.y + dy * (S.r - tick - 2), S.x + dx * (S.r - 2), S.y + dy * (S.r - 2));
    const k = t.knobOffset();
    const held = t.stickHeld();
    const kx = Math.round(S.x + k.x);
    const ky = Math.round(S.y + k.y);
    g.fillStyle(0xd9d2c0, (held ? 0.55 : 0.35) * dim).fillCircle(kx, ky, S.knob);
    g.lineStyle(1, 0xd9d2c0, (held ? 0.9 : 0.6) * dim).strokeCircle(kx, ky, S.knob);
  }

  /** Touch buttons in the side margin: semi-transparent circles with cooldown rings (replace the desktop icons). */
  private drawTouchButtons(touch: boolean): void {
    const g = this.touchGfx;
    g.clear();
    this.touchIcons.forEach((i) => i.setVisible(touch));
    if (this.shellView.visible) {
      this.drawShell(touch);
      return;
    }
    if (!touch) return;
    if (!this.zoomed) this.syncStick(); // the landscape stick follows the CSS scale (cheap compare)
    this.drawStick(g);
    const st = this.sim.state;
    const p = this.sim.params;
    const t = this.input2.touch;
    const left = { parry: parryCooldownLeft(st, p) / parryCooldownOf(st, p), dash: dashCooldownLeft(st, p) / p.dashCooldown };
    t.buttons().forEach((b, i) => {
      const held = t.held(b.id);
      g.fillStyle(0x12161d, held ? 0.75 : 0.45).fillCircle(b.x, b.y, b.r);
      g.lineStyle(1, 0x3a4558, 0.9).strokeCircle(b.x, b.y, b.r);
      const cd = left[b.id];
      if (cd > 0) {
        g.lineStyle(2, 0xffb347, 0.9);
        g.beginPath();
        g.arc(b.x, b.y, b.r - 2, -Math.PI / 2, -Math.PI / 2 + (1 - cd) * Math.PI * 2, false);
        g.strokePath();
      }
      this.touchIcons[i]?.setScale(b.r >= 24 ? 2 : 1).setPosition(b.x, b.y).setFrame(frame(b.id === 'parry' ? 'icon_parry' : 'icon_dash', cd > 0 ? 1 : 0)).setAlpha(0.85);
    });
  }

  /**
   * The console shell, per frame (no allocations): the caps up / pressed with their cooldown shade and icons, the
   * knob, the lamps (dash ready; the Knight's guard charges, the Wisp's burning trail or the Mage's ward; slow; double). The caps show
   * the cooldown on every device; the stick only in Stick mode.
   */
  private drawShell(touch: boolean): void {
    const st = this.sim.state;
    const p = this.sim.params;
    const t = this.input2.touch;
    const sv = this.shellView;
    const live = st.alive;
    const cdP = parryCooldownLeft(st, p) / parryCooldownOf(st, p);
    const cdD = dashCooldownLeft(st, p) / p.dashCooldown;
    sv.cap('parry', touch && t.held('parry'), live ? cdP : 0, true);
    sv.cap('dash', touch && t.held('dash'), live ? cdD : 0, false);
    for (let i = 0; i < 2; i++) {
      const id = i === 0 ? 'parry' : 'dash';
      const c = sv.capOf(id);
      const cd = i === 0 ? cdP : cdD;
      const big = c.h >= 36 && c.w >= 36;
      this.touchIcons[i]?.setVisible(true).setScale(big ? 2 : 1).setPosition(Math.floor(c.x + c.w / 2), Math.floor(c.y + c.h / 2) + (sv.pressed(id) ? 1 : 0))
        .setFrame(i === 0 ? (live && cd > 0 ? this.iconFrames[1] : this.iconFrames[0]) : live && cd > 0 ? this.iconFrames[3] : this.iconFrames[2]).setAlpha(1);
    }
    const lamps = sv.parts?.lamps ?? [];
    let guard = 0;
    for (let i = 0; i < lamps.length; i++) {
      const k = lamps[i]!.kind;
      let on = false;
      if (k === 'dash') on = live && cdD === 0;
      else if (k === 'guard') on = live && st.hero.guardCharges > guard++;
      else if (k === 'trail') on = live && st.trail.length > 0;
      else if (k === 'ward') on = live && !!st.ward;
      else if (k === 'slow') on = live && st.tick < st.slowUntil;
      else on = live && doubleActive(st);
      sv.lamp(i, on);
    }
    const S = t.stickLayout;
    if (S && t.opts.stick) {
      const k = t.knobOffset();
      sv.knobAt(Math.round(S.x + k.x), Math.round(S.y + k.y), this.driver.paused ? 0.5 : 1);
    }
  }
  /** icon_parry ready / cooldown, icon_dash ready / cooldown (frame names built once). */
  private iconFrames: [string, string, string, string] = [frame('icon_parry', 0), frame('icon_parry', 1), frame('icon_dash', 0), frame('icon_dash', 1)];

  private cooldownIcon(icon: Phaser.GameObjects.Image, ring: Phaser.GameObjects.Image, name: SpriteName, left: number, total: number): void {
    const cooling = left > 0;
    icon.setFrame(frame(name, cooling ? 1 : 0));
    ring.setVisible(cooling);
    if (cooling) ring.setFrame(frame('icon_ring', Math.min(11, Math.floor((1 - left / total) * 12))));
  }

  /** Casters are drawn purely from sim timestamps (phase progress), so the visuals can never desync. */
  private drawCasters(): void {
    const st = this.sim.state;
    const t = st.tick;
    const seen = new Set<number>();
    for (const c of st.casters) {
      seen.add(c.id);
      let v = this.casterViews.get(c.id);
      if (!v) {
        const shade = c.kind === 'shade';
        const hollow = c.source >= 0 ? HOLLOWS[c.source] : undefined;
        // the portal ignite and the shade are drawn above the altar prop, so the first visual cue is never hidden
        const tele = shade
          ? this.add.sprite(c.x, c.y, ATLAS, frame('portal_ignite'))
          : this.add.sprite(hollow?.x ?? c.x, hollow?.y ?? c.y, ATLAS, frame('forest_eyes')).setDepth(D_FOG + 3);
        if (hollow) {
          const o = 7; // eyes glow in the dark just outside the gap (bottom: less, to stay above the boss bar)
          tele.setPosition(hollow.x + (hollow.side === 'left' ? -o : hollow.side === 'right' ? o : 0),
            hollow.y + (hollow.side === 'top' ? -o : hollow.side === 'bottom' ? 3 : 0));
        }
        const body = this.add.sprite(c.x, c.y + 4, ATLAS, frame(shade ? 'shade_rise' : 'stalker_emerge')).setOrigin(0.5, 1);
        body.setFlipX(!shade && (hollow?.side === 'right' || (hollow?.side !== 'left' && c.x > VIEW_WIDTH / 2)));
        const fx = this.add.sprite(c.x, c.y, ATLAS, frame(shade ? 'portal_smoke' : 'forest_leaf_ash')).setOrigin(0.5, 1);
        fx.setVisible(false);
        v = { body, tele, fx };
        this.casterViews.set(c.id, v);
      }
      const shade = c.kind === 'shade';
      // (every draw: a boss near by lifts them, liftOverBoss)
      if (shade) v.tele.setDepth(D_YSORT + ALTAR_BASE + 0.5);
      v.body.setDepth(shade ? D_YSORT + ALTAR_BASE + 1 : D_YSORT + c.y + 4);
      v.fx.setDepth(D_YSORT + c.y + 5);
      const prog = (a: number, b: number, n: number) => Math.min(n - 1, Math.floor(((t - a) / Math.max(1, b - a)) * n));
      v.tele.setVisible(t < c.appear0 || (shade && t < c.appear));
      if (t < c.appear0) v.tele.setFrame(frame(shade ? 'portal_ignite' : 'forest_eyes', shade ? prog(c.start, c.appear0, 4) : 1 + ((t >> 3) & 1)));
      else if (shade) v.tele.setFrame(frame('portal_ignite', 3));
      v.body.setVisible(t >= c.appear0);
      if (t < c.appear0) continue;
      if (t < c.appear) v.body.setFrame(frame(shade ? 'shade_rise' : 'stalker_emerge', prog(c.appear0, c.appear, 6)));
      else if (t < c.castStart) v.body.setFrame(frame(shade ? 'shade_idle' : 'stalker_idle', (t >> 3) & 3));
      else if (t < c.fire) v.body.setFrame(frame(shade ? 'shade_cast' : 'stalker_cast', prog(c.castStart, c.fire, 3)));
      else {
        const f = prog(c.fire, c.end, 6);
        v.body.setFrame(frame(shade ? 'shade_dissolve' : 'stalker_vanish', f));
        v.fx.setVisible(true).setFrame(frame(shade ? 'portal_smoke' : 'forest_leaf_ash', f));
      }
    }
    for (const [id, v] of this.casterViews) {
      if (seen.has(id)) continue;
      v.body.destroy();
      v.tele.destroy();
      v.fx.destroy();
      this.casterViews.delete(id);
    }
  }

  /**
   * Translucency (render-only): a prop drawn IN FRONT of the hero, a caster or a projectile (its base is lower on
   * screen) and overlapping that actor's box (+4 px) fades to ~35% alpha (~45% for wide props) within ~100 ms.
   */
  private updateTranslucency(): void {
    const st = this.sim.state;
    const boxes: [number, number, number, number, number][] = [];
    const h = st.hero;
    const hb = heroBox(this.view, h.x, h.y);
    boxes.push([hb.x0, hb.y0, hb.x1, h.y + 5, h.y + 4]); // also while dying: the death burst stays visible
    for (const pr of st.projectiles) {
      const hh = (this.orbs.get(pr.id)?.height ?? 12) / 2; // same base as the sprite's depth
      boxes.push([pr.x - hh, pr.y - hh, pr.x + hh, pr.y + hh, pr.y + hh]);
    }
    for (const c of st.casters) if (st.tick >= c.appear0) boxes.push([c.x - 10, c.y - 20, c.x + 10, c.y + 4, c.y + 4]);
    // the hunts (FEATURES.knot / briar only): a knot, a moving briar band
    for (const k of st.knots ?? []) boxes.push([k.x - 6, k.y - 6, k.x + 6, k.y + 6, k.y + 6]);
    for (const w of st.walls ?? [])
      if (st.tick >= w.move) boxes.push(w.axis === 'x' ? [w.pos - 6, ARENA_RECT[1], w.pos + 6, ARENA_RECT[3], ARENA_RECT[3]] : [ARENA_RECT[0], w.pos - 6, ARENA_RECT[2], w.pos + 6, w.pos + 6]);
    const bb = this.bossView.box(st);
    if (bb) boxes.push(bb);
    if (st.pickup) boxes.push([st.pickup.x - 7, st.pickup.y - 7, st.pickup.x + 7, st.pickup.y + 7, st.pickup.y + 6]);
    // the magic shield and the band of its parry lie on the floor: every prop over them is in front of them; so do the palm
    // and the ward
    const sb = (FX_BUILD ? this.fx2?.shield.propBox() : null) ?? this.palm?.propBox() ?? this.ward?.propBox();
    if (sb) boxes.push(sb);
    const db = this.dashFx?.propBox();
    if (db) boxes.push(db);
    const dt = this.game.loop.delta;
    // overhang: fade while any actor box comes within (overhang depth + pad) of the arena rectangle's edge
    const [ax0, ay0, ax1, ay1] = ARENA_RECT;
    const reach = OVERHANG_DEPTH + FADE_PAD;
    const nearEdge = boxes.some(([x0, y0, x1, y1]) => x0 < ax0 + reach || x1 > ax1 - reach || y0 < ay0 + reach || y1 > ay1 - reach);
    const oTarget = nearEdge ? FADE_ALPHA : 1;
    const oa = this.overhang.alpha;
    if (oa !== oTarget)
      this.overhang.setAlpha(oa < oTarget ? Math.min(oTarget, oa + FADE_PER_MS * dt) : Math.max(oTarget, oa - FADE_PER_MS * dt));
    for (const p of this.props) {
      let behind = false;
      for (const [x0, y0, x1, y1, base] of boxes) {
        if (base < p.base && x1 + FADE_PAD > p.x0 && x0 - FADE_PAD < p.x1 && y1 + FADE_PAD > p.y0 && y0 - FADE_PAD < p.y1) {
          behind = true;
          break;
        }
      }
      const target = behind ? p.fade : 1;
      const a = p.s.alpha;
      if (a !== target) p.s.setAlpha(a < target ? Math.min(target, a + FADE_PER_MS * dt) : Math.max(target, a - FADE_PER_MS * dt));
    }
  }
}

/**
 * Dev preview only (?hitbox=1; not in a production bundle: tests/prodbundle.test.ts): the TRUE hurtbox, a ring round the
 * sim position, whatever the size of the sprite.
 */
function drawHitbox(g: Phaser.GameObjects.Graphics, x: number, y: number): Phaser.GameObjects.Graphics {
  g.setDepth(D_FOG - 0.4).clear().fillStyle(0xd9d2c0, 0.6);
  for (const [px, py] of ringPixels(x, y, TUNING.hero.radius)) g.fillRect(px, py, 1, 1);
  return g;
}

/**
 * Test hook (dev and smoke builds only, never in production): the arc as drawn right now, read-only copy, or null when
 * none is shown (title, menus, death, Wisp); with effects v2 the zone of the golden shield, its phase and view. e2e checks compare it with the sim's aim and position.
 */
function publishArc(g: ArcGeom | null, pulse = false, pixels = 0, alpha = 0, more?: { shield: string; sector: number }): void {
  if (import.meta.env.DEV || import.meta.env.VITE_SMOKE === '1')
    (window as unknown as { __nightgrave?: { arc: object | null } }).__nightgrave = { arc: g ? { ...g, pulse, pixels, alpha, ...more } : null };
}

/**
 * Test hook (dev and smoke builds only, never in production; tests-e2e/weak_device.cjs): which of the looks that carry
 * information hold any ink right now, and how many pictures of the light layer are seen.
 */
function infoLooks(looks: Record<string, Phaser.GameObjects.Graphics | undefined>, list: Phaser.GameObjects.GameObject[]): Record<string, boolean | number> {
  const ink = (g?: Phaser.GameObjects.Graphics): number => (g?.visible ? (g as unknown as { commandBuffer: unknown[] }).commandBuffer.length : 0);
  const light = (list as Phaser.GameObjects.Image[]).filter((o) => o.visible && o.alpha > 0 && o.texture?.key.startsWith('light_v2_')).length;
  return { ...Object.fromEntries(Object.entries(looks).map(([k, g]) => [k, ink(g) > 7])), light }; // (7: the two styles of an empty one)
}

/** The touch model options from the saved settings (Stick is the default; Drag keeps its sensitivity / smoothing). */
function touchOpts(st: ReturnType<typeof save>['settings']): ConstructorParameters<typeof TouchModel>[0] {
  return { sensitivity: st.dragSensitivity, leftHanded: st.leftHanded, secondFingerParry: st.secondFingerParry, smoothing: st.touchSmoothing, stick: st.touchControls === 'stick' };
}
