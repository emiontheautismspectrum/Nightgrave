/**
 * What `npm run verify:replay` says about one file (pure: text in, a verdict and a message out; it never throws). The file
 * is a submission (a pending item as JSON) or a replay as JSON (src/sim/replay.ts `Replay`).
 *
 * A replay plays only under the rules it was recorded with; its fingerprint names them. This build plays its own rules, and
 * those of 0.10.0, which are exactly its rules with every feature block off. Any other file is refused with a message that
 * names what it needs. This is a tool for looking at a file: the board's verifier (`verifyItem`, tools/verify/pending.ts)
 * takes runs of its own version only, and nothing here loosens that.
 */
import { FEATURES, withFeatures, type Features } from '../../src/data/features';
import { CLIENT_VERSION, tuningFingerprint } from '../../src/shared/version';
import { playReplay, tuningHash, type Replay } from '../../src/sim/replay';
import { parseItem, simulateItem } from './core';

/** Rules of older versions that are this build's rules with other flags: [version, fingerprint, flags]. */
const OLDER: readonly (readonly [string, string, () => Features])[] = [['0.10.0', 'f0214eba', () => withFeatures()]];

/** The flags of the rules with this fingerprint, and the version they belong to; null = this build cannot play them. */
export function rulesOfFingerprint(fingerprint: string): { version: string; features: Features } | null {
  if (fingerprint === tuningFingerprint()) return { version: CLIENT_VERSION, features: FEATURES };
  for (const [version, pinned, flags] of OLDER) {
    // (a later change of TUNING changes the hash of these flags too: then the old rules are gone, and it says so)
    if (fingerprint === pinned && tuningHash(flags()) === pinned) return { version, features: flags() };
  }
  return null;
}

const playable = (): string => [`${CLIENT_VERSION} (${tuningFingerprint()})`, ...OLDER.filter(([, f, flags]) => tuningHash(flags()) === f).map(([v, f]) => `${v} (${f})`)].join(' and ');
/** Text of a file, made safe to print: short, one line, no control characters. */
const shown = (v: unknown): string => String(v).replace(/[^\x20-\x7e]/g, '?').slice(0, 40);

export function judgeReplay(text: string): { ok: boolean; message: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, message: 'rejected (invalid_input): this is not a JSON file' };
  }
  const o = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
  const it = o && parseItem({ id: '0-0', ...o });
  const fingerprint = it ? it.tuningFingerprint : o && Array.isArray(o.runs) ? o.tuning : undefined;
  if (!o || typeof fingerprint !== 'string') return { ok: false, message: 'rejected (invalid_input): neither a submission nor a replay' };
  const rules = rulesOfFingerprint(fingerprint);
  if (!rules) {
    const by = it ? `version ${shown(it.clientVersion)}, rules ${shown(fingerprint)}` : `rules ${shown(fingerprint)}`;
    return { ok: false, message: `rejected (outdated): recorded with ${by}; this build can play ${playable()}. Check out the version it was recorded with to play it` };
  }
  const old = rules.version === CLIENT_VERSION ? '' : `, under the rules of ${rules.version} (the board of ${CLIENT_VERSION} does not take it: outdated)`;
  if (it) {
    if (it.clientVersion !== rules.version) return { ok: false, message: `rejected (outdated): it names version ${shown(it.clientVersion)}, but its rules ${shown(fingerprint)} are those of ${rules.version}` };
    const v = simulateItem(it, rules.features);
    return v.status === 'verified'
      ? { ok: true, message: `verified: ${it.hero}, score ${it.score}, ${it.durationTicks} ticks${old}` }
      : { ok: false, message: `rejected (${v.reason})${old}` };
  }
  try {
    const sim = playReplay(o as unknown as Replay, { features: rules.features });
    return { ok: true, message: `played: ${sim.state.heroId}, ${sim.difficulty}, score ${sim.score}, ${sim.state.tick} ticks, ${sim.state.alive ? 'alive at its end' : 'died'}${old}` };
  } catch (e) {
    return { ok: false, message: `rejected (invalid_input): ${shown((e as Error).message)}` };
  }
}
