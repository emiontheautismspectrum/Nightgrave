import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'vite';
import { describe, expect, it } from 'vitest';

/** The production bundle holds the layers that are live and must not contain the smoke-test hooks nor honour dev URL parameters. */
describe('production bundle', () => {
  it('has the effects and the light, no __ngDebug and no dev URL parameters', async () => {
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
      expect(js).not.toContain('__ngNoDrop'); // the switch that holds the automatic drop back (tests-e2e/perf.cjs)
      expect(js).not.toContain('__nightgrave'); // the drawn-arc test hook
      expect(js).not.toContain('__ngShell'); // the shell test hook
      expect(js).not.toMatch(/get\("play"\)|get\('play'\)/);
      expect(js).not.toMatch(/get\("wave"\)|get\('wave'\)/);
      expect(js).not.toMatch(/get\("hero"\)|get\('hero'\)/); // the dev-only ?hero= helper
      expect(js).not.toMatch(/has\(["'`](hero|flags)["'`]\)|not a hero of this build/); // nor its hero page (previewHero)
      // the dev preview of rules (?flags=, ?boss=, src/web/devPreview.ts) is dead code in production
      expect(js).not.toMatch(/get\("flags"\)|get\('flags'\)|get\("boss"\)|get\('boss'\)/);
      expect(js).not.toMatch(/get\(["'`](attack|chain)["'`]\)/); // ?attack=, &chain=
      expect(js).not.toMatch(/needs [^"'`]* in flags=|chain needs attack/);
      const devPreview = readFileSync(join(__dirname, '../src/web/devPreview.ts'), 'utf8');
      expect(devPreview).toMatch(/needs [^"'`]* in flags=/); // (the texts above are the ones it really has)
      expect(devPreview).toContain('chain needs attack');
      expect(js).not.toContain('[dev preview]');
      expect(js).not.toContain('parseDevPreview');
      // the parameters of the looks (?fx=, ?light=, ?relief=1) and the debug object of the light
      expect(js).not.toMatch(/get\(["'`](fx|light|relief)["'`]\)|\.relief\b/);
      expect(js).not.toContain('__ngLight');
      // LIVE since 0.11.0: a switch whose layer did not make it into the build would ship the old look in silence. The
      // effects (their layer), the boss scene, the golden shield, the clustered edge markers and the light, by property
      // names, which survive the minifier
      expect(js).toContain('fx_v2_layer');
      expect(js).toMatch(/light_v2/);
      for (const [file, names] of [['bossScene', ['lampLow', 'echoTicks', 'fogLift']], ['knightShield', ['bandMiddle', 'collapseSoft', 'bashTicks']], ['markerView', ['perEdge', 'swapTicks']], ['lightV2', ['swayTicks']]] as const) {
        const source = readFileSync(join(__dirname, `../src/render/${file}.ts`), 'utf8');
        for (const name of names) {
          expect(source, file).toContain(`${name}:`);
          expect(js, file).toContain(name);
        }
      }
      // the skin and hurtbox preview (?skin=, ?hitbox=1, src/render/heroViews.ts) is `npm run dev` only
      expect(js).not.toMatch(/get\(["'`](skin|hitbox)["'`]\)/);
      expect(js).not.toMatch(/hitbox/i);
      expect(js).not.toMatch(/preview\?*\.skin|\bskin:/);
      expect(js).not.toMatch(/unknown skin|no idle frames/);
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
