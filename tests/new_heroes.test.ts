/**
 * FEATURES.newHeroes (stage H3, docs/FEATURES.md "New heroes"; live since 0.11.0): the Mage and the Monk. With the block
 * off (the rules of 0.10.0) the sim, the fingerprint and the replay codec do not know them; with it on all four heroes
 * play, record and replay; in the live game the verifier, the saved data, the board and the menus know all four. (Their
 * rules: tests/new_heroes_sim.test.ts.)
 */
import { describe, expect, it, vi } from 'vitest';
import { FEATURES, flagOn, withFeatures, type Features } from '../src/data/features';
import { heroDef, heroIds, HERO_IDS, HERO_RULES, HEROES, isHeroId, type HeroId } from '../src/data/heroes';
import { TUNING } from '../src/data/tuning';
import { parseBoard } from '../src/net/api';
import { dailySeed } from '../src/shared/daily';
import { maxPossibleScore } from '../src/shared/maxScore';
import { countTicks, decodeInputLog, encodeInputLog, logHero } from '../src/shared/replayCodec';
import { CLIENT_VERSION, tuningFingerprint } from '../src/shared/version';
import type { InputFrame } from '../src/sim/input';
import { makeParams } from '../src/sim/params';
import { decodeReplay, encodeReplay, playReplay, replayOf, tuningHash } from '../src/sim/replay';
import { Sim } from '../src/sim/sim';
import { defaultSave, HEROES as SAVED_HEROES, loadSave, recordRun, validateSave, validEntry, writeSave, type KV } from '../src/storage';
import { verifyItem, type PendingItem } from '../tools/verify/core';
import { parseDevHero, parseDevPreview } from '../src/web/devPreview';
import { ALL_DARK, DARK, RELEASE } from './pins';
import { SkilledBot } from './skilled';
import { mulberryInputs } from './scripted';

const NEW = withFeatures('newHeroes');
const FRESH = ['mage', 'monk'] as const;
const DATE = '2026-11-06';
/** The rules of 0.10.0, whose `newHeroes` block throws on any read but `enabled`. */
const SEALED: Features = {
  ...DARK,
  newHeroes: new Proxy(DARK.newHeroes, {
    get(_t, prop) {
      if (prop === 'enabled') return false;
      throw new Error(`the disabled newHeroes block was read (${String(prop)})`);
    },
    ownKeys() {
      throw new Error('the disabled newHeroes block was enumerated');
    },
  }),
};

/** A whole Hard run of the daily seed by the skilled bot, until the hero dies. */
function deadRun(hero: HeroId, features: Features): Sim {
  const sim = new Sim(dailySeed(DATE), 'hard', { hero, features });
  const bot = new SkilledBot(3);
  while (sim.state.alive && sim.state.tick < 60 * 60) sim.step(bot.input(sim));
  while (sim.state.alive) sim.step({ cursor: false, mx: 0, my: 0, buttons: 0 });
  return sim;
}
const item = (sim: Sim, over: Partial<PendingItem> = {}): PendingItem => ({
  id: '1-1', date: DATE, seed: dailySeed(DATE), difficulty: 'hard', durationTicks: sim.log.length, score: sim.score, hero: sim.state.heroId,
  tuningFingerprint: tuningFingerprint(), clientVersion: CLIENT_VERSION, replay: encodeInputLog(sim.log, sim.state.heroId as HeroId, sim.features), ...over,
});

describe('with the block off (the rules of 0.10.0) the new heroes do not exist', () => {
  it('HERO_IDS is append only (the index is the replay byte); the old rules know the Knight and the Wisp only', () => {
    expect(HERO_IDS).toEqual(['knight', 'wisp', 'mage', 'monk']);
    expect(DARK.newHeroes.enabled).toBe(false);
    expect(heroIds(DARK)).toEqual(['knight', 'wisp']);
    expect(heroIds(SEALED)).toEqual(['knight', 'wisp']);
    expect(Object.keys(HEROES)).toEqual(['knight', 'wisp']);
    for (const id of FRESH) {
      expect(isHeroId(id, DARK), id).toBe(false);
      expect(() => heroDef(id, DARK), id).toThrow(/not enabled/);
      expect(() => makeParams('hard', id, DARK), id).toThrow(/not enabled/);
      expect(() => new Sim(1, 'hard', { hero: id, features: DARK }), id).toThrow(/not enabled/);
    }
  });

  it('PINNED: the fingerprint is that of 0.10.0, and the numbers of the disabled block are not in it', () => {
    expect(tuningHash(DARK)).toBe(ALL_DARK.fingerprint);
    expect(tuningHash(SEALED)).toBe(ALL_DARK.fingerprint);
    const edited: Features = { ...DARK, newHeroes: { ...DARK.newHeroes, mage: { ...DARK.newHeroes.mage, dashDistance: 1 } } };
    expect(tuningHash(edited)).toBe(ALL_DARK.fingerprint);
  });

  it('the disabled block is never read: a run of each older hero, its replay and the score bound', () => {
    for (const hero of heroIds(DARK)) {
      const frames = mulberryInputs(21, 60 * 30);
      const a = new Sim(4242, 'hard', { hero, features: SEALED, startWave: 3 });
      const b = new Sim(4242, 'hard', { hero, features: DARK, startWave: 3 });
      for (const f of frames) (a.step(f), b.step(f));
      expect(JSON.stringify(a.state)).toBe(JSON.stringify(b.state));
      expect('ward' in a.state).toBe(false);
      const r = encodeReplay(4242, 'hard', hero, frames.slice(0, 600), undefined, SEALED);
      expect(playReplay(r, { features: SEALED }).score).toBe(playReplay(r, { features: DARK }).score);
      expect(decodeInputLog(encodeInputLog(frames, hero, SEALED), undefined, false, SEALED)?.hero).toBe(hero);
    }
    for (const t of [1, 600, 3600, 36000]) expect(maxPossibleScore(t, SEALED)).toBe(maxPossibleScore(t, DARK));
  });

  it('a mage or monk log is not a replay there: every reader of the codec refuses it, and it cannot be written', () => {
    const frames: InputFrame[] = mulberryInputs(5, 300);
    FRESH.forEach((hero, i) => {
      const log = encodeInputLog(frames, hero, NEW);
      expect(atob(log).charCodeAt(2)).toBe(2 + i);
      expect([logHero(log, DARK), decodeInputLog(log, undefined, false, DARK), countTicks(log, undefined, DARK)]).toEqual([null, null, null]);
      expect(() => encodeInputLog(frames, hero, DARK)).toThrow(/unknown hero/);
      expect(() => encodeReplay(1, 'hard', hero, frames, undefined, DARK)).toThrow(/unknown hero/);
      // a JSON replay that claims the old fingerprint
      expect(() => decodeReplay({ ...encodeReplay(1, 'hard', 'knight', frames, undefined, DARK), hero }, DARK)).toThrow(/unknown hero/);
    });
  });
});

describe('the live game has four heroes', () => {
  it('everything that reads the build\'s heroes knows all four; the fingerprint covers the new two', () => {
    expect(FEATURES.newHeroes.enabled).toBe(true);
    expect(heroIds()).toEqual(HERO_IDS);
    expect(tuningHash()).toBe(RELEASE.fingerprint);
    for (const id of HERO_IDS) {
      expect(isHeroId(id), id).toBe(true);
      expect(heroDef(id).id, id).toBe(id);
      expect(new Sim(1, 'hard', { hero: id }).state.heroId, id).toBe(id);
    }
    for (const id of FRESH) {
      const edited: Features = { ...FEATURES, newHeroes: { ...FEATURES.newHeroes, [id]: { ...FEATURES.newHeroes[id], dashDistance: 1 } } };
      expect(tuningHash(edited), id).not.toBe(RELEASE.fingerprint);
    }
  });

  it('the verifier verifies a mage and a monk run; it rejects one played under other rules, under another name, or of an old page', () => {
    for (const hero of FRESH) {
      const run = deadRun(hero, FEATURES);
      expect(run.log.length).toBeGreaterThan(120);
      expect(verifyItem(item(run)), hero).toEqual({ status: 'verified' });
      expect(verifyItem(item(run, { hero: 'knight' })), hero).toEqual({ status: 'rejected', reason: 'invalid_input' });
      expect(verifyItem(item(run, { score: run.score + 10 })).status, hero).toBe('rejected');
      expect(verifyItem(item(run, { tuningFingerprint: ALL_DARK.fingerprint, clientVersion: ALL_DARK.version })), hero).toEqual({ status: 'rejected', reason: 'outdated' });
      expect(verifyItem(item(run, { tuningFingerprint: tuningHash(NEW) })), hero).toEqual({ status: 'rejected', reason: 'outdated' });
    }
  });

  it('the saved data and the board know them; an unknown hero still falls back and his entries are dropped', () => {
    expect(SAVED_HEROES).toEqual(HERO_IDS);
    const store = new Map<string, string>();
    const kv: KV = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v) };
    const board = (hero: string) => {
      const row = { rank: 1, name: 'Bob', score: 5, hero, durationTicks: 100 };
      return parseBoard({ date: DATE, serverNow: `${DATE}T00:00:00Z`, top: [row, { ...row, rank: 2, hero: 'knight' }], champion: null })?.top.map((r) => r.hero);
    };
    for (const hero of FRESH) {
      const e = { score: 100, hero, date: DATE, secs: 10 };
      expect(validEntry(e), hero).toEqual(e);
      const s = validateSave({ v: 1, hero, best: { hard: [e, { ...e, hero: 'wisp' }] }, daily: [{ date: DATE, entry: e }] });
      expect([s.hero, s.best.hard.map((x) => x.hero), s.daily.map((d) => d.entry.hero)]).toEqual([hero, [hero, 'wisp'], [hero]]);
      const live = { ...defaultSave(), hero };
      expect(recordRun(live, 'hard', e, DATE).newRecord).toBe(true);
      expect(writeSave(live, kv)).toBe(true);
      expect(loadSave(kv).hero).toBe(hero);
      expect(board(hero)).toEqual([hero, 'knight']);
    }
    const ghost = { score: 100, hero: 'ghost', date: DATE, secs: 10 };
    expect(validEntry(ghost)).toBeNull();
    const s = validateSave({ v: 1, hero: 'ghost', best: { hard: [ghost, { ...ghost, hero: 'monk' }] }, daily: [{ date: DATE, entry: ghost }] });
    expect([s.hero, s.best.hard.map((x) => x.hero), s.daily]).toEqual(['knight', ['monk'], []]);
    expect(board('ghost')).toEqual(['knight']);
  });
});

describe('the block alone (bots, tests, the dev preview)', () => {
  it('withFeatures("newHeroes") knows all four, in replay-byte order, and changes no older hero', () => {
    expect(flagOn(NEW, 'newHeroes')).toBe(true);
    expect(heroIds(NEW)).toEqual(HERO_IDS);
    for (const id of HERO_IDS) expect(isHeroId(id, NEW), id).toBe(true);
    for (const bad of ['classic', 'toString', '__proto__', '', 7, null, undefined]) expect(isHeroId(bad, NEW), String(bad)).toBe(false);
    for (const id of heroIds(DARK)) {
      expect(heroDef(id, NEW)).toBe(heroDef(id, DARK));
      expect(makeParams('hard', id, NEW)).toEqual(makeParams('hard', id, DARK));
    }
    expect(Object.isFrozen(NEW.newHeroes.mage.parry) && Object.isFrozen(FEATURES.newHeroes.monk.ability)).toBe(true);
    // `enabled` must be exactly true
    expect(heroIds({ ...FEATURES, newHeroes: { ...FEATURES.newHeroes, enabled: 1 as unknown as boolean } })).toEqual(['knight', 'wisp']);
  });

  it('their definitions: the shapes the author decided, sane numbers, two stat lines of at most 19 characters', () => {
    const { knight, wisp } = HEROES;
    const { mage, monk } = NEW.newHeroes;
    for (const [id, h] of [['mage', mage], ['monk', monk]] as const) {
      expect([h.id, h.name, h.lines.length]).toEqual([id, id.toUpperCase(), 2]);
      for (const l of h.lines) expect(l.length, l).toBeLessThanOrEqual(19);
      expect(h.parry.radius).toBeGreaterThan(HERO_RULES.overlapPx);
      expect(h.dashDistance).toBeGreaterThan(0);
    }
    // the Mage: a full ring a little smaller than the Wisp's; a blink shorter than the Knight's dash, back sooner; a ward
    expect(mage.parry.arcDegrees).toBe(360);
    expect(mage.parry.radius).toBeLessThan(wisp.parry.radius);
    expect(mage.parry.radius).toBeGreaterThanOrEqual(wisp.parry.radius - 4);
    expect(mage.blink).toBe(true);
    expect(mage.dashDistance).toBeLessThan(knight.dashDistance);
    expect(mage.dashCooldownSeconds).toBeLessThan(TUNING.dash.cooldownSeconds);
    expect(mage.ability.kind).toBe('ward');
    if (mage.ability.kind === 'ward') expect(Math.abs(mage.ability.seconds - 2)).toBeLessThanOrEqual(0.5);
    // the Monk: a cone of about 90 degrees that reaches farther than the Knight's shield; a normal dash; nothing else
    expect(Math.abs(monk.parry.arcDegrees - 90)).toBeLessThanOrEqual(10);
    expect(monk.parry.radius).toBeGreaterThan(knight.parry.radius);
    expect([monk.blink, monk.dashDistance, monk.dashCooldownSeconds, monk.ability]).toEqual([undefined, knight.dashDistance, undefined, { kind: 'none' }]);
  });

  it('the fingerprint of the variant covers their numbers', () => {
    const v = tuningHash(NEW);
    expect([ALL_DARK.fingerprint, RELEASE.fingerprint]).not.toContain(v);
    for (const edit of [{ mage: { ...NEW.newHeroes.mage, dashDistance: 1 } }, { monk: { ...NEW.newHeroes.monk, parry: { ...NEW.newHeroes.monk.parry, radius: 1 } } }])
      expect(tuningHash({ ...NEW, newHeroes: { ...NEW.newHeroes, ...edit } })).not.toBe(v);
  });

  it('replay round trip for all four heroes: JSON and binary, the same final state; production refuses each', () => {
    HERO_IDS.forEach((hero, i) => {
      const run = deadRun(hero, NEW);
      const json = JSON.parse(JSON.stringify(replayOf(run))) as { tuning: string };
      expect(json.tuning).toBe(tuningHash(NEW));
      const again = playReplay(json, { features: NEW });
      expect(JSON.stringify(again.state), hero).toBe(JSON.stringify(run.state));
      expect(again.score).toBe(run.score);
      expect(() => decodeReplay(json), hero).toThrow(/different tuning/);
      const log = encodeInputLog(run.log, hero, NEW);
      expect([atob(log).charCodeAt(2), logHero(log, NEW), countTicks(log, undefined, NEW)]).toEqual([i, hero, run.log.length]);
      const back = decodeInputLog(log, undefined, true, NEW)!;
      expect(back.hero).toBe(hero);
      const third = new Sim(run.state.seed, 'hard', { hero: back.hero, features: NEW });
      for (const f of back.frames) third.step(f);
      expect(third.score, hero).toBe(run.score);
      expect(third.state.deathTick).toBe(run.state.deathTick);
    });
  });

  it('a log of 0.10.0 (byte 0 or 1) reads the same with the block off, alone and in the live game', () => {
    const frames = JSON.parse(JSON.stringify(mulberryInputs(9, 200))) as InputFrame[]; // (-0 reads as 0, as in the log)
    for (const hero of heroIds(DARK))
      for (const f of [DARK, NEW, FEATURES]) expect(decodeInputLog(encodeInputLog(frames, hero, DARK), undefined, true, f)).toEqual({ hero, frames });
    const b = Uint8Array.from(atob(encodeInputLog(frames, 'knight')), (c) => c.charCodeAt(0));
    b[2] = HERO_IDS.length;
    expect(decodeInputLog(btoa(String.fromCharCode(...b)), undefined, false, NEW)).toBeNull(); // no fifth hero
  });

  it('the dev preview: ?flags=newHeroes', () => {
    expect(parseDevPreview(new URLSearchParams('flags=dark,newHeroes&hero=mage'))?.features.newHeroes.enabled).toBe(true);
    expect(heroIds(parseDevPreview(new URLSearchParams('flags=knot'))!.features)).toEqual(HERO_IDS); // on top of production
    expect(heroIds(parseDevPreview(new URLSearchParams('flags=dark,knot,bosses'))!.features)).toEqual(['knight', 'wisp']);
  });

  it('?hero= takes a hero of the build under the flags of the URL, and nothing else', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const hero = (q: string): HeroId | null => {
      const u = new URLSearchParams(q);
      return parseDevHero(u, parseDevPreview(u)?.features);
    };
    expect(['hero=mage', 'hero=monk', 'flags=dark,newHeroes&hero=mage', 'flags=dark&hero=wisp', 'hero=wisp', 'hero=knight', 'flags=newHeroes', ''].map(hero)).toEqual(['mage', 'monk', 'mage', 'wisp', 'wisp', 'knight', null, null]);
    expect(warn).not.toHaveBeenCalled();
    expect(['flags=dark&hero=mage', 'flags=dark,knot&hero=monk', 'hero=classic', 'hero=', 'hero=__proto__'].map(hero)).toEqual([null, null, null, null, null]);
    expect(warn).toHaveBeenCalledTimes(5);
    warn.mockRestore();
  });
});
