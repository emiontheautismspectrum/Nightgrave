/**
 * The art of the Mage (a skin only, tools/nglib/mage.py, docs/HERO_ART_SPEC.md): every frame is in the atlas in the size
 * and the number of the contract, she stands on the feet line, no frame repeats its neighbour, and the colour rule holds.
 * She changes nothing else: no hero, no rule, not a pixel of the Wisp. (The production draw lists are held by
 * tests/boss_art.test.ts and the look fixtures.)
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import manifest from '../assets/atlas/manifest.json';
import atlas from '../assets/atlas/nightgrave.json';
import { HERO_IDS } from '../src/data/heroes';
import { HERO_VIEWS, poseKeys, resolveKey } from '../src/render/heroViews';

const SPRITES = manifest.sprites as Record<string, { w: number; h: number; frames: number; group: string }>;
const FRAMES = atlas.frames as Record<string, { frame: { x: number; y: number; w: number; h: number }; trimmed: boolean; sourceSize: { w: number; h: number } }>;
const POSES = { idle: 6, run: 8, cast: 4, blink: 3 } as const;
const VIEWS = ['', '_dn', '_up'] as const;
const EXPECTED: Record<string, [number, number, number]> = {
  ...Object.fromEntries(VIEWS.flatMap((v) => Object.entries(POSES).map(([a, n]) => [`mage_${a}${v}`, [16, 24, n]]))),
  mage_death: [16, 24, 8], mage_ward: [24, 24, 4], mage_blink_flash: [16, 16, 3],
};

/** The decoded pixels of a PNG as tools/gen_assets.py writes it: 8 bit RGBA, not interlaced. */
function decode(path: string): { w: number; h: number; px: Buffer } {
  const b = readFileSync(path);
  const [w, h] = [b.readUInt32BE(16), b.readUInt32BE(20)];
  expect([...b.subarray(24, 29)], path).toEqual([8, 6, 0, 0, 0]);
  const idat: Buffer[] = [];
  for (let at = 8; at < b.length; at += b.readUInt32BE(at) + 12) if (b.toString('latin1', at + 4, at + 8) === 'IDAT') idat.push(b.subarray(at + 8, at + 8 + b.readUInt32BE(at)));
  const raw = inflateSync(Buffer.concat(idat));
  const row = w * 4;
  const px = Buffer.alloc(row * h);
  for (let y = 0; y < h; y++) {
    const type = raw[y * (row + 1)]!;
    for (let i = 0; i < row; i++) {
      const a = i >= 4 ? px[y * row + i - 4]! : 0;
      const up = y ? px[(y - 1) * row + i]! : 0;
      const c = i >= 4 && y ? px[(y - 1) * row + i - 4]! : 0;
      const [pa, pb, pc] = [Math.abs(up - c), Math.abs(a - c), Math.abs(a + up - 2 * c)];
      const pred = [0, a, up, (a + up) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? up : c][type]!;
      px[y * row + i] = raw[y * (row + 1) + 1 + i]! + pred;
    }
  }
  return { w, h, px };
}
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

describe('the frames of the Mage', () => {
  it('every frame of the contract is in the atlas, whole, in its size; nothing else has her prefix', () => {
    expect(Object.keys(SPRITES).filter((n) => n.startsWith('mage_')).sort()).toEqual(Object.keys(EXPECTED).sort());
    let body = 0;
    for (const [n, [w, h, frames]] of Object.entries(EXPECTED)) {
      expect(SPRITES[n], n).toEqual({ w, h, frames, group: 'gameplay' });
      if (w === 16 && h === 24) body += frames;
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
        const [side, front, back] = VIEWS.map((v) => pixels(`mage_${a}${v}_${i}`)) as [string[][], string[][], string[][]];
        const mirror = (f: string[][]): string[][] => f.map((r) => [...r].reverse());
        for (const [p, q] of [[side, front], [side, back], [front, back]] as const) expect(same(p, q) || same(mirror(p), q), `${a} ${i}`).toBe(false);
      }
  });

  it('she stands on the feet line in every frame of idle, run and cast, and to the end of her death', () => {
    for (const a of ['idle', 'run', 'cast'] as const)
      for (const v of VIEWS)
        for (let i = 0; i < POSES[a]; i++) {
          const f = pixels(`mage_${a}${v}_${i}`);
          // the hem (bone) on the row above, its outline (bg0) under it
          expect(f[22]!.filter((c) => c === 'd9d2c0').length, `${a}${v} ${i} hem`).toBeGreaterThanOrEqual(6);
          expect(f[23]!.filter((c) => c === '0b0d12').length, `${a}${v} ${i} outline`).toBeGreaterThanOrEqual(4);
        }
    for (let i = 0; i < 8; i++) expect(pixels(`mage_death_${i}`)[23]!.some(Boolean), `death ${i}`).toBe(true);
  });

  it('the body does not make room for the staff: her waist and hips stay on the middle of the frame', () => {
    for (const a of ['idle', 'run', 'cast'] as const)
      for (const v of VIEWS)
        for (let i = 0; i < POSES[a]; i++) {
          const f = pixels(`mage_${a}${v}_${i}`);
          // in the cast she bows and the free sleeve hangs into row 16: that row is an arm there, not her waist
          for (const y of a === 'cast' ? [17, 18] : [16, 17, 18]) {
            // the run of drawn pixels through the middle, without the outline: the hips
            let [x0, x1] = [8, 8];
            const body = (x: number): boolean => f[y]![x] !== '' && f[y]![x] !== '0b0d12' && f[y]![x] !== undefined;
            expect(body(7) && body(8), `${a}${v} ${i} row ${y}`).toBe(true);
            while (body(x0 - 1)) x0--;
            while (body(x1 + 1)) x1++;
            expect(Math.abs((x0 + x1) / 2 - 7.5), `${a}${v} ${i} row ${y}: ${x0}-${x1}`).toBeLessThanOrEqual(1);
          }
        }
  });

  it('the staff is in her RIGHT hand: right of a side view facing right, left in the front view, right in the back view', () => {
    const orb = new Set(['ffd86b', 'ffb347', 'ff7a2f']);
    for (const [v, right] of [['', true], ['_dn', false], ['_up', true]] as const)
      for (const a of ['idle', 'run', 'cast'] as const)
        for (let i = 0; i < POSES[a]; i++) {
          const top = pixels(`mage_${a}${v}_${i}`).slice(0, 7).flatMap((r) => r.flatMap((c, x) => (orb.has(c) ? [x] : [])));
          expect(top.length, `${a}${v} ${i}`).toBeGreaterThanOrEqual(4);
          for (const x of top) expect(right ? x >= 12 : x <= 2, `${a}${v} ${i} x ${x}`).toBe(true);
        }
  });
});

describe('the wiring', () => {
  it('the skin is available with views of her own, and stays a skin: no hero', () => {
    expect(HERO_VIEWS.mage).toMatchObject({ available: true, size: [16, 24], facings: 'dir3', dashTrail: 'mage_blink_flash' });
    expect(HERO_IDS).toEqual(['knight', 'wisp']);
    const has = (k: string): boolean => k in SPRITES;
    expect(poseKeys('mage', has).parry).toEqual({ side: 'mage_cast', down: 'mage_cast_dn', up: 'mage_cast_up' });
    expect(resolveKey('mage', 'death', 'up', has)).toBe('mage_death');
  });

  it('a dash trail is played ONCE and then removed: its row says so (an effect without a row would loop for ever)', () => {
    const src = readFileSync('src/render/assets.ts', 'utf8');
    expect(src).toMatch(/^ {2}mage_blink_flash: \{ fps: \d+, loop: false \}/m);
    const fps = Number(/^ {2}mage_blink: \{ fps: (\d+), loop: false \}/m.exec(src)![1]);
    expect(POSES.blink / fps).toBeLessThanOrEqual(0.2 + 1e-9); // the whole blink fits into the dash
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
  it("the hero colour rule of tools/validate_palette.py holds for every sprite of hers, and it can fail", ({ skip }) => {
    if (missing) skip(`SKIPPED, the palette rule did not run: ${missing}`);
    const code = `
import sys
sys.path.insert(0, 'tools')
import numpy as np
from PIL import Image
import validate_palette as V
from nglib import spec
names = [n for n in spec.SPRITES if n.startswith('mage_')]
living = {n for n, pose, _ in spec.hero_rows('mage', spec.SPRITES) if pose != 'death'}
for n in names:
    path = 'assets/sprites/' + n + '.png'
    px = V.load(path)
    V.check_pixels(path, px)
    w = spec.SPRITES[n][0]
    for i in range(spec.SPRITES[n][2]):
        V.hero_colours(n + ' ' + str(i), px[:, i * w:(i + 1) * w], set(), V.HERO_WARM_MAX['mage'] if n in living else None)
print(len(names), len(living), V.HERO_WARM_MAX['mage'], V.errors)
px[:4, :4] = (0x9b, 0x6b, 0xff, 255)
V.hero_colours('violet', px, set(), None)
print(len(V.errors))
`;
    const out = spawnSync('python3', ['-c', code], { cwd: new URL('..', import.meta.url), encoding: 'utf8' });
    expect(out.stderr).toBe('');
    expect(out.stdout.trim().split('\n')).toEqual(['15 12 0.12 []', '1']);
  }, 60_000);
});
