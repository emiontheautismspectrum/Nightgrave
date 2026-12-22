/**
 * The art of the Monk (a skin only, tools/nglib/monk.py, docs/HERO_ART_SPEC.md): every frame is in the atlas in the size
 * and the number of the contract, he stands on the feet line, no frame repeats its neighbour, the three views are one man
 * (the light, the beads and the open palm are where they belong), and the colour rule holds. He changes nothing else: no
 * hero, no rule, not a pixel of the Wisp. (The production draw lists are held by tests/boss_art.test.ts.)
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import manifest from '../assets/atlas/manifest.json';
import atlas from '../assets/atlas/nightgrave.json';
import { HERO_IDS } from '../src/data/heroes';
import { HERO_VIEWS, poseKeys, resolveKey } from '../src/render/heroViews';
import { decode } from './png';

const SPRITES = manifest.sprites as Record<string, { w: number; h: number; frames: number; group: string }>;
const FRAMES = atlas.frames as Record<string, { frame: { x: number; y: number; w: number; h: number }; trimmed: boolean; sourceSize: { w: number; h: number } }>;
const POSES = { idle: 6, run: 8, parry: 4, dash: 3 } as const;
const VIEWS = ['', '_dn', '_up'] as const;
const EXPECTED: Record<string, [number, number, number]> = {
  ...Object.fromEntries(VIEWS.flatMap((v) => Object.entries(POSES).map(([a, n]) => [`monk_${a}${v}`, [20, 20, n]]))),
  monk_death: [20, 20, 8],
};
const BONE = 'd9d2c0';
const STONE = '3a4558';
const OUTLINE = '0b0d12';
const LIGHT = new Set(['ffd86b', 'ffb347', 'ff7a2f']);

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

describe('the frames of the Monk', () => {
  it('every frame of the contract is in the atlas, whole, in its size; nothing else has his prefix', () => {
    expect(Object.keys(SPRITES).filter((n) => n.startsWith('monk_')).sort()).toEqual(Object.keys(EXPECTED).sort());
    let body = 0;
    for (const [n, [w, h, frames]] of Object.entries(EXPECTED)) {
      expect(SPRITES[n], n).toEqual({ w, h, frames, group: 'gameplay' });
      if (w === 20 && h === 20) body += frames;
      for (let i = 0; i < frames; i++) expect(FRAMES[`${n}_${i}`], `${n}_${i}`).toMatchObject({ frame: { w, h }, trimmed: false, sourceSize: { w, h } });
      expect(FRAMES[`${n}_${frames}`]).toBeUndefined();
    }
    expect(body).toBe(71);
    expect(atlas.meta.size).toEqual({ w: 512, h: 2048 });
    expect([sheet.w, sheet.h]).toEqual([512, 2048]);
  });

  it('no frame is a copy of its neighbour (a loop: also from the last to the first); no view is another one, mirrored or not', () => {
    for (const [n, [, , frames]] of Object.entries(EXPECTED))
      for (let i = 0; i < frames; i++) expect(same(pixels(`${n}_${i}`), pixels(`${n}_${(i + 1) % frames}`)), `${n} ${i}`).toBe(false);
    for (const [a, frames] of Object.entries(POSES))
      for (let i = 0; i < frames; i++) {
        const [side, front, back] = VIEWS.map((v) => pixels(`monk_${a}${v}_${i}`)) as [string[][], string[][], string[][]];
        const mirror = (f: string[][]): string[][] => f.map((r) => [...r].reverse());
        for (const [p, q] of [[side, front], [side, back], [front, back]] as const) expect(same(p, q) || same(mirror(p), q), `${a} ${i}`).toBe(false);
      }
  });

  it('he stands on the feet line in every frame of idle and parry and to the end of his death; running, he leaves it in frames 3 and 7 only', () => {
    /** Is a sandal on the ground: its dark cloth colour on row 18 with the outline under it on row 19. */
    const stands = (f: string[][]): boolean => f[18]!.some((c, x) => c !== '' && c !== OUTLINE && c !== BONE && x > 1 && x < 18 && f[19]![x] === OUTLINE);
    for (const v of VIEWS) {
      for (const a of ['idle', 'parry'] as const) for (let i = 0; i < POSES[a]; i++) {
        expect(stands(pixels(`monk_${a}${v}_${i}`)), `${a}${v} ${i}`).toBe(true);
        expect(pixels(`monk_${a}${v}_${i}`)[19]!.filter((c) => c === OUTLINE).length, `${a}${v} ${i}`).toBeGreaterThanOrEqual(6);
      }
      for (let i = 0; i < POSES.run; i++) {
        const f = pixels(`monk_run${v}_${i}`);
        expect(stands(f), `run${v} ${i}`).toBe(i !== 3 && i !== 7);
        expect(f[18]!.some(Boolean), `run${v} ${i}: at most 1 px up`).toBe(true);
      }
    }
    for (let i = 0; i < 8; i++) expect(pixels(`monk_death_${i}`)[19]!.some(Boolean), `death ${i}`).toBe(true);
  });

  it('the beads hang from his RIGHT hand: the near one in the side view, left in the front view, right in the back view', () => {
    // a string: bone, stone, bone under each other, dark on both sides (nothing else on him looks like that out there)
    const strings = (f: string[][]): number[] => f.flatMap((r, y) => r.flatMap((c, x) => {
      const dark = (yy: number): boolean => [x - 1, x + 1].every((xx) => !f[yy]?.[xx] || f[yy]![xx] === OUTLINE);
      return c === BONE && f[y + 1]?.[x] === STONE && dark(y + 1) && (f[y + 2]?.[x] === BONE || f[y + 2]?.[x - 1] === BONE || f[y + 2]?.[x + 1] === BONE) ? [x] : [];
    }));
    for (let i = 0; i < POSES.idle; i++) {
      expect(strings(pixels(`monk_idle_dn_${i}`)).some((x) => x <= 4), `front ${i}`).toBe(true);
      expect(strings(pixels(`monk_idle_up_${i}`)).some((x) => x >= 15), `back ${i}`).toBe(true);
      const side = pixels(`monk_idle_${i}`);
      expect([14, 15].some((y) => side[y]![5] === BONE && side[y + 1]![5] === STONE && side[y + 2]![5] === BONE), `side ${i}`).toBe(true);
    }
    // (frame 1 of the dash is half mist)
    for (const i of [0, 2]) {
      expect(strings(pixels(`monk_dash_dn_${i}`)).some((x) => x <= 4), `dash front ${i}`).toBe(true);
      expect(strings(pixels(`monk_dash_up_${i}`)).some((x) => x >= 15), `dash back ${i}`).toBe(true);
    }
  });

  it('the body does not make room for the cloth: head and hips stay near the middle of the frame', () => {
    for (const a of ['idle', 'run', 'parry'] as const)
      for (const v of VIEWS)
        for (let i = 0; i < POSES[a]; i++) {
          const f = pixels(`monk_${a}${v}_${i}`);
          expect(f[12]![9] && f[12]![10] && f[12]![9] !== OUTLINE && f[12]![10] !== OUTLINE, `${a}${v} ${i} hips`).toBeTruthy();
          // the bald skull: the longest run of bone in the rows above the blindfold
          const skull = f[2]!.map((c, x) => (c === BONE ? x : -1)).filter((x) => x >= 6 && x <= 14);
          const mid = (Math.min(...skull) + Math.max(...skull)) / 2;
          expect(Math.abs(mid - 9.5), `${a}${v} ${i} head at ${mid}`).toBeLessThanOrEqual(v === '' ? 2.5 : 1);
        }
  });

  it('the light under the blindfold is his only bright accent: 2 pixels at the head in every living frame', () => {
    for (const [a, frames] of Object.entries(POSES))
      for (const v of VIEWS)
        for (let i = 0; i < frames; i++) {
          const at = pixels(`monk_${a}${v}_${i}`).flatMap((r, y) => r.flatMap((c, x) => (LIGHT.has(c) ? [[x, y] as const] : [])));
          expect(at.length, `${a}${v} ${i}`).toBe(2);
          for (const [x, y] of at) expect(y >= 4 && y <= 7 && x >= 6 && x <= 16, `${a}${v} ${i} at ${x},${y}`).toBe(true);
        }
  });

  it('his cloth streams behind him in the side view and to the right in the front and the back view', () => {
    // the rows of the blindfold's ends, beyond the head on either side
    const beyond = (f: string[][], from: number, to: number): number => f.slice(0, 8).flatMap((r) => r.slice(from, to)).filter((c) => c && c !== OUTLINE).length;
    for (const a of ['idle', 'run'] as const)
      for (let i = 0; i < POSES[a]; i++) {
        const [side, front, back] = VIEWS.map((v) => pixels(`monk_${a}${v}_${i}`)) as [string[][], string[][], string[][]];
        expect(beyond(side, 0, 6) >= 4 && beyond(side, 16, 20) === 0, `${a} side ${i}`).toBe(true);
        for (const f of [front, back]) expect(beyond(f, 14, 20) >= 4 && beyond(f, 0, 4) === 0, `${a} front / back ${i}`).toBe(true);
      }
  });

  it('the parry is an open palm on the side of the aim: forward, towards the viewer, raised beyond the shoulder', () => {
    const bone = (f: string[][], x0: number, y0: number, x1: number, y1: number): number => f.slice(y0, y1 + 1).flatMap((r) => r.slice(x0, x1 + 1)).filter((c) => c === BONE).length;
    for (const i of [1, 2]) {
      expect(bone(pixels(`monk_parry_${i}`), 15, 6, 19, 12), `side ${i}`).toBeGreaterThanOrEqual(6);
      expect(bone(pixels(`monk_parry_dn_${i}`), 8, 8, 12, 12), `front ${i}`).toBeGreaterThanOrEqual(17);
      expect(bone(pixels(`monk_parry_up_${i}`), 1, 2, 5, 6), `back ${i}`).toBeGreaterThanOrEqual(5);
    }
  });
});

describe('the wiring', () => {
  it('the skin is available with views of his own, and stays a skin: no hero', () => {
    expect(HERO_VIEWS.monk).toMatchObject({ available: true, size: [20, 20], facings: 'dir3', dashTrail: 'knight_cloak_trail' }); // (gray: the plain trail is a flame)
    expect(HERO_IDS).toEqual(['knight', 'wisp']);
    const has = (k: string): boolean => k in SPRITES;
    expect(poseKeys('monk', has).parry).toEqual({ side: 'monk_parry', down: 'monk_parry_dn', up: 'monk_parry_up' });
    expect(resolveKey('monk', 'death', 'up', has)).toBe('monk_death');
  });

  it('the whole mist-step fits into the 0.2 s of a dash and is played once', () => {
    const fps = Number(/^ {2}monk_dash: \{ fps: (\d+), loop: false \}/m.exec(readFileSync('src/render/assets.ts', 'utf8'))![1]);
    expect(POSES.dash / fps).toBeLessThanOrEqual(0.2 + 1e-9);
  });

  it('the Wisp keeps every pixel', () => {
    const h = createHash('sha256');
    for (const [n, frames] of [['idle', 4], ['pulse', 3], ['dash', 2], ['death', 6]] as const) for (let i = 0; i < frames; i++) h.update(JSON.stringify(pixels(`wisp_${n}_${i}`)));
    expect(h.digest('hex')).toBe('4c4559f84c6abc4823df1252e43ad0ac19f32fa3e7fc368a2118aeddbf5b7b7c');
  });
});

describe('the colours', () => {
  // the art tools need python3 with Pillow and numpy; without them the check cannot run and the test is SKIPPED
  const probe = spawnSync('python3', ['-c', 'import PIL, numpy'], { encoding: 'utf8' });
  const missing = probe.error || probe.status === null ? 'python3 is not installed' : probe.status !== 0 ? 'python3 has no Pillow / numpy (pip install -r tools/requirements.txt)' : '';
  it("the hero colour rule of tools/validate_palette.py holds for every sprite of his, and it can fail", ({ skip }) => {
    if (missing) skip(`SKIPPED, the palette rule did not run: ${missing}`);
    const code = `
import sys
sys.path.insert(0, 'tools')
import numpy as np
from PIL import Image
import validate_palette as V
from nglib import spec
names = [n for n in spec.SPRITES if n.startswith('monk_')]
living = {n for n, pose, _ in spec.hero_rows('monk', spec.SPRITES) if pose != 'death'}
for n in names:
    path = 'assets/sprites/' + n + '.png'
    px = V.load(path)
    V.check_pixels(path, px)
    w = spec.SPRITES[n][0]
    for i in range(spec.SPRITES[n][2]):
        V.hero_colours(n + ' ' + str(i), px[:, i * w:(i + 1) * w], set(), V.HERO_WARM_MAX['monk'] if n in living else None)
print(len(names), len(living), V.HERO_WARM_MAX['monk'], V.errors)
px[:4, :4] = (0x9b, 0x6b, 0xff, 255)
V.hero_colours('violet', px, set(), None)
print(len(V.errors))
`;
    const out = spawnSync('python3', ['-c', code], { cwd: new URL('..', import.meta.url), encoding: 'utf8' });
    expect(out.stderr).toBe('');
    expect(out.stdout.trim().split('\n')).toEqual(['13 12 0.06 []', '1']);
  }, 60_000);
});
