/**
 * The art of the Monk (a skin only, tools/nglib/monk.py, docs/HERO_ART_SPEC.md): every frame is in the atlas in the size
 * and the number of the contract, he stands on the feet line, no frame repeats its neighbour, the three views are one man
 * (the light, the drape, the beads and the open palm are where they belong), he is a monk and no ninja (a bald skull with
 * only a band, a robe that hides the legs, ash and not navy), and the colour rule holds. He changes nothing else: no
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
const MOON = '7f93b8';
const STONE = '3a4558';
const STONE_DARK = '262e3d';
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

  it('he stands on the feet line: a dark sole with its outline in every frame of idle, run and parry; the death ends on it', () => {
    // (the feet line itself holds only the outline of the soles, 3 pixels of it at least, or mist in the dash)
    const stands = (f: string[][]): boolean => f[18]!.some((c, x) => c === STONE_DARK && x > 1 && x < 18 && f[19]![x] === OUTLINE) && f[19]!.filter((c) => c === OUTLINE).length >= 3;
    for (const v of VIEWS)
      for (const a of ['idle', 'run', 'parry'] as const)
        for (let i = 0; i < POSES[a]; i++) expect(stands(pixels(`monk_${a}${v}_${i}`)), `${a}${v} ${i}`).toBe(true);
    for (const v of VIEWS)
      for (const [a, frames] of Object.entries(POSES))
        for (let i = 0; i < frames; i++) expect(pixels(`monk_${a}${v}_${i}`)[19]!.filter((c) => c === BONE || c === MOON), `${a}${v} ${i}: nothing pale on the feet line`).toEqual([]);
    for (let i = 0; i < 8; i++) expect(pixels(`monk_death_${i}`)[19]!.some(Boolean), `death ${i}`).toBe(true);
  });

  /** The first row of the head: the first with four bone pixels side by side in the middle columns. */
  const crown = (f: string[][]): number => f.findIndex((r) => r.slice(6, 17).map((c) => (c === BONE ? 'B' : '.')).join('').includes('BBBB'));

  it('a bald skull with only a band: above the blindfold there is skin and nothing else, at most 7 pixels wide with its outline whole: no wrap, no hood, no horn', () => {
    for (const a of ['idle', 'run', 'parry'] as const)
      for (const v of VIEWS)
        for (let i = 0; i < POSES[a]; i++) {
          const f = pixels(`monk_${a}${v}_${i}`);
          const top = crown(f);
          expect(top, `${a}${v} ${i}`).toBeLessThanOrEqual(3);
          for (let y = top; y < top + 3; y++) {
            // the whole width inside the outline is skin (its shade is moon)
            const row = f[y]!, end = (x: number, d: number): number => (row[x + d] === BONE || row[x + d] === MOON ? end(x + d, d) : x);
            expect(row[10], `${a}${v} ${i} row ${y}`).toBe(BONE);
            const [l, r] = [end(10, -1), end(10, 1)];
            expect(r - l + 1 >= 4 && r - l + 1 <= 7 && row[l - 1] === OUTLINE && row[r + 1] === OUTLINE, `${a}${v} ${i} row ${y}: ${l} ... ${r}`).toBe(true);
          }
          const band = f[top + 3]!.slice(7, 14);
          expect(band.includes(STONE) && band.some((c) => c === BONE || c === MOON), `${a}${v} ${i} band`).toBe(true);
        }
  });

  it('a long loose robe hides the legs: the hem is at least 9 pixels wide and closed in the middle, in every frame of idle, run and parry', () => {
    for (const a of ['idle', 'run', 'parry'] as const)
      for (const v of VIEWS)
        for (let i = 0; i < POSES[a]; i++) {
          const f = pixels(`monk_${a}${v}_${i}`);
          const cloth = f[16]!.map((c, x) => (c && c !== OUTLINE ? x : -1)).filter((x) => x >= 0);
          expect(Math.max(...cloth) - Math.min(...cloth) + 1, `${a}${v} ${i}`).toBeGreaterThanOrEqual(9);
          expect(f[16]!.slice(7, 13).every((c) => c && c !== OUTLINE), `${a}${v} ${i}: no gap between two legs`).toBe(true);
        }
  });

  it('ash, not navy: he is clearly lighter and grayer than the Mage in every view', () => {
    const body = (name: string): string[] => pixels(name).flat().filter((c) => c && c !== OUTLINE);
    const linear = (v: number): number => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    const channel = (c: string, k: number): number => parseInt(c.slice(2 * k, 2 * k + 2), 16) / 255;
    const mean = (px: string[], f: (c: string) => number): number => px.reduce((n, c) => n + f(c), 0) / px.length;
    const light = (px: string[]): number => mean(px, (c) => 0.2126 * linear(channel(c, 0)) + 0.7152 * linear(channel(c, 1)) + 0.0722 * linear(channel(c, 2)));
    const dark = (px: string[]): number => mean(px, (c) => (c === STONE || c === STONE_DARK || c === '1c2330' ? 1 : 0));
    for (const v of VIEWS) {
      const monk = body(`monk_idle${v}_0`), mage = body(`mage_idle${v}_0`);
      expect(light(monk) / light(mage), `idle${v}: lighter`).toBeGreaterThanOrEqual(1.25);
      expect(dark(monk), `idle${v}: less dark cloth`).toBeLessThan(dark(mage) - 0.05);
      const rgb = [0, 1, 2].map((k) => mean(monk, (c) => channel(c, k)));
      expect((Math.max(...rgb) - Math.min(...rgb)) / Math.max(...rgb), `idle${v}: from afar a neutral gray`).toBeLessThanOrEqual(0.06);
    }
  });

  it('the beads hang from his RIGHT hand: the near one in the side view, left in the front view, right in the back view', () => {
    // the loop: beads above, left and right of a dark gap (the lowest swings)
    const loops = (f: string[][]): number[] => f.flatMap((r, y) => r.flatMap((c, x) => (y > 11 && c === OUTLINE && f[y - 1]![x] === BONE && r[x - 1] === BONE && r[x + 1] === BONE ? [x] : [])));
    for (const a of ['idle', 'run'] as const)
      for (let i = 0; i < POSES[a]; i++) {
        const [side, front, back] = VIEWS.map((v) => loops(pixels(`monk_${a}${v}_${i}`))) as [number[], number[], number[]];
        expect(side.some((x) => x >= 5 && x <= 9), `${a} side ${i}: ${side}`).toBe(true);
        expect(front, `${a} front ${i}`).toContain(3);
        expect(back, `${a} back ${i}`).toContain(16);
      }
    // the settled ends of the parry and the dash hold the loop, too; while the palm is out it is a strand of 3 on the wrist
    for (const v of VIEWS) {
      for (const n of [`parry${v}_0`, `parry${v}_3`, `dash${v}_0`, `dash${v}_2`]) expect(loops(pixels(`monk_${n}`)).length, n).toBeGreaterThanOrEqual(1);
      const [x0, x1, y0, y1] = v === '' ? [11, 16, 10, 14] : v === '_dn' ? [1, 5, 13, 18] : [16, 19, 9, 14];
      for (const i of [1, 2]) {
        const beads = pixels(`monk_parry${v}_${i}`).slice(y0, y1 + 1).flatMap((r, y, box) => r.slice(x0, x1 + 1).filter((c, x) => c === BONE && [r[x0 + x - 1], box[y - 1]?.[x0 + x]].some((n) => n === OUTLINE)));
        expect(beads.length, `parry${v} ${i}: the strand`).toBeGreaterThanOrEqual(2);
      }
    }
  });

  it('the robe lies over his LEFT shoulder, the right one is bare: right / left in the front view, left / right in the back view, behind the arm in the side view', () => {
    const skin = (f: string[][], y: number, x0: number, x1: number): number => f[y]!.slice(x0, x1 + 1).filter((c) => c === BONE).length;
    for (const a of ['idle', 'run', 'dash'] as const)
      for (let i = 0; i < POSES[a]; i++) {
        const front = pixels(`monk_${a}_dn_${i}`), back = pixels(`monk_${a}_up_${i}`);
        const f = crown(front) + 7, b = crown(back) + 7; // the row under the shoulders
        expect(skin(front, f, 3, 8) >= (a === 'dash' && i === 1 ? 3 : 4) && skin(front, f, 13, 15) === 0, `${a} front ${i}`).toBe(true);
        expect(skin(back, b, 11, 16) >= 3 && skin(back, b, 4, 7) === 0, `${a} back ${i}`).toBe(true);
        if (a === 'dash' && i === 1) continue; // (mist)
        const side = pixels(`monk_${a}_${i}`), s = crown(side) + 6;
        const cloth = [0, 1, 2, 3].map((k) => side[s + k]!.slice(5, 10).filter((c) => c === STONE || c === MOON || c === STONE_DARK).length);
        expect(cloth.filter((n) => n >= 1).length, `${a} side ${i}: ${cloth}`).toBe(4);
      }
  });

  it('the body does not make room for the cloth: head and hips stay near the middle of the frame', () => {
    for (const a of ['idle', 'run', 'parry'] as const)
      for (const v of VIEWS)
        for (let i = 0; i < POSES[a]; i++) {
          const f = pixels(`monk_${a}${v}_${i}`);
          const hips = f[14]!.map((c, x) => (c && c !== OUTLINE ? x : -1)).filter((x) => x >= 5 && x <= 14); // (under the palm of the front parry)
          expect(Math.abs((Math.min(...hips) + Math.max(...hips)) / 2 - 9.5), `${a}${v} ${i} hips ${hips}`).toBeLessThanOrEqual(1.5);
          const skull = f[crown(f) + 1]!.map((c, x) => (c === BONE ? x : -1)).filter((x) => x >= 6 && x <= (v === '' ? 14 : 12));
          const mid = (Math.min(...skull) + Math.max(...skull)) / 2;
          expect(Math.abs(mid - 9.5), `${a}${v} ${i} head at ${mid}`).toBeLessThanOrEqual(v === '' ? 2 : 0);
        }
  });

  it('the light under the blindfold is his only warm colour: 4 pixels at the eyes (from behind 1, at the knot), in idle also a glint that runs along the band', () => {
    for (const [a, frames] of Object.entries(POSES))
      for (const v of VIEWS) {
        const glints = new Set<number>();
        for (let i = 0; i < frames; i++) {
          const f = pixels(`monk_${a}${v}_${i}`);
          const top = crown(f);
          const at = f.flatMap((r, y) => r.flatMap((c, x) => (LIGHT.has(c) ? [[x, y] as const] : [])));
          const eyes = at.filter(([, y]) => y === top + 4 || (a === 'dash' && y === top + 5)), glint = at.filter(([, y]) => y === top + 3);
          expect([eyes.length, glint.length, at.length], `${a}${v} ${i}`).toEqual(((n: number, g: number) => [n, g, n + g])(v === '_up' ? (a === 'dash' && i === 1 ? 2 : 1) : 4, a === 'idle' ? 1 : 0)); // (a line of 2 in the mist)
          for (const [x] of glint) glints.add(x);
        }
        if (a === 'idle') expect(glints.size, `idle${v}: the glint moves`).toBeGreaterThanOrEqual(5);
      }
  });

  it('his cloth streams behind him in the side view and to the right in the front and the back view', () => {
    // the rows of the ends of the blindfold, beyond the head on either side
    const beyond = (f: string[][], from: number, to: number): number => f.slice(0, 8).flatMap((r) => r.slice(from, to)).filter((c) => c && c !== OUTLINE).length;
    for (const a of ['idle', 'run'] as const)
      for (let i = 0; i < POSES[a]; i++) {
        const [side, front, back] = VIEWS.map((v) => pixels(`monk_${a}${v}_${i}`)) as [string[][], string[][], string[][]];
        expect(beyond(side, 0, 6) >= 4 && beyond(side, 16, 20) === 0, `${a} side ${i}`).toBe(true);
        for (const f of [front, back]) expect(beyond(f, 15, 20) >= 4 && beyond(f, 0, 4) === 0, `${a} front / back ${i}`).toBe(true);
      }
  });

  it('the parry is an open palm on the side of the aim, with the shock in the air: forward, towards the viewer, raised beyond the shoulder', () => {
    // the shock: pale or gray pixels in the free air beyond the palm, a broken ring and no bow (no 5 in a column)
    const shock = (f: string[][], x0: number, y0: number, x1: number, y1: number): number => f.slice(y0, y1 + 1).flatMap((r) => r.slice(x0, x1 + 1)).filter((c) => c === BONE || c === MOON || c === STONE).length;
    const bow = (f: string[][]): boolean => [17, 18, 19].some((x) => f.some((_, y) => [0, 1, 2, 3, 4].every((k) => f[y + k]?.[x] === BONE)));
    const bone = (f: string[][], x0: number, y0: number, x1: number, y1: number): number => f.slice(y0, y1 + 1).flatMap((r) => r.slice(x0, x1 + 1)).filter((c) => c === BONE).length;
    for (const i of [1, 2]) {
      const [side, front, back] = VIEWS.map((v) => pixels(`monk_parry${v}_${i}`)) as [string[][], string[][], string[][]];
      expect(bone(side, 15, 6, 16, 10), `side ${i}`).toBeGreaterThanOrEqual(6);
      expect(shock(side, 18, 0, 19, 14), `side ${i}: the shock`).toBeGreaterThanOrEqual(5);
      expect(bow(side), `side ${i}: a ring, no bow`).toBe(false);
      expect(bone(front, 4, 9, 10, 13), `front ${i}`).toBeGreaterThanOrEqual(20);
      expect(shock(front, 0, 4, 2, 15), `front ${i}: the shock`).toBeGreaterThanOrEqual(4);
      expect(bone(back, 14, 4, 17, 7), `back ${i}`).toBeGreaterThanOrEqual(9);
      expect(shock(back, 14, 0, 19, 2), `back ${i}: the shock`).toBeGreaterThanOrEqual(3);
    }
  });

  it('the middle of the dash is mist: much more loose gray behind him than in the frame before', () => {
    // all the stone on the side he comes from, compared with the frame before
    const loose = (f: string[][], from: (x: number, y: number) => boolean): number => f.flatMap((r, y) => r.filter((c, x) => c === STONE && from(x, y))).length;
    const sides = [(x: number) => x < 9, (_x: number, y: number) => y < 5, (_x: number, y: number) => y > 12] as const;
    VIEWS.forEach((v, k) => {
      const [before, mid] = [0, 1].map((i) => loose(pixels(`monk_dash${v}_${i}`), sides[k]!)) as [number, number];
      expect(mid, `dash${v}: ${before} -> ${mid}`).toBeGreaterThanOrEqual(before + 12);
    });
  });

  it('the blindfold and the beads are the last of him', () => {
    for (const i of [6, 7]) {
      const f = pixels(`monk_death_${i}`);
      expect(f.flat().some((c) => LIGHT.has(c)), `death ${i}: the light is out`).toBe(false);
      expect(f[17]![17] === OUTLINE && f[17]![16] === BONE && f[17]![18] === BONE, `death ${i}: the beads on the ground`).toBe(true);
      // the blindfold: a pale strip under its own outline, left of the beads
      const strip = f.some((r, y) => /[BM]{3}/.test(r.slice(0, 13).map((c, x) => ((c === BONE || c === MOON) && [f[y - 1]?.[x], f[y - 1]?.[x - 1]].includes(OUTLINE) ? (c === BONE ? 'B' : 'M') : '.')).join('')));
      expect(strip, `death ${i}: the blindfold`).toBe(true);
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
