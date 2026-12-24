// The LIGHT_V2 layer (render only, live since 0.11.0): its switch, its geometry and falloff, and what each setting does. The numbers
// tools/check_readability.py measures with are pinned here: RECORD_LIGHT=1 npx vitest run tests/light_v2.test.ts
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FEATURES } from '../src/data/features';
import { FollowCam } from '../src/render/camera';
import { bake, bakeBeam, bakePool, beam, edge, LIGHT, LIGHT_DIR, LIGHT_RULES, LIGHT_V2, lightModes, over, pool, shaftsAt, sheenAt, sway, type LightElement } from '../src/render/lightV2';
import { portraitLayout } from '../src/render/portraitLayout';
import { portraitGameSize } from '../src/web/screen';
import { parseDevPreview } from '../src/web/devPreview';
import { SHELL } from '../src/data/shell';

const parse = (query: string) => parseDevPreview(new URLSearchParams(query));
const range = (a: number, b: number, step: number): number[] => Array.from({ length: Math.floor((b - a) / step + 1e-9) + 1 }, (_, i) => a + i * step);

describe('LIGHT_V2 switch', () => {
  it('is on in production', () => expect(LIGHT_V2).toBe(true));

  it('the dev parameter works alone, with the effects and with flags, and only with the values 1 (on) and 0 (off)', () => {
    expect(parse('light=0')).toEqual({ features: FEATURES, flags: [], light: false });
    expect(parse('light=0&fx=0')).toEqual({ features: FEATURES, flags: [], light: false, fx: false });
    expect(parse('light=1')).toEqual({ features: FEATURES, flags: [], light: true }); // the production rules
    expect(parse('light=1&fx=2')).toEqual({ features: FEATURES, flags: [], light: true, fx: true });
    expect(parse('flags=bosses&boss=toller&light=1')).toMatchObject({ flags: ['bosses'], firstBoss: 'toller', light: true });
    for (const q of ['light=', 'light=2', 'light=true']) expect(parse(q)).toBeNull();
    expect(parse('fx=2')).not.toHaveProperty('light');
  });
});

describe('falloff', () => {
  it('a pool is 1 in the middle, 0 at its rim and beyond, never rises outwards and has no visible rim', () => {
    expect([pool(0), pool(1), pool(3)]).toEqual([1, 0, 0]);
    const v = range(0, 1.2, 0.01).map(pool);
    for (let i = 1; i < v.length; i++) expect(v[i]!).toBeLessThanOrEqual(v[i - 1]!);
    expect(pool(0.98)).toBeLessThan(0.002); // flat at the rim
  });

  it('a beam is 0 on and outside all four sides and never above 1; its core is bright, its sides soft', () => {
    for (const q of range(-1.2, 1.2, 0.1)) for (const [u, v] of [[-1, q], [1, q], [q, 0], [q, 1], [q, -0.1], [q, 1.1]] as const) expect(beam(u, v)).toBe(0);
    for (const u of range(-1, 1, 0.05)) for (const v of range(0, 1, 0.05)) expect(beam(u, v)).toBeGreaterThanOrEqual(0), expect(beam(u, v)).toBeLessThanOrEqual(1);
    expect(edge(0.3)).toBe(1);
    expect(edge(0.98)).toBeLessThan(0.01);
  });

  it('lights over each other never add up past the light colour', () => {
    expect(over(1, 1)).toBe(1);
    for (let x = 0; x < 480; x += 7) for (let y = 0; y < 270; y += 7) for (const s of [-LIGHT.sway, 0, LIGHT.sway]) {
      const a = shaftsAt(x, y, s);
      expect(a).toBeGreaterThanOrEqual(0);
      expect(a).toBeLessThanOrEqual(Math.max(...LIGHT.beams.map((b) => b.k)) + 0.02); // (the beams do not cross)
    }
  });

  it('the baked textures hold the light colour everywhere and the falloff in the alpha', () => {
    const p = bakePool(16, LIGHT.warm);
    expect(p.length).toBe(16 * 16 * 4);
    for (let i = 0; i < p.length; i += 4) expect([...p.subarray(i, i + 3)]).toEqual([...LIGHT.warm]);
    expect(p[3]).toBe(0);
    expect(p[(8 * 16 + 8) * 4 + 3]!).toBeGreaterThan(240);
    const b = bakeBeam(64, 256);
    for (let x = 0; x < 64; x++) for (const y of [0, 255]) expect(b[(y * 64 + x) * 4 + 3]!).toBeLessThanOrEqual(1);
    for (let y = 0; y < 256; y++) for (const x of [0, 63]) expect(b[(y * 64 + x) * 4 + 3]!).toBeLessThanOrEqual(1);
    expect(bake(1, 1, [1, 2, 3], () => 0.5)).toEqual(new Uint8ClampedArray([1, 2, 3, 128]));
  });
});

describe('geometry and colour', () => {
  it('all beams fall from the upper left to the lower right at one angle, and barely sway', () => {
    expect(LIGHT.beams.length).toBeGreaterThanOrEqual(2);
    expect(LIGHT.beams.length).toBeLessThanOrEqual(4);
    expect([LIGHT_DIR.x, LIGHT_DIR.y].every((v) => v > 0.2)).toBe(true);
    expect(Math.hypot(LIGHT_DIR.x, LIGHT_DIR.y)).toBeCloseTo(1, 12);
    for (const i of LIGHT.beams.keys())
      for (let t = 0; t < 20000; t += 50) {
        expect(Math.abs(sway(i, t))).toBeLessThanOrEqual(LIGHT.sway);
        expect(Math.abs(sway(i, t + 1) - sway(i, t))).toBeLessThan(0.02); // px per tick
      }
  });

  it('the light is neutral: cool grey moonlight and warm amber, never violet, red or teal', () => {
    for (const [r, g, b] of [LIGHT.moon, LIGHT.shaft]) {
      expect(r < g && g < b).toBe(true); // blue-grey: green above red (violet has it below), not far from blue (teal)
      expect(b / r).toBeLessThan(1.9);
    }
    const [r, g, b] = LIGHT.warm;
    expect(g / r).toBeGreaterThan(0.5); // amber, not red
    expect(g).toBeGreaterThan(2 * b);
  });

  it('the hero has a small pool that brightens only a little', () => {
    expect(LIGHT.hero.r).toBeGreaterThanOrEqual(20);
    expect(LIGHT.hero.r).toBeLessThanOrEqual(30);
    expect(LIGHT.hero.parry).toBeLessThanOrEqual(0.15);
  });
});

describe('settings', () => {
  const ALL = Object.keys(LIGHT_RULES) as LightElement[];
  it('low effects turn everything off, reduced flashes and reduced motion leave nothing moving', () => {
    for (let bits = 0; bits < 8; bits++) {
      const c = { low: !!(bits & 1), flashes: !!(bits & 2), motion: !!(bits & 4) };
      const m = lightModes(c);
      expect(lightModes({ ...c })).toBe(m); // shared: no allocation per frame
      for (const k of ALL) {
        if (c.low) expect(m[k]).toBe('off');
        else if (c.flashes || c.motion) expect(m[k]).toBe(k === 'motes' ? 'off' : 'still');
        else expect(m[k]).toBe('full');
      }
    }
  });
});

it('in the portrait camera the light sticks to the floor: one transform for both, on whole device pixels', () => {
  // The layer has no transform of its own: it lies in the world and the follow camera draws it like the ground. What is
  // left to check is that a 2 px-soft light needs no more than the camera's own zoom: the crisp steps of the floor.
  for (const [vw, vh, dpr] of [[390, 844, 3], [412, 915, 2.625], [360, 800, 3], [375, 667, 2]] as const) {
    const { w, h, k } = portraitGameSize(vw, vh, dpr);
    const L = portraitLayout(w, h, k, dpr, false, 1, SHELL);
    const cam = new FollowCam({ viewW: L.view.w / L.zoom, viewH: L.view.h / L.zoom, worldW: 480, worldH: 270, deadZone: 8, lead: 12, follow: 5, followReduced: 20 });
    expect(Math.abs(L.zoom * k - Math.round(L.zoom * k))).toBeLessThan(1e-9);
    for (const [hx, hy] of [[48, 27], [432, 243], [240, 135]] as const) {
      cam.reset(hx, hy);
      const r = cam.rect();
      // the window never leaves the world the sheen covers (no edge of the layer can show)
      expect(r.x0).toBeGreaterThanOrEqual(0);
      expect(r.x1).toBeLessThanOrEqual(480);
      // the hero's whole pool fits the window
      expect(L.view.w / L.zoom).toBeGreaterThan(2 * LIGHT.hero.r);
      // some beam or its glow is in every window
      let most = 0;
      for (let x = r.x0; x < r.x1; x += 6) for (let y = Math.max(27, r.y0); y < Math.min(243, r.y1); y += 6) most = Math.max(most, shaftsAt(x, y));
      expect(most, `${vw} at ${hx},${hy}`).toBeGreaterThan(0.1);
    }
  }
});

it('the samples the readability tool checks its own formula with are current', () => {
  const file = join(__dirname, 'fixtures', 'light_v2_samples.json');
  const r = (v: number): number => Math.round(v * 1e6) / 1e6;
  const now: number[][] = [];
  for (let y = 9; y < 270; y += 27) for (let x = 11; x < 480; x += 31) now.push([x, y, r(sheenAt(x, y)), r(shaftsAt(x, y))]);
  if (process.env.RECORD_LIGHT === '1') writeFileSync(file, `${JSON.stringify(now)}\n`);
  expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual(now);
});
