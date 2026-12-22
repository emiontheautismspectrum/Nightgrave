/**
 * How crowded the edge markers of a phone in portrait are: the raw list (the old look) against the clusters of
 * src/render/markerView.ts (the effects look), on every tick of skilled-bot runs on Hard, both heroes. The bot is
 * immortal (tools/bot/immortal.ts), so the late waves and whole boss fights are seen to their end.
 * Run: npx vite-node tools/bot/marker_report.ts [seeds=100] [phone="iPhone 14"] [check]   (one process per scene)
 *
 * Scenes: waves 6+ (the production rules, and with every dark block), 30 s each; the first fight against each boss with
 * the dark blocks on: every third seed as it is, the others with one attack forced (firstBoss, forceAttack).
 * Per scene, before / after: markers per tick (mean / p95 / max), the share of ticks with more than 3 on one edge, and
 * blinks (a marker on the screen for less than 10 ticks) per minute; then the price: which share of the raw markers is shown by
 * a neighbour, how far it is (mean / p95 px) and the broken promises (`hidden` of tests/marker_tools.ts).
 * `check` exits with 1 when the targets of stage U5b are missed over all ticks: p95 <= 5, at most 5% of the ticks with
 * more than 3 on an edge, no broken promise. NG_MARKERS='{"reach":32}' overrides the rules (tuning only).
 */
import { execFile } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { promisify } from 'node:util';
import { withFeatures } from '../../src/data/features';
import type { ViewRect } from '../../src/render/camera';
import type { EdgeMarker } from '../../src/render/edgeMarkers';
import { clusterMarkers, edgeOf, MARKER_RULES, MarkerMemory, type MarkerRules } from '../../src/render/markerView';
import type { BossKind } from '../../src/sim/state';
import { BOSS_ATTACKS } from '../../src/web/devPreview';
import { alongEdge, hidden, markerTicks, PHONES, type MarkerRun } from '../../tests/marker_tools';

const ARGS = process.argv.slice(2).filter((a) => a !== 'check');
const N = Number(ARGS[0] ?? 100);
const PHONE = ARGS[1] ?? 'iPhone 14';
if (!PHONES[PHONE]) throw new Error(`phones: ${Object.keys(PHONES).join(', ')}`);
const RULES: MarkerRules = { ...MARKER_RULES, ...(JSON.parse(process.env.NG_MARKERS ?? '{}') as Partial<MarkerRules>) };
const DARK = withFeatures('bosses', 'bossOrder', 'bossMotion', 'bossMoves', 'knot', 'briar', 'patternPack');
const BLINK = 10;

type Scene = (seed: number) => Partial<MarkerRun>;
const fight = (kind: BossKind): Scene => (seed) => {
  const list = BOSS_ATTACKS[kind];
  const pattern = list[Math.floor(seed / 3) % list.length]!;
  return { startWave: 3, ticks: 60 * 60, oneFight: true, features: DARK, firstBoss: kind, ...(seed % 3 ? { forceAttack: { boss: kind, pattern } } : {}) };
};
const SCENES: Record<string, Scene> = {
  'waves 6+ (today)': () => ({ startWave: 6, ticks: 1800 }),
  'waves 6+ (dark blocks)': () => ({ startWave: 6, ticks: 1800, features: DARK }),
  'boss eye': fight('eye'), 'boss lich': fight('lich'), 'boss thorn': fight('thorn'), 'boss toller': fight('toller'),
};

/** Histograms (plain JSON: the scenes run in their own processes). */
interface Side { hist: number[]; crowded: number; blinks: number }
interface Result { ticks: number; sides: [Side, Side]; off: number[]; broken: number }
const empty = (): Result => ({ ticks: 0, sides: [{ hist: [], crowded: 0, blinks: 0 }, { hist: [], crowded: 0, blinks: 0 }], off: [], broken: 0 });
/** A place on the edge where the eye sees one marker. */
interface Spot { m: EdgeMarker; born: number }
const bump = (h: number[], i: number, n = 1): void => void (h[i] = (h[i] ?? 0) + n);
const sum = (h: number[]): number => h.reduce((a, n) => a + (n ?? 0), 0);
const mean = (h: number[]): number => h.reduce((a, n, i) => a + (n ?? 0) * i, 0) / Math.max(1, sum(h));
function p95(h: number[]): number {
  let acc = 0;
  return h.findIndex((n) => (acc += n ?? 0) >= 0.95 * sum(h));
}

function play(scene: Scene): Result {
  const out = empty();
  const see = (side: Side, list: readonly EdgeMarker[], rect: ViewRect, spots: Spot[], tick: number): Spot[] => {
    const per: Record<string, number> = {};
    for (const m of list) per[edgeOf(m, rect)] = (per[edgeOf(m, rect)] ?? 0) + 1;
    bump(side.hist, list.length);
    if (Object.values(per).some((n) => n > 3)) side.crowded++;
    // a spot goes on under the same key, or as another marker of its colour that takes its place
    const left = new Set(spots);
    const next = list.map((m) => ({ m, was: spots.find((s) => s.m.key === m.key && s.m.color === m.color) }));
    for (const n of next) if (n.was) left.delete(n.was);
    for (const n of next)
      if (!n.was) {
        n.was = [...left].find((s) => s.m.color === n.m.color && Math.hypot(s.m.x - n.m.x, s.m.y - n.m.y) <= RULES.merge);
        if (n.was) left.delete(n.was);
      }
    for (const s of left) if (tick - s.born < BLINK) side.blinks++;
    return next.map((n) => ({ m: n.m, born: n.was?.born ?? tick }));
  };
  for (let seed = 1; seed <= N; seed++)
    for (const hero of ['knight', 'wisp'] as const) {
      const memory = new MarkerMemory();
      let spots: [Spot[], Spot[]] = [[], []];
      for (const t of markerTicks({ seed, hero, phone: PHONE, immortal: true, ticks: 0, ...scene(seed) })) {
        const drawn = clusterMarkers(t.raw, t.rect, RULES, { hero: t.hero, tick: t.tick, memory });
        out.ticks++;
        spots = [see(out.sides[0], t.raw, t.rect, spots[0], t.tick), see(out.sides[1], drawn, t.rect, spots[1], t.tick)];
        out.broken += hidden(t.raw, drawn, t.rect, RULES.reach).length;
        for (const m of t.raw) {
          const near = Math.min(...drawn.filter((d) => d.color === m.color && d.size >= m.size).map((d) => (d.key === m.key ? 0 : alongEdge(m, d, t.rect))));
          bump(out.off, drawn.some((d) => d.key === m.key) ? 0 : 1 + Math.round(near)); // 0 = drawn itself
        }
      }
    }
  return out;
}

function add(a: Result, b: Result): void {
  a.ticks += b.ticks;
  a.broken += b.broken;
  b.off.forEach((n, i) => bump(a.off, i, n ?? 0));
  b.sides.forEach((s, k) => {
    s.hist.forEach((n, i) => bump(a.sides[k]!.hist, i, n ?? 0));
    a.sides[k]!.crowded += s.crowded;
    a.sides[k]!.blinks += s.blinks;
  });
}

function row(name: string, r: Result): string {
  const side = (s: Side): string => `${mean(s.hist).toFixed(2)} / ${p95(s.hist)} / ${s.hist.length - 1} | ${((100 * s.crowded) / r.ticks).toFixed(1)}% | ${((3600 * s.blinks) / r.ticks).toFixed(1)}`;
  const shared = r.off.slice(1);
  return `| ${name} | ${r.ticks} | ${side(r.sides[0])} | ${side(r.sides[1])} | ${((100 * sum(shared)) / Math.max(1, sum(r.off))).toFixed(0)}%, ${mean(shared).toFixed(0)} / ${p95(shared)} px |`;
}

const one = process.env.NG_SCENE;
if (one) console.log(JSON.stringify(play(SCENES[one]!)));
else {
  console.log(`edge markers: ${PHONE}, hard, ${N} seeds x 2 heroes per scene, rules ${JSON.stringify(RULES)}`);
  console.log('| scene | ticks | BEFORE mean / p95 / max | > 3 on an edge | blinks/min | AFTER mean / p95 / max | > 3 on an edge | blinks/min | shown by a neighbour |\n|---|---|---|---|---|---|---|---|---|');
  const names = Object.keys(SCENES);
  const results: Record<string, Result> = {};
  const queue = [...names];
  const run = promisify(execFile);
  await Promise.all(Array.from({ length: Math.min(names.length, availableParallelism()) }, async () => {
    for (let name = queue.shift(); name; name = queue.shift()) {
      const { stdout } = await run('npx', ['vite-node', process.argv[1]!.endsWith('.ts') ? process.argv[1]! : 'tools/bot/marker_report.ts', String(N), PHONE], { env: { ...process.env, NG_SCENE: name }, maxBuffer: 1 << 24 });
      results[name] = JSON.parse(stdout.trim().split('\n').pop()!) as Result;
    }
  }));
  const all = empty();
  for (const name of names) {
    add(all, results[name]!);
    console.log(row(name, results[name]!));
  }
  console.log(row('ALL', all));
  const s = all.sides[1];
  const ok = p95(s.hist) <= 5 && s.crowded <= 0.05 * all.ticks && all.broken === 0;
  console.log(`broken promises: ${all.broken}; ${ok ? 'targets met' : 'TARGETS MISSED'}`);
  if (process.argv.includes('check') && !ok) process.exit(1);
}
