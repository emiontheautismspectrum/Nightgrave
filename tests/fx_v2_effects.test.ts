// The FX_V2 layer on the real GameScene (tests/fake_phaser.ts): what it draws, where, and under which setting.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { FEATURES } from '../src/data/features';
import { dailySeed } from '../src/daily';
import { fakeBrowser, type FakeObject } from './fake_phaser';
import { describeObject, startScene, type LookRun, type Scene } from './look_tools';

vi.mock('phaser', async () => ({ default: (await import('./fake_phaser')).Phaser }));
beforeAll(() => fakeBrowser());

const day = (d: string, extra: Partial<LookRun> = {}): LookRun => ({ seed: dailySeed(d), hero: 'knight', preview: { features: FEATURES, fx: true }, ...extra });
const isFx = (o: FakeObject): boolean => o.depth >= 2 && o.depth < 3;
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
    const lines = async (fx: boolean): Promise<string[]> => {
      const out: string[] = [];
      await play(day('2026-11-02', { preview: { features: FEATURES, fx } }), 700, (s) => {
        if (s.sim.state.tick % 25) return;
        out.push(JSON.stringify(s.sim.state), ...s.drawList().filter((o) => !isFx(o) && o.depth !== 997 && !/^\+|^X\d/.test(o.text)).map(describeObject));
      });
      return out;
    };
    expect(await lines(true)).toEqual(await lines(false));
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
