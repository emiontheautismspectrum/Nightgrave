/**
 * Stage H0: the hero view table (src/render/heroViews.ts, pure): any even size, three facings, one feet line. The two
 * heroes of the first release stood on exactly the pixels a centred 16 x 16 sprite had; the Knight is 24 x 24 and the Wisp
 * 16 x 18 since their new art.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import manifest from '../assets/atlas/manifest.json';
import atlas from '../assets/atlas/nightgrave.json';
import { heroIds } from '../src/data/heroes';
import { FEATURES, withFeatures } from '../src/data/features';
import {
  chevronAt, FACING_HYSTERESIS, FEET_Y, flipSide, heroAnchor, heroBox, heroRate, HERO_VIEWS, MENU_BOX, menuSprite, pickFacing, poseKeys, resolveKey, ringPixels, SKIN_IDS,
  type Facing, type HeroAnim,
} from '../src/render/heroViews';
import { CLIENT_VERSION, tuningFingerprint } from '../src/shared/version';
import { makeParams } from '../src/sim/params';
import { parseDevPreview } from '../src/web/devPreview';
import OLD from './fixtures/atlas_frames.json';
import { RELEASE } from './pins';

const SPRITES = manifest.sprites as Record<string, { w: number; h: number; frames: number }>;
const FRAMES = atlas.frames as Record<string, { sourceSize: { w: number; h: number } }>;
const has = (key: string): boolean => key in SPRITES;
const ANIMS: HeroAnim[] = ['idle', 'run', 'parry', 'dash', 'death'];
const FACINGS: Facing[] = ['side', 'down', 'up'];
/** The sizes of docs/HERO_ART_SPEC.md. */
const SIZES = [[16, 16], [24, 24], [16, 24], [16, 18], [20, 20]] as const;

describe('the table', () => {
  it('has a row per skin, and every hero of the live game has his own', () => {
    expect(SKIN_IDS).toEqual(['knight', 'wisp', 'mage', 'monk']);
    expect(heroIds()).toEqual(SKIN_IDS);
    expect(heroIds(withFeatures())).toEqual(['knight', 'wisp']);
    for (const id of heroIds()) expect(HERO_VIEWS[id].available).toBe(true);
  });

  it('`available` says whether the frames are in the atlas, and the atlas has them in the size of the table', () => {
    for (const s of SKIN_IDS) {
      const v = HERO_VIEWS[s];
      expect(has(`${s}_idle`), s).toBe(v.available);
      expect(has(v.shadow) && has(v.dashTrail) && (v.ghost === null || has(v.ghost)), s).toBe(true);
      expect(v.dashLook, s).toBe(({ knight: 'ram', monk: 'cloud' } as Partial<Record<string, string>>)[s] ?? null); // (drawn with FEATURES.newHeroes only: dash_fx.test.ts)
      if (!v.available) continue;
      for (const a of ANIMS) {
        if (!v.anims[a]) continue;
        const side = SPRITES[`${s}_${v.anims[a]}`]!;
        expect([side.w, side.h], `${s} ${a}`).toEqual(v.size);
        // a turn keeps the frame index: a front / back set is as long as its side set
        for (const d of ['_dn', '_up']) if (has(`${s}_${v.anims[a]}${d}`)) expect(SPRITES[`${s}_${v.anims[a]}${d}`], `${s} ${a}${d}`).toMatchObject({ w: side.w, h: side.h, frames: side.frames });
      }
    }
  });

  it('the Knight and the Wisp have the numbers of their new art (24 x 24 and 16 x 18)', () => {
    expect(HERO_VIEWS.knight).toMatchObject({
      size: [24, 24], shadow: 'hero_shadow_knight', pipsY: -21, labelY: -26, chevronY: -6, menuScale: { row: 1, page: 2 },
      facings: 'dir3', hitPause: 60, dashTrail: 'knight_cloak_trail', dust: true, ghost: 'fx_ghost_knight',
    });
    expect(HERO_VIEWS.wisp).toMatchObject({ size: [16, 18], shadow: 'hero_shadow', pipsY: -15, labelY: -20, chevronY: -5, menuScale: { row: 1, page: 2 }, facings: 'omni', hitPause: 0, dashTrail: 'dash_trail', dust: false, ghost: null });
    expect(HERO_VIEWS.knight.anims).toEqual({ idle: 'idle', run: 'run', parry: 'parry', dash: 'dash', death: 'death' });
    expect(HERO_VIEWS.wisp.anims).toEqual({ idle: 'idle', parry: 'pulse', dash: 'dash', death: 'death' });
  });

  it('pips, label and chevron follow the height by one rule; the sizes are even', () => {
    for (const s of SKIN_IDS) {
      const { size: [w, h], pipsY, labelY, chevronY } = HERO_VIEWS[s];
      expect([w % 2, h % 2], s).toEqual([0, 0]);
      // (the Wisp's dash arrow stands 2 px higher: by the rule it would lie on his crown when he faces up)
      expect([pipsY, labelY, chevronY], s).toEqual([3 - h, -2 - h, 6 - h / 2 - (s === 'wisp' ? 2 : 0)]);
    }
  });

  it('the dash arrow clears the head and the feet of every hero who has one (the arc heroes have none)', () => {
    const NEW = withFeatures('newHeroes');
    const shown = heroIds(NEW).filter((h) => makeParams('hard', h, NEW).parryFull);
    expect(shown).toEqual(['wisp', 'mage']);
    for (const h of shown) {
      const v = HERO_VIEWS[h];
      const top = FEET_Y - v.size[1];
      const [up, down, left, right] = [chevronAt(v, 0, -1), chevronAt(v, 0, 1), chevronAt(v, -1, 0), chevronAt(v, 1, 0)];
      // the arrow is 3 px long each way; the point of a hat or a crown may reach 2 px into it
      expect(up[1] + 3, `${h} up`).toBeLessThanOrEqual(top + 2);
      expect(down[1] - 3, `${h} down`).toBeGreaterThanOrEqual(FEET_Y - 2);
      for (const gap of [top - up[1], down[1] - FEET_Y]) expect(gap, `${h}: near him`).toBeLessThanOrEqual(6);
      expect([left, right], h).toEqual([[-10, v.chevronY], [10, v.chevronY]]);
    }
    expect([chevronAt(HERO_VIEWS.wisp, 0, -1), chevronAt(HERO_VIEWS.wisp, 0.6, 0.8)]).toEqual([[0, -15], [6, 3]]); // the live game: as it was
  });

  it('menu scales are the largest whole ones that fit the boxes (32 and 48 px); the feet stay put', () => {
    for (const s of SKIN_IDS) {
      const v = HERO_VIEWS[s];
      for (const box of ['row', 'page'] as const) {
        const { scale, dy } = menuSprite(v, box);
        expect(scale, `${s} ${box}`).toBe(Math.floor(MENU_BOX[box] / Math.max(...v.size)));
        expect(Number.isInteger(dy)).toBe(true);
        expect(dy + (v.size[1] * scale) / 2).toBe(MENU_BOX[box] / 2);
        if (v.size[1] === 16) expect(dy).toBe(0);
      }
    }
    expect(menuSprite(HERO_VIEWS.mage, 'row').scale).toBe(1);
    expect(menuSprite(HERO_VIEWS.mage, 'page').scale).toBe(2);
  });
});

describe('the feet line', () => {
  /** The world pixels a Phaser sprite covers (its quad: the origin in frame px, mirrored round it when flipped). */
  const quad = (x: number, y: number, w: number, h: number, ox: number, oy: number, flip: boolean): number[] => {
    let left = -ox * w;
    if (flip) left += -w + ox * w * 2;
    const xs = flip ? [x - left - w, x - left] : [x + left, x + left + w];
    return [xs[0]!, y - oy * h, xs[1]!, y - oy * h + h];
  };

  it('a 16 x 16 sprite covers exactly the pixels of the old formula, over a grid of positions and both flips', () => {
    let n = 0;
    for (let x = 48; x <= 432; x += 7.3)
      for (let y = 27; y <= 243; y += 5.7)
        for (const flip of [false, true]) {
          const [hx, hy] = [Math.round(x), Math.round(y)];
          const old = quad(hx, hy - 4, 16, 16, 0.5, 0.5, flip); // the old draw: setPosition(hx, hy - 4), centre origin
          const [ax, ay] = heroAnchor(x, y);
          expect(quad(ax, ay, 16, 16, 0.5, 1, flip)).toEqual(old);
          n++;
        }
    expect(n).toBeGreaterThan(3000);
  });

  it('every size of the doc stands on y + 4, centred, on whole pixels', () => {
    for (const [w, h] of SIZES)
      for (const [x, y] of [[48, 27], [240.4, 135.6], [432, 243], [99.5, 100.5]] as const)
        for (const flip of [false, true]) {
          const [ax, ay] = heroAnchor(x, y);
          const q = quad(ax, ay, w, h, 0.5, 1, flip);
          expect(q.every(Number.isInteger)).toBe(true);
          expect(q[3]).toBe(Math.round(y) + FEET_Y);
          expect(q[0]! + q[2]!).toBe(2 * Math.round(x));
          const b = heroBox({ size: [w, h] }, Math.round(x), Math.round(y));
          expect([b.x0, b.y0, b.x1, b.y1]).toEqual(q);
        }
  });
});

describe('resolveKey', () => {
  const all = (): boolean => true;
  const none = (): boolean => false;

  it('side, front and back names; a death is side-only; an omni skin has one set', () => {
    expect(FACINGS.map((f) => resolveKey('knight', 'run', f, all))).toEqual(['knight_run', 'knight_run_dn', 'knight_run_up']);
    expect(FACINGS.map((f) => resolveKey('mage', 'parry', f, all))).toEqual(['mage_cast', 'mage_cast_dn', 'mage_cast_up']);
    for (const f of FACINGS) {
      expect(resolveKey('knight', 'death', f, all)).toBe('knight_death');
      expect(resolveKey('wisp', 'parry', f, all)).toBe('wisp_pulse');
    }
  });

  it('falls back to the side set where a view is missing, one animation at a time; no run = the idle loop', () => {
    for (const f of FACINGS) expect(resolveKey('monk', 'dash', f, none)).toBe('monk_dash');
    const only = (k: string): boolean => k === 'monk_idle_up';
    expect([resolveKey('monk', 'idle', 'up', only), resolveKey('monk', 'idle', 'down', only), resolveKey('monk', 'run', 'up', only)]).toEqual(['monk_idle_up', 'monk_idle', 'monk_run']);
    expect(resolveKey('wisp', 'run', 'side', none)).toBe('wisp_idle');
  });

  it('with the atlas of today: every hero has a view of his own for every side but the death, the Wisp one set', () => {
    for (const s of heroIds()) {
      const keys = poseKeys(s, has);
      for (const a of ANIMS) for (const f of FACINGS) {
        const own = s !== 'wisp' && a !== 'death' ? { side: '', down: '_dn', up: '_up' }[f] : '';
        expect(keys[a][f]).toBe(keys[a].side + own);
        expect(FRAMES[`${keys[a][f]}_0`]).toBeDefined();
      }
    }
    expect(Object.values(poseKeys('knight', has)).map((k) => k.side)).toEqual(['knight_idle', 'knight_run', 'knight_parry', 'knight_dash', 'knight_death']);
    expect(Object.values(poseKeys('wisp', has)).map((k) => k.side)).toEqual(['wisp_idle', 'wisp_idle', 'wisp_pulse', 'wisp_dash', 'wisp_death']);
  });

  it('only a side view is mirrored', () => {
    expect([flipSide('mage_idle', -1), flipSide('mage_idle', 1), flipSide('mage_idle_dn', -1), flipSide('mage_idle_up', -1)]).toEqual([true, false, false, false]);
  });

  it('a front / back set plays at the rate of its side set, by rule; other sprites are not touched', () => {
    const table = { knight_run: { fps: 99, loop: true } };
    for (const n of ['knight_run', 'knight_run_dn', 'knight_run_up']) expect(heroRate(n, table)).toBe(table.knight_run);
    expect(heroRate('mage_cast_up', table)).toEqual(heroRate('mage_cast', table));
    expect(heroRate('mage_cast', table)).toMatchObject({ loop: false });
    for (const n of ['knight_bash', 'knight_cloak_trail', 'orb_small', 'well_wisp', 'lich_king_cast', 'fx_ghost_knight']) expect(heroRate(n, table)).toBeNull();
  });
});

describe('pickFacing', () => {
  const v = (deg: number): { x: number; y: number } => ({ x: Math.cos((deg * Math.PI) / 180), y: Math.sin((deg * Math.PI) / 180) });
  const zero = { x: 0, y: 0 };

  it('moving: along the movement (screen y grows downwards)', () => {
    for (const prev of FACINGS) {
      expect(pickFacing(prev, v(90), zero, 'move')).toBe('down');
      expect(pickFacing(prev, v(-90), zero, 'move')).toBe('up');
      expect(pickFacing(prev, v(0), zero, 'move')).toBe('side');
      expect(pickFacing(prev, v(180), zero, 'move')).toBe('side');
    }
  });

  it('idle keeps the last view, whatever the vectors say; so does a zero or NaN vector', () => {
    for (const prev of FACINGS) {
      for (const d of [0, 45, 90, 200, 270]) expect(pickFacing(prev, v(d), v(d + 90), 'idle')).toBe(prev);
      for (const mode of ['move', 'parry', 'dash'] as const) {
        expect(pickFacing(prev, zero, zero, mode)).toBe(prev);
        expect(pickFacing(prev, { x: NaN, y: 1 }, { x: 1, y: NaN }, mode)).toBe(prev);
      }
    }
  });

  it('a parry looks along the aim, a dash along the dash', () => {
    expect(pickFacing('side', v(0), v(90), 'parry')).toBe('down');
    expect(pickFacing('down', v(90), v(180), 'parry')).toBe('side');
    expect(pickFacing('side', v(-90), v(0), 'dash')).toBe('up');
  });

  it('never flickers on a diagonal: noise of +-5 degrees round 45 changes nothing', () => {
    for (const base of [45, 135, 225, 315])
      for (const start of ['side', base < 180 ? 'down' : 'up'] as Facing[]) {
        let f = start;
        for (let i = 0; i < 200; i++) {
          f = pickFacing(f, v(base + ((i * 37) % 11) - 5), zero, 'move');
          expect(f).toBe(start);
        }
      }
  });

  it('the hysteresis: each side must win by more than the factor', () => {
    const k = FACING_HYSTERESIS;
    expect(k).toBe(1.25);
    expect(pickFacing('side', { x: 1, y: k }, zero, 'move')).toBe('side');
    expect(pickFacing('side', { x: 1, y: k + 0.01 }, zero, 'move')).toBe('down');
    expect(pickFacing('down', { x: k, y: 1 }, zero, 'move')).toBe('down');
    expect(pickFacing('down', { x: k + 0.01, y: 1 }, zero, 'move')).toBe('side');
    expect(pickFacing('down', { x: 1, y: -1 }, zero, 'move')).toBe('up'); // a real turn, not noise
  });

  it('is a pure function: the same walk gives the same views', () => {
    const walk = (): Facing[] => {
      let f: Facing = 'side';
      return Array.from({ length: 300 }, (_, i) => (f = pickFacing(f, v(i * 13), v(i * 7), (['move', 'idle', 'parry', 'dash'] as const)[i % 4]!)));
    };
    expect(walk()).toEqual(walk());
  });
});

describe('dev preview: ?skin= and ?hitbox=1', () => {
  const parse = (q: string) => parseDevPreview(new URLSearchParams(q));

  it('a skin of the atlas is taken, alone or with the other parameters, under the production rules', () => {
    expect(parse('skin=wisp')).toEqual({ features: FEATURES, flags: [], skin: 'wisp' });
    expect(parse('hitbox=1')).toEqual({ features: FEATURES, flags: [], hitbox: true });
    expect(parse('flags=bosses&play=1&wave=3&boss=toller&attack=toll&skin=knight&hitbox=1&fx=2')).toMatchObject({ flags: ['bosses'], firstBoss: 'toller', forceAttack: { boss: 'toller', pattern: 'toll' }, fx: true, skin: 'knight', hitbox: true });
    for (const q of ['hitbox=0', 'hitbox=', 'hitbox=true', 'hero=wisp']) expect(parse(q)).toBeNull();
  });

  it('an unknown skin, or one without frames in the atlas, is ignored with a warning', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    for (const [i, s] of ['paladin', '', '__proto__', ...SKIN_IDS.filter((k) => !HERO_VIEWS[k].available)].entries()) {
      expect(parse(`skin=${s}`), s).toBeNull();
      expect(warn).toHaveBeenCalledTimes(i + 1);
      expect(String(warn.mock.lastCall)).toContain('[dev preview] ignored');
    }
    warn.mockRestore();
  });

  it('the hurtbox ring: whole pixels, one px wide, on the circle, each once', () => {
    for (const [x, y] of [[240, 135], [100.4, 77.7]] as const) {
      const px = ringPixels(x, y, 3);
      expect(new Set(px.map(String)).size).toBe(px.length);
      expect(px.length).toBeGreaterThanOrEqual(16);
      for (const [a, b] of px) {
        expect(Number.isInteger(a) && Number.isInteger(b)).toBe(true);
        expect(Math.abs(Math.hypot(a + 0.5 - x, b + 0.5 - y) - 3)).toBeLessThan(0.75);
      }
    }
  });
});

describe('nothing else moved', () => {
  it('the playback of the two heroes (the fake Phaser of the look fixture shows no frame numbers)', () => {
    const src = readFileSync('src/render/assets.ts', 'utf8');
    const rows = [...src.matchAll(/^ {2}((?:knight|wisp)_(?:idle|run|parry|pulse|dash|death)): \{ fps: (\d+), loop: (true|false) \}/gm)].map((m) => `${m[1]} ${m[2]} ${m[3]}`);
    expect(rows).toEqual([
      'knight_idle 5 true', 'knight_run 12 true', 'knight_parry 20 false', 'knight_dash 15 false', 'knight_death 10 false',
      'wisp_idle 8 true', 'wisp_pulse 20 false', 'wisp_dash 15 true', 'wisp_death 10 false',
    ]);
  });

  it('the atlas still holds every frame it had before the stage, in the same size (the Knight and the Wisp: in the size of their new art)', () => {
    const old = OLD as unknown as Record<string, [number, number, number]>;
    // the one sprite that has grown since, at its END (stage H3: the lamp of the Mage's ward, off and on)
    const grew: Record<string, number> = { shell_lamp: 2 };
    expect(Object.keys(old).length).toBeGreaterThan(150);
    for (const [n, [w, h, frames]] of Object.entries(old)) {
      expect(SPRITES[n], n).toMatchObject({ w, h, frames: frames + (grew[n] ?? 0) });
      for (let i = 0; i < frames; i++) expect(FRAMES[`${n}_${i}`]?.sourceSize, `${n}_${i}`).toEqual({ w, h });
    }
  });

  it('the rules: client version and fingerprint', () => {
    expect(CLIENT_VERSION).toBe(RELEASE.version);
    expect(tuningFingerprint()).toBe(RELEASE.fingerprint);
  });
});
