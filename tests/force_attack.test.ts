/**
 * The dev preview's forced attack (`?attack=`, DirectorOptions.forceAttack; docs/FEATURES.md "Dev preview"): it works
 * for every pattern of every boss, keeps every start rule, costs no PRNG draw, never reaches a replay, and a run
 * without it is tick by tick the run of the build before the option existed (0.10.0: every feature block off).
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { FEATURES, withFeatures } from '../src/data/features';
import type { Difficulty } from '../src/data/tuning';
import type { ForceAttack } from '../src/sim/boss';
import { encodeReplay } from '../src/sim/replay';
import { Sim, type SimOptions } from '../src/sim/sim';
import type { BossKind, BossPattern } from '../src/sim/state';
import { earlierHazardsAlive } from '../src/sim/tollerMoves';
import { BOSS_ATTACKS, parseDevPreview } from '../src/web/devPreview';
import { botInput } from './bot';
import { DARK } from './pins';
import { mulberryInputs } from './scripted';

const ALL = withFeatures('bosses', 'bossOrder', 'bossMotion', 'bossMoves');
const KINDS = Object.keys(BOSS_ATTACKS) as BossKind[];
const EVERY: [BossKind, BossPattern][] = KINDS.flatMap((k) => BOSS_ATTACKS[k].map((a): [BossKind, BossPattern] => [k, a]));

/** SHA-256 over the whole state after EVERY tick of an immortal run (scripted inputs, no bot) through the first boss (wave 3 on). */
function runHash(seed: number, d: Difficulty, hero: 'knight' | 'wisp', options: SimOptions = {}): string {
  const sim = new Sim(seed, d, { hero, startWave: 3, features: DARK, ...options });
  const h = createHash('sha256');
  for (const frame of mulberryInputs(seed, 60 * 45)) {
    sim.state.alive = true;
    sim.step(frame);
    h.update(JSON.stringify(sim.state));
  }
  expect(sim.state.bossesDefeated).toBeGreaterThanOrEqual(1);
  return h.digest('hex').slice(0, 16);
}

/** Recorded at b5d160c (main before the option existed) with the same `runHash`: seed, difficulty, hero, hash. */
const BEFORE: [number, Difficulty, 'knight' | 'wisp', string][] = [
  [101, 'easy', 'knight', 'c679671d5dfb8965'],
  [138, 'easy', 'knight', 'd91ef2d57ea17029'],
  [175, 'easy', 'knight', '9cd9ceef71609bd3'],
  [212, 'easy', 'wisp', '46412f3805e7bddd'],
  [249, 'easy', 'wisp', '15f945cd05886d77'],
  [286, 'easy', 'wisp', 'd867ece044dc3ccc'],
  [323, 'medium', 'knight', 'a29dc868f7fd9ff9'],
  [360, 'medium', 'knight', '9b2d4ab793638336'],
  [397, 'medium', 'knight', 'a2d1bb4c81ef7253'],
  [434, 'medium', 'wisp', '2589137893e1dae2'],
  [471, 'medium', 'wisp', '4c7625de99026641'],
  [508, 'medium', 'wisp', '56835ec4ae3ff2f9'],
  [545, 'hard', 'knight', 'b1b5e4f35a42c798'],
  [582, 'hard', 'knight', '08bfbf1d955d07e9'],
  [619, 'hard', 'knight', '9c487f2dd32f447f'],
  [656, 'hard', 'wisp', 'd3d2c45411009931'],
  [693, 'hard', 'wisp', 'b9df82761a979279'],
  [730, 'hard', 'wisp', 'd33a7b8730e8b1c3'],
];

describe('a run is untouched by the forced-attack option', () => {
  for (const [seed, d, hero, hash] of BEFORE)
    it(`${d} ${hero} seed ${seed}: every tick's state (the PRNG included) is the one of the build before`, () => {
      expect(runHash(seed, d, hero)).toBe(hash);
      expect(runHash(seed, d, hero, { forceAttack: undefined })).toBe(hash);
    });

  it('set, but for another boss or for an attack that is not in the table: still the same run (one draw either way)', () => {
    const [seed, d, hero, hash] = BEFORE[0]!;
    for (const forceAttack of [{ boss: 'lich', pattern: 'fan' }, { boss: 'eye', pattern: 'chains' }] as ForceAttack[]) expect(runHash(seed, d, hero, { forceAttack })).toBe(hash);
  });

  it('a replay never carries it; the verifier and the Worker never name it', () => {
    const f = ALL;
    const sim = new Sim(77, 'hard', { hero: 'wisp', features: f, startWave: 3, firstBoss: 'toller', forceAttack: { boss: 'toller', pattern: 'chains', chain: 'iron' } });
    for (let i = 0; i < 600; i++) sim.step(botInput(sim));
    expect(sim.state.tick).toBeGreaterThan(200);
    expect(JSON.stringify(encodeReplay(77, 'hard', 'wisp', sim.log, undefined, f))).not.toMatch(/force|chains|iron|toller/);
    expect(JSON.stringify(sim.state)).not.toMatch(/force/);
    for (const file of ['tools/verify/core.ts', 'src/sim/replay.ts', 'server/src/index.ts']) expect(readFileSync(file, 'utf8')).not.toMatch(/forceAttack/);
  });
});

/** The attacks of the first fight as launched: pattern, chain variant, and what held at the pick. */
function fight(boss: BossKind, force: ForceAttack | undefined, seed: number, d: Difficulty = 'hard') {
  const sim = new Sim(seed, d, { hero: seed % 2 ? 'knight' : 'wisp', features: ALL, startWave: 3, firstBoss: boss, ...(force ? { forceAttack: force } : {}) });
  const s = sim.state;
  const out: { pattern: BossPattern; chain?: string; last: boolean; clearAtStart: boolean }[] = [];
  let chain = '';
  let clear = true;
  while (s.bossesDefeated === 0 && s.tick < 60 * 120) {
    s.alive = true;
    const idle = !s.boss?.attack;
    const wasClear = !s.boss || !earlierHazardsAlive(s, s.boss);
    sim.step(botInput(sim));
    if (idle && s.boss?.attack) clear = wasClear;
    for (const e of s.events) {
      if (e.type === 'boss_chain') chain = e.kind;
      if (e.type === 'boss_attack') out.push({ pattern: e.pattern, last: e.remaining === 0, clearAtStart: clear, ...(e.pattern === 'chains' ? { chain } : {}) });
    }
  }
  expect(s.bossesDefeated).toBe(1);
  return out;
}

describe('?attack= forces every attack of the first boss', () => {
  const shares: string[] = [];
  afterAll(() => console.log(`forced attacks with a start rule, share of the launches: ${shares.join(', ')}`));
  it.each(EVERY)('%s %s', (boss, pattern) => {
    let forced = 0;
    let total = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const seq = fight(boss, { boss, pattern }, seed);
      expect(seq[0]!.pattern).toBe(pattern); // the first attack always is: the field is clear, the dash ready
      total += seq.length;
      forced += seq.filter((a) => a.pattern === pattern).length;
      if (['peal', 'echo', 'chains'].includes(pattern)) {
        expect(seq.at(-1)!.pattern).not.toBe(pattern); // never the last segment, forced or not
        for (const a of seq) if (a.pattern === pattern) expect(a.clearAtStart).toBe(true); // one thing at a time
      }
    }
    // the rest are the documented fallbacks (a start rule refuses the move: a normal draw)
    const ruled = ['hedge', 'pendulum', 'knell', 'peal', 'echo', 'chains'].includes(pattern);
    if (ruled) {
      shares.push(`${pattern} ${((forced / total) * 100).toFixed(0)}%`);
      expect(forced / total).toBeGreaterThan(0.1);
    } else expect(forced).toBe(total);
  });

  it('chain=iron|break forces the variant; without it both appear; an iron chain still needs the dash', () => {
    for (const chain of ['iron', 'break'] as const)
      for (let seed = 1; seed <= 6; seed++) {
        const kinds = fight('toller', { boss: 'toller', pattern: 'chains', chain }, seed).flatMap((a) => (a.chain ? [a.chain] : []));
        expect(kinds.length).toBeGreaterThanOrEqual(2);
        expect(new Set(kinds)).toEqual(new Set([chain]));
      }
    const both = new Set<string>();
    for (let seed = 1; seed <= 6; seed++) for (const a of fight('toller', { boss: 'toller', pattern: 'chains' }, seed)) if (a.chain) both.add(a.chain);
    expect(both).toEqual(new Set(['iron', 'break']));
  });

  it('only the first boss of the run: the next one draws as usual', () => {
    const sim = new Sim(5, 'hard', { hero: 'knight', features: withFeatures('bossMoves'), startWave: 3, firstBoss: 'eye', forceAttack: { boss: 'eye', pattern: 'spawns' } });
    const seen: Record<number, Set<string>> = {};
    while (sim.state.bossesDefeated < 3 && sim.state.tick < 60 * 400) {
      sim.state.alive = true;
      sim.step(botInput(sim));
      for (const e of sim.state.events) if (e.type === 'boss_attack' && e.kind === 'eye') (seen[sim.state.bossesDefeated] ??= new Set()).add(e.pattern);
    }
    expect(seen[0]).toEqual(new Set(['spawns']));
    expect(seen[2]!.size).toBeGreaterThan(1);
  });
});

describe('the preview parameters ?attack= and &chain=', () => {
  afterEach(() => vi.restoreAllMocks());
  const FLAGS = 'flags=dark,bosses,bossOrder,bossMotion,bossMoves';
  const parse = (q: string) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    warn.mockClear();
    const r = parseDevPreview(new URLSearchParams(q));
    return { r, warned: warn.mock.calls.length };
  };

  it.each(EVERY)('attack alone infers the boss: %s %s', (boss, pattern) => {
    for (const q of [`${FLAGS}&attack=${pattern}`, `${FLAGS}&boss=${boss}&attack=${pattern}`]) {
      const { r, warned } = parse(q);
      expect(r).toEqual({ features: ALL, dark: true, flags: ['bosses', 'bossOrder', 'bossMotion', 'bossMoves'], firstBoss: boss, forceAttack: { boss, pattern } });
      expect(warned).toBe(0);
    }
    // production has every boss and every move: no flag is needed
    expect(parse(`attack=${pattern}`)).toEqual({ r: { features: FEATURES, flags: [], firstBoss: boss, forceAttack: { boss, pattern } }, warned: 0 });
  });

  it('the names are unique across the bosses', () => {
    expect(new Set(EVERY.map(([, a]) => a)).size).toBe(EVERY.length);
  });

  it('chain=iron|break goes with the chains only', () => {
    expect(parse(`${FLAGS}&attack=chains&chain=iron`).r!.forceAttack).toEqual({ boss: 'toller', pattern: 'chains', chain: 'iron' });
    expect(parse(`${FLAGS}&attack=chains&chain=break`).r!.forceAttack).toEqual({ boss: 'toller', pattern: 'chains', chain: 'break' });
    for (const q of ['attack=chains&chain=gold', 'attack=peal&chain=iron', 'chain=iron']) {
      const { r, warned } = parse(`${FLAGS}&${q}`);
      expect(r!.forceAttack && 'chain' in r!.forceAttack, q).toBeFalsy();
      expect(warned, q).toBe(1);
    }
  });

  it('an invalid pair, an unknown attack or a dark one is ignored with a warning', () => {
    const lich = parse(`${FLAGS}&boss=lich&attack=chains`);
    expect(lich.r).toMatchObject({ firstBoss: 'lich' });
    expect(lich.r!.forceAttack).toBeUndefined();
    expect(lich.warned).toBe(1);
    for (const q of ['attack=nonsense', 'attack=', 'attack=__proto__', 'flags=dark&attack=chains', 'flags=dark&attack=toll', 'flags=dark&attack=soulfire', 'flags=dark,toller&attack=echo', 'flags=dark,bossMoves&attack=echo']) {
      const { r, warned } = parse(q);
      expect(r?.forceAttack, q).toBeUndefined();
      expect(r?.firstBoss, q).toBeUndefined();
      expect(warned, q).toBe(1);
    }
    expect(parse('flags=dark&attack=beam').r).toMatchObject({ firstBoss: 'eye', forceAttack: { boss: 'eye', pattern: 'beam' } }); // the old bosses need no flag
    expect(parse(FLAGS)).toMatchObject({ warned: 0 });
  });
});
