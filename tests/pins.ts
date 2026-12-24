import { withFeatures } from '../src/data/features';

/**
 * The pinned release: the version and the tuning fingerprint of the rules this build plays. A change that is not meant to
 * change the rules must leave both alone; a release that is changes this file, together with the golden corpus and the
 * cut-over of docs/DEPLOY.md.
 */
export const RELEASE = { version: '0.11.0', fingerprint: 'c436b153' } as const;
/** The same rules with every feature block off: what 0.10.0 played (its fingerprint never changes again). */
export const ALL_DARK = { version: '0.10.0', fingerprint: 'f0214eba' } as const;
/** The flags of those rules. Old replays play under them (tests/golden_corpus.test.ts, tools/verify/replay.ts). */
export const DARK = withFeatures();
