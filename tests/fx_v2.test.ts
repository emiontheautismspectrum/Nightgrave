// Update stage U5: effects and atmosphere (render only, dark behind FX_V2).
import { describe, expect, it } from 'vitest';
import { FEATURES } from '../src/data/features';
import { FX_V2 } from '../src/render/fxV2';
import { parseDevPreview } from '../src/web/devPreview';

const parse = (query: string) => parseDevPreview(new URLSearchParams(query));

describe('FX_V2 switch', () => {
  it('is off in production', () => {
    expect(FX_V2).toBe(false);
  });

  it('the dev parameter works alone, with flags, and only with the value 2', () => {
    expect(parse('fx=2')).toEqual({ features: FEATURES, flags: [], fx: true }); // the production rules
    const both = parse('flags=bosses,bossMotion&boss=toller&fx=2')!;
    expect(both.fx).toBe(true);
    expect(both.flags).toEqual(['bosses', 'bossMotion']);
    expect(both.firstBoss).toBe('toller');
    for (const query of ['', 'fx=1', 'fx=', 'fx=22', 'fx=true']) expect(parse(query)).toBeNull();
    expect(parse('flags=bosses')).not.toHaveProperty('fx');
  });
});
