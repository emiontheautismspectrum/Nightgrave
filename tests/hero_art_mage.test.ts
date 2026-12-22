/**
 * The Mage skin's art (stage HERO ART, tools/nglib/mage.py): the frames of docs/HERO_ART_SPEC.md are in the atlas, obey
 * the hero colour rule, stand on the feet line and move; nothing drawn before her changed.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import atlas from '../assets/atlas/nightgrave.json';
import manifest from '../assets/atlas/manifest.json';
import { HERO_IDS } from '../src/data/heroes';
import { HERO_VIEWS } from '../src/render/heroViews';

type Frame = { frame: { x: number; y: number; w: number; h: number }; trimmed: boolean; sourceSize: { w: number; h: number } };
const FRAMES = atlas.frames as Record<string, Frame>;
const SPRITES = manifest.sprites as Record<string, { w: number; h: number; frames: number }>;
const COUNTS = { idle: 6, run: 8, cast: 4, blink: 3 } as const;
const VIEWS = ['', '_dn', '_up'] as const;

/** name -> [w, h, frames]: every sprite of the skin. */
const MAGE: Record<string, [number, number, number]> = {
  ...Object.fromEntries(Object.entries(COUNTS).flatMap(([a, n]) => VIEWS.map((v) => [`mage_${a}${v}`, [16, 24, n]]))),
  mage_death: [16, 24, 8],
  mage_ward: [24, 24, 4],
  mage_blink_flash: [16, 16, 3],
};

/** The atlas pixels (8-bit RGBA, not interlaced: what tools/gen_assets.py writes). */
function decodeAtlas(): { width: number; data: Uint8Array } {
  const file = readFileSync('assets/atlas/nightgrave.png');
  const idat: Buffer[] = [];
  let width = 0;
  let height = 0;
  for (let at = 8; at < file.length; ) {
    const len = file.readUInt32BE(at);
    const type = file.toString('latin1', at + 4, at + 8);
    const body = file.subarray(at + 8, at + 8 + len);
    if (type === 'IHDR') {
      [width, height] = [body.readUInt32BE(0), body.readUInt32BE(4)];
      expect([body[8], body[9], body[12]]).toEqual([8, 6, 0]);
    }
    if (type === 'IDAT') idat.push(body);
    at += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * 4;
  const data = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]!;
    for (let x = 0; x < stride; x++) {
      const a = x >= 4 ? data[y * stride + x - 4]! : 0;
      const b = y ? data[(y - 1) * stride + x]! : 0;
      const c = x >= 4 && y ? data[(y - 1) * stride + x - 4]! : 0;
      const p = a + b - c;
      const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)];
      const paeth = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      data[y * stride + x] = (raw[y * (stride + 1) + 1 + x]! + [0, a, b, (a + b) >> 1, paeth][filter]!) & 255;
    }
  }
  return { width, data };
}

const PNG = decodeAtlas();

/** The RGBA bytes of one frame (the Mage's frames are whole, so the rect is the frame). */
function pixels(key: string): Uint8Array {
  const f = FRAMES[key]!.frame;
  const out = new Uint8Array(f.w * f.h * 4);
  for (let y = 0; y < f.h; y++) out.set(PNG.data.subarray(((f.y + y) * PNG.width + f.x) * 4, ((f.y + y) * PNG.width + f.x + f.w) * 4), y * f.w * 4);
  return out;
}

/** The x of the opaque pixels of row y. */
function opaqueX(key: string, y: number): number[] {
  const px = pixels(key);
  const { w } = FRAMES[key]!.frame;
  return Array.from({ length: w }, (_, x) => x).filter((x) => px[(y * w + x) * 4 + 3] === 255);
}

const framesOf = (name: string): string[] => Array.from({ length: MAGE[name]![2] }, (_, i) => `${name}_${i}`);

describe('Mage art: the atlas', () => {
  it('every sprite of the skin, with the size and the frame count of the spec, whole', () => {
    expect(Object.keys(SPRITES).filter((n) => n.startsWith('mage_')).sort()).toEqual(Object.keys(MAGE).sort());
    let body = 0;
    for (const [n, [w, h, count]] of Object.entries(MAGE)) {
      expect(SPRITES[n], n).toMatchObject({ w, h, frames: count });
      for (const k of framesOf(n)) {
        expect(FRAMES[k], k).toBeDefined();
        expect([FRAMES[k]!.trimmed, FRAMES[k]!.frame.w, FRAMES[k]!.frame.h, FRAMES[k]!.sourceSize.w, FRAMES[k]!.sourceSize.h], k).toEqual([false, w, h, w, h]);
      }
      if (w === 16 && h === 24) body += count;
    }
    expect(body).toBe(71); // docs/HERO_ART_SPEC.md: one set
    expect(atlas.meta.size).toEqual({ w: 512, h: 2048 });
  });

  it('is a skin, not a hero: her view row is available, the replay ids do not know her', () => {
    expect(HERO_VIEWS.mage).toMatchObject({ size: [16, 24], available: true, dashTrail: 'mage_blink_flash' });
    expect(HERO_IDS).toEqual(['knight', 'wisp']);
  });
});

describe('Mage art: the drawing', () => {
  it('stands on the bottom row in every frame but the streak of a blink, which is in the air', () => {
    for (const [n, [, h]] of Object.entries(MAGE)) {
      if (h !== 24 || n === 'mage_ward') continue;
      for (const [i, k] of framesOf(n).entries()) {
        if (n.startsWith('mage_blink') && i === 1) continue;
        expect(opaqueX(k, h - 1).length, k).toBeGreaterThan(0);
      }
    }
  });

  it('the hem is centred under her in every standing view, and the three views are one height', () => {
    for (const a of ['idle', 'run', 'cast'])
      for (const v of VIEWS)
        for (const k of framesOf(`mage_${a}${v}`)) {
          const xs = opaqueX(k, 22);
          expect(Math.abs((xs[0]! + xs[xs.length - 1]!) / 2 - 7.5), k).toBeLessThanOrEqual(1.5);
        }
    const top = (k: string): number => Array.from({ length: 24 }, (_, y) => y).find((y) => opaqueX(k, y).length > 0)!;
    for (let i = 0; i < 6; i++) expect(new Set(VIEWS.map((v) => top(`mage_idle${v}_${i}`))).size, `idle ${i}`).toBe(1);
  });

  /** The RGB of pixel (x, y) as a hex string, or null where the frame is transparent. */
  const at = (k: string, x: number, y: number): string | null => {
    const px = pixels(k);
    const i = (y * FRAMES[k]!.frame.w + x) * 4;
    return px[i + 3] === 255 ? Buffer.from(px.subarray(i, i + 3)).toString('hex') : null;
  };
  const OUTLINE = '0b0d12'; // bg0
  const WARM = ['ffb347', 'ff7a2f', 'ffd86b']; // amber, ember, gold

  it('keeps off the canvas edge: there is only outline or light there, so no standing pose loses its outline', () => {
    for (const a of ['idle', 'run', 'cast'])
      for (const v of VIEWS)
        for (const k of framesOf(`mage_${a}${v}`))
          for (let y = 0; y < 24; y++)
            for (let x = 0; x < 16; x++)
              if (x === 0 || x === 15 || y === 0 || y === 23) expect([null, OUTLINE, ...WARM], `${k} (${x}, ${y})`).toContain(at(k, x, y));
  });

  it('the chest rune shows in every pose seen from the side or the front', () => {
    for (const a of ['idle', 'run', 'cast'])
      for (const v of ['', '_dn'])
        for (const k of framesOf(`mage_${a}${v}`)) {
          let warm = 0;
          for (let y = 11; y <= 13; y++) for (let x = 6; x <= 11; x++) if (WARM.includes(at(k, x, y) ?? '')) warm++;
          expect(warm, k).toBeGreaterThan(0);
        }
  });

  it('no frame is a copy of its neighbour (the loops also across the wrap), and no two views are the same picture', () => {
    for (const n of Object.keys(MAGE)) {
      const fr = framesOf(n).map((k) => Buffer.from(pixels(k)));
      const loop = /_(idle|run)/.test(n) || n === 'mage_ward';
      for (let i = 0; i < fr.length - (loop ? 0 : 1); i++) expect(fr[i]!.equals(fr[(i + 1) % fr.length]!), `${n} ${i}`).toBe(false);
    }
    for (const [a, n] of Object.entries(COUNTS))
      for (let i = 0; i < n; i++) {
        const [side, front, back] = VIEWS.map((v) => Buffer.from(pixels(`mage_${a}${v}_${i}`)));
        const mirrored = Buffer.from(side!);
        for (let y = 0; y < 24; y++) for (let x = 0; x < 16; x++) side!.copy(mirrored, (y * 16 + x) * 4, (y * 16 + 15 - x) * 4, (y * 16 + 16 - x) * 4);
        expect(front!.equals(side!) || back!.equals(side!) || front!.equals(back!) || front!.equals(mirrored) || back!.equals(mirrored), `${a} ${i}`).toBe(false);
      }
  });
});

describe('nothing drawn before her changed', () => {
  it('the Wisp: the same pixels as before the stage', () => {
    const h = createHash('sha256');
    const keys = Object.keys(FRAMES).filter((k) => k.startsWith('wisp_')).sort();
    expect(keys.length).toBe(15);
    for (const k of keys) h.update(k).update(pixels(k));
    expect(h.digest('hex')).toBe('11a161f59f8fc69cdc54f76b168cf64af2e93315597a9b348d077fa1b2c307c5');
  });
});

describe('Mage art: the hero colour rule', () => {
  // the validator needs python3 with Pillow and numpy; without them the check cannot run and the test is SKIPPED
  const probe = spawnSync('python3', ['-c', 'import PIL, numpy'], { encoding: 'utf8' });
  const missing = probe.error || probe.status === null ? 'python3 is not installed' : probe.status !== 0 ? 'python3 has no Pillow / numpy (pip install -r tools/requirements.txt)' : '';

  it('every frame passes the rule of tools/validate_palette.py (palette, accents, the warm cap of the living rows)', ({ skip }) => {
    if (missing) skip(`SKIPPED, tools/validate_palette.py did not run: ${missing}`);
    const script = [
      'import os, sys',
      'sys.path.insert(0, "tools")',
      'import validate_palette as V',
      'living = {n for n, pose, _ in V.spec.hero_rows("mage", V.spec.SPRITES) if pose != "death"}',
      'names = sorted(n for n in V.spec.SPRITES if n.startswith("mage_"))',
      'for n in names:',
      '    px = V.load(os.path.join("assets", "sprites", n + ".png"))',
      '    V.check_pixels(os.path.join(V.ROOT, "assets", "sprites", n + ".png"), px)',
      '    w = V.spec.SPRITES[n][0]',
      '    for i in range(px.shape[1] // w):',
      '        V.hero_colours(f"{n} {i}", px[:, i * w:(i + 1) * w], set(), V.HERO_WARM_MAX["mage"] if n in living else None)',
      'print(len(names), len(living), V.HERO_WARM_MAX["mage"], V.errors)',
    ].join('\n');
    const out = spawnSync('python3', ['-c', script], { cwd: new URL('..', import.meta.url), encoding: 'utf8' });
    expect(out.stderr).toBe('');
    expect(out.stdout.trim()).toBe('15 12 0.12 []');
  }, 120_000);
});
