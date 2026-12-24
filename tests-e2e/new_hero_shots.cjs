/**
 * Review pictures of the Mage and the Monk (FEATURES.newHeroes, dark): docs/screenshots/h3_heroes/ palm.png, palm.gif,
 * ward.png and hero_page.png. Staged on the lab of tests-e2e/fx_lab.cjs (a fixed seed, clock and dice): the hero stands on
 * a chosen spot, the director is silenced and the threats are put where they are wanted.
 * The stage and the sheets are used by dash_shots.cjs too.
 * Run: node tests-e2e/new_hero_shots.cjs [palm|ward|page ...] (default: all of them)
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const L = require('./fx_lab.cjs');

const OUT = path.join(L.ROOT, 'docs', 'screenshots', 'h3_heroes');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** A threat put on the stage fades in: this many ticks later it is all there. */
const SHOWN = 12;

/** In the page: the run is a stage (see `window.__stage`). Only what the stage put there lives (ids from 9000 up). */
async function stage() {
  const { InputCollector } = await import('/src/render/input.ts');
  const S = (window.__stage = { in: { cursor: false, mx: 0, my: 0, buttons: 0 }, x: 240, y: 135, hold: true });
  InputCollector.prototype.sample = function () {
    window.__scene = this.scene;
    const s = this.scene.sim.state;
    s.projectiles = s.projectiles.filter((q) => q.id >= 9000);
    s.telegraphs.length = s.casters.length = s.sigils.length = 0;
    if (S.hold) {
      [s.hero.x, s.hero.y] = [S.x, S.y];
      [this.scene.timing.x, this.scene.timing.y] = [S.x, S.y];
    }
    const i = { ...S.in };
    S.in.buttons = 0;
    return i;
  };
  let id = 9000;
  S.put = (kind, dx, dy) => {
    const s = window.__scene.sim.state;
    s.projectiles.push({ id: id++, kind, x: s.hero.x + dx, y: s.hero.y + dy, vx: 0, vy: 0, radius: kind === 'blade' ? 6 : 4, parryable: kind !== 'blade', born: s.tick - 100, speed: 0, homing: 0, turnC: 1, turnS: 0, expires: -1, fadeEnd: -1, boss: 0, armor: 0, crackedBy: -1, safeUntil: -1 });
  };
}

/** One staged run; `cells` collects [caption, frame, centre] of a row. */
async function open(browser, url, hero, o = {}) {
  const p = await L.open(browser, { url, hero, date: '2026-11-02T12:00:00Z', ...o, query: `play=1&flags=newHeroes&hero=${hero}${o.query ?? ''}` });
  await p.page.evaluate(stage);
  const ticks = async (n) => { for (let i = 0; i < n; i++) await L.run(p.page, 'true', 1); };
  const at = { x: 240, y: 135 };
  const t = {
    ...p,
    ticks,
    /** Aim at `deg` (0 = right, 90 = down) on the spot, the parry ready, no threats. */
    aim: async (deg) => {
      await p.page.evaluate(([d, a]) => {
        const S = window.__stage;
        Object.assign(S, a);
        Object.assign(S.in, { mx: Math.round(Math.cos((d * Math.PI) / 180) * 60), my: Math.round(Math.sin((d * Math.PI) / 180) * 60) });
        if (window.__scene) window.__scene.sim.state.projectiles.length = 0;
      }, [deg, at]);
      await ticks(4);
      await L.run(p.page, 's.tick - s.hero.parryStart > 135', 160);
    },
    put: (...a) => p.page.evaluate((q) => window.__stage.put(...q), a),
    press: (buttons) => p.page.evaluate((b) => (window.__stage.in.buttons = b), buttons),
    /** Exactly `n` ticks (a pumped frame may hold none or two); from the first call on the stage moves only this way. */
    step: (n) => p.page.evaluate((m) => {
      window.__ngManual = true;
      for (let i = 0; i < m; i++) {
        window.__ngDebug.step(1);
        window.__pump(1000 / 60); // (sparks and labels go by the clock)
      }
    }, n),
    cell: async (caption, c = at) => ({ caption, png: (await L.shot(p.page)).png.toString('base64'), x: c.x, y: c.y }),
  };
  await ticks(5);
  return t;
}

/** The Monk's palm: which ticks after the press the sheet shows; the film has all of them up to FILM. */
const PALM_TICKS = [
  [1, 'tick 1'], [2, 'tick 2'], [3, 'tick 3'], [4, 'tick 4: the strike'], [6, 'tick 6: held, spent'], [19, 'tick 19: still held'],
  [23, 'tick 23: it dissolves'], [27, 'tick 27'], [31, 'tick 31'], [35, 'tick 35: its last'], [36, 'tick 36: recovering'],
];
/** The same for the steady look (low effects, reduced flashes): no flight, 8 ticks of hold, 8 of fade. */
const STEADY_TICKS = [
  [1, 'tick 1: the strike'], [2, 'tick 2'], [3, 'tick 3'], [4, 'tick 4'], [6, 'tick 6: held, spent'], [13, 'tick 13: still held'],
  [15, 'tick 15: it fades'], [17, 'tick 17'], [19, 'tick 19'], [21, 'tick 21: its last'], [22, 'tick 22: recovering'],
];
const FILM = 37; // (two ticks more than it lasts)
async function palmRow(browser, url, label, deg, o = {}, threats = [], shown = PALM_TICKS) {
  const t = await open(browser, url, 'monk', o);
  const film = [];
  await t.aim(deg);
  for (const q of threats) await t.put(...q);
  await t.ticks(SHOWN);
  const cells = [await t.cell(`${label}: at rest`)];
  film.push(cells[0]);
  await t.press(1);
  for (let k = 1; k <= Math.max(shown.at(-1)[0], shown === PALM_TICKS ? FILM : 0); k++) {
    await t.step(1);
    const name = shown.find(([n]) => n === k)?.[1];
    if (!name && k > FILM) continue;
    const c = await t.cell(name ?? '');
    if (name) cells.push(c);
    if (k <= FILM) film.push(c);
  }
  await t.close();
  return { cells, film, errors: t.errors };
}

/** Wards of four ages on four kinds of ground (the ward is put there: a real one stands where she parried). */
async function wardRow(browser, url, label, o = {}) {
  const t = await open(browser, url, 'mage', o);
  const cells = [];
  await t.aim(0);
  for (const [age, x, y] of [[14, 215, 120], [50, 330, 95], [90, 130, 215], [112, 395, 200]]) {
    await t.page.evaluate(([px, py]) => {
      Object.assign(window.__stage, { x: px + 26, y: py + 6 });
      Object.assign(window.__stage.in, { mx: 0, my: 0 });
      window.__scene.sim.state.projectiles.length = 0;
    }, [x, y]);
    await t.ticks(20);
    await t.page.evaluate(([px, py, a]) => {
      const s = window.__scene.sim.state;
      s.ward = { x: px, y: py, until: s.tick + 120 - a, pulse: s.tick - a };
    }, [x, y, age - SHOWN]);
    if (age === 50) await t.put('blade', -16, -8);
    await t.ticks(SHOWN);
    cells.push(await t.cell(`${label ? `${label}: ` : ''}${((120 - age) / 60).toFixed(1)} s left`, { x: x + 10, y }));
  }
  await t.close();
  return { cells, errors: t.errors };
}

/** Her blink to the right: before, the first tick (flash where she was, body at the landing), after. */
async function blinkRow(browser, url) {
  const t = await open(browser, url, 'mage');
  const c = { x: 240, y: 135 };
  const cells = [];
  await t.aim(0);
  await t.page.evaluate(() => { Object.assign(window.__stage, { x: 210, y: 135 }); });
  await t.ticks(2);
  cells.push(await t.cell('blink: before', c));
  await t.page.evaluate(() => { window.__stage.hold = false; });
  await t.press(2);
  for (const [n, name] of [[1, 'tick 1'], [3, 'tick 4'], [6, 'tick 10']]) {
    await t.ticks(n);
    cells.push(await t.cell(name, c));
  }
  await t.close();
  return { cells, errors: t.errors };
}

/** Rows of cut-outs, `size` x `size` game px round the given centre, `zoom` times as big, with captions. */
async function sheet(browser, name, rows, size = 96, zoom = 3) {
  const page = await browser.newPage({ viewport: { width: 200, height: 200 } });
  await page.setContent('<style>body{margin:0;color:#d9d2c0;font:12px sans-serif}main{display:inline-block;padding:6px 6px 0;background:#0b0d12}div{display:flex;gap:6px}figure{margin:0 0 6px}canvas{display:block;margin-top:2px}</style><main></main>');
  await page.evaluate(async ([rs, px, z]) => {
    for (const r of rs) {
      const div = document.createElement('div');
      document.querySelector('main').append(div);
      for (const c of r) {
        const im = new Image();
        im.src = `data:image/png;base64,${c.png}`;
        await im.decode();
        const cv = Object.assign(document.createElement('canvas'), { width: px * z, height: px * z });
        const g = cv.getContext('2d');
        g.imageSmoothingEnabled = false;
        const k = im.width / 480;
        g.drawImage(im, (c.x - px / 2) * k, (c.y - px / 2) * k, px * k, px * k, 0, 0, px * z, px * z);
        const f = document.createElement('figure');
        f.append(c.caption, cv);
        div.append(f);
      }
    }
  }, [rows, size, zoom]);
  await (await page.$('main')).screenshot({ path: path.resolve(OUT, `${name}.png`) });
  await page.close();
}

/**
 * The films of all directions side by side as one looping GIF: once at 5/6 of the real speed (a GIF frame lasts 20 ms at
 * least, a tick 16.7), then slowly. Four in a row, `size` game px each, twice as big.
 */
async function film(browser, name, films, size = 112, zoom = 2, colors = 64) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'palm-'));
  const page = await browser.newPage({ viewport: { width: 200, height: 200 } });
  try {
    const frames = await page.evaluate(async ([fs2, px, z]) => {
      const out = [];
      for (let i = 0; i < fs2[0].length; i++) {
        const cv = Object.assign(document.createElement('canvas'), { width: 4 * px * z, height: Math.ceil(fs2.length / 4) * px * z });
        const g = cv.getContext('2d');
        g.imageSmoothingEnabled = false;
        for (const [n, f] of fs2.entries()) {
          const im = new Image();
          im.src = `data:image/png;base64,${f[i].png}`;
          await im.decode();
          const k = im.width / 480;
          g.drawImage(im, (f[i].x - px / 2) * k, (f[i].y - px / 2) * k, px * k, px * k, (n % 4) * px * z, Math.floor(n / 4) * px * z, px * z, px * z);
        }
        out.push(cv.toDataURL('image/png').split(',')[1]);
      }
      return out;
    }, [films, size, zoom]);
    frames.forEach((f, i) => fs.writeFileSync(path.join(dir, `${String(i).padStart(2, '0')}.png`), Buffer.from(f, 'base64')));
    execFileSync('python3', ['-c', `
import sys, glob
from PIL import Image
f = [Image.open(p).convert('RGB') for p in sorted(glob.glob(sys.argv[1] + '/*.png'))]
strip = Image.new('RGB', (f[0].width, f[0].height * len(f)))
for i, p in enumerate(f): strip.paste(p, (0, i * p.height))
pal = strip.quantize(int(sys.argv[3]))
q = [p.quantize(palette=pal, dither=Image.Dither.NONE) for p in f]
n = len(q) - 1
play = [(0, 600)] + [(i, 20) for i in range(1, n + 1)] + [(0, 900)] + [(i, 140) for i in range(1, n + 1)]
q[0].save(sys.argv[2], save_all=True, append_images=[q[i] for i, _ in play[1:]], duration=[t for _, t in play], loop=0, optimize=False, disposal=1)
`, dir, path.resolve(OUT, `${name}.gif`), String(colors)]);
  } finally {
    await page.close();
    fs.rmSync(dir, { recursive: true });
  }
}

/** Smaller files: 256 colours are plenty for pixel art. */
const shrink = (...names) =>
  execFileSync('python3', ['-c', 'import sys\nfrom PIL import Image\nfor f in sys.argv[1:]: Image.open(f).convert("RGB").quantize(256).save(f, optimize=True)', ...names.map((n) => path.resolve(OUT, `${n}.png`))]);

async function heroPages(browser, url) {
  const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true };
  const shots = await Promise.all([['en', { viewport: { width: 960, height: 540 } }], ['ru', { viewport: { width: 960, height: 540 } }], ['en', phone], ['ru', phone]].map(async ([lang, opts]) => {
    const ctx = await browser.newContext(opts);
    await ctx.addInitScript((lg) => {
      sessionStorage.setItem('nightgrave.intro', '1');
      localStorage.setItem('nightgrave.v1', JSON.stringify({ v: 1, difficulty: 'hard', settings: { touchHintSeen: true, hintsDone: true, language: lg }, best: {}, daily: [] }));
    }, lang);
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(new URL('/?flags=newHeroes&hero=mage', url).href);
    await page.waitForFunction(() => window.__ngLayout, null, { timeout: 30000 });
    await sleep(1500);
    for (const k of ['ArrowDown', 'ArrowDown', 'Enter', 'ArrowDown']) {
      await page.keyboard.press(k);
      await sleep(200);
    }
    const png = (await page.screenshot()).toString('base64');
    await ctx.close();
    return { png, errors };
  }));
  const page = await browser.newPage({ viewport: { width: 200, height: 200 } });
  await page.setContent(`<style>body{margin:0;background:#0b0d12}main{display:inline-flex;gap:6px;align-items:flex-start}section{display:grid;gap:6px}img{display:block}</style><main><section>${shots.slice(0, 2).map((s) => `<img src="data:image/png;base64,${s.png}">`).join('')}</section>${shots.slice(2).map((s) => `<img src="data:image/png;base64,${s.png}">`).join('')}</main>`);
  await page.waitForFunction(() => [...document.images].every((i) => i.complete));
  await (await page.$('main')).screenshot({ path: path.join(OUT, 'hero_page.png') });
  await page.close();
  return shots.flatMap((s) => s.errors);
}

module.exports = { open, sheet, film, shrink, SHOWN };

if (require.main === module) (async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const only = process.argv.slice(2);
  const wanted = (what) => !only.length || only.includes(what);
  const srv = await L.serve(L.ROOT, 4318);
  const browser = await L.chromium.launch();
  const errors = [];
  const note = (rows) => errors.push(...rows.flatMap((r) => r.errors ?? []));
  try {
    const still = { settings: { reducedFlashes: true, effects: 'low' } };
    if (wanted('palm')) {
      const eight = [['right', 0], ['down-right', 45], ['down', 90], ['down-left', 135], ['left', 180], ['up-left', 225], ['up', 270], ['up-right', 315]];
      const row = (label, deg, ...a) => () => palmRow(browser, srv.url, label, deg, ...a);
      const jobs = [
        ...eight.map(([label, deg]) => row(label, deg)),
        row('right, a violet and a red threat', 0, {}, [['orb_small', 34, -8], ['blade', 24, 12]]),
        row('up-left, effects v2', 215, { query: '&fx=2' }, [['orb_small', -24, -26]]),
        row('down, low fx, reduced flashes', 90, still, [], STEADY_TICKS),
      ];
      const palm = [];
      while (jobs.length) palm.push(...(await Promise.all(jobs.splice(0, 4).map((f) => f()))));
      note(palm);
      await sheet(browser, 'palm', palm.map((r) => r.cells), 112, 2);
      await film(browser, 'palm', palm.slice(0, eight.length).map((r) => r.film));
      shrink('palm');
    }
    if (wanted('ward')) {
      const mage = await Promise.all([wardRow(browser, srv.url, ''), wardRow(browser, srv.url, 'fx v2', { query: '&fx=2' }), wardRow(browser, srv.url, 'low + reduced', still), blinkRow(browser, srv.url)]);
      note(mage);
      await sheet(browser, 'ward', mage.map((r) => r.cells));
      shrink('ward');
    }
    if (wanted('page')) {
      errors.push(...(await heroPages(browser, srv.url)));
      shrink('hero_page');
    }
  } finally {
    await browser.close();
    srv.stop();
  }
  console.log(errors.length ? `FAIL ${errors.join('\n')}` : `written to ${path.relative(L.ROOT, OUT)}`);
  process.exit(errors.length ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
