/**
 * Review sheet of the edge markers (stage U5b): docs/screenshots/fx_v2/markers.png. Pairs before | after of one moment on an
 * iPhone 14 in portrait (390 x 844, DPR 3; the game's own pixels, 2x), both with the effects look (?fx=2): "before" draws
 * the raw list on dark discs (GameScene.drawEdgeMarkers), "after" the clusters. Same seed, same bot, same tick; the
 * moment is the first tick of the "before" run with that many markers. A re-run gives the same pixels.
 * Run: node tests-e2e/marker_shots.cjs [out directory]
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const L = require('./fx_lab.cjs');

const wave = (date, n, hero) => ({ hero, date: `${date}T12:00:00Z`, query: `play=1&wave=${n}` });
/** [name, open() options, when (d.markers = drawn markers, s = the sim state)] */
const SHOTS = [
  ['1wave', wave('2026-11-02', 6, 'wisp'), 'd.markers >= 7'],
  ['2eye', { ...wave('2026-11-03', 3, 'knight') }, 's.boss && d.markers >= 6'],
  ['3thorn', L.boss('thorn', '2026-11-04'), 's.boss && s.walls && s.walls.length && d.markers >= 6'],
  ['4toller', L.boss('toller', '2026-11-25'), 's.boss && d.markers >= 9'],
];

(async () => {
  const keep = process.argv[2];
  const tmp = keep ?? fs.mkdtempSync(path.join(os.tmpdir(), 'markers-'));
  fs.mkdirSync(tmp, { recursive: true });
  const srv = await L.serve(L.ROOT, 4315);
  const browser = await L.chromium.launch();
  let fails = 0;
  const one = async ([name, o, when]) => {
    let at = 0;
    for (const after of [0, 1]) {
      const p = await L.open(browser, { url: srv.url, ...o, phone: true, dpr: 3, query: `${o.query}&fx=2` });
      if (!after) {
        await L.run(p.page, 's.tick >= 1', 60);
        await p.page.evaluate(() => {
          const s = window.__scene;
          s.fx2.markers = (g, list) => (s.drawEdgeMarkers(g, list), list.length);
        });
      }
      const t = await L.run(p.page, after ? `s.tick >= ${at}` : when, 4000);
      if (t <= 0) throw new Error(`${name}: ${t ? `the bot died at ${-t}` : 'the moment never came'}`);
      at = t;
      const f = await L.shot(p.page);
      fs.writeFileSync(path.join(tmp, `${name}-${after}.png`), f.png);
      console.log(`${name} ${after ? 'after ' : 'before'}: tick ${f.d.tick}, ${f.d.markers} markers, ${f.w}x${f.h}`);
      if (p.errors.length) throw new Error(p.errors[0]);
      await p.close();
    }
  };
  try {
    await Promise.all(SHOTS.map((s) => one(s).catch((e) => (console.log(`FAIL ${e.message}`), fails++))));
  } finally {
    await browser.close();
    srv.stop();
  }
  if (!fails) console.log(execFileSync('python3', [path.join(L.ROOT, 'tools', 'fx_sheet.py'), tmp, 'markers'], { encoding: 'utf8' }).trim());
  if (!keep) fs.rmSync(tmp, { recursive: true, force: true });
  process.exit(fails ? 1 : 0);
})();
