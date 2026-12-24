/**
 * The pictures of README.md (docs/screenshots/*.png), all from this one script: the skilled bot on fixed seeds, clock and
 * random source (tests-e2e/fx_lab.cjs), so a second run writes the same moments. The PREVIEW tag of the lab is hidden: apart
 * from it the picture is that of a player. (The others show the board and Russian: desktop_layout.png is a picture of
 * desktop_shots.cjs, phone_board.png of phone.cjs, ru.png is put together from those of i18n.cjs.)
 * Run: node tests-e2e/readme_shots.cjs [name ...]
 */
const fs = require('node:fs');
const path = require('node:path');
const L = require('./fx_lab.cjs');

const OUT = path.join(L.ROOT, 'docs', 'screenshots');
const NO_TAG = () => { const t = window.__scene?.hudDaily; if (t) t.setVisible = () => t, (t.visible = false); };

/** Pieces of the game's own pixels, each `k` times as large, side by side in rows: [[{ png, x, y, w, h }]] -> a PNG. */
const join = (page, rows, k, gap) =>
  page.evaluate(async ([rows, k, gap]) => {
    const load = (b64) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.src = `data:image/png;base64,${b64}`; });
    const size = (r) => [r.reduce((n, p) => n + p.w * k, gap * (r.length - 1)), Math.max(...r.map((p) => p.h * k))];
    const c = document.createElement('canvas');
    c.width = Math.max(...rows.map((r) => size(r)[0]));
    c.height = rows.reduce((n, r) => n + size(r)[1], gap * (rows.length - 1));
    const g = c.getContext('2d');
    g.imageSmoothingEnabled = false;
    g.fillStyle = '#0b0d12';
    g.fillRect(0, 0, c.width, c.height);
    let y = 0;
    for (const r of rows) {
      let x = 0;
      for (const p of r) {
        g.drawImage(await load(p.png), p.x, p.y, p.w, p.h, x, y, p.w * k, p.h * k);
        x += p.w * k + gap;
      }
      y += size(r)[1] + gap;
    }
    return c.toDataURL('image/png').split(',')[1];
  }, [rows, k, gap]);

/** A moment: a daily Hard run (`day` of the lab) or a boss on Medium (`boss`), and the first tick at which `until` holds. */
async function at(browser, url, o, until, max = 9000) {
  const p = await L.open(browser, { url, difficulty: o.query === 'play=1' ? 'hard' : 'medium', ...o });
  const t = await L.run(p.page, until, max);
  if (t <= 0) throw new Error(`${o.query} ${o.date}: ${t ? `the bot died at ${-t}` : 'the moment never came'}`);
  await p.page.evaluate(NO_TAG);
  return p;
}
const done = async (p) => {
  if (p.errors.length) throw new Error(p.errors[0]);
  await p.close();
};
/** The whole canvas, or `w` x `h` game px round the hero (moved by `dy`, `dx`). */
async function piece(p, w, h, dy = 0, dx = 0) {
  const s = await L.shot(p.page);
  const part = { png: s.png.toString('base64'), x: 0, y: 0, w: s.w, h: s.h };
  if (!w) return part;
  return { ...part, x: Math.round(Math.max(0, Math.min(s.w - w, s.d.x - w / 2 + dx))), y: Math.round(Math.max(0, Math.min(s.h - h, s.d.y - h / 2 + dy))), w, h };
}
const desk = (o, until, k = 2, crop = []) => async (b, url) => {
  const p = await at(b, url, o, until);
  const png = await join(p.page, [[await piece(p, ...crop)]], k, 0);
  await done(p);
  return Buffer.from(png, 'base64');
};
/** The page as the phone shows it. */
const phone = (o, until, dpr = 3) => async (b, url) => {
  const p = await at(b, url, { ...o, phone: true, dpr }, until);
  await p.page.evaluate(() => window.__pump(0));
  const png = await p.page.screenshot({ timeout: 60000 });
  await done(p);
  return png;
};
const parrying = (ticks) => `s.hero.parryStart >= 0 && s.tick - s.hero.parryStart === ${ticks}`;

const SHOTS = {
  'title.png': async (b, url) => {
    const p = await L.open(b, { url, date: '2026-11-02T12:00:00Z', viewport: { width: 1920, height: 1080 } });
    await p.page.evaluate(() => window.__pump(0));
    const png = await p.page.screenshot({ timeout: 60000 });
    await done(p);
    return png;
  },
  'boss_eye.png': desk(L.boss('eye', '2026-11-03'), 's.tick >= 390'),
  'boss_lich.png': desk(L.boss('lich', '2026-11-17'), 's.tick >= 740'), // the bone hands, wraiths
  'boss_thorn.png': desk(L.boss('thorn', '2026-11-04', 'monk'), 's.tick >= 920'), // two blooms have burst
  'boss_toller.png': desk(L.boss('toller', '2026-11-25', 'mage'), 's.tick >= 560'), // her parry has cut the echo open
  'multiplier_hud.png': desk(L.day('2026-11-02'), `s.tick > 170 && ${parrying(4)} && s.multiplier >= 150`, 3, [220, 180, -60, -20]),
  'double_score.png': desk(L.day('2026-11-02'), 's.tick < s.doubleUntil - 420', 3, [220, 188, -20, -40]),
  'run.png': phone({ ...L.day('2026-11-02'), viewport: { width: 844, height: 390 } }, 's.tick >= 620'),
  'phone_portrait.png': phone(L.boss('toller', '2026-11-25', 'monk'), 's.rings?.some((r) => r.r > 34 && r.r < 60)'), // a red ring about to pass him
  'shell.png': async (b, url) => {
    const p = await at(b, url, { ...L.day('2026-11-02'), phone: true, dpr: 1.5 }, `s.tick > 900 && ${parrying(3)}`);
    const png = await join(p.page, [[await piece(p)]], 2, 0);
    await done(p);
    return Buffer.from(png, 'base64');
  },
  'heroes.png': async (b, url) => {
    const four = [];
    for (const [hero, until, dy] of [
      ['knight', `s.tick > 600 && s.hero.guardCharges >= 2 && ${parrying(3)}`],
      ['wisp', 's.trail.length > 0 && s.tick - s.hero.dashStart === 14'],
      ['mage', `s.tick > 400 && s.ward && ${parrying(8)}`],
      ['monk', `s.tick > 400 && ${parrying(4)}`, -9], // (the label above him)
    ]) {
      const p = await at(b, url, L.day('2026-11-02', { hero }), until);
      four.push({ p, part: await piece(p, 160, 90, dy) });
    }
    const png = await join(four[0].p.page, [four.slice(0, 2).map((x) => x.part), four.slice(2).map((x) => x.part)], 3, 6);
    for (const x of four) await done(x.p);
    return Buffer.from(png, 'base64');
  },
};

(async () => {
  const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(SHOTS);
  const srv = await L.serve(L.ROOT, 4323);
  const browser = await L.chromium.launch();
  let fails = 0;
  const jobs = names.map((n) => async () => {
    try {
      fs.writeFileSync(path.join(OUT, n), await SHOTS[n](browser, srv.url));
      console.log(`ok   ${n}`);
    } catch (e) {
      console.log(`FAIL ${n}: ${e.message}`);
      fails++;
    }
  });
  await Promise.all([0, 1, 2].map(async () => { for (let j = jobs.shift(); j; j = jobs.shift()) await j(); }));
  await browser.close();
  srv.stop();
  process.exitCode = fails ? 1 : 0;
})();
