/**
 * Review sheets of LIGHT_V2 (docs/screenshots/light_v2/): without | with the light (the effects off on both sides, but for one pair) at the same moments on the same seeds
 * (tests-e2e/fx_lab.cjs), real page screenshots at 3x, at 4x on a 2x screen and on a phone in portrait, each element alone,
 * and light_v2.gif. The clock, the seeds, the bot and the page's random source are fixed. tools/light_sheet.py puts the
 * frames together. Run: node tests-e2e/light_shots.cjs
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const L = require('./fx_lab.cjs');

/** Real page screenshots: [name, moment, viewport and pixel ratio (null = the phone)]. */
const PAGES = [
  ['desktop3x', 'run', [1920, 1080, 1]],
  ['desktop4x', 'run', [1440, 900, 2]],
  ['phone', 'run', null],
  ['phone', 'toller', null],
];
/** The game's own pixels. */
const CANVAS = ['toller', 'lich', 'wisp_dash', 'parry'];
const ELEMENTS = ['none', 'sheen', 'shafts', 'lamps', 'hero', 'boss'];

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'light_v2-'));
  const srv = await L.serve(L.ROOT, 4318);
  const browser = await L.chromium.launch();
  const moment = (n) => L.MOMENTS.find((m) => m[0] === n);
  let fails = 0;
  const jobs = [];
  const put = (name, png) => fs.writeFileSync(path.join(tmp, `${name}.png`), png);
  const open = async (n, extra, f) => {
    const p = await L.playTo(browser, srv.url, moment(n), extra);
    await f(p.page);
    if (p.errors.length) throw new Error(p.errors[0]);
    await p.close();
  };
  for (const on of [0, 1]) {
    const query = on ? L.LOOKS.light : L.LOOKS.old;
    for (const [name, m, vp] of PAGES)
      jobs.push(() => open(m, { query, phone: !vp, dpr: vp ? vp[2] : 3 }, async (page) => {
        if (vp) {
          await page.setViewportSize({ width: vp[0], height: vp[1] });
          await page.evaluate(() => window.dispatchEvent(new Event('resize')));
          await L.sleep(300);
        }
        await page.evaluate(() => window.__pump(0));
        put(`page-${name}-${m}-${on}`, await (await page.$('#game')).screenshot({ timeout: 60000 }));
      }));
    for (const m of CANVAS) jobs.push(() => open(m, { query }, async (page) => put(`canvas-${m}-${on}`, (await L.shot(page)).png)));
    jobs.push(() => open('toller', { query: on ? L.LOOKS.live : L.LOOKS.fx }, async (page) => put(`canvas-with_fx-${on}`, (await L.shot(page)).png)));
  }
  jobs.push(() => open('toller', { query: L.LOOKS.light }, async (page) => {
    for (const [i, k] of ELEMENTS.entries()) {
      await page.evaluate((only) => { for (const e of Object.keys(window.__ngLight)) window.__ngLight[e] = e === only || (only === 'shafts' && e === 'motes'); }, k);
      put(`element-${i}-${k}`, (await L.shot(page)).png);
    }
  }));
  jobs.push(async () => {
    const m = moment('run')[1];
    const p = await L.open(browser, { url: srv.url, ...m, query: `${m.query}&${L.LOOKS.light}` });
    if ((await L.run(p.page, 's.tick >= 160', 3000)) <= 0) throw new Error('the clip never started');
    for (let i = 0; i < 40; i++) {
      const f = await L.shot(p.page, 1000 / 60);
      put(`gif-${String(i).padStart(3, '0')}-${Math.round(f.d.x)}-${Math.round(f.d.y)}`, f.png);
      await L.run(p.page, 'false', 3);
    }
    await p.close();
  });
  const worker = async () => {
    for (let j = jobs.shift(); j; j = jobs.shift())
      await j().catch((e) => {
        console.log(`FAIL ${e.message}`);
        fails++;
      });
  };
  try {
    await Promise.all([worker(), worker(), worker()]);
  } finally {
    await browser.close();
    srv.stop();
  }
  if (!fails) console.log(execFileSync('python3', [path.join(L.ROOT, 'tools', 'light_sheet.py'), tmp], { encoding: 'utf8' }).trim());
  fs.rmSync(tmp, { recursive: true, force: true });
  process.exit(fails ? 1 : 0);
})();
