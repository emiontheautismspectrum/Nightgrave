/**
 * FX_V2 off = the old look, pixel by pixel: the same moments (tests-e2e/fx_lab.cjs `MOMENTS`: title, run, parry, pickup,
 * dash, the bosses, game over; desktop and a 390x844 phone) are played by the same bot at the same ticks in THIS checkout
 * and in another one (a worktree of `main` with its node_modules), and the two game canvases must be identical.
 * Run: git worktree add ../ng-main origin/main && (cd ../ng-main && npm ci) && node tests-e2e/fx_compare.cjs ../ng-main
 * Options: --out <dir> also writes this checkout's frames there; names (e.g. `run toller`) limit the moments.
 */
const fs = require('node:fs');
const path = require('node:path');
const L = require('./fx_lab.cjs');

(async () => {
  const args = process.argv.slice(2);
  const oi = args.indexOf('--out');
  const out = oi >= 0 ? args.splice(oi, 2)[1] : null;
  const other = args.shift();
  if (!other) throw new Error('usage: node tests-e2e/fx_compare.cjs <checkout of main> [--out dir] [moments]');
  const moments = L.MOMENTS.filter((m) => !args.length || args.includes(m[0]));
  if (out) fs.mkdirSync(out, { recursive: true });
  const [a, b] = await Promise.all([L.serve(L.ROOT, 4311), L.serve(path.resolve(other), 4312)]);
  const browser = await L.chromium.launch();
  let fails = 0;
  const jobs = moments.flatMap((m) => [false, true].map((phone) => [m, phone]));
  const worker = async () => {
    for (let j = jobs.shift(); j; j = jobs.shift()) {
      const [m, phone] = j;
      const name = `${m[0]}${phone ? '_phone' : ''}`;
      const shots = [];
      try {
        for (const s of [a, b]) {
          const p = await L.playTo(browser, s.url, m, { phone });
          shots.push(await L.shot(p.page));
          if (p.errors.length) throw new Error(p.errors[0]);
          await p.close();
        }
        const same = shots[0].png.equals(shots[1].png) && shots[0].w === shots[1].w;
        if (out) {
          fs.writeFileSync(path.join(out, `${name}.png`), shots[0].png);
          if (!same) fs.writeFileSync(path.join(out, `${name}_other.png`), shots[1].png);
        }
        console.log(`${same ? 'ok  ' : 'FAIL'} ${name}: tick ${shots[0].d?.tick ?? '-'}, ${shots[0].w}x${shots[0].h}, ${same ? 'identical' : 'DIFFERENT'}`);
        if (!same) fails++;
      } catch (e) {
        console.log(`FAIL ${name}: ${e.message}`);
        fails++;
      }
    }
  };
  try {
    await Promise.all([worker(), worker(), worker()]);
  } finally {
    await browser.close();
    a.stop();
    b.stop();
  }
  console.log(fails ? `FX COMPARE: ${fails} FAILED` : 'FX COMPARE: every frame identical');
  process.exit(fails ? 1 : 0);
})();
