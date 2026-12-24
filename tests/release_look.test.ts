/**
 * What each switch of 0.11.0 changes ON THE SCREEN, one at a time. The REAL GameScene plays a run with every switch off
 * and the same run with one switch on; as long as both sims are in the same state their display lists are compared object
 * by object. What is listed here (and nothing else) is the difference between the old look, which still works
 * (tests/dark_look.test.ts), and the look of production (tests/fx_v2_look.test.ts, tests/marker_look.test.ts).
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { dailySeed } from '../src/daily';
import { type FeatureName, withFeatures } from '../src/data/features';
import type { SimState } from '../src/sim/state';
import { fakeBrowser, type FakeObject } from './fake_phaser';
import { describeObject, startScene, type LookRun } from './look_tools';
import { DARK } from './pins';

vi.mock('phaser', async () => ({ default: (await import('./fake_phaser')).Phaser }));
beforeAll(() => fakeBrowser());

const OFF = { features: DARK, fx: false, light: false };
/** The lists of pixels and the texts, by their depth. */
const LAYERS: Record<string, string> = {
  2.4: 'the near-miss edge', 2.65: 'the dark rim under the threats', 2.75: 'the ram on the floor', 2.8: 'the particles', 2.9: 'the dust', 2.95: 'the golden shield', 996.9: 'the cues above the props',
  999.5: 'the violet arc', 1007: 'the popups', 2000: 'the HUD',
};
/** A sprite by its name; `y`: sorted among the props, `up`: raised above them (a pickup and what is near it), else its depth. */
const kindOf = (o: FakeObject): string => {
  const z = Math.round(o.depth * 100) / 100;
  const layer = z >= 9 && z < 990 ? 'y' : z >= 997 && z < 998 ? 'up' : String(z);
  if (o.type === 'Text' || o.type === 'Graphics') return LAYERS[layer] ?? `pixels at the hero, ${layer}`;
  return `${(o.frame || o.tex).replace(/_\d+$/, '')} ${layer}`;
};
/** What the player meets in a state: two runs are compared while this is the same (a block may add empty fields of its own). */
const seen = (st: SimState): string => {
  const b = st.boss;
  return JSON.stringify([st.tick, st.alive, st.hero, st.projectiles, st.telegraphs, st.casters, st.sigils, st.beams, st.pickup, b && [b.kind, b.x, b.y, b.remaining, b.attack?.pattern, b.attack?.windStart]]);
};
type Film = { state: string; objects: Map<string, { n: number; kind: string }> }[];

async function film(r: LookRun, ticks: number): Promise<Film> {
  const { scene, tick } = await startScene(r);
  const out: Film = [];
  for (let i = 0; i < ticks; i++) {
    const state = seen(tick());
    const objects: Film[number]['objects'] = new Map();
    for (const o of scene.drawList()) {
      if (o.type === 'Graphics' && !o.cmds.length) continue; // it draws nothing
      const k = describeObject(o);
      const e = objects.get(k);
      if (e) e.n++;
      else objects.set(k, { n: 1, kind: kindOf(o) });
    }
    out.push({ state, objects });
  }
  return out;
}

/** The kinds of objects drawn only without the switch, only with it, and those drawn otherwise (place, alpha, order). */
function difference(off: Film, on: Film): { ticks: number; gone: string[]; added: string[]; changed: string[] } {
  const [less, more] = [new Set<string>(), new Set<string>()];
  let i = 0;
  for (; i < off.length && off[i]!.state === on[i]!.state; i++) {
    for (const [a, b, out] of [[off[i]!, on[i]!, less], [on[i]!, off[i]!, more]] as const)
      for (const [k, { n, kind }] of a.objects) if (n > (b.objects.get(k)?.n ?? 0)) out.add(kind);
  }
  const both = [...less].filter((k) => more.has(k));
  return { ticks: i, gone: [...less].filter((k) => !both.includes(k)).sort(), added: [...more].filter((k) => !both.includes(k)).sort(), changed: both.sort() };
}

/** A daily run (threats, a pickup, dashes, no boss yet) and a fight with the Lich under the rules of 0.10.0. */
const RUN: LookRun = { seed: dailySeed('2026-11-02'), hero: 'knight', preview: OFF };
const LICH: LookRun = { seed: 9, hero: 'wisp', startWave: 7, preview: OFF };

describe('what each switch changes on the screen', () => {
  let run: Film;
  let lich: Film;
  beforeAll(async () => {
    run = await film(RUN, 1500);
    lich = await film(LICH, 700);
  }, 60_000);
  const on = async (r: LookRun, base: Film, p: Partial<typeof OFF>) => difference(base, await film({ ...r, preview: { ...OFF, ...p } }, base.length));

  it('the blocks of rules draw nothing of their own: no pixel changes until a run plays differently', { timeout: 120_000 }, async () => {
    for (const f of ['patternPack', 'thorn', 'toller', 'bossOrder', 'bossMotion', 'bossMoves'] as FeatureName[]) {
      const d = await on(RUN, run, { features: withFeatures(f) });
      expect({ ...d, ticks: 0 }, f).toEqual({ ticks: 0, gone: [], added: [], changed: [] });
      expect(d.ticks, f).toBeGreaterThan(1300); // (the pack draws its first set piece then; the others are about bosses)
    }
  });

  it('nor do the blocks of bosses in a fight: the Lich is the Lich King under any rules; with moving bodies he also bobs', { timeout: 120_000 }, async () => {
    // (the bob is drawn only: the place of a body in the sim carries none)
    const bobs = ['cast', 'hit', 'teleport_in', 'teleport_out'].map((k) => `lich_king_${k} y`);
    for (const f of ['thorn', 'toller', 'bossMotion', 'bossMoves'] as FeatureName[]) {
      const d = await on(LICH, lich, { features: withFeatures(f) });
      expect(d.ticks, f).toBeGreaterThan(150);
      expect({ ...d, ticks: 0 }, f).toEqual({ ticks: 0, gone: [], added: [], changed: f === 'bossMotion' ? bobs : [] });
    }
    expect(new Set(lich.flatMap((t) => [...t.objects.values()].map((o) => o.kind)).filter((k) => /lich/.test(k)))).toEqual(new Set(['lich_king_idle y', 'lich_king_cast y', 'lich_king_hit y', 'lich_king_teleport_in y', 'lich_king_teleport_out y']));
  });

  it('newHeroes: the dash of the Knight (his ram and its afterimages for the cloak trail; the shield of his zone steps aside)', { timeout: 60_000 }, async () => {
    expect(await on(RUN, run, { features: withFeatures('newHeroes') })).toMatchInlineSnapshot(`
      {
        "added": [
          "knight_dash_up 2.74",
          "pixels at the hero, y",
          "the ram on the floor",
        ],
        "changed": [
          "bg_forest_overhang 1002",
          "grave_cross_2 y",
        ],
        "gone": [
          "knight_cloak_trail y",
          "the violet arc",
        ],
        "ticks": 1500,
      }
    `);
  });

  it('FX_V2: the effects layer, the golden shield for the violet arc, pickups and what is near them above the props', { timeout: 60_000 }, async () => {
    expect(await on(RUN, run, { fx: true })).toMatchInlineSnapshot(`
      {
        "added": [
          "fx_crack 2",
          "fx_dust 2",
          "fx_fog 2.2",
          "fx_ghost_knight 2.7",
          "fx_glow_blood 2.6",
          "fx_glow_gold 996.95",
          "fx_glow_hero 2.5",
          "fx_glow_violet 2.6",
          "fx_light 2.1",
          "knight_run up",
          "orb_small up",
          "pickup_double_score up",
          "pixels at the hero, up",
          "the cues above the props",
          "the dark rim under the threats",
          "the golden shield",
          "the near-miss edge",
          "the particles",
        ],
        "changed": [
          "bg_forest_overhang 1002",
          "bramble_1 y",
          "cursed_well y",
          "fence_frag_0 y",
          "giant_tree y",
          "glow_mushrooms y",
          "grave_broken_0 y",
          "grave_cross_2 y",
          "grave_intact_0 y",
          "grave_intact_3 y",
          "rune_sword y",
          "rune_sword_base y",
          "stone_3 y",
          "the HUD",
          "the popups",
          "weapon_spear_1 y",
          "well_wisp y",
        ],
        "gone": [
          "knight_run y",
          "orb_small y",
          "pickup_double_score y",
          "pickup_glow y",
          "pixels at the hero, y",
          "the violet arc",
        ],
        "ticks": 1500,
      }
    `);
  });

  it('FX_V2 in a fight: the boss scene (the floor, the lamps, the crows, the mist)', { timeout: 60_000 }, async () => {
    expect(await on(LICH, lich, { fx: true })).toMatchInlineSnapshot(`
      {
        "added": [
          "cabin_window y",
          "fx_bird 996",
          "fx_bird_small 996",
          "fx_crack 2",
          "fx_dust 2",
          "fx_fog 2.2",
          "fx_glow_hero 2.5",
          "fx_glow_violet 2.6",
          "fx_light 2.1",
          "fx_mist 2.21",
          "fx_wisp 2.7",
          "the dark rim under the threats",
          "the near-miss edge",
          "the particles",
        ],
        "changed": [
          "bg_arena_ground 0",
          "bg_forest_far 0",
          "bg_forest_mid 0",
          "bg_forest_mist 0",
          "the popups",
        ],
        "gone": [
          "crow y",
        ],
        "ticks": 700,
      }
    `);
  });

  it('LIGHT_V2 only adds its pools, beams and dust; nothing else moves by a pixel', { timeout: 60_000 }, async () => {
    const want = { gone: [], added: ['light_v2_beam 2.35', 'light_v2_moon 2.35', 'light_v2_warm 2.35', 'the dust'], changed: [] };
    expect(await on(RUN, run, { light: true })).toEqual({ ticks: 1500, ...want });
    expect(await on(LICH, lich, { light: true })).toEqual({ ticks: 700, ...want });
  });
});
