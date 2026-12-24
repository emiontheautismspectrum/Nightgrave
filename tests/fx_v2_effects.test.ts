// The FX_V2 layer on the real GameScene (tests/fake_phaser.ts): what it draws, where, and under which setting. The layer
// alone, on the rules of 0.10.0; with every switch of production on: tests/weak_devices.test.ts, tests/release_look.test.ts.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { withFeatures } from '../src/data/features';
import type { BossKind, SimEvent } from '../src/sim/state';
import { dailySeed } from '../src/daily';
import { SCENE } from '../src/render/bossScene';
import { FX, FX_COL, FX_DEPTH } from '../src/render/fxV2';
import { RIM } from '../src/render/threatRim';
import { fakeBrowser, type FakeObject } from './fake_phaser';
import { describeObject, startScene, type LookRun, type Scene } from './look_tools';
import { DARK } from './pins';

vi.mock('phaser', async () => ({ default: (await import('./fake_phaser')).Phaser }));
beforeAll(() => fakeBrowser());

const day = (d: string, extra: Partial<LookRun> = {}): LookRun => ({ seed: dailySeed(d), hero: 'knight', preview: { features: DARK, fx: true, light: false }, ...extra });
const isFx = (o: FakeObject): boolean => o.depth >= 2 && o.depth < 3;
/** The small glow under the threats (the rim): no effect, it is there as long as they are (tests/threat_rim.test.ts). */
const isRim = (o: FakeObject): boolean => Math.abs(o.depth - FX_DEPTH.rim) < 1e-9;
/** Play to `tick`, calling `each` after every frame. */
async function play(r: LookRun, tick: number, each?: (s: Scene) => void): Promise<Scene> {
  const run = await startScene(r);
  while (run.scene.sim.state.tick < tick && run.scene.sim.state.alive) {
    run.tick();
    each?.(run.scene);
  }
  return run.scene;
}

describe('light and depth', () => {
  it('the layer changes neither the run nor anything else that is drawn', async () => {
    const faded: Record<string, number[]> = { true: [], false: [] };
    const lines = async (fx: boolean): Promise<string[]> => {
      const out: string[] = [];
      await play(day('2026-11-02', { preview: { features: DARK, fx, light: false } }), 700, (s) => {
        if (s.sim.state.tick % 25) return;
        // (the pickup is raised and popups may be left out: both have their own tests; the golden shield takes the place of
        // the Knight's old arc, and a prop over it is translucent: tests/knight_shield.test.ts)
        const arc = (s as unknown as { arcGfx: FakeObject }).arcGfx;
        const rest = s.drawList().filter((o) => !isFx(o) && Math.abs(o.depth - 997) > 0.2 && !/^pickup/.test(o.frame) && o.depth !== 1007 && o !== arc);
        const props = new Map((s as unknown as { props: { s: FakeObject }[] }).props.map((q) => [q.s, q.s.alpha]));
        faded[String(fx)]!.push(...props.values());
        out.push(JSON.stringify(s.sim.state), ...rest.map((o) => (props.has(o) ? describeObject(o).replace(/ a[\d.]+ /, ' ') : describeObject(o))));
      });
      return out;
    };
    expect(await lines(true)).toEqual(await lines(false));
    expect(faded.true!.length).toBe(faded.false!.length);
    expect(faded.true!.every((a, i) => a <= faded.false![i]!), 'a prop may only be more translucent').toBe(true);
  });

  it('a violet projectile has a violet glow, a blade a red one, both under every telegraph', async () => {
    let violet = 0;
    let red = 0;
    await play(day('2026-11-02', { startWave: 5 }), 900, (s) => {
      for (const o of s.drawList()) {
        const kind = o.frame.startsWith('fx_glow_violet') ? 'violet' : o.frame.startsWith('fx_glow_blood') ? 'red' : null;
        if (!kind) continue;
        expect(o.depth).toBeLessThan(3);
        expect(o.alpha).toBe(1);
        const pr = s.sim.state.projectiles.find((q) => Math.round(q.x) === o.x && Math.round(q.y) === o.y);
        expect(pr, 'a glow without its projectile').toBeDefined();
        expect(pr!.parryable).toBe(kind === 'violet');
        if (kind === 'violet') violet++;
        else red++;
      }
    });
    expect(violet).toBeGreaterThan(100);
    expect(red).toBeGreaterThan(10);
  });

  it('fog banks drift, and none is ever drawn in the hero lane', async () => {
    const xs = new Set<number>();
    await play(day('2026-11-02'), 900, (s) => {
      for (const o of s.drawList().filter((q) => q.frame.startsWith('fx_fog'))) {
        expect(Math.abs(o.y - s.sim.state.hero.y)).toBeGreaterThan(26);
        expect(o.alpha).toBeLessThanOrEqual(0.5);
        xs.add(o.x);
      }
    });
    expect(xs.size).toBeGreaterThan(20);
  });
});

describe('pickups', () => {
  const pick = (s: Scene): FakeObject | undefined => s.drawList().find((o) => o.x === s.sim.state.pickup!.x && o.y === s.sim.state.pickup!.y && /^pickup_(slow|double)/.test(o.frame));

  it('lies above every prop with its own glow; a threat or the hero near it is drawn over it', async () => {
    let frames = 0;
    let raised = 0;
    for (const [date, hero] of [['2026-11-02', 'knight'], ['2026-11-04', 'wisp']] as const)
      await play(day(date, { hero }), 1500, (s) => {
        const pk = s.sim.state.pickup;
        const o = pk && pick(s);
        if (!pk || !o || o.depth < 900) return; // (none, or beside a caster: in the y-sorted world as before)
        frames++;
        const L = s.drawList();
        const glow = L.filter((q) => q.frame.startsWith(pk.kind === 'slow' ? 'fx_glow_teal' : 'fx_glow_gold'));
        for (const q of glow) expect(q.alpha).toBe(0.45);
        const crowd = s.sim.state.projectiles.some((q) => Math.abs(q.x - pk.x) < 32 && Math.abs(q.y - pk.y) < 32);
        expect(glow.length === 1 || (crowd && glow.length === 0)).toBe(true); // (it yields to a threat beside it)
        expect(L.some((q) => q.frame.startsWith('pickup_glow'))).toBe(false);
        if (glow[0]) expect(glow[0].depth).toBeLessThan(o.depth);
        for (const pr of s.sim.state.projectiles) {
          const sp = L.find((q) => q.type === 'Sprite' && q.x === Math.round(pr.x) && q.y === Math.round(pr.y) && !/^(fx_|pickup)/.test(q.frame));
          if (!sp) continue; // (still fading in)
          const half = Math.max(sp.width, sp.height) / 2;
          if (Math.abs(sp.x - pk.x) >= 14 + half || Math.abs(sp.y - pk.y) >= 14 + half) continue;
          raised++;
          expect(sp.depth, sp.frame).toBeGreaterThan(o.depth);
        }
        const h = s.sim.state.hero;
        if (Math.abs(h.x - pk.x) < 22 && Math.abs(h.y - pk.y) < 24) expect(L.find((q) => /^(knight|wisp)_/.test(q.frame) && q.depth > 9)!.depth).toBeGreaterThan(o.depth);
      });
    expect(frames).toBeGreaterThan(100);
    expect(raised).toBeGreaterThan(0);
  });
});

describe('the cue of a pickup is small', () => {
  type Fx = { onEvent(e: SimEvent, st: unknown): void; ring(...a: unknown[]): void; parts: { add(...a: unknown[]): boolean } };
  /** The rings and the particles (their sizes) that one event starts. */
  async function cues(settings: Record<string, unknown>, motion = false): Promise<Record<string, { rings: number; sizes: number[] }>> {
    fakeBrowser({ reducedMotion: motion });
    const run = await startScene(day('2026-11-02', { settings }));
    run.tick();
    const fx = (run.scene as unknown as { fx2: Fx }).fx2;
    let now = { rings: 0, sizes: [] as number[] };
    const [ring, add] = [fx.ring.bind(fx), fx.parts.add.bind(fx.parts)];
    fx.ring = (...a) => (now.rings++, ring(...a));
    fx.parts.add = (...a) => (now.sizes.push(Number(a[6] ?? 1)), add(...a));
    const out: Record<string, { rings: number; sizes: number[] }> = {};
    const st = run.scene.sim.state;
    for (const kind of ['slow', 'double'] as const)
      for (const type of ['pickup_spawn', 'pickup_take'] as const) {
        now = { rings: 0, sizes: [] };
        // (the middle of the arena: no rune stone near)
        st.pickup = { ...(st.pickup ?? { born: st.tick, expires: st.tick + 600 }), kind, x: 240, y: 135 } as NonNullable<typeof st.pickup>;
        fx.onEvent({ type, kind, x: 240, y: 135, id: 1 } as unknown as SimEvent, st);
        out[`${type} ${kind}`] = now;
      }
    fakeBrowser();
    return out;
  }
  const ones = (n: number): number[] => Array.from({ length: n }, () => 1);

  it('full: no ring; 4 motes when it appears, 6 when it is taken, all 1 px', async () => {
    const c = await cues({});
    for (const kind of ['slow', 'double']) {
      expect(c[`pickup_spawn ${kind}`], kind).toEqual({ rings: 0, sizes: ones(4) });
      expect(c[`pickup_take ${kind}`], kind).toEqual({ rings: 0, sizes: ones(6) });
    }
  });

  it('quiet shows less than full, off shows nothing', async () => {
    const full = await cues({});
    for (const [name, c] of [['reduced flashes', await cues({ reducedFlashes: true })], ['effects low', await cues({ effects: 'low' })], ['reduced motion', await cues({}, true)]] as const)
      for (const [k, q] of Object.entries(c)) {
        expect(q.rings, `${name}, ${k}`).toBe(0);
        expect(q.sizes.length, `${name}, ${k}`).toBeLessThan(full[k]!.sizes.length);
        expect(q.sizes, `${name}, ${k}`).toEqual(ones(q.sizes.length));
        expect(q.sizes.length > 0, `${name}, ${k}`).toBe(name === 'reduced flashes');
      }
  });
});

describe('action feedback', () => {
  it('a popup never touches a threat, the hero or another popup, and the HUD score pulses when there is no place', async () => {
    let seen = 0;
    let pulses = 0;
    const count = { kills: 0 };
    await play(day('2026-11-02'), 2400, (s) => {
      const L = s.drawList();
      const labels = L.filter((o) => o.type === 'Text' && o.depth === 1007);
      const h = s.sim.state.hero;
      labels.forEach((o, i) => {
        seen++;
        const over = (x: number, y: number, r: number): boolean => Math.abs(o.x - x) < o.width / 2 + r && Math.abs(o.y - y) < 4 + r;
        for (const pr of s.sim.state.projectiles) expect(over(pr.x, pr.y, pr.radius + 1), `${o.text} over a projectile`).toBe(false);
        expect(over(h.x, h.y - 4, 7), `${o.text} over the hero`).toBe(false);
        for (const q of labels.slice(i + 1)) expect(Math.abs(o.x - q.x) >= (o.width + q.width) / 2 || Math.abs(o.y - q.y) >= 8, `${o.text} over ${q.text}`).toBe(true);
      });
      if (s.sim.state.events.some((e) => e.type === 'parry_hit')) count.kills++;
      if (L.some((o) => o.type === 'Text' && o.x === 52 && o.scale > 1)) pulses++;
    });
    expect(count.kills).toBeGreaterThan(20);
    expect(seen).toBeGreaterThan(100);
    expect(pulses).toBeGreaterThan(0);
  });

  it('shake and hit-stop keep their old values', async () => {
    const shakes = async (fx: boolean): Promise<unknown> => (await play(day('2026-11-02', { idle: true, preview: { features: DARK, fx, light: false } }), 3000)).shakes;
    expect(await shakes(true)).toEqual(await shakes(false));
  });

  it('the hero dissolves into embers that go out by themselves after the death', async () => {
    const run = await startScene(day('2026-11-02', { idle: true }));
    while (run.scene.sim.state.alive) run.tick();
    const embers = (): number => run.scene.drawList().filter((o) => isFx(o) && !isRim(o)).flatMap((o) => o.cmds).filter((c) => c[0] === 'fillRect').length;
    run.tick();
    expect(embers()).toBeGreaterThan(10);
    for (let i = 0; i < 290; i++) run.tick(); // (the floating motes live longest, 280 ticks)
    expect(embers()).toBe(0);
  });
});

describe('cues of the new boss moves (flagged runs)', () => {
  const features = withFeatures('bosses', 'bossOrder', 'bossMotion', 'bossMoves');
  const fight = (kind: BossKind, date: string): LookRun => day(date, { startWave: 3, preview: { features, firstBoss: kind, fx: true, light: false } });
  const keys = (s: Scene): string[] => s.drawList().map((o) => o.frame);

  it('the Thorn Mother: root tips round her while the ground is open, never under the projectiles', async () => {
    let tips = 0;
    await play(fight('thorn', '2026-11-04'), 620, (s) => {
      const b = s.sim.state.boss;
      const n = keys(s).filter((k) => k.startsWith('fx_root_tip')).length;
      if (n && b) tips++;
      const a = b?.attack;
      if (b && a && a.tpIn > a.tpOut && s.sim.state.tick >= a.windStart && s.sim.state.tick > b.introEnd) expect(n).toBe(0);
    });
    expect(tips).toBeGreaterThan(20);
  });

  it('the Toller: a pale frame at the peal, posts at a cut; the Lich King: fissures under the hands, a scar after them', async () => {
    let frames = 0;
    let posts = 0;
    const top = (s: Scene): FakeObject => s.drawList().find((o) => o.type === 'Graphics' && Math.abs(o.depth - 996.9) < 0.001)!;
    await play(fight('toller', '2026-11-25'), 700, (s) => {
      const cmds = top(s)?.cmds ?? [];
      const ring = (s.sim.state.rings ?? []).length > 0;
      if (cmds.length > 200) frames++;
      if (ring && s.sim.state.rings!.some((r) => r.gaps.length) && cmds.length > 5) posts++;
    });
    expect(frames).toBeGreaterThan(5);
    expect(posts).toBeGreaterThan(5);
    let live = 0;
    let scars = 0;
    await play(fight('lich', '2026-11-17'), 620, (s) => {
      for (const k of keys(s)) {
        if (/^fx_ground_crack_[012]/.test(k)) live++;
        if (k.startsWith('fx_ground_crack_3')) scars++;
      }
      if (keys(s).some((k) => /^fx_ground_crack_[012]/.test(k))) expect(keys(s).some((k) => k.startsWith('grasp_crack'))).toBe(true); // (only with a live hand)
    });
    expect(live).toBeGreaterThan(20);
    expect(scars).toBeGreaterThan(20);
  });

  it('the old Eye has none of them', async () => {
    await play(day('2026-11-03', { startWave: 3 }), 700, (s) => expect(keys(s).filter((k) => /^fx_(root_tip|ground_crack)/.test(k))).toEqual([]));
  });
});

const SCENE_SPRITE = /^fx_(mist|vine|eyes|wisp|ripple|bird|lamp)/;
describe('guarantees of the layer', () => {
  it('the automatic drop to low effects still triggers on slow frames, and quiets the layer', async () => {
    const run = await startScene(day('2026-11-02'));
    const glows = (): number => run.scene.drawList().filter((o) => o.frame.startsWith('fx_glow') || o.frame.startsWith('fx_fog') || o.frame.startsWith('fx_light')).length;
    for (let i = 0; i < 30; i++) run.tick();
    expect(glows()).toBeGreaterThan(0);
    for (let i = 0; i < 90; i++) run.tick(25); // 2.3 s of 25 ms frames
    expect((run.scene as unknown as { perf: { dropped: boolean } }).perf.dropped).toBe(true);
    expect(glows()).toBe(0);
  });

  it('draws below every telegraph, threat and prop (only the pickup and its cues lie higher), and blends only what the game may blend', async () => {
    const wrong = new Set<string>();
    for (const r of [day('2026-11-02'), day('2026-11-03', { startWave: 3 })])
      await play(r, 900, (s) => {
        for (const o of s.drawList()) {
          const fx = o.frame.startsWith('fx_');
          if (SCENE_SPRITE.test(o.frame)) continue; // the boss scene fades (its own rules: tests/boss_scene_view.test.ts)
          if (fx && !/^fx_glow_(teal|gold)/.test(o.frame)) expect(isFx(o), o.frame).toBe(true);
          // alpha: fog and the vignette pulse; sprites and particles are opaque pixels
          if (fx && o.frame.startsWith('fx_fog')) expect(o.alpha).toBeLessThanOrEqual(FX.fog.alpha * SCENE.fogLift);
          else if (o.frame.startsWith('fx_light')) expect(o.alpha).toBeGreaterThanOrEqual(SCENE.lampLow - 1e-6); // (a boss dims the lamps)
          else if (fx) expect(o.alpha, o.frame).toBe(/^fx_glow_(teal|gold)/.test(o.frame) ? FX.pickup.glow : 1);
          if (!isFx(o) || o.type !== 'Graphics') continue;
          expect(o.alpha).toBe(1);
          const fills = o.cmds.filter((c) => c[0] === 'fillStyle');
          if (Math.abs(o.depth - FX_DEPTH.edge) < 1e-9) for (const c of fills) expect([c[1], Number(c[2]) <= FX.edge.nearMiss]).toEqual([FX_COL.bg0, true]);
          else if (isRim(o)) for (const c of fills) expect([[RIM.violet, RIM.red].includes(c[1] as never), Number(c[2]) <= RIM.alpha]).toEqual([true, true]);
          else
            for (const c of fills) {
              // (no expect per fill: there are many. The magic shield is translucent by design)
              if (c[2] !== 1 && o.depth !== FX_DEPTH.shield) wrong.add(`alpha ${String(c[2])} at depth ${o.depth}`);
              if (c[1] === FX_COL.violet || c[1] === FX_COL.violetDark) wrong.add('a signal colour without a threat');
            }
        }
      });
    expect([...wrong]).toEqual([]);
  });

  it('teal belongs to the Slow Time pickup only', async () => {
    let teal = 0;
    await play(day('2026-11-04', { hero: 'wisp' }), 1500, (s) => {
      const st = s.sim.state;
      const uses = s.drawList().some((o) => o.frame.startsWith('fx_glow_teal') || (o.type === 'Graphics' && (isFx(o) || Math.abs(o.depth - 996.9) < 1e-3) && o.cmds.some((c) => c[0] === 'fillStyle' && c[1] === FX_COL.teal)));
      if (!uses) return;
      teal++;
      expect(st.pickup?.kind === 'slow' || st.tick < st.slowUntil).toBe(true);
    });
    expect(teal).toBeGreaterThan(50);
  });
});
