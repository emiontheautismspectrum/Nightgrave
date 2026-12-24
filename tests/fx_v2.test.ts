// Update stage U5: effects and atmosphere (render only, behind FX_V2, live since 0.11.0).
import { describe, expect, it } from 'vitest';
import { FEATURES } from '../src/data/features';
import atlas from '../assets/atlas/nightgrave.json';
import { FX, FX_DEPTH, FX_V2, FxDice, fogLane, fxModes, KeepOut, P_MOTE, Particles } from '../src/render/fxV2';
import { parseDevPreview } from '../src/web/devPreview';

const parse = (query: string) => parseDevPreview(new URLSearchParams(query));

describe('?relief=1', () => {
  it('is read with any value of the others, and only as 1', () => {
    expect(parse('fx=2&relief=1')).toMatchObject({ fx: true, relief: true });
    expect(parse('flags=bosses&boss=toller&fx=2&relief=1')).toMatchObject({ firstBoss: 'toller', relief: true });
    for (const q of ['relief=', 'relief=0', 'relief=2']) expect(parse(q)).toBeNull();
    expect(parse('fx=2')).not.toHaveProperty('relief');
  });
});

describe('FX_V2 switch', () => {
  it('is on in production', () => {
    expect(FX_V2).toBe(true);
  });

  it('the dev parameter works alone, with flags, and only with the values 2 (on) and 0 (off)', () => {
    expect(parse('fx=0')).toEqual({ features: FEATURES, flags: [], fx: false });
    expect(parse('fx=2')).toEqual({ features: FEATURES, flags: [], fx: true }); // the production rules
    const both = parse('flags=bosses,bossMotion&boss=toller&fx=2')!;
    expect(both.fx).toBe(true);
    expect(both.flags).toEqual(['bosses', 'bossMotion']);
    expect(both.firstBoss).toBe('toller');
    for (const query of ['', 'fx=1', 'fx=', 'fx=22', 'fx=true']) expect(parse(query)).toBeNull();
    expect(parse('flags=bosses')).not.toHaveProperty('fx');
  });
});

describe('the layer\'s parts', () => {
  it('the particle pool never grows: over the cap new ones are dropped, the motes have their own share', () => {
    const p = new Particles();
    for (let i = 0; i < 200; i++) p.add(i, i, 0, 0, 10, 0xffffff, 1, P_MOTE);
    expect([p.count, p.motes]).toEqual([FX.motes, FX.motes]);
    for (let i = 0; i < 500; i++) p.add(i, i, 1, 1, 20, 0xffffff);
    expect(p.count).toBe(FX.particles);
    expect(p.x.length).toBe(FX.particles);
    for (let i = 0; i < 20; i++) p.step();
    expect([p.count, p.motes]).toEqual([0, 0]);
  });

  it('the keep-out grid: marked means not drawn, also at and beyond its borders', () => {
    const k = new KeepOut();
    k.spot(100, 100, 8);
    expect([k.hit(100, 100), k.hit(92, 100), k.hit(120, 100)]).toEqual([true, true, false]);
    k.line(0, 0, 479, 269, 3);
    expect(k.hit(240, 135)).toBe(true);
    k.ring(240, 135, 60, 4);
    expect([k.hit(300, 135), k.hit(240, 75)]).toEqual([true, true]);
    for (const [x, y] of [[-50, -50], [9999, 9999], [Number.NaN, 5]] as const) expect(() => k.hit(x, y)).not.toThrow();
    k.clear();
    expect(k.hit(100, 100)).toBe(false);
  });

  it('fog has a free lane round the hero; the modes are shared objects (no allocation per frame); everything lies under the telegraphs', () => {
    for (let d = 0; d <= FX.fog.laneClear; d++) expect(fogLane(100 + d, 100)).toBe(0);
    expect(fogLane(100 + FX.fog.laneFull, 100)).toBe(1);
    expect(fxModes({ low: true, flashes: false, motion: true })).toBe(fxModes({ low: true, flashes: false, motion: true }));
    for (const d of Object.values(FX_DEPTH)) expect(d).toBeLessThan(3);
  });

  it('has its own dice: seeded, repeatable, never the PRNG of the sim', () => {
    const roll = (seed: number): number[] => {
      const d = new FxDice();
      d.seed(seed);
      return Array.from({ length: 5 }, () => d.next());
    };
    expect(roll(7)).toEqual(roll(7));
    expect(roll(7)).not.toEqual(roll(8));
  });

  it('the new sprites use at most 6% of 512 x 1024 (the atlas is twice as high since stage H0)', () => {
    const frames = Object.entries((atlas as unknown as { frames: Record<string, { frame: { w: number; h: number } }> }).frames);
    const area = frames.filter(([n]) => n.startsWith('fx_')).reduce((a, [, f]) => a + (f.frame.w + 2) * (f.frame.h + 2), 0);
    expect(atlas.meta.size).toEqual({ w: 512, h: 2048 });
    expect(area).toBeGreaterThan(1000);
    expect(area / (512 * 1024)).toBeLessThanOrEqual(0.06);
  });
});
