/**
 * The review pictures of the boss scene (src/render/bossScene.ts): per boss a strip before | dread | fight | relief of one
 * seeded run, and toller.gif (his intro and the relief). The bot plays, `?relief=1` leaves the boss two attacks.
 * Run: node tests-e2e/boss_scene_shots.cjs [eye|thorn|toller|lich|gif ...]   (default: all, side by side)
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const L = require('./fx_lab.cjs');

const OUT = path.join(L.ROOT, 'docs/screenshots/fx_v2/boss_scene');
const DATES = { eye: '2026-11-03', thorn: '2026-11-04', toller: '2026-11-25', lich: '2026-11-17' };
/** The four moments: nothing yet, the end of the intro, the fight, the relief with the lamps coming back. */
const AT = ['s.tick>=2', 's.boss&&s.tick>=s.boss.start+72', 's.boss&&s.tick>=s.boss.introEnd+100', '!s.boss&&s.breakUntil>0&&s.breakUntil-s.tick<=56'];
/** The GIF: from a condition, so many frames of 8 ticks. */
const CLIPS = [['s.tick>=2', 22], ['s.boss&&s.boss.deathTick>0', 17]];

(async () => {
  const want = process.argv.slice(2);
  const jobs = [...Object.keys(DATES), 'gif'].filter((k) => !want.length || want.includes(k));
  fs.mkdirSync(OUT, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'boss-scene-'));
  const srv = await L.serve(L.ROOT, Number(process.env.PORT ?? 4371));
  const browser = await L.chromium.launch();
  const open = (kind) => {
    const o = L.boss(kind, DATES[kind]);
    return L.open(browser, { url: srv.url, ...o, query: `${o.query}&fx=2&relief=1` });
  };
  const job = async (k) => {
    const p = await open(k === 'gif' ? 'toller' : k);
    const files = [];
    const keep = async () => {
      const r = await L.shot(p.page);
      files.push(path.join(tmp, `${k}-${String(files.length).padStart(3, '0')}.png`));
      fs.writeFileSync(files.at(-1), r.png);
      return r.d;
    };
    if (k !== 'gif') for (const c of AT) {
      await L.run(p.page, c, 3600);
      console.log(k, JSON.stringify((await keep()).fx.scene));
    }
    else for (const [c, n] of CLIPS) {
      let t = await L.run(p.page, c, 3600);
      for (let i = 0; i < n; i++) {
        await keep();
        t += 8;
        await L.run(p.page, `s.tick>=${t}`, 60);
      }
    }
    if (p.errors.length) throw new Error(`${k}: ${p.errors[0]}`);
    await p.close();
    execFileSync('python3', [path.join(L.ROOT, 'tools/fx_sheet.py'), '--boss-scene', k, ...files], { stdio: 'inherit' });
  };
  try {
    const queue = [...jobs];
    await Promise.all([0, 1, 2].map(async () => { for (let k = queue.shift(); k; k = queue.shift()) await job(k); }));
  } finally {
    await browser.close();
    srv.stop();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
})().catch((e) => { console.error(e); process.exit(1); });
