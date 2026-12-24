/**
 * Review sheets of FX_V2 (docs/screenshots/fx_v2/): without | with the effects (both without the light layer), the moments of tests-e2e/fx_lab.cjs on a desktop and a
 * 390 x 844 phone, and fx_v2.gif (a PERFECT parry, a dash, a boss intro). The clock, the seeds, the bot and the page's
 * random source are fixed, so a re-run gives the same pixels. tools/fx_sheet.py puts the frames together.
 * Run: node tests-e2e/fx_shots.cjs
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const L = require('./fx_lab.cjs');

const SHOTS = ['run', 'parry', 'pickup', 'dash', 'eye', 'thorn', 'toller', 'lich', 'gameover'];
const PHONE = ['run', 'eye', 'thorn', 'gameover'];
/** GIF clips: [name, moment, the condition that starts it, frames of 3 ticks]. */
const CLIPS = [
  ['a_parry', 'parry', 's.tick >= 160', 18],
  ['b_dash', 'dash', 's.tick >= 1464', 18],
  ['c_intro', 'thorn', 's.boss && s.tick >= s.boss.start', 30],
];

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fx_v2-'));
  const srv = await L.serve(L.ROOT, 4314);
  const browser = await L.chromium.launch();
  let fails = 0;
  const jobs = [];
  for (const phone of [false, true])
    for (const n of phone ? PHONE : SHOTS)
      for (const fx of [0, 1])
        jobs.push(async () => {
          const p = await L.playTo(browser, srv.url, L.MOMENTS.find((m) => m[0] === n), { phone, query: fx ? L.LOOKS.fx : L.LOOKS.old });
          const f = await L.shot(p.page);
          fs.writeFileSync(path.join(tmp, `${phone ? 'phone' : 'desktop'}-${n}-${fx}.png`), f.png);
          if (p.errors.length) throw new Error(p.errors[0]);
          await p.close();
        });
  for (const [name, moment, start, frames] of CLIPS)
    jobs.push(async () => {
      const p = await L.open(browser, { url: srv.url, ...L.MOMENTS.find((m) => m[0] === moment)[1], query: `${L.MOMENTS.find((m) => m[0] === moment)[1].query}&${L.LOOKS.fx}` });
      if ((await L.run(p.page, start, 3000)) <= 0) throw new Error(`${name} never started`);
      for (let i = 0; i < frames; i++) {
        const f = await L.shot(p.page, 1000 / 60);
        fs.writeFileSync(path.join(tmp, `gif-${name}-${String(i).padStart(3, '0')}-${Math.round(f.d.x)}-${Math.round(f.d.y)}.png`), f.png);
        await L.run(p.page, 'true', 1);
        await L.run(p.page, 'true', 1);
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
  if (!fails) console.log(execFileSync('python3', [path.join(L.ROOT, 'tools', 'fx_sheet.py'), tmp], { encoding: 'utf8' }).trim());
  fs.rmSync(tmp, { recursive: true, force: true });
  process.exit(fails ? 1 : 0);
})();
