/**
 * The art of the Wisp (tools/nglib/wisp.py, docs/HERO_ART_SPEC.md): every frame is in the atlas in the size and the number
 * of the contract, it stands on the feet line, no frame repeats its neighbour, the crown floats over the body and lets the
 * flame's tip through, the corona stays small, and the colour rule holds. It is a look only: the hurtbox and every rule are
 * the sim's. (The production draw lists are held by tests/boss_art.test.ts and the look fixtures.)
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import manifest from '../assets/atlas/manifest.json';
import atlas from '../assets/atlas/nightgrave.json';
import { HERO_IDS } from '../src/data/heroes';
import { TUNING } from '../src/data/tuning';
import { FEET_Y, HERO_VIEWS, poseKeys } from '../src/render/heroViews';
import { decode } from './png';

const SPRITES = manifest.sprites as Record<string, { w: number; h: number; frames: number; group: string }>;
const FRAMES = atlas.frames as Record<string, { frame: { x: number; y: number; w: number; h: number }; trimmed: boolean; sourceSize: { w: number; h: number } }>;
const [W, H] = [20, 24];
const POSES = { wisp_idle: 8, wisp_pulse: 4, wisp_dash: 3, wisp_death: 8 } as const;
const STANDING = ['wisp_idle', 'wisp_pulse'] as const;
const WARM = new Set(['ffd86b', 'ffb347', 'ff7a2f']);
const BLACK = new Set(['0b0d12', '12161d', '1c2330', '262e3d']);
const EYES = { wisp_idle: [7, 11], wisp_pulse: [7, 11], wisp_dash: [9, 13] }; // the columns of the two eyes, rows 18-19
const RIM = new Set(['3a4558', '7f93b8']); // only the crown has them

const sheet = decode('assets/atlas/nightgrave.png');
/** One frame as the atlas holds it: '' = transparent, else its colour, row by row. */
function pixels(name: string): string[][] {
  const { x, y, w, h } = FRAMES[name]!.frame;
  return Array.from({ length: h }, (_, j) => Array.from({ length: w }, (_, i) => {
    const at = ((y + j) * sheet.w + x + i) * 4;
    return sheet.px[at + 3] ? sheet.px.toString('hex', at, at + 3) : '';
  }));
}
const frames = (n: keyof typeof POSES): string[][][] => Array.from({ length: POSES[n] }, (_, i) => pixels(`${n}_${i}`));
/** The rows in which a frame has a colour of `set`. */
const rowsOf = (f: string[][], set: Set<string>): number[] => f.flatMap((r, y) => (r.some((c) => set.has(c)) ? [y] : []));

describe('the frames of the Wisp', () => {
  it('every frame of the contract is in the atlas, whole, in its size: one set, no run, no other view, nothing else', () => {
    expect(Object.keys(SPRITES).filter((n) => n.startsWith('wisp_')).sort()).toEqual(Object.keys(POSES).sort());
    for (const [n, count] of Object.entries(POSES)) {
      expect(SPRITES[n], n).toEqual({ w: W, h: H, frames: count, group: 'gameplay' });
      for (let i = 0; i < count; i++) expect(FRAMES[`${n}_${i}`], `${n}_${i}`).toMatchObject({ frame: { w: W, h: H }, trimmed: false, sourceSize: { w: W, h: H } });
      expect(FRAMES[`${n}_${count}`]).toBeUndefined();
    }
    expect(atlas.meta.size).toEqual({ w: 512, h: 2048 });
    expect([sheet.w, sheet.h]).toEqual([512, 2048]);
  });

  it('no frame is a copy of its neighbour (a loop: also from the last to the first)', () => {
    for (const n of Object.keys(POSES) as (keyof typeof POSES)[]) {
      const f = frames(n).map((p) => JSON.stringify(p));
      f.forEach((p, i) => expect(p === f[(i + 1) % f.length], `${n} ${i}`).toBe(false));
    }
  });

  it('it stands on the feet line, its body on the middle of the frame; every frame reaches the bottom row', () => {
    for (const n of STANDING)
      frames(n).forEach((f, i) => {
        expect(f[H - 2]!.filter((c) => WARM.has(c)).length, `${n} ${i} feet`).toBeGreaterThanOrEqual(4);
        expect(f[H - 1]!.filter((c) => c === '0b0d12').length, `${n} ${i} outline`).toBeGreaterThanOrEqual(4);
        for (const y of [17, 18, 19, 20]) {
          const xs = f[y]!.flatMap((c, x) => (WARM.has(c) ? [x] : []));
          expect(Math.abs((xs[0]! + xs.at(-1)!) / 2 - (W - 1) / 2), `${n} ${i} row ${y}`).toBeLessThanOrEqual(0.5);
        }
      });
    for (const n of Object.keys(POSES) as (keyof typeof POSES)[]) frames(n).forEach((f, i) => expect(f[H - 1]!.some(Boolean), `${n} ${i}`).toBe(true));
  });

  it('the true hurtbox lies on the flame, below the crown: the crown promises no bigger body', () => {
    const [cx, cy, r] = [W / 2, H - FEET_Y, TUNING.hero.radius];
    for (const n of ['wisp_idle', 'wisp_pulse', 'wisp_dash'] as const)
      frames(n).forEach((f, i) => {
        // every pixel of the circle is lit body, an eye or the row of the feet
        for (let y = cy - r; y < H - 2; y++)
          for (let x = cx - r; x < cx + r; x++)
            if (Math.hypot(x + 0.5 - cx, y + 0.5 - cy) <= r) expect(WARM.has(f[y]![x]!) || (f[y]![x] === '0b0d12' && EYES[n].includes(x) && (y === 18 || y === 19)), `${n} ${i} ${x},${y}: ${f[y]![x]}`).toBe(true);
        expect(Math.max(...rowsOf(f, RIM)), `${n} ${i}`).toBeLessThan(cy - r - 3);
      });
  });

  it('two dark eyes in every living frame', () => {
    for (const n of ['wisp_idle', 'wisp_pulse', 'wisp_dash'] as const)
      frames(n).forEach((f, i) => {
        // (x 7 and on: in the dash the notches between the streaming lobes are on the left)
        const eyes = f[18]!.flatMap((c, x) => (x >= 7 && c === '0b0d12' && WARM.has(f[18]![x - 1] ?? '') && WARM.has(f[18]![x + 1] ?? '') ? [x] : []));
        expect(eyes.length, `${n} ${i}`).toBe(2);
        for (const x of eyes) expect(f[19]![x]).toBe('0b0d12');
      });
  });
});

describe('the crown', () => {
  it('idle: five spikes with a cool rim, the middle one the tallest; the tip of the flame comes through, 3-4 px above it', () => {
    const tops = new Set<number>();
    frames('wisp_idle').forEach((f, i) => {
      const top = rowsOf(f, RIM)[0]!;
      tops.add(top);
      expect(f[top]!.findIndex((c) => RIM.has(c)), `${i}: the middle spike`).toBe(9);
      expect(f[0]!.flatMap((_, x) => (f.some((r) => RIM.has(r[x]!)) ? [x] : [])), `${i}: the spikes`).toEqual([4, 6, 9, 13, 15]);
      // the tip: the highest warm pixel over the middle of the crown (the corona keeps clear of it)
      const tip = f.findIndex((r) => r.slice(8, 13).some((c) => WARM.has(c)));
      expect(top - tip, `${i}`).toBeGreaterThanOrEqual(3);
      expect(top - tip, `${i}`).toBeLessThanOrEqual(4);
    });
    expect([...tops].sort()).toEqual([4, 5]); // the bob: 1 px
  });

  it('it floats: beside the neck of the flame there is air between the ring and the body', () => {
    frames('wisp_idle').forEach((f, i) => {
      const glow = 7 + rowsOf(f, RIM)[0]!; // the glow line under the ring
      expect(f[glow]!.filter((c) => WARM.has(c)).length, `${i}`).toBeGreaterThanOrEqual(4);
      for (const x of [6, 13]) expect(f[glow + 1]![x] === '' || f[glow + 2]![x] === '', `${i} x ${x}`).toBe(true);
    });
  });

  it('idle: it is black: shades of charcoal and a thin rim', () => {
    frames('wisp_idle').forEach((f, i) => {
      const all = f.slice(4, 12).flat().filter((c) => c && !WARM.has(c));
      expect(all.every((c) => BLACK.has(c) || RIM.has(c)), `${i}`).toBe(true);
      expect(all.filter((c) => RIM.has(c)).length / all.length, `${i}`).toBeLessThan(0.35);
    });
  });

  it('the parry: the five spikes flash gold, the burst is as wide to the left as to the right, then the crown cools', () => {
    const all = frames('wisp_pulse');
    [1, 2, 1].forEach((up, i) => {
      const f = all[i]!;
      expect(rowsOf(f, RIM), `${i}`).toEqual([]);
      // the left edge of every spike, where the cool rim is at rest (the crown jumps `up` px)
      for (const [x, y] of [[4, 8], [6, 8], [9, 6], [9, 8], [13, 8], [15, 9]] as const) expect(f[y - up]![x], `${i} ${x},${y - up}`).toMatch(/^(ffd86b|ffb347)$/);
      // the rays: light over the band of the crown, outside its columns
      const side = (xs: number[]): string[] => f.slice(0, 9 - up).flatMap((r, y) => xs.filter((x) => WARM.has(r[x]!)).map((x) => `${Math.min(x, W - 1 - x)},${y}`)).sort();
      expect(side([16, 17, 18, 19]), `${i} the burst`).toEqual(side([0, 1, 2, 3]));
      expect(side([16, 17, 18, 19]).length > 0 || i === 0, `${i} the burst`).toBe(true);
    });
    expect(rowsOf(all[3]!, RIM).length).toBeGreaterThan(0);
  });

  it('death: the last frame is the shards, apart from each other, and a few embers', () => {
    const f = frames('wisp_death')[7]!;
    // 8-connected pieces of the dark pixels
    const seen = new Set<string>();
    const sizes: number[] = [];
    const dark = (x: number, y: number): boolean => BLACK.has(f[y]?.[x] ?? '') || RIM.has(f[y]?.[x] ?? '');
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        if (!dark(x, y) || seen.has(`${x},${y}`)) continue;
        const todo: [number, number][] = [[x, y]];
        seen.add(`${x},${y}`);
        for (const [a, b] of todo)
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]] as const)
            if (dark(a + dx, b + dy) && !seen.has(`${a + dx},${b + dy}`)) {
              seen.add(`${a + dx},${b + dy}`);
              todo.push([a + dx, b + dy]);
            }
        sizes.push(todo.length);
      }
    expect(sizes.length).toBe(4);
    for (const s of sizes) expect(s).toBeGreaterThanOrEqual(5);
    const embers = f.flat().filter((c) => WARM.has(c)).length;
    expect(embers).toBeGreaterThanOrEqual(3);
    expect(embers).toBeLessThanOrEqual(6);
  });
});

describe('the wiring', () => {
  it('a hero with one set: no run, no front or back; his dash trail is the one he had', () => {
    expect(HERO_IDS).toEqual(['knight', 'wisp']);
    expect(HERO_VIEWS.wisp).toMatchObject({ available: true, size: [W, H], facings: 'omni', dashTrail: 'dash_trail', ghost: null, hitPause: 0, shadow: 'hero_shadow' });
    const keys = poseKeys('wisp', (k) => k in SPRITES);
    for (const [pose, key] of [['idle', 'wisp_idle'], ['run', 'wisp_idle'], ['parry', 'wisp_pulse'], ['dash', 'wisp_dash'], ['death', 'wisp_death']] as const)
      expect(keys[pose]).toEqual({ side: key, down: key, up: key });
  });

  it('the three frames of the dash fill the dash', () => {
    const fps = Number(/^ {2}wisp_dash: \{ fps: (\d+), loop: true \}/m.exec(readFileSync('src/render/assets.ts', 'utf8'))![1]);
    expect(POSES.wisp_dash / fps).toBeCloseTo(0.2, 9);
  });
});

describe('the colours', () => {
  // the art tools need python3 with Pillow and numpy; without them the check cannot run and the test is SKIPPED
  const probe = spawnSync('python3', ['-c', 'import PIL, numpy'], { encoding: 'utf8' });
  const missing = probe.error || probe.status === null ? 'python3 is not installed' : probe.status !== 0 ? 'python3 has no Pillow / numpy (pip install -r tools/requirements.txt)' : '';
  const python = (code: string): string[] => {
    const out = spawnSync('python3', ['-c', code], { cwd: new URL('..', import.meta.url), encoding: 'utf8' });
    expect(out.stderr).toBe('');
    return out.stdout.trim().split('\n');
  };

  it('the hero colour rule of tools/validate_palette.py holds for every frame, its cap is the measured maximum + 1 point, and it can fail', ({ skip }) => {
    if (missing) skip(`SKIPPED, the palette rule did not run: ${missing}`);
    const [first, second] = python(`
import sys
sys.path.insert(0, 'tools')
import validate_palette as V
from nglib import spec
names = [n for n in spec.SPRITES if n.startswith('wisp_')]
living = {n for n, pose, _ in spec.hero_rows('wisp', spec.SPRITES) if pose != 'death'}
cap, most = V.HERO_WARM_MAX['wisp'], 0
for n in names:
    path = 'assets/sprites/' + n + '.png'
    px = V.load(path)
    V.check_pixels(path, px)
    w = spec.SPRITES[n][0]
    for i in range(spec.SPRITES[n][2]):
        f = px[:, i * w:(i + 1) * w]
        V.hero_colours(n + ' ' + str(i), f, set(), cap if n in living else None)
        most = max(most, V.color_share(f, V.HERO_WARM)) if n in living else most
print(len(names), len(living), cap, V.errors, 0.009 < cap - most < 0.011)
px[:4, :4] = (0x9b, 0x6b, 0xff, 255)
V.hero_colours('violet', px, set(), None)
print(len(V.errors))
`);
    expect(first).toBe('4 3 0.688 [] True');
    expect(second).toBe('1');
  }, 60_000);

  it('the corona of the idle loop, in the frames: never more than 6 px, never further than 6 px from the crown', () => {
    const colours = new Set<string>();
    frames('wisp_idle').forEach((f, i) => {
      const crown: [number, number][] = [];
      f.forEach((r, y) => r.forEach((c, x) => RIM.has(c) && crown.push([x, y])));
      const glow = 7 + rowsOf(f, RIM)[0]!;
      // light above the glow line that is not the tip: the tip hangs together from its top, and behind the spikes, where
      // the crown cuts it into pieces, it is all the light between the second spike and the fourth
      const lit = (x: number, y: number): boolean => y >= 0 && y < glow - 1 && WARM.has(f[y]![x] ?? '');
      const start = f.findIndex((r) => r.slice(8, 13).some((c) => WARM.has(c)));
      const tip = new Set(f[start]!.flatMap((c, x) => (x >= 8 && x < 13 && WARM.has(c) ? [`${x},${start}`] : [])));
      for (const at of tip) {
        const [x, y] = at.split(',').map(Number) as [number, number];
        for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) if (lit(x + dx, y + dy)) tip.add(`${x + dx},${y + dy}`);
      }
      const sparks: [number, number][] = [];
      f.forEach((r, y) => r.forEach((c, x) => {
        if (!lit(x, y) || tip.has(`${x},${y}`) || (y >= glow - 7 && x > 6 && x < 13)) return;
        sparks.push([x, y]);
        colours.add(c);
      }));
      expect(sparks.length, `${i}`).toBeGreaterThan(0);
      expect(sparks.length, `${i}`).toBeLessThanOrEqual(6);
      for (const [x, y] of sparks) expect(Math.min(...crown.map(([a, b]) => Math.hypot(a - x, b - y))), `${i} ${x},${y}`).toBeLessThanOrEqual(6);
    });
    expect([...colours].sort()).toEqual([...WARM].sort());
  });
});
