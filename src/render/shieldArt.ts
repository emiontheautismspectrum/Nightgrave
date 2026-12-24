/**
 * The golden shield as a picture: its pixel art in the eight directions and its colours. Shared by the magic shield of
 * effects v2 (src/render/knightShield.ts, dark) and by the Knight's shield ram, which production draws too
 * (src/render/dashFx.ts); so nothing of the dark layer may move in here (tests/prodbundle.test.ts).
 */

/**
 * Colour indices of the art; COLORS holds the palette values (`field` = the gold half of the bone field). The `low` four are
 * for the views from behind him: gold, amber, dry and field one shade darker (80%, the rest the outline's colour).
 */
export const COL = { outline: 0, gold: 1, amber: 2, bone: 3, dry: 4, earth: 5, field: 6, goldLow: 7, amberLow: 8, dryLow: 9, fieldLow: 10 } as const;
export const COLORS: readonly number[] = [0x0b0d12, 0xffd86b, 0xffb347, 0xd9d2c0, 0x5e4b34, 0x2b221d, 0xffd86b, 0xceaf59, 0xce923c, 0x4d3f2d, 0xceaf59];

/**
 * The shield in his own hand (tools/nglib/knight.py: SHIELD, SHIELD_TURNED), drawn twice as large and a
 * bit more golden: a kite with a heavy gold rim that turns amber and dry on its shaded side, a bone field, the gold tree
 * crest. A 1 px dark outline is added round it. G gold, A amber, B bone, W dry.
 */
const ART: Record<ShieldShape, readonly string[]> = {
  front: [
    '...GGGGGGGGGA...',
    '.GGGGGGGGGGGGAA.',
    'GGGBBBBBBBBBBGAA',
    'GGBBBBBBBBBBBGAA',
    'GGBBBBBAABBBBGAW',
    'GGBBBBAGGWBBBGAW',
    'GGBBBAGGGAWBBGAW',
    'GGBBAGGGGAAWBGAW',
    'GGBBAGGGGAAWBGAW',
    'GGBBBAGGAAWBGGAW',
    'GGBBBBAAAWBBGGAW',
    '.GGBBBBAWBBBGAW.',
    '.GGBBBBAWBBGGAW.',
    '.GGBBBBAWBBGGAW.',
    '..GGBBAAAWBGAW..',
    '..GGBBBBBBGGAW..',
    '...GGBBBBGGAW...',
    '....GGBBGGAW....',
    '.....GGGAAW.....',
    '.......AW.......',
  ],
  quarter: [
    '...GGGGGGA...',
    '.GGGGGGGGGAA.',
    'GGGBBBBBBBGAA',
    'GGBBBBBBBBGAA',
    'GGBBBBABBBGAW',
    'GGBBBAGWBBGAW',
    'GGBBAGGAWBGAW',
    'GGBAGGGAAWGAW',
    'GGBAGGGAAWGAW',
    'GGBBAGAAWBGAW',
    'GGBBBAAWBBGAW',
    '.GGBBBAWBBGAW',
    '.GGBBBAWBGGAW',
    '.GGBBBAWBGAW.',
    '..GGBAAAWGAW.',
    '..GGBBBBGGAW.',
    '...GGBBBGAW..',
    '....GGBGAW...',
    '.....GGAAW...',
    '.......AW....',
  ],
  side: [
    '...GGGGA..',
    '.GGGGGGAA.',
    'GGBBBBGGAA',
    'GGBBBBBGAA',
    'GGBBBBBGAW',
    'GGBBAGBGAW',
    'GGBAGGWGAW',
    'GGBAGGAWAW',
    'GGBAGGAWAW',
    'GGBBAAWGAW',
    'GGBBBAWGAW',
    'GGBBBAWGAW',
    '.GGBBAWGAW',
    '.GGBBAWGAW',
    '.GGBBAAGAW',
    '..GGBBGGAW',
    '..GGBBGAW.',
    '...GGBGAW.',
    '....GGAAW.',
    '......AW..',
  ],
};
export type ShieldShape = 'front' | 'quarter' | 'side';

/** One picture: offset from its centre and colour of every opaque pixel, row by row. */
export interface ShieldArt {
  w: number;
  h: number;
  dx: Int8Array;
  dy: Int8Array;
  col: Uint8Array;
}

/**
 * Rows -> pixels with a 1 px outline round them; `flip` mirrors (never rotates: every pixel stays whole). `low` = he
 * looks up the screen and the shield is beyond him: the same picture one shade darker, its whole field gold.
 */
function bake(rows: readonly string[], flip: boolean, low: boolean): ShieldArt {
  const w = rows[0]!.length + 2;
  const h = rows.length + 2;
  const at = (x: number, y: number): string => rows[y - 1]?.[(flip ? w - 1 - x : x) - 1] ?? '.';
  // the bone field turns gold on its shaded side (a stepped slant, as light falls on the whole game from the top left)
  const dawn = (x: number, y: number): boolean => 2 * (flip ? w - 1 - x : x) + y < w + 13;
  const dx: number[] = [];
  const dy: number[] = [];
  const col: number[] = [];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const c = at(x, y);
      if (c === '.' && at(x - 1, y) === '.' && at(x + 1, y) === '.' && at(x, y - 1) === '.' && at(x, y + 1) === '.') continue;
      dx.push(x - (w >> 1));
      dy.push(y - (h >> 1));
      if (c === 'G') col.push(low ? COL.goldLow : COL.gold);
      else if (c === 'A') col.push(low ? COL.amberLow : COL.amber);
      else if (c === 'B') col.push(low ? COL.fieldLow : dawn(x, y) ? COL.bone : COL.field);
      else if (c === 'W') col.push(low ? COL.dryLow : COL.dry);
      else col.push(COL.outline);
    }
  return { w, h, dx: Int8Array.from(dx), dy: Int8Array.from(dy), col: Uint8Array.from(col) };
}

/** What is seen of the shield in each of the eight directions, clockwise from the right (screen: y down): shape, mirrored, darker. */
const SECTORS: readonly (readonly [ShieldShape, boolean, boolean])[] = [
  ['side', false, false], ['quarter', false, false], ['front', false, false], ['quarter', true, false],
  ['side', true, false], ['quarter', true, true], ['front', false, true], ['quarter', false, true],
];
export const SHIELD_ART: readonly ShieldArt[] = /* @__PURE__ */ SECTORS.map(([s, f, low]) => bake(ART[s], f, low));
