/**
 * Weak devices on the LIVE switches: every scene here is the one a player gets (no dev preview, the rules and both layers of
 * production). EFFECTS LOW and the automatic drop (src/render/perfWatch.ts) take the light and the atmosphere away,
 * REDUCED FLASHES and prefers-reduced-motion still them, and nothing ever takes a look that carries information: the golden
 * shield (the violet arc never comes back), the Monk's palm, the Mage's ward, the dashes. (The threat markers of a phone:
 * tests/marker_look.test.ts, case `reduced`.) Each layer alone and in detail: fx_v2_controls and light_v2_scene.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { dailySeed } from '../src/daily';
import type { HeroId } from '../src/data/heroes';
import { cloudAt, ramShown, type DashTrack } from '../src/render/dashFx';
import { InputCollector } from '../src/render/input';
import { BTN_DASH } from '../src/sim/input';
import { isParryActive } from '../src/sim/sim';
import { fakeBrowser, type FakeObject } from './fake_phaser';
import { describeObject, startScene, type LookRun, type Scene } from './look_tools';

vi.mock('phaser', async () => ({ default: (await import('./fake_phaser')).Phaser }));
beforeEach(() => fakeBrowser());

const RUN: LookRun = { seed: dailySeed('2026-11-02'), hero: 'knight' };
/** A daily seed whose first boss is the Toller, a tick before he comes. */
const TOLLER: LookRun = { seed: dailySeed('2026-11-07'), hero: 'knight', startWave: 3 };
const LOW = { effects: 'low' };

/** What only sets the mood: the light layer, the glows, the fog, the ghosts, the particles and the boss scene. */
const MOOD = /^(light_v2_|fx_(light|fog|glow_(violet|blood|hero)|ghost|crack|dust|bird|mist|wisp|vine|eyes|ripple|lamp))/;
const mood = (s: Scene): string[] => s.drawList().filter((o) => MOOD.test(o.frame) || MOOD.test(o.tex) || (o.type === 'Graphics' && [2.4, 2.8, 2.9].includes(Math.round(o.depth * 100) / 100) && o.cmds.length > 0)).map((o) => o.frame || o.tex || `pixels ${o.depth}`);
/** Slow frames until the automatic drop; the seconds it took. */
function slowDown(run: { scene: Scene; tick: (ms?: number) => unknown }, ms: number): number {
  const perf = (run.scene as unknown as { perf: { dropped: boolean } }).perf;
  let n = 0;
  for (; !perf.dropped && n < 2000; n++) run.tick(ms);
  expect(perf.dropped).toBe(true);
  return (n * ms) / 1000;
}

describe('EFFECTS LOW and the automatic drop', () => {
  it('with neither, a player sees the light and the effects', async () => {
    const run = await startScene(RUN);
    const seen = new Set<string>();
    for (let i = 0; i < 400; i++) {
      run.tick();
      for (const k of mood(run.scene)) seen.add(k.replace(/_\d+$/, ''));
    }
    for (const k of ['light_v2_moon', 'light_v2_beam', 'light_v2_warm', 'fx_glow_violet', 'fx_fog', 'pixels 2.8', 'pixels 2.9']) expect(seen).toContain(k);
  });

  for (const [name, r, ticks] of [['a run', RUN, 900], ['a fight with the Toller', TOLLER, 900]] as const)
    it(`the setting leaves none of it: ${name}`, async () => {
      const run = await startScene({ ...r, settings: LOW });
      for (let i = 0; i < ticks && run.scene.sim.state.alive; i++) {
        run.tick();
        expect(mood(run.scene), `tick ${i}`).toEqual([]);
      }
    });

  it('40 fps drop it within 2 s, then the picture is that of EFFECTS LOW, object by object', async () => {
    const low = await startScene({ ...RUN, settings: LOW });
    const want = new Map<number, string[]>();
    // (without the HUD: its colours go by the clock and not by the ticks)
    const picture = (s: Scene): string[] => s.drawList().filter((o) => o.depth < 1003 && (o.type !== 'Graphics' || o.cmds.length > 0)).map(describeObject);
    for (let i = 0; i < 700; i++) want.set(low.tick().tick, picture(low.scene));
    const run = await startScene(RUN);
    for (let i = 0; i < 60; i++) run.tick();
    expect(mood(run.scene).length).toBeGreaterThan(5);
    expect(slowDown(run, 25)).toBeLessThan(2);
    for (let i = 0; i < 400; i++) {
      const st = run.tick();
      expect(mood(run.scene)).toEqual([]);
      if (i > 40) expect(picture(run.scene), `tick ${st.tick}`).toEqual(want.get(st.tick)); // (what was fading at the drop is over)
    }
  });

  it('the drop is for the session: fast frames, a new run and the way over the title never bring the layers back', async () => {
    const run = await startScene(RUN);
    slowDown(run, 33);
    for (let i = 0; i < 1500 && run.scene.sim.state.alive; i++) run.tick(8);
    expect(mood(run.scene)).toEqual([]);
    const scene = run.scene as unknown as { newRun(): void; create(): void };
    // (Phaser keeps the scene object: from the title it only runs `create` again, on an empty stage)
    for (const again of [() => scene.newRun(), () => ((run.scene.children.list.length = 0), scene.create())]) {
      again();
      for (let i = 0; i < 200; i++) {
        run.tick();
        expect(mood(run.scene)).toEqual([]);
      }
    }
  });

  it('a paused game is no slow game', async () => {
    const run = await startScene(RUN);
    run.tick();
    (run.scene as unknown as { driver: { pause(r: string): void } }).driver.pause('menu');
    for (let i = 0; i < 400; i++) run.tick(100);
    expect((run.scene as unknown as { perf: { dropped: boolean } }).perf.dropped).toBe(false);
  });
});

describe('REDUCED FLASHES and prefers-reduced-motion: the light stands still (the table of docs/LIGHT_V2.md)', () => {
  type View = { sheen: FakeObject; beams: FakeObject[]; lamps: FakeObject[]; hero: FakeObject; boss: FakeObject; stats(): { motes: number } };
  for (const name of ['none', 'flashes', 'motion'] as const)
    it(name, async () => {
      fakeBrowser({ reducedMotion: name === 'motion' });
      const run = await startScene({ ...TOLLER, settings: { reducedFlashes: name === 'flashes' } });
      const v = (run.scene as unknown as { light2: View }).light2;
      const [beams, hero, boss, seen] = [new Set<string>(), new Set<number>(), new Set<string>(), new Set<FakeObject>()];
      let motes = 0;
      for (let i = 0; i < 900 && run.scene.sim.state.alive; i++) {
        run.tick();
        for (const o of [v.sheen, ...v.beams, ...v.lamps, v.hero, v.boss]) if (o.visible && o.alpha > 0) seen.add(o);
        beams.add(v.beams.map((b) => `${b.x} ${b.y}`).join());
        hero.add(v.hero.alpha);
        if (v.boss.visible) boss.add(String(v.boss.drawn));
        motes = Math.max(motes, v.stats().motes);
      }
      expect(seen.size, 'every light is there').toBe(3 + v.beams.length + v.lamps.length);
      if (name === 'none') expect([beams.size > 100, hero.size > 1, boss.size > 3, motes > 3]).toEqual([true, true, true, true]);
      else expect([beams.size, hero.size, boss.size, motes]).toEqual([1, 1, 1, 0]);
    });
});

/** The settings and the state of a weak device; `slow` = by the automatic drop, from the first ticks on. */
const WEAK: [string, LookRun['settings'], { motion?: boolean; slow?: boolean }][] = [
  ['full', {}, {}],
  ['EFFECTS LOW', LOW, {}],
  ['the automatic drop', {}, { slow: true }],
  ['REDUCED FLASHES', { reducedFlashes: true }, {}],
  ['reduced motion', {}, { motion: true }],
  ['all of them', { ...LOW, reducedFlashes: true }, { motion: true, slow: true }],
];
const inked = (o: FakeObject | null | undefined): boolean => !!o && o.visible && o.cmds.some((c) => c[0] === 'fillRect');
/** The scene's own drawers of the four looks. */
type Looks = {
  arcGfx: FakeObject;
  fx2: { shield: { g: FakeObject } };
  palm: { g: FakeObject };
  ward: { g: FakeObject; glyph: FakeObject };
  dashFx: { body: FakeObject; track: DashTrack };
};
/** Plays two runs of `hero` until their end or `ticks`, with a dash every 4 s on top of the bot's own; `see` after every tick he is alive. */
async function play(hero: HeroId, i: number, ticks: number, see: (s: Scene & Looks) => void): Promise<void> {
  const [, settings, o] = WEAK[i]!;
  fakeBrowser({ reducedMotion: !!o.motion });
  for (const date of ['2026-11-02', '2026-11-05']) {
    const run = await startScene({ seed: dailySeed(date), hero, startWave: 5, settings });
    const bot = InputCollector.prototype.sample;
    InputCollector.prototype.sample = function () {
      const input = bot.call(this);
      return run.scene.sim.state.tick % 240 === 100 ? { ...input, buttons: input.buttons | BTN_DASH } : input;
    };
    if (o.slow) slowDown(run, 40);
    for (let k = 0; k < ticks && run.tick().alive; k++) see(run.scene as Scene & Looks);
  }
}

describe.each(WEAK.map(([name], i) => ({ name, i })))('what carries information stays: $name', ({ i }) => {
  it('the golden shield of the Knight on every tick: at his zone, or in front of him while he rams; never the violet arc', async () => {
    const seen = { rest: 0, pulse: 0, ram: 0 };
    await play('knight', i, 1500, (s) => {
      const { state, params } = s.sim;
      const ram = ramShown(state, params, s.dashFx.track);
      expect([inked(s.arcGfx), inked(s.fx2.shield.g), inked(s.dashFx.body)], `tick ${state.tick}: arc, shield, ram`).toEqual([false, !ram, ram]);
      seen[ram ? 'ram' : isParryActive(state, params) ? 'pulse' : 'rest']++;
    });
    expect(seen.rest).toBeGreaterThan(300);
    expect(seen.pulse).toBeGreaterThan(20);
    expect(seen.ram).toBeGreaterThan(8);
  });

  it("the Monk's palm on every tick his parry is live", async () => {
    let live = 0;
    await play('monk', i, 1200, (s) => {
      if (!isParryActive(s.sim.state, s.sim.params)) return;
      live++;
      expect(inked(s.palm.g), `tick ${s.sim.state.tick}`).toBe(true);
    });
    expect(live).toBeGreaterThan(20);
  });

  it("the Mage's ward for as long as it guards", async () => {
    let wards = 0;
    await play('mage', i, 1200, (s) => {
      if (!s.sim.state.ward) return;
      wards++;
      expect([s.ward.glyph.visible, inked(s.ward.g)], `tick ${s.sim.state.tick}`).toEqual([true, true]);
    });
    expect(wards).toBeGreaterThan(60);
  });

  it("the Monk's cloud over him exactly while his dash lets nothing hit him", async () => {
    let over = 0;
    await play('monk', i, 1500, (s) => {
      const cloud = cloudAt(s.sim.state, s.sim.params, s.dashFx.track) === 'over';
      over += Number(cloud);
      expect(inked(s.dashFx.body), `tick ${s.sim.state.tick}`).toBe(cloud);
    });
    expect(over).toBeGreaterThan(6);
  });
});
