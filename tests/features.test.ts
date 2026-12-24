/**
 * Feature flags (src/data/features.ts, docs/FEATURES.md): which blocks production has on; a disabled block is never read by
 * the sim and is not in the fingerprint; a variant run can never be decoded, replayed or verified as a production run.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ARENA_LAYOUT } from '../src/data/arena';
import { enabledFeaturesText, FEATURE_FLAGS, FEATURES, flagOn, NEW_BOSS_KINDS, productionWith, withFeatures, type FeatureFlag, type FeatureKey, type Features } from '../src/data/features';
import { HERO_RULES, HEROES, TEST_HEROES } from '../src/data/heroes';
import { TUNING } from '../src/data/tuning';
import { CLIENT_VERSION, tuningFingerprint } from '../src/shared/version';
import { makeParams, tollerMoves } from '../src/sim/params';
import { decodeReplay, encodeReplay, playReplay, replayOf, tuningHash } from '../src/sim/replay';
import { Sim } from '../src/sim/sim';
import { ALL_DARK, DARK, RELEASE } from './pins';
import { mulberryInputs } from './scripted';

const KEYS = Object.keys(FEATURES) as FeatureKey[];
/** Every switch: the plain blocks and the rows of the `bosses` group. */
const FLAGS = FEATURE_FLAGS;
const VARIANT = withFeatures('patternPack');
/** The switches 0.11.0 turned on, and the ones it left dark (the author's decision: the hunts wait for a redesign). */
const ON: FeatureFlag[] = ['patternPack', 'thorn', 'toller', 'bossOrder', 'bossMotion', 'bossMoves', 'newHeroes'];
const OFF: FeatureFlag[] = ['knot', 'briar'];

/** The fingerprint exactly as it was computed before the flags existed (src/sim/replay.ts at d9831fd). */
function legacyHash(): string {
  const L = ARENA_LAYOUT;
  const src = JSON.stringify(TUNING) + JSON.stringify([HEROES, TEST_HEROES, HERO_RULES]) + JSON.stringify([L.arena, L.heroSpawn, L.portal, L.portalClearRadius, L.hollows, L.runes, (L as { propAnchors?: unknown }).propAnchors]);
  let h = 0x811c9dc5;
  for (let i = 0; i < src.length; i++) h = Math.imul(h ^ src.charCodeAt(i), 0x01000193) >>> 0;
  return h.toString(16).padStart(8, '0');
}

/** A proxy of a disabled block (or row) that throws on any read except `enabled`. */
function sealed<T extends object>(block: T, name: string): T {
  return new Proxy(block, {
    get(_t, prop) {
      if (prop === 'enabled') return false;
      throw new Error(`disabled block ${name} was read (${String(prop)})`);
    },
    ownKeys() {
      throw new Error(`disabled block ${name} was enumerated`);
    },
  });
}

/** `features` whose DISABLED blocks (and disabled rows of the `bosses` group) throw on any read except `enabled`. */
export function guarded(features: Features): Features {
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(features) as FeatureKey[]) {
    if (k === 'bosses') {
      const rows: Record<string, unknown> = {};
      for (const b of NEW_BOSS_KINDS) rows[b] = features.bosses[b].enabled ? features.bosses[b] : sealed(features.bosses[b], `bosses.${b}`);
      out[k] = rows;
      continue;
    }
    const block = features[k];
    out[k] = block.enabled ? block : sealed(block, k);
  }
  return out as unknown as Features;
}

describe('feature flags: what production has on', () => {
  it('0.11.0: everything but the hunts, exactly true, and the table is frozen', () => {
    expect(KEYS.length).toBeGreaterThan(0);
    expect(FLAGS).toEqual(['patternPack', 'knot', 'briar', 'thorn', 'toller', 'bossOrder', 'bossMotion', 'bossMoves', 'newHeroes']);
    expect([...ON, ...OFF].sort()).toEqual([...FLAGS].sort());
    for (const k of FLAGS) expect(flagOn(FEATURES, k), k).toBe(ON.includes(k));
    expect(Object.isFrozen(FEATURES)).toBe(true);
    for (const k of KEYS) expect(Object.isFrozen(FEATURES[k])).toBe(true);
    expect(Object.isFrozen(FEATURES.bosses)).toBe(true);
    for (const b of NEW_BOSS_KINDS) expect(Object.isFrozen(FEATURES.bosses[b]), b).toBe(true);
    expect(() => ((FEATURES.knot as { enabled: boolean }).enabled = true)).toThrow(); // modules are strict
  });

  it('PINNED: the version and the fingerprint of the release (tests/pins.ts); every block off = 0.10.0, to the letter', () => {
    expect(CLIENT_VERSION).toBe(RELEASE.version);
    expect(tuningHash()).toBe(RELEASE.fingerprint);
    expect(tuningFingerprint()).toBe(RELEASE.fingerprint);
    expect(tuningHash(withFeatures(...ON))).toBe(RELEASE.fingerprint);
    expect(tuningHash(DARK)).toBe(ALL_DARK.fingerprint);
    expect(RELEASE.fingerprint).not.toBe(ALL_DARK.fingerprint);
    expect(RELEASE.version).not.toBe(ALL_DARK.version);
  });

  it('package.json and its lock file name the same version', () => {
    const json = (f: string): { version: string; packages?: Record<string, { version: string }> } => JSON.parse(readFileSync(join(__dirname, '..', f), 'utf8'));
    expect(json('package.json').version).toBe(CLIENT_VERSION);
    expect([json('package-lock.json').version, json('package-lock.json').packages?.['']?.version]).toEqual([CLIENT_VERSION, CLIENT_VERSION]);
  });

  it('with no block enabled the hashed text is byte-identical to the pre-flags text (nothing appended)', () => {
    expect(enabledFeaturesText(DARK)).toBe('');
    expect(tuningHash(DARK)).toBe(legacyHash());
    expect(legacyHash()).toBe(ALL_DARK.fingerprint);
  });

  it('the dark blocks are not in the production fingerprint: neither their names nor their numbers, not even read', () => {
    const text = enabledFeaturesText(FEATURES);
    for (const k of ['patternPack', 'bosses', 'thorn', 'toller', 'bossOrder', 'bossMotion', 'bossMoves', 'newHeroes']) expect(text, k).toContain(`"${k}"`);
    for (const k of OFF) expect(text, k).not.toContain(`"${k}"`);
    const edited: Features = { ...FEATURES, knot: { ...FEATURES.knot, weight: 99 }, briar: { ...FEATURES.briar, speed: 1 } };
    expect(tuningHash(edited)).toBe(RELEASE.fingerprint);
    expect(tuningHash(guarded(FEATURES))).toBe(RELEASE.fingerprint);
    // and every one that IS on counts: turning any of them off is another set of rules
    for (const k of ON) expect(tuningHash(withFeatures(...ON.filter((x) => x !== k))), k).not.toBe(RELEASE.fingerprint);
    // an all-dark build reads nothing of any block
    expect(tuningHash({ ...DARK, patternPack: { ...DARK.patternPack, spiral: { ...DARK.patternPack.spiral, weight: 99 } } })).toBe(ALL_DARK.fingerprint);
    expect(tuningHash(guarded(DARK))).toBe(ALL_DARK.fingerprint);
  });

  for (const [name, F] of [['production', FEATURES], ['every block off', DARK]] as const)
    it(`a disabled block is never read by the sim (${name}): params, a whole run, the replay round trip`, () => {
      const G = guarded(F);
      expect(makeParams('hard', 'knight', G).pack).toBe(F.patternPack.enabled ? F.patternPack : null);
      const frames = mulberryInputs(11, 60 * 40);
      const a = new Sim(4242, 'hard', { hero: 'wisp', features: G, startWave: 9 });
      const b = new Sim(4242, 'hard', { hero: 'wisp', features: F, startWave: 9 });
      for (const f of frames) {
        a.step(f);
        b.step(f);
      }
      expect(JSON.stringify(a.state)).toBe(JSON.stringify(b.state));
      expect(['knots', 'walls'].filter((k) => k in a.state)).toEqual([]); // no hunt exists in either
      const r = encodeReplay(4242, 'hard', 'wisp', mulberryInputs(11, 600), undefined, G);
      expect(playReplay(r, { features: G }).score).toBe(playReplay(r, { features: F }).score);
    });

  it('what each block needs of the others: the Toller\'s moves need the Toller, nothing else is tied', () => {
    const moves = (...f: FeatureFlag[]) => tollerMoves(makeParams('hard', 'knight', withFeatures(...f)));
    expect([moves(), moves('toller'), moves('bossMoves'), moves('bossMoves', 'thorn')]).toEqual([null, null, null, null]);
    expect(moves('bossMoves', 'toller')).toBe(FEATURES.bossMoves.toller); // the numbers, whoever asks
    expect(tollerMoves(makeParams('hard', 'knight'))).toBe(FEATURES.bossMoves.toller); // production has both
    const p = makeParams('hard', 'knight');
    expect([p.pack, p.thorn, p.toller, p.order, p.motion, p.moves].every((x) => x !== null)).toBe(true);
    expect([p.knot, p.briar]).toEqual([null, null]);
  });
});

describe('feature flags: the bosses group (one switch per new boss)', () => {
  it('withFeatures: "bosses" enables both rows, "thorn" / "toller" one; the group never has a flag of its own', () => {
    expect('enabled' in FEATURES.bosses).toBe(false);
    const both = withFeatures('bosses');
    expect([both.bosses.thorn.enabled, both.bosses.toller.enabled]).toEqual([true, true]);
    expect(withFeatures('thorn', 'toller')).toEqual(both);
    expect([withFeatures('thorn').bosses.thorn.enabled, withFeatures('thorn').bosses.toller.enabled]).toEqual([true, false]);
    expect([withFeatures('toller').bosses.thorn.enabled, withFeatures('toller').bosses.toller.enabled]).toEqual([false, true]);
    // the numbers of a row never depend on who switched it: the same as in the production table
    for (const b of NEW_BOSS_KINDS) expect({ ...withFeatures('knot').bosses[b], enabled: true }).toEqual(FEATURES.bosses[b]);
    expect(Object.isFrozen(both.bosses) && Object.isFrozen(both.bosses.toller.toll)).toBe(true);
  });

  it('a disabled row is not in the fingerprint and never read; an enabled row is, by its values', () => {
    const edited: Features = { ...DARK, bosses: { ...DARK.bosses, thorn: { ...DARK.bosses.thorn, segments: 99 } } };
    expect(tuningHash(edited)).toBe(ALL_DARK.fingerprint);
    const th = withFeatures('thorn');
    expect(enabledFeaturesText(th)).toContain('"bosses"');
    expect(enabledFeaturesText(th)).not.toContain('"toller"');
    const thEdited: Features = { ...th, bosses: { ...th.bosses, thorn: { ...th.bosses.thorn, segments: 13 } } };
    expect(tuningHash(thEdited)).not.toBe(tuningHash(th));
    // editing the DISABLED toller row of the thorn variant changes nothing
    const thOther: Features = { ...th, bosses: { ...th.bosses, toller: { ...th.bosses.toller, segments: 10 } } };
    expect(tuningHash(thOther)).toBe(tuningHash(th));
    expect(makeParams('hard', 'knight', guarded(DARK)).thorn).toBeNull();
    expect(makeParams('hard', 'knight', guarded(DARK)).toller).toBeNull();
    expect(makeParams('hard', 'knight', th).thorn).toBe(th.bosses.thorn);
  });

  it('every block off, through two boss fights: guarded rows are never read and the state is identical', () => {
    const G = guarded(DARK);
    const frames = mulberryInputs(13, 60 * 70);
    const a = new Sim(4243, 'hard', { hero: 'knight', features: G, startWave: 3 });
    const b = new Sim(4243, 'hard', { hero: 'knight', features: DARK, startWave: 3 });
    for (const f of frames) {
      a.state.alive = b.state.alive = true; // immortal: walk through the whole fight
      a.step(f);
      b.step(f);
    }
    expect(a.state.bossWave).toBeGreaterThanOrEqual(3);
    expect(JSON.stringify(a.state)).toBe(JSON.stringify(b.state));
    expect(Object.keys(b.state.bossMet)).toEqual(['eye', 'lich']);
  });
});

describe('feature flags: an enabled variant', () => {
  it('withFeatures = exactly the named blocks, productionWith = those on top of production; neither touches the table', () => {
    const before = JSON.stringify(FEATURES);
    const on = (f: Features): FeatureFlag[] => FLAGS.filter((k) => flagOn(f, k));
    expect(on(VARIANT)).toEqual(['patternPack']);
    expect(on(DARK)).toEqual([]);
    expect(on(withFeatures('bosses', 'knot'))).toEqual(['knot', 'thorn', 'toller']);
    expect(on(productionWith())).toEqual(on(FEATURES));
    expect(productionWith()).toEqual(FEATURES);
    expect(on(productionWith('briar', 'knot'))).toEqual(FLAGS); // the hunts are all that is missing
    expect({ ...VARIANT.patternPack, enabled: true }).toEqual({ ...FEATURES.patternPack, enabled: true });
    expect(JSON.stringify(FEATURES)).toBe(before);
  });

  it('a variant is frozen too, and a value that cannot be fingerprinted is refused', () => {
    expect(Object.isFrozen(VARIANT) && Object.isFrozen(VARIANT.patternPack) && Object.isFrozen(VARIANT.patternPack.spiral)).toBe(true);
    expect(() => ((VARIANT.patternPack as { enabled: boolean }).enabled = false)).toThrow();
    const withTurns = (turns: unknown): Features => ({ ...VARIANT, patternPack: { ...VARIANT.patternPack, spiral: { ...VARIANT.patternPack.spiral, turns: turns as number } } });
    for (const bad of [NaN, Infinity, -Infinity, undefined, -0]) expect(() => tuningHash(withTurns(bad)), String(bad)).toThrow(/fingerprint/);
    expect(tuningHash(withTurns(0))).not.toBe(tuningHash(withTurns(1.5)));
    // the same odd value in a DISABLED block is never looked at
    expect(tuningHash({ ...DARK, patternPack: { ...DARK.patternPack, spiral: { ...DARK.patternPack.spiral, turns: NaN } } })).toBe(ALL_DARK.fingerprint);
    // "enabled" must be exactly true everywhere: a truthy 1 is off for the sim AND for the fingerprint
    const one = { ...DARK, patternPack: { ...DARK.patternPack, enabled: 1 as unknown as boolean } };
    expect(tuningHash(one)).toBe(ALL_DARK.fingerprint);
    expect(makeParams('hard', 'knight', one).pack).toBeNull();
  });

  it('has a different fingerprint, which covers the rows of the enabled block and not the key order', () => {
    const v = tuningHash(VARIANT);
    expect(v).toMatch(/^[0-9a-f]{8}$/);
    expect(v).not.toBe(tuningHash());
    const edited: Features = { ...VARIANT, patternPack: { ...VARIANT.patternPack, spiral: { ...VARIANT.patternPack.spiral, weight: 99 } } };
    expect(tuningHash(edited)).not.toBe(v);
    const reordered = Object.fromEntries(Object.entries(VARIANT.patternPack).reverse()) as unknown as Features['patternPack'];
    expect(Object.keys(reordered)).not.toEqual(Object.keys(VARIANT.patternPack));
    expect(tuningHash({ ...VARIANT, patternPack: reordered })).toBe(v);
  });

  it('reaches the sim through SimParams (and only there)', () => {
    expect(makeParams('hard', 'knight').pack).toBe(FEATURES.patternPack);
    expect(makeParams('hard', 'knight', DARK).pack).toBeNull();
    expect(makeParams('hard', 'knight', VARIANT).pack).toBe(VARIANT.patternPack);
    expect(new Sim(1, 'hard', { hero: 'knight' }).features).toBe(FEATURES);
    expect(new Sim(1, 'hard', { hero: 'knight', features: VARIANT }).params.pack).toBe(VARIANT.patternPack);
  });

  it('a variant replay carries the variant fingerprint and cannot be decoded or played by a production build', () => {
    const sim = new Sim(77, 'hard', { hero: 'knight', features: VARIANT });
    for (const f of mulberryInputs(5, 60 * 30)) sim.step(f);
    // replayOf(sim) always encodes under the flags the Sim was built with
    expect(replayOf(sim)).toEqual(encodeReplay(77, 'hard', 'knight', sim.log, undefined, VARIANT));
    expect(replayOf(new Sim(1, 'hard', { hero: 'wisp' })).tuning).toBe(RELEASE.fingerprint);
    const r = JSON.parse(JSON.stringify(replayOf(sim))) as { tuning: string };
    expect(r.tuning).toBe(tuningHash(VARIANT));
    expect(r.tuning).not.toBe(tuningFingerprint());
    expect(() => decodeReplay(r)).toThrow(/different tuning/);
    expect(() => playReplay(r)).toThrow(/different tuning/);
    // under its own flags it replays exactly
    const again = playReplay(r, { features: VARIANT });
    expect(again.score).toBe(sim.score);
    expect(again.state.tick).toBe(sim.state.tick);
  });

  it('every combination of blocks: its own fingerprint, its replay refused by production (but its own), played back under its flags', () => {
    const combos: FeatureFlag[][] = [];
    for (let m = 1; m < 1 << FLAGS.length; m++) combos.push(FLAGS.filter((_k, i) => m & (1 << i)));
    expect(combos.length).toBe((1 << FLAGS.length) - 1);
    const hashes = new Set<string>([ALL_DARK.fingerprint]);
    let production = 0;
    for (const combo of combos) {
      const f = withFeatures(...combo);
      for (const k of FLAGS) expect(flagOn(f, k), `${combo} ${k}`).toBe(combo.includes(k));
      const h = tuningHash(f);
      expect(hashes.has(h), combo.join('+')).toBe(false);
      hashes.add(h);
      const sim = new Sim(99, 'hard', { hero: 'wisp', features: f });
      for (const fr of mulberryInputs(3, 60 * 20)) sim.step(fr);
      const r = JSON.parse(JSON.stringify(replayOf(sim))) as { tuning: string };
      expect(r.tuning).toBe(h);
      if (ON.every((k) => combo.includes(k)) && combo.length === ON.length) {
        production++;
        expect(h).toBe(RELEASE.fingerprint);
        expect(playReplay(r).score).toBe(sim.score);
      } else {
        expect(() => decodeReplay(r), combo.join('+')).toThrow(/different tuning/);
        expect(() => playReplay(r), combo.join('+')).toThrow(/different tuning/);
      }
      expect(playReplay(r, { features: f }).score).toBe(sim.score);
      // never under the flags of another combination either (every combination has its own fingerprint, checked
      // above: the replay is tried under each combination one switch away from its own)
      for (const k of FLAGS) {
        const other = combo.includes(k) ? combo.filter((x) => x !== k) : [...combo, k];
        expect(() => decodeReplay(r, withFeatures(...other)), `${combo.join('+')} vs ${other.join('+')}`).toThrow(/different tuning/);
      }
    }
    expect(production).toBe(1);
  }, 30_000); // every block doubles the number of combinations

  it('a replay is never re-simulated under flags other than the ones its fingerprint names', () => {
    const prod = encodeReplay(77, 'hard', 'wisp', mulberryInputs(5, 600));
    expect(prod.tuning).toBe(RELEASE.fingerprint);
    expect(() => playReplay(prod, { features: VARIANT })).toThrow(/different tuning/);
    expect(() => decodeReplay(prod, VARIANT)).toThrow(/different tuning/);
    expect(playReplay(prod).state.tick).toBeGreaterThan(0);
  });
});
