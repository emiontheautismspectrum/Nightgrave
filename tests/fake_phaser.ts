/**
 * A tiny stand-in for Phaser (no canvas, no browser): enough of the API for the REAL GameScene to run in Node, with a
 * display list that can be read back. tests/fx_v2.test.ts uses it to prove that a production run draws exactly what it
 * drew before the FX_V2 stage, and to check every new effect under every setting. Not part of the game.
 *
 * Usage: `vi.mock('phaser', async () => ({ default: (await import('./fake_phaser')).Phaser }))`, then `startScene(...)`.
 */
import manifest from '../assets/atlas/manifest.json';
import atlas from '../assets/atlas/nightgrave.json';

const SPRITES = manifest.sprites as Record<string, { w: number; h: number; frames: number }>;
const FRAMES = atlas.frames as Record<string, { sourceSize: { w: number; h: number } }>;

type Fn = (...a: unknown[]) => void;

class Emitter {
  private fns: [string, Fn, unknown, boolean][] = [];
  on(e: string, f: Fn, ctx?: unknown): this {
    this.fns.push([e, f, ctx, false]);
    return this;
  }
  once(e: string, f: Fn, ctx?: unknown): this {
    this.fns.push([e, f, ctx, true]);
    return this;
  }
  off(e: string, f?: Fn): this {
    this.fns = this.fns.filter((x) => x[0] !== e || (f && x[1] !== f));
    return this;
  }
  emit(e: string, ...a: unknown[]): void {
    for (const x of [...this.fns])
      if (x[0] === e) {
        if (x[3]) this.fns = this.fns.filter((y) => y !== x);
        x[1].apply(x[2], a);
      }
  }
}

let seq = 0;

/** Every display object: the state the game sets, chainable setters, and (Graphics) the drawing commands. */
export class FakeObject extends Emitter {
  readonly seq = ++seq;
  depth = 0;
  alpha = 1;
  visible = true;
  active = true;
  scale = 1;
  angle = 0;
  rotation = 0;
  flipX = false;
  originX = 0.5;
  originY = 0.5;
  width = 0;
  height = 0;
  tint = 0xffffff;
  text = '';
  cameraFilter = 0;
  tilePositionX = 0;
  tilePositionY = 0;
  input: { hitArea?: unknown } | null = null;
  list: FakeObject[] = [];
  /** Graphics: the commands since the last clear(). */
  cmds: (string | number)[][] = [];
  tex = '';
  frame = '';
  /** The running animation: when it started (moved on by a pause), where, and since when it is paused (-1 = it is not). */
  private run = { start: 0, first: 0, pausedAt: -1, wasPlaying: false, def: undefined as undefined | { frames: number; frameRate: number; repeat: number } };
  anims = {
    isPlaying: false,
    currentAnim: null as null | { key: string; frames: { index: number }[] },
    /** The frame shown now (Phaser counts a frame's index from 1); `frame` always names the first one. */
    currentFrame: null as null | { index: number },
    // as in Phaser: a pause stops the clock of the animation, a resume without a pause (or after a new play) does nothing
    pause: (): void => {
      if (this.run.pausedAt >= 0) return;
      Object.assign(this.run, { pausedAt: this.scene.time.now, wasPlaying: this.anims.isPlaying });
      this.anims.isPlaying = false;
    },
    resume: (): void => {
      if (this.run.pausedAt < 0) return;
      this.run.start += this.scene.time.now - this.run.pausedAt;
      this.run.pausedAt = -1;
      this.anims.isPlaying = this.run.wasPlaying;
    },
    setCurrentFrame: (f: { index: number }): void => void (this.anims.currentFrame = f),
  };

  constructor(readonly scene: FakeScene, readonly type: string, public x = 0, public y = 0) {
    super();
  }
  setTexture(t: string, f?: string): this {
    this.tex = t;
    return f === undefined ? this : this.setFrame(f);
  }
  setFrame(f: string): this {
    if (this.tex === 'ng' && !FRAMES[f]) throw new Error(`no atlas frame ${f}`);
    this.frame = f;
    const s = FRAMES[f]?.sourceSize;
    if (s && this.type !== 'TileSprite') [this.width, this.height] = [s.w, s.h];
    return this;
  }
  setPosition(x: number, y = x): this {
    [this.x, this.y] = [x, y];
    return this;
  }
  setY(y: number): this {
    this.y = y;
    return this;
  }
  setDepth(d: number): this {
    this.depth = d;
    return this;
  }
  setAlpha(a: number): this {
    this.alpha = a;
    return this;
  }
  setVisible(v: boolean): this {
    this.visible = v;
    return this;
  }
  setScale(s: number): this {
    this.scale = s;
    return this;
  }
  setAngle(a: number): this {
    this.angle = a;
    return this;
  }
  setRotation(a: number): this {
    this.rotation = a;
    return this;
  }
  setFlipX(f: boolean): this {
    this.flipX = f;
    return this;
  }
  setOrigin(x: number, y = x): this {
    [this.originX, this.originY] = [x, y];
    return this;
  }
  setTint(c: number): this {
    this.tint = c;
    return this;
  }
  /** The size a stretched texture is drawn at, if the game sets it. */
  drawn: [number, number] | null = null;
  setDisplaySize(w: number, h: number): this {
    this.drawn = [w, h];
    return this;
  }
  /** Set by setFontSize() only (the menu's rows on a phone); a text of the game screens counts 8 px per character. */
  private fontPx = 8;
  setText(s: string): this {
    this.text = s;
    this.width = s.length * this.fontPx;
    this.height = this.fontPx;
    return this;
  }
  setFontSize(px: number): this {
    this.fontPx = px;
    return this.setText(this.text);
  }
  setSize(w: number, h: number): this {
    [this.width, this.height] = [w, h];
    return this;
  }
  play(k: string | { key: string; startFrame?: number }): this {
    const key = typeof k === 'string' ? k : k.key;
    const first = typeof k === 'string' ? 0 : k.startFrame ?? 0;
    const def = this.scene.anims.defs.get(key);
    const frames = Array.from({ length: def?.frames ?? 1 }, (_, i) => ({ index: i + 1 }));
    this.run = { start: this.scene.time.now, first, pausedAt: -1, wasPlaying: true, def };
    this.anims.currentAnim = { key, frames };
    this.anims.isPlaying = true;
    this.anims.currentFrame = frames[first] ?? { index: first + 1 };
    this.setFrame(`${key}_0`);
    return this;
  }
  /** Time passes: the animation moves on, a one-shot ends on its last frame. */
  step(now: number): void {
    const { def, start, first } = this.run;
    if (!def || !this.anims.isPlaying) return;
    const n = Math.floor(((now - start) * def.frameRate) / 1000);
    if (n > 0) this.anims.currentFrame = this.anims.currentAnim!.frames[def.repeat === 0 ? Math.min(def.frames - 1, first + n) : (first + n) % def.frames]!;
    if (def.repeat !== 0 || now < start + (1000 * def.frames) / def.frameRate) return;
    this.anims.isPlaying = false;
    this.emit('animationcomplete');
  }
  getBounds(): { x: number; y: number; width: number; height: number; right: number; bottom: number } {
    const [x, y] = [this.x - this.width * this.originX, this.y - this.height * this.originY];
    return { x, y, width: this.width, height: this.height, right: x + this.width, bottom: y + this.height };
  }
  destroy(): void {
    if (!this.active) return;
    this.active = false;
    if (this.type === 'Text') for (const k of ['width', 'height']) Object.defineProperty(this, k, { get: () => { throw new Error('a destroyed text was measured'); } }); // as Phaser does
    this.emit('destroy');
    const L = this.scene.children.list;
    const i = L.indexOf(this);
    if (i >= 0) L.splice(i, 1);
  }
  clear(): this {
    this.cmds = [];
    return this;
  }
}
// everything else is chainable and either recorded (Graphics) or ignored
for (const m of ['fillStyle', 'lineStyle', 'fillRect', 'strokeRect', 'fillCircle', 'strokeCircle', 'fillTriangle', 'lineBetween', 'beginPath', 'moveTo', 'lineTo', 'strokePath', 'arc'])
  (FakeObject.prototype as unknown as Record<string, Fn>)[m] = function (this: FakeObject, ...a: unknown[]) {
    this.cmds.push([m, ...(a as (string | number)[])]);
    return this;
  } as Fn;
for (const m of ['setInteractive', 'disableInteractive', 'setStrokeStyle', 'setFillStyle', 'setCenterAlign', 'setLineSpacing', 'setMaxWidth', 'setDisplayOrigin', 'setTintFill', 'add', 'setScrollFactor', 'setName'])
  (FakeObject.prototype as unknown as Record<string, Fn>)[m] = function (this: FakeObject) {
    return this;
  } as unknown as Fn;

interface Tween {
  targets: Record<string, number>;
  from: Record<string, number>;
  to: Record<string, number>;
  start: number;
  duration: number;
  yoyo: boolean;
  hold: number;
  done?: () => void;
}

export class FakeScene {
  children = { list: [] as FakeObject[] };
  events = new Emitter();
  time = { now: 0, calls: [] as [number, () => void][], delayedCall: (ms: number, f: () => void): void => void this.time.calls.push([this.time.now + ms, f]) };
  anims = {
    defs: new Map<string, { frames: number; frameRate: number; repeat: number }>(),
    exists: (k: string): boolean => this.anims.defs.has(k),
    get: (k: string): { duration: number } | undefined => {
      const d = this.anims.defs.get(k);
      return d && { duration: (1000 * d.frames) / d.frameRate };
    },
    create: (d: { key: string; frameRate: number; repeat: number }): void => void this.anims.defs.set(d.key, { frames: SPRITES[d.key]!.frames, frameRate: d.frameRate, repeat: d.repeat }),
    generateFrameNames: (): unknown[] => [],
  };
  private tw: Tween[] = [];
  tweens = {
    add: (c: Record<string, unknown>): void => {
      const o = c.targets as Record<string, number>;
      const to: Record<string, number> = {};
      const from: Record<string, number> = {};
      for (const k of ['x', 'y', 'alpha', 'scale']) if (k in c) [to[k], from[k]] = [c[k] as number, o[k]!];
      this.tw.push({ targets: o, from, to, start: this.time.now + ((c.delay as number) ?? 0), duration: (c.duration as number) ?? 1000, yoyo: !!c.yoyo, hold: (c.hold as number) ?? 0, done: c.onComplete as () => void });
    },
    killTweensOf: (o: unknown): void => void (this.tw = this.tw.filter((t) => t.targets !== o)),
    isTweening: (o: unknown): boolean => this.tw.some((t) => t.targets === o),
  };
  scale = { width: 480, height: 270, resize: (w: number, h: number): void => void Object.assign(this.scale, { width: w, height: h }) };
  game = { canvas: Object.assign(new Emitter(), { addEventListener: () => {}, removeEventListener: () => {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 480, height: 270 }) }), events: new Emitter(), renderer: null, loop: { delta: 1000 / 60 } };
  input = Object.assign(new Emitter(), { keyboard: new Emitter(), mouse: { disableContextMenu: () => {} }, gamepad: null, activePointer: { worldX: 0, worldY: 0 }, hitTestPointer: () => [], setDefaultCursor: () => {} });
  shakes: [number, number][] = [];
  private cam(id: number): Record<string, unknown> {
    const c: Record<string, unknown> = { id, scrollX: 0, scrollY: 0, visible: true, shake: (ms: number, k: number) => this.shakes.push([ms, k]), getWorldPoint: (x: number, y: number) => ({ x, y }) };
    for (const m of ['setViewport', 'setZoom', 'setScroll', 'setOrigin', 'setVisible', 'centerOn']) c[m] = () => c;
    return c;
  }
  cameras = { main: this.cam(1), cameras: [] as unknown[], add: (): unknown => this.cam(2) };
  cache = { bitmapFont: { exists: () => true, get: () => null } };
  textures = { exists: () => false, get: () => ({ getSourceImage: () => null, getFrameNames: () => [], get: () => ({ cutX: 0, cutY: 0 }) }), getTextureKeys: () => [], createCanvas: () => null, remove: () => {} };
  load = {};

  private put(o: FakeObject): FakeObject {
    this.children.list.push(o);
    return o;
  }
  /** Children of a container leave the scene's own list (as in Phaser). */
  private take(kids: FakeObject[]): void {
    this.children.list = this.children.list.filter((o) => !kids.includes(o));
  }
  add = {
    sprite: (x: number, y: number, t: string, f: string) => this.put(new FakeObject(this, 'Sprite', x, y)).setTexture(t, f),
    image: (x: number, y: number, t: string, f = '') => this.put(new FakeObject(this, 'Image', x, y)).setTexture(t, f),
    tileSprite: (x: number, y: number, w: number, h: number, t: string, f = '') => this.put(new FakeObject(this, 'TileSprite', x, y)).setTexture(t, f).setSize(w, h),
    graphics: () => this.put(new FakeObject(this, 'Graphics')),
    rectangle: (x: number, y: number, w: number, h: number, c = 0) => this.put(new FakeObject(this, 'Rectangle', x, y)).setSize(w, h).setTint(c),
    circle: (x: number, y: number, r: number) => this.put(new FakeObject(this, 'Arc', x, y)).setSize(2 * r, 2 * r),
    zone: (x: number, y: number, w: number, h: number) => this.put(new FakeObject(this, 'Zone', x, y)).setSize(w, h),
    bitmapText: (x: number, y: number, _k: string, s: string) => this.put(new FakeObject(this, 'Text', x, y)).setText(s).setOrigin(0),
    container: (x: number, y: number, list: FakeObject[] = []) => {
      this.take(list);
      const c = this.put(new FakeObject(this, 'Container', x, y));
      c.list = list;
      return c;
    },
  };

  /** Pass `ms` of real time: timers, tweens, one-shot animations (before the scene's own update, as Phaser does). */
  pass(ms: number): void {
    const now = (this.time.now += ms);
    this.game.loop.delta = ms;
    const due = this.time.calls.filter((c) => c[0] <= now);
    this.time.calls = this.time.calls.filter((c) => c[0] > now);
    for (const [, f] of due) f();
    for (const t of [...this.tw]) {
      if (!this.tw.includes(t) || now < t.start) continue;
      const e = now - t.start;
      const total = t.duration * (t.yoyo ? 2 : 1) + t.hold;
      const k = e >= total ? (t.yoyo ? 0 : 1) : e < t.duration ? e / t.duration : e < t.duration + t.hold ? 1 : 1 - (e - t.duration - t.hold) / t.duration;
      for (const key of Object.keys(t.to)) t.targets[key] = t.from[key]! + (t.to[key]! - t.from[key]!) * k;
      if (e >= total) {
        this.tw = this.tw.filter((x) => x !== t);
        t.done?.();
      }
    }
    for (const o of [...this.children.list]) o.step(now);
  }

  /** What the camera draws, bottom to top: visible objects by (depth, creation). */
  drawList(): FakeObject[] {
    return this.children.list.filter((o) => o.visible && o.alpha > 0).sort((a, b) => a.depth - b.depth || a.seq - b.seq);
  }
}

export const Phaser = {
  Scene: FakeScene,
  GameObjects: { BitmapText: { [Symbol.hasInstance]: (o: unknown) => o instanceof FakeObject && o.type === 'Text' } },
  Scenes: { Events: { PRE_RENDER: 'prerender', SHUTDOWN: 'shutdown' } },
  Core: { Events: { BLUR: 'blur' } },
  Animations: { Events: { ANIMATION_COMPLETE: 'animationcomplete' } },
  Renderer: { Events: { RESTORE_WEBGL: 'restorewebgl' } },
  Geom: { Rectangle: Object.assign(class { constructor(public x: number, public y: number, public width: number, public height: number) {} }, { Contains: () => false }) },
};

/** The browser globals the scene touches (`reducedMotion`: the system preference). Call before importing the game. */
export function fakeBrowser(o: { reducedMotion?: boolean } = {}): void {
  const g = globalThis as unknown as Record<string, unknown>;
  const store = new Map<string, string>();
  const doc = Object.assign(new Emitter(), {
    addEventListener: () => {}, removeEventListener: () => {}, hidden: false, hasFocus: () => true, getElementById: () => null, activeElement: null,
    body: { classList: { toggle: () => {}, contains: () => false }, style: {} }, documentElement: { lang: 'en' },
  });
  g.document = doc;
  g.window = Object.assign(g.window ?? {}, { innerWidth: 1280, innerHeight: 720, devicePixelRatio: 1, addEventListener: () => {}, removeEventListener: () => {} });
  g.getComputedStyle = () => ({ backgroundColor: '' });
  g.matchMedia = (q: string) => ({ matches: /reduced-motion/.test(q) && !!o.reducedMotion, addEventListener: () => {} });
  g.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) };
}
