/**
 * Boss report: every boss at its FIRST encounter (wave 3, the dev option firstBoss), the skilled bot, every hero of the
 * build, under the production rules (or those of NG_FLAGS, tools/bot/variant.ts `rulesOf`).
 * Run: npx vite-node tools/bot/bosses_report.ts [seeds=50] [difficulty=hard] [bosses=eye,lich,thorn,toller]
 *
 * Targets (Hard, 50 seeds; docs/ROADMAP_V2.md package B, stages B3 and B5):
 * - the IMMORTAL skilled bot (on a death the killer is removed and the death counted, method [H]) dies 0.3-0.7 times
 *   per fight with a new boss (today's bosses: 0.2-0.6);
 * - heroes within +-15% per boss (deaths per fight, and the share of fights the mortal bot survives);
 * - fights last 22-32 s (intro to defeat, immortal bot);
 * - entity caps per fight: Toller toll orbs alive (one toll <= 30), knell rings alive <= 1, blooms <= 3, walls <= 1;
 * - Easy: every hero beats each new boss in >= 8 of 10 fights (judged on 50 seeds: 10 of them jump), and so do the two
 *   simple bots of tests/bossbots.test.ts (`simple`: dodge-only / with the parry; the same seeds and the same budget).
 */
import { heroIds, type HeroId } from '../../src/data/heroes';
import type { Difficulty } from '../../src/data/tuning';
import { Sim } from '../../src/sim/sim';
import type { BossKind, SimState } from '../../src/sim/state';
import { botInput } from '../../tests/bot';
import { SkilledBot } from '../../tests/skilled';
import { immortalStep } from './immortal';
import { heroOverrides, merge, rulesOf } from './variant';

const N = Number(process.argv[2] ?? 50);
const D = (process.argv[3] ?? 'hard') as Difficulty;
const KINDS = (process.argv[4] ?? 'eye,lich,thorn,toller').split(',') as BossKind[];
/** NG_FLAGS and NG_HEROES as in balance.ts. */
const BASE = heroOverrides(rulesOf(process.env.NG_FLAGS), process.env.NG_HEROES);
/** Row overrides for tuning (tools only): NG_ROWS='{"toller":{"toll":{"count":8}}}' deep-merges into the rows, NG_MOVES='{"toller":{"peal":{"weight":1}}}' into the FEATURES.bossMoves rows. */
const F0 = (process.env.NG_ROWS ? { ...BASE, bosses: merge(BASE.bosses, JSON.parse(process.env.NG_ROWS)) } : BASE) as typeof BASE;
const F = (process.env.NG_MOVES ? { ...F0, bossMoves: merge(F0.bossMoves, JSON.parse(process.env.NG_MOVES)) } : F0) as typeof BASE;
const HEROES = heroIds(F);

interface Caps { toll: number; knell: number; blooms: number; walls: number; rings: number; chains: number; soul: number; hands: number; handBlades: number }
interface Fight { deaths: number; secs: number; causes: Record<string, number>; caps: Caps; picks: Record<string, number>; binds: number; bindDeaths: number }

/** The cause of a death: the boss attack (by its serial) or the threat kind. */
function cause(by: number, s: SimState, patterns: Map<number, string>): string {
  if (by === -4) return patterns.get(s.rings?.[0]?.serial ?? -1) ?? 'ring';
  if (by === -3) return 'hedge';
  if (by === -2) return 'sigil';
  if (by === -1) return patterns.get(s.beams[0]?.serial ?? -1) ?? 'beam';
  const pr = s.projectiles.find((p) => p.id === by);
  return pr ? (pr.boss ? (patterns.get(pr.boss) ?? `boss ${pr.kind}`) : pr.kind) : 'new';
}

/** One fight with the immortal skilled bot: deaths, length, causes, the largest entity counts seen. */
function immortal(kind: BossKind, hero: HeroId, seed: number): Fight {
  const sim = new Sim(seed * 7919, D, { hero, features: F, startWave: 3, firstBoss: kind });
  const bot = new SkilledBot(seed);
  const s = sim.state;
  const out: Fight = { deaths: 0, secs: 0, causes: {}, caps: { toll: 0, knell: 0, blooms: 0, walls: 0, rings: 0, chains: 0, soul: 0, hands: 0, handBlades: 0 }, picks: {}, binds: 0, bindDeaths: 0 };
  let bound = false;
  let bindDied = false;
  let start = -1;
  const patterns = new Map<number, string>();
  while (s.bossesDefeated === 0 && s.tick < 60 * 120) {
    immortalStep(sim, bot.input(sim), (by, before) => {
      if (!before.boss) return;
      out.deaths++;
      const c = cause(by, before, patterns);
      out.causes[c] = (out.causes[c] ?? 0) + 1;
      if (before.chain?.bound) bindDied = true;
    });
    if (s.events.some((e) => e.type === 'boss_intro')) start = s.tick - 1;
    for (const e of s.events) {
      if (e.type === 'boss_attack' && s.boss) {
        patterns.set(s.boss.serial, e.pattern);
        out.picks[e.pattern] = (out.picks[e.pattern] ?? 0) + 1;
      }
      if (e.type === 'chain_bind') {
        out.binds++;
        bound = true;
        bindDied = false;
      }
    }
    if (bound && !s.chain?.bound) {
      bound = false;
      if (bindDied) out.bindDeaths++;
    }
    const b = s.boss;
    if (b) {
      const toll = s.projectiles.filter((p) => p.boss > 0 && p.kind === 'orb_small' && kind === 'toller');
      const perSerial = new Map<number, number>();
      for (const p of toll) perSerial.set(p.boss, (perSerial.get(p.boss) ?? 0) + 1);
      out.caps.toll = Math.max(out.caps.toll, ...perSerial.values(), 0);
      out.caps.knell = Math.max(out.caps.knell, new Set(s.projectiles.filter((p) => p.boss > 0 && p.kind === 'blade' && kind === 'toller').map((p) => p.boss)).size);
      const lit = (b.attack?.pattern === 'bloom' && s.tick >= b.attack.windStart ? b.attack.points.length : 0) + (b.pending ?? []).filter((e) => e.op === 'bloom').length;
      out.caps.blooms = Math.max(out.caps.blooms, lit);
      out.caps.walls = Math.max(out.caps.walls, s.walls?.length ?? 0);
      out.caps.rings = Math.max(out.caps.rings, s.rings?.length ?? 0);
      out.caps.chains = Math.max(out.caps.chains, s.chain ? 1 : 0);
      if (kind === 'lich') {
        const orbs = new Map<number, number>();
        for (const pr of s.projectiles) if (pr.boss > 0 && pr.kind === 'orb_small' && patterns.get(pr.boss) === 'soulfire') orbs.set(pr.boss, (orbs.get(pr.boss) ?? 0) + 1);
        out.caps.soul = Math.max(out.caps.soul, ...orbs.values(), 0);
        const hands = (b.attack?.pattern === 'grasp' && s.tick >= b.attack.windStart ? b.attack.points.length : 0) + (b.pending ?? []).filter((e) => e.op === 'grasp').length;
        out.caps.hands = Math.max(out.caps.hands, hands);
        const blades = new Map<number, number>();
        for (const pr of s.projectiles) if (pr.boss > 0 && pr.kind === 'blade' && patterns.get(pr.boss) === 'grasp') blades.set(pr.boss, (blades.get(pr.boss) ?? 0) + 1);
        out.caps.handBlades = Math.max(out.caps.handBlades, ...blades.values(), 0);
      }
    }
  }
  out.secs = (s.tick - start) / 60;
  return out;
}

/** The mortal skilled bot: did it survive the fight? */
function survives(kind: BossKind, hero: HeroId, seed: number): boolean {
  const sim = new Sim(seed * 7919, D, { hero, features: F, startWave: 3, firstBoss: kind });
  const bot = new SkilledBot(seed);
  while (sim.state.alive && sim.state.bossesDefeated === 0 && sim.state.tick < 60 * 120) sim.step(bot.input(sim));
  return sim.state.bossesDefeated === 1;
}

/** A simple bot of tests/bossbots.test.ts (its seeds, its 90 s): did it beat the boss? */
function simple(kind: BossKind, hero: HeroId, seed: number, parry: boolean): boolean {
  const sim = new Sim(seed, D, { hero, features: F, startWave: 3, firstBoss: kind });
  while (sim.state.alive && sim.state.bossesDefeated === 0 && sim.state.tick < 60 * 90) sim.step(botInput(sim, { parry }));
  return sim.state.bossesDefeated === 1;
}

const median = (a: number[]): number => {
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? (s[m] ?? 0) : ((s[m - 1] ?? 0) + (s[m] ?? 0)) / 2;
};
/** How far the lowest value is below the highest, in %. */
const apart = (v: number[]): string => (((Math.max(...v) - Math.min(...v)) / Math.max(...v, 1e-9)) * 100).toFixed(0);
const sum = (v: number[]): number => v.reduce((a, b) => a + b, 0);

console.log(`boss report: ${D}, ${N} seeds per hero, first encounter, flags ${process.env.NG_FLAGS || 'production'}`);
for (const kind of KINDS) {
  const per: Record<string, { dpf: number; win: number; simple: readonly [number, number]; secs: number[]; causes: Record<string, number>; caps: Fight['caps']; picks: Record<string, number>; binds: number; bindDeaths: number }> = {};
  for (const hero of HEROES) {
    const fights: Fight[] = [];
    let win = 0;
    for (let seed = 1; seed <= N; seed++) {
      fights.push(immortal(kind, hero, seed));
      if (survives(kind, hero, seed)) win++;
    }
    const causes: Record<string, number> = {};
    const picks: Record<string, number> = {};
    const caps: Caps = { toll: 0, knell: 0, blooms: 0, walls: 0, rings: 0, chains: 0, soul: 0, hands: 0, handBlades: 0 };
    for (const f of fights) {
      for (const [k, v] of Object.entries(f.causes)) causes[k] = (causes[k] ?? 0) + v;
      for (const [k, v] of Object.entries(f.picks)) picks[k] = (picks[k] ?? 0) + v;
      for (const k of Object.keys(caps) as (keyof Caps)[]) caps[k] = Math.max(caps[k], f.caps[k]);
    }
    const won = (parry: boolean): number => Array.from({ length: N }, (_, i) => simple(kind, hero, i + 1, parry)).filter(Boolean).length / N;
    const binds = fights.reduce((a, f) => a + f.binds, 0);
    const bindDeaths = fights.reduce((a, f) => a + f.bindDeaths, 0);
    per[hero] = { dpf: fights.reduce((a, f) => a + f.deaths, 0) / N, win: win / N, simple: [won(false), won(true)], secs: fights.map((f) => f.secs), causes, caps, picks, binds, bindDeaths };
  }
  const rows = HEROES.map((h) => per[h]!);
  const each = (f: (r: (typeof rows)[number]) => string): string => HEROES.map((h, i) => `${h} ${f(rows[i]!)}`).join(' ');
  const all = rows.flatMap((r) => r.secs);
  console.log(`${kind.padEnd(6)} deaths/fight ${each((r) => r.dpf.toFixed(2))} (mean ${(sum(rows.map((r) => r.dpf)) / rows.length).toFixed(2)}, heroes ${apart(rows.map((r) => r.dpf))}% apart)` +
    ` | mortal wins ${each((r) => `${(r.win * 100).toFixed(0)}%`)} (${apart(rows.map((r) => r.win))}% apart)` +
    ` | simple bots win (dodge-only / parry) ${each((r) => r.simple.map((w) => `${(w * 100).toFixed(0)}%`).join(' / '))}` +
    ` | fight s median ${median(all).toFixed(1)} min ${Math.min(...all).toFixed(1)} max ${Math.max(...all).toFixed(1)}`);
  console.log(`       causes ${each((r) => JSON.stringify(r.causes))} | caps ${rows.map((r) => JSON.stringify(r.caps)).join(' ')}`);
  const deaths: Record<string, number> = {};
  for (const r of rows) for (const [c, v] of Object.entries(r.causes)) deaths[c] = (deaths[c] ?? 0) + v;
  const total = sum(Object.values(deaths)) || 1;
  const shares = Object.entries(deaths).map(([c, v]) => `${c} ${((v / total) * 100).toFixed(0)}%`).join(', ');
  const binds = sum(rows.map((r) => r.binds));
  console.log(`       death shares ${shares} | picks ${JSON.stringify(rows[0]!.picks)} | binds ${binds}, survived ${binds ? (((binds - sum(rows.map((r) => r.bindDeaths))) / binds) * 100).toFixed(0) : '-'}%`);
}
