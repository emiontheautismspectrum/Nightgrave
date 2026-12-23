/**
 * The art of the Knight (tools/nglib/knight.py, docs/HERO_ART_SPEC.md): every frame is in the atlas in the size and the
 * number of the contract, he stands on the feet line, no frame repeats its neighbour, sword and shield stay in their hands
 * in every view, and the colour rule holds. Nothing of the Wisp or the Mage moved. (The production draw lists are held by
 * tests/boss_art.test.ts and the look fixtures.)
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import manifest from '../assets/atlas/manifest.json';
import atlas from '../assets/atlas/nightgrave.json';
import { HERO_IDS } from '../src/data/heroes';
import { TUNING } from '../src/data/tuning';
import { HERO_VIEWS, poseKeys } from '../src/render/heroViews';
import { decode } from './png';

const SPRITES = manifest.sprites as Record<string, { w: number; h: number; frames: number; group: string }>;
const FRAMES = atlas.frames as Record<string, { frame: { x: number; y: number; w: number; h: number }; trimmed: boolean; sourceSize: { w: number; h: number } }>;
const POSES = { idle: 6, run: 8, parry: 4, dash: 3 } as const;
const VIEWS = ['', '_dn', '_up'] as const;
const BODY: Record<string, number> = { ...Object.fromEntries(VIEWS.flatMap((v) => Object.entries(POSES).map(([a, n]) => [`knight_${a}${v}`, n]))), knight_death: 8 };
const [BONE, MOON, BG0] = ['d9d2c0', '7f93b8', '0b0d12'];
const PLATE = new Set([BONE, MOON, '3a4558']);
const WARM = new Set(['ffd86b', 'ffb347', 'ff7a2f']);

const sheet = decode('assets/atlas/nightgrave.png');
/** One frame as the atlas holds it: '' = transparent, else its colour, row by row. */
function pixels(name: string): string[][] {
  const { x, y, w, h } = FRAMES[name]!.frame;
  return Array.from({ length: h }, (_, j) => Array.from({ length: w }, (_, i) => {
    const at = ((y + j) * sheet.w + x + i) * 4;
    return sheet.px[at + 3] ? sheet.px.toString('hex', at, at + 3) : '';
  }));
}
const same = (a: string[][], b: string[][]): boolean => JSON.stringify(a) === JSON.stringify(b);
const digest = (sprites: readonly (readonly [string, number])[]): string => {
  const h = createHash('sha256');
  for (const [n, frames] of sprites) for (let i = 0; i < frames; i++) h.update(JSON.stringify(pixels(`${n}_${i}`)));
  return h.digest('hex');
};

describe('the frames of the Knight', () => {
  it('every frame of the contract is in the atlas, whole, 24 x 24; nothing else has his prefix; the atlas did not grow', () => {
    const own = { ...BODY, knight_bash: 4, knight_cloak_trail: 3 };
    expect(Object.keys(SPRITES).filter((n) => n.startsWith('knight_')).sort()).toEqual(Object.keys(own).sort());
    for (const [n, frames] of Object.entries(BODY)) {
      expect(SPRITES[n], n).toEqual({ w: 24, h: 24, frames, group: 'gameplay' });
      for (let i = 0; i < frames; i++) expect(FRAMES[`${n}_${i}`], `${n}_${i}`).toMatchObject({ frame: { w: 24, h: 24 }, trimmed: false, sourceSize: { w: 24, h: 24 } });
      expect(FRAMES[`${n}_${frames}`]).toBeUndefined();
    }
    expect(Object.values(BODY).reduce((a, b) => a + b, 0)).toBe(71);
    expect(SPRITES.knight_cloak_trail).toMatchObject({ w: 24, h: 24, frames: 3 });
    expect(SPRITES.hero_shadow_knight).toMatchObject({ w: 18, h: 8, frames: 1 });
    expect(SPRITES.fx_ghost_knight).toMatchObject({ w: 24, h: 24, frames: 2 }); // cut from his dash
    expect(atlas.meta.size).toEqual({ w: 512, h: 2048 });
    expect([sheet.w, sheet.h]).toEqual([512, 2048]);
  });

  it('no frame is a copy of its neighbour (a loop: also from the last to the first); no view is another one, mirrored or not', () => {
    for (const [n, frames] of Object.entries(BODY))
      for (let i = 0; i < frames; i++) expect(same(pixels(`${n}_${i}`), pixels(`${n}_${(i + 1) % frames}`)), `${n} ${i}`).toBe(false);
    const mirror = (f: string[][]): string[][] => f.map((r) => [...r].reverse());
    for (const [a, frames] of Object.entries(POSES))
      for (let i = 0; i < frames; i++) {
        const [side, front, back] = VIEWS.map((v) => pixels(`knight_${a}${v}_${i}`)) as [string[][], string[][], string[][]];
        for (const [p, q] of [[side, front], [side, back], [front, back]] as const) expect(same(p, q) || same(mirror(p), q), `${a} ${i}`).toBe(false);
      }
  });

  it('he stands on the feet line in every frame: a boot on row 22, only its outline under it', () => {
    for (const [n, frames] of Object.entries(BODY))
      for (let i = 0; i < frames; i++) {
        const f = pixels(`${n}_${i}`);
        const last = f[23]!.filter(Boolean);
        expect(last.length, `${n} ${i}`).toBeGreaterThanOrEqual(4);
        if (n === 'knight_death') continue; // (its first frame has the amber outline of a hit)
        expect(new Set(last), `${n} ${i}`).toEqual(new Set([BG0]));
        expect(f[22]!.filter((c) => PLATE.has(c)).length, `${n} ${i}`).toBeGreaterThanOrEqual(3);
      }
  });

  it('the plume keeps its outline: the body never touches the top row (only the light of a parry does)', () => {
    for (const [n, frames] of Object.entries(BODY)) {
      if (/_(parry|death)/.test(n)) continue;
      for (let i = 0; i < frames; i++) expect(pixels(`${n}_${i}`)[0]!.filter((c) => c && c !== BG0), `${n} ${i}`).toEqual([]);
    }
  });

  it('the body stands on the middle: front and back, the plates reach as far to the left as to the right', () => {
    for (const a of ['idle', 'run'] as const)
      for (const v of ['_dn', '_up'])
        for (let i = 0; i < POSES[a]; i++) {
          const rows = pixels(`knight_${a}${v}_${i}`).slice(9, 12);
          const plate = rows.flatMap((r) => r.flatMap((c, x) => (PLATE.has(c) ? [x] : [])));
          expect(Math.abs((Math.min(...plate) + Math.max(...plate)) / 2 - 11.5), `${a}${v} ${i}`).toBeLessThanOrEqual(1);
        }
  });

  it('the shield is on his LEFT arm, the sword in his RIGHT hand: mirrored between front and back', () => {
    const edge = (f: string[][], x0: number, x1: number, y0 = 12): number => f.slice(y0, 21).flatMap((r) => r.slice(x0, x1)).filter((c) => c === BONE).length;
    for (const a of ['idle', 'run'] as const)
      for (let i = 0; i < POSES[a]; i++) {
        const [front, back] = [pixels(`knight_${a}_dn_${i}`), pixels(`knight_${a}_up_${i}`)];
        const gold = (f: string[][], x0: number, x1: number): number => f.slice(14, 21).flatMap((r) => r.slice(x0, x1)).filter((c) => WARM.has(c)).length;
        // the front of the shield (a gold rim and crest) on the right, its rim alone on the left from behind
        expect(gold(front, 14, 22), `front ${a} ${i}`).toBeGreaterThan(8);
        expect(gold(back, 0, 6), `back ${a} ${i}`).toBeGreaterThanOrEqual(4);
        // (from row 15: above it the great pauldron reaches over the rim)
        expect(edge(back, 0, 5, 15), `back ${a} ${i}: no plate in front of the shield`).toBeLessThanOrEqual(2);
        // the blade (bone) at the other edge
        expect(edge(front, 2, 5), `front ${a} ${i}`).toBeGreaterThanOrEqual(5);
        expect(edge(back, 18, 21), `back ${a} ${i}`).toBeGreaterThanOrEqual(5);
      }
  });

  /** Where the visor slit starts: 3 amber / gold pixels in a row with the plate of the helm above and below; null = no slit. */
  const slit = (f: string[][]): [number, number] | null => {
    for (let y = 5; y <= 14; y++)
      for (let x = 0; x < 22; x++)
        if ([0, 1, 2].every((k) => WARM.has(f[y]![x + k]!)) && [0, 1, 2].every((k) => PLATE.has(f[y - 1]![x + k]!)) && [0, 1, 2].some((k) => PLATE.has(f[y + 1]![x + k]!))) return [x, y];
    return null;
  };
  const living = (view: string): [string, string[][]][] =>
    Object.entries(POSES).flatMap(([a, n]) => Array.from({ length: n }, (_, i): [string, string[][]] => [`knight_${a}${view}_${i}`, pixels(`knight_${a}${view}_${i}`)]));

  it('the visor glows in every living frame of the side (he faces right) and the front (on the middle), never from behind', () => {
    for (const [n, f] of living('')) expect([13, 14, 15, 16, 17], n).toContain(slit(f)?.[0]);
    for (const [n, f] of living('_dn')) expect([10, 11], n).toContain(slit(f)?.[0]);
    for (const [n, f] of living('_up')) expect(slit(f), n).toBeNull();
  });

  it('the helm does not jump: in a loop the slit moves at most 1 px from frame to frame', () => {
    for (const a of ['idle', 'run'] as const)
      for (const v of ['', '_dn'])
        for (let i = 0; i < POSES[a]; i++) {
          const [p, q] = [slit(pixels(`knight_${a}${v}_${i}`))!, slit(pixels(`knight_${a}${v}_${(i + 1) % POSES[a]}`))!];
          expect(Math.max(Math.abs(p[0] - q[0]), Math.abs(p[1] - q[1])), `${a}${v} ${i}`).toBeLessThanOrEqual(1);
        }
  });

  it('the sword hangs at the left edge of every front view and at the right edge of every back view', () => {
    // the blade: bone, and its shaded side (moon) to the right of it
    const blade = (f: string[][], x: number): number => f.slice(14, 23).filter((r) => r[x] === BONE && r[x + 1] === MOON).length;
    for (const [n, f] of living('_dn')) expect(Math.max(blade(f, 1), blade(f, 2), blade(f, 3)), n).toBeGreaterThanOrEqual(2);
    for (const [n, f] of living('_up')) expect(blade(f, 19), n).toBeGreaterThanOrEqual(3);
  });

  it('side view: the gold rim of the far shield never blinks out; a parry holds the whole shield out from its first frame', () => {
    const rim = (f: string[][]): number => f.slice(6, 17).filter((r) => r.slice(17).some((c) => WARM.has(c))).length;
    for (const a of ['idle', 'run'] as const)
      for (let i = 0; i < POSES[a]; i++) expect(rim(pixels(`knight_${a}_${i}`)), `${a} ${i}`).toBeGreaterThanOrEqual(4);
    // the pulse starts with the press: the first two frames are shown while it is active
    for (const i of [0, 1, 2]) expect(rim(pixels(`knight_parry_${i}`)), `parry ${i}`).toBeGreaterThanOrEqual(9);
    const warm = (f: string[][], x0: number, x1: number, y0: number, y1: number): number => f.slice(y0, y1).flatMap((r) => r.slice(x0, x1)).filter((c) => WARM.has(c)).length;
    for (const i of [0, 1, 2]) {
      expect(warm(pixels(`knight_parry_dn_${i}`), 8, 16, 8, 20), `front ${i}: before his chest`).toBeGreaterThanOrEqual(20);
      expect(warm(pixels(`knight_parry_up_${i}`), 0, 9, 0, 9), `back ${i}: over his left shoulder`).toBeGreaterThanOrEqual(12);
    }
  });

  it('nothing is cut off at the sides: only an outline or the light of a parry is on the first and the last column', () => {
    for (const v of VIEWS)
      for (const [n, f] of living(v)) if (!n.includes('parry')) expect(f.flatMap((r) => [r[0]!, r[23]!]).filter((c) => c && c !== BG0), n).toEqual([]);
  });
});

/**
 * The legs of the run. The author could not tell how they move in the first version: the shield, the cloak and the tabard
 * covered one of them, both had the same tone and from the front they stood still for two frames of four.
 */
describe('the legs of the run', () => {
  const [STONE_DARK, FOG] = ['262e3d', '1c2330'];
  /** The columns of the legs, without the blade and the shield (in the side view the point of the sword ends right of them). */
  const WINDOW = { '': [1, 19], _dn: [5, 16], _up: [5, 17] } as const;
  type View = keyof typeof WINDOW;
  const plate = (v: View, c: string, x: number): boolean => PLATE.has(c) && x >= WINDOW[v][0] && x <= WINDOW[v][1];
  interface Foot { x0: number; x1: number; sole: number; bone: number; moon: number }
  /** The feet: the plates of the last 4 rows (the last one is outline) that touch each other, from left to right. The outline divides two. */
  const feet = (v: View, i: number): Foot[] => {
    const f = pixels(`knight_run${v}_${i}`);
    const left = new Set([20, 21, 22].flatMap((y) => f[y]!.flatMap((c, x) => (plate(v, c, x) ? [y * 24 + x] : []))));
    const out: Foot[] = [];
    for (const start of left) {
      const own = [start];
      left.delete(start);
      for (const p of own) for (const q of [p - 1, p + 1, p - 24, p + 24]) if (left.delete(q)) own.push(q);
      const [xs, cs] = [own.map((p) => p % 24), own.map((p) => f[Math.floor(p / 24)]![p % 24])];
      out.push({ x0: Math.min(...xs), x1: Math.max(...xs), sole: Math.floor(Math.max(...own) / 24), bone: cs.filter((c) => c === BONE).length, moon: cs.filter((c) => c === MOON).length });
    }
    return out.sort((a, b) => a.x0 - b.x0);
  };
  const lit = (v: View, i: number): Foot => feet(v, i).find((f) => f.bone > 0)!;
  const dark = (v: View, i: number): Foot => feet(v, i).find((f) => f.bone === 0)!;
  const region = (v: View, i: number): string[][] => pixels(`knight_run${v}_${i}`).slice(16);
  /** Only the plates of the legs: no cloth, no sword, no shield. */
  const legs = (v: View, i: number): string[][] => region(v, i).map((r) => r.map((c, x) => (plate(v, c, x) ? c : '')));
  const diff = (a: string[][], b: string[][]): number => a.flatMap((r, y) => r.filter((c, x) => c !== b[y]![x])).length;

  it('two legs in every frame: two feet with a dark gap between them, one lit (bone), one a step darker (moon, no bone)', () => {
    for (const v of VIEWS)
      for (let i = 0; i < 8; i++) {
        const two = feet(v, i);
        expect(two.length, `${v} ${i}: ${JSON.stringify(two)}`).toBe(2);
        expect(two.filter((f) => f.bone >= 2).length, `${v} ${i} lit`).toBe(1);
        expect(two.filter((f) => f.bone === 0 && f.moon >= 2 && f.x1 > f.x0).length, `${v} ${i} dark`).toBe(1);
      }
  });

  it('they move in every frame: the last 8 rows change by 12 pixels or more, the legs alone by 8 (from the front it was 0)', () => {
    for (const v of VIEWS)
      for (let i = 0; i < 8; i++) {
        expect(diff(region(v, i), region(v, (i + 1) % 8)), `${v} ${i}`).toBeGreaterThanOrEqual(12);
        expect(diff(legs(v, i), legs(v, (i + 1) % 8)), `${v} ${i} legs`).toBeGreaterThanOrEqual(8);
      }
  });

  it('side view: a foot on the ground goes back 1 to 4 px a frame, a foot in the air comes forward, never more than 8 px at once', () => {
    // frame i: the near (lit) foot is at phase i of its cycle, the far (dark) one 4 phases on; 0 to 4 on the ground, 5 to 7 in the air
    for (const [foot, first] of [[lit, 0], [dark, 4]] as const) {
      const x = Array.from({ length: 9 }, (_, p) => foot('', (first + p) % 8).x0);
      const sole = Array.from({ length: 8 }, (_, p) => foot('', (first + p) % 8).sole);
      expect(sole.map((y) => y === 22)).toEqual([true, true, true, true, true, false, false, false]);
      for (let p = 0; p < 4; p++) expect(x[p]! - x[p + 1]!, `stance ${x}`).toSatisfy((d: number) => d >= 1 && d <= 4);
      for (let p = 5; p < 8; p++) expect(x[p + 1]! - x[p]!, `swing ${x}`).toSatisfy((d: number) => d >= 1 && d <= 8);
    }
  });

  it('contact (frames 0 and 4): the feet have changed places, and neither frame is the mirror of the other', () => {
    for (const v of VIEWS) {
      // side: the lit near foot strikes in front, then it pushes off behind him; front and back: the left foot, then the right one
      expect([lit(v, 0).x0 > dark(v, 0).x1, lit(v, 4).x0 > dark(v, 4).x1], v).toEqual(v === '' ? [true, false] : [false, true]);
      expect(diff(legs(v, 0), legs(v, 4)), v).toBeGreaterThanOrEqual(20);
      expect(diff(legs(v, 0).map((r) => [...r].reverse()), legs(v, 4)), `${v} mirrored`).toBeGreaterThanOrEqual(20);
    }
    for (const i of [0, 4]) {
      const [back, ahead] = feet('', i);
      expect(ahead!.x0 - back!.x1 - 1, `stride ${i}`).toBeGreaterThanOrEqual(3);
    }
  });

  it('passing (frames 2 and 6): one foot is 2 px off the ground, the other one the next time, and the body is 1 px higher', () => {
    const chest = (v: View, i: number): number => pixels(`knight_run${v}_${i}`).findIndex((r, y) => y > 7 && r.slice(2, 13).filter((c) => WARM.has(c)).length >= 4);
    for (const v of VIEWS) {
      for (const i of [2, 6]) expect(feet(v, i).map((f) => f.sole).sort(), `${v} ${i}`).toEqual([20, 22]);
      if (v === '') continue;
      // the lit foot stands (the left one, then the right one), the dark one is in the air in all 8 frames
      for (let i = 0; i < 8; i++) expect([lit(v, i).sole, dark(v, i).sole < 22, lit(v, i).x0 < dark(v, i).x0], `${v} ${i}`).toEqual([22, true, i < 4]);
    }
    // the gold rim of a pauldron that does not rock in these frames
    expect([chest('_dn', 0) - chest('_dn', 3), chest('_dn', 4) - chest('_dn', 6), chest('_up', 0) - chest('_up', 3), chest('_up', 4) - chest('_up', 6)]).toEqual([1, 1, 1, 1]);
  });

  it('nothing hangs on the feet: cloak, tabard and shield end at least 2 px above the soles', () => {
    for (const v of VIEWS)
      for (let i = 0; i < 8; i++) {
        expect(pixels(`knight_run${v}_${i}`).slice(21).flat().filter((c) => c === STONE_DARK || c === FOG || WARM.has(c)), `${v} ${i}`).toEqual([]);
      }
  });

  it('the hand on the hilt and the guard of the sword stay in sight from the front and from behind', () => {
    for (const [v, x0, x1] of [['_dn', 2, 7], ['_up', 18, 23]] as const)
      for (let i = 0; i < 8; i++) {
        const f = pixels(`knight_run${v}_${i}`).slice(14, 19).map((r) => r.slice(x0, x1));
        const guard = f.map((r) => r.some((c) => WARM.has(c))).lastIndexOf(true);
        expect(guard, `${v} ${i}`).toBeGreaterThan(0);
        expect(f[guard - 1]!.filter((c) => c === BONE).length, `${v} ${i} hand`).toBeGreaterThanOrEqual(1);
      }
  });
});

describe('the wiring', () => {
  it('he is drawn in his own views, with his own shadow and trail; he is still the same hero with the same hurtbox', () => {
    expect(HERO_VIEWS.knight).toMatchObject({ available: true, size: [24, 24], facings: 'dir3', shadow: 'hero_shadow_knight', dashTrail: 'knight_cloak_trail' });
    expect(HERO_IDS).toEqual(['knight', 'wisp']);
    expect(TUNING.hero.radius).toBe(3);
    expect(poseKeys('knight', (k) => k in SPRITES).parry).toEqual({ side: 'knight_parry', down: 'knight_parry_dn', up: 'knight_parry_up' });
  });

  it('the lunge and its trail are played once; the whole lunge fits into the dash', () => {
    const src = readFileSync('src/render/assets.ts', 'utf8');
    const fps = Number(/^ {2}knight_dash: \{ fps: (\d+), loop: false \}/m.exec(src)![1]);
    expect(POSES.dash / fps).toBeLessThanOrEqual(TUNING.dash.durationSeconds + 1e-9);
    expect(src).toMatch(/^ {2}knight_cloak_trail: \{ fps: \d+, loop: false \}/m);
  });

  it('the Wisp, the Mage, the round shadow and the shield bash keep every pixel', () => {
    expect(digest([['wisp_idle', 4], ['wisp_pulse', 3], ['wisp_dash', 2], ['wisp_death', 6]])).toBe('4c4559f84c6abc4823df1252e43ad0ac19f32fa3e7fc368a2118aeddbf5b7b7c');
    const mage = Object.keys(SPRITES).filter((n) => n.startsWith('mage_')).sort();
    expect(digest([...mage, 'hero_shadow', 'knight_bash'].map((n) => [n, SPRITES[n]!.frames] as const))).toBe('ec64272301c83a6353e89ddc41bb6189f603e8707c1c39c6b50daf8cbebed96d');
  });
});

describe('the colours', () => {
  // the art tools need python3 with Pillow and numpy; without them the check cannot run and the test is SKIPPED
  const probe = spawnSync('python3', ['-c', 'import PIL, numpy'], { encoding: 'utf8' });
  const missing = probe.error || probe.status === null ? 'python3 is not installed' : probe.status !== 0 ? 'python3 has no Pillow / numpy (pip install -r tools/requirements.txt)' : '';
  it('the hero colour rule of tools/validate_palette.py holds for every sprite of his, without an exception, and it can fail', ({ skip }) => {
    if (missing) skip(`SKIPPED, the palette rule did not run: ${missing}`);
    const code = `
import sys
sys.path.insert(0, 'tools')
import validate_palette as V
from nglib import spec
names = [n for n in spec.SPRITES if n.startswith('knight_')]
living = {n for n, pose, _ in spec.hero_rows('knight', spec.SPRITES) if pose != 'death'}
for n in names:
    path = 'assets/sprites/' + n + '.png'
    px = V.load(path)
    V.check_pixels(path, px)
    w = spec.SPRITES[n][0]
    for i in range(spec.SPRITES[n][2]):
        V.hero_colours(n + ' ' + str(i), px[:, i * w:(i + 1) * w], set(), V.HERO_WARM_MAX['knight'] if n in living else None)
print(len(names), len(living), V.HERO_WARM_MAX['knight'], V.HERO_LEGACY, V.errors)
px[:4, :4] = (0xd1, 0x2b, 0x3a, 255)
V.hero_colours('red', px, set(), None)
print(len(V.errors))
`;
    const out = spawnSync('python3', ['-c', code], { cwd: new URL('..', import.meta.url), encoding: 'utf8' });
    expect(out.stderr).toBe('');
    expect(out.stdout.trim().split('\n')).toEqual(['15 12 0.22 {} []', '1']);
  }, 60_000);
});
