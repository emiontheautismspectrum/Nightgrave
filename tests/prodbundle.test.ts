import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'vite';
import { describe, expect, it } from 'vitest';

/** The production bundle must not contain the smoke-test state snapshot nor honour dev URL parameters. */
describe('production bundle', () => {
  it('has no __ngDebug and no dev URL parameters', async () => {
    const out = mkdtempSync(join(tmpdir(), 'ng-prod-'));
    const env = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production'; // vitest runs with NODE_ENV=test, which would make this a dev build
    try {
      delete process.env.VITE_SMOKE;
      await build({ logLevel: 'silent', mode: 'production', build: { outDir: out, emptyOutDir: true } });
      const js = readdirSync(join(out, 'assets')).filter((f) => f.endsWith('.js')).map((f) => readFileSync(join(out, 'assets', f), 'utf8')).join('\n');
      expect(js.length).toBeGreaterThan(1000);
      expect(js).not.toContain('__ngDebug');
      expect(js).not.toContain('__ngManual');
      expect(js).not.toContain('__nightgrave'); // the drawn-arc test hook
      expect(js).not.toContain('__ngShell'); // the shell test hook
      expect(js).not.toMatch(/get\("play"\)|get\('play'\)/);
      expect(js).not.toMatch(/get\("wave"\)|get\('wave'\)/);
      expect(js).not.toMatch(/get\("hero"\)|get\('hero'\)/); // the dev-only ?hero= helper
      expect(js).not.toMatch(/has\(["'`](hero|flags)["'`]\)|not a hero of this build/); // nor its hero page (previewHero)
      // the dev preview of dark blocks (?flags=, ?boss=, src/web/devPreview.ts) is dead code in production
      expect(js).not.toMatch(/get\("flags"\)|get\('flags'\)|get\("boss"\)|get\('boss'\)/);
      expect(js).not.toMatch(/get\(["'`](attack|chain)["'`]\)/); // ?attack=, &chain=
      expect(js).not.toMatch(/needs flags=|chain needs attack/);
      expect(js).not.toContain('[dev preview]');
      expect(js).not.toContain('parseDevPreview');
      // the FX_V2 effects (?fx=2, src/render/fxV2.ts) are dark: neither the parameter nor the layer is in the bundle
      expect(js).not.toMatch(/get\("fx"\)|get\('fx'\)/);
      expect(js).not.toContain('fx_v2_layer');
      // the boss scene (src/render/bossScene.ts) and its preview parameter ?relief=1 likewise (property names survive)
      expect(js).not.toMatch(/get\(["'`]relief["'`]\)|\.relief\b/);
      const bossScene = readFileSync(join(__dirname, '../src/render/bossScene.ts'), 'utf8');
      for (const name of ['lampLow', 'echoTicks', 'fogLift']) {
        expect(bossScene).toContain(`${name}:`);
        expect(js).not.toContain(name);
      }
      // the golden shield of the arc heroes (src/render/knightShield.ts): the old arc is what production draws
      const shield = readFileSync(join(__dirname, '../src/render/knightShield.ts'), 'utf8');
      for (const name of ['bandMiddle', 'collapseSoft', 'bashTicks']) {
        expect(shield).toContain(`${name}:`);
        expect(js).not.toContain(name);
      }
      // the LIGHT_V2 layer (?light=1, src/render/lightV2.ts) likewise: its textures' names, its parameter, its debug object
      expect(js).not.toMatch(/get\(["'`]light["'`]\)/);
      expect(js).not.toMatch(/light_v2|__ngLight|swayTicks/);
      // the skin and hurtbox preview (?skin=, ?hitbox=1, src/render/heroViews.ts) is `npm run dev` only
      expect(js).not.toMatch(/get\(["'`](skin|hitbox)["'`]\)/);
      expect(js).not.toMatch(/hitbox/i);
      expect(js).not.toMatch(/preview\?*\.skin|\bskin:/);
      expect(js).not.toMatch(/unknown skin|no idle frames/);
      // nor are its clustered edge markers (src/render/markerView.ts; property names survive the minifier)
      const markerView = readFileSync(join(__dirname, '../src/render/markerView.ts'), 'utf8');
      for (const name of ['perEdge', 'swapTicks']) {
        expect(markerView).toContain(`${name}:`);
        expect(js).not.toContain(name);
      }
      // no source maps anywhere, no source-map comment in any bundle
      const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]));
      const every = walk(out);
      expect(every.filter((f) => f.endsWith('.map'))).toEqual([]);
      const text = every.filter((f) => /\.(js|css|html)$/.test(f)).map((f) => readFileSync(f, 'utf8')).join('\n');
      expect(text).not.toMatch(/sourceMappingURL/);
      // nothing secret-like: server secret names, token prefixes, private keys, the D1 database id field
      expect(text).not.toMatch(/ADMIN_TOKEN|VERIFIER_TOKEN|IP_SALT|database_id|BEGIN [A-Z ]*PRIVATE KEY|\b(ghp_|github_pat_|gho_|AKIA)[A-Za-z0-9]{8,}|Bearer [A-Za-z0-9._-]{16,}/);
    } finally {
      process.env.NODE_ENV = env;
      rmSync(out, { recursive: true, force: true });
    }
  }, 120_000);
});
