import { TICK_RATE, type Difficulty } from '../data/tuning';
import { AXIS_MAX, BTN_DASH, BTN_PARRY, sanitizeInput, type InputFrame } from './input';
import { beamHits, onBossParry } from './boss';
import { makeParams, ticks, tollerMoves, type SimParams } from './params';
import { isDouble, isSlow, runPickups } from './pickups';
import { toSeed } from './rng';
import { NEVER, type Hero, type Knot, type Projectile, type SimState } from './state';
import { inParryZone, segDist2 } from './parryZone';
import type { AnyHeroId } from '../data/heroes';
import { FEATURES, type Features } from '../data/features';
import { isFading, moveProjectile, runDirector, sigilHits, spawnProjectile, splitBurst, type DirectorOptions } from './waves';
import { runPatternPack } from './patternPack';
import { moveWalls, runKnots, wallHits } from './hunts';
import { breakBound, freeChain, jumpedRings, inRingGap, moveRings, ringGap, ringHits, runChain } from './tollerMoves';
import type { Ring } from './state';

export { spawnProjectile } from './waves';

export interface SimOptions extends DirectorOptions {
  /** Disable the wave director (tests place projectiles by hand). Default true. */
  spawner?: boolean;
  /**
   * The hero of the run (part of the run definition: it changes the rules). Default: the test-only 'classic' hero
   * (the pre-heroes rules) so the old tests keep their numbers; the game, the verifier and the bots always pass it.
   */
  hero?: AnyHeroId;
  /**
   * The feature flags of the run (src/data/features.ts). Default: the production FEATURES. Only bots and tests pass a
   * variant; its replay must be encoded with the same flags (encodeReplay) and can never be submitted.
   */
  features?: Features;
}

export function createState(seed: number, difficulty: Difficulty, hero: AnyHeroId = 'classic', p: SimParams = makeParams(difficulty, hero)): SimState {
  const s = toSeed(seed);
  return {
    seed: s,
    difficulty,
    heroId: hero,
    trail: [],
    trailKills: 0,
    tick: 0,
    rng: s,
    hero: {
      x: p.cx,
      y: p.cy,
      dirX: 1,
      dirY: 0,
      facing: 1,
      parryStart: NEVER,
      parryHit: true,
      parryKills: 0,
      parryClose: false,
      parryScored: true,
      parryBufferedUntil: -1,
      dashStart: NEVER,
      dashBufferedUntil: -1,
      dashDirX: 1,
      dashDirY: 0,
      // the hero spawns at the arena centre: the initial aim is to the right (the sprite faces right)
      aimX: 1,
      aimY: 0,
      aimPendX: 1,
      aimPendY: 0,
      aimPendTicks: 0,
      guardCharges: 0,
      guardInvulnUntil: -1,
    },
    projectiles: [],
    nextId: 1,
    alive: true,
    deathTick: -1,
    survivalTicks: 0,
    parryScoreHundredths: 0,
    multiplier: p.multStart,
    lastParryTick: -1,
    parryCount: 0,
    wave: -1,
    streamTimer: 0,
    patternAt: p.graceTicks + Math.round(p.gapMin),
    telegraphs: [],
    casters: [],
    sigils: [],
    waveClock: 0,
    boss: null,
    beams: [],
    bossMet: { eye: 0, lich: 0, ...(p.thorn ? { thorn: 0 } : {}), ...(p.toller ? { toller: 0 } : {}) },
    bossesDefeated: 0,
    bossWave: -1,
    breakUntil: -1,
    bossScore: 0,
    emberCharges: 0,
    pickup: null,
    pickupAt: ticks(p.pickups.firstSeconds),
    pickupScore: 0,
    slowUntil: -1,
    doubleUntil: -1,
    doubleTicks: 0,
    events: [],
    ...(p.pack ? { packQueue: [] } : {}), // new state only while the block is enabled
    ...(p.knot ? { knots: [] } : {}),
    ...(p.briar ? { walls: [] } : {}),
    ...(tollerMoves(p) ? { rings: [], chain: null } : {}), // FEATURES.bossMoves with the Toller only
    ...(p.ability.kind === 'ward' ? { ward: null } : {}), // a hero with the ward only
  };
}

// ------------------------------------------------------------------ queries (render + tests)

/** Parry active ticks, lengthened by ember charges (capped). */
export const parryActiveTicks = (s: SimState, p: SimParams): number =>
  p.parryActiveByCharge[Math.min(s.emberCharges, p.parryActiveByCharge.length - 1)] ?? p.parryActive;
export const isParryActive = (s: SimState, p: SimParams): boolean => s.tick - s.hero.parryStart < parryActiveTicks(s, p);
export const isDashing = (s: SimState, p: SimParams): boolean => s.tick - s.hero.dashStart < p.dashTicks;
/** ONE invulnerability test (the sim and the renderer): the dash i-frames or the Knight's guard break. */
/**
 * THE i-frame rule (sim and renderer): dash i-frames protect from everything; the Knight's guard i-frames (after a
 * guard break) only from PARRYABLE hits: unparryables (blades, sigils, beams) still kill. `unparryable`: ask for an
 * unparryable threat.
 */
export const isInvulnerable = (s: SimState, p: SimParams, unparryable = false): boolean =>
  s.tick - s.hero.dashStart < p.dashInvuln || (!unparryable && s.tick < s.hero.guardInvulnUntil);
/** Cooldown of the current/last parry: short after a hit, long after a whiff. */
export const parryCooldownOf = (s: SimState, p: SimParams): number =>
  !s.hero.parryHit ? p.parryWhiffCooldown : s.hero.parryScored ? p.parryCooldown : p.parryCrackCooldown;
export const parryCooldownLeft = (s: SimState, p: SimParams): number =>
  Math.max(0, parryCooldownOf(s, p) - (s.tick - s.hero.parryStart));
export const dashCooldownLeft = (s: SimState, p: SimParams): number =>
  Math.max(0, p.dashCooldown - (s.tick - s.hero.dashStart));
export { isFading };

/**
 * Total score as an integer: survival (Double Score ticks count twice) + parry points (doubled under Double Score at
 * award time) + pickup points + boss kills (fixed, never multiplied).
 */
export function score(s: SimState, p: SimParams): number {
  return (
    Math.floor(((s.survivalTicks + s.doubleTicks) * p.survivalPerSecond) / TICK_RATE) +
    Math.floor(s.parryScoreHundredths / 100) +
    s.pickupScore +
    s.bossScore
  );
}

/** Clamp a point into the hero's allowed area: the arena rectangle shrunk by heroInset. */
export function clampToArena(x: number, y: number, p: SimParams): [number, number] {
  const i = p.heroInset;
  return [x < p.x0 + i ? p.x0 + i : x > p.x1 - i ? p.x1 - i : x, y < p.y0 + i ? p.y0 + i : y > p.y1 - i ? p.y1 - i : y];
}

/**
 * Movement intent for one tick: unit direction (ix, iy) and how far the hero wants to go (want, px). Pure: the sim and
 * the renderer (dash indicator) share it, so the indicator can never disagree with the real dash.
 */
export function moveIntent(h: Pick<Hero, 'x' | 'y'>, input: InputFrame, p: SimParams): { ix: number; iy: number; want: number } {
  let ix = 0;
  let iy = 0;
  let want = 0;
  if (input.cursor) {
    const [tx, ty] = clampToArena(input.mx, input.my, p);
    const dx = tx - h.x;
    const dy = ty - h.y;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d > 1e-6) {
      ix = dx / d;
      iy = dy / d;
      want = Math.min(d, p.heroSpeed);
    }
  } else {
    const ax = input.mx / AXIS_MAX;
    const ay = input.my / AXIS_MAX;
    const m = Math.sqrt(ax * ax + ay * ay);
    if (m > 1e-6) {
      ix = ax / m;
      iy = ay / m;
      want = Math.min(m, 1) * p.heroSpeed;
    }
  }
  return { ix, iy, want };
}

/** The direction a dash pressed with this input would take: toward the movement intent, else the last facing. */
export function dashDirection(h: Pick<Hero, 'x' | 'y' | 'dirX' | 'dirY'>, input: InputFrame, p: SimParams): [number, number] {
  const { ix, iy, want } = moveIntent(h, sanitizeInput(input), p);
  return want > 0 ? [ix, iy] : [h.dirX, h.dirY];
}

// ------------------------------------------------------------------ the tick

/**
 * Advance the simulation by exactly one tick. Pure function of (state, input, params, options): no
 * clocks, no Math.random. Order: input -> abilities -> hero move -> director (spawns) ->
 * projectile move -> parry -> hits -> expiry/despawn. Does nothing once the hero is dead.
 */
export function step(s: SimState, rawInput: InputFrame, p: SimParams, opts: SimOptions = {}): void {
  s.events = [];
  if (!s.alive) return;
  const input = sanitizeInput(rawInput);
  const h = s.hero;
  const t = s.tick;

  // 1. buffer presses
  if (input.buttons & BTN_PARRY) h.parryBufferedUntil = t + p.parryBuffer;
  if (input.buttons & BTN_DASH) h.dashBufferedUntil = t + p.dashBuffer;
  if (s.chain) runChain(s); // FEATURES.bossMoves (the key exists only then): a bind ends at its time or with its boss

  // 2. movement intent (unit direction + how far the hero wants to go this tick)
  const { ix, iy, want } = moveIntent(h, input, p);

  // 3. abilities (a buffered press fires on the first tick its cooldown allows)
  if (h.parryBufferedUntil >= t && t - h.parryStart >= parryCooldownOf(s, p)) {
    h.parryStart = t;
    h.parryHit = false;
    h.parryKills = 0;
    h.parryClose = false;
    h.parryScored = false;
    h.parryBufferedUntil = -1;
    s.events.push({ type: 'parry_start' });
    // FEATURES.bossMoves: every pulse (successful or not) counts towards breaking a parry-break chain
    if (s.chain && breakBound(s) && --s.chain.left <= 0) freeChain(s, 'parries');
  }
  // FEATURES.bossMoves: no dash while a parry-break chain binds the hero; a dash breaks an iron chain at once
  if (h.dashBufferedUntil >= t && t - h.dashStart >= p.dashCooldown && !(s.chain && breakBound(s))) {
    h.dashStart = t;
    h.dashBufferedUntil = -1;
    [h.dashDirX, h.dashDirY] = dashDirection(h, input, p);
    s.events.push({ type: 'dash_start', dirX: h.dashDirX, dirY: h.dashDirY });
    if (s.chain && s.chain.bound) freeChain(s, 'dash');
    if (p.ability.kind === 'trail') {
      s.trailKills = 0;
      s.events.push({ type: 'trail_start' });
    }
  }

  // 4. hero movement
  const px0 = h.x;
  const py0 = h.y;
  let mx: number;
  let my: number;
  if (isDashing(s, p)) {
    mx = h.dashDirX * p.dashSpeed;
    my = h.dashDirY * p.dashSpeed;
  } else {
    // FEATURES.bossMoves: a bound hero cannot move (the aim still follows the input)
    const bound = s.chain ? s.chain.bound : false;
    mx = bound ? 0 : ix * want;
    my = bound ? 0 : iy * want;
    if (want > 0) {
      h.dirX = ix;
      h.dirY = iy;
    }
  }
  [h.x, h.y] = clampToArena(h.x + mx, h.y + my, p);
  if (p.blink && h.dashStart === t) {
    s.events.push({ type: 'blink', x0: px0, y0: py0, x1: h.x, y1: h.y });
    if (s.rings) jumpedRings(s, px0, py0);
  }
  if (mx > 0.01) h.facing = 1;
  else if (mx < -0.01) h.facing = -1;
  if (!isDashing(s, p)) updateAim(h, ix, iy, want, p); // a dash never turns the aim
  // the Wisp's dash lays a burning line along its path
  if (p.ability.kind === 'trail' && isDashing(s, p) && (h.x !== px0 || h.y !== py0))
    s.trail.push({ x0: px0, y0: py0, x1: h.x, y1: h.y, until: t + p.ability.ticks });

  // 5. spawn + move projectiles
  if (opts.spawner !== false) {
    runDirector(s, p, opts);
    if (p.pack) runPatternPack(s, p, spawnProjectile); // deferred pack emissions (also finish during a boss, like casters)
    runPickups(s, p);
  }
  if (s.knots) runKnots(s, p, spawnProjectile); // FEATURES.knot: fuses that ended burst (also without the director)
  const f = isSlow(s) ? p.pickups.slowTime.factor : 1; // Slow Time: projectiles only (beams and timers unaffected)
  for (const pr of s.projectiles) moveProjectile(s, pr, f);
  if (s.walls) moveWalls(s, f); // FEATURES.briar: Slow Time slows the lines like projectiles
  if (s.rings) moveRings(s, p, f); // FEATURES.bossMoves: and the Toller's rings

  // 6. multiplier decay, then parry (parry is resolved before hits, so it always wins vs parryables)
  if (s.lastParryTick >= 0 && t - s.lastParryTick >= p.multReset && s.multiplier !== p.multStart) {
    s.multiplier = p.multStart;
    s.events.push({ type: 'mult_reset' });
  }
  if (isParryActive(s, p)) {
    // a projectile counts only while it is inside the pulse during the active window; at most parryMaxKills per pulse
    // (nearest first). Every SUCCESSFUL pulse (at least one parryable destroyed; an armored crack alone does not count)
    // steps the multiplier once, after its first kill has scored; a PERFECT parry (a destroyed projectile whose EDGE is
    // within parryRadius * parryCloseFrac of the hero) steps it once more (at most once per pulse). Every destroyed
    // projectile, perfect or not, refreshes the reset timer; a whiff or a crack alone neither steps nor refreshes.
    // the hero's parry zone (radius + arc around the aim): THE shared zone function (src/sim/parryZone.ts)
    const cand: ({ pr: Projectile; d2: number; id: number } | { knot: Knot; d2: number; id: number })[] = [];
    for (const pr of s.projectiles) {
      if (!pr.parryable || isFading(s, pr) || pr.crackedBy === h.parryStart) continue;
      const d2 = inParryZone(h.x, h.y, h.aimX, h.aimY, pr.x, pr.y, pr.radius, p);
      if (d2 >= 0) cand.push({ pr, d2, id: pr.id });
    }
    // FEATURES.knot: a knot covered by the pulse is a candidate like a projectile (the same zone, nearest first)
    if (s.knots)
      for (const knot of s.knots) {
        const d2 = inParryZone(h.x, h.y, h.aimX, h.aimY, knot.x, knot.y, knot.r, p);
        if (d2 >= 0) cand.push({ knot, d2, id: knot.id });
      }
    cand.sort((a, b) => a.d2 - b.d2 || a.id - b.id);
    const hit = new Set<number>();
    const perfectEdge = p.parryRadius * p.parryCloseFrac;
    for (const c of cand) {
      if (h.parryKills >= p.parryMaxKills) break;
      h.parryKills++;
      if ('knot' in c) {
        parryKnot(s, p, c.knot);
        continue;
      }
      const { pr, d2 } = c;
      if (pr.armor > 0) {
        // armored orb: this parry only cracks the shell and pushes it a few px straight away from the hero
        pr.armor--;
        pr.crackedBy = h.parryStart;
        const d = Math.sqrt(d2) || 1;
        pr.x += ((pr.x - h.x) / d) * p.newThreats.armored.crackPush;
        pr.y += ((pr.y - h.y) / d) * p.newThreats.armored.crackPush;
        h.parryHit = true; // not a whiff (crack cooldown), but no points, no multiplier step, no reset-timer refresh
        pr.vx *= p.newThreats.armored.crackSpeedFactor;
        pr.vy *= p.newThreats.armored.crackSpeedFactor;
        pr.speed *= p.newThreats.armored.crackSpeedFactor;
        s.events.push({ type: 'parry_crack', id: pr.id, x: pr.x, y: pr.y });
        continue;
      }
      hit.add(pr.id);
      if (pr.kind === 'orb_split') splitBurst(s, p, pr);
      const first = !h.parryScored;
      const dbl = isDouble(s) ? p.pickups.doubleScore.factor : 1;
      // points use the multiplier BEFORE this pulse's step
      const points = (first ? p.parryBase : p.extraKillPoints) * s.multiplier * dbl; // hundredths of a point
      s.parryScoreHundredths += points;
      const perfect = !h.parryClose && Math.sqrt(d2) - pr.radius <= perfectEdge;
      let step = first ? p.multStep : 0;
      if (perfect) {
        step += p.multStep; // the PERFECT extra: once per pulse
        h.parryClose = true;
      }
      const after = Math.min(p.multCap, s.multiplier + step);
      s.events.push({ type: 'parry_hit', id: pr.id, x: pr.x, y: pr.y, points: points / 100, multiplier: s.multiplier / 100, perfect, multAfter: after / 100 });
      if (first) s.parryCount++;
      // a pulse whose first kill was a knot (FEATURES.knot) still gets its charge from its first projectile kill
      const knotFirst = s.knotPulse === h.parryStart;
      if (first || knotFirst) {
        if (knotFirst) s.knotPulse = NEVER;
        // Knight guard: every successful pulse adds a charge (the same definition as the multiplier step)
        if (p.ability.kind === 'guard' && h.guardCharges < p.ability.charges) {
          h.guardCharges++;
          s.events.push({ type: 'guard_gain', charges: h.guardCharges });
          if (h.guardCharges === p.ability.charges) s.events.push({ type: 'guard_ready' });
        }
        // the Mage's ward: every successful pulse (the same definition) leaves one where she stands, instead of the last
        if (p.ability.kind === 'ward') {
          s.ward = { x: h.x, y: h.y, until: t + p.ability.ticks, pulse: h.parryStart };
          s.events.push({ type: 'ward_set', x: h.x, y: h.y });
        }
      }
      if (step > 0) {
        s.multiplier = after;
        s.events.push({ type: 'mult_step', multiplier: after / 100, perfect, x: h.x, y: h.y });
      }
      s.lastParryTick = t;
      h.parryHit = true;
      h.parryScored = true;
      if (first && pr.boss > 0) onBossParry(s, p, pr.boss); // reflect bonus: once per successful pulse
    }
    if (hit.size) s.projectiles = s.projectiles.filter((pr) => !hit.has(pr.id));
    if (s.rings && s.rings.length) cutRings(s, p); // FEATURES.bossMoves: the pulse cuts a gap into a ring
    // the last active tick of a parry that hit nothing: tell the renderer it was a whiff
    if (t - h.parryStart === parryActiveTicks(s, p) - 1 && !h.parryHit) s.events.push({ type: 'parry_whiff', x: h.x, y: h.y });
  }

  // 6b. the Wisp's trail: parryable, non-armored projectiles touching it burn (after the pulse: never a double kill)
  if (s.trail.length) runTrail(s, p);
  if (s.ward) runWard(s, p); // the Mage's ward, by the same rules

  // 7. hits: one hit = death (fading projectiles are harmless); a FULL Knight guard absorbs one parryable hit
  if (p.ability.kind === 'guard' && !isInvulnerable(s, p, true)) guardHits(s, p);
  else if (!isInvulnerable(s, p)) {
    for (const pr of s.projectiles) {
      if (isFading(s, pr) || t < pr.safeUntil) continue;
      const dx = pr.x - h.x;
      const dy = pr.y - h.y;
      const r = p.heroRadius + pr.radius;
      if (dx * dx + dy * dy < r * r) {
        s.alive = false;
        s.deathTick = t;
        s.events.push({ type: 'death', x: h.x, y: h.y, by: pr.id });
        break;
      }
    }
    const sg = s.alive ? sigilHits(s, p) : 0;
    if (sg) {
      s.alive = false;
      s.deathTick = t;
      s.events.push({ type: 'death', x: h.x, y: h.y, by: -2 });
    }
    if (s.alive && beamHits(s, p)) {
      s.alive = false;
      s.deathTick = t;
      s.events.push({ type: 'death', x: h.x, y: h.y, by: -1 });
    }
    if (s.alive && s.walls && wallHits(s, p)) die(s, -3); // FEATURES.briar: a thorn line (unparryable)
    if (s.alive && s.rings && ringHits(s, p)) die(s, -4); // FEATURES.bossMoves: a ring (unparryable to touch)
  }

  // 8. remove faded and far-away projectiles
  const m = p.despawnMargin;
  s.projectiles = s.projectiles.filter(
    (pr) =>
      (pr.fadeEnd < 0 || t < pr.fadeEnd) &&
      pr.x > p.x0 - m && pr.x < p.x1 + m && pr.y > p.y0 - m && pr.y < p.y1 + m,
  );

  if (s.alive) {
    s.survivalTicks++;
    if (isDouble(s)) s.doubleTicks++;
  }
  s.tick++;
}

/**
 * FACING = where the hero goes, for every input source: when this tick's intended step (`want`, moveIntent) is at
 * least aimMinStep, the aim becomes the intent direction (ix, iy, a unit vector); below it the aim is kept. Anti-jitter:
 * a turn of 90 degrees or more needs aimTurnTicks consecutive above-threshold ticks whose directions agree within 45
 * degrees (a cursor flickering between two pixels never flips the arc). Called with the intent from BEFORE the move,
 * never during a dash. Never a zero / NaN vector (ix, iy is a unit vector whenever want > 0).
 */
function updateAim(h: Hero, ix: number, iy: number, want: number, p: SimParams): void {
  if (want < p.aimMinStep || want <= 0) {
    h.aimPendTicks = 0;
    return;
  }
  if (ix * h.aimX + iy * h.aimY > 0) {
    h.aimX = ix;
    h.aimY = iy;
    h.aimPendTicks = 0;
    return;
  }
  // a big turn: count consistent ticks (within 45 degrees of the pending direction: cos 45 = sqrt(0.5))
  h.aimPendTicks = h.aimPendTicks > 0 && ix * h.aimPendX + iy * h.aimPendY >= Math.SQRT1_2 ? h.aimPendTicks + 1 : 1;
  h.aimPendX = ix;
  h.aimPendY = iy;
  if (h.aimPendTicks >= p.aimTurnTicks) {
    h.aimX = ix;
    h.aimY = iy;
    h.aimPendTicks = 0;
  }
}

/**
 * A pulse destroyed a hex knot (FEATURES.knot): it scores like a parried projectile (the pulse's first kill pays
 * parryBase x the multiplier and steps it once, later kills extraKillPoints) and refreshes the reset timer, but it is
 * never PERFECT, never gives a guard charge (also when it is the pulse's first kill) and is never a boss reflect.
 */
function parryKnot(s: SimState, p: SimParams, k: Knot): void {
  const h = s.hero;
  const first = !h.parryScored;
  const dbl = isDouble(s) ? p.pickups.doubleScore.factor : 1;
  const points = (first ? p.parryBase : p.extraKillPoints) * s.multiplier * dbl; // hundredths of a point
  s.parryScoreHundredths += points;
  const step = first ? p.multStep : 0;
  const after = Math.min(p.multCap, s.multiplier + step);
  s.events.push({ type: 'parry_hit', id: k.id, x: k.x, y: k.y, points: points / 100, multiplier: s.multiplier / 100, perfect: false, multAfter: after / 100 });
  if (first) {
    s.parryCount++;
    s.knotPulse = h.parryStart; // no guard charge from the knot; the pulse's first projectile kill gives it
  }
  if (step > 0) {
    s.multiplier = after;
    s.events.push({ type: 'mult_step', multiplier: after / 100, perfect: false, x: h.x, y: h.y });
  }
  s.lastParryTick = s.tick;
  h.parryHit = true;
  h.parryScored = true;
  s.knots = (s.knots ?? []).filter((q) => q.id !== k.id);
  s.events.push({ type: 'knot_end', id: k.id, x: k.x, y: k.y, how: 'parry' });
}

/**
 * FEATURES.bossMoves: a pulse covering a ring's point nearest the hero (THE parry zone, the band's half-width as the
 * radius) cuts a gap of cutHalfRad there (not where a gap already is; at most maxGaps per ring; a gap lasts as long as
 * the ring). The FIRST cut of a ring pays one parry: parryBase x the multiplier (doubled under Double Score), steps the
 * multiplier if it is the pulse's first scoring kill, refreshes the reset timer; never PERFECT, no guard charge. Later
 * cuts pay nothing (they still make the pulse a hit, not a whiff).
 */
function cutRings(s: SimState, p: SimParams): void {
  const m = p.moves!.toller.ring;
  const h = s.hero;
  for (const ring of s.rings as Ring[]) {
    const dx = h.x - ring.x;
    const dy = h.y - ring.y;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d < 1e-6 || ring.gaps.length >= m.maxGaps) continue;
    const ux = dx / d;
    const uy = dy / d;
    const px = ring.x + ux * ring.r;
    const py = ring.y + uy * ring.r;
    if (inParryZone(h.x, h.y, h.aimX, h.aimY, px, py, ring.halfWidth, p) < 0) continue;
    if (inRingGap(ring, ux, uy, ring.r, 0)) continue; // already open here
    ring.gaps.push(ringGap(ux, uy, m.cutHalfRad));
    h.parryHit = true;
    const paid = !ring.paid;
    s.events.push({ type: 'ring_cut', id: ring.id, x: px, y: py, paid });
    if (!paid) continue;
    ring.paid = true;
    const first = !h.parryScored;
    const dbl = isDouble(s) ? p.pickups.doubleScore.factor : 1;
    const points = p.parryBase * s.multiplier * dbl; // hundredths of a point
    s.parryScoreHundredths += points;
    const stepUp = first ? p.multStep : 0;
    const after = Math.min(p.multCap, s.multiplier + stepUp);
    s.events.push({ type: 'parry_hit', id: ring.id, x: px, y: py, points: points / 100, multiplier: s.multiplier / 100, perfect: false, multAfter: after / 100 });
    if (first) {
      s.parryCount++;
      s.knotPulse = h.parryStart; // no guard charge from a cut; the pulse's first projectile kill still gives it
    }
    if (stepUp > 0) {
      s.multiplier = after;
      s.events.push({ type: 'mult_step', multiplier: after / 100, perfect: false, x: h.x, y: h.y });
    }
    s.lastParryTick = s.tick;
    h.parryScored = true;
  }
}

/** The Wisp's ember trail: expire old segments, burn parryable non-armored projectiles (no step, no timer, no parry). */
function runTrail(s: SimState, p: SimParams): void {
  const A = p.ability;
  const t = s.tick;
  s.trail = s.trail.filter((g) => g.until > t);
  if (A.kind !== 'trail' || !s.trail.length) return;
  const burnt = new Set<number>();
  for (const pr of s.projectiles) {
    if (s.trailKills >= A.maxKills) break;
    // never a split piece the pulse just burst (nor one still harmless): the pieces fly clear, as with the parry
    if (!pr.parryable || pr.kind === 'orb_armored' || isFading(s, pr) || pr.crackedBy === s.hero.parryStart || t < pr.safeUntil) continue;
    const r = pr.radius + A.halfWidth;
    if (!s.trail.some((g) => segDist2(pr.x, pr.y, g.x0, g.y0, g.x1, g.y1) <= r * r)) continue;
    burnt.add(pr.id);
    s.trailKills++;
    const dbl = isDouble(s) ? p.pickups.doubleScore.factor : 1;
    const points = A.killPoints * s.multiplier * dbl; // hundredths; the multiplier is used, never stepped
    s.parryScoreHundredths += points;
    s.events.push({ type: 'trail_kill', id: pr.id, x: pr.x, y: pr.y, points: points / 100 });
  }
  if (burnt.size) s.projectiles = s.projectiles.filter((pr) => !burnt.has(pr.id));
  // FEATURES.knot: knots are trail-proof by default (`trailProof`); with it off the trail burns them like shots
  if (p.knot && !p.knot.trailProof && s.knots)
    for (const k of [...s.knots]) {
      if (s.trailKills >= A.maxKills) break;
      const r = k.r + A.halfWidth;
      if (!s.trail.some((g) => segDist2(k.x, k.y, g.x0, g.y0, g.x1, g.y1) <= r * r)) continue;
      s.trailKills++;
      const points = A.killPoints * s.multiplier * (isDouble(s) ? p.pickups.doubleScore.factor : 1);
      s.parryScoreHundredths += points;
      s.events.push({ type: 'trail_kill', id: k.id, x: k.x, y: k.y, points: points / 100 });
      s.knots = s.knots.filter((q) => q.id !== k.id);
      s.events.push({ type: 'knot_end', id: k.id, x: k.x, y: k.y, how: 'parry' });
    }
}

/**
 * The Mage's ward: gone after its time (real ticks); else the parryable, non-armored projectile touching it is destroyed
 * (the nearest, then the older one, if several do) and the ward with it. Scored like a trail kill: no multiplier step, no
 * reset-timer refresh, not a parry, no split. Never a piece of the orb its own pulse burst, nor one still harmless.
 */
function runWard(s: SimState, p: SimParams): void {
  const w = s.ward;
  const A = p.ability;
  if (!w || A.kind !== 'ward') return;
  if (s.tick >= w.until) {
    s.ward = null;
    s.events.push({ type: 'ward_end', x: w.x, y: w.y });
    return;
  }
  let hit: Projectile | null = null;
  let best = Infinity;
  for (const pr of s.projectiles) {
    if (!pr.parryable || pr.kind === 'orb_armored' || isFading(s, pr) || pr.crackedBy === w.pulse || s.tick < pr.safeUntil) continue;
    const dx = pr.x - w.x;
    const dy = pr.y - w.y;
    const d2 = dx * dx + dy * dy;
    const r = A.radius + pr.radius;
    if (d2 > r * r || d2 > best || (d2 === best && hit && pr.id > hit.id)) continue;
    best = d2;
    hit = pr;
  }
  if (!hit) return;
  const { id, x, y } = hit;
  const points = A.killPoints * s.multiplier * (isDouble(s) ? p.pickups.doubleScore.factor : 1); // hundredths
  s.parryScoreHundredths += points;
  s.projectiles = s.projectiles.filter((pr) => pr.id !== id);
  s.ward = null;
  s.events.push({ type: 'ward_kill', id, x, y, points: points / 100 });
}

function die(s: SimState, by: number): void {
  s.alive = false;
  s.deathTick = s.tick;
  s.events.push({ type: 'death', x: s.hero.x, y: s.hero.y, by });
}

/**
 * Hits for a guard hero. Unparryable threats (projectiles flagged unparryable, blood sigils, boss beams) kill as
 * always. A lethal PARRYABLE projectile is absorbed by a FULL guard: the charges reset, the projectile is destroyed,
 * the hero gets guard i-frames, no points. Otherwise it kills.
 */
function guardHits(s: SimState, p: SimParams): void {
  const h = s.hero;
  const t = s.tick;
  let parryHit: Projectile | null = null;
  for (const pr of s.projectiles) {
    if (isFading(s, pr) || t < pr.safeUntil) continue;
    const dx = pr.x - h.x;
    const dy = pr.y - h.y;
    const r = p.heroRadius + pr.radius;
    if (dx * dx + dy * dy >= r * r) continue;
    if (!pr.parryable) return die(s, pr.id);
    if (!isInvulnerable(s, p)) parryHit ??= pr; // guard i-frames: parryable hits pass harmlessly
  }
  if (sigilHits(s, p)) return die(s, -2);
  if (beamHits(s, p)) return die(s, -1);
  if (s.walls && wallHits(s, p)) return die(s, -3);
  if (s.rings && ringHits(s, p)) return die(s, -4);
  if (!parryHit) return;
  if (p.ability.kind === 'guard' && h.guardCharges >= p.ability.charges) {
    const pr = parryHit;
    h.guardCharges = 0;
    h.guardInvulnUntil = t + p.ability.invulnTicks;
    s.projectiles = s.projectiles.filter((q) => q.id !== pr.id);
    s.events.push({ type: 'guard_break', id: pr.id, x: pr.x, y: pr.y });
    return;
  }
  die(s, parryHit.id);
}

/** Convenience wrapper: owns state + params and records the sanitized input log for replays. */
export class Sim {
  readonly params: SimParams;
  readonly state: SimState;
  readonly log: InputFrame[] = [];
  /** The flags this run is simulated under (the production FEATURES unless a variant was passed). */
  readonly features: Features;

  constructor(
    seed: number,
    readonly difficulty: Difficulty,
    readonly options: SimOptions = {},
  ) {
    const hero = options.hero ?? 'classic';
    this.features = options.features ?? FEATURES;
    this.params = makeParams(difficulty, hero, this.features);
    this.state = createState(seed, difficulty, hero, this.params);
  }

  step(input: InputFrame): void {
    if (!this.state.alive) {
      this.state.events = [];
      return;
    }
    const clean = sanitizeInput(input);
    this.log.push(clean);
    step(this.state, clean, this.params, this.options);
  }

  get score(): number {
    return score(this.state, this.params);
  }
}
