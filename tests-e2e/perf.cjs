/**
 * Frame cost of the run screen on the smoke build (the production switches), 4x CPU throttle, 30 s of a real-time Hard run (a
 * death restarts with Space): the phone in portrait (iPhone 14, 390x844, DPR 3; the stick circles) or a desktop (1280x720; the
 * mouse circles). Reports the main-thread task time per frame (CDP Performance metrics / rAF frames), the mean and the 95th
 * percentile rAF interval, and when the automatic drop to low effects fired (src/render/perfWatch.ts).
 * Run: node tests-e2e/perf.cjs [label] [phone|desktop] [old|fx|light] [low|full] [toller|thorn|eye|lich] [reduced] [cpu=6]
 * The look: what a player gets, or `old` = neither layer, `fx`, `light` = that layer alone.
 * `full` = the automatic drop is held back, so all 30 s are the full look; `low` = EFFECTS LOW in the settings.
 * A boss = the first boss at once, again after every restart. `reduced` = prefers-reduced-motion. `cpu=` = another throttle.
 */
const { chromium } = require('playwright');
const { spawn, execSync } = require('node:child_process');
const path = require('node:path');
const ROOT = path.join(__dirname, '..');
const VITE_BIN = path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
const URL0 = 'http://localhost:4197/';
const DESKTOP = process.argv.includes('desktop');
const { LOOKS } = require('./fx_lab.cjs');
const LOOK = LOOKS[['old', 'fx', 'light'].find((k) => process.argv.includes(k)) ?? 'live'];
const TIER = ['low', 'full'].find((k) => process.argv.includes(k)) ?? 'auto';
const REDUCED = process.argv.includes('reduced');
const CPU = Number(process.argv.find((a) => a.startsWith('cpu='))?.slice(4) ?? 4);
const BOSS = ['toller', 'thorn', 'eye', 'lich'].find((k) => process.argv.includes(k));
const QUERY = [LOOK, BOSS && `play=1&wave=3&boss=${BOSS}`].filter(Boolean).join('&');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  execSync('npx vite build', { cwd: ROOT, stdio: 'ignore', env: { ...process.env, VITE_SMOKE: '1', VITE_API_BASE: '' } });
  const srv = spawn(process.execPath, [VITE_BIN, 'preview', '--port', '4197', '--strictPort'], { cwd: ROOT, stdio: 'ignore' });
  await sleep(2500);
  const b = await chromium.launch();
  try {
    const ctx = await b.newContext({
      ...(DESKTOP ? { viewport: { width: 1280, height: 720 } } : { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true }),
      ...(REDUCED ? { reducedMotion: 'reduce' } : {}),
    });
    const save = { v: 1, difficulty: 'hard', hero: 'knight', settings: { touchHintSeen: true, hintsDone: true, effects: TIER === 'low' ? 'low' : 'high' }, best: {}, daily: [] };
    if (TIER === 'full') await ctx.addInitScript(() => { window.__ngNoDrop = true; });
    await ctx.addInitScript(() => { try { sessionStorage.setItem('nightgrave.intro', '1'); } catch {} });
    await ctx.addInitScript((sv) => localStorage.setItem('nightgrave.v1', sv), JSON.stringify(save));
    const page = await ctx.newPage();
    const cdp = await ctx.newCDPSession(page);
    await page.goto(URL0 + (QUERY && `?${QUERY}`));
    await sleep(1600);
    const box = await page.evaluate(() => { const c = document.querySelector('#game canvas'); const r = c.getBoundingClientRect(); return { x: r.left, y: r.top, k: r.width / c.width }; });
    const at = (gx, gy, id) => ({ x: box.x + gx * box.k, y: box.y + gy * box.k, id });
    if (!BOSS) { // (with a boss `play=1` starts the run)
      const t = (await page.evaluate(() => window.__ngLayout)).targets.find((x) => x.label.trim().startsWith('PLAY'));
      const play = at(t.box[0] + t.box[2] / 2, t.box[1] + t.box[3] / 2, 1);
      if (DESKTOP) await page.mouse.click(play.x, play.y);
      else {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [play] });
        await sleep(50);
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      }
    }
    await sleep(1500);
    const dbg = () => page.evaluate(() => { const d = window.__ngDebug; return d ? { alive: d.alive, stick: d.stick, game: d.game, low: d.low, fx: d.fx ?? null, light: d.light ?? null } : null; });
    let d = await dbg();
    const b2 = await page.evaluate(() => { const c = document.querySelector('#game canvas'); const r = c.getBoundingClientRect(); return { x: r.left, y: r.top, k: r.width / c.width }; });
    Object.assign(box, b2);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU });
    await cdp.send('Performance.enable');
    // every frame: its length, and whether the look was low by then (`__drop` = the moment it became so)
    await page.evaluate(() => { window.__frames = 0; window.__iv = []; window.__drop = null; window.__f0 = performance.now(); let l = window.__f0; const f = () => { const n = performance.now(); window.__iv.push(n - l); l = n; window.__frames++; if (!window.__drop && window.__ngDebug?.low) window.__drop = { at: (n - window.__f0) / 1000, n: window.__iv.length }; requestAnimationFrame(f); }; requestAnimationFrame(f); });
    const m0 = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
    const t0 = Date.now();
    let ang = 0;
    let held = false;
    let deaths = 0;
    while (Date.now() - t0 < 30000) {
      d = await dbg();
      if (DESKTOP && d && d.alive) {
        ang += 0.9;
        const p = at(240 + Math.cos(ang) * 90, 135 + Math.sin(ang) * 60, 1);
        await page.mouse.move(p.x, p.y);
      } else if (d && d.alive && d.stick) {
        const S = d.stick;
        ang += 0.9;
        const p = at(S.x + Math.cos(ang) * S.r, S.y + Math.sin(ang) * S.r, 1);
        await cdp.send('Input.dispatchTouchEvent', { type: held ? 'touchMove' : 'touchStart', touchPoints: [held ? p : at(S.x, S.y, 1)] });
        held = true;
      } else if (d && !d.alive) {
        if (held) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        held = false;
        deaths++;
        await sleep(1300);
        await page.keyboard.press('Space');
      }
      await sleep(400);
    }
    const m1 = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
    const fr = await page.evaluate(() => {
      const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
      const [iv, drop] = [window.__iv, window.__drop];
      const [before, after] = drop ? [mean(iv.slice(0, drop.n)), mean(iv.slice(drop.n))] : [0, 0];
      return { n: window.__frames, ms: performance.now() - window.__f0, drop: drop && { at: drop.at, before, after }, p95: [...iv].sort((x, y) => x - y)[Math.floor(iv.length * 0.95)] };
    });
    const task = ((m1.TaskDuration - m0.TaskDuration) * 1000) / fr.n;
    const script = ((m1.ScriptDuration - m0.ScriptDuration) * 1000) / fr.n;
    const tier = TIER !== 'auto' ? `look held ${TIER}` : fr.drop ? `dropped after ${fr.drop.at.toFixed(1)} s (${fr.drop.before.toFixed(1)} -> ${fr.drop.after.toFixed(1)} ms)` : 'never dropped';
    console.log(`PERF ${process.argv[2] ?? ''} ${DESKTOP ? 'desktop' : 'phone'} ${QUERY || 'live'}${REDUCED ? ', reduced motion' : ''}, ${CPU}x CPU, ${tier}: game ${d && d.game}, frames ${fr.n} in ${(fr.ms / 1000).toFixed(1)} s, mean rAF interval ${(fr.ms / fr.n).toFixed(2)} ms (p95 ${fr.p95.toFixed(1)}), main-thread task ${task.toFixed(2)} ms/frame, script ${script.toFixed(2)} ms/frame, deaths ${deaths}${d && d.fx ? `, effects ${JSON.stringify(d.fx)}` : ''}${d && d.light ? `, light ${JSON.stringify(d.light)}` : ''}`);
    await ctx.close();
  } finally {
    await b.close();
    srv.kill();
    execSync('npx vite build', { cwd: ROOT, stdio: 'ignore', env: { ...process.env, VITE_SMOKE: '', VITE_API_BASE: '' } });
  }
})();
