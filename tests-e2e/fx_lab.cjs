/**
 * The laboratory of the look scripts (tests-e2e/fx_*.cjs, light_shots, shield_shots, ...): a dev server of ANY checkout and a
 * page whose clock, frames and dice belong to the script, so two checkouts (or a layer off / on) can be compared pixel by
 * pixel at one tick.
 * - Date, performance.now, requestAnimationFrame and crypto.getRandomValues are replaced before the page loads: one
 *   pumped frame = exactly 1/60 s = one sim tick;
 * - the run is played by the skilled bot (tests/skilled.ts, served by the dev server) through the input collector;
 * - pixels are read from the game canvas in the task that drew them (its own size: 480x270, or the phone screen).
 * No request leaves the machine (everything but localhost is blocked).
 */
const { chromium } = require('playwright');
const { spawn } = require('node:child_process');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** The looks of the dev preview. Production (0.11.0) draws the effects AND the light: no parameter = what a player sees. */
const LOOKS = { live: '', old: 'fx=0&light=0', fx: 'light=0', light: 'fx=0' };

async function serve(root, port) {
  const vite = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js');
  const srv = spawn(process.execPath, [vite, '--port', String(port), '--strictPort'], { cwd: root, stdio: 'ignore', env: { ...process.env, VITE_API_BASE: '' } });
  for (let i = 0; i < 80; i++) {
    try {
      if ((await fetch(`http://localhost:${port}/`)).ok) return { url: `http://localhost:${port}/`, stop: () => srv.kill() };
    } catch {
      /* not up yet */
    }
    await sleep(150);
  }
  srv.kill();
  throw new Error(`no dev server on ${port}`);
}

/** Runs in the page before any script: a clock, a frame queue and a random source owned by the test. */
function takeOver(o) {
  let now = 1000;
  const epoch = Date.parse(o.date);
  const RealDate = Date;
  class FakeDate extends RealDate {
    constructor(...a) {
      if (a.length) super(...a);
      else super(epoch + now);
    }
    static now() {
      return epoch + now;
    }
  }
  window.Date = FakeDate;
  performance.now = () => now;
  let queue = [];
  let id = 0;
  window.requestAnimationFrame = (f) => (queue.push([++id, f]), id);
  window.cancelAnimationFrame = (k) => void (queue = queue.filter((q) => q[0] !== k));
  let x = 12345;
  const next = () => (x = (Math.imul(x, 1664525) + 1013904223) >>> 0);
  crypto.getRandomValues = (a) => {
    for (let i = 0; i < a.length; i++) a[i] = next();
    return a;
  };
  Math.random = () => next() / 4294967296; // the camera shake
  window.__pump = (ms) => {
    now += ms;
    const q = queue;
    queue = [];
    for (const [, f] of q) f(now);
  };
  try {
    sessionStorage.setItem('nightgrave.intro', '1');
    localStorage.setItem('nightgrave.v1', o.save);
  } catch {
    /* storage blocked */
  }
}

/**
 * Open one scenario and load it (no tick has run yet).
 * o: { url, date, query, phone, viewport, settings, hero, difficulty, reducedMotion, dpr }
 */
async function open(browser, o) {
  const ctx = await browser.newContext({
    ...(o.phone ? { viewport: o.viewport ?? { width: 390, height: 844 }, hasTouch: true, isMobile: true } : { viewport: o.viewport ?? { width: 1280, height: 720 } }),
    deviceScaleFactor: o.dpr ?? 1,
    reducedMotion: o.reducedMotion ? 'reduce' : 'no-preference',
  });
  const save = JSON.stringify({ v: 1, difficulty: o.difficulty ?? 'hard', hero: o.hero ?? 'knight', settings: { touchHintSeen: true, hintsDone: true, music: 0, sfx: 0, ...(o.settings ?? {}) }, best: {}, daily: [] });
  await ctx.route('**/*', (r) => (/^https?:\/\/localhost[:/]/.test(r.request().url()) || /^(data|blob):/.test(r.request().url()) ? r.continue() : r.abort()));
  await ctx.addInitScript(takeOver, { date: o.date ?? '2026-12-01T12:00:00Z', save });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(`${o.url}${o.query ? `?${o.query}` : ''}`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  const run = /play=1/.test(o.query ?? '');
  // the loading frames take no game time, and there are always more of them than Phaser's start-up cool-down
  for (let i = 0, ready = 0; ready < 200; i++) {
    if (i > 4000) throw new Error(`the game did not start: ${errors.join(' | ')}`);
    const up = await page.evaluate((r) => {
      for (let k = 0; k < 10; k++) window.__pump(0);
      return !!document.querySelector('#game canvas') && (r ? !!window.__ngDebug : !!window.__ngLayout || i > 200);
    }, run).catch(() => false);
    if (up) ready += 10;
    else await sleep(20);
  }
  if (run)
    await page.evaluate(async (bot) => {
      const [{ InputCollector }, { SkilledBot }] = await Promise.all([import('/src/render/input.ts'), import('/tests/skilled.ts')]);
      const b = new SkilledBot(bot);
      InputCollector.prototype.sample = function () {
        window.__scene = this.scene;
        return window.__idle ? { cursor: false, mx: 0, my: 0, buttons: 0 } : b.input(this.scene.sim);
      };
    }, o.bot ?? 3);
  await sleep(700); // the page's own layout timers (100 / 500 ms) are over
  return { page, ctx, errors, close: () => ctx.close() };
}

/**
 * Pump frames until `until(debugState)` (a string of a function body over `d`, `s` = the sim state) or `max` ticks.
 * The frames in between are updated but not painted (a software GL frame costs far more than the rest of the game).
 */
const run = (page, until, max = 3600) =>
  page.evaluate(([body, m]) => {
    const f = new Function('d', 's', `return (${body});`);
    const loop = () => {
      for (let i = 0; i < m; i++) {
        window.__pump(1000 / 60);
        const r = window.__scene && window.__scene.sys.renderer;
        if (r && !Object.hasOwn(r, 'render')) r.render = () => {};
        const d = window.__ngDebug;
        const s = window.__scene && window.__scene.sim.state;
        if (s && f(d, s)) return s.tick;
        if (d && !d.alive && !/alive/.test(body)) return -s.tick;
      }
      return 0;
    };
    const t = loop();
    if (window.__scene) delete window.__scene.sys.renderer.render;
    return t;
  }, [until, max]);

/** One more frame of `ms`, then the canvas pixels as a PNG buffer (and the state of that frame). */
async function shot(page, ms = 0) {
  const r = await page.evaluate((dt) => {
    window.__pump(dt);
    const c = document.querySelector('#game canvas');
    const o = document.createElement('canvas');
    o.width = c.width;
    o.height = c.height;
    o.getContext('2d').drawImage(c, 0, 0);
    return { png: o.toDataURL('image/png').split(',')[1], w: c.width, h: c.height, d: window.__ngDebug ? JSON.parse(JSON.stringify(window.__ngDebug)) : null };
  }, ms);
  return { png: Buffer.from(r.png, 'base64'), w: r.w, h: r.h, d: r.d };
}

/**
 * The moments a look is judged by: [name, open() options, the tick]. Hard daily seeds on which the bot lives through them
 * (the seed is the date). `boss` = the first boss of a dev run (its kind is drawn from the seed otherwise).
 */
const boss = (kind, date, hero = 'knight') => ({ hero, date: `${date}T12:00:00Z`, query: `play=1&wave=3&boss=${kind}` });
const day = (date, extra = {}) => ({ date: `${date}T12:00:00Z`, query: 'play=1', ...extra });
const MOMENTS = [
  ['title', { date: '2026-11-02T12:00:00Z' }, 0],
  ['run', day('2026-11-02'), 620],
  ['parry', day('2026-11-02'), 172],
  ['pickup', day('2026-11-02'), 1300],
  ['take', day('2026-11-02'), 1402],
  ['dash', day('2026-11-02'), 1478],
  ['wisp_dash', day('2026-11-02', { hero: 'wisp' }), 1473],
  ['eye', boss('eye', '2026-11-03'), 390],
  ['thorn', boss('thorn', '2026-11-04'), 562],
  ['toller', boss('toller', '2026-11-25'), 648],
  ['lich', boss('lich', '2026-11-17'), 497],
  ['gameover', day('2026-11-02', { idle: true }), 1e9],
];

/** Open a moment and play to its tick (gameover: to the death and 1.5 s past it). */
async function playTo(browser, url, m, extra = {}) {
  const p = await open(browser, { url, ...m[1], ...extra, query: [m[1].query, extra.query].filter(Boolean).join('&') });
  if (m[1].idle) {
    await p.page.evaluate(() => (window.__idle = true));
    await run(p.page, '!s.alive', 6000);
    await run(p.page, '!s.alive && false', 90);
  } else if (m[2] > 0) {
    const t = await run(p.page, `s.tick >= ${m[2]}`, m[2] + 60);
    if (t < m[2]) throw new Error(`${m[0]}: the bot died at ${-t}`);
  }
  return p;
}

module.exports = { MOMENTS, LOOKS, boss, day, playTo, ROOT, chromium, serve, open, run, shot, sleep };
