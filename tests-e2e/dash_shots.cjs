/**
 * Review pictures of the two dashes (src/render/dashFx.ts): docs/screenshots/dash_fx/ knight.png / .gif (the shield ram) and
 * monk.png / .gif (the ink cloud). The rows: the eight directions, violet and red threats that cross the effect, a dash that
 * a wall cuts short, the look without the two layers, low effects. The stage is the one of tests-e2e/new_hero_shots.cjs.
 * Run: node tests-e2e/dash_shots.cjs [knight|monk] (default: both)
 */
const fs = require('node:fs');
const path = require('node:path');
const L = require('./fx_lab.cjs');
const S = require('./new_hero_shots.cjs');

const OUT = path.join(L.ROOT, 'docs', 'screenshots', 'dash_fx');
/** Ticks after the press on the sheet (0 = before it): those of the mockups, and the last covered one of the Monk. */
const TICKS = { knight: [0, 1, 3, 7, 11, 15, 21], monk: [0, 1, 3, 6, 7, 11, 15, 22] };
const FILM = 24;
const WAY = 80;

/**
 * One dash on the stage towards `deg`. `threats`: [kind, dx, dy, vx, vy] from where he starts; they stand still until the
 * press, then they fly.
 */
async function dash(browser, url, hero, label, deg, { at = null, threats = [], ...o } = {}) {
  const t = await S.open(browser, url, hero, o);
  const [ux, uy] = [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)];
  // the middle of the way stands in the middle of the picture
  const from = at ?? { x: Math.round(240 - (ux * WAY) / 2), y: Math.round(140 - (uy * WAY) / 2) };
  await t.page.evaluate(([a, mx, my]) => {
    Object.assign(window.__stage, a);
    Object.assign(window.__stage.in, { mx, my });
  }, [from, Math.round(ux * 100), Math.round(uy * 100)]);
  await t.ticks(4);
  for (const [kind, dx, dy] of threats) await t.put(kind, dx, dy);
  await t.ticks(S.SHOWN);
  const c = { x: from.x + (ux * WAY) / 2, y: from.y + (uy * WAY) / 2 - 5 };
  const cells = [];
  const film = [];
  const take = async (n) => {
    const cell = await t.cell(n ? `tick ${n}` : label, c);
    if (TICKS[hero].includes(n)) cells.push(cell);
    film.push(cell);
  };
  await take(0);
  await t.page.evaluate((vs) => {
    window.__stage.hold = false;
    window.__stage.in.buttons = 2;
    vs.forEach(([, , , vx, vy], i) => Object.assign(window.__scene.sim.state.projectiles[i], { vx, vy }));
  }, threats);
  for (let n = 1; n <= FILM; n++) {
    await t.step(1);
    if (n === 1) await t.page.evaluate(() => Object.assign(window.__stage.in, { mx: 0, my: 0 }));
    await take(n);
  }
  if (!(await t.page.evaluate(() => window.__scene.sim.state.alive))) t.errors.push(`${hero}, ${label}: he died on the stage`);
  await t.close();
  return { cells, film, errors: t.errors };
}

const EIGHT = [['right', 0], ['down-right', 45], ['down', 90], ['down-left', 135], ['left', 180], ['up-left', 225], ['up', 270], ['up-right', 315]];
// an orb that crosses his way behind him, a blade that comes up through it, an orb that comes down on what is ahead of him
const CROSS = [['orb_small', 26, -26, 0, 2.6], ['blade', 52, 34, 0, -2.6], ['orb_small', 97, -34, 0, 1.6], ['orb_armored', -4, -14, 2.2, 0]];

/** The rows of the GIF: right, down-right, down, left, up-left, up, the threats, the wall. */
const FILMED = [0, 1, 2, 4, 5, 6, 8, 10];

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const heroes = process.argv.slice(2).length ? process.argv.slice(2) : ['knight', 'monk'];
  const srv = await L.serve(L.ROOT, 4319);
  const browser = await L.chromium.launch();
  const errors = [];
  try {
    for (const hero of heroes) {
      const row = (label, deg, o) => () => dash(browser, srv.url, hero, label, deg, o);
      const jobs = [
        ...EIGHT.map(([label, deg]) => row(label, deg)),
        row('threats cross it', 0, { threats: CROSS }),
        row('threats, no effects or light', 0, { threats: CROSS, query: `&${L.LOOKS.old}` }),
        row('against a wall', 0, { at: { x: 400, y: 150 } }),
        row('low effects', 0, { settings: { effects: 'low' } }),
      ];
      const rows = [];
      while (jobs.length) rows.push(...(await Promise.all(jobs.splice(0, 12).map((f) => f()))));
      errors.push(...rows.flatMap((r) => r.errors));
      const file = path.join(OUT, hero);
      await S.sheet(browser, file, rows.map((r) => r.cells), 124, 2);
      await S.film(browser, file, FILMED.map((i) => rows[i].film), 124, 2, 160); // (64 colours would lose the violet)
      S.shrink(file);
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
