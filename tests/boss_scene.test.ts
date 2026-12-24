// The pure half of the boss scene (src/render/bossScene.ts): phases from sim state, the lamps' order, the signatures.
import { describe, expect, it } from 'vitest';
import { HOLLOWS, RUNES } from '../src/data/arena';
import { ARENA_PROPS } from '../src/render/assets';
import * as B from '../src/render/bossScene';
import { createState } from '../src/sim/sim';
import { lichSpots } from '../src/sim/boss';
import { makeParams, ticks } from '../src/sim/params';
import type { Boss, BossKind, SimState } from '../src/sim/state';

const P = makeParams('hard', 'knight');
const INTRO = ticks(P.bosses.introSeconds);
const BREAK = ticks(P.bosses.breakSeconds);
const KINDS: BossKind[] = ['eye', 'lich', 'thorn', 'toller'];

/** A sim state by hand: only the fields the scene may read. */
function world(kind: BossKind = 'eye', at = 100) {
  const st = createState(1, 'hard', 'knight') as SimState;
  st.tick = at - 1;
  const arrive = (k: BossKind = kind): void => {
    st.boss = { kind: k, start: st.tick, introEnd: st.tick + INTRO, deathTick: -1, segments: 12, remaining: 12, x: 240, y: 62 } as unknown as Boss;
  };
  const die = (): void => {
    st.boss!.deathTick = st.tick;
    st.breakUntil = st.tick + BREAK;
  };
  const scene = new B.BossScene(4);
  const run = (n: number, still = false, each?: () => void): void => {
    for (let i = 0; i < n; i++) {
      if (st.alive) st.tick++;
      if (st.boss && st.boss.deathTick >= 0 && st.tick - st.boss.deathTick >= 60) st.boss = null;
      if (st.breakUntil >= 0 && st.tick >= st.breakUntil) st.breakUntil = -1;
      scene.step(st, P, still);
      each?.();
    }
  };
  return { st, scene, run, arrive, die };
}
const at = (st: SimState) => {
  const o = { phase: 'none' as B.ScenePhase, k: 0 };
  B.scenePhase(st, P, o);
  return o;
};
const lamps = (s: B.BossScene): number[] => [...s.lamps].slice(0, s.lampCount);

describe('the phases are a function of sim state', () => {
  it('none -> dread -> fight -> relief -> none, at the exact ticks', () => {
    const { st, arrive, die } = world();
    expect(at(st)).toEqual({ phase: 'none', k: 0 });
    arrive();
    expect(at(st)).toEqual({ phase: 'dread', k: 0 });
    const b = st.boss!;
    st.tick = b.introEnd - 1;
    expect(at(st).phase).toBe('dread');
    expect(at(st).k).toBeCloseTo(1 - 1 / INTRO, 5);
    st.tick = b.introEnd;
    expect(at(st)).toEqual({ phase: 'fight', k: 0 });
    b.remaining = 3;
    expect(at(st).k).toBeCloseTo(0.75, 5);
    die();
    expect(at(st)).toEqual({ phase: 'relief', k: 0 });
    st.boss = null; // the body is gone after deathSeconds: the relief goes on to the end of the break
    st.tick = st.breakUntil - 1;
    expect(at(st).phase).toBe('relief');
    expect(at(st).k).toBeGreaterThan(0.98);
    st.tick++;
    expect(at(st)).toEqual({ phase: 'none', k: 0 });
  });

  it('a dead hero ends it in any phase, and a living boss beats an old break', () => {
    const { st, arrive, die } = world();
    arrive();
    st.breakUntil = st.tick + 50;
    expect(at(st).phase).toBe('dread');
    st.alive = false;
    expect(at(st).phase).toBe('none');
    st.alive = true;
    die();
    st.alive = false;
    expect(at(st).phase).toBe('none');
  });

  it('it reads no attack: a wind-up changes nothing', () => {
    const [a, b] = [world('toller'), world('toller')];
    for (const w of [a, b]) {
      w.arrive();
      w.run(INTRO + 60);
    }
    Object.assign(b.st.boss!, { attack: { pattern: 'beam', windStart: b.st.tick + 1, fire: b.st.tick + 40, points: [] } });
    a.run(30);
    b.run(30);
    expect(JSON.stringify(b.scene)).toBe(JSON.stringify(a.scene));
  });
});

describe('the lamps', () => {
  it('order: left to right, whatever the order of the list', () => {
    expect(B.lampOrder([{ x: 300, y: 1 }, { x: 58, y: 9 }, { x: 150, y: 5 }, { x: 150, y: 2 }])).toEqual([1, 3, 2, 0]);
  });

  it('they go out one after another in the dread, stay low in the fight and all return one after another', () => {
    const { scene, run, arrive, die } = world();
    arrive();
    let prev = lamps(scene);
    const outAt: number[] = [];
    run(INTRO, false, () => {
      const now = lamps(scene);
      now.forEach((v, i) => {
        expect(v).toBeLessThanOrEqual(prev[i]! + 1e-6);
        expect(prev[i]! - v, 'no sudden change').toBeLessThan(0.05);
        if (v < 0.5) outAt[i] ??= scene.age;
      });
      prev = now;
    });
    expect([...outAt].sort((a, b) => a - b)).toEqual(outAt);
    expect(new Set(outAt).size).toBe(4);
    for (const v of lamps(scene)) expect(v).toBeCloseTo(B.SCENE.lampLow, 2);
    run(600);
    for (const v of lamps(scene)) expect(v).toBeCloseTo(B.SCENE.lampLow, 2);
    die();
    const back: number[] = [];
    const flare = [0, 0, 0, 0];
    run(BREAK, false, () => {
      lamps(scene).forEach((v, i) => {
        if (v > 0.6) back[i] ??= scene.age;
        flare[i] = Math.max(flare[i]!, scene.flare(i));
      });
      expect([0, 1, 2, 3].filter((i) => scene.flare(i) > 0.3).length, 'one flare at a time').toBeLessThanOrEqual(1);
    });
    expect([...back].sort((a, b) => a - b)).toEqual(back);
    for (const f of flare) expect(f).toBeGreaterThan(0.8);
    run(1);
    expect(lamps(scene)).toEqual([1, 1, 1, 1]);
    expect(scene.active).toBe(false);
  });

  it('still: all together, an even slow fade', () => {
    const { scene, run, arrive } = world();
    arrive();
    let prev = 1;
    run(INTRO, true, () => {
      expect(new Set(lamps(scene)).size).toBe(1);
      expect(prev - scene.lamps[0]!).toBeLessThan(0.012);
      prev = scene.lamps[0]!;
    });
    expect(prev).toBeCloseTo(B.SCENE.lampLow, 2);
  });
});

describe('every way out leads back to nothing', () => {
  const quiet = (s: B.BossScene): void => {
    expect(s.active).toBe(false);
    expect(lamps(s)).toEqual([1, 1, 1, 1]);
    expect([...s.away]).toEqual([0, 0, 0, 0]);
    expect(s.echo).toBe(-1);
  };
  /** No level may jump, whatever happens. */
  const smooth = (s: B.BossScene) => {
    let prev = [...lamps(s), s.gloom, s.stir];
    return (): void => {
      const now = [...lamps(s), s.gloom, s.stir];
      now.forEach((v, i) => expect(Math.abs(v - prev[i]!), `level ${i} in ${s.phase} ${s.age}`).toBeLessThan(0.08));
      prev = now;
    };
  };

  for (const n of [1, 20, 70, INTRO - 1, INTRO])
    it(`the boss dies ${n} ticks into its intro`, () => {
      const { scene, run, arrive, die } = world('thorn');
      arrive();
      const check = smooth(scene);
      run(n, false, check);
      die();
      run(BREAK + 1, false, check);
      quiet(scene);
    });

  for (const n of [30, INTRO - 1, INTRO + 1, INTRO + 400])
    it(`the run ends ${n} ticks after the boss came: it fades out in ${B.SCENE.outTicks} ticks`, () => {
      const { st, scene, run, arrive } = world('lich');
      arrive();
      const check = smooth(scene);
      run(n, false, check);
      st.alive = false;
      run(B.SCENE.outTicks + 1, false, check);
      quiet(scene);
    });

  it('the run ends in the relief', () => {
    const { st, scene, run, arrive, die } = world();
    arrive();
    run(INTRO + 50);
    die();
    run(40);
    st.alive = false;
    run(B.SCENE.outTicks + 1, false, smooth(scene));
    quiet(scene);
  });

  it('two bosses in a row, the second in the middle of the relief', () => {
    const { st, scene, run, arrive, die } = world('eye');
    arrive();
    const check = smooth(scene);
    run(INTRO + 100, false, check);
    die();
    run(30, false, check);
    arrive('toller');
    st.breakUntil = -1;
    run(INTRO, false, check);
    expect([scene.kind, scene.phase]).toEqual(['toller', 'fight']);
    for (const v of lamps(scene)) expect(v).toBeCloseTo(B.SCENE.lampLow, 2);
    die();
    run(BREAK + 1, false, check);
    quiet(scene);
  });

  it('a reset ends it at once', () => {
    const { scene, run, arrive } = world();
    arrive();
    run(INTRO + 9);
    scene.reset();
    expect(scene.phase).toBe('none');
    quiet(scene);
  });
});

describe('the clearing', () => {
  it('the birds leave in the dread and are all home before the relief is over; they never cross the middle', () => {
    const { scene, run, arrive, die } = world();
    arrive();
    let flown = 0;
    const fly = (): void => {
      let n = 0;
      for (let i = 0; i < B.BIRDS.length; i++) {
        const u = scene.birdTrip(i);
        if (u < 0) continue;
        n++;
        const [x, y] = [B.birdX(i, u), B.birdY(i, u)];
        expect(x > 170 && x < 310 && y > 60, `bird ${i} at ${x},${y}`).toBe(false);
      }
      flown = Math.max(flown, n);
    };
    run(INTRO, false, fly);
    expect(flown).toBe(4);
    expect([...scene.away]).toEqual([1, 1, 1, 1]);
    run(300, false, () => expect([0, 1, 2, 3].map((i) => scene.birdTrip(i))).toEqual([-1, -1, -1, -1]));
    for (let i = 0; i < 4; i++) expect(B.birdX(i, 1) < 0 || B.birdX(i, 1) > 480 || B.birdY(i, 1) < 0, `bird ${i} is out of the picture`).toBe(true);
    die();
    run(BREAK - 1, false, fly);
    expect([...scene.away]).toEqual([0, 0, 0, 0]);
  });

  it('the crows of the gallows are the first two birds', () => {
    const crows = ARENA_PROPS.props.filter((p) => p.sprite === 'crow');
    expect(crows.map((p) => [p.x + p.w / 2, p.y + p.h / 2])).toEqual(B.BIRDS.slice(0, 2).map((b) => [b[0], b[1]]));
  });

  it('sway and mist hold at a lower, steady level in the fight', () => {
    const { scene, run, arrive } = world();
    arrive();
    let top = 0;
    run(INTRO, false, () => (top = Math.max(top, scene.stir)));
    expect(top).toBeGreaterThan(0.99);
    run(300, false, () => expect(scene.stir).toBeCloseTo(B.SCENE.hold, 2));
    run(300, false, () => expect(Math.abs(scene.sway(0))).toBeLessThanOrEqual(1));
  });
});

describe('the signatures', () => {
  it('everything that happens is over when the first wind-up may start', () => {
    for (const kind of KINDS) {
      const { scene, run, arrive } = world(kind);
      arrive();
      run(INTRO);
      expect(scene.phase).toBe('fight');
      const first = [B.VINES.map((_, i) => B.vineFrame(scene, i)), B.EYES.map((_, i) => B.eyeFrame(scene, i))];
      expect(first).toEqual([[3, 3, 3, 3], B.EYES.map(() => 2)]);
      run(400, false, () => {
        expect(scene.echo).toBe(-1);
        expect([B.VINES.map((_, i) => B.vineFrame(scene, i)), B.EYES.map((_, i) => B.eyeFrame(scene, i))]).toEqual(first);
        for (let i = 0; i < 4; i++) expect([B.rippleTrip(scene, i), B.wispTrip(scene, i)]).toEqual([-1, -1]);
      });
    }
  });

  it('one signature in the dread, one small echo at each phase change; at most four things move at once', () => {
    const { scene, run, arrive, die } = world('toller');
    arrive();
    const seen = { dread: 0, echo: 0, relief: 0 };
    const count = (): void => {
      const ripples = B.RIPPLES.filter((_, i) => B.rippleTrip(scene, i) >= 0).length;
      const wisps = B.WISPS.filter((_, i) => B.wispTrip(scene, i) >= 0).length;
      const eyes = B.EYES.filter((_, i) => [0, 1].includes(B.eyeFrame(scene, i))).length;
      expect(Math.max(ripples, wisps, eyes)).toBeLessThanOrEqual(4);
      if (scene.echo >= 0) expect(ripples).toBeLessThanOrEqual(2);
      const k = scene.phase === 'relief' ? 'relief' : scene.echo >= 0 ? 'echo' : 'dread';
      seen[k] = Math.max(seen[k], ripples);
    };
    run(INTRO, false, count);
    die();
    run(BREAK, false, count);
    expect(seen).toEqual({ dread: 4, echo: 2, relief: 2 });
  });

  it('the ripples are open lines that move sideways, away from the bell', () => {
    for (let i = 0; i < B.RIPPLES.length; i++) {
      for (let u = 0; u < 0.95; u += 0.05) expect(Math.abs(B.rippleX(i, u + 0.05))).toBeGreaterThan(Math.abs(B.rippleX(i, u)));
      expect(Math.abs(B.rippleX(i, 0)) - 23, 'a gap between the two sides').toBeGreaterThan(20);
    }
  });

  it('a bell stroke moves the fog once, away from the bell, and it comes back', () => {
    const { scene, run, arrive } = world('toller');
    arrive();
    run(INTRO + 100);
    scene.stroke();
    const seen: number[] = [];
    run(200, false, () => {
      seen.push(scene.push(340));
      expect(scene.push(140)).toBeCloseTo(-scene.push(340), 5);
    });
    const up = seen.map((v) => v > 0.01);
    expect(up.filter((v, i) => v && !up[i - 1]).length, 'one swell').toBe(1);
    expect(Math.max(...seen)).toBeCloseTo(B.SCENE.pushPx, 0);
    expect(seen.at(-1)).toBe(0);
  });

  it('a peal of strokes from a bell that moves never makes the fog jump', () => {
    const { scene, run, arrive, st } = world('toller');
    arrive();
    run(INTRO + 10);
    const at = [20, 100, 180, 236, 300, 380, 460];
    let was = at.map((x) => scene.push(x));
    let i = 0;
    run(900, false, () => {
      if (++i % 30 === 0) scene.stroke();
      if (i % 170 === 0) st.boss!.x = st.boss!.x > 240 ? 110 : 370; // he changes his place
      const now = at.map((x) => scene.push(x));
      now.forEach((v, n) => expect(Math.abs(v - was[n]!), `at ${at[n]}, tick ${i}`).toBeLessThan(1.6));
      was = now;
    });
  });

  it('the eyes keep clear of the hollows, of the ambient (violet) eyes and of the HUD icons', () => {
    for (const [x, y] of B.EYES) {
      expect(x < 48 - 5 || x > 432 + 5, `${x} is outside the arena`).toBe(true);
      expect(y > 24 && y < 246).toBe(true);
      expect(Math.hypot(x - 24, y - 228), 'the parry icon').toBeGreaterThan(20);
      for (const h of HOLLOWS) expect(Math.hypot(h.x - x, h.y - y), `hollow ${h.x},${h.y}`).toBeGreaterThan(20);
      for (const p of ARENA_PROPS.props) if (p.kind === 'eyes') expect(Math.abs(p.x + 4 - x) > 12 || Math.abs(p.y + 2 - y) > 6, `${x},${y} and ${p.x},${p.y}`).toBe(true);
    }
  });

  it('the vines lie on no rune stone and leave the middle free', () => {
    for (const [kind, x, y] of B.VINES) {
      const [w, h] = kind ? [24, 20] : [34, 19];
      for (const r of RUNES) expect(Math.abs(r.x - x) > w + 6 || Math.abs(r.y - y) > h + 6, `vine ${x},${y} rune ${r.x},${r.y}`).toBe(true);
      expect(x + w < 165 || x - w > 340 || y - h > 195).toBe(true);
    }
  });

  it("the Lich's mist and wisps stay inside the arena wherever he rises", () => {
    for (const [x0, y0] of lichSpots(P)) {
      const at = B.COLD_MIST.map(([dx, dy]) => [B.coldX(x0, dx), B.coldY(y0, dy)] as const);
      for (const [x, y] of at) expect(x >= 78 && x <= 402 && y >= 48 && y <= 222, `${x0},${y0}: ${x},${y}`).toBe(true);
      // two banks over each other would be too bright (tools/check_readability.py measures one)
      for (const [i, a] of at.entries()) for (const b of at.slice(i + 1)) expect(Math.abs(a[0] - b[0]) >= 100 || Math.abs(a[1] - b[1]) >= 18, `${x0},${y0}`).toBe(true);
      for (const [x, y] of at) {
        for (const [i, [mx, my]] of B.EDGE_MIST.entries()) if (!B.MIST_OF_LICH.includes(i)) expect(Math.abs(mx - x) >= 100 || Math.abs(my - y) >= 17, `${x0},${y0}: ${x},${y} over the mist at ${mx},${my}`).toBe(true);
        for (const row of [40, 228]) expect(Math.abs(row - y), 'the two denser rows of fog').toBeGreaterThanOrEqual(16);
      }
      for (const [dx, dy] of B.WISPS) expect(B.coldY(y0, dy) + 8 - B.WISP_RISE > 27).toBe(true);
    }
    expect(B.WISP_PALE).toBe(2); // two pale wisps, two motes of the King's own flame
  });
});
