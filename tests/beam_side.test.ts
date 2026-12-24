/**
 * A swinging beam (the Eye's beam, the Toller's pendulum) always leaves a safe side the hero can WALK to
 * (`reachableBeamSign`, src/sim/boss.ts; docs/FEATURES.md "bossMotion"). Under the rules of 0.10.0 seed 729 has a beam no
 * walking hero survives: its safe side lies above the arena. The live rules turn such a beam the other way.
 */
import { describe, expect, it } from 'vitest';
import { FEATURES } from '../src/data/features';
import type { Difficulty } from '../src/data/tuning';
import type { Boss, BossAttack } from '../src/sim/state';
import { attacks, startFight } from './boss_tools';
import { SPOTS, walkingSolver, type Piece } from './pack_tools';
import { DARK } from './pins';

const IDLE = { cursor: false, mx: 0, my: 0, buttons: 0 };
const KINDS = [['eye', 'beam'], ['toller', 'pendulum']] as const;

/** Random numbers for the places of a case (the sim's own PRNG is not touched). */
function dice(seed: number): () => number {
  let r = (seed * 2654435761) >>> 0 || 1;
  return () => (r = (Math.imul(r, 1664525) + 1013904223) >>> 0) / 4294967296;
}

/** A fight whose first attack is this beam: the hero in a corner, at an edge or anywhere, the body anywhere in its band. */
function beamCase(kind: 'eye' | 'toller', pattern: 'beam' | 'pendulum', seed: number): Piece {
  const rnd = dice(seed);
  const spot = SPOTS[seed % (SPOTS.length + 3)];
  const [x, y] = spot ? [spot[1], spot[2]] : [52 + rnd() * 376, 31 + rnd() * 208];
  const d = (['easy', 'medium', 'hard'] as Difficulty[])[(seed >> 2) % 3]!;
  const piece = startFight(kind, seed, x, y, FEATURES, d, { forceAttack: { boss: kind, pattern } });
  const [b, m] = [piece.sim.state.boss!, FEATURES.bossMotion];
  const p = piece.sim.params;
  b.x = p.x0 + m.inset + rnd() * (p.x1 - p.x0 - 2 * m.inset);
  b.y = p.y0 + m.inset + rnd() * (m.yMax - p.y0 - m.inset);
  return piece;
}

/** Step (the hero stands) to the tick the start line is fixed: the wind-up begins. */
function toWindup(piece: Piece): { b: Boss; a: BossAttack } {
  const s = piece.sim.state;
  while (!s.boss?.attack || s.tick < s.boss.attack.windStart || !(s.boss.attack.dirX || s.boss.attack.dirY)) {
    if (s.tick > piece.start + 600) throw new Error('no beam');
    piece.sim.step(IDLE);
  }
  return { b: s.boss, a: s.boss.attack };
}

/**
 * How far behind the start line (px, on the side the beam turns away from) the hero can stand when it launches: the best
 * place of the arena within his walk of the wind-up, less what his body and the beam's half-width take.
 */
function slack(piece: Piece, halfWidth: number): number {
  const { b, a } = toWindup(piece);
  const [s, p] = [piece.sim.state, piece.sim.params];
  const [nx, ny] = [a.dirY * a.sign, -a.dirX * a.sign];
  const walk = (a.fire - s.tick) * p.heroSpeed;
  const clamp = (v: number, lo: number, hi: number): number => Math.max(lo + p.heroInset, Math.min(hi - p.heroInset, v));
  let best = -Infinity;
  for (let k = 0; k < 360; k++)
    for (const f of [1, 0.5, 0]) {
      const an = (k * Math.PI) / 180;
      const x = clamp(s.hero.x + Math.cos(an) * walk * f, p.x0, p.x1);
      const y = clamp(s.hero.y + Math.sin(an) * walk * f, p.y0, p.y1);
      best = Math.max(best, (x - b.x) * nx + (y - b.y) * ny);
    }
  return best - p.heroRadius - halfWidth;
}

describe('a swinging beam never needs a dash', () => {
  it('seed 729, the hero in the top-right corner: no way out on foot in 0.10.0, one under the live rules', () => {
    const walk = (f: typeof FEATURES): boolean => walkingSolver(startFight('eye', 729, 428, 31, f), 20, attacks(4)).ok;
    expect(walk(DARK)).toBe(false);
    expect(walk(FEATURES)).toBe(true);
  });

  /** The start line's direction as the wind-up shows it, the hero resting exactly on the body's centre (review of 0.11.0). */
  function lineOnTheBody(piece: Piece): [number, number] {
    const s = piece.sim.state;
    while (!s.boss?.attack || s.tick <= s.boss.attack.windStart) piece.sim.step(IDLE);
    expect([s.hero.x, s.hero.y]).toEqual([s.boss.x, s.boss.y]);
    return [s.boss.attack.dirX, s.boss.attack.dirY];
  }

  it('the hero exactly on the Eye: 0.10.0 made a line without a direction, drawn nowhere and lethal everywhere (old replays keep it); the live rules never do', () => {
    const eye = (f: typeof FEATURES): Piece => startFight('eye', 5, 240, 62, f, 'hard', { forceAttack: { boss: 'eye', pattern: 'beam' } });
    expect(lineOnTheBody(eye(DARK))).toEqual([0, 0]);
    expect(Math.hypot(...lineOnTheBody(eye(FEATURES)))).toBeCloseTo(1, 9);
  });

  for (const [kind, pattern] of KINDS) {
    it(`${kind}: a hero who rests exactly on the body's centre sees a line and walks out of the beam (300 seeds, the body anywhere)`, { timeout: 60_000 }, () => {
      const bad: string[] = [];
      for (let seed = 1; seed <= 300; seed++) {
        const piece = beamCase(kind, pattern, seed);
        const s = piece.sim.state;
        [s.hero.x, s.hero.y] = [s.boss!.x, s.boss!.y];
        const length = Math.hypot(...lineOnTheBody(piece));
        if (Math.abs(length - 1) > 1e-9) bad.push(`seed ${seed}: a line of length ${length}`);
        if (!walkingSolver(piece, 15, attacks(1)).ok) bad.push(`seed ${seed}: no way out on foot`); // from the first tick of the line
      }
      expect(bad).toEqual([]);
    });

    const halfWidth = (p: Piece['sim']['params']): number => (kind === 'eye' ? p.bosses.eye.beam.halfWidth : FEATURES.bosses.toller.pendulum.halfWidth);

    it(`${kind}: behind the start line there is always room within the walk of the wind-up (6000 seeds: corners, edges, anywhere)`, { timeout: 120_000 }, () => {
      const none: string[] = [];
      let least = Infinity;
      for (let seed = 1; seed <= 6000; seed++) {
        const piece = beamCase(kind, pattern, seed);
        const room = slack(piece, halfWidth(piece.sim.params));
        least = Math.min(least, room);
        if (room < 0) none.push(`seed ${seed}: ${room.toFixed(1)} px`);
      }
      expect(none).toEqual([]);
      expect(least).toBeGreaterThan(8); // measured 14.5 (the Eye) and 18.0 px (the Toller) over 20,000 seeds
    });

    it(`${kind}: a hero who only walks gets through it (6000 seeds)`, { timeout: 120_000 }, () => {
      const stuck: number[] = [];
      for (let seed = 1; seed <= 6000; seed++) if (!walkingSolver(beamCase(kind, pattern, seed), 15, attacks(1)).ok) stuck.push(seed);
      expect(stuck).toEqual([]);
    });
  }
});
