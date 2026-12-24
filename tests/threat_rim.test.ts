// The dark rim under every threat (src/render/threatRim.ts): where it lies, when it comes and goes, and that no setting
// takes it away. What it does for the contrast is measured by tools/check_readability.py (every place of the arena, section
// 7) and tests-e2e/fx_audit.cjs (real runs).
import { beforeEach, describe, expect, it, vi } from 'vitest';
import atlas from '../assets/atlas/nightgrave.json';
import { dailySeed } from '../src/daily';
import { productionWith } from '../src/data/features';
import { FX_COL, FX_DEPTH } from '../src/render/fxV2';
import { spriteHalf } from '../src/render/keepOut';
import { bandRects, discRects, RIM, threatRims } from '../src/render/threatRim';
import { Sim } from '../src/sim/sim';
import type { Projectile, Wall } from '../src/sim/state';
import { fakeBrowser, type FakeObject } from './fake_phaser';
import { startScene, type LookRun, type Scene } from './look_tools';
import { decode } from './png';

vi.mock('phaser', async () => ({ default: (await import('./fake_phaser')).Phaser }));
beforeEach(() => fakeBrowser());

type Rects = readonly (readonly [number, number, number, number])[];
/** Every pixel of the rectangles with the number of times it is drawn. */
function pixels(rects: Rects): Map<string, number> {
  const out = new Map<string, number>();
  for (const [x, y, w, h] of rects) {
    expect([x, y, w, h].every(Number.isInteger) && w > 0 && h > 0, `${[x, y, w, h]}`).toBe(true);
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) out.set(`${i},${j}`, (out.get(`${i},${j}`) ?? 0) + 1);
  }
  return out;
}
const FRAMES = atlas.frames as unknown as Record<string, { frame: { x: number; y: number; w: number; h: number }; spriteSourceSize: { x: number; y: number }; sourceSize: { w: number; h: number } }>;
const sheet = decode('assets/atlas/nightgrave.png');
/** The 3 px round the opaque pixels of a sprite, from its middle: what the contrast of a threat is measured against. */
function ring(frame: string): string[] {
  const { frame: f, spriteSourceSize: s, sourceSize: z } = FRAMES[frame]!;
  const body = new Set<string>();
  for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) if (sheet.px[((f.y + y) * sheet.w + f.x + x) * 4 + 3]) body.add(`${s.x + x - z.w / 2},${s.y + y - z.h / 2}`);
  const out = new Set<string>();
  for (const q of body) {
    const [x, y] = q.split(',').map(Number) as [number, number];
    for (let j = -3; j <= 3; j++) for (let i = -3; i <= 3; i++) if (!body.has(`${x + i},${y + j}`)) out.add(`${x + i},${y + j}`);
  }
  return [...out];
}

/** The rims of a state: every rectangle with its strength. */
function rims(sim: Sim): { r: [number, number, number, number]; k: number }[] {
  const out: { r: [number, number, number, number]; k: number }[] = [];
  threatRims(sim.state, sim.params, (x, y, w, h, k) => out.push({ r: [x, y, w, h], k }));
  return out;
}
const empty = (): Sim => {
  const sim = new Sim(1, 'hard', { hero: 'knight', features: productionWith('knot', 'briar') });
  sim.state.tick = 100;
  expect(rims(sim)).toEqual([]);
  return sim;
};
const shot = (o: Partial<Projectile>): Projectile => ({
  id: 1, kind: 'orb_small', x: 200, y: 100, vx: 0, vy: 0, radius: 4, parryable: true, born: 0, speed: 0, homing: 0, turnC: 1, turnS: 0,
  expires: -1, fadeEnd: -1, boss: 0, armor: 0, crackedBy: -1, safeUntil: -1, ...o,
});

describe('where it lies', () => {
  it('covers the ring round every sprite that a contrast is measured against: whole pixels, each once', () => {
    const kinds: [Projectile['kind'], string][] = [['orb_small', 'orb_small'], ['orb_large', 'orb_large'], ['orb_armored', 'orb_armored'], ['orb_armored', 'orb_armored_crack'], ['orb_split', 'orb_split'], ['rune_shard', 'rune_shard'], ['wraith', 'wraith'], ['wraith', 'wraith_fade'], ['blade', 'blade']];
    for (const [kind, name] of kinds) {
      const px = pixels(discRects(spriteHalf(kind) + RIM.px));
      expect(Math.max(...px.values())).toBe(1);
      for (let i = 0; FRAMES[`${name}_${i}`]; i++) {
        const q = ring(`${name}_${i}`);
        expect(q.filter((p) => px.has(p)).length / q.length, `${name}_${i}`).toBeGreaterThan(0.89);
      }
    }
    const sigil = pixels(discRects(16 + RIM.px));
    for (let i = 0; FRAMES[`blood_sigil_${i}`]; i++) expect(ring(`blood_sigil_${i}`).every((p) => sigil.has(p)), `sigil ${i}`).toBe(true);
  });

  it('a band is the disc without its middle', () => {
    const [all, hole, band] = [pixels(discRects(20)), pixels(discRects(12)), pixels(bandRects(20, 12))];
    expect(Math.max(...band.values())).toBe(1);
    expect(new Set(band.keys())).toEqual(new Set([...all.keys()].filter((p) => !hole.has(p))));
  });

  it('lies round each projectile at the pixel its sprite is drawn at', () => {
    const sim = empty();
    sim.state.projectiles.push(shot({ x: 200.4, y: 99.6 }), shot({ id: 2, kind: 'blade', x: 300, y: 60 }));
    const of = (k: Projectile['kind'], x: number, y: number): Rects => discRects(spriteHalf(k) + RIM.px).map(([dx, dy, w, h]) => [x + dx, y + dy, w, h] as const);
    expect(rims(sim).map((q) => q.r)).toEqual([...of('orb_small', 200, 100), ...of('blade', 300, 60)]);
    expect(rims(sim).every((q) => q.k === 1)).toBe(true);
  });

  it('a hedge has it along its band and round both posts, also round a post that stands outside the arena; none before it moves', () => {
    const sim = empty();
    for (const gap of [135, 30]) {
      const wall: Wall = { id: 1, axis: 'x', dir: 1, pos: 240, startPos: 24, endPos: 1000, start: 0, move: 101, speed: 1, gap, gapHalf: 22, halfWidth: 3 };
      sim.state.walls = [wall];
      expect(rims(sim)).toEqual([]);
      wall.move = 100;
      const px = pixels(rims(sim).map((q) => q.r));
      for (let y = 27; y < 243; y++) {
        const open = y >= gap - 22 + RIM.px && y < gap + 22 - RIM.px; // (the rim of a post reaches into its gap)
        expect([px.has(`${240 - 4 - 3},${y}`), px.has(`${240 + 4 + 2},${y}`)], `gap ${gap}, y ${y}`).toEqual([!open, !open]);
      }
      for (const post of [gap - 26, gap + 26]) for (const [dx, dy] of [[-8, 0], [7, 0], [0, -4], [0, 3]] as const) expect(px.has(`${240 + dx},${post + dy}`), `post ${post}`).toBe(true);
    }
  });
});

describe('when it is there', () => {
  it('comes up with a new projectile and goes with the fade of a wraith, never back and forth', () => {
    const sim = empty();
    sim.state.projectiles.push(shot({ kind: 'wraith', born: 100, expires: 160, fadeEnd: 180 }));
    const k: number[] = [];
    for (; sim.state.tick <= 181; sim.state.tick++) k.push(rims(sim)[0]?.k ?? 0);
    expect(k[0]).toBeCloseTo(1 / RIM.inTicks);
    expect(k.slice(0, 60).every((v, i, a) => i === 0 || v >= a[i - 1]!)).toBe(true);
    expect(k.slice(RIM.inTicks, 60).every((v) => v === 1)).toBe(true);
    expect(k.slice(60).every((v, i, a) => i === 0 || v < a[i - 1]! || v === 0)).toBe(true);
    expect(k.at(-1)).toBe(0);
  });

  it('a blood sigil: open in the middle while it only warns, whole while it kills, gone with it', () => {
    const sim = empty();
    sim.state.sigils.push({ id: 1, x: 200, y: 100, r: 14, start: 90, fill: 110, end: 120, gone: 130 });
    const at = (t: number): Map<string, number> => ((sim.state.tick = t), pixels(rims(sim).map((q) => q.r)));
    expect([at(109).has('200,100'), at(109).has('214,100')]).toEqual([false, true]);
    expect([at(110).has('200,100'), at(110).has('214,100')]).toEqual([true, true]);
    expect(at(120).size).toBe(0);
  });
});

/** Every graphics command of the scene at the rim's depth. */
const drawn = (s: Scene): FakeObject['cmds'] => s.drawList().filter((o) => Math.abs(o.depth - FX_DEPTH.rim) < 1e-9).flatMap((o) => o.cmds);
describe('in the game', () => {
  const RUN: LookRun = { seed: dailySeed('2026-11-02'), hero: 'knight', startWave: 5 };
  const MODES: [string, LookRun['settings'], { motion?: boolean; slow?: boolean }][] = [
    ['full', {}, {}], ['EFFECTS LOW', { effects: 'low' }, {}], ['the automatic drop', {}, { slow: true }], ['REDUCED FLASHES', { reducedFlashes: true }, {}], ['reduced motion', {}, { motion: true }],
  ];
  it.each(MODES)('is under every threat, a shade of the darkest colour below every telegraph: %s', async (_, settings, o) => {
    fakeBrowser({ reducedMotion: !!o.motion });
    const run = await startScene({ ...RUN, settings });
    const perf = (run.scene as unknown as { perf: { dropped: boolean } }).perf;
    for (let i = 0; o.slow && !perf.dropped && i < 300; i++) run.tick(40);
    expect(perf.dropped).toBe(!!o.slow);
    let threats = 0;
    for (let i = 0; i < 500 && run.tick().alive; i++) {
      const st = run.scene.sim.state;
      const want: number[][] = [];
      threatRims(st, run.scene.sim.params, (x, y, w, h) => want.push([x, y, w, h]));
      const cmds = drawn(run.scene);
      expect(cmds.filter((c) => c[0] === 'fillRect').map((c) => c.slice(1)), `tick ${st.tick}`).toEqual(want);
      for (const c of cmds) if (c[0] === 'fillStyle') expect([c[1], Number(c[2]) > 0 && Number(c[2]) <= RIM.alpha]).toEqual([FX_COL.bg0, true]);
      threats += st.projectiles.length;
    }
    expect(threats).toBeGreaterThan(500);
    expect(FX_DEPTH.rim).toBeLessThan(3);
  });
});
