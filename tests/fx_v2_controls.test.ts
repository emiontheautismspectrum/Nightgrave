// Every FX_V2 effect under every control that exists: EFFECTS LOW, REDUCED FLASHES, prefers-reduced-motion. What each
// control does to each effect is the table FX_RULES; here the real GameScene is measured against it. The effects layer
// alone (LIGHT_V2 off: with it on the lamps and the hero have the light layer's pools); with every switch of production
// on: tests/weak_devices.test.ts.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { withFeatures } from '../src/data/features';
import { dailySeed } from '../src/daily';
import { FX, FX_RULES, type FxEffect } from '../src/render/fxV2';
import { PixelBuf } from '../src/render/knightShield';
import type { SimEvent } from '../src/sim/state';
import { fakeBrowser } from './fake_phaser';
import { startScene, type LookRun } from './look_tools';

vi.mock('phaser', async () => ({ default: (await import('./fake_phaser')).Phaser }));

type Control = 'none' | 'low' | 'flashes' | 'motion';
/** `amount`: how much of the effect there is; `moves`: how many different states it shows (1 = a still picture). */
type Seen = Record<FxEffect, { amount: number; moves: number }>;

async function measure(control: Control): Promise<Seen> {
  fakeBrowser({ reducedMotion: control === 'motion' });
  const settings = { effects: control === 'low' ? 'low' : 'high', reducedFlashes: control === 'flashes' };
  const amount = Object.fromEntries(Object.keys(FX_RULES).map((k) => [k, 0])) as Record<FxEffect, number>;
  const states = Object.fromEntries(Object.keys(FX_RULES).map((k) => [k, new Set<string>()])) as Record<FxEffect, Set<string>>;
  const note = (k: FxEffect, n: number, state?: string): void => {
    amount[k] = Math.max(amount[k], n);
    if (n > 0 && state !== undefined) states[k].add(state);
  };
  const flagged = withFeatures('bosses', 'bossOrder', 'bossMotion', 'bossMoves');
  const base = { hero: 'knight', settings } as const;
  const runs: [LookRun, number][] = [
    [{ ...base, seed: dailySeed('2026-11-02'), preview: { features: withFeatures(), fx: true, light: false } }, 1600],
    [{ ...base, seed: dailySeed('2026-11-02'), idle: true, preview: { features: withFeatures(), fx: true, light: false } }, 9999],
    [{ ...base, seed: dailySeed('2026-11-25'), startWave: 3, preview: { features: flagged, firstBoss: 'toller', fx: true, light: false } }, 720],
    [{ ...base, seed: dailySeed('2026-11-25'), startWave: 3, preview: { features: flagged, firstBoss: 'toller', fx: true, light: false, relief: true } }, 700],
  ];
  const OF: Partial<Record<SimEvent['type'], FxEffect>> = { parry_hit: 'parry', death: 'death', boss_intro: 'boss', pickup_spawn: 'pickupCue', pickup_take: 'pickupCue', chain_bind: 'cue', ring_cut: 'cue' };
  for (const [r, end] of runs) {
    const run = await startScene(r);
    // the layer's own calls, counted per event
    type Fx = { onEvent(e: SimEvent, st: unknown): void; ring(...a: unknown[]): void; parts: { add(...a: unknown[]): boolean }; stats(): { motes: number; parts: number; rings: number } };
    const fx = (run.scene as unknown as { fx2: Fx }).fx2;
    const count = { n: 0, rings: 0 };
    const [onEvent, ring, add] = [fx.onEvent.bind(fx), fx.ring.bind(fx), fx.parts.add.bind(fx.parts)];
    fx.ring = (...a) => (count.rings++, ring(...a));
    fx.parts.add = (...a) => (count.n++, add(...a));
    fx.onEvent = (e, st) => {
      Object.assign(count, { n: 0, rings: 0 });
      onEvent(e, st);
      const k = OF[e.type];
      if (k && (e.type !== 'chain_bind' || e.kind)) note(k, count.n + 10 * count.rings, `${count.n} ${count.rings}`);
    };
    for (let i = 0; i < end && run.scene.sim.state.alive; i++) {
      const st = run.tick();
      const L = run.scene.drawList();
      const of = (re: RegExp) => L.filter((o) => re.test(o.frame));
      const g = of(/^fx_glow_(violet|blood|hero)/);
      note('glow', g.length, of(/^fx_glow_hero/)[0]?.frame);
      note('fog', of(/^fx_fog/).length);
      for (const b of of(/^fx_fog/)) if (b.y === 40) note('fog', 1, String(b.x));
      note('ground', of(/^fx_(crack|dust)/).length);
      note('light', of(/^fx_light/).length, of(/^fx_light/).map((o) => o.frame).join());
      note('dash', of(/^fx_ghost/).length);
      const edge = L.find((o) => Math.abs(o.depth - 2.4) < 1e-6 && o.type === 'Graphics' && o.cmds.some((c) => c[0] === 'fillRect'));
      if (edge) note('edge', Math.round(100 * Math.max(...edge.cmds.filter((c) => c[0] === 'fillStyle').map((c) => Number(c[2])))));
      if (L.some((o) => o.type === 'Text' && o.x === 52 && o.scale > 1)) note('score', 1);
      // the boss scene: 10 for every moving piece, 1 for what only fades
      note('lamps', 10 * of(/^fx_lamp_flare/).length + (L.some((o) => /arena_ground/.test(o.tex) && o.tint !== 0xffffff) ? 1 : 0));
      note('clearing', 10 * of(/^fx_bird/).length + (of(/^fx_mist/).length > 0 ? 1 : 0));
      note('signature', of(/^fx_ripple/).length);
      if (st.pickup) note('pickup', of(/^fx_glow_(teal|gold)/).length, of(/^fx_glow_(teal|gold)/)[0]?.frame);
      const s = fx.stats();
      note('motes', s.motes);
      // the bash of a shield parry: the opaque pixels of the shield's list (nothing else in it is)
      const list = (fx as unknown as { shield: { buf: PixelBuf } }).shield.buf;
      note('bash', list.a.subarray(0, list.n).filter((a) => a === 1).length);
      expect(s.motes).toBeLessThanOrEqual(FX.motes);
      expect(s.parts).toBeLessThanOrEqual(FX.particles);
      expect(s.rings).toBeLessThanOrEqual(FX.rings);
    }
  }
  return Object.fromEntries((Object.keys(FX_RULES) as FxEffect[]).map((k) => [k, { amount: amount[k], moves: states[k].size }])) as Seen;
}

describe('the existing settings switch every effect', () => {
  let full: Seen;
  beforeAll(async () => {
    full = await measure('none');
  }, 60000);

  it('with no control on, every effect is there', () => {
    for (const k of Object.keys(FX_RULES) as FxEffect[]) expect(full[k].amount, k).toBeGreaterThan(0);
  });

  it('no control leaves an effect in its full form', () => {
    for (const [k, r] of Object.entries(FX_RULES)) for (const c of ['low', 'flashes', 'motion'] as const) expect(['quiet', 'off'], `${k} ${c}`).toContain(r[c]);
  });

  for (const control of ['low', 'flashes', 'motion'] as const)
    it(`${control}: every effect is off or quiet, as the table says`, async () => {
      const seen = await measure(control);
      for (const k of Object.keys(FX_RULES) as FxEffect[]) {
        const what = `${k} with ${control}`;
        if (FX_RULES[k][control] === 'off') {
          expect(seen[k].amount, what).toBe(0);
          continue;
        }
        expect(seen[k].amount, what).toBeGreaterThan(0);
        // quiet = weaker, or the same picture standing still
        if (['glow', 'fog', 'light', 'pickup'].includes(k)) expect([seen[k].moves <= 2, full[k].moves > 1], what).toEqual([true, true]);
        else if (k !== 'ground') expect(seen[k].amount, what).toBeLessThan(full[k].amount);
      }
      if (FX_RULES.glow[control] === 'quiet') expect(seen.glow.moves, 'the hero glow stands still').toBe(1);
      if (FX_RULES.light[control] === 'quiet') expect(seen.light.moves, 'the lamps stand still').toBe(1);
    }, 60000);
});
