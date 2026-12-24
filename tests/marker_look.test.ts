/**
 * The look of PRODUCTION on a phone in portrait, frozen: the REAL GameScene runs on tests/fake_phaser.ts with an iPhone 14
 * screen, and every tick the whole display list (the marker Graphics commands included) is hashed and compared with
 * tests/fixtures/look_production_phone.json (tests/fx_v2_look.test.ts does the same for the full view, which never has a
 * marker). Record again only for a change that is MEANT to change the look:
 *   RECORD_LOOK=1 npx vitest run tests/fx_v2_look.test.ts tests/marker_look.test.ts
 * The old markers of 0.10.0, with FX_V2 off: tests/dark_look.test.ts.
 */
import { describe, expect, it, vi } from 'vitest';
import { dailySeed } from '../src/daily';
import { withFeatures } from '../src/data/features';
import { PORTRAIT } from '../src/data/view';
import type { FollowCam } from '../src/render/camera';
import { edgeMarkers } from '../src/render/edgeMarkers';
import { clusterMarkers, drawMarkers, MARKER_RULES, MarkerMemory } from '../src/render/markerView';
import { portraitGameSize, setScreen } from '../src/web/screen';
import { fakeBrowser } from './fake_phaser';
import { lookFixture, phoneLookOf, startScene, type LookCase, type LookRun } from './look_tools';

vi.mock('phaser', async () => ({ default: (await import('./fake_phaser')).Phaser }));
fakeBrowser();
Object.assign(globalThis.window, { innerWidth: 390, innerHeight: 844, devicePixelRatio: 3 });
setScreen({ cssPerPx: 4 / 3, phone: true, portrait: true, portraitSize: portraitGameSize(390, 844, 3), safe: { t: 0, b: 0, l: 0, r: 0 } });

const flagged = withFeatures('bosses', 'bossOrder', 'bossMotion', 'bossMoves', 'knot', 'briar');
const fight = (date: string, hero: LookCase['hero']): LookCase => ({ seed: dailySeed(date), hero, startWave: 3, ticks: 1200 });
const CASES: Record<string, LookCase> = {
  knight: { seed: dailySeed('2026-11-02'), hero: 'knight', ticks: 1500 },
  wisp: { seed: 11, hero: 'wisp', startWave: 6, ticks: 1200 },
  // (the boss of a run comes from its seed)
  eye: fight('2026-11-03', 'wisp'),
  lich: fight('2026-11-05', 'mage'),
  thorn: fight('2026-11-04', 'knight'),
  toller: fight('2026-11-07', 'monk'),
  reduced: { seed: dailySeed('2026-11-02'), hero: 'knight', ticks: 600, settings: { reducedFlashes: true, effects: 'low' } },
};

/** GameScene: markGfx (D_FOG + 6). */
const MARK_DEPTH = 1006;
const golden = lookFixture('look_production_phone.json', true);
for (const [name, c] of Object.entries(CASES))
  it(`production look on a phone: ${name}`, async () => {
    const got = await phoneLookOf(c, (o) => (o.depth === MARK_DEPTH ? o.cmds.filter((m) => m[0] === 'fillTriangle').length : 0));
    expect(got.marks).toBeGreaterThan(50); // the run really had markers on the screen
    golden.check(name, got);
  });

describe('the clustered markers (FX_V2)', () => {
  /** The marker layer: the only Graphics at its depth. */
  const layer = (scene: Awaited<ReturnType<typeof startScene>>['scene']) => scene.children.list.find((o) => o.type === 'Graphics' && o.depth === MARK_DEPTH)!;
  const run: LookRun = { seed: dailySeed('2026-11-04'), hero: 'knight', startWave: 3, preview: { features: flagged, firstBoss: 'thorn', fx: true, light: false } };

  it('draws the clusters of the same moment, without a disc, and the same picture in every quiet mode', async () => {
    const play = async (settings: Record<string, unknown>) => {
      const { scene, tick } = await startScene({ ...run, settings });
      const out: string[] = [];
      const memory = new MarkerMemory();
      let fewer = 0;
      for (let i = 0; i < 700 && tick().alive; i++) {
        const st = scene.sim.state;
        const cam = (scene as unknown as { follow: FollowCam }).follow.rect();
        const raw = edgeMarkers(st, scene.sim.params, cam, PORTRAIT.horizonTicks);
        const want = clusterMarkers(raw, cam, MARKER_RULES, { hero: st.hero, tick: st.tick, memory });
        const cmds = layer(scene).cmds;
        const pen: (string | number)[][] = [];
        const rec = (k: string) => (...a: number[]) => pen.push([k, ...a]);
        drawMarkers({ fillStyle: rec('fillStyle'), fillTriangle: rec('fillTriangle'), fillRect: rec('fillRect') }, want);
        expect(cmds).toEqual(pen); // exactly these: no disc, the right places, colours and order
        if (want.length < raw.length) fewer++;
        out.push(JSON.stringify(cmds));
      }
      expect(fewer).toBeGreaterThan(50);
      return out;
    };
    const full = await play({});
    // (reduced flashes also moves the camera differently: it is checked by the same assertions, not against `full`)
    expect(await play({ effects: 'low' })).toEqual(full);
    await play({ reducedFlashes: true });
  });

  it('a restart and a death leave no marker behind', async () => {
    const { scene, tick } = await startScene({ ...run, idle: true });
    for (let i = 0; i < 4000 && tick().alive; i++);
    expect(scene.sim.state.alive).toBe(false);
    tick();
    expect(layer(scene).cmds).toEqual([]);
  });
});
