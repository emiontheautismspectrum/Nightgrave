/**
 * Runs the real GameScene on tests/fake_phaser.ts with a skilled bot at the controls and reads back what it draws.
 * (The caller mocks Phaser and calls fakeBrowser() first.) Not part of the game.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect } from 'vitest';
import type { FakeObject, FakeScene } from './fake_phaser';
import type { Features } from '../src/data/features';
import type { HeroId } from '../src/data/heroes';
import type { SkinId } from '../src/render/heroViews';
import type { ForceAttack } from '../src/sim/boss';
import type { BossKind, SimState } from '../src/sim/state';
import type { Sim } from '../src/sim/sim';
import type { SkilledBot } from './skilled';

export interface LookRun {
  seed: number;
  hero: HeroId;
  startWave?: number;
  preview?: { features: Features; firstBoss?: BossKind; forceAttack?: ForceAttack; fx?: boolean; light?: boolean; relief?: boolean; skin?: SkinId; hitbox?: boolean };
  settings?: Record<string, unknown>;
  bot?: number;
  /** The hero stands still. */
  idle?: boolean;
}

export type Scene = FakeScene & { sim: Sim; update(t: number, ms: number): void };

/** Create the scene, on the state just before its first tick. */
export async function startScene(r: LookRun): Promise<{ scene: Scene; tick: (ms?: number) => SimState }> {
  const { GameScene } = await import('../src/render/GameScene');
  const { save } = await import('../src/storage');
  const { InputCollector } = await import('../src/render/input');
  const { SkilledBot: Bot } = await import('./skilled');
  Object.assign(save().settings, { touchHintSeen: true, hintsDone: true, music: 0, sfx: 0, effects: 'high', reducedFlashes: false, shake: true }, r.settings);
  save().hero = r.hero;
  const scene = new GameScene() as unknown as Scene & { init(c: unknown): void; create(): void };
  scene.init({
    difficulty: 'hard', hero: r.hero, isTouch: () => false, quit: () => {}, makeRun: () => ({ seed: r.seed, label: 'D', date: '2026-11-02' }),
    ...(r.startWave ? { startWave: r.startWave } : {}), ...(r.preview ? { preview: r.preview } : {}),
  });
  const bot: SkilledBot = new Bot(r.bot ?? 3);
  InputCollector.prototype.sample = () => (r.idle ? { cursor: false, mx: 0, my: 0, buttons: 0 } : bot.input(scene.sim));
  scene.create();
  return {
    scene,
    tick: (ms = 1000 / 60 + 1e-6) => {
      scene.pass(ms);
      scene.update(scene.time.now, ms);
      scene.events.emit('prerender');
      return scene.sim.state;
    },
  };
}

const n = (v: number): number => Math.round(v * 1000) / 1000;

/**
 * The hero stands on his feet line (origin (0.5, 1), src/render/heroViews.ts) since stage H0; the fixture was recorded
 * with a centred sprite. His line gives the y of the CENTRE of the pixels he covers, so it still proves where they are.
 */
const centreY = (o: FakeObject): number => (/^(knight|wisp)_(idle|run|parry|pulse|dash|death)_/.test(o.frame) && o.originX === 0.5 && o.originY === 1 ? o.y - o.height / 2 : o.y);

/** One line per object: everything that decides what it puts on the screen. */
export function describeObject(o: FakeObject): string {
  const cmds = o.type === 'Graphics' ? ` ${o.cmds.map((c) => c.map((v) => (typeof v === 'number' ? n(v) : v)).join(',')).join(';')}` : '';
  return `${o.type} ${o.tex}/${o.frame} ${n(o.x)},${n(centreY(o))} d${n(o.depth)} a${n(o.alpha)} s${n(o.scale)} r${n(o.rotation)},${n(o.angle)} f${o.flipX ? 1 : 0} t${o.tint} ${n(o.tilePositionX)} "${o.text}"${cmds}`;
}

/** FNV-1a over a string (the fixture stores hashes, not lists). */
export function fnv(s: string, h = 0x811c9dc5): number {
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

/**
 * The look fixtures: every tick of a run its display list (sprite keys and frames, positions, depths, order, alphas,
 * tints, text, Graphics commands) and its object count are hashed. Two pairs of them: tests/fixtures/look_production.json
 * and look_production_phone.json are the live game (tests/fx_v2_look.test.ts, tests/marker_look.test.ts),
 * look_dark.json and look_dark_phone.json the game of 0.10.0, before every switch of 0.11.0 (tests/dark_look.test.ts).
 */
export type LookCase = LookRun & { ticks: number };

export async function lookOf(c: LookCase): Promise<object> {
  const { scene, tick } = await startScene(c);
  let h = 0x811c9dc5;
  let max = 0;
  let sum = 0;
  const at: string[] = [];
  let dead = 0;
  let i = 0;
  // (the frames after a death are part of the look too)
  for (; i < c.ticks && dead < 90; i++) {
    if (!tick().alive) dead++;
    const n = scene.children.list.length;
    max = Math.max(max, n);
    sum += n;
    h = fnv(`${n}|${scene.drawList().map(describeObject).join('\n')}`, h);
    if (i % 300 === 299) at.push(h.toString(16));
  }
  return { frames: i, tick: scene.sim.state.tick, score: scene.sim.score, at, end: h.toString(16), maxObjects: max, sumObjects: sum, shakes: scene.shakes.length };
}

/** The same on a phone (the caller sets the screen). `marks`: how many edge markers an object draws. */
export async function phoneLookOf(c: LookCase, marks: (o: FakeObject) => number): Promise<{ frames: number; tick: number; end: string; marks: number }> {
  const { scene, tick } = await startScene(c);
  let h = 0x811c9dc5;
  let sum = 0;
  let dead = 0;
  let i = 0;
  for (; i < c.ticks && dead < 60; i++) {
    if (!tick().alive) dead++;
    const list = scene.drawList();
    h = fnv(`${scene.children.list.length}|${list.map(describeObject).join('\n')}`, h);
    for (const o of list) sum += marks(o);
  }
  return { frames: i, tick: scene.sim.state.tick, end: h.toString(16), marks: sum };
}

/** The fixture `name`: `check` compares a look with it, or records it (RECORD_LOOK=1, only where `rewrite` allows it). */
export function lookFixture(name: string, rewrite: boolean): { check(key: string, got: object): void } {
  const file = join(__dirname, 'fixtures', name);
  const golden = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Record<string, object>) : {};
  return {
    check(key, got) {
      if (rewrite && process.env.RECORD_LOOK === '1') {
        golden[key] = got;
        writeFileSync(file, `${JSON.stringify(golden, null, 1)}\n`);
      }
      expect(got).toEqual(golden[key]);
    },
  };
}
