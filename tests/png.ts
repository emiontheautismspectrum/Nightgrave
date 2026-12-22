/** Reads the generated PNGs back in the tests (no dependency). Not part of the game. */
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';

/** The decoded pixels of a PNG as tools/gen_assets.py writes it: 8 bit RGBA, not interlaced. */
export function decode(path: string): { w: number; h: number; px: Buffer } {
  const b = readFileSync(path);
  const [w, h] = [b.readUInt32BE(16), b.readUInt32BE(20)];
  if ([...b.subarray(24, 29)].join() !== '8,6,0,0,0') throw new Error(`${path}: not an 8 bit RGBA PNG`);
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
