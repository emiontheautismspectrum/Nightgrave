/**
 * The Toller's new moves (FEATURES.bossMoves.toller, docs/FEATURES.md): the ring (peal, echo), its cuts and the launch
 * deferral, and the chains (iron, parry-break). Every test names its blocks (withFeatures = exactly those); live since 0.11.0.
 */
import { describe, expect, it } from 'vitest';
import { FEATURES, withFeatures, type Features } from '../src/data/features';
import { heroIds, type HeroId } from '../src/data/heroes';
import { TUNING } from '../src/data/tuning';
import { BTN_DASH, BTN_PARRY, type InputFrame } from '../src/sim/input';
import { newPatternTable } from '../src/sim/newBosses';
import { makeParams, tollerMoves } from '../src/sim/params';
import { Sim } from '../src/sim/sim';
import type { BossPattern, Ring, SimState } from '../src/sim/state';
import { earlierHazardsAlive, inRingGap, ringBlocks, ringGap, ringHits } from '../src/sim/tollerMoves';
import { ringReturning } from '../src/render/edgeMarkers';
import { onlyTollerMove } from './boss_tools';
import { mulberryInputs } from './scripted';
import { botInput } from './bot';
import { SkilledBot } from './skilled';

const MOVES = withFeatures('toller', 'bossMoves');
const M = MOVES.bossMoves.toller;
const BEAT = MOVES.bosses.toller.beatTicks;
const IDLE: InputFrame = { cursor: false, mx: 0, my: 0, buttons: 0 };
/** The answers are the parry and the dash, and every hero has his own: what must have an answer is played with all of them. */
const HEROES = heroIds();

/** A Toller fight (first boss, wave 3) with the hero put at (hx, hy) before the intro ends. */
function tollerFight(f: Features, seed: number, hx: number, hy: number, d: 'easy' | 'medium' | 'hard' = 'hard', hero: HeroId = 'wisp'): Sim {
  const sim = new Sim(seed, d, { hero, features: f, startWave: 3, firstBoss: 'toller' });
  sim.state.streamTimer = 1e9;
  while (!sim.state.boss) sim.step(IDLE);
  sim.state.hero.x = hx;
  sim.state.hero.y = hy;
  return sim;
}

/** Run until `stop` (or the fight ends), immortal unless `mortal`; `input` decides each frame. */
function run(sim: Sim, input: (sim: Sim) => InputFrame, stop: (sim: Sim) => boolean, mortal = false, limit = 60 * 90): void {
  const end = sim.state.tick + limit;
  while (sim.state.tick < end && sim.state.bossesDefeated === 0 && !stop(sim)) {
    if (!mortal) sim.state.alive = true;
    else if (!sim.state.alive) return;
    sim.step(input(sim));
  }
}

const launched = (s: SimState, k?: BossPattern): boolean => s.events.some((e) => e.type === 'boss_attack' && (k === undefined || e.pattern === k));

describe('the pick follows the field (stage U3c)', () => {
  const T = MOVES.bosses.toller;
  /** A fight right before the Toller's first pick, the field clear, the hero far from the bell. */
  const ready = (): Sim => {
    const sim = tollerFight(MOVES, 3, 240, 230);
    while (sim.state.tick < sim.state.boss!.introEnd - 1) sim.step(IDLE);
    sim.state.projectiles = [];
    return sim;
  };
  const table = (sim: Sim): Partial<Record<BossPattern, number>> => Object.fromEntries(newPatternTable(sim.state, sim.params, 'toller'));
  /** An orb of an earlier toll, still in flight. */
  const orb = spawnedOrb();
  function spawnedOrb(): SimState['projectiles'][number] {
    const sim = tollerFight(onlyTollerMove('toll'), 3, 240, 230);
    run(sim, () => IDLE, (x) => x.state.projectiles.some((pr) => pr.boss > 0));
    return sim.state.projectiles.find((pr) => pr.boss > 0)!;
  }

  it('quiet field: the new moves and the pendulum weigh `quiet` x, the toll and the knell their own weight', () => {
    const q = M.pick.quiet;
    expect(table(ready())).toEqual({ toll: T.toll.weight, pendulum: T.pendulum.weight * q, knell: T.knell.weight, peal: M.peal.weight * q, echo: M.echo.weight * q, chains: M.chains.weight * q });
  });

  it('a toll still ringing (an orb in flight, or a ring to come): `busy` x, and no pendulum as before', () => {
    const r = M.pick.busy;
    const want = { toll: T.toll.weight, knell: T.knell.weight, peal: M.peal.weight * r, echo: M.echo.weight * r, chains: M.chains.weight * r };
    const flying = ready();
    flying.state.projectiles = [orb];
    expect(table(flying)).toEqual(want);
    const toCome = ready();
    toCome.state.boss!.pending = [{ op: 'toll', at: 1e9, serial: 1, k: 1, gapX: 1, gapY: 0, tele: 0 }];
    expect(table(toCome)).toEqual(want);
  });

  it('a ring still out: the peal and the echo `busy` x (no ring right after a ring), the chains and the pendulum `quiet` x', () => {
    const sim = ready();
    const src = tollerFight(onlyTollerMove('peal'), 3, 240, 230);
    run(src, () => IDLE, (x) => !!x.state.rings?.length);
    sim.state.rings = src.state.rings!;
    const { busy, quiet } = M.pick;
    expect(table(sim)).toEqual({ toll: T.toll.weight, pendulum: T.pendulum.weight * quiet, knell: T.knell.weight, peal: M.peal.weight * busy, echo: M.echo.weight * busy, chains: M.chains.weight * quiet });
  });

  it('the start rules are what they were: the last segment, the bell distance, a chain alive, a parry-break bind', () => {
    const last = ready();
    last.state.boss!.remaining = 1;
    expect(Object.keys(table(last))).toEqual(['toll', 'pendulum', 'knell']);
    const near = ready();
    near.state.hero.x = near.state.boss!.x;
    near.state.hero.y = near.state.boss!.y + M.peal.minHeroDist - 1;
    expect(Object.keys(table(near))).toEqual(['toll', 'pendulum', 'knell', 'chains']);
    const chained = ready();
    chained.state.chain = { serial: 1, kind: 'iron', x: 0, y: 0, r: 16, start: 0, land: 0, bound: true, until: 1e9, left: 0 };
    expect(Object.keys(table(chained))).toEqual(['toll', 'pendulum', 'knell']);
    chained.state.chain.kind = 'break';
    expect(Object.keys(table(chained))).toEqual(['toll']);
  });

  it('no ring is drawn unless the dash is back when it leaves the bell; the chains keep their own rule', () => {
    const cd = ready().params.dashCooldown;
    const wind = M.peal.windupBeats * BEAT;
    for (const [ago, rings] of [[0, false], [cd - wind - 1, false], [cd - wind, true], [cd, true]] as const) {
      const sim = ready();
      sim.state.hero.dashStart = sim.state.tick - ago;
      const t = table(sim);
      expect(['peal' in t, 'echo' in t, 'chains' in t], `dashed ${ago} ticks ago`).toEqual([rings, rings, true]);
    }
  });

  it('an iron chain broken late (0.5-1 s after it landed) is not followed by a ring that finds the dash on cooldown', { timeout: 60_000 }, () => {
    let binds = 0;
    let rings = 0;
    for (const late of [32, 60])
      for (let seed = 1; seed <= 16; seed++) {
        const sim = new Sim(seed * 7919, 'hard', { hero: HEROES[seed % HEROES.length]!, features: withFeatures('bosses', 'bossOrder', 'bossMotion', 'bossMoves', 'newHeroes'), startWave: 3, firstBoss: 'toller' });
        const bot = new SkilledBot(seed);
        const s = sim.state;
        let bound = 0;
        let broke = -1;
        while (s.bossesDefeated === 0 && s.tick < 60 * 120) {
          s.alive = true;
          const f = bot.input(sim);
          const iron = !!s.chain?.bound && s.chain.kind === 'iron';
          sim.step(iron ? { ...f, buttons: s.tick - bound >= late ? f.buttons | BTN_DASH : f.buttons & ~BTN_DASH } : f);
          for (const e of s.events) {
            if (e.type === 'chain_bind') bound = s.tick;
            if (e.type === 'chain_bind' && e.kind === 'iron') binds++;
            if (e.type === 'chain_free' && e.how === 'dash') broke = s.hero.dashStart;
            if (e.type !== 'boss_ring') continue;
            rings++;
            const r = s.rings!.find((x) => x.id === e.id)!;
            const reach = Math.max(0, (Math.hypot(s.hero.x - r.x, s.hero.y - r.y) - r.r - 6) / r.speed);
            if (s.hero.dashStart === broke) expect(s.tick + reach - broke, `late ${late} seed ${seed} tick ${s.tick}`).toBeGreaterThanOrEqual(sim.params.dashCooldown);
          }
        }
      }
    expect(binds).toBeGreaterThan(10);
    expect(rings).toBeGreaterThan(10);
  });

  it('without the block the old table is untouched (the pendulum too)', () => {
    const sim = tollerFight(withFeatures('toller'), 3, 240, 230);
    sim.state.projectiles = [];
    expect(table(sim)).toEqual({ toll: T.toll.weight, pendulum: T.pendulum.weight, knell: T.knell.weight });
  });
});

describe('bossMoves: dark and gated', () => {
  it('the Toller rows are ignored (never read) without the Toller: no ring, no chain, the same run', () => {
    for (const extra of [[], ['thorn']] as const) {
      const on = withFeatures('bossMoves', ...extra);
      const sealedToller = new Proxy(on.bossMoves.toller, {
        get(_t, prop) {
          throw new Error(`bossMoves.toller read without the toller (${String(prop)})`);
        },
      });
      const G = { ...on, bossMoves: { ...on.bossMoves, toller: sealedToller } } as Features;
      expect(makeParams('hard', 'knight', G).moves).toBe(G.bossMoves);
      expect(tollerMoves(makeParams('hard', 'knight', G))).toBeNull();
      const frames = mulberryInputs(17, 60 * 80);
      const a = new Sim(4243, 'hard', { hero: 'knight', features: G, startWave: 3 });
      // the same block with readable Toller rows: the sealed rows change nothing (they are never read)
      const b = new Sim(4243, 'hard', { hero: 'knight', features: on, startWave: 3 });
      for (const fr of frames) {
        a.state.alive = b.state.alive = true;
        a.step(fr);
        b.step(fr);
      }
      expect(a.state.bossWave).toBeGreaterThanOrEqual(7);
      expect('rings' in a.state || 'chain' in a.state).toBe(false);
      expect(JSON.stringify(a.state)).toBe(JSON.stringify(b.state));
    }
  });

  it('rings and the chain exist in the state only with the block AND the Toller', () => {
    expect('rings' in new Sim(1, 'hard', { features: withFeatures() }).state).toBe(false);
    expect('rings' in new Sim(1, 'hard').state).toBe(true); // production has both
    expect('rings' in new Sim(1, 'hard', { features: withFeatures('toller') }).state).toBe(false);
    const s = new Sim(1, 'hard', { features: MOVES }).state;
    expect(s.rings).toEqual([]);
    expect(s.chain).toBeNull();
  });
});

describe('the ring: geometry', () => {
  it('O(1) collision = the brute-force angle test (gaps, band, hero radius) on random points', () => {
    const p = makeParams('hard', 'knight', MOVES);
    let r = 7;
    const rnd = (): number => ((r = (Math.imul(r, 1664525) + 1013904223) >>> 0) / 4294967296);
    for (let n = 0; n < 4000; n++) {
      const ring: Ring = { id: 1, serial: 1, echo: false, x: 240, y: 60, r: 40 + rnd() * 150, startR: 8, maxR: 400, speed: 1, back: 0, halfWidth: 2, phase: 'grow', holdStart: -1, holdUntil: -1, gaps: [], paid: false, near: -1e9 };
      const angles: number[] = [];
      for (let g = 0; g < 1 + Math.floor(rnd() * 4); g++) {
        const a = rnd() * 2 * Math.PI;
        angles.push(a);
        ring.gaps.push(ringGap(Math.cos(a), Math.sin(a), M.ring.cutHalfRad));
      }
      const ha = rnd() * 2 * Math.PI;
      const hd = ring.r + (rnd() - 0.5) * 16;
      const s = { hero: { x: ring.x + Math.cos(ha) * hd, y: ring.y + Math.sin(ha) * hd }, rings: [ring] } as unknown as SimState;
      const inBand = Math.abs(hd - ring.r) < ring.halfWidth + p.heroRadius;
      const t = Math.asin(Math.min(1, p.heroRadius / hd));
      const gapped = angles.some((a) => Math.abs(((ha - a + 3 * Math.PI) % (2 * Math.PI)) - Math.PI) <= M.ring.cutHalfRad - t - 1e-9);
      const edge = angles.some((a) => Math.abs(Math.abs(((ha - a + 3 * Math.PI) % (2 * Math.PI)) - Math.PI) - (M.ring.cutHalfRad - t)) < 1e-6);
      if (edge) continue;
      expect(ringHits(s, p) > 0, `n ${n}`).toBe(inBand && !gapped);
      expect(inRingGap(ring, Math.cos(ha), Math.sin(ha), hd, p.heroRadius)).toBe(gapped);
    }
  });
});

/** Face the bell (one step towards it turns the aim) and press parry when the ring's band is inside half the zone. */
function parryRing(sim: Sim): InputFrame {
  const s = sim.state;
  const h = s.hero;
  const ring = s.rings?.[0];
  const b = s.boss;
  if (!ring || !b) return IDLE;
  const d = Math.hypot(h.x - ring.x, h.y - ring.y);
  const towards = ring.phase === 'grow' ? -1 : 1; // the band comes from the centre (grow) or from outside (back)
  const ux = ((h.x - ring.x) / d) * towards;
  const uy = ((h.y - ring.y) / d) * towards;
  const gap = Math.abs(d - ring.r) - ring.halfWidth;
  const press = gap < sim.params.parryRadius * 0.6 && gap > 0 && (ring.phase === 'grow' ? ring.r < d : ring.r > d);
  return { cursor: true, mx: Math.round(h.x + ux * 3), my: Math.round(h.y + uy * 3), buttons: press ? BTN_PARRY : 0 };
}

describe('the peal', () => {
  const F = onlyTollerMove('peal');
  it('a 2-beat wind-up, a ring from the bell (r 8), out of the arena within 4.5 s on every difficulty; the Toller teleports >= 90 px from the hero', () => {
    for (const d of ['easy', 'medium', 'hard'] as const)
      for (let seed = 1; seed <= 8; seed++) {
        const sim = tollerFight(F, seed, 240, 230, d);
        let wind = -1;
        let bell: [number, number] = [0, 0];
        let ringAt = -1;
        let ended = -1;
        void sim;
        const s2 = tollerFight(F, seed, 240, 230, d);
        while (s2.state.tick < 60 * 40 && ended < 0) {
          s2.state.alive = true;
          s2.step(IDLE);
          const s = s2.state;
          const b = s.boss!;
          if (b.attack && b.attack.windStart === s.tick - 1) {
            wind = b.attack.fire - b.attack.windStart;
            bell = [b.x, b.y];
          }
          for (const e of s.events) {
            if (e.type === 'boss_ring') {
              ringAt = s.tick - 1;
              const ring = s.rings![0]!;
              expect([ring.x, ring.y]).toEqual(bell);
              expect(ring.r).toBeCloseTo(M.peal.startRadius + ring.speed, 9);
            }
            if (e.type === 'boss_teleport') {
              expect(Math.hypot(e.x - s.hero.x, e.y - s.hero.y)).toBeGreaterThanOrEqual(M.peal.teleportMinHeroDist);
              expect(e.y).toBeLessThanOrEqual(M.peal.teleportYMax);
            }
            if (e.type === 'ring_end') ended = s.tick - 1;
          }
        }
        expect(wind).toBeGreaterThanOrEqual(2 * BEAT);
        expect(wind % BEAT).toBe(0);
        expect(ringAt).toBeGreaterThan(0);
        expect(ended - ringAt, `${d} seed ${seed}`).toBeLessThanOrEqual(Math.round(M.peal.maxLeaveSeconds * 60));
      }
  });

  it('its next hastenCount attacks start hastenBeats sooner (on the beat, never below 2 beats), then the 3-beat cadence returns', () => {
    const f = onlyTollerMove('peal');
    // the peal plus tolls: the attacks after a peal are tolls (the next peal waits for the clear field)
    const mix = { ...f, bosses: { ...f.bosses, toller: { ...f.bosses.toller, toll: { ...f.bosses.toller.toll, weight: 1 } } } } as Features;
    let checked = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const sim = tollerFight(mix, seed, 240, 230);
      // every attack start, whether the Toller waited before it, and how long its launch was deferred (a ring passing)
      const starts: { t: number; k: BossPattern; waited: boolean; defer: number }[] = [];
      let waited = false;
      void sim;
      const s2 = tollerFight(mix, seed, 240, 230);
      while (s2.state.bossesDefeated === 0 && s2.state.tick < 60 * 90) {
        s2.state.alive = true;
        const a0 = s2.state.boss?.attack;
        s2.step(IDLE);
        const b = s2.state.boss;
        if (b?.waitFor) waited = true;
        if (a0 && launched(s2.state) && starts.length) starts[starts.length - 1]!.defer = a0.defer ?? 0;
        if (b?.attack && b.attack.tpOut === s2.state.tick - 1) {
          starts.push({ t: b.attack.tpOut, k: b.attack.pattern, waited, defer: 0 });
          waited = false;
        }
      }
      const hc = M.peal.hastenCount;
      for (let i = 0; i + hc + 1 < starts.length; i++) {
        if (starts[i]!.k !== 'peal' || starts.slice(i + 1, i + hc + 2).some((x) => x.waited)) continue;
        // start to start: the cadence (a deferred launch delays the next start by its deferral, never shortens it);
        // a start held back by the ring rule shows as a later start (a wait): those runs are left out
        let held = false;
        for (let j = 1; j <= hc + 1; j++) {
          const want = (j <= hc ? 3 - M.peal.hastenBeats : 3) * BEAT + starts[i + j - 1]!.defer;
          if (starts[i + j]!.t - starts[i + j - 1]!.t > want) held = true;
          else expect(starts[i + j]!.t - starts[i + j - 1]!.t).toBe(want);
        }
        if (!held) checked++;
      }
    }
    expect(checked).toBeGreaterThan(3);
  });

  it('a hero within minHeroDist of the bell at the launch gets a toll instead (one segment, named toll)', () => {
    let fell = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const sim = tollerFight(F, seed, 240, 230);
      // walk under the bell during the wind-up
      run(sim, (x) => (x.state.boss?.attack ? { cursor: true, mx: 240, my: 100, buttons: 0 } : { cursor: true, mx: 240, my: 230, buttons: 0 }), (x) => launched(x.state));
      const e = sim.state.events.find((x) => x.type === 'boss_attack');
      if (!e || e.type !== 'boss_attack') continue;
      const close = Math.hypot(sim.state.hero.x - 240, sim.state.hero.y - 58) < M.peal.minHeroDist;
      expect(e.pattern).toBe(close ? 'toll' : 'peal');
      expect(sim.state.rings!.length).toBe(close ? 0 : 1);
      if (close) fell++;
    }
    expect(fell).toBeGreaterThan(5);
  });
});

describe('the ring: parry, dash, walking', () => {
  const F = onlyTollerMove('peal', withFeatures('toller', 'bossMoves', 'newHeroes'));
  for (const hero of HEROES)
    it(`${hero}: a parry on time cuts a gap and the hero survives; the first cut pays one parry; a dash survives; standing still dies`, () => {
      let paid = 0;
      for (let seed = 1; seed <= 10; seed++) {
        // parry
        const a = tollerFight(F, seed, 240, 225, 'hard', hero);
        const before = { score: a.state.parryScoreHundredths, mult: a.state.multiplier, guard: a.state.hero.guardCharges };
        run(a, parryRing, (x) => x.state.events.some((e) => e.type === 'ring_end') || (x.state.rings?.[0]?.r ?? 0) > 260, true);
        expect(a.state.alive, `${hero} seed ${seed} parry`).toBe(true);
        const ring = a.state.rings?.[0];
        if (ring) expect(ring.gaps.length).toBeGreaterThanOrEqual(1);
        expect(a.state.parryScoreHundredths - before.score).toBe(TUNING.score.parryBase * before.mult);
        expect(a.state.hero.guardCharges).toBe(before.guard); // never a guard charge from a cut
        paid++;
        // dash just before the band arrives
        const b = tollerFight(F, seed, 240, 225, 'hard', hero);
        run(b, (x) => {
          const r = x.state.rings?.[0];
          const d = r ? Math.hypot(x.state.hero.x - r.x, x.state.hero.y - r.y) - r.r : 99;
          return d > 0 && d < 8 ? { cursor: true, mx: 240, my: 100, buttons: BTN_DASH } : IDLE;
        }, (x) => (x.state.rings?.[0]?.r ?? 0) > 260 || x.state.events.some((e) => e.type === 'ring_end'), true);
        expect(b.state.alive, `${hero} seed ${seed} dash`).toBe(true);
        // standing (or walking: the ring is full) dies
        const c = tollerFight(F, seed, 240, 225, 'hard', hero);
        run(c, () => IDLE, (x) => (x.state.rings?.[0]?.r ?? 0) > 260, true);
        expect(c.state.alive).toBe(false);
        expect(c.state.events.find((e) => e.type === 'death')).toMatchObject({ by: -4 });
      }
      expect(paid).toBe(10);
    });

  it('the echo: holds outside the arena, returns at 70%; cut gaps persist; a cut on the way back pays nothing; life <= 8 s', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const sim = tollerFight(onlyTollerMove('echo'), seed, 240, 225);
      let start = -1;
      let hold = -1;
      let back = -1;
      let end = -1;
      const paid: boolean[] = [];
      let gapsAtHold = 0;
      let returning = 0;
      run(sim, parryRing, (x) => end >= 0, true);
      const s2 = tollerFight(onlyTollerMove('echo'), seed, 240, 225);
      while (end < 0 && s2.state.tick < 60 * 60) {
        if (!s2.state.alive) break;
        s2.step(parryRing(s2));
        const s = s2.state;
        const ring = s.rings?.[0];
        for (const e of s.events) {
          if (e.type === 'boss_ring') start = s.tick - 1;
          if (e.type === 'ring_cut') paid.push(e.paid);
          if (e.type === 'ring_end') end = s.tick - 1;
        }
        if (ring && ringReturning(ring, s2.params)) returning++;
        if (ring && ring.phase === 'hold' && hold < 0) {
          hold = s.tick - 1;
          gapsAtHold = ring.gaps.length;
          expect(ring.r - ring.halfWidth).toBeGreaterThan(Math.hypot(Math.max(ring.x - 48, 432 - ring.x), Math.max(ring.y - 27, 243 - ring.y)));
          expect(ring.back).toBeCloseTo(ring.speed * M.echo.returnFactor, 12);
        }
        if (ring && ring.phase === 'back' && back < 0) {
          back = s.tick - 1;
          expect(ring.gaps.length).toBe(gapsAtHold); // the gaps persist
        }
      }
      expect(s2.state.alive, `seed ${seed}`).toBe(true);
      expect(back - hold).toBe(Math.round(M.echo.holdSeconds * 60));
      expect(returning, `seed ${seed}`).toBeGreaterThanOrEqual(45); // the full view's bone border marks
      expect(end - start).toBeLessThanOrEqual(M.echo.maxLifeSeconds * 60);
      expect(paid[0]).toBe(true);
      expect(paid.slice(1).every((x) => !x)).toBe(true);
      expect(paid.length).toBeGreaterThanOrEqual(2); // out and back
    }
  });
});

describe('the toller with the new moves: the rules of the whole fight', () => {
  const ALL = withFeatures('bosses', 'bossMoves', 'newHeroes');
  it('never two rings; a new move never starts while an earlier hazard lives, never takes the last segment; no launch while a ring is about to reach the hero', { timeout: 60_000 }, () => {
    const seen: Record<string, number> = {};
    for (let seed = 1; seed <= 24; seed++) {
      const sim = new Sim(seed * 3, seed % 3 === 0 ? 'medium' : 'hard', { hero: HEROES[seed % HEROES.length]!, features: ALL, startWave: 3, firstBoss: 'toller' });
      const frames = mulberryInputs(seed, 60 * 100);
      for (let i = 0; sim.state.bossesDefeated === 0 && i < 60 * 100; i++) {
        const pre = structuredClone(sim.state);
        sim.state.alive = true;
        sim.step(frames[i]!);
        const s = sim.state;
        const b = s.boss;
        expect((s.rings ?? []).length).toBeLessThanOrEqual(1);
        if (b?.attack && b.attack.tpOut === s.tick - 1 && (b.attack.pattern === 'peal' || b.attack.pattern === 'echo' || b.attack.pattern === 'chains')) {
          seen[b.attack.pattern] = (seen[b.attack.pattern] ?? 0) + 1;
          expect(earlierHazardsAlive(pre, pre.boss!)).toBe(false);
          expect(b.remaining).toBeGreaterThan(1);
        }
        if (launched(s) && pre.rings?.length) {
          // the deferral rule, checked on the state the launch saw (the hero already moved this tick)
          const seenByLaunch = { ...pre, hero: { ...pre.hero, x: s.hero.x, y: s.hero.y } };
          expect(ringBlocks(seenByLaunch, sim.params), `seed ${seed} tick ${s.tick - 1}`).toBe(false);
        }
      }
      expect(sim.state.bossesDefeated).toBe(1);
    }
    for (const k of ['peal', 'echo', 'chains']) expect(seen[k] ?? 0, k).toBeGreaterThan(3);
  });
});

describe('the chains', () => {
  const F = onlyTollerMove('chains');
  /** The first chain cast of a fight with the hero idle at (hx, hy): the sim at its landing tick. */
  function toLanding(seed: number, kind?: 'iron' | 'break', input: (sim: Sim) => InputFrame = () => IDLE): Sim | null {
    const sim = tollerFight(F, seed, 300, 200);
    run(sim, input, (x) => launched(x.state));
    if (!launched(sim.state)) return null;
    const bind = sim.state.events.find((e) => e.type === 'chain_bind' || e.type === 'chain_miss');
    if (kind && (!bind || bind.type !== 'chain_bind' || bind.kind !== kind)) return null;
    return sim;
  }

  it('the spot is the hero position at the wind-up start, marked >= 0.75 s (whole beats); the landing is the launch', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const sim = tollerFight(F, seed, 300, 200);
      run(sim, () => IDLE, (x) => !!x.state.chain);
      const c = sim.state.chain!;
      expect([c.x, c.y]).toEqual([300, 200]);
      expect(c.land - c.start).toBeGreaterThanOrEqual(45);
      expect((c.land - c.start) % BEAT).toBe(0);
      run(sim, () => IDLE, (x) => launched(x.state));
      expect(sim.state.tick - 1).toBe(c.land);
      expect(sim.state.events.some((e) => e.type === 'chain_bind')).toBe(true);
    }
  });

  it('a hero who walked out of the spot is not bound (the chain is gone)', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const sim = toLanding(seed, undefined, (x) => (x.state.chain ? { cursor: true, mx: 360, my: 200, buttons: 0 } : IDLE));
      expect(sim!.state.events.some((e) => e.type === 'chain_miss')).toBe(true);
      expect(sim!.state.chain).toBeNull();
    }
  });

  it('IRON: no movement (the aim still follows), the parry works, the dash breaks it at once; else it lasts ironSeconds', () => {
    let n = 0;
    for (let seed = 1; seed <= 40 && n < 6; seed++) {
      const sim = toLanding(seed, 'iron');
      if (!sim) continue;
      n++;
      const s = sim.state;
      const at = [s.hero.x, s.hero.y];
      const t0 = s.tick - 1;
      for (let i = 0; i < 20; i++) sim.step({ cursor: true, mx: 100, my: 100, buttons: i === 10 ? BTN_PARRY : 0 });
      expect([s.hero.x, s.hero.y]).toEqual(at);
      expect(s.hero.aimX).toBeLessThan(0); // facing up-left, where the input points
      expect(s.hero.parryStart).toBe(t0 + 11);
      expect(s.chain?.bound).toBe(true);
      sim.step({ cursor: true, mx: 100, my: 100, buttons: BTN_DASH });
      expect(s.chain).toBeNull();
      expect(s.events).toContainEqual({ type: 'chain_free', how: 'dash' });
      expect(s.hero.x).not.toBe(at[0]);
      // without the dash: free after ironSeconds (real ticks)
      const sim2 = toLanding(seed, 'iron')!;
      run(sim2, () => IDLE, (x) => x.state.events.some((e) => e.type === 'chain_free'));
      expect(sim2.state.tick - 1 - t0).toBe(Math.round(M.chains.ironSeconds * 60));
    }
    expect(n).toBeGreaterThanOrEqual(3);
  });

  it('IRON is cast only with the dash ready (the escape exists)', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const sim = tollerFight(F, seed, 300, 200);
      run(sim, (x) => ({ ...IDLE, buttons: x.state.tick % 97 === 0 ? BTN_DASH : 0 }), () => false);
    }
    for (let seed = 1; seed <= 30; seed++) {
      const sim = tollerFight(F, seed, 300, 200);
      while (sim.state.bossesDefeated === 0 && sim.state.tick < 60 * 80) {
        sim.state.alive = true;
        sim.step({ cursor: false, mx: 0, my: 0, buttons: sim.state.tick % 97 === 0 ? BTN_DASH : 0 });
        for (const e of sim.state.events)
          if (e.type === 'chain_bind' && e.kind === 'iron') expect(sim.state.tick - 1 - sim.state.hero.dashStart).toBeGreaterThanOrEqual(sim.params.dashCooldown);
        if (sim.state.boss?.attack?.pattern === 'chains' && sim.state.boss.attack.tpOut === sim.state.tick - 1 && sim.state.chain!.kind === 'iron')
          expect(sim.state.tick - 1 - sim.state.hero.dashStart).toBeGreaterThanOrEqual(sim.params.dashCooldown);
      }
    }
  });

  it('PARRY-BREAK: no dash; every pulse counts, 3 free the hero; else maxSeconds; meanwhile only tolls, their rings 2 beats apart', () => {
    let n = 0;
    for (let seed = 1; seed <= 40 && n < 6; seed++) {
      const sim = toLanding(seed, 'break');
      if (!sim) continue;
      n++;
      const s = sim.state;
      const at = [s.hero.x, s.hero.y];
      sim.step({ cursor: true, mx: 100, my: 100, buttons: BTN_DASH });
      expect(s.events.some((e) => e.type === 'dash_start')).toBe(false);
      expect([s.hero.x, s.hero.y]).toEqual(at);
      // three pulses (whiffs count too) free it
      let pulses = 0;
      run(sim, (x) => {
        const ready = x.state.tick - x.state.hero.parryStart >= 90;
        return { ...IDLE, buttons: ready ? BTN_PARRY : 0 };
      }, (x) => {
        if (x.state.events.some((e) => e.type === 'parry_start')) pulses++;
        return x.state.events.some((e) => e.type === 'chain_free');
      });
      expect(pulses).toBe(M.chains.breakParries);
      expect(s.events).toContainEqual({ type: 'chain_free', how: 'parries' });
      // without a pulse: maxSeconds; only tolls launch meanwhile, their rings boundRingBeats apart
      const sim2 = toLanding(seed, 'break')!;
      const t0 = sim2.state.tick - 1;
      const tolls: number[] = [];
      run(sim2, () => IDLE, (x) => {
        for (const e of x.state.events) {
          if (e.type === 'boss_attack' && x.state.tick - 1 > t0) expect(e.pattern).toBe('toll');
          if (e.type === 'boss_toll' && x.state.chain?.bound) tolls.push(x.state.tick - 1);
        }
        return x.state.events.some((e) => e.type === 'chain_free');
      });
      // one attack at a time: the next toll starts only once the last one's rings are out (its rings never interleave)
      for (let i = 1; i < tolls.length; i++) expect(tolls[i]! - tolls[i - 1]!).toBeGreaterThanOrEqual(M.chains.boundRingBeats * BEAT);
      expect(sim2.state.tick - 1 - t0).toBe(Math.round(M.chains.maxSeconds * 60));
    }
    expect(n).toBeGreaterThanOrEqual(3);
  });

  it('a bind ends at once when its boss is defeated', () => {
    const sim = toLanding(2)!;
    expect(sim.state.chain?.bound).toBe(true);
    sim.state.boss!.remaining = 0;
    sim.state.boss!.deathTick = sim.state.tick;
    sim.step(IDLE);
    expect(sim.state.chain).toBeNull();
    expect(sim.state.events).toContainEqual({ type: 'chain_free', how: 'boss' });
  });
});

// ------------------------------------------------------------------ block 5: the proofs (432 seeds)

const SEEDS = Number(process.env.NG_SEEDS ?? 432);
const SPOTS: [string, number, number][] = [['centre', 240, 135], ['bottom-left', 52, 239], ['bottom-right', 428, 239], ['bottom', 240, 239], ['left', 52, 135], ['right', 428, 135], ['top-left', 52, 31], ['top-right', 428, 31], ['low-centre', 240, 200]];

/** Case `seed` of the proofs: spot, difficulty and hero are independent (432 seeds: every combination four times). */
function caseOf(seed: number): { spot: string; hx: number; hy: number; d: 'easy' | 'medium' | 'hard'; hero: HeroId; name: string } {
  const [spot, hx, hy] = SPOTS[seed % SPOTS.length]!;
  const d = (['easy', 'medium', 'hard'] as const)[Math.floor(seed / SPOTS.length) % 3]!;
  const hero = HEROES[Math.floor(seed / (SPOTS.length * 3)) % HEROES.length]!;
  return { spot, hx, hy, d, hero, name: `seed ${seed} ${spot} ${d} ${hero}` };
}

/**
 * What a player does with the violet shots when he cannot walk: turn (slowly) to the one that would hit him first and
 * press once it is within `reach` x the parry radius. Shots that miss him are left alone (a pulse costs the recovery).
 */
function parryWhatHits(sim: Sim, reach = 1): InputFrame {
  const h = sim.state.hero;
  const p = sim.params;
  let first: { x: number; y: number; r: number } | null = null;
  let soonest = Infinity;
  for (const q of sim.state.projectiles) {
    const rx = q.x - h.x;
    const ry = q.y - h.y;
    const v2 = q.vx * q.vx + q.vy * q.vy;
    const t = v2 > 0 ? -(rx * q.vx + ry * q.vy) / v2 : -1; // ticks to its closest approach
    if (t < 0 || t >= soonest || Math.hypot(rx + q.vx * t, ry + q.vy * t) > p.heroRadius + q.radius + 1) continue;
    soonest = t;
    first = { x: rx, y: ry, r: q.radius };
  }
  if (!first) return IDLE;
  const d = Math.hypot(first.x, first.y) || 1;
  return { cursor: false, mx: Math.round((first.x / d) * 30), my: Math.round((first.y / d) * 30), buttons: d <= p.parryRadius * reach + first.r ? BTN_PARRY : 0 };
}

/** The dash answer: dash across the band just before it touches; between the passes of an echo, walk in to the bell. */
function dashRing(sim: Sim): InputFrame {
  const s = sim.state;
  const h = s.hero;
  const ring = s.rings?.[0];
  if (!ring) return IDLE;
  const d = Math.hypot(h.x - ring.x, h.y - ring.y) || 1;
  const gap = Math.abs(d - ring.r) - ring.halfWidth - sim.params.heroRadius;
  const coming = ring.phase === 'grow' ? ring.r < d : ring.r > d;
  const inward = ring.phase === 'grow' ? -1 : 1;
  const ready = s.tick - h.dashStart >= sim.params.dashCooldown;
  if (coming && gap > 0 && gap < 5 && ready) {
    // across the band: outwards needs room before the arena edge; else through the bell to the ring's far side
    const ux = ((h.x - ring.x) / d) * inward;
    const uy = ((h.y - ring.y) / d) * inward;
    const room = (k: number): boolean => {
      const ex = h.x + ux * k * 30;
      const ey = h.y + uy * k * 30;
      return ex > 52 && ex < 428 && ey > 31 && ey < 239;
    };
    const k = room(1) ? 1 : -1;
    return { cursor: true, mx: Math.round(h.x + ux * 40 * k), my: Math.round(h.y + uy * 40 * k), buttons: BTN_DASH };
  }
  // an echo out beyond the hero: walk in to the bell (its return then comes later than the dash's cooldown)
  if (ring.echo && ring.r > d && d > 24) return { cursor: true, mx: Math.round(ring.x + ((h.x - ring.x) / d) * 20), my: Math.round(ring.y + ((h.y - ring.y) / d) * 20), buttons: 0 };
  return parryWhatHits(sim); // the ring has passed him: the violet toll that follows is parried
}

describe('the ring proof: a hero who parries on time, or dashes, survives; one who only walks dies (432 seeds)', () => {
  for (const kind of ['peal', 'echo'] as const)
    it(`${kind}: every hero spot, all four heroes, every difficulty`, { timeout: 600_000 }, () => {
      const F = onlyTollerMove(kind, withFeatures('toller', 'bossMoves', 'bossMotion', 'bossOrder', 'newHeroes'));
      const fails: string[] = [];
      let rings = 0;
      for (let seed = 1; seed <= SEEDS; seed++) {
        const { hx, hy, d, hero, name } = caseOf(seed);
        const live = (input: (sim: Sim) => InputFrame): { ring: boolean; alive: boolean; by: number } => {
          const sim = tollerFight(F, seed, hx, hy, d, hero);
          let ring = false;
          let ended = false;
          while (!ended && sim.state.alive && sim.state.tick < 60 * 30) {
            sim.step(input(sim));
            for (const e of sim.state.events) {
              if (e.type === 'boss_ring') ring = true;
              if (e.type === 'ring_end') ended = true;
              if (e.type === 'boss_attack' && !ring && e.pattern === 'toll') ended = true; // too close to the bell: a toll
            }
          }
          const death = sim.state.events.find((e) => e.type === 'death');
          return { ring, alive: sim.state.alive, by: death && death.type === 'death' ? death.by : 0 };
        };
        const walks: ((sim: Sim) => InputFrame)[] = [() => IDLE, (sim) => ({ ...botInput(sim, { parry: false }), buttons: 0 })];
        for (const [tx, ty] of [[60, 35], [420, 35], [60, 235], [420, 235], [240, 235], [240, 35]]) walks.push(() => ({ cursor: true, mx: tx!, my: ty!, buttons: 0 }));
        const parry = live(parryRing);
        if (!parry.ring) continue; // the hero stood within minHeroDist of the bell: the attack was a toll
        rings++;
        if (!parry.alive) fails.push(`${name}: the parry did not answer it`);
        if (!live(dashRing).alive) fails.push(`${name}: the dash did not answer it`);
        for (const [i, w] of walks.entries()) {
          const r = live(w);
          // (walking under the bell before the launch turns the ring into a toll: the rule of minHeroDist, not a pass)
          if (r.ring && (r.alive || r.by !== -4)) fails.push(`${name}: walk ${i} was not killed by the ring (${r.alive ? 'alive' : r.by})`);
        }
      }
      expect(fails).toEqual([]);
      expect(rings).toBeGreaterThan(SEEDS * 0.5);
    });
});

describe('the chains proof (432 seeds)', () => {
  const base = withFeatures('toller', 'bossMoves', 'bossMotion', 'bossOrder', 'newHeroes');
  // the chains first (weight 100), then the Toller's whole table at its usual weights
  const F = { ...base, bossMoves: { ...base.bossMoves, toller: { ...base.bossMoves.toller, chains: { ...base.bossMoves.toller.chains, weight: 100 } } } } as Features;
  /** When the shot that would hit is parried (each must get through): at the edge of the reach, at three quarters, at half of it. */
  const TIMINGS = [1, 0.75, 0.5];
  /** Stay on the spot; bound: IRON dashes out after a human reaction, BREAK parries the shots that would hit (`freed`: and goes on). */
  const boundAnswer = (reach: number) => (sim: Sim, freed: boolean): InputFrame => {
    const s = sim.state;
    const c = s.chain;
    if (c?.bound && c.kind === 'iron' && s.tick - c.land >= 12) return { cursor: true, mx: 240, my: 200, buttons: BTN_DASH };
    return freed || (c?.bound && c.kind === 'break') ? parryWhatHits(sim, reach) : IDLE;
  };
  it('walking out of the spot is never bound; bound, the dash (iron) or the parry (break) always gets the hero through the bind; bound and idle, it can kill', { timeout: 600_000 }, () => {
    const fails: string[] = [];
    let iron = 0;
    let brk = 0;
    let idleDeaths = 0;
    for (let seed = 1; seed <= SEEDS; seed++) {
      const { hx, hy, d, hero, name } = caseOf(seed);
      const play = (input: (sim: Sim, freed: boolean) => InputFrame): { kind: string; bound: boolean; alive: boolean } => {
        const sim = tollerFight(F, seed, hx, hy, d, hero);
        let kind = '';
        let bound = false;
        let free = -1;
        while (sim.state.alive && sim.state.tick < 60 * 40 && (free < 0 || sim.state.tick < free + 30)) {
          sim.step(input(sim, free >= 0));
          for (const e of sim.state.events) {
            if (e.type === 'boss_chain' && !kind) kind = e.kind;
            if (e.type === 'chain_bind') bound = true;
            if ((e.type === 'chain_free' || e.type === 'chain_miss') && free < 0) free = sim.state.tick;
          }
        }
        return { kind, bound, alive: sim.state.alive };
      };
      // walking out of the spot during the telegraph: never bound
      const out = play((sim) => (sim.state.chain && !sim.state.chain.bound ? { cursor: true, mx: Math.round(sim.state.chain.x + (sim.state.chain.x < 240 ? 40 : -40)), my: Math.round(sim.state.chain.y), buttons: 0 } : IDLE));
      if (out.bound) fails.push(`${name}: bound after walking out`);
      const ans = TIMINGS.map((reach) => play(boundAnswer(reach)));
      const { bound, kind } = ans[0]!;
      if (!bound) continue;
      if (kind === 'iron') iron++;
      else brk++;
      for (const [i, a] of ans.entries()) if (!a.alive) fails.push(`${name} ${kind}: the answer (parry at ${TIMINGS[i]} x the reach) did not get through the bind`);
      if (kind === 'break' && !play(() => IDLE).alive) idleDeaths++;
    }
    expect(fails).toEqual([]);
    expect(iron).toBeGreaterThan(SEEDS * 0.2);
    expect(brk).toBeGreaterThan(SEEDS * 0.2);
    console.log(`chains proof: ${iron} iron and ${brk} parry-break binds answered at every timing; ${idleDeaths} of ${brk} idle parry-break binds died`);
    // bound, walking is no answer (the hero cannot move: the IRON / PARRY-BREAK tests above) and standing is not one
    // either: a parry-break bind left alone is lethal in a share of the casts (the toll rings are not closed walls)
    expect(idleDeaths).toBeGreaterThan(0);
  });

  it('no hazard can reach a bound hero without an answer: under BREAK only parryable shots, rings one at a time; under IRON the dash is ready', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const sim = new Sim(seed, (['easy', 'medium', 'hard'] as const)[seed % 3]!, { hero: HEROES[Math.floor(seed / 3) % HEROES.length]!, features: withFeatures('bosses', 'bossOrder', 'bossMotion', 'bossMoves', 'newHeroes'), startWave: 3, firstBoss: 'toller' });
      const frames = mulberryInputs(seed, 60 * 100);
      let lastToll = -1;
      for (let i = 0; sim.state.bossesDefeated === 0 && i < 60 * 100; i++) {
        sim.state.alive = true;
        sim.step(frames[i]!);
        const s = sim.state;
        for (const e of s.events) if (e.type === 'chain_bind' && e.kind === 'iron') expect(s.tick - 1 - s.hero.dashStart).toBeGreaterThanOrEqual(sim.params.dashCooldown);
        if (!(s.chain?.bound && s.chain.kind === 'break')) continue;
        for (const pr of s.projectiles) if (pr.boss > 0 && pr.boss !== s.chain.serial) expect(pr.parryable, `seed ${seed} ${pr.kind}`).toBe(true);
        expect(s.beams.length).toBe(0);
        expect(s.rings!.length).toBe(0);
        for (const e of s.events)
          if (e.type === 'boss_toll') {
            if (lastToll >= 0) expect(s.tick - 1 - lastToll).toBeGreaterThanOrEqual(M.chains.boundRingBeats * BEAT);
            lastToll = s.tick - 1;
          }
      }
    }
  });
});

describe('entity caps with every block on (U3b)', () => {
  it('rings <= 1, chains <= 1, soulfire <= 12 orbs, grasp <= 3 hands x 6 blades', () => {
    const f = withFeatures('bosses', 'bossOrder', 'bossMotion', 'bossMoves', 'newHeroes');
    const caps = { rings: 0, chains: 0, soul: 0, hands: 0, blades: 0 };
    for (const kind of ['toller', 'lich'] as const)
      for (let seed = 1; seed <= 20; seed++) {
        const sim = new Sim(seed, 'hard', { hero: HEROES[seed % HEROES.length]!, features: f, startWave: 3, firstBoss: kind });
        const pat = new Map<number, BossPattern>();
        const frames = mulberryInputs(seed, 60 * 100);
        for (let i = 0; sim.state.bossesDefeated === 0 && i < 60 * 100; i++) {
          sim.state.alive = true;
          sim.step(frames[i]!);
          const s = sim.state;
          for (const e of s.events) if (e.type === 'boss_attack') pat.set(s.boss!.serial, e.pattern);
          caps.rings = Math.max(caps.rings, s.rings?.length ?? 0);
          caps.chains = Math.max(caps.chains, s.chain ? 1 : 0);
          const per = new Map<number, number>();
          for (const pr of s.projectiles) if (pr.boss > 0) per.set(pr.boss, (per.get(pr.boss) ?? 0) + 1);
          for (const [serial, n] of per) {
            if (pat.get(serial) === 'soulfire') caps.soul = Math.max(caps.soul, n);
            if (pat.get(serial) === 'grasp') caps.blades = Math.max(caps.blades, n);
          }
          const b = s.boss;
          if (b) caps.hands = Math.max(caps.hands, (b.attack?.pattern === 'grasp' ? b.attack.points.length : 0) + (b.pending ?? []).filter((e) => e.op === 'grasp').length);
        }
      }
    expect(caps.rings).toBe(1);
    expect(caps.chains).toBe(1);
    expect(caps.soul).toBeLessThanOrEqual(12);
    expect(caps.hands).toBeLessThanOrEqual(3);
    expect(caps.blades).toBeLessThanOrEqual(3 * 6);
    console.log(`U3b entity caps: ${JSON.stringify(caps)}`);
  });
});

describe('review fixes (adversarial review of U3b)', () => {
  it('a held dash key never stalls a Toller fight (an iron chain without the dash ready becomes a toll, no wait)', { timeout: 120_000 }, () => {
    const f = withFeatures('toller', 'bossMoves', 'newHeroes');
    for (let seed = 1; seed <= 20; seed++) {
      const sim = new Sim(seed, 'hard', { hero: seed % 2 ? 'wisp' : 'mage', features: f, startWave: 3, firstBoss: 'toller' });
      while (sim.state.bossesDefeated === 0 && sim.state.tick < 60 * 120) {
        sim.state.alive = true;
        sim.step({ cursor: false, mx: 0, my: 0, buttons: BTN_DASH });
        for (const e of sim.state.events) if (e.type === 'chain_bind' && e.kind === 'iron') expect(sim.state.tick - 1 - sim.state.hero.dashStart).toBeGreaterThanOrEqual(sim.params.dashCooldown);
      }
      expect(sim.state.bossesDefeated, `seed ${seed}`).toBe(1);
    }
  });
});
