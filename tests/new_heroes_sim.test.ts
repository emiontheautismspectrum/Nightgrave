/**
 * The rules of the two new heroes (FEATURES.newHeroes, stage H3): the Mage's BLINK and WARD, the Monk's PALM and the
 * per-hero dash cooldown. Everything runs with this block alone (`withFeatures('newHeroes')`): no other rule can blur them.
 * With the block off nothing knows of them: tests/new_heroes.test.ts.
 */
import { describe, expect, it } from 'vitest';
import { withFeatures } from '../src/data/features';
import { HERO_IDS, HEROES, type HeroId } from '../src/data/heroes';
import { TUNING, type Difficulty } from '../src/data/tuning';
import { BTN_DASH, BTN_PARRY, NEUTRAL_INPUT, type InputFrame } from '../src/sim/input';
import { makeParams } from '../src/sim/params';
import { inParryZone } from '../src/sim/parryZone';
import { encodeReplay, playReplay } from '../src/sim/replay';
import { dashCooldownLeft, isInvulnerable, Sim, spawnProjectile } from '../src/sim/sim';
import type { ProjectileKind, SimEvent } from '../src/sim/state';
import { landChain } from '../src/sim/tollerMoves';
import { dailySeed } from '../src/shared/daily';
import { botInputClamped } from './bot';
import { mulberryInputs } from './scripted';

const NEW = withFeatures('newHeroes');
/** Everything dark at once: the release this stage prepares. */
const ALL = withFeatures('newHeroes', 'patternPack', 'knot', 'briar', 'bosses', 'bossOrder', 'bossMotion', 'bossMoves');
const MAGE = NEW.newHeroes.mage;
const MONK = NEW.newHeroes.monk;
const WARD = MAGE.ability.kind === 'ward' ? MAGE.ability : (null as never);
const WARD_TICKS = Math.round(WARD.seconds * 60);

const idle = (): InputFrame => ({ ...NEUTRAL_INPUT });
const parry = (): InputFrame => ({ ...NEUTRAL_INPUT, buttons: BTN_PARRY });
/** A dash pressed with the stick held toward (mx, my). */
const dash = (mx: number, my: number): InputFrame => ({ cursor: false, mx, my, buttons: BTN_DASH });
const ev = (sim: Sim, f: InputFrame): SimEvent[] => (sim.step(f), [...sim.state.events]);
const wait = (sim: Sim, n: number): SimEvent[] => {
  const out: SimEvent[] = [];
  for (let i = 0; i < n; i++) out.push(...ev(sim, idle()));
  return out;
};
const fresh = (hero: HeroId, d: Difficulty = 'medium', features = NEW): Sim => new Sim(7, d, { spawner: false, hero, features });
/** A still projectile at the hero + (dx, dy). */
const put = (sim: Sim, kind: ProjectileKind, dx: number, dy: number, vx = 0, vy = 0) => spawnProjectile(sim.state, sim.params, kind, sim.state.hero.x + dx, sim.state.hero.y + dy, vx, vy);
const of = <K extends SimEvent['type']>(l: SimEvent[], type: K) => l.filter((e): e is Extract<SimEvent, { type: K }> => e.type === type);
const ids = (sim: Sim): number[] => sim.state.projectiles.map((q) => q.id);

describe('BLINK (the Mage\'s dash)', () => {
  it('jumps the whole distance on the tick it is pressed; the next tick she only walks', () => {
    const sim = fresh('mage');
    const h = sim.state.hero;
    const [x0, y0] = [h.x, h.y];
    const e = ev(sim, dash(100, 0));
    expect([h.x - x0, h.y - y0]).toEqual([MAGE.dashDistance, 0]);
    expect(of(e, 'dash_start')).toHaveLength(1);
    expect(of(e, 'blink')).toEqual([{ type: 'blink', x0, y0, x1: h.x, y1: h.y }]);
    const x1 = h.x;
    sim.step({ cursor: false, mx: 100, my: 0, buttons: 0 });
    expect(h.x - x1).toBeCloseTo(sim.params.heroSpeed, 9);
  });

  it('a glide hero has no blink event and still needs the whole dash time', () => {
    for (const hero of ['knight', 'wisp', 'monk'] as const) {
      const sim = fresh(hero);
      const x0 = sim.state.hero.x;
      const e = ev(sim, dash(100, 0));
      expect(of(e, 'blink')).toEqual([]);
      expect(sim.state.hero.x - x0).toBeCloseTo(sim.params.dashSpeed, 9);
      e.push(...wait(sim, sim.params.dashTicks - 1));
      expect(of(e, 'blink')).toEqual([]);
      expect(sim.state.hero.x - x0).toBeCloseTo({ knight: HEROES.knight, wisp: HEROES.wisp, monk: MONK }[hero].dashDistance, 6);
    }
  });

  it('i-frames as a dash: harmless exactly as long as the dash i-frames, then an orb on her kills', () => {
    const sim = fresh('mage');
    ev(sim, dash(100, 0));
    put(sim, 'blade', 0, 0);
    // the renderer and the sim ask the same function: invulnerable at ticks start .. start + dashInvuln - 1
    for (let i = 1; i < sim.params.dashInvuln; i++) {
      expect(isInvulnerable(sim.state, sim.params), `tick ${i}`).toBe(true);
      sim.step(idle());
      expect(sim.state.alive).toBe(true);
    }
    expect(isInvulnerable(sim.state, sim.params)).toBe(false);
    sim.step(idle());
    expect(sim.state.alive).toBe(false);
  });

  it('nothing on the skipped path counts: blades, a lethal sigil and pickups between start and landing are passed', () => {
    const sim = fresh('mage');
    const h = sim.state.hero;
    const blades = [15, 25, 35, 45].map((dx) => put(sim, 'blade', dx, 0));
    sim.state.sigils.push({ id: 900, x: h.x + 30, y: h.y, r: 14, start: 0, fill: 0, end: 500, gone: 520 });
    sim.state.pickup = { id: 901, kind: 'slow', x: h.x + 30, y: h.y, born: 0, expires: 10_000 };
    const e = ev(sim, dash(100, 0));
    expect(of(e, 'pickup_take')).toEqual([]);
    expect(sim.state.pickup).not.toBeNull();
    expect(of(wait(sim, 30), 'death')).toEqual([]);
    expect(sim.state.alive).toBe(true);
    expect(blades.every((b) => ids(sim).includes(b.id))).toBe(true);
  });

  it('is clamped to the arena: into a wall she lands on its edge, from the wall she stays; the cooldown is paid', () => {
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1]] as const) {
      const sim = fresh('mage');
      const p = sim.params;
      const h = sim.state.hero;
      const i = p.heroInset;
      h.x = dx > 0 ? p.x1 - i - 10 : dx < 0 ? p.x0 + i + 10 : 240;
      h.y = dy > 0 ? p.y1 - i - 10 : dy < 0 ? p.y0 + i + 10 : 135;
      ev(sim, dash(dx * 70, dy * 70));
      expect(h.x).toBeGreaterThanOrEqual(p.x0 + i);
      expect(h.x).toBeLessThanOrEqual(p.x1 - i);
      expect(h.y).toBeGreaterThanOrEqual(p.y0 + i);
      expect(h.y).toBeLessThanOrEqual(p.y1 - i);
      if (dx) expect(h.x).toBe(dx > 0 ? p.x1 - i : p.x0 + i);
      if (dy) expect(h.y).toBe(dy > 0 ? p.y1 - i : p.y0 + i);
      expect(dashCooldownLeft(sim.state, p)).toBe(p.dashCooldown - 1);
      // again straight into the wall: no NaN, no way out
      h.dashStart = -1e9;
      ev(sim, dash(dx * 70, dy * 70));
      expect(Number.isFinite(h.x) && Number.isFinite(h.y)).toBe(true);
      expect(h.x <= p.x1 - i && h.x >= p.x0 + i && h.y <= p.y1 - i && h.y >= p.y0 + i).toBe(true);
    }
  });

  it('landing on a lethal sigil: harmless during the i-frames, lethal for a Mage who stays, harmless for one who leaves', () => {
    for (const leave of [false, true]) {
      const sim = fresh('mage');
      const h = sim.state.hero;
      sim.state.sigils.push({ id: 900, x: h.x + MAGE.dashDistance, y: h.y, r: 14, start: 0, fill: 0, end: 500, gone: 520 });
      ev(sim, dash(100, 0));
      const out: InputFrame = leave ? { cursor: false, mx: 100, my: 0, buttons: 0 } : idle();
      for (let i = 1; i < sim.params.dashInvuln; i++) sim.step(out);
      expect(sim.state.alive).toBe(true);
      sim.step(out);
      expect(sim.state.alive).toBe(leave);
    }
  });

  it('never turns the aim, with the stick or the cursor, whatever the direction', () => {
    for (const a of [0, 45, 90, 135, 180, 225, 270, 315]) {
      const [dx, dy] = [Math.cos((a * Math.PI) / 180), Math.sin((a * Math.PI) / 180)];
      const stick = fresh('mage');
      stick.step(dash(Math.round(dx * 100), Math.round(dy * 100)));
      expect([stick.state.hero.aimX, stick.state.hero.aimY], `stick ${a}`).toEqual([1, 0]);
      const mouse = fresh('mage');
      const h = mouse.state.hero;
      mouse.step({ cursor: true, mx: Math.round(h.x + dx * 80), my: Math.round(h.y + dy * 80), buttons: BTN_DASH });
      expect([h.aimX, h.aimY], `cursor ${a}`).toEqual([1, 0]);
      expect(Math.hypot(h.x - 240, h.y - 135)).toBeCloseTo(MAGE.dashDistance, 6);
    }
  });

  it('the dash cooldown is per hero: hers is shorter, the others keep the common one; a press is buffered as before', () => {
    const common = Math.round(TUNING.dash.cooldownSeconds * 60);
    const own = Math.round(MAGE.dashCooldownSeconds! * 60);
    for (const [hero, want] of [['knight', common], ['wisp', common], ['mage', own], ['monk', common]] as const) {
      const sim = fresh(hero);
      expect(sim.params.dashCooldown, hero).toBe(want);
      let e = ev(sim, dash(10, 0));
      expect(of(e, 'dash_start')).toHaveLength(1);
      e = [];
      const buffer = sim.params.dashBuffer;
      for (let i = 1; i < want; i++) e.push(...ev(sim, i === want - buffer ? dash(-10, 0) : idle()));
      expect(of(e, 'dash_start'), hero).toEqual([]);
      expect(of(ev(sim, idle()), 'dash_start'), hero).toHaveLength(1);
    }
    expect(own).toBeLessThan(common);
  });

  it('frees her from an iron chain at once; a parry-break chain allows no blink', () => {
    const chained = (kind: 'iron' | 'break'): Sim => {
      const sim = new Sim(11, 'hard', { hero: 'mage', features: ALL, startWave: 3, firstBoss: 'toller' });
      while (!sim.state.boss || sim.state.tick < sim.state.boss.introEnd) sim.step(idle());
      const h = sim.state.hero;
      sim.state.projectiles = [];
      sim.state.chain = { serial: 1, kind, x: h.x, y: h.y, r: 12, start: sim.state.tick - 60, land: sim.state.tick - 1, bound: true, until: sim.state.tick + 200, left: 3 };
      return sim;
    };
    const iron = chained('iron');
    const x0 = iron.state.hero.x;
    const e = ev(iron, dash(-100, 0));
    expect(of(e, 'chain_free')).toEqual([{ type: 'chain_free', how: 'dash' }]);
    expect(iron.state.hero.x).toBeCloseTo(x0 - MAGE.dashDistance, 6);
    const brk = chained('break');
    const x1 = brk.state.hero.x;
    expect(of(ev(brk, dash(-100, 0)), 'dash_start')).toEqual([]);
    expect(brk.state.hero.x).toBe(x1);
  });

  it('a chain that lands while nothing can hurt her misses: a blink counts as a dash for as long as its i-frames', () => {
    // she blinks along the wall, so she stays on the marked spot; the chain lands `after` ticks later
    const lands = (hero: HeroId, after: number): string => {
      const sim = new Sim(11, 'hard', { hero, features: ALL, startWave: 3, firstBoss: 'toller' });
      while (!sim.state.boss || sim.state.tick < sim.state.boss.introEnd) sim.step(idle());
      const h = sim.state.hero;
      h.x = 48 + sim.params.heroRadius;
      sim.state.projectiles = [];
      sim.step(dash(-100, 0));
      expect(h.dashStart).toBe(sim.state.tick - 1);
      for (let i = 0; i < after; i++) sim.step(idle());
      sim.state.chain = { serial: 1, kind: 'break', x: h.x, y: h.y, r: ALL.bossMoves.toller.chains.spotRadius, start: sim.state.tick - 60, land: -1, bound: false, until: 0, left: 0 };
      sim.state.events = [];
      landChain(sim.state, sim.params);
      return sim.state.events.map((e) => e.type).join();
    };
    // how many ticks after the press a chain can land without binding (the tick of the press is over at `after` = 0)
    const spared = (hero: HeroId): number => {
      const l = Array.from({ length: 16 }, (_, after) => lands(hero, after));
      const n = l.indexOf('chain_bind');
      expect(l.slice(0, n).every((e) => e === 'chain_miss')).toBe(true);
      expect(l.slice(n).every((e) => e === 'chain_bind')).toBe(true);
      return n + 1;
    };
    const p = makeParams('hard', 'mage', ALL);
    expect(spared('mage')).toBe(p.dashInvuln);
    // a glide is longer than its i-frames: as before
    expect(spared('knight')).toBe(makeParams('hard', 'knight', ALL).dashTicks);
  });

  it('jumping over a ring of the Toller counts as the ring passing her (the boss keeps its pause)', () => {
    const sim = new Sim(11, 'hard', { hero: 'mage', features: ALL, startWave: 3, firstBoss: 'toller' });
    while (!sim.state.boss || sim.state.tick < sim.state.boss.introEnd) sim.step(idle());
    const h = sim.state.hero;
    sim.state.projectiles = [];
    const half = ALL.bossMoves.toller.peal.halfWidth;
    const ring = { id: 7000, serial: 1, echo: false, x: h.x - 60, y: h.y, r: 60 + MAGE.dashDistance / 2, startR: 8, maxR: 400, speed: 1, back: 0, halfWidth: half, phase: 'grow' as const, holdStart: -1, holdUntil: -1, gaps: [], paid: false, near: -1e9 };
    sim.state.rings = [ring];
    ev(sim, dash(100, 0));
    expect(sim.state.alive).toBe(true);
    expect(ring.near).toBe(sim.state.tick - 1);
  });
});

/** A successful pulse of the Mage: one orb at (15, 0) is parried; returns the events. */
function pulse(sim: Sim): SimEvent[] {
  put(sim, 'orb_small', 15, 0);
  return ev(sim, parry());
}

describe('WARD (the Mage\'s ability)', () => {
  it('a successful pulse leaves one where she stands; a whiff and a pulse that only cracks a shell leave none', () => {
    const sim = fresh('mage');
    expect(sim.state.ward).toBeNull();
    ev(sim, parry());
    wait(sim, sim.params.parryWhiffCooldown);
    expect(sim.state.ward).toBeNull();
    const shell = put(sim, 'orb_armored', 14, 0);
    const c = ev(sim, parry());
    expect(of(c, 'parry_crack')).toHaveLength(1);
    expect(of(c, 'ward_set')).toEqual([]);
    expect(sim.state.ward).toBeNull();
    sim.state.projectiles = sim.state.projectiles.filter((q) => q.id !== shell.id);
    wait(sim, sim.params.parryCrackCooldown);
    const h = sim.state.hero;
    const e = pulse(sim);
    expect(of(e, 'ward_set')).toEqual([{ type: 'ward_set', x: h.x, y: h.y }]);
    expect(sim.state.ward).toMatchObject({ x: h.x, y: h.y, until: sim.state.tick - 1 + WARD_TICKS });
  });

  it('stays on its spot for its time (real ticks, also under Slow Time) while she walks away', () => {
    const sim = fresh('mage');
    pulse(sim);
    const { x, y } = sim.state.ward!;
    sim.state.slowUntil = sim.state.tick + 1000;
    const e: SimEvent[] = [];
    for (let i = 1; i < WARD_TICKS; i++) {
      e.push(...ev(sim, { cursor: false, mx: -100, my: 0, buttons: 0 }));
      expect(sim.state.ward).toMatchObject({ x, y });
    }
    expect(of(e, 'ward_end')).toEqual([]);
    expect(Math.abs(sim.state.hero.x - x)).toBeGreaterThan(60);
    expect(of(ev(sim, idle()), 'ward_end')).toEqual([{ type: 'ward_end', x, y }]);
    expect(sim.state.ward).toBeNull();
    // gone: an orb on the spot lives on
    const pr = spawnProjectile(sim.state, sim.params, 'orb_small', x, y, 0, 0);
    wait(sim, 3);
    expect(ids(sim)).toContain(pr.id);
  });

  it('one at a time: the next successful pulse moves it to where she stands then', () => {
    const sim = fresh('mage');
    pulse(sim);
    const first = { ...sim.state.ward! };
    for (let i = 0; i < sim.params.parryCooldown; i++) sim.step({ cursor: false, mx: 0, my: 100, buttons: 0 });
    const e = pulse(sim);
    expect(of(e, 'ward_set')).toHaveLength(1);
    expect(of(e, 'ward_end')).toEqual([]);
    expect(sim.state.ward!.y).toBe(sim.state.hero.y);
    expect(sim.state.ward!.y).toBeGreaterThan(first.y);
    // the old spot is dead ground
    const pr = spawnProjectile(sim.state, sim.params, 'orb_small', first.x, first.y, 0, 0);
    expect(of(wait(sim, 2), 'ward_kill')).toEqual([]);
    expect(ids(sim)).toContain(pr.id);
  });

  it('the first parryable shot that touches it is destroyed, and the ward with it; a second one passes', () => {
    for (const kind of ['orb_small', 'orb_large', 'rune_shard', 'wraith', 'orb_split'] as const) {
      const sim = fresh('mage');
      pulse(sim);
      const w = { ...sim.state.ward! };
      for (let i = 0; i < 40; i++) sim.step({ cursor: false, mx: -100, my: 0, buttons: 0 }); // out of the way
      const a = spawnProjectile(sim.state, sim.params, kind, w.x + 2, w.y, 0, 0);
      const e = ev(sim, idle());
      expect(of(e, 'ward_kill'), kind).toMatchObject([{ id: a.id, x: a.x, y: a.y }]);
      expect(of(e, 'split'), kind).toEqual([]); // destroyed whole, as by the trail
      expect(sim.state.projectiles).toEqual([]);
      expect(sim.state.ward).toBeNull();
      const b = spawnProjectile(sim.state, sim.params, 'orb_small', w.x, w.y, 0, 0);
      expect(of(wait(sim, 3), 'ward_kill')).toEqual([]);
      expect(ids(sim)).toEqual([b.id]);
    }
  });

  it('touching = its radius + the shot\'s; two on the same tick: only the nearer one goes', () => {
    const far = (kind: ProjectileKind, gap: number): boolean => {
      const sim = fresh('mage');
      pulse(sim);
      const w = { ...sim.state.ward! };
      for (let i = 0; i < 40; i++) sim.step({ cursor: false, mx: -100, my: 0, buttons: 0 });
      const pr = spawnProjectile(sim.state, sim.params, kind, w.x, w.y, 0, 0);
      pr.x = w.x + WARD.radius + pr.radius + gap;
      return of(ev(sim, idle()), 'ward_kill').length === 1;
    };
    for (const kind of ['orb_small', 'orb_large'] as const) expect([far(kind, -0.01), far(kind, 0.01)], kind).toEqual([true, false]);
    const sim = fresh('mage');
    pulse(sim);
    const w = { ...sim.state.ward! };
    for (let i = 0; i < 40; i++) sim.step({ cursor: false, mx: -100, my: 0, buttons: 0 });
    const outer = spawnProjectile(sim.state, sim.params, 'orb_small', w.x + 8, w.y, 0, 0);
    const inner = spawnProjectile(sim.state, sim.params, 'orb_small', w.x, w.y + 3, 0, 0);
    expect(of(ev(sim, idle()), 'ward_kill').map((k) => k.id)).toEqual([inner.id]);
    expect(ids(sim)).toEqual([outer.id]);
  });

  it('two shots exactly as near: the older one goes, whatever their order in the list', () => {
    for (const swap of [false, true]) {
      const sim = fresh('mage');
      pulse(sim);
      const w = { ...sim.state.ward! };
      for (let i = 0; i < 40; i++) sim.step({ cursor: false, mx: -100, my: 0, buttons: 0 });
      const older = spawnProjectile(sim.state, sim.params, 'orb_small', w.x + 5, w.y, 0, 0);
      const younger = spawnProjectile(sim.state, sim.params, 'orb_small', w.x - 5, w.y, 0, 0);
      if (swap) sim.state.projectiles.reverse();
      expect(of(ev(sim, idle()), 'ward_kill').map((k) => k.id)).toEqual([older.id]);
      expect(ids(sim)).toEqual([younger.id]);
    }
  });

  it('does not stop red threats, armored orbs (whole or cracked) or fading shots', () => {
    const sim = fresh('mage');
    pulse(sim);
    const w = { ...sim.state.ward! };
    for (let i = 0; i < 40; i++) sim.step({ cursor: false, mx: -100, my: 0, buttons: 0 });
    const blade = spawnProjectile(sim.state, sim.params, 'blade', w.x, w.y, 0, 0);
    const armored = spawnProjectile(sim.state, sim.params, 'orb_armored', w.x + 1, w.y, 0, 0);
    const cracked = spawnProjectile(sim.state, sim.params, 'orb_armored', w.x - 1, w.y, 0, 0);
    cracked.armor = 0;
    const fading = spawnProjectile(sim.state, sim.params, 'wraith', w.x, w.y + 1, 0, 0);
    fading.expires = sim.state.tick - 1;
    fading.fadeEnd = sim.state.tick + 100;
    expect(of(wait(sim, 5), 'ward_kill')).toEqual([]);
    expect(ids(sim)).toEqual([blade.id, armored.id, cracked.id, fading.id]);
    expect(sim.state.ward).not.toBeNull();
  });

  it('never takes the pieces of the orb its pulse split, for its whole life; it does take a piece of an older burst', () => {
    const sim = fresh('mage');
    const orb = put(sim, 'orb_split', 12, 0);
    const e = ev(sim, parry());
    expect(of(e, 'split').map((x) => x.id)).toEqual([orb.id]);
    expect(sim.state.ward).not.toBeNull();
    const kids = sim.state.projectiles.filter((q) => q.crackedBy === sim.state.hero.parryStart);
    expect(kids.length).toBe(sim.params.newThreats.split.children);
    const w = sim.state.ward!;
    expect(sim.params.parryCooldown).toBeLessThan(WARD_TICKS - 3); // the later whiff below comes while the ward is still up
    const first = sim.state.hero.parryStart;
    for (let i = 0; i < WARD_TICKS - 3; i++) {
      for (const k of kids) [k.x, k.y] = [w.x, w.y]; // held on the ward, harmless or not
      e.push(...ev(sim, { cursor: false, mx: -100, my: 0, buttons: i === sim.params.parryCooldown ? BTN_PARRY : 0 })); // a later whiff changes nothing
    }
    expect(sim.state.hero.parryStart).toBeGreaterThan(first);
    expect(of(e, 'ward_kill')).toEqual([]);
    expect(sim.state.ward).toBe(w);
    kids[0]!.crackedBy = sim.state.hero.parryStart - 500; // a piece of another, older pulse
    expect(of(ev(sim, idle()), 'ward_kill').map((k) => k.id)).toEqual([kids[0]!.id]);
  });

  it('scores killPoints x the multiplier (x2 under Double Score): no step, no timer refresh, no parry', () => {
    for (const double of [false, true]) {
      const sim = fresh('mage');
      pulse(sim);
      const s = sim.state;
      const w = { ...s.ward! };
      for (let i = 0; i < 40; i++) sim.step({ cursor: false, mx: -100, my: 0, buttons: 0 });
      if (double) s.doubleUntil = s.tick + 100;
      const before = { points: s.parryScoreHundredths, mult: s.multiplier, last: s.lastParryTick, parries: s.parryCount };
      spawnProjectile(s, sim.params, 'orb_small', w.x, w.y, 0, 0);
      const gain = WARD.killPoints * before.mult * (double ? TUNING.pickups.doubleScore.factor : 1);
      expect(of(ev(sim, idle()), 'ward_kill')).toMatchObject([{ points: gain / 100 }]);
      expect(s.parryScoreHundredths - before.points).toBe(gain);
      expect([s.multiplier, s.lastParryTick, s.parryCount]).toEqual([before.mult, before.last, before.parries]);
    }
  });

  it('works right away: a shot past the pulse\'s kill limit that touches her dies on the ward of the same tick', () => {
    const sim = fresh('mage');
    for (let k = 0; k < sim.params.parryMaxKills + 2; k++) put(sim, 'orb_small', 2 + k * 0.1, 0);
    const e = ev(sim, parry());
    expect(of(e, 'parry_hit')).toHaveLength(sim.params.parryMaxKills);
    expect(of(e, 'ward_kill')).toHaveLength(1); // one shot, no more: the last orb is still a hit
    expect(sim.state.alive).toBe(false);
  });

  it('a knot alone gives no ward (as it gives no guard charge); the pulse\'s first projectile still does', () => {
    const f = withFeatures('newHeroes', 'knot');
    for (const orb of [false, true]) {
      const sim = fresh('mage', 'medium', f);
      const h = sim.state.hero;
      sim.state.knots!.push({ id: 5000, x: h.x + 8, y: h.y, r: 5, start: 0, burst: 10_000, shards: 8, speed: 1, angle: 0 });
      if (orb) put(sim, 'orb_small', 16, 0);
      const e = ev(sim, parry());
      expect(of(e, 'knot_end')).toHaveLength(1);
      expect(of(e, 'ward_set')).toHaveLength(orb ? 1 : 0);
    }
  });

  it('nobody else has one: no state key, no ward events', () => {
    for (const hero of ['knight', 'wisp', 'monk'] as const) {
      const sim = fresh(hero);
      expect('ward' in sim.state, hero).toBe(false);
      put(sim, 'orb_small', 15, 0);
      expect(ev(sim, parry()).filter((e) => e.type.startsWith('ward'))).toEqual([]);
    }
  });
});

describe('PALM (the Monk\'s parry)', () => {
  const p = makeParams('hard', 'monk', NEW);
  const half = MONK.parry.arcDegrees / 2;
  const at = (deg: number, d: number): [number, number] => [100 + Math.cos((deg * Math.PI) / 180) * d, 100 + Math.sin((deg * Math.PI) / 180) * d];

  it('is the shared zone function with his numbers: a cone around the aim, farther than the Knight\'s shield', () => {
    expect([p.parryRadius, p.parryFull, p.parryMaxKills]).toEqual([MONK.parry.radius, false, MONK.parry.maxKillsPerPulse]);
    const r = 3;
    const inside = (deg: number, d: number): boolean => inParryZone(100, 100, 1, 0, ...at(deg, d), r, p) >= 0;
    expect([inside(0, MONK.parry.radius + r - 0.01), inside(0, MONK.parry.radius + r + 0.01)]).toEqual([true, false]);
    const tol = (Math.asin(r / 20) * 180) / Math.PI;
    for (const s of [1, -1]) expect([inside(s * (half + tol - 0.5), 20), inside(s * (half + tol + 0.5), 20)]).toEqual([true, false]);
    expect(inside(180, 5)).toBe(true); // on top of him: no blind spot, as for every hero
    expect(inside(180, 12)).toBe(false);
    const k = makeParams('hard', 'knight', NEW);
    const reach = HEROES.knight.parry.radius + r + 1;
    expect(inParryZone(100, 100, 1, 0, 100 + reach, 100, r, k)).toBe(-1);
    expect(inside(0, reach)).toBe(true);
  });

  it('swats everything parryable in the cone at once, and nothing behind him', () => {
    const sim = fresh('monk');
    const front = [-30, -15, 0, 15, 30].map((a) => put(sim, 'orb_small', Math.cos((a * Math.PI) / 180) * 24, Math.sin((a * Math.PI) / 180) * 24));
    const back = put(sim, 'orb_small', -20, 0);
    expect(MONK.parry.maxKillsPerPulse!).toBeGreaterThanOrEqual(front.length);
    const e = ev(sim, parry());
    expect(of(e, 'parry_hit').map((x) => x.id).sort()).toEqual(front.map((q) => q.id).sort());
    expect(ids(sim)).toEqual([back.id]);
  });

  it('one palm takes his limit and no more, the nearest first; a splitting orb bursts, its pieces fly on unharmed', () => {
    const n = MONK.parry.maxKillsPerPulse!;
    const sim = fresh('monk');
    // two more than he can take, every one a little farther out, put in from the far end
    const shots = Array.from({ length: n + 2 }, (_, i) => put(sim, 'orb_small', 36 - i * 2.4, ((i % 3) - 1) * 4));
    const e = ev(sim, parry());
    expect(of(e, 'parry_hit').map((x) => x.id).sort((a, b) => a - b)).toEqual(shots.slice(2).map((q) => q.id));
    expect(ids(sim)).toEqual(shots.slice(0, 2).map((q) => q.id));
    const split = fresh('monk');
    put(split, 'orb_split', 30, 0);
    expect(of(ev(split, parry()), 'parry_hit')).toHaveLength(1);
    const pieces = split.state.projectiles.length;
    expect(pieces).toBeGreaterThan(1);
    expect(of(wait(split, split.params.parryActive), 'parry_hit')).toEqual([]);
    expect(split.state.projectiles).toHaveLength(pieces);
  });

  it('never parries red threats: a blade in the middle of the palm flies on and kills', () => {
    const sim = fresh('monk');
    const b = put(sim, 'blade', 24, 0, -1.5, 0); // in the palm from the first active tick to the last
    const e = [...ev(sim, parry()), ...wait(sim, 14)];
    expect(of(e, 'parry_hit')).toEqual([]);
    expect(of(e, 'parry_whiff')).toHaveLength(1);
    expect(of(e, 'death')).toMatchObject([{ by: b.id }]);
  });

  it('turns with the movement, never with a dash', () => {
    const sim = fresh('monk');
    for (let i = 0; i < 3; i++) sim.step({ cursor: false, mx: 0, my: -100, buttons: 0 });
    expect([sim.state.hero.aimX, sim.state.hero.aimY]).toEqual([0, -1]);
    sim.step(dash(100, 0));
    for (let i = 1; i < sim.params.dashTicks; i++) sim.step({ cursor: false, mx: 100, my: 0, buttons: 0 });
    expect([sim.state.hero.aimX, sim.state.hero.aimY]).toEqual([0, -1]);
  });
});

describe('parry timing per hero (HeroDef.parry.cooldownSeconds / whiffCooldownSeconds / perfectRadius)', () => {
  /** Ticks from one press to the first tick the next press fires, with the button held (hit = the first one kills). */
  const recovery = (hero: HeroId, hit: boolean): number => {
    const sim = fresh(hero);
    if (hit) put(sim, 'orb_small', 12, 0);
    expect(of(ev(sim, parry()), 'parry_start')).toHaveLength(1);
    for (let n = 1; n < 400; n++) if (of(ev(sim, parry()), 'parry_start').length) return n;
    return Infinity;
  };

  it('the new heroes recover at their own pace, the Knight and the Wisp at the common one', () => {
    const t = (s: number): number => Math.round(s * 60);
    for (const hero of ['knight', 'wisp'] as const) expect([recovery(hero, true), recovery(hero, false)]).toEqual([t(TUNING.parry.cooldownSeconds), t(TUNING.parry.whiffCooldownSeconds)]);
    for (const def of [MAGE, MONK]) {
      const P = def.parry;
      expect(P.cooldownSeconds).toBeGreaterThan(TUNING.parry.cooldownSeconds); // slower than the common pulse
      expect(P.whiffCooldownSeconds).toBeGreaterThan(P.cooldownSeconds!); // and a whiff still costs more than a hit
      expect([recovery(def.id as HeroId, true), recovery(def.id as HeroId, false)]).toEqual([t(P.cooldownSeconds!), t(P.whiffCooldownSeconds!)]);
    }
  });

  it('PERFECT means "let it come close": for the Monk closer than for the Knight, however far his palm reaches', () => {
    const perfectAt = (hero: HeroId, edge: number): boolean => {
      const sim = fresh(hero);
      const q = put(sim, 'orb_small', 0, 0);
      q.x += edge + q.radius;
      const hit = of(ev(sim, parry()), 'parry_hit');
      expect(hit).toHaveLength(1);
      return hit[0]!.perfect;
    };
    const knight = HEROES.knight.parry.radius * TUNING.parry.closeFraction;
    expect([perfectAt('knight', knight - 0.01), perfectAt('knight', knight + 0.01)]).toEqual([true, false]);
    const monk = MONK.parry.perfectRadius!;
    expect(monk).toBeLessThan(knight);
    expect(MONK.parry.radius).toBeGreaterThan(HEROES.knight.parry.radius);
    expect([perfectAt('monk', monk - 0.01), perfectAt('monk', monk + 0.01), perfectAt('monk', MONK.parry.radius * TUNING.parry.closeFraction - 0.01)]).toEqual([true, false, false]);
    // a hero without the number keeps the share of his own radius
    expect(MAGE.parry.perfectRadius).toBeUndefined();
    const mage = MAGE.parry.radius * TUNING.parry.closeFraction;
    expect([perfectAt('mage', mage - 0.01), perfectAt('mage', mage + 0.01)]).toEqual([true, false]);
  });
});

describe('deterministic, and no hero touches the seeded generator', () => {
  it('the parries, blinks and ward kills of the new heroes leave the PRNG state alone', () => {
    for (const hero of ['mage', 'monk'] as const) {
      const sim = fresh(hero, 'hard');
      const rng = sim.state.rng;
      const seen = new Set<string>();
      for (let i = 0; i < 600; i++) {
        if (i % 30 === 0) put(sim, 'orb_small', 14, 0);
        if (i % 30 === 20) put(sim, 'orb_small', 14, 0, -1, 0);
        sim.state.alive = true;
        const buttons = (i % 30 === 0 ? BTN_PARRY : 0) | (i % 200 === 199 ? BTN_DASH : 0);
        for (const e of ev(sim, { ...idle(), buttons })) seen.add(e.type);
      }
      expect(seen.has('parry_hit') && seen.has('dash_start'), hero).toBe(true);
      if (hero === 'mage') expect(seen.has('ward_kill') && seen.has('blink')).toBe(true);
      expect(sim.state.rng, hero).toBe(rng);
    }
  });

  it('a hero who stands still gets the same spawns, whoever it is', () => {
    const trace = (hero: HeroId): string => {
      const sim = new Sim(dailySeed('2026-11-06'), 'hard', { hero, features: NEW });
      const out: string[] = [];
      for (let t = 0; t < 2400; t++) {
        sim.state.alive = true;
        sim.step(t % 50 === 0 ? parry() : idle());
        for (const e of sim.state.events) if (e.type === 'spawn' && e.kind !== 'orb_small') out.push(`${t}:${e.kind}`);
      }
      out.push(String(sim.state.rng));
      return out.join('|');
    };
    const want = trace('knight');
    for (const hero of HERO_IDS) expect(trace(hero), hero).toBe(want);
  });

  it('the same inputs give the same run for every hero with every dark block on (bosses, hunts, moves included)', () => {
    for (const hero of HERO_IDS)
      for (const seed of [5, 6]) {
        const frames = mulberryInputs(seed * 31, 60 * 25);
        const r = encodeReplay(seed, 'hard', hero, frames, undefined, ALL);
        const a = playReplay(r, { features: ALL });
        expect(JSON.stringify(playReplay(r, { features: ALL }).state), `${hero} ${seed}`).toBe(JSON.stringify(a.state));
      }
  });

  it('the simple bot stays finite and inside the arena with either new hero', () => {
    for (const hero of ['mage', 'monk'] as const)
      for (let seed = 1; seed <= 4; seed++) {
        const sim = new Sim(seed * 101, 'hard', { hero, features: ALL, startWave: 3 });
        for (let i = 0; i < 60 * 40; i++) {
          sim.state.alive = true;
          sim.step(botInputClamped(sim));
          const { x, y } = sim.state.hero;
          const i2 = sim.params.heroInset;
          expect(x >= sim.params.x0 + i2 && x <= sim.params.x1 - i2 && y >= sim.params.y0 + i2 && y <= sim.params.y1 - i2).toBe(true);
        }
      }
  });
});
