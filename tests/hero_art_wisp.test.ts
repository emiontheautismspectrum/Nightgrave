/**
 * The art of the Wisp (tools/nglib/wisp.py, docs/HERO_ART_SPEC.md): every frame is in the atlas in the size and the number
 * of the contract, it stands on the feet line, no frame repeats its neighbour, it is SMALL, and its silhouette keeps the rules
 * the author set after he rejected the first pass: curved tongues of unequal height and no shaft through the crown; a tilted
 * tiara of five spikes and no ring. It is a look only: the hurtbox and every rule are the sim's. (The production draw lists
 * are held by tests/boss_art.test.ts and the look fixtures.)
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import manifest from '../assets/atlas/manifest.json';
import atlas from '../assets/atlas/nightgrave.json';
import { heroIds } from '../src/data/heroes';
import { TUNING } from '../src/data/tuning';
import { FEET_Y, HERO_VIEWS, poseKeys } from '../src/render/heroViews';
import { decode } from './png';

const SPRITES = manifest.sprites as Record<string, { w: number; h: number; frames: number; group: string }>;
const FRAMES = atlas.frames as Record<string, { frame: { x: number; y: number; w: number; h: number }; trimmed: boolean; sourceSize: { w: number; h: number } }>;
const [W, H] = [16, 18];
const POSES = { wisp_idle: 8, wisp_pulse: 4, wisp_dash: 3, wisp_death: 8 } as const;
const STANDING = ['wisp_idle', 'wisp_pulse'] as const;
const WARM = new Set(['ffd86b', 'ffb347', 'ff7a2f']);
const BLACK = '0b0d12';
const BONE = 'd9d2c0';
const STONE = '3a4558';
const MOON = '7f93b8';
const RIM = new Set([STONE, MOON]); // of the living frames only the crown has them
const LIVING = ['wisp_idle', 'wisp_pulse', 'wisp_dash'] as const;
const EYES = { wisp_idle: [5, 9], wisp_pulse: [5, 9], wisp_dash: [6, 10] }; // the left column of each eye (2 x 2 px, rows 12-13)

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
        expect(f[H - 1]!.filter((c) => c === BLACK).length, `${n} ${i} outline`).toBeGreaterThanOrEqual(4);
        for (const y of [12, 13, 14, 15]) {
          const xs = f[y]!.flatMap((c, x) => (WARM.has(c) ? [x] : []));
          expect(Math.abs((xs[0]! + xs.at(-1)!) / 2 - (W - 1) / 2), `${n} ${i} row ${y}`).toBeLessThanOrEqual(0.5);
        }
      });
    for (const n of Object.keys(POSES) as (keyof typeof POSES)[]) frames(n).forEach((f, i) => expect(f[H - 1]!.some(Boolean), `${n} ${i}`).toBe(true));
  });

  it('it is small: the body is at most 13 px wide with its outline (the lobes may add 1 px on each side)', () => {
    frames('wisp_idle').forEach((f, i) => {
      for (const y of [12, 13, 14, 15, 16]) expect(f[y]!.filter(Boolean).length, `${i} row ${y}`).toBeLessThanOrEqual(13);
      for (const y of [8, 9, 10, 11]) expect(f[y]!.filter(Boolean).length, `${i} row ${y}`).toBeLessThanOrEqual(15);
    });
  });

  it('the true hurtbox lies on the flame, below the crown: the crown promises no bigger body', () => {
    const [cx, cy, r] = [W / 2, H - FEET_Y, TUNING.hero.radius];
    for (const n of LIVING)
      frames(n).forEach((f, i) => {
        // every pixel of the circle is lit body, an eye or the row of the feet
        for (let y = cy - r; y < H - 2; y++)
          for (let x = cx - r; x < cx + r; x++)
            if (Math.hypot(x + 0.5 - cx, y + 0.5 - cy) <= r) expect(WARM.has(f[y]![x]!) || ((y === 12 || y === 13) && EYES[n].some((e) => x === e || x === e + 1)), `${n} ${i} ${x},${y}: ${f[y]![x]}`).toBe(true);
        expect(Math.max(-1, ...rowsOf(f, RIM)), `${n} ${i}`).toBeLessThan(cy - r - 3);
      });
  });

  it('two dark eyes with a light in their top-left corner in every living frame', () => {
    for (const n of LIVING)
      frames(n).forEach((f, i) => {
        for (const x of EYES[n]) expect([f[12]![x], f[12]![x + 1], f[13]![x], f[13]![x + 1]], `${n} ${i}`).toEqual([BONE, BLACK, BLACK, BLACK]);
        expect(f.flat().filter((c) => c === BONE).length, `${n} ${i}`).toBe(2);
      });
  });
});

describe('the silhouette (the first pass was rejected for it)', () => {
  /** The longest run of neighbours in `xs`. */
  const run = (xs: boolean[]): number => xs.join().split('false').reduce((m, s) => Math.max(m, s.split('true').length - 1), 0);
  /** The lit pixels with a lit neighbour: the flame without the sparks. */
  const flame = (f: string[][]): [number, number][] => f.flatMap((r, y) => r.flatMap((c, x): [number, number][] =>
    (WARM.has(c) && [r[x - 1], r[x + 1], f[y - 1]?.[x], f[y + 1]?.[x]].some((n) => WARM.has(n ?? '')) ? [[x, y]] : [])));

  it('no shaft: in the middle of the crown no upright line of flame, and at rest nothing of it as high as the tallest spike', () => {
    for (const n of LIVING)
      frames(n).forEach((f, i) => {
        for (let x = 5; x <= 9; x++) {
          // in the parry the spikes themselves are lit: the tallest is 4 px, and the black band ends it
          expect(run(f.slice(0, 7).map((r) => WARM.has(r[x]!))), `${n} ${i} column ${x}`).toBeLessThanOrEqual(n === 'wisp_pulse' ? 4 : 3);
          if (n === 'wisp_idle') expect(flame(f).filter(([a, y]) => a === x && y <= rowsOf(f, RIM)[0]!), `${i} column ${x}`).toEqual([]);
        }
      });
  });

  it('the tongues are beside the crown, the left one at least 3 px lower than the right one (no pair of horns), and they sway', () => {
    const [left, right] = [new Set<string>(), new Set<string>()];
    frames('wisp_idle').forEach((f, i) => {
      const px = flame(f);
      const tip = (side: [number, number][]): [number, number] => side.reduce((a, b) => (b[1] < a[1] ? b : a));
      const l = tip(px.filter(([x]) => x < 5));
      const r = tip(px.filter(([x]) => x > 9));
      expect(l[1], `${i} left`).toBeLessThanOrEqual(5);
      expect(r[1], `${i} right`).toBeLessThanOrEqual(1);
      expect(l[1] - r[1], `${i}`).toBeGreaterThanOrEqual(3);
      left.add(l.join());
      right.add(r.join());
    });
    expect(left.size).toBeGreaterThanOrEqual(3);
    expect(right.size).toBeGreaterThanOrEqual(3);
  });

  it('the tongues are curved and wide at the root: no outer edge is an upright line, neither is a post or a horn', () => {
    frames('wisp_idle').forEach((f, i) => {
      const edge = f.slice(0, 8).flatMap((r, y) => {
        const xs = r.flatMap((_, k) => (k > 9 && flame(f).some(([a, b]) => a === k && b === y) ? [k] : []));
        return xs.slice(-1);
      });
      expect(new Set(edge).size, `${i} right ${edge}`).toBeGreaterThanOrEqual(2);
      for (const x of new Set(edge)) expect(run(edge.map((e) => e === x)), `${i} right ${edge}`).toBeLessThanOrEqual(4);
      expect(f[7]!.slice(10, 14).every((c) => WARM.has(c)), `${i} the right root`).toBe(true);
      expect(f[7]!.slice(1, 4).every((c) => WARM.has(c)), `${i} the left root`).toBe(true);
    });
  });

  it('five spikes, 2 px wide at the base, no two neighbours of one height, the tallest off the centre; black with a rim on the left', () => {
    const tops = new Set<number>();
    frames('wisp_idle').forEach((f, i) => {
      const top = rowsOf(f, RIM)[0]!;
      tops.add(top);
      expect(f[top]!.findIndex((c) => RIM.has(c)), `${i}: the tallest`).toBe(5);
      // the bases: rim, black, five times, the two on the right one row lower (the tilt); below them the band is black
      const row = (y: number, from: number, to: number): string => f[top + y]!.slice(from, to).map((c) => (RIM.has(c) ? 's' : c === BLACK ? 'K' : '?')).join('');
      expect([row(3, 3, 9), row(4, 3, 13), row(5, 7, 13)], `${i}`).toEqual(['sKsKsK', 'KKKKKKsKsK', 'KKKKKK']);
      const heights = [3, 5, 7, 9, 11].map((x, k) => top + (k < 3 ? 4 : 5) - f.findIndex((r) => r[x] === MOON));
      expect(heights, `${i}`).toEqual([2, 4, 2, 3, 2]);
      expect(rowsOf(f, RIM).at(-1), `${i}`).toBe(top + 4);
    });
    expect([...tops].sort()).toEqual([0, 1]); // the bob: 1 px
  });

  it('no ring: the crown is tilted, and it floats: air under it, with 2 or 3 single amber pixels and no line of light', () => {
    frames('wisp_idle').forEach((f, i) => {
      const band = rowsOf(f, RIM)[0]! + 4;
      const edge = Array.from({ length: 10 }, (_, k) => (f[band + 1]![3 + k] === BLACK ? 1 : 0));
      expect(edge.slice(-6), `${i} the low side`).toEqual([1, 1, 1, 1, 1, 1]);
      expect(edge[0], `${i} the high side`).toBe(0);
      // the pixels right under the crown, over the head (the ends of the crown reach the tongues)
      const under = [4, 5, 6, 7, 8, 9].map((x) => f[band + 1 + edge[x - 3]!]![x]!);
      expect(under.every((c) => c === '' || c === 'ffb347'), `${i}: ${under}`).toBe(true);
      expect(under.filter(Boolean).length, `${i}`).toBeGreaterThanOrEqual(2);
      expect(under.filter(Boolean).length, `${i}`).toBeLessThanOrEqual(3);
      expect(run(under.map(Boolean)), `${i}`).toBe(1);
    });
  });
});

describe('the other poses', () => {
  it('the parry: the five spikes flash gold over a band that stays black, then the crown cools', () => {
    const all = frames('wisp_pulse');
    for (const f of all) expect(rowsOf(f, RIM)).toEqual([]);
    [0, 1, 2].forEach((i) => {
      for (const [x, y] of [[3, 2], [5, 0], [5, 1], [9, 2], [11, 3]] as const) expect(all[i]![y]![x], `${i} ${x},${y}`).toBe('ffd86b');
    });
    all.forEach((f, i) => {
      // the notches stay black: spikes of light, not a stripe of gold over a stripe of black
      const row = (y: number, from: number, to: number): string => f[y + (i === 3 ? 1 : 0)]!.slice(from, to).map((c) => (WARM.has(c) ? 'G' : c === BLACK ? 'K' : '?')).join('');
      expect([row(3, 3, 9), row(4, 3, 13), row(5, 7, 13)], `${i}`).toEqual(['GKGKGK', 'KKKKKKGKGK', 'KKKKKK']);
    });
    const gold = (f: string[][]): number => f.slice(0, 4).flat().filter((c) => c === 'ffd86b').length;
    expect(gold(all[1]!)).toBeGreaterThan(gold(all[2]!));
    expect(gold(all[2]!)).toBeGreaterThan(gold(all[3]!));
  });

  it('the dash: the crown trails him, and swings by 1 px', () => {
    const x = frames('wisp_dash').map((f) => f[rowsOf(f, RIM)[0]!]!.findIndex((c) => c === MOON));
    expect(x).toEqual([4, 3, 4]); // 5 at rest
  });

  it('death: the last two frames are four shards, apart from each other, each with a light rim, and a few embers', () => {
    for (const i of [6, 7]) {
      const f = frames('wisp_death')[i]!;
      const dark = (x: number, y: number): boolean => [BLACK, STONE, MOON, BONE].includes(f[y]?.[x] ?? '');
      const seen = new Set<string>();
      const pieces: string[][] = []; // 8-connected
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
          if (!dark(x, y) || seen.has(`${x},${y}`)) continue;
          const todo = new Set([`${x},${y}`]);
          for (const at of todo) {
            const [a, b] = at.split(',').map(Number) as [number, number];
            for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) if (dark(a + dx, b + dy)) todo.add(`${a + dx},${b + dy}`);
          }
          for (const at of todo) seen.add(at);
          pieces.push([...todo].map((at) => f[Number(at.split(',')[1])]![Number(at.split(',')[0])]!));
        }
      expect(pieces.length, `${i}`).toBe(4);
      for (const p of pieces) {
        expect(p.length, `${i}`).toBeGreaterThanOrEqual(4);
        expect([p.filter((c) => c === BONE).length, p.filter((c) => c === MOON).length], `${i}`).toEqual([1, 1]);
      }
      const embers = f.flat().filter((c) => WARM.has(c)).length;
      expect(embers).toBeGreaterThanOrEqual(3);
      expect(embers).toBeLessThanOrEqual(5);
    }
  });
});

describe('the wiring', () => {
  it('a hero with one set: no run, no front or back; his dash trail is the one he had', () => {
    expect(heroIds()).toEqual(['knight', 'wisp']);
    expect(HERO_VIEWS.wisp).toMatchObject({ available: true, size: [W, H], facings: 'omni', dashTrail: 'dash_trail', dashLook: null, hitPause: 0, shadow: 'hero_shadow' });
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
    expect(first).toBe('4 3 0.68 [] True');
    expect(second).toBe('1');
  }, 60_000);

  it('the sparks of the idle loop, in the frames: 1 to 4 px, never further than 4 px from the crown', ({ skip }) => {
    if (missing) skip(`SKIPPED: ${missing}`);
    const out = python(`
import sys
sys.path.insert(0, 'tools')
import numpy as np
from nglib import canvas as C, wisp
lit = wisp.idle()
wisp.SPARKS = [{}] * 8
for a, b in zip(lit, wisp.idle()):
    at = np.argwhere(a != b)
    crown = np.argwhere(wisp._crown(dy=-1 if b[0, 5] == C.ci('moon') else 0) != C.T)
    print(len(at), max(np.hypot(*(crown - p).T).min() for p in at))
`);
    expect(out.length).toBe(8);
    for (const line of out) {
      const [n, far] = line.split(' ').map(Number) as [number, number];
      expect(n, line).toBeGreaterThan(0);
      expect(n, line).toBeLessThanOrEqual(4);
      expect(far, line).toBeLessThanOrEqual(4);
    }
  }, 60_000);
});
