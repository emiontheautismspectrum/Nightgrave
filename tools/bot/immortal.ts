/**
 * One tick of an IMMORTAL bot run (the boss reports; tools only): when the hero dies, the tick is played again from its
 * start without the killer, so a fight always runs to its end and every death is counted.
 */
import type { InputFrame } from '../../src/sim/input';
import { step, type Sim } from '../../src/sim/sim';
import type { SimState } from '../../src/sim/state';

/** A deep copy of plain data (the sim state is JSON-like); several times faster than structuredClone, once per tick. */
function copy<T>(v: T): T {
  if (v === null || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.map(copy) as T;
  const out: Record<string, unknown> = {};
  for (const k in v) out[k] = copy(v[k]);
  return out as T;
}

/** `onDeath(by, before)`: the killer (a projectile id, or -1 beam, -2 sigil, -3 wall, -4 ring) and the state before the tick. */
export function immortalStep(sim: Sim, input: InputFrame, onDeath: (by: number, before: SimState) => void): void {
  const s = sim.state;
  const snap = copy(s);
  step(s, input, sim.params, sim.options);
  for (let guard = 0; !s.alive; guard++) {
    const d = s.events.find((e) => e.type === 'death');
    const by = d && d.type === 'death' ? d.by : 0;
    onDeath(by, snap);
    const r = copy(snap) as unknown as Record<string, unknown>;
    for (const k of Object.keys(r)) (s as unknown as Record<string, unknown>)[k] = r[k];
    if (by > 0) s.projectiles = s.projectiles.filter((p) => p.id !== by);
    else if (by === -3) s.walls = [];
    else if (by === -4) s.rings = [];
    else if (by === -1) s.beams = [];
    else if (by === -2) s.sigils = s.sigils.filter((g) => Math.hypot(g.x - s.hero.x, g.y - s.hero.y) > g.r + 12);
    step(s, input, sim.params, sim.options);
    if (guard >= 5 && !s.alive) {
      s.alive = true; // the killer appeared inside the step: keep it, revive
      s.deathTick = -1;
    }
  }
}
