/**
 * A weak phone on the real bundle (the smoke build: the switches of production, no preview words): an iPhone 14 in portrait
 * with a slowed CPU, each of the four heroes, EFFECTS HIGH in the settings.
 * - the automatic drop to low effects fires (src/render/perfWatch.ts), and the light is gone with it;
 * - it holds: 4 s at full speed and a new run do not bring the light back;
 * - what carries information is still drawn: the golden shield at rest and in a parry (the violet arc never comes back), the
 *   Monk's palm, the Mage's ward, the shield ram and the ink cloud of a dash.
 * The same on every tick of whole runs, without a browser: tests/weak_devices.test.ts.
 * How soon a phone that is only a little too slow drops: tests-e2e/perf.cjs. Here the slowdown is 20x, so that it is slow on any machine.
 * Run: npm run e2e:weak-device   (about a minute; one hero: node tests-e2e/weak_device.cjs mage)
 */
const { chromium, devices } = require('playwright');
const { spawn, execSync } = require('node:child_process');
const path = require('node:path');
const ROOT = path.join(__dirname, '..');
const VITE_BIN = path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
const PORT = 4185;
const CPU = 20;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (c, m, extra = '') => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}${c ? '' : ` ${extra}`}`); if (!c) failed++; };

async function weakRun(browser, hero) {
  const ctx = await browser.newContext({ ...devices['iPhone 14'] });
  const save = { v: 1, difficulty: 'hard', hero, settings: { touchHintSeen: true, hintsDone: true, effects: 'high' }, best: {}, daily: [] };
  await ctx.addInitScript(() => { try { sessionStorage.setItem('nightgrave.intro', '1'); } catch {} });
  await ctx.addInitScript((s) => localStorage.setItem('nightgrave.v1', s), JSON.stringify(save));
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const cdp = await ctx.newCDPSession(page);
  await page.goto(`http://localhost:${PORT}/`);
  await page.waitForFunction(() => window.__ngLayout?.targets?.length > 0, null, { timeout: 20000 });
  await sleep(400);
  // the state after the next two frames (the hook is written by a draw)
  const now = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => {
    const d = window.__ngDebug;
    r(d && { hero: d.hero, x: d.x, y: d.y, tick: d.tick, alive: d.alive, low: d.low, proj: d.proj, dashStart: d.dashStart, looks: d.looks(), phase: window.__nightgrave?.arc?.shield ?? null });
  }))));
  const tick = async (n = 1) => { await page.evaluate((k) => window.__ngDebug.step(k), n); return now(); };
  const play = (await page.evaluate(() => window.__ngLayout)).targets.find((t) => t.label.trim().startsWith('PLAY'));
  const box = await page.evaluate(() => { const c = document.querySelector('#game canvas'); const r = c.getBoundingClientRect(); return { x: r.left, y: r.top, k: r.width / c.width }; });
  await page.touchscreen.tap(box.x + (play.box[0] + play.box[2] / 2) * box.k, box.y + (play.box[1] + play.box[3] / 2) * box.k);
  await page.waitForFunction(() => window.__ngDebug?.tick > 5, null, { timeout: 20000 });
  let d = await now();
  check(d.hero === hero && !d.low && d.looks.light > 0, `${hero}: the run starts with the light (${d.looks.light} pictures)`, JSON.stringify(d));

  // the slow phone, in real time; a death restarts with Space
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU });
  const t0 = Date.now();
  while (!(d = await now()).low && Date.now() - t0 < 20000) if (!d.alive) await page.keyboard.press('Space');
  check(d.low && d.looks.light === 0, `${hero}: at ${CPU}x CPU the effects drop after ${((Date.now() - t0) / 1000).toFixed(1)} s, the light is gone`, JSON.stringify(d));
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  await sleep(4000);
  d = await now();
  check(d.low && d.looks.light === 0, `${hero}: four seconds at full speed do not bring it back`, JSON.stringify(d));

  // a new run, tick by tick from here on: the drop is for the session
  await page.evaluate(() => { window.__ngManual = true; });
  for (let i = 0; i < 4000 && (d = await now()).alive; i++) await page.evaluate(() => window.__ngDebug.step(20));
  await sleep(900);
  await page.keyboard.press('Space');
  await page.waitForFunction(() => window.__ngDebug.alive && window.__ngDebug.tick < 5, null, { timeout: 10000 });
  d = await tick(3);
  check(d.low && d.looks.light === 0, `${hero}: nor does a new run`, JSON.stringify(d));
  const never = new Set();
  const seen = (s) => { if (s.looks.arc) never.add(s.tick); return s; };
  if (hero === 'knight') {
    check(seen(d).looks.shield && d.phase === 'idle', 'knight: the golden shield at rest', JSON.stringify(d));
    await page.keyboard.down('KeyJ');
    d = seen(await tick(3));
    check(d.looks.shield && d.phase === 'pulse', 'knight: the golden shield in a parry', JSON.stringify(d));
    await page.keyboard.up('KeyJ');
  }
  if (hero === 'monk') {
    await page.keyboard.down('KeyJ');
    d = seen(await tick(4));
    check(d.looks.palm, 'monk: the palm in a parry', JSON.stringify(d));
    await page.keyboard.up('KeyJ');
  }
  if (hero === 'mage') {
    // she waits for the first violet shot that comes near, and parries it
    let ward = false;
    for (let i = 0; i < 2400 && d.alive && !ward; i++) {
      const near = d.proj.some(([x, y, , , r, violet]) => violet && Math.hypot(x - d.x, y - d.y) < 18 + r);
      if (near) await page.keyboard.down('KeyJ');
      d = seen(await tick(1));
      if (near) await page.keyboard.up('KeyJ');
      ward = d.looks.ward;
      if (!d.alive) { await sleep(900); await page.keyboard.press('Space'); await sleep(200); d = await tick(1); }
    }
    check(ward, 'mage: the ward after her parry', JSON.stringify(d));
  }
  if (hero === 'knight' || hero === 'monk') {
    await tick(30);
    await page.keyboard.down('KeyD');
    await tick(2);
    await page.keyboard.down('KeyK');
    d = seen(await tick(4));
    check(d.dashStart > 0 && d.looks.dash && !(hero === 'knight' && d.looks.shield), hero === 'knight' ? 'knight: he rams with the shield, and the shield of his zone is hidden meanwhile' : 'monk: the ink cloud over him in a dash', JSON.stringify(d));
    await page.keyboard.up('KeyK');
    await page.keyboard.up('KeyD');
  }
  check(never.size === 0, `${hero}: the violet arc was never drawn`, [...never].join());
  check(errors.length === 0, `${hero}: no page error`, errors.join(' | '));
  await ctx.close();
}

(async () => {
  execSync('npx vite build', { cwd: ROOT, stdio: 'ignore', env: { ...process.env, VITE_SMOKE: '1', VITE_API_BASE: '' } });
  const srv = spawn(process.execPath, [VITE_BIN, 'preview', '--port', String(PORT), '--strictPort'], { cwd: ROOT, stdio: 'ignore' });
  await sleep(2500);
  const browser = await chromium.launch();
  try {
    for (const hero of (process.argv[2] ?? 'knight,wisp,mage,monk').split(',')) await weakRun(browser, hero);
    console.log(failed ? `WEAK DEVICE: ${failed} failed` : 'WEAK DEVICE: OK');
    process.exitCode = failed ? 1 : 0;
  } finally {
    await browser.close();
    srv.kill();
    execSync('npx vite build', { cwd: ROOT, stdio: 'ignore', env: { ...process.env, VITE_SMOKE: '', VITE_API_BASE: '' } });
  }
})();
