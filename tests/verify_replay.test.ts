/**
 * What becomes of an old replay file (tools/verify/replayFile.ts, `npm run verify:replay`): a file of 0.10.0 still plays, to
 * the point, under the rules it was recorded with (this build's with every feature block off); any other file is refused
 * with a message that says why. Nothing throws, and the board's verifier (`verifyItem`) takes no run but its own version's.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { FEATURES, withFeatures, type Features } from '../src/data/features';
import type { HeroId } from '../src/data/heroes';
import { dailySeed } from '../src/shared/daily';
import { decodeInputLog, encodeInputLog } from '../src/shared/replayCodec';
import { CLIENT_VERSION, tuningFingerprint } from '../src/shared/version';
import { encodeReplay, replayOf, tuningHash } from '../src/sim/replay';
import { Sim } from '../src/sim/sim';
import { verifyItem, type PendingItem } from '../tools/verify/core';
import { judgeReplay, rulesOfFingerprint } from '../tools/verify/replayFile';
import { ALL_DARK, DARK } from './pins';
import { SkilledBot } from './skilled';

const DATE = '2026-11-05';
/** A Hard run of the day by the skilled bot, as the submission its client would have sent. */
function submission(hero: HeroId, features: Features, version: string): PendingItem {
  const sim = new Sim(dailySeed(DATE), 'hard', { hero, features });
  const bot = new SkilledBot(3);
  while (sim.state.alive) sim.step(sim.state.tick < 60 * 90 ? bot.input(sim) : { cursor: false, mx: 0, my: 0, buttons: 0 });
  return {
    id: '1-2', date: DATE, seed: dailySeed(DATE), difficulty: 'hard', durationTicks: sim.state.tick, score: sim.score, hero,
    tuningFingerprint: tuningHash(features), clientVersion: version, replay: encodeInputLog(sim.log, hero, features),
  };
}
const judge = (o: unknown) => judgeReplay(JSON.stringify(o));
const OLD = submission('knight', DARK, ALL_DARK.version);
const NEW = submission('mage', FEATURES, CLIENT_VERSION);

describe('a replay file of 0.10.0', () => {
  it('a submission plays to its exact end and score, and the message says which rules it was', () => {
    expect(OLD.tuningFingerprint).toBe(ALL_DARK.fingerprint);
    const r = judge(OLD);
    expect(r).toEqual({ ok: true, message: `verified: knight, score ${OLD.score}, ${OLD.durationTicks} ticks, under the rules of 0.10.0 (the board of ${CLIENT_VERSION} does not take it: outdated)` });
    expect(judge({ ...OLD, score: OLD.score + 10 })).toMatchObject({ ok: false, message: expect.stringContaining('score_mismatch') as string });
    expect(judge({ ...OLD, durationTicks: OLD.durationTicks - 1 })).toMatchObject({ ok: false, message: expect.stringContaining('length_mismatch') as string });
  });

  it('the verifier of the board still calls it outdated, whatever it claims', () => {
    expect(verifyItem(OLD)).toEqual({ status: 'rejected', reason: 'outdated' });
    expect(verifyItem({ ...OLD, clientVersion: CLIENT_VERSION })).toEqual({ status: 'rejected', reason: 'outdated' });
    expect(verifyItem({ ...OLD, tuningFingerprint: tuningFingerprint() })).toEqual({ status: 'rejected', reason: 'outdated' });
    expect(verifyItem({ ...OLD, tuningFingerprint: tuningFingerprint(), clientVersion: CLIENT_VERSION }).status).toBe('rejected'); // both forged: other rules, another run
    expect(verifyItem(NEW)).toEqual({ status: 'verified' });
  });

  it('every run of its golden corpus plays as a replay file (JSON) too', () => {
    const G = JSON.parse(readFileSync(join(__dirname, 'fixtures', 'golden_corpus_0_10_0.json'), 'utf8')) as { runs: { hero: HeroId; seed: number; score: number; ticks: number; log: string }[] };
    expect(G.runs.length).toBe(20);
    for (const r of G.runs) {
      const frames = decodeInputLog(r.log, r.ticks + 1, true, DARK)!.frames;
      const v = judge(encodeReplay(r.seed, 'hard', r.hero, frames, { input: ['mouse'] }, DARK));
      expect(v, `${r.hero} ${r.seed}`).toEqual({ ok: true, message: `played: ${r.hero}, hard, score ${r.score}, ${r.ticks} ticks, died, under the rules of 0.10.0 (the board of ${CLIENT_VERSION} does not take it: outdated)` });
    }
  });

  it('it knows the heroes and the rules of 0.10.0 only: a Mage in it is a broken file, not a crash', () => {
    const b = Array.from(atob(OLD.replay), (c) => c.charCodeAt(0));
    b[2] = 2; // the hero byte of the Mage
    expect(judge({ ...OLD, hero: 'mage', replay: btoa(String.fromCharCode(...b)) })).toMatchObject({ ok: false, message: expect.stringContaining('invalid_input') as string });
  });
});

describe('any other file', () => {
  it('of this version: verified, with no word of old rules', () => {
    expect(judge(NEW)).toEqual({ ok: true, message: `verified: mage, score ${NEW.score}, ${NEW.durationTicks} ticks` });
    const sim = new Sim(5, 'easy', { hero: 'monk' });
    for (let i = 0; i < 300; i++) sim.step({ cursor: false, mx: 0, my: 0, buttons: 0 });
    expect(judge(replayOf(sim))).toEqual({ ok: true, message: `played: monk, easy, score ${sim.score}, ${sim.state.tick} ticks, ${sim.state.alive ? 'alive at its end' : 'died'}` });
  });

  it('of rules this build does not have (0.9.0, a variant, a later version): refused, and the message names what it can play', () => {
    for (const [fingerprint, version] of [['0a1b2c3d', '0.9.0'], [tuningHash(withFeatures('knot')), CLIENT_VERSION], ['deadbeef', '0.12.0'], ['constructor', '__proto__']] as const) {
      const r = judge({ ...OLD, tuningFingerprint: fingerprint, clientVersion: version });
      expect(r.ok).toBe(false);
      expect(r.message).toBe(`rejected (outdated): recorded with version ${version}, rules ${fingerprint}; this build can play ${CLIENT_VERSION} (${tuningFingerprint()}) and 0.10.0 (${ALL_DARK.fingerprint}). Check out the version it was recorded with to play it`);
      expect(rulesOfFingerprint(fingerprint)).toBeNull();
    }
    // the rules of one version under the name of another: refused too
    expect(judge({ ...OLD, clientVersion: CLIENT_VERSION }).message).toBe(`rejected (outdated): it names version ${CLIENT_VERSION}, but its rules ${ALL_DARK.fingerprint} are those of 0.10.0`);
    expect(judge({ ...NEW, clientVersion: '0.10.0' }).ok).toBe(false);
  });

  it('broken in any way: a message, never an exception, and nothing of it is printed raw', () => {
    const replay = encodeReplay(1, 'hard', 'knight', [], undefined, DARK);
    const files: string[] = ['', '{', 'null', '[]', '7', '"x"', '{}', '[1,2]', JSON.stringify({ runs: [] }), JSON.stringify({ ...OLD, replay: 'not base64!' }), JSON.stringify({ ...OLD, replay: '' }),
      JSON.stringify({ ...OLD, seed: -1 }), JSON.stringify({ ...OLD, durationTicks: 1e12 }), JSON.stringify({ ...OLD, hero: null }), JSON.stringify({ ...replay, runs: [[1, 2]] }), JSON.stringify({ ...replay, runs: [[1e9, 0, 0, 0, 0]] }),
      JSON.stringify({ ...replay, v: 1 }), JSON.stringify({ ...replay, hero: 'ghost' }), JSON.stringify({ ...replay, difficulty: 'toString' }), JSON.stringify({ ...replay, seed: 'x' }), JSON.stringify({ ...replay, tuning: 5 }), JSON.stringify({ ...replay, runs: 'x' }),
      JSON.stringify({ ...OLD, tuningFingerprint: '\u001b[31m\n<b>', clientVersion: '\u0007x' })];
    for (const f of files) {
      const r = judgeReplay(f);
      expect(r.ok, f.slice(0, 80)).toBe(false);
      expect(r.message, f.slice(0, 80)).toMatch(/^rejected \((invalid_input|outdated|length_mismatch)\)[\x20-\x7e]*$/);
    }
  });
});

describe('npm run verify:replay', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ng-replay-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(__dirname, '..');
  const cli = (...args: string[]) => {
    const r = spawnSync(process.execPath, [join(root, 'node_modules', 'vite-node', 'dist', 'cli.mjs'), join(root, 'tools', 'verify', 'replay.ts'), ...args], { cwd: root, encoding: 'utf8' });
    return { code: r.status, text: `${r.stdout}${r.stderr}`.trim() };
  };
  const file = (name: string, text: string): string => {
    writeFileSync(join(dir, name), text);
    return join(dir, name);
  };

  it('exit code 0 and the result, 1 and the reason, 2 for no file; never a stack trace', { timeout: 60_000 }, () => {
    expect(cli(file('old.json', JSON.stringify(OLD)))).toEqual({ code: 0, text: expect.stringMatching(/^verified: knight, .* under the rules of 0\.10\.0 .*ms\)$/) as string });
    expect(cli(file('bad.json', '{"a":'))).toEqual({ code: 1, text: expect.stringMatching(/^rejected \(invalid_input\): this is not a JSON file \(.*ms\)$/) as string });
    expect(cli(join(dir, 'none.json'))).toEqual({ code: 2, text: `cannot read ${join(dir, 'none.json')}: ENOENT` });
  });
});
