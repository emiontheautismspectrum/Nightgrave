/**
 * Before | after of a change to the effects look (written for stage U5c, the author's five corrections): the same seeds, bot
 * and ticks in ANOTHER checkout and in this one, the effects without the light. Both must play the SAME RULES (the ticks are
 * compared). tools/fx_sheet.py writes docs/screenshots/fx_v2/polish_<file>.png (left = before).
 * Run: node tests-e2e/fx_polish_shots.cjs <checkout before the change> [--keep dir] [files]
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const L = require('./fx_lab.cjs');

const d1 = L.day('2026-11-02');
const HERO = 's.hero';
/** [file, open() options, when to stop, frames after that, the centre of the picture (null = the whole screen), w, h, zoom] */
const SHOTS = [
  // 1. no red on a boss wave: the intro, the fight, a grasp
  ['1_no_red', L.boss('toller', '2026-11-25'), 's.boss', 70, null, 480, 270, 1],
  ['1_no_red', L.boss('lich', '2026-11-17'), 's.boss', 70, null, 480, 270, 1],
  ['1_no_red', { ...L.boss('lich', '2026-11-17'), query: `${L.boss('lich', '2026-11-17').query}&attack=grasp` }, 's.boss && s.boss.attack && s.tick >= s.boss.attack.windStart + 14', 0, null, 480, 270, 1],
  // 2. a full screen of threats
  ['2_glows', { ...L.day('2026-11-02'), query: 'play=1&wave=8' }, 's.projectiles.length >= 22', 10, null, 480, 270, 1],
  ['2_glows', { ...L.day('2026-11-02'), query: 'play=1&wave=8' }, 's.projectiles.length >= 22', 10, HERO, 160, 90, 3],
  // 3. a parry beside a rune (8 and 18 ticks after it)
  ['3_rune', d1, 's.tick >= 169', 8, '{ x: 225, y: 104 }', 150, 84, 3],
  ['3_rune', d1, 's.tick >= 226', 14, '{ x: 250, y: 172 }', 150, 84, 3],
  // 4. the Wisp's dash (three moments of one)
  ...[4, 9, 14].map((k) => ['4_wisp_dash', L.day('2026-11-02', { hero: 'wisp' }), 's.hero.dashStart >= 0 && s.tick - s.hero.dashStart === 1', k, HERO, 160, 90, 3]),
  // 5. the combat effects at their new size
  ['5_sizes', d1, "s.events.some((e) => e.type === 'parry_hit' && e.perfect)", 12, HERO, 160, 110, 3],
  ['5_sizes', d1, 's.hero.dashStart >= 0 && s.tick - s.hero.dashStart === 1', 12, HERO, 160, 110, 3],
  ['5_sizes', d1, 's.pickup', 6, 's.pickup', 160, 110, 3],
  ['5_sizes', d1, "s.events.some((e) => e.type === 'pickup_take')", 8, HERO, 160, 110, 3],
  ['5_bosses', L.boss('toller', '2026-11-25'), 's.boss', 30, null, 480, 270, 1],
  ['5_bosses', L.boss('thorn', '2026-11-04'), 's.boss && s.boss.attack && s.boss.attack.tpIn > s.boss.attack.tpOut && s.tick >= s.boss.attack.tpIn - 3', 0, null, 480, 270, 1],
  ['5_bosses', { ...L.boss('lich', '2026-11-17'), query: `${L.boss('lich', '2026-11-17').query}&attack=soulfire` }, 's.boss && s.boss.attack && s.tick >= s.boss.attack.windStart + 20', 0, null, 480, 270, 1],
  ['5_bosses', L.boss('toller', '2026-11-25'), "s.events.some((e) => e.type === 'boss_ring')", 6, null, 480, 270, 1],
  // the arrival, the soulfire and the first stage of a grasp, close up
  ['5_moves', L.boss('toller', '2026-11-25'), "s.events.some((e) => e.type === 'boss_teleport')", 8, 's.boss', 160, 110, 3],
  ['5_moves', { ...L.boss('lich', '2026-11-17'), query: `${L.boss('lich', '2026-11-17').query}&attack=soulfire` }, 's.boss && s.boss.attack && s.tick >= s.boss.attack.windStart + 24', 0, 's.boss', 160, 110, 3],
  ['5_moves', { ...L.boss('lich', '2026-11-17'), query: `${L.boss('lich', '2026-11-17').query}&attack=grasp` }, 's.boss && s.boss.attack && s.tick >= s.boss.attack.windStart + 4', 0, '{ x: s.boss.attack.points[0][0], y: s.boss.attack.points[0][1] }', 160, 110, 3],
];

(async () => {
  const args = process.argv.slice(2);
  const ki = args.indexOf('--keep');
  const keep = ki >= 0 ? args.splice(ki, 2)[1] : null;
  const other = args.shift();
  if (!other) throw new Error('usage: node tests-e2e/fx_polish_shots.cjs <checkout before the change> [--keep dir] [files]');
  const tmp = keep ?? fs.mkdtempSync(path.join(os.tmpdir(), 'fx_polish-'));
  fs.mkdirSync(tmp, { recursive: true });
  const srv = await Promise.all([L.serve(path.resolve(other), 4316), L.serve(L.ROOT, 4317)]);
  const browser = await L.chromium.launch();
  let fails = 0;
  const jobs = SHOTS.map((s, i) => [s, i]).filter(([s]) => !args.length || args.includes(s[0]));
  const worker = async () => {
    for (let j = jobs.shift(); j; j = jobs.shift()) {
      const [[file, o, when, after, centre, w, h, zoom], i] = j;
      try {
        const got = [];
        for (const side of [0, 1]) {
          const p = await L.open(browser, { url: srv[side].url, ...o, query: `${o.query}&fx=2&light=0` });
          const t = await L.run(p.page, when, 3600);
          if (t <= 0) throw new Error(`the moment never came (${when})`);
          if (after) await L.run(p.page, 'false', after);
          const f = await L.shot(p.page);
          const at = centre && (await p.page.evaluate((c) => new Function('s', `const p = ${c}; return p ? [p.x, p.y] : null;`)(window.__scene.sim.state), centre));
          if (p.errors.length) throw new Error(p.errors[0]);
          await p.close();
          got.push([f, at]);
        }
        if (got[0][0].d.tick !== got[1][0].d.tick) throw new Error(`different ticks: ${got[0][0].d.tick} / ${got[1][0].d.tick}`);
        console.log(`${file} ${i}: tick ${got[1][0].d.tick}`);
        const at = got[1][1] ?? got[0][1];
        got.forEach(([f], side) => fs.writeFileSync(path.join(tmp, `polish-${file}-${String(i).padStart(2, '0')}-${zoom}-${side}.png`), f.png));
        if (at) {
          const x = Math.max(0, Math.min(480 - w, Math.round(at[0] - w / 2)));
          const y = Math.max(0, Math.min(270 - h, Math.round(at[1] - h / 2)));
          const crop = 'import sys\nfrom PIL import Image\nx,y,w,h=map(int,sys.argv[1:5])\nfor f in sys.argv[5:]: Image.open(f).convert("RGB").crop((x,y,x+w,y+h)).save(f)';
          execFileSync('python3', ['-c', crop, x, y, w, h, ...[0, 1].map((side) => path.join(tmp, `polish-${file}-${String(i).padStart(2, '0')}-${zoom}-${side}.png`))].map(String));
        }
      } catch (e) {
        console.log(`FAIL ${file} ${i}: ${e.message}`);
        fails++;
      }
    }
  };
  try {
    await Promise.all([worker(), worker(), worker()]);
  } finally {
    await browser.close();
    for (const s of srv) s.stop();
  }
  if (!fails) console.log(execFileSync('python3', [path.join(L.ROOT, 'tools', 'fx_sheet.py'), tmp, 'polish'], { encoding: 'utf8' }).trim());
  if (!keep) fs.rmSync(tmp, { recursive: true, force: true });
  process.exit(fails ? 1 : 0);
})();
