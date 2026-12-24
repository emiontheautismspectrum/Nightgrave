// The small glow under every threat, in the dark shade of its own colour (src/render/threatRim.ts, the "rim"): where it
// lies, its colour, when it comes and goes, and that no setting takes it away. What it does for the contrast is measured by tools/check_readability.py (every place of the arena, section
// 7) and tests-e2e/fx_audit.cjs (real runs).
import { beforeEach, describe, expect, it, vi } from 'vitest';
import atlas from '../assets/atlas/nightgrave.json';
import { dailySeed } from '../src/daily';
import { productionWith } from '../src/data/features';
import { FX_DEPTH } from '../src/render/fxV2';
import { spriteHalf } from '../src/render/keepOut';
import { bandRects, discRects, RIM, RimCover, threatRims } from '../src/render/threatRim';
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
/** How much of the 1 px ring round a sprite the disc holds at least (square frames stick out at their corners). */
const MIN_1PX = 0.92;
/** The `n` px round the opaque pixels of a sprite, from its middle. */
function ring(frame: string, n: number): string[] {
  const { frame: f, spriteSourceSize: s, sourceSize: z } = FRAMES[frame]!;
  const body = new Set<string>();
  for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) if (sheet.px[((f.y + y) * sheet.w + f.x + x) * 4 + 3]) body.add(`${s.x + x - z.w / 2},${s.y + y - z.h / 2}`);
  const out = new Set<string>();
  for (const q of body) {
    const [x, y] = q.split(',').map(Number) as [number, number];
    for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) if (!body.has(`${x + i},${y + j}`)) out.add(`${x + i},${y + j}`);
  }
  return [...out];
}

/** violet_dark and blood_dark of tools/nglib/palette.py: the dark shades, never the signal colours. */
const VIOLET_DARK = 0x3d2a78;
const BLOOD_DARK = 0x6e1423;

/** The rims of a state: every rectangle with its strength and colour. */
function rims(sim: Sim): { r: [number, number, number, number]; k: number; col: number }[] {
  const out: { r: [number, number, number, number]; k: number; col: number }[] = [];
  threatRims(sim.state, sim.params, (x, y, w, h, k, col) => out.push({ r: [x, y, w, h], k, col }));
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
  it('is tiny: 2 px beyond the sprite at 0.35', () => {
    expect([RIM.px, RIM.alpha]).toEqual([2, 0.35]);
  });

  it('covers the pixels right round every sprite (the 1 px ring): whole pixels, each once', () => {
    const kinds: [Projectile['kind'], string][] = [['orb_small', 'orb_small'], ['orb_large', 'orb_large'], ['orb_armored', 'orb_armored'], ['orb_armored', 'orb_armored_crack'], ['orb_split', 'orb_split'], ['rune_shard', 'rune_shard'], ['wraith', 'wraith'], ['wraith', 'wraith_fade'], ['blade', 'blade']];
    for (const [kind, name] of kinds) {
      const px = pixels(discRects(spriteHalf(kind) + RIM.px));
      expect(Math.max(...px.values())).toBe(1);
      for (let i = 0; FRAMES[`${name}_${i}`]; i++) {
        const q = ring(`${name}_${i}`, 1);
        expect(q.filter((p) => px.has(p)).length / q.length, `${name}_${i}`).toBeGreaterThan(MIN_1PX);
      }
    }
    const sigil = pixels(discRects(16 + RIM.px));
    for (let i = 0; FRAMES[`blood_sigil_${i}`]; i++) expect(ring(`blood_sigil_${i}`, 1).every((p) => sigil.has(p)), `sigil ${i}`).toBe(true);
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

  it('each threat has the dark shade of its own colour: violet_dark for what a parry takes, blood_dark for what it does not', () => {
    const sim = empty();
    const only = (): number[] => [...new Set(rims(sim).map((q) => q.col))];
    const kinds: [Projectile['kind'], boolean][] = [['orb_small', true], ['orb_large', true], ['orb_armored', true], ['orb_split', true], ['rune_shard', true], ['wraith', true], ['blade', false], ['orb_small', false]];
    for (const [kind, parryable] of kinds) {
      sim.state.projectiles = [shot({ kind, parryable })];
      expect(only(), `${kind} ${parryable}`).toEqual([parryable ? VIOLET_DARK : BLOOD_DARK]);
    }
    sim.state.projectiles = [];
    sim.state.sigils.push({ id: 1, x: 200, y: 100, r: 14, start: 90, fill: 110, end: 120, gone: 130 });
    expect(only(), 'a blood sigil').toEqual([BLOOD_DARK]);
    sim.state.sigils = [];
    sim.state.knots = [{ id: 1, x: 200, y: 100 } as NonNullable<Sim['state']['knots']>[number]];
    expect(only(), 'a knot').toEqual([VIOLET_DARK]);
    sim.state.knots = [];
    sim.state.walls = [{ id: 1, axis: 'x', dir: 1, pos: 240, startPos: 24, endPos: 1000, start: 0, move: 90, speed: 1, gap: 135, gapHalf: 22, halfWidth: 3 }];
    expect(only(), 'a briar wall').toEqual([BLOOD_DARK]);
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
        expect([px.has(`${240 - 4 - RIM.px},${y}`), px.has(`${240 + 3 + RIM.px},${y}`)], `gap ${gap}, y ${y}`).toEqual([!open, !open]);
      }
      for (const post of [gap - 26, gap + 26]) for (const [dx, dy] of [[-8, 0], [7, 0], [0, -4], [0, 3]] as const) expect(px.has(`${240 + dx},${post + dy}`), `post ${post}`).toBe(true);
    }
  });
});

/** What is drawn of the rims: every rectangle of the cover, each pixel with its strength and colour. */
function covered(sim: Sim, cover: RimCover): { rects: [number, number, number, number][]; at: Map<string, [number, number]> } {
  const rects: [number, number, number, number][] = [];
  const at = new Map<string, [number, number]>();
  threatRims(sim.state, sim.params, cover.add);
  cover.drain((x, y, w, h, k, col) => {
    rects.push([x, y, w, h]);
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) at.set(`${i},${j}`, [k, col]);
  });
  return { rects, at };
}

describe('where two overlap', () => {
  it('every pixel is shaded once: never stronger than under one threat alone, red before violet', () => {
    const sim = empty();
    const cover = new RimCover();
    // two blades and an orb in one knot, and a wraith half faded away over the orb
    sim.state.projectiles.push(
      shot({ kind: 'blade', parryable: false, x: 200, y: 100 }), shot({ id: 2, kind: 'blade', parryable: false, x: 206, y: 100 }),
      shot({ id: 3, x: 213, y: 103 }), shot({ id: 4, kind: 'wraith', x: 216, y: 106, expires: 90, fadeEnd: 110 }),
    );
    const want = pixels(rims(sim).map((q) => q.r));
    expect(Math.max(...want.values()), 'the threats do overlap').toBeGreaterThan(1);
    const { rects, at } = covered(sim, cover);
    expect(Math.max(...pixels(rects).values())).toBe(1);
    expect(new Set(at.keys())).toEqual(new Set(want.keys()));
    expect(at.get('203,100'), 'blade over blade').toEqual([1, BLOOD_DARK]);
    expect(at.get('213,103'), 'blade and orb').toEqual([1, BLOOD_DARK]);
    expect(at.get('216,104'), 'orb over a fading wraith: the stronger one').toEqual([1, VIOLET_DARK]);
    expect(at.get('222,106'), 'the wraith alone').toEqual([0.5, VIOLET_DARK]);
    // nothing of it stays for the next tick
    sim.state.projectiles = [shot({ x: 300, y: 60 })];
    expect(new Set(covered(sim, cover).at.keys())).toEqual(new Set(pixels(rims(sim).map((q) => q.r)).keys()));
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
  it.each(MODES)('is under every threat in its own dark shade, below every telegraph: %s', async (_, settings, o) => {
    fakeBrowser({ reducedMotion: !!o.motion });
    const run = await startScene({ ...RUN, settings });
    const perf = (run.scene as unknown as { perf: { dropped: boolean } }).perf;
    for (let i = 0; o.slow && !perf.dropped && i < 300; i++) run.tick(40);
    expect(perf.dropped).toBe(!!o.slow);
    let threats = 0;
    for (let i = 0; i < 500 && run.tick().alive; i++) {
      const st = run.scene.sim.state;
      // every pixel of the rims once, with the strength and colour of the strongest one over it (red before violet)
      const want = new Map<string, unknown[]>();
      threatRims(st, run.scene.sim.params, (x, y, w, h, k, col) => {
        for (let j = y; j < y + h; j++)
          for (let q = x; q < x + w; q++) {
            const have = want.get(`${q},${j}`);
            if (!have || RIM.alpha * k > Number(have[1]) || (RIM.alpha * k === have[1] && col === BLOOD_DARK)) want.set(`${q},${j}`, [col, RIM.alpha * k]);
          }
      });
      const got = new Map<string, unknown[]>();
      let twice = 0;
      let fill: unknown[] = [];
      for (const c of drawn(run.scene))
        if (c[0] === 'fillStyle') fill = c.slice(1);
        else if (c[0] === 'fillRect') {
          const [x, y, w, h] = c.slice(1).map(Number) as [number, number, number, number];
          for (let j = y; j < y + h; j++)
            for (let q = x; q < x + w; q++) {
              if (got.has(`${q},${j}`)) twice++;
              got.set(`${q},${j}`, fill);
            }
        }
      expect(twice, `tick ${st.tick}`).toBe(0);
      // (one comparison a tick: thousands of pixels)
      const flat = (m: Map<string, unknown[]>): string => [...m].map(([q, v]) => `${q} ${v.join(' ')}`).sort().join(';');
      expect(flat(got) === flat(want), `tick ${st.tick}: the pixels drawn are not those of the rims`).toBe(true);
      threats += st.projectiles.length;
    }
    expect(threats).toBeGreaterThan(500);
    expect(FX_DEPTH.rim).toBeLessThan(3);
  });
});
