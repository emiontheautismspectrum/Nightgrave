// Stage U5c, the author's five corrections of the effects v2 preview: no red on boss waves, smaller glows, no ring on a
// rune, the Wisp's dash as in production, smaller combat effects. The real GameScene runs on tests/fake_phaser.ts.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import atlas from '../assets/atlas/nightgrave.json';
import { withFeatures } from '../src/data/features';
import type { HeroId } from '../src/data/heroes';
import { dailySeed } from '../src/daily';
import type { ForceAttack } from '../src/sim/boss';
import type { SkinId } from '../src/render/heroViews';
import type { BossKind, SimEvent, SimState } from '../src/sim/state';
import { fakeBrowser, type FakeObject } from './fake_phaser';
import { startScene, type LookRun, type Scene } from './look_tools';
import { decode } from './png';

vi.mock('phaser', async () => ({ default: (await import('./fake_phaser')).Phaser }));
beforeAll(() => fakeBrowser());

const flagged = withFeatures('bosses', 'bossOrder', 'bossMotion', 'bossMoves');
const FRAMES = atlas.frames as unknown as Record<string, { frame: { x: number; y: number; w: number; h: number } }>;
const sheet = decode('assets/atlas/nightgrave.png');

/** The colours of an atlas frame. */
const cache = new Map<string, number[]>();
function colours(name: string): number[] {
  let c = cache.get(name);
  if (c) return c;
  const { x, y, w, h } = FRAMES[name]!.frame;
  const seen = new Set<number>();
  for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) if (sheet.px[(j * sheet.w + i) * 4 + 3]) seen.add(sheet.px.readUIntBE((j * sheet.w + i) * 4, 3));
  cache.set(name, (c = [...seen]));
  return c;
}

/** The effects layer's own objects: everything between the floor and the telegraphs, its fx_ sprites, the pickup's cues. */
const layer = (s: Scene): FakeObject[] => s.drawList().filter((o) => o.frame.startsWith('fx_') || (o.type === 'Graphics' && ((o.depth >= 2 && o.depth < 3) || Math.abs(o.depth - 996.9) < 1e-3)));

/** Red, crimson, blood or ember red: hue from 330 to 25 degrees and not a grey or a dark brown. */
function reddish(c: number): boolean {
  const [r, g, b] = [c >> 16, (c >> 8) & 255, c & 255];
  const [hi, lo] = [Math.max(r, g, b), Math.min(r, g, b)];
  if (r !== hi || (hi - lo) / Math.max(1, hi) < 0.4) return false;
  const hue = (60 * (g - b)) / (hi - lo);
  return hue <= 25 && hue >= -30;
}

describe("4. the Wisp's dash is the one of production", () => {
  /** What the layer adds to the dashes of one run: ticks with an afterimage, ticks with the pale streak. */
  async function dashes(hero: HeroId, extra: Partial<LookRun> & { skin?: SkinId } = {}): Promise<{ n: number; ghosts: number; streak: number }> {
    const { skin, ...r } = extra;
    const run = await startScene({ seed: dailySeed('2026-11-02'), hero, ...r, preview: { features: withFeatures(), fx: true, ...(skin ? { skin } : {}) } });
    const out = { n: 0, ghosts: 0, streak: 0 };
    let last = -100;
    for (let i = 0; i < 2400 && run.scene.sim.state.alive; i++) {
      const st = run.tick();
      if (st.events.some((e) => e.type === 'dash_start')) [out.n, last] = [out.n + 1, st.tick];
      if (st.tick - last > 40) continue;
      const L = layer(run.scene);
      if (L.some((o) => o.frame.startsWith('fx_ghost'))) out.ghosts++;
      if (!st.events.some((e) => e.type === 'guard_break') && L.some((o) => o.type === 'Graphics' && o.cmds.some((c) => c[0] === 'fillStyle' && c[1] === 0xd9d2c0))) out.streak++;
    }
    return out;
  }

  const CASES: [string, HeroId, Partial<LookRun> & { skin?: SkinId }][] = [
    ['the Wisp', 'wisp', {}], ['the Wisp, reduced flashes', 'wisp', { settings: { reducedFlashes: true } }], ['the Wisp, effects low', 'wisp', { settings: { effects: 'low' } }],
    ['the Wisp drawn as the Mage (?skin=mage)', 'wisp', { skin: 'mage' }], ['the Knight drawn as the Wisp (?skin=wisp)', 'knight', { skin: 'wisp' }],
  ];
  for (const [name, hero, extra] of CASES)
    it(`${name}: no afterimage and no streak`, async () => {
      const d = await dashes(hero, extra);
      expect(d.n).toBeGreaterThan(0);
      expect([d.ghosts, d.streak]).toEqual([0, 0]);
    });

  it('the Knight keeps his afterimages and his streak', async () => {
    const d = await dashes('knight');
    expect(d.ghosts).toBeGreaterThan(20);
    expect(d.streak).toBeGreaterThan(10);
  });

  it('the cut-out sprites of the Wisp are gone from the atlas', () => {
    expect(Object.keys(FRAMES).filter((n) => n.startsWith('fx_ghost_')).map((n) => n.replace(/_\d+$/, ''))).toEqual(['fx_ghost_knight', 'fx_ghost_knight']);
  });
});
