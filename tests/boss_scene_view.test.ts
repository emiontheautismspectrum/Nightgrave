// The boss scene as the real GameScene draws it (tests/fake_phaser.ts): whole fights against every boss with the bot at
// the controls. The pure half (phases, order, places) is tests/boss_scene.test.ts.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import atlas from '../assets/atlas/nightgrave.json';
import { withFeatures } from '../src/data/features';
import type { HeroId } from '../src/data/heroes';
import { dailySeed } from '../src/daily';
import type { BossSceneView } from '../src/render/bossSceneView';
import { SCENE } from '../src/render/bossScene';
import { save } from '../src/storage';
import { fxModes, KeepOut, stampThreats, FX_COL } from '../src/render/fxV2';
import { bossLook, useNewBossArt } from '../src/render/bossArt';
import type { BossKind } from '../src/sim/state';
import { fakeBrowser, type FakeObject } from './fake_phaser';
import { describeObject, fnv, startScene, type LookRun, type Scene } from './look_tools';
import { decode } from './png';

vi.mock('phaser', async () => ({ default: (await import('./fake_phaser')).Phaser }));
beforeEach(() => fakeBrowser());

const flagged = withFeatures('bosses', 'bossOrder', 'bossMotion', 'bossMoves');
/** [name, boss, run]: the dates on which the bot lives through the fight (tests-e2e/fx_lab.cjs); the Lich Mage is the production one. */
const fight = (kind: BossKind, date: string, hero: HeroId = 'knight', features = flagged): LookRun => ({ seed: dailySeed(date), hero, startWave: 3, preview: { features, firstBoss: kind, fx: true, relief: true } });
const FIGHTS: [string, LookRun][] = [
  ['eye', fight('eye', '2026-11-03')], ['thorn', fight('thorn', '2026-11-04')], ['toller', fight('toller', '2026-11-25')],
  ['lich king', fight('lich', '2026-11-17')], ['lich mage', fight('lich', '2026-11-17', 'knight', withFeatures())],
];
const SPRITE = /^fx_(mist|vine|eyes|wisp|ripple|bird|lamp)/;
/** The dusk is a grey tint of the still pictures of the floor and the forest. */
const DUSK = (o: FakeObject): boolean => o.tint !== 0xffffff && /arena_ground|forest_(far|mid|mist)/.test(o.tex);
const mine = (s: Scene): FakeObject[] => s.drawList().filter((o) => SPRITE.test(o.frame) || DUSK(o));
interface Inner { boss: BossSceneView; g: FakeObject; lights: FakeObject[]; keep: KeepOut }
const inner = (s: Scene): Inner => (s as unknown as { fx2: Inner }).fx2;
const forest = (s: Scene) => (s as unknown as { parallax: { sprite: FakeObject & { tileScaleX?: number }; k: number }[] }).parallax;
const crows = (s: Scene): FakeObject[] => (s as unknown as { props: { s: FakeObject }[] }).props.map((p) => p.s).filter((o) => o.frame.startsWith('crow'));

/** Nothing of the scene is on the screen, and what belongs to the game is as the game wants it. */
function untouched(s: Scene): void {
  expect(mine(s).map((o) => o.frame)).toEqual([]);
  expect(crows(s).map((o) => o.visible)).toEqual([true, true]);
  for (const o of inner(s).lights) expect(o.alpha).toBe(1);
  const st = s.sim.state;
  for (const { sprite, k } of forest(s)) expect([sprite.tilePositionX + 0, sprite.tileScaleX ?? 1]).toEqual([Math.round((st.hero.x - s.sim.params.cx) * k) + 0, 1]);
  expect([inner(s).boss['pane']?.visible, ...inner(s).boss['crows'].map((c) => c.copy.visible)]).toEqual([false, false, false]);
}

const FRAMES = atlas.frames as unknown as Record<string, { frame: { x: number; y: number; w: number; h: number } }>;
const sheet = decode('assets/atlas/nightgrave.png');
function colours(name: string): Set<number> {
  const { x, y, w, h } = FRAMES[name]!.frame;
  const seen = new Set<number>();
  for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) if (sheet.px[(j * sheet.w + i) * 4 + 3]) seen.add(sheet.px.readUIntBE((j * sheet.w + i) * 4, 3));
  return seen;
}
/** Red to orange-red, or violet to magenta: the two signal hues of the threats (greys and near-greys have no hue). */
function signal(c: number): boolean {
  const [r, g, b] = [c >> 16, (c >> 8) & 255, c & 255];
  const [hi, lo] = [Math.max(r, g, b), Math.min(r, g, b)];
  const d = hi - lo;
  if (d / Math.max(1, hi) < 0.4) return false;
  const hue = ((hi === r ? (g - b) / d + 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60) % 360;
  return hue <= 18 || hue >= 235;
}

describe('a whole fight', () => {
  for (const [name, r] of FIGHTS)
    it(`${name}: dread, fight, relief, and then nothing is left; its colours are neutral; nothing lies on a threat or the hero`, async () => {
      const run = await startScene(r);
      const S = inner(run.scene).boss;
      const phases: string[] = [];
      const frames = new Set<string>();
      const dots = new Set<number>();
      const dot = S['host'].dot;
      S['host'].dot = (x, y, col, size) => (dots.add(col), dot(x, y, col, size));
      const keep = new KeepOut();
      const total = run.scene.children.list.length;
      const ours = new Set(run.scene.children.list.filter((o) => SPRITE.test(o.frame)));
      untouched(run.scene);
      let over = -1;
      for (let i = 0; i < 1500 && (over < 0 || i < over + 30); i++) {
        const st = run.tick();
        expect(st.alive, 'the bot lives (another date otherwise)').toBe(true);
        const s = S.scene;
        if (phases.at(-1) !== s.phase) phases.push(s.phase);
        const L = mine(run.scene);
        for (const o of L) if (SPRITE.test(o.frame)) frames.add(o.frame);
          else expect([o.tint % 0x10101, o.tint >= Math.floor(255 * (1 - SCENE.dusk)) * 0x10101], 'a grey').toEqual([0, true]);
        // the few pictures above the floor stay clear of every threat, telegraph and the hero
        const b = st.boss;
        stampThreats(keep, st, run.scene.sim.params, b ? bossLook(b.kind, useNewBossArt(run.scene.sim.params)).box : null);
        for (const o of L) {
          if (o.depth < 3) continue;
          expect(o.frame, `${o.frame} at depth ${o.depth}`).toMatch(/^fx_(bird|eyes|lamp_flame)|^cabin/);
          const hw = 8 + o.width / 2; // (the hero's 16 x 16 picture)
          const h = st.hero;
          if (!o.frame.startsWith('fx_eyes')) expect(Math.abs(o.x - h.x) < hw && Math.abs(o.y - h.y) < hw - 1, `${o.frame} on the hero, tick ${st.tick}`).toBe(false);
          expect(keep.touches(o.x - o.width / 2, o.y - o.height / 2, o.x + o.width / 2, o.y + o.height / 2), `${o.frame} on a threat, tick ${st.tick}`).toBe(false);
        }
        if (s.phase === 'none' && phases.length > 1) {
          if (over < 0) over = i;
          untouched(run.scene);
        }
      }
      expect(phases).toEqual(['none', 'dread', 'fight', 'relief', 'none']);
      // (the game's own popups and glows may come: the scene's objects were all there from the start)
      expect(run.scene.children.list.filter((o) => SPRITE.test(o.frame) && !ours.has(o))).toEqual([]);
      expect(total).toBeGreaterThan(0);
      const own = { eye: 'fx_eyes', thorn: 'fx_vine', toller: 'fx_ripple', 'lich king': 'fx_wisp', 'lich mage': 'fx_wisp' } as Record<string, string>;
      const marks = [...frames].filter((f) => /^fx_(eyes|vine|ripple|wisp)/.test(f));
      expect(marks.length).toBeGreaterThan(1);
      for (const f of marks) expect(f.startsWith(own[name]!), f).toBe(true);
      for (const f of frames) for (const c of colours(f)) expect([signal(c), c === FX_COL.teal], `${f} ${c.toString(16)}`).toEqual([false, false]);
      expect([...dots]).toEqual(name === 'lich king' ? [FX_COL.teal] : []);
    }, 60000);

  it('the colour rule knows the signal colours from the others', () => {
    for (const c of [0x6e1423, 0xd12b3a, 0x9b6bff, 0x3d2a78]) expect(signal(c), c.toString(16)).toBe(true);
    for (const c of [0x0b0d12, 0x3a4558, 0x7f93b8, 0xd9d2c0, 0x1e2d3c, 0x17281f, 0x5e4b34, 0xffb347, FX_COL.teal]) expect(signal(c), c.toString(16)).toBe(false);
  });
});

/** A hash of everything the scene shows, tick by tick. */
async function picture(r: LookRun, ticks: number, frames = 1): Promise<number> {
  const run = await startScene(r);
  let h = 0;
  for (let i = 0; i < ticks; i++) {
    for (let k = 1; k < frames; k++) run.scene.update(run.scene.time.now, 0); // more pictures than ticks
    run.tick();
    h = fnv(mine(run.scene).map(describeObject).join('\n') + forest(run.scene).map((f) => f.sprite.tilePositionX).join(), h);
  }
  return h;
}

describe('the layer', () => {
  it('the same run gives the same picture, whatever the frame rate; another boss another one', async () => {
    const a = await picture(FIGHTS[2]![1], 600);
    expect(await picture(FIGHTS[2]![1], 600)).toBe(a);
    expect(await picture(FIGHTS[2]![1], 600, 3)).toBe(a);
    expect(await picture(FIGHTS[1]![1], 600)).not.toBe(a);
  }, 60000);

  it('the run with it is the run without it', async () => {
    for (const [, r] of FIGHTS) {
      const p = { ...r.preview!, relief: false };
      const end: string[] = [];
      for (const fx of [true, false]) {
        const run = await startScene({ ...r, preview: { ...p, fx } });
        for (let i = 0; i < 700; i++) run.tick();
        end.push(JSON.stringify(run.scene.sim.state));
      }
      expect(end[0]).toBe(end[1]);
    }
  }, 60000);

  it('no object per frame: a step and a draw give no new object to the scene, its lists or its state', async () => {
    const run = await startScene(FIGHTS[3]![1]);
    const S = inner(run.scene).boss;
    const lists = ['flares', 'flames', 'birds', 'mist', 'cold', 'vines', 'eyes', 'ripples', 'wisps', 'crows', 'turn'] as const;
    const before = lists.map((k) => S[k].slice());
    const typed = [S.scene.lamps, S.scene.away];
    // what the scene calls per frame: never a factory of the game
    const add = run.scene.add as unknown as Record<string, unknown>;
    const made: string[] = [];
    let inside = false;
    for (const k of ['image', 'sprite', 'graphics']) {
      const f = add[k] as (...a: unknown[]) => unknown;
      add[k] = (...a: unknown[]) => (inside && made.push(k), f.apply(run.scene.add, a));
    }
    const [step, draw] = [S.step.bind(S), S.draw.bind(S)];
    S.step = (...a) => ((inside = true), step(...a), void (inside = false));
    S.draw = (...a) => ((inside = true), draw(...a), void (inside = false));
    for (let i = 0; i < 500; i++) run.tick();
    expect(made).toEqual([]);
    lists.forEach((k, i) => S[k].forEach((o, n) => expect(o).toBe(before[i]![n])));
    expect([S.scene.lamps, S.scene.away].every((t, i) => t === typed[i])).toBe(true);
  }, 60000);

  it('the run ends in the fight: it fades out behind the panel; an instant restart ends it at once', async () => {
    for (const restart of [false, true]) {
      const run = await startScene({ ...fight('thorn', '2026-11-04'), idle: true });
      for (let i = 0; i < 3000 && run.scene.sim.state.alive; i++) run.tick();
      expect(run.scene.sim.state.alive).toBe(false);
      expect(mine(run.scene).length, 'he died in the scene').toBeGreaterThan(0);
      if (restart) (run.scene as unknown as { newRun(): void }).newRun();
      else for (let i = 0; i < SCENE.outTicks + 4; i++) run.tick();
      if (restart) run.tick();
      untouched(run.scene);
    }
  }, 60000);

  it('a pause freezes it, and it goes on where it was', async () => {
    const run = await startScene(FIGHTS[2]![1]);
    for (let i = 0; i < 110; i++) run.tick();
    const driver = (run.scene as unknown as { driver: { pause(r: string): void } }).driver;
    driver.pause('user');
    run.tick();
    const still = mine(run.scene).map(describeObject);
    for (let i = 0; i < 50; i++) run.tick();
    expect(mine(run.scene).map(describeObject)).toEqual(still);
    expect(still.length).toBeGreaterThan(3);
  });
});

describe('the settings', () => {
  const ALL = [0, 1, 2, 3, 4, 5, 6, 7].map((b) => ({ low: !!(b & 1), flashes: !!(b & 2), motion: !!(b & 4) }));

  it('the table: low = off; reduced flashes or motion = quiet', () => {
    for (const c of ALL) for (const k of ['lamps', 'clearing', 'signature'] as const) expect(fxModes(c)[k], JSON.stringify(c)).toBe(c.low ? 'off' : c.flashes || c.motion ? 'quiet' : 'full');
  });

  for (const c of ALL)
    for (const [name, r] of [FIGHTS[0]!, FIGHTS[1]!, FIGHTS[2]!, FIGHTS[3]!])
      it(`${name}, ${Object.entries(c).filter((e) => e[1]).map((e) => e[0]).join(' + ') || 'no control'}`, async () => {
        fakeBrowser({ reducedMotion: c.motion });
        const run = await startScene({ ...r, settings: { effects: c.low ? 'low' : 'high', reducedFlashes: c.flashes } });
        const seen = new Map<string, Set<string>>(); // sprite family -> the places it was seen at
        let step = 0;
        let last = new Map<number, number>();
        let sway = 0;
        for (let i = 0; i < 700; i++) {
          const st = run.tick();
          if (!st.alive) break;
          const now = new Map<number, number>();
          for (const o of mine(run.scene)) {
            const k = DUSK(o) ? 'dusk' : o.frame.replace(/_\d+$/, '');
            if (k === 'dusk') {
              seen.set(k, new Set());
              continue;
            }
            seen.set(k, (seen.get(k) ?? new Set()).add(`${o.x},${o.y},${o.frame}`));
            now.set(o.seq, o.alpha);
          }
          // the change of brightness per tick: of the lamps and of everything that fades
          inner(run.scene).lights.forEach((o, n) => now.set(-1 - n, o.visible ? o.alpha : 1));
          // (a picture that is not there counts as 0: nothing may pop in; one that makes room for a threat may go at once)
          if (st.tick > 1) for (const [k, a] of now) step = Math.max(step, a - (last.get(k) ?? 0), k < 0 ? Math.abs(a - (last.get(k) ?? a)) : 0);
          last = now;
          for (const { sprite, k } of forest(run.scene)) sway = Math.max(sway, Math.abs(sprite.tilePositionX - Math.round((st.hero.x - run.scene.sim.params.cx) * k)));
        }
        if (c.low) {
          expect([...seen.keys()]).toEqual([]);
          expect(sway).toBe(0);
          return;
        }
        expect(seen.has('dusk')).toBe(true);
        expect(seen.has('fx_mist')).toBe(true);
        const moving = ['fx_bird', 'fx_bird_small', 'fx_lamp_flare', 'fx_lamp_flame', 'fx_wisp'].filter((k) => seen.has(k));
        if (!c.flashes && !c.motion) {
          expect(moving).toContain('fx_bird');
          expect(moving).toContain('fx_lamp_flare');
          expect(sway).toBeGreaterThan(0);
          return;
        }
        expect(moving, 'nothing flies or flares').toEqual([]);
        expect(sway).toBe(0);
        expect(step, 'only slow fades').toBeLessThan(0.05);
        for (const [k, v] of seen) if (k !== 'fx_mist') expect(v.size, `${k} stands still`).toBeLessThanOrEqual(k === 'fx_eyes' ? 8 : 4);
        expect(new Set([...(seen.get('fx_mist') ?? [])]).size).toBeLessThanOrEqual(11);
      }, 60000);

  it('a control switched in the middle never makes a lamp, the dusk or the signature jump', async () => {
    for (const at of ['dread', 'fight', 'relief'] as const)
      for (const change of [{ reducedFlashes: true }, { effects: 'low' }] as const) {
        const run = await startScene({ ...FIGHTS[2]![1], settings: { effects: 'high', reducedFlashes: false } });
        const S = save().settings;
        const back = { effects: S.effects, reducedFlashes: S.reducedFlashes };
        const s = inner(run.scene).boss.scene;
        for (let i = 0; i < 1500 && !(s.phase === at && s.age > 45); i++) run.tick();
        expect(s.phase).toBe(at);
        const now = (): number[] => [...s.lamps.slice(0, s.lampCount), s.gloom, s.sign];
        const jump = (a: number[]): number => Math.max(...now().map((v, i) => Math.abs(v - a[i]!)));
        let was = now();
        let most = 0;
        Object.assign(S, change);
        run.tick();
        if (change.effects) expect(mine(run.scene)).toEqual([]); // off at once
        else most = jump(was);
        for (let i = 0; i < 12; i++) run.tick();
        Object.assign(S, back);
        for (let i = 0; i < 20; i++) {
          was = now();
          run.tick();
          most = Math.max(most, jump(was));
        }
        expect(most, `${at}, ${JSON.stringify(change)}`).toBeLessThan(0.13);
        for (let i = 0; i < 1500 && s.phase !== 'none'; i++) run.tick();
        for (let i = 0; i < 60; i++) run.tick();
        for (const o of inner(run.scene).lights) expect(o.alpha).toBe(1);
      }
  }, 60000);

  it('the eyes make room for a threat without blinking', async () => {
    for (const reducedFlashes of [false, true]) {
      const run = await startScene({ ...fight('eye', '2026-11-03'), preview: { features: flagged, firstBoss: 'eye', fx: true }, settings: { reducedFlashes } });
      const E = inner(run.scene).boss['eyes'];
      const gone = new Map<number, number>();
      let hidden = 0;
      for (let i = 0; i < 1400 && run.scene.sim.state.alive; i++) {
        run.tick();
        if (inner(run.scene).boss.scene.phase !== 'fight') continue;
        E.forEach((o, n) => {
          if (!o.visible && !gone.has(n)) gone.set(n, (hidden++, i));
          if (o.visible && gone.has(n)) {
            expect(i - gone.get(n)!, 'it stays away for a while').toBeGreaterThanOrEqual(25);
            expect(o.alpha, 'and comes back slowly').toBeLessThan(0.1);
            gone.delete(n);
          }
        });
      }
      expect(hidden).toBeGreaterThan(3);
    }
  }, 60000);
});

it('the flame of a lamp and the dark window never cover the hero', async () => {
  const run = await startScene({ ...FIGHTS[2]![1], idle: true });
  const B = inner(run.scene).boss;
  const st = run.scene.sim.state;
  const phase = (): string => B.scene.phase;
  while (phase() !== 'fight') run.tick();
  Object.assign(st.hero, { x: 60, y: 228 }); // behind the cabin's window
  for (let i = 0; i < 20; i++) {
    st.projectiles.length = 0;
    run.tick();
  }
  expect(B['pane']!.visible).toBe(false);
  let near = 0;
  for (let i = 0; i < 1500 && phase() !== 'none'; i++) {
    st.projectiles.length = 0;
    Object.assign(st.hero, { x: 384, y: 153 }); // behind the bent lamp at the well
    run.tick();
    B.scene.lamps.slice(0, B.scene.lampCount).forEach((_, i) => {
      const o = B['flames'][i]!;
      if (Math.abs(o.x - 384) > 12 || Math.abs(o.y - 150) > 14) return;
      near++;
      expect(o.visible).toBe(false);
    });
  }
  expect(near).toBeGreaterThan(20);
}, 60000);
