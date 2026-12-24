/**
 * GOLDEN CORPUS: recorded Hard runs of the skilled bot (tools/bot/golden_record.ts, at the commit named in the fixture).
 * Each input log is decoded and re-simulated, and the score, the length in ticks and the death tick must match EXACTLY.
 *
 * - `golden_corpus.json`: the rules of this build. It must pass unchanged before and after every change that is not meant
 *   to change the rules (every "dark" merge: docs/FEATURES.md); it is re-recorded only by a release that changes them.
 * - `golden_corpus_0_10_0.json`: the 20 runs that pinned 0.10.0, as they were recorded at d9831fd and NEVER recorded
 *   again. With every block off (`withFeatures()`) this build still plays them to the point: an old replay file is not
 *   lost, `npm run verify:replay` plays it under these rules (tools/verify/replay.ts).
 */
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FEATURES, type Features } from '../src/data/features';
import { decodeInputLog, encodeInputLog } from '../src/shared/replayCodec';
import { CLIENT_VERSION, tuningFingerprint } from '../src/shared/version';
import { tuningHash } from '../src/sim/replay';
import { Sim } from '../src/sim/sim';
import { ALL_DARK, DARK } from './pins';

interface GoldenRun { hero: string; seed: number; botSeed: number; score: number; ticks: number; deathTick: number; bossReached: boolean; bossesDefeated: number; log: string }
interface Golden { recordedAt: string; tuning: string; clientVersion: string; difficulty: string; runs: GoldenRun[] }

const fixture = (name: string): string => join(__dirname, 'fixtures', name);
const load = (name: string): Golden => JSON.parse(readFileSync(fixture(name), 'utf8')) as Golden;
const LIVE = load('golden_corpus.json');
const OLD = load('golden_corpus_0_10_0.json');

/** Decodes a run's log and plays it to its last frame. */
function replayed(r: GoldenRun, features: Features): { result: object; again: string; bossMet: Record<string, number> } {
  const log = decodeInputLog(r.log, r.ticks + 1, true, features);
  expect(log).not.toBeNull();
  expect(log!.hero).toBe(r.hero);
  expect(log!.frames.length).toBe(r.ticks);
  const sim = new Sim(r.seed, 'hard', { hero: log!.hero, features });
  let bossReached = false;
  for (const f of log!.frames) {
    expect(sim.state.alive).toBe(true); // never a frame after the death
    sim.step(f);
    if (sim.state.boss) bossReached = true;
  }
  return {
    result: { score: sim.score, ticks: sim.state.tick, deathTick: sim.state.deathTick, alive: sim.state.alive, bossReached, bossesDefeated: sim.state.bossesDefeated },
    again: encodeInputLog(sim.log, log!.hero),
    bossMet: sim.state.bossMet,
  };
}
const expected = (r: GoldenRun): object => ({ score: r.score, ticks: r.ticks, deathTick: r.deathTick, alive: false, bossReached: r.bossReached, bossesDefeated: r.bossesDefeated });

for (const [name, G, features] of [['this build', LIVE, FEATURES], ['0.10.0, every block off', OLD, DARK]] as const)
  describe(`golden corpus: ${name}`, () => {
    for (const r of G.runs)
      it(`${r.hero} seed ${r.seed}: score ${r.score}, ${r.ticks} ticks, death at ${r.deathTick}`, () => {
        const { result, again } = replayed(r, features);
        expect(result).toEqual(expected(r));
        expect(again).toBe(r.log); // the codec round-trips byte for byte
      });
  });

describe('golden corpus: the fixtures', () => {
  it('this build: 10 Hard runs each of the Knight and the Wisp, 4 each of the Mage and the Monk, varied lengths, under 500 KB', () => {
    expect(LIVE.recordedAt).toMatch(/^[0-9a-f]{40}$/);
    expect(LIVE.difficulty).toBe('hard');
    const count = (hero: string): number => LIVE.runs.filter((r) => r.hero === hero).length;
    expect({ knight: count('knight'), wisp: count('wisp'), mage: count('mage'), monk: count('monk') }).toEqual({ knight: 10, wisp: 10, mage: 4, monk: 4 });
    expect(LIVE.runs.length).toBe(28);
    expect(LIVE.runs.filter((r) => r.bossReached).length).toBeGreaterThanOrEqual(8);
    expect(LIVE.runs.filter((r) => r.bossesDefeated > 0).length).toBeGreaterThanOrEqual(3);
    const ticks = LIVE.runs.map((r) => r.ticks);
    expect(Math.min(...ticks)).toBeLessThan(60 * 15);
    expect(Math.max(...ticks)).toBeGreaterThan(60 * 120);
    // (about 16 KB a run: 18 of the 28 reach a boss)
    expect(statSync(fixture('golden_corpus.json')).size).toBeLessThan(500 * 1024);
  });

  it('every boss of this build is met in at least 3 of its runs, so the corpus pins all four of them', () => {
    const met: Record<string, number> = {};
    for (const r of LIVE.runs.filter((x) => x.bossReached))
      for (const [kind, n] of Object.entries(replayed(r, FEATURES).bossMet)) met[kind] = (met[kind] ?? 0) + n;
    expect(Object.keys(met).sort()).toEqual(['eye', 'lich', 'thorn', 'toller']);
    expect(Math.min(...Object.values(met))).toBeGreaterThanOrEqual(3);
  });

  it('the rules they were recorded under: this build has the fingerprint and the version of the first, and all dark those of the second', () => {
    expect(tuningFingerprint()).toBe(LIVE.tuning);
    expect(CLIENT_VERSION).toBe(LIVE.clientVersion);
    expect({ version: OLD.clientVersion, fingerprint: OLD.tuning }).toEqual(ALL_DARK);
    expect(tuningHash(DARK)).toBe(OLD.tuning);
  });

  it('the first 20 runs of this build are the seeds of 0.10.0: same hero, same seed, same bot (the table old -> new in docs/RELEASE_0_11_0.md)', () => {
    const who = (r: GoldenRun): string => `${r.hero} ${r.seed} ${r.botSeed}`;
    expect(LIVE.runs.filter((r) => r.hero === 'knight' || r.hero === 'wisp').map(who)).toEqual(OLD.runs.map(who));
  });
});
