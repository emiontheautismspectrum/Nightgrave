/**
 * FX_V2 is DARK: a production run draws exactly what it drew before the stage. The REAL GameScene runs on
 * tests/fake_phaser.ts; every tick its display list (sprite keys and frames, positions, depths, order, alphas, tints, text,
 * Graphics commands) and its object count are hashed and compared with tests/fixtures/look_production.json, which was
 * recorded with the code of `main` before the stage. A change that is MEANT to change the production look records it
 * again: RECORD_LOOK=1 npx vitest run tests/fx_v2_look.test.ts
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { dailySeed } from '../src/daily';
import { fakeBrowser } from './fake_phaser';
import { describeObject, fnv, startScene, type LookRun } from './look_tools';

vi.mock('phaser', async () => ({ default: (await import('./fake_phaser')).Phaser }));
fakeBrowser();

const FILE = join(__dirname, 'fixtures', 'look_production.json');
const CASES: Record<string, LookRun & { ticks: number }> = {
  knight: { seed: dailySeed('2026-11-02'), hero: 'knight', ticks: 1800 },
  wisp: { seed: dailySeed('2026-11-02'), hero: 'wisp', ticks: 1800 },
  // a run that ends by itself: the death, the panel, the tweens after it
  death: { seed: 77, hero: 'knight', idle: true, ticks: 1500 },
  // the production bosses (the Eye on wave 4, the Lich on wave 8), no flags
  eye: { seed: dailySeed('2026-11-03'), hero: 'wisp', startWave: 3, ticks: 1900 },
  lich: { seed: 9, hero: 'knight', startWave: 7, ticks: 1200 },
  // the settings the new effects will listen to
  low: { seed: dailySeed('2026-11-02'), hero: 'knight', ticks: 900, settings: { effects: 'low' } },
  reduced: { seed: dailySeed('2026-11-02'), hero: 'wisp', ticks: 900, settings: { reducedFlashes: true, shake: false } },
};

async function look(c: LookRun & { ticks: number }): Promise<object> {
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

const record = process.env.RECORD_LOOK === '1';
const golden = existsSync(FILE) ? (JSON.parse(readFileSync(FILE, 'utf8')) as Record<string, object>) : {};
for (const [name, c] of Object.entries(CASES))
  it(`production look: ${name}`, async () => {
    const got = await look(c);
    if (record) {
      golden[name] = got;
      writeFileSync(FILE, `${JSON.stringify(golden, null, 1)}\n`);
    }
    expect(got).toEqual(golden[name]);
  });
