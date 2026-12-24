/**
 * Bosses (CLAUDE.md "Bosses"). Pure, seeded, tick-based. A boss replaces every 4th wave; its HP is the number of attacks
 * it makes: each attack removes exactly one segment at the moment it is launched. The fight ends only when the bar is
 * empty AND the final attack's projectiles/beam are gone (no timer, no retreat). Bodies never collide or kill.
 */
import { HOLLOWS, PORTAL } from '../data/arena';
import { dcos, dsin, rotate } from './dmath';
import { ticks, tollerMoves, type SimParams } from './params';
import { nextFloat, range } from './rng';
import type { Beam, Boss, BossAttack, BossKind, BossPattern, Chain, SimState } from './state';
import { aimAt, beatTicks, beginNewAttack, launchNew, newBossClear, newPatternTable, onBeat, runPending } from './newBosses';
import { breakBound, earlierHazardsAlive, isTollerMove, mustWait, ringBlocks, startableMove } from './tollerMoves';
import { lichMoveTable, lichMoveWindup, prepareGrasp } from './lichMoves';
import { emergeSpot, moveBoss, sinkDue } from './bossMotion';

/** Spawner callback (waves.spawnProjectile), injected to avoid an import cycle. */
export type Spawn = (
  s: SimState,
  p: SimParams,
  kind: 'orb_small' | 'orb_large' | 'wraith' | 'rune_shard' | 'blade',
  x: number,
  y: number,
  vx: number,
  vy: number,
  extra: { homing?: number; expires?: number; fadeEnd?: number; turnC?: number; turnS?: number; boss?: number },
  telegraphTicks: number,
) => void;

const d2 = (ax: number, ay: number, bx: number, by: number): number => (ax - bx) * (ax - bx) + (ay - by) * (ay - by);

/**
 * An UNRECORDED dev option (DirectorOptions.forceAttack; the game's dev preview and tests only, the precedent of
 * firstBoss): the pattern of every attack of the run's first boss, if that boss is `boss`; `chain` = the variant of its
 * chains. Never in the state, a replay or the fingerprint; the verifier and the Worker never pass it.
 */
export interface ForceAttack {
  readonly boss: BossKind;
  readonly pattern: BossPattern;
  readonly chain?: Chain['kind'];
}

/** Does the option apply to this fight (the first boss of the run, of the named kind)? */
const forcedHere = (s: SimState, b: Boss, force?: ForceAttack): ForceAttack | undefined =>
  force && force.boss === b.kind && bossesMet(s) === 1 ? force : undefined;

/** Boss fights started so far in the run. */
const bossesMet = (s: SimState): number => s.bossMet.eye + s.bossMet.lich + (s.bossMet.thorn ?? 0) + (s.bossMet.toller ?? 0);

export const isBossWave = (p: SimParams, wave: number): boolean =>
  p.bosses.everyNthWave > 0 && (wave + 1) % p.bosses.everyNthWave === 0;
/** The bosses of one cycle: the Eye and the Lich, then every ENABLED new boss (FEATURES.bosses), in this order. */
export function bossCycle(p: SimParams): BossKind[] {
  const out: BossKind[] = ['eye', 'lich'];
  if (p.thorn) out.push('thorn');
  if (p.toller) out.push('toller');
  return out;
}

/** A 32-bit integer mix (no PRNG state: the boss order never shifts a spawn schedule). */
function mix32(x: number): number {
  x = (x ^ (x >>> 16)) >>> 0;
  x = Math.imul(x, 0x7feb352d) >>> 0;
  x = (x ^ (x >>> 15)) >>> 0;
  x = Math.imul(x, 0x846ca68b) >>> 0;
  return (x ^ (x >>> 16)) >>> 0;
}
/** The integer hash of (seed, cycle, i) the order is built from. */
export const orderHash = (seed: number, cycle: number, i: number): number =>
  mix32((seed >>> 0) ^ mix32(Math.imul(cycle + 1, 0x9e3779b1) ^ Math.imul(i + 1, 0x85ebca6b)));

/** The `cycle` argument of orderHash reserved for the random order (the cycle permutation uses 0, 1, 2, ...). */
const RANDOM_ORDER = -1;

/**
 * FEATURES.bossOrder: the kind of the n-th boss wave (0-based), drawn among `kinds` by an integer hash of (seed, n),
 * never the kind of boss wave n - 1. A pure function of (kinds, n, seed): the chain is walked from n = 0 (kind 0 is
 * uniform; every later kind is uniform among the other kinds). With two kinds it alternates (the first one is drawn).
 */
export function randomBossKind(kinds: readonly BossKind[], n: number, seed: number): BossKind {
  const L = kinds.length;
  let k = orderHash(seed, RANDOM_ORDER, 0) % L;
  for (let i = 1; i <= n && L > 1; i++) {
    let j = orderHash(seed, RANDOM_ORDER, i) % (L - 1);
    if (j >= k) j++;
    k = j;
  }
  return kinds[k]!;
}

/**
 * Boss kind for a boss wave. With FEATURES.bossOrder enabled: `randomBossKind` over every boss of the run. Otherwise,
 * with only the old bosses the n-th boss wave (0-based) alternates eye, lich, eye, ...
 * exactly as before. With a new boss enabled, every cycle of k = |bossCycle| boss waves holds each enabled boss once,
 * in an order that is a permutation (Fisher-Yates) driven by an INTEGER HASH of (seed, cycle index): no PRNG draw.
 */
export function bossKindFor(p: SimParams, wave: number, seed: number): BossKind {
  const n = Math.max(0, Math.floor((wave + 1) / p.bosses.everyNthWave) - 1);
  const kinds = bossCycle(p);
  if (p.order) return randomBossKind(kinds, n, seed);
  if (kinds.length === 2) return n % 2 === 0 ? 'eye' : 'lich';
  const k = kinds.length;
  const cycle = Math.floor(n / k);
  for (let i = k - 1; i > 0; i--) {
    const j = orderHash(seed, cycle, i) % (i + 1);
    [kinds[i], kinds[j]] = [kinds[j]!, kinds[i]!];
  }
  return kinds[n % k]!;
}

/** A switch over every boss kind ends here: a new kind can never fall through to another boss's rules. */
export function unknownBoss(kind: never): never {
  throw new Error(`boss: unknown kind ${String(kind)}`);
}

/** The segments, cadence and default wind-up of a kind (the old bosses from TUNING, the new ones from their row). */
export function bossRow(p: SimParams, kind: BossKind): { segments: number; cadenceSeconds: number; windupSeconds: number } {
  switch (kind) {
    case 'eye':
      return p.bosses.eye;
    case 'lich':
      return p.bosses.lich;
    case 'thorn':
      return need(p.thorn, kind);
    case 'toller':
      return need(p.toller, kind);
    default:
      return unknownBoss(kind);
  }
}
/** A new boss's row; it exists only while the row is enabled (a disabled boss is never in the cycle). */
function need<T>(row: T | null, kind: BossKind): T {
  if (!row) throw new Error(`boss: ${kind} is not enabled`);
  return row;
}

const clampSegments = (n: number): number => Math.max(10, Math.min(15, Math.round(n)));
/** Density-scaled count, capped so neighbours stay >= minGapRad apart over `arc` (a full ring: 2*pi). */
function scaledCount(p: SimParams, base: number, arc: number, ring: boolean, max = 64): number {
  const n = Math.max(1, Math.round(base * p.density));
  const gapCap = ring ? Math.floor(arc / p.bosses.minGapRad) : Math.floor(arc / p.bosses.minGapRad) + 1;
  return Math.max(1, Math.min(n, gapCap, max));
}

/** Lich teleport spots: the portal altar and the stalkers' standing points in front of each hollow. */
export function lichSpots(p: SimParams): [number, number][] {
  const k = p.hollowInset + 4;
  const out: [number, number][] = [[PORTAL.x, PORTAL.y]];
  for (const h of HOLLOWS)
    out.push([h.side === 'left' ? h.x + k : h.side === 'right' ? h.x - k : h.x, h.side === 'top' ? h.y + k : h.side === 'bottom' ? h.y - k : h.y]);
  return out;
}

/**
 * Start the boss of a boss wave. `forced` (an UNRECORDED dev option, like startWave: the game's dev preview only; the
 * verifier and the Worker never pass it) makes the FIRST boss of the run that kind, if it is in the cycle.
 */
export function startBoss(s: SimState, p: SimParams, wave: number, forced?: BossKind): void {
  const first = bossesMet(s) === 0;
  const kind = forced && first && bossCycle(p).includes(forced) ? forced : bossKindFor(p, wave, s.seed);
  const B = p.bosses;
  const encounter = s.bossMet[kind] ?? 0;
  s.bossMet[kind] = encounter + 1;
  const segments = clampSegments(bossRow(p, kind).segments);
  const introEnd = s.tick + ticks(B.introSeconds);
  let x: number;
  let y: number;
  switch (kind) {
    case 'eye':
      [x, y] = [B.eye.x, B.eye.y];
      break;
    case 'lich':
      // the lich materialises at a seeded spot >= minHeroDist from the hero (portal or a hollow)
      [x, y] = pickLichSpot(s, p, -1, -1);
      break;
    case 'thorn':
    case 'toller': {
      const r = need(kind === 'thorn' ? p.thorn : p.toller, kind);
      [x, y] = [r.x, r.y];
      break;
    }
    default:
      return unknownBoss(kind);
  }
  s.boss = {
    kind,
    wave,
    encounter,
    segments,
    remaining: segments,
    x,
    y,
    start: s.tick,
    introEnd,
    nextAt: introEnd,
    attack: null,
    serial: 0,
    hitTick: -1,
    deathTick: -1,
    speed: 1 + Math.min(B.encounterSpeedCap, B.encounterSpeedStep * encounter),
  };
  s.events.push({ type: 'boss_intro', kind });
}

/** A teleport destination >= minHeroDist from the hero (seeded), never the current spot; fallback: the farthest. */
function pickLichSpot(s: SimState, p: SimParams, curX: number, curY: number): [number, number] {
  const min2 = p.bosses.lich.minHeroDist * p.bosses.lich.minHeroDist;
  const spots = lichSpots(p).filter(([x, y]) => x !== curX || y !== curY);
  const ok = spots.filter(([x, y]) => d2(x, y, s.hero.x, s.hero.y) >= min2);
  if (ok.length > 0) return ok[Math.floor(nextFloat(s) * ok.length)] ?? ok[0]!;
  let best = spots[0]!;
  for (const sp of spots) if (d2(sp[0], sp[1], s.hero.x, s.hero.y) > d2(best[0], best[1], s.hero.x, s.hero.y)) best = sp;
  return best;
}

/** The weighted attack table of a kind (a new boss may leave an attack out while it cannot start). */
function patternTable(s: SimState, p: SimParams, kind: BossKind): [BossPattern, number][] {
  switch (kind) {
    case 'eye':
      return [['ring', p.bosses.eye.ring.weight], ['beam', p.bosses.eye.beam.weight], ['spawns', p.bosses.eye.spawns.weight]];
    case 'lich': {
      const old: [BossPattern, number][] = [['fan', p.bosses.lich.fan.weight], ['wraiths', p.bosses.lich.wraiths.weight], ['triple', p.bosses.lich.triple.weight]];
      return p.moves ? [...old, ...lichMoveTable(p)] : old; // FEATURES.bossMoves: appended after the old patterns
    }
    case 'thorn':
    case 'toller':
      return newPatternTable(s, p, kind);
    default:
      return unknownBoss(kind);
  }
}

/**
 * The next pattern: ONE PRNG draw over the table. `force` (dev only) replaces the drawn pattern while it is in the
 * table, i.e. while its start rules allow it; the draw is still made, so the rest of the run stays comparable.
 */
function pickPattern(s: SimState, p: SimParams, kind: BossKind, force?: BossPattern): BossPattern {
  const opts = patternTable(s, p, kind);
  let total = 0;
  for (const [, w] of opts) total += w;
  let r = nextFloat(s) * total;
  if (force && opts.some(([k]) => k === force)) return force;
  for (const [k, w] of opts) {
    r -= w;
    if (r < 0) return k;
  }
  return opts[0]![0];
}

/** Begin the next attack sequence: pick the pattern; the lich teleports first; then a wind-up of >= 15 ticks. */
function beginAttack(s: SimState, p: SimParams, b: Boss, force?: ForceAttack): void {
  const t = s.tick;
  const f = forcedHere(s, b, force); // dev preview only
  // FEATURES.bossMoves: a hero bound by a parry-break chain answers one attack at a time: no draw, no start while an
  // earlier hazard lives (the Toller waits on its beat)
  if (s.chain && breakBound(s) && earlierHazardsAlive(s, b)) {
    b.nextAt = onBeat(p, b, t + 1);
    return;
  }
  // FEATURES.bossMoves: a new move the Toller drew earlier and is waiting to start (no new draw)
  const pattern = b.waitFor ?? pickPattern(s, p, b.kind, f?.pattern);
  if (b.waitFor !== undefined) delete b.waitFor;
  const tpOut = t;
  let tpIn = t;
  let wind: number;
  switch (b.kind) {
    case 'lich': {
      tpIn = t + ticks(p.bosses.lich.teleportOutSeconds);
      wind = Math.max(15, ticks(p.bosses.lich.windupSeconds));
      if (pattern === 'soulfire' || pattern === 'grasp') wind = lichMoveWindup(p, pattern, wind); // FEATURES.bossMoves
      const windStart = tpIn + ticks(p.bosses.lich.teleportInSeconds);
      b.attack = { pattern, tpOut, tpIn, windStart, fire: windStart + wind, dirX: 0, dirY: 0, sign: 1, points: [] };
      return;
    }
    case 'eye': {
      wind = Math.max(15, ticks(pattern === 'beam' ? p.bosses.eye.beam.windupSeconds : p.bosses.eye.windupSeconds));
      const a: BossAttack = { pattern, tpOut, tpIn, windStart: t, fire: t + wind, dirX: 0, dirY: 0, sign: 1, points: [] };
      prepareTelegraph(s, p, b, a);
      b.attack = a;
      return;
    }
    case 'thorn':
      if (sinkDue(p, b)) {
        // FEATURES.bossMotion: she sinks [t, tpIn), emerges at a new spot [tpIn, windStart), then winds up there (the
        // wind-up and its telegraph are prepared at windStart, from the new spot: runBoss)
        const m = p.motion!.thorn;
        tpIn = t + ticks(m.sinkSeconds);
        const windStart = tpIn + ticks(m.emergeSeconds);
        wind = Math.max(15, ticks(need(p.thorn, b.kind).windupSeconds));
        b.attack = { pattern, tpOut, tpIn, windStart, fire: windStart + wind, dirX: 0, dirY: 0, sign: 1, points: [] };
        s.events.push({ type: 'boss_sink', x: b.x, y: b.y });
        return;
      }
      b.attack = beginNewAttack(s, p, b, pattern);
      return;
    case 'toller':
      if (isTollerMove(pattern) && mustWait(s, p, b)) {
        b.waitFor = pattern; // FEATURES.bossMoves: wait (on the beat) until the field is clear
        b.nextAt = onBeat(p, b, t + 1);
        return;
      }
      b.attack = beginNewAttack(s, p, b, isTollerMove(pattern) ? startableMove(s, p, b, pattern, f?.chain) : pattern, f?.chain);
      return;
    default:
      unknownBoss(b.kind);
  }
}

/**
 * A swinging beam's turn (sign) when its start line is offset by `q` x the distance from the hero's direction (unit
 * ux, uy from the body). Only while FEATURES.bossMotion (or bossMoves) is enabled, where a body can stand anywhere in
 * its band: if the point the hero must walk to (just behind the start line, the side the beam turns away from) lies
 * outside the hero's area, the beam turns the other way (the hero's other side), so walking always answers it. If that
 * holds for BOTH sides (the hero in a corner), it is the side with the shorter walk along an arena edge.
 * Otherwise `sign` as drawn. No PRNG draw. (With both blocks off: the rules of 0.10.0, which old replays need.)
 */
export function reachableBeamSign(s: SimState, p: SimParams, b: Boss, ux: number, uy: number, q: number, sign: number, halfWidth: number): number {
  if (!p.motion && !p.moves) return sign;
  const h = s.hero;
  const cs = Math.sqrt(1 - q * q);
  const i = p.heroInset;
  /** [can he walk straight behind the line?, else the walk along one arena edge that gets him there (px; Infinity: none)] */
  const way = (sg: number): [boolean, number] => {
    const dx = ux * cs + uy * sg * q;
    const dy = -ux * sg * q + uy * cs;
    const nx = dy * sg; // the side the beam turns away from
    const ny = -dx * sg;
    const need = Math.max(0, -((h.x - b.x) * nx + (h.y - b.y) * ny)) + p.heroRadius + halfWidth + 4;
    const ex = h.x + nx * need;
    const ey = h.y + ny * need;
    const along = (n: number, room: number): number => (Math.abs(n) * room >= need ? need / Math.abs(n) : Infinity);
    return [
      ex >= p.x0 + i && ex <= p.x1 - i && ey >= p.y0 + i && ey <= p.y1 - i,
      Math.min(along(nx, nx > 0 ? p.x1 - i - h.x : h.x - p.x0 - i), along(ny, ny > 0 ? p.y1 - i - h.y : h.y - p.y0 - i)),
    ];
  };
  const [drawn, drawnEdge] = way(sign);
  const [other, otherEdge] = way(-sign);
  if (drawn || other) return drawn ? sign : -sign;
  // in a corner the straight way ends a few px outside on BOTH sides (the line is almost parallel to the edge he stands
  // at): the side with the shorter walk along an edge is the one that is really open
  return drawnEdge <= otherEdge ? sign : -sign;
}

/** Fix what the wind-up shows: the beam's start line, or the spawn points. Called when the wind-up starts. */
function prepareTelegraph(s: SimState, p: SimParams, b: Boss, a: BossAttack): void {
  const h = s.hero;
  if (a.pattern === 'beam') {
    const c = p.bosses.eye.beam;
    const dx = h.x - b.x;
    const dy = h.y - b.y;
    const r = Math.sqrt(dx * dx + dy * dy) || 1;
    // start line offset from the hero by a reachable 18-34 px (perpendicular), sweeping towards and past him;
    // everything behind the start line is safe for the whole sweep (it only rotates away from it)
    const q = Math.min(0.93, range(s, c.offsetMinPx, c.offsetMaxPx) / r);
    // a hero exactly on the body's centre: straight down, like every other shot of a boss (a line without a direction is
    // drawn nowhere and hits everywhere). With both blocks off: the rules of 0.10.0, which old replays need
    const [ux, uy] = p.motion || p.moves ? aimAt(s, b.x, b.y) : [dx / r, dy / r];
    const sign = reachableBeamSign(s, p, b, ux, uy, q, nextFloat(s) < 0.5 ? -1 : 1, c.halfWidth);
    const cs = Math.sqrt(1 - q * q);
    // rotate the hero direction by -sign * asin(q)
    a.dirX = ux * cs + uy * sign * q;
    a.dirY = -ux * sign * q + uy * cs;
    a.sign = sign;
  } else if (a.pattern === 'grasp') {
    prepareGrasp(s, p, b, a); // FEATURES.bossMoves: the Lich's hands light up where they will burst
  } else if (a.pattern === 'spawns') {
    const c = p.bosses.eye.spawns;
    const n = Math.min(c.maxCount, Math.max(1, Math.round(c.count * p.density)));
    const min2 = c.minHeroDist * c.minHeroDist;
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 8; k++) {
        const x = range(s, p.x0 + c.edgeInset, p.x1 - c.edgeInset);
        const y = range(s, p.y0 + c.edgeInset, p.y1 - c.edgeInset);
        if (d2(x, y, h.x, h.y) >= min2 && a.points.every(([px, py]) => d2(px, py, x, y) >= 30 * 30)) {
          a.points.push([x, y]);
          break;
        }
      }
    }
  }
}

/** Launch the attack: exactly one segment is removed here, before anything else can happen. */
function launch(s: SimState, p: SimParams, b: Boss, a: BossAttack, spawn: Spawn): void {
  b.serial++;
  b.remaining--;
  b.hitTick = s.tick;
  s.events.push({ type: 'boss_segment', remaining: b.remaining, reflected: false });
  s.events.push({ type: 'boss_attack', kind: b.kind, pattern: a.pattern, remaining: b.remaining });
  const serial = b.serial;
  const tele = a.fire - a.windStart;
  const h = s.hero;
  const fair2 = p.fairDistance * p.fairDistance;
  const sp = b.speed * p.diffSpeed;
  const m = p.despawnMargin - 2;
  /**
   * Never spawn within 60 px of the hero. A shot that would is moved along its own line to exactly 60 px: aimed shots
   * back (they still come at the hero, from 60 px), radial ring orbs forward (as if already on their way). Standing
   * next to the boss therefore never cancels an attack. Only a shot that would then leave the field is dropped.
   */
  const shoot = (kind: 'orb_small' | 'orb_large' | 'wraith', x: number, y: number, vx: number, vy: number, extra = {}, aimed = true): void => {
    if (d2(x, y, h.x, h.y) < fair2) {
      const v = Math.sqrt(vx * vx + vy * vy) || 1;
      const dx = vx / v;
      const dy = vy / v;
      const qd = (x - h.x) * dx + (y - h.y) * dy;
      const r60 = p.fairDistance + 0.5; // a hair beyond 60 px (float safety)
      const disc = Math.sqrt(Math.max(0, qd * qd - d2(x, y, h.x, h.y) + r60 * r60));
      const tt = aimed ? -qd - disc : -qd + disc;
      x += dx * tt;
      y += dy * tt;
      if (x < p.x0 - m || x > p.x1 + m || y < p.y0 - m || y > p.y1 + m) return;
    }
    spawn(s, p, kind, x, y, vx, vy, { ...extra, boss: serial }, tele);
  };
  const aim = (x: number, y: number): [number, number] => {
    const dx = h.x - x;
    const dy = h.y - y;
    const d = Math.sqrt(dx * dx + dy * dy);
    return d > 1e-6 ? [dx / d, dy / d] : [0, 1]; // hero exactly on the boss: shoot straight down
  };
  if (a.pattern === 'ring') {
    const c = p.bosses.eye.ring;
    const n = scaledCount(p, c.count, 2 * 3.141592653589793, true);
    const base = c.spinRad * b.serial;
    const v = (c.speed / 60) * sp;
    const curve = (c.curveRadPerSecond / 60) * (b.serial % 2 === 0 ? 1 : -1); // the ring rotates as it expands
    for (let k = 0; k < n; k++) {
      const ang = base + (2 * 3.141592653589793 * k) / n;
      const dx = dcos(ang);
      const dy = dsin(ang);
      shoot('orb_small', b.x + dx * 10, b.y + dy * 10, dx * v, dy * v, { turnC: dcos(curve), turnS: dsin(curve) }, false);
    }
  } else if (a.pattern === 'beam') {
    const c = p.bosses.eye.beam;
    const w = ((Math.min(60, c.degPerSecond) * 3.141592653589793) / 180 / 60) * a.sign;
    const beam: Beam = {
      serial,
      x: b.x,
      y: b.y,
      dirX: a.dirX,
      dirY: a.dirY,
      turnC: dcos(w),
      turnS: dsin(w),
      start: s.tick,
      end: s.tick + Math.max(1, Math.round((c.sweepDeg / Math.min(60, c.degPerSecond)) * 60)),
      halfWidth: c.halfWidth,
      length: c.length,
    };
    s.beams.push(beam);
  } else if (a.pattern === 'spawns') {
    const c = p.bosses.eye.spawns;
    const v = p.smallSpeed * b.speed;
    for (const [x, y] of a.points) {
      const [dx, dy] = rotate(...aim(x, y), range(s, -c.spread, c.spread));
      shoot('orb_small', x, y, dx * v, dy * v);
    }
  } else if (a.pattern === 'fan') {
    const c = p.bosses.lich.fan;
    const n = scaledCount(p, c.count, c.arc, false);
    const [ax, ay] = aim(b.x, b.y);
    const v = p.smallSpeed * b.speed;
    for (let k = 0; k < n; k++) {
      const [dx, dy] = rotate(ax, ay, n === 1 ? 0 : -c.arc / 2 + (c.arc * k) / (n - 1));
      shoot('orb_small', b.x + ax * 8, b.y + ay * 8, dx * v, dy * v);
    }
  } else if (a.pattern === 'wraiths') {
    const c = p.bosses.lich.wraiths;
    const n = Math.min(c.maxCount, Math.max(1, Math.round(c.count * p.density)));
    const [ax, ay] = aim(b.x, b.y);
    const v = p.wraithSpeed * b.speed;
    for (let k = 0; k < n; k++) {
      const off = n === 1 ? 0 : -0.9 + (1.8 * k) / (n - 1);
      const [dx, dy] = rotate(ax, ay, off);
      const expires = s.tick + p.wraithLife;
      shoot('wraith', b.x + dx * 12, b.y + dy * 12, dx * v, dy * v, { homing: p.wraithSteer, expires, fadeEnd: expires + p.wraithFade });
    }
  } else if (a.pattern === 'triple') {
    const c = p.bosses.lich.triple;
    const [ax, ay] = aim(b.x, b.y);
    const v = p.largeSpeed * b.speed * 1.3;
    for (let k = 0; k < 3; k++) {
      const o = 8 - k * c.spacingPx; // three in a row along the aim line, the first one leading
      shoot('orb_large', b.x + ax * o, b.y + ay * o, ax * v, ay * v);
    }
  } else {
    launchNew(s, p, b, a, a.pattern, spawn);
  }
}

/** Is the hero inside an active beam? (Segment distance; the beam is unparryable, dash i-frames still apply.) */
export function beamHits(s: SimState, p: SimParams): boolean {
  const h = s.hero;
  for (const bm of s.beams) {
    if (s.tick < bm.start || s.tick >= bm.end) continue;
    const rx = h.x - bm.x;
    const ry = h.y - bm.y;
    const along = rx * bm.dirX + ry * bm.dirY;
    if (along < 0 || along > bm.length) continue;
    const perp = Math.abs(-rx * bm.dirY + ry * bm.dirX);
    if (perp < bm.halfWidth + p.heroRadius) return true;
  }
  return false;
}

export function rotateBeams(s: SimState): void {
  const keep: Beam[] = [];
  for (const bm of s.beams) {
    if (s.tick >= bm.end) continue;
    if (s.tick > bm.start) {
      const x = bm.dirX * bm.turnC - bm.dirY * bm.turnS;
      bm.dirY = bm.dirX * bm.turnS + bm.dirY * bm.turnC;
      bm.dirX = x;
    }
    keep.push(bm);
  }
  s.beams = keep;
}

/**
 * The final attack is over when none of its projectiles and no beam of it remain, nothing is still queued (a
 * multi-beat attack: the new bosses, the Lich's new moves), no wall of a boss stands (FEATURES.bosses) and no ring is
 * alive (FEATURES.bossMoves). The old bosses without the new blocks have none of these keys.
 */
function finalAttackGone(s: SimState, b: Boss): boolean {
  return !s.projectiles.some((pr) => pr.boss === b.serial) && !s.beams.some((bm) => bm.serial === b.serial) && newBossClear(s, b) && !(s.rings && s.rings.length);
}

/** Remove extra segments for a reflected boss projectile (reflectBonusSegments, default 0 = off). */
export function onBossParry(s: SimState, p: SimParams, bossSerial: number): void {
  const b = s.boss;
  const bonus = Math.max(0, Math.floor(p.bosses.reflectBonusSegments));
  if (!b || bossSerial <= 0 || bonus === 0 || b.remaining <= 0 || b.deathTick >= 0) return;
  b.remaining = Math.max(0, b.remaining - bonus);
  b.hitTick = s.tick;
  s.events.push({ type: 'boss_segment', remaining: b.remaining, reflected: true });
}

/** One boss tick. Returns true while the boss fight (incl. its death sequence) is still running. */
export function runBoss(s: SimState, p: SimParams, spawn: Spawn, force?: ForceAttack): void {
  const b = s.boss;
  if (!b) return;
  const t = s.tick;
  rotateBeams(s);
  if (b.pending) runPending(s, p, b, spawn); // new bosses only: the later beats of launched attacks
  if (b.deathTick >= 0) {
    if (t >= b.deathTick + ticks(p.bosses.deathSeconds)) s.boss = null;
    return;
  }
  if (b.remaining <= 0) {
    b.attack = null; // nothing is launched with an empty bar (e.g. emptied by a reflect bonus mid wind-up)
    if (finalAttackGone(s, b)) {
      b.deathTick = t;
      s.bossScore += p.bosses.killScore; // fixed, never multiplied (awarded exactly once: deathTick is now set)
      s.bossesDefeated++;
      const cap = p.parryActiveByCharge.length - 1;
      s.emberCharges++;
      s.breakUntil = t + ticks(p.bosses.breakSeconds);
      s.events.push({ type: 'boss_defeated', kind: b.kind, x: b.x, y: b.y, points: p.bosses.killScore, charges: Math.min(cap, s.emberCharges) });
    }
    return;
  }
  if (t < b.introEnd) return;
  if (p.motion) moveBoss(s, p, b); // FEATURES.bossMotion: never while an attack, a beam or an emission is in progress
  if (!b.attack && t >= b.nextAt) {
    // FEATURES.bossMoves: no attack STARTS either while a ring is about to reach the hero or has just passed him (a
    // wind-up's telegraph is fixed at its start: it must not be fixed while the hero still has the ring to answer)
    if (s.rings && s.rings.length && ringBlocks(s, p)) b.nextAt = b.kind === 'toller' ? onBeat(p, b, t + 1) : t + 1;
    else beginAttack(s, p, b, force);
  }
  let a = b.attack;
  if (!a) return;
  if (b.kind === 'lich' && t === a.tpIn) {
    [b.x, b.y] = pickLichSpot(s, p, b.x, b.y);
    s.events.push({ type: 'boss_teleport', x: b.x, y: b.y });
  }
  if (b.kind === 'lich' && t === a.windStart) prepareTelegraph(s, p, b, a);
  if (b.kind === 'thorn' && a.tpIn > a.tpOut) {
    // FEATURES.bossMotion: the Thorn Mother emerges at a seeded spot, then winds up there (from the new spot)
    if (t === a.tpIn) {
      [b.x, b.y] = emergeSpot(s, p, b);
      s.events.push({ type: 'boss_teleport', x: b.x, y: b.y });
    }
    if (t === a.windStart) a = b.attack = { ...beginNewAttack(s, p, b, a.pattern), tpOut: a.tpOut, tpIn: a.tpIn };
  }
  if (t === a.fire && s.rings && s.rings.length && ringBlocks(s, p)) {
    // FEATURES.bossMoves: no launch while a ring is about to reach the hero or has just passed him; the launch waits
    // for the first free tick (the Toller: its next beat). The wind-up's telegraph stays; the cadence is not shortened
    const wait = b.kind === 'toller' ? beatTicks(p) : 1;
    a.fire += wait;
    a.defer = (a.defer ?? 0) + wait;
    if (s.chain && s.chain.serial === b.serial + 1) s.chain.land = a.fire;
  }
  if (t === a.fire) {
    launch(s, p, b, a, spawn);
    b.attack = null;
    let cad = ticks(bossRow(p, b.kind).cadenceSeconds);
    let hastened = false;
    if (b.hasten) {
      // FEATURES.bossMoves: after a peal, the next hastenCount attacks START hastenBeats beats sooner (start to start;
      // never below 2 beats; on the beat). The next one may start on this very launch tick (after the peal's 2 beats)
      const beat = beatTicks(p);
      cad = Math.max(2 * beat, cad - Math.max(0, Math.round(tollerMoves(p)!.peal.hastenBeats)) * beat);
      b.hasten--;
      hastened = true;
    }
    // (the Thorn Mother's sink and emerge, FEATURES.bossMotion, come on top of her cadence: it counts from her
    // wind-up, so a relocation never brings her next attack closer to this one)
    const pre = (b.kind === 'thorn' ? a.fire - a.windStart : a.fire - a.tpOut) - (a.defer ?? 0);
    b.nextAt = t + Math.max(hastened ? 0 : 1, cad - pre);
    if (b.kind === 'toller') b.nextAt = onBeat(p, b, b.nextAt); // the Toller starts every attack on its beat
    if (hastened && b.nextAt <= t && b.remaining > 0) {
      if (s.rings && s.rings.length && ringBlocks(s, p)) b.nextAt = onBeat(p, b, t + 1);
      else beginAttack(s, p, b, force);
    }
  }
}
