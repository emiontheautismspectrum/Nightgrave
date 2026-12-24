/**
 * Before | after of the softer effects (the small glow under a threat in place of the dark rim, calmer pickups): the live
 * look, the same seed, bot and tick in ANOTHER checkout (left) and in this one (right), cut out and enlarged 3x, nearest
 * neighbour, to docs/screenshots/softer_fx/. Both must play the SAME RULES (the runs are compared). Writes nothing else.
 * Run: node tests-e2e/softer_fx_shots.cjs <checkout before the change>
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const L = require('./fx_lab.cjs');

const OUT = path.join(L.ROOT, 'docs', 'screenshots', 'softer_fx');
/** [file, open() options, the tick, the centre of the cut (null: where the run's pickup lies or lay), width, height] */
const SHOTS = [
  // eight violet shots and two blades over the moon pool in the middle
  ['1_threats', { ...L.day('2026-11-04'), query: 'play=1&wave=6' }, 381, [240, 135], 200, 120],
  ['2_slow_time_lying', L.day('2026-11-10'), 1248, null, 120, 80],
  ['3_slow_time_appears', L.day('2026-11-10'), 1207, null, 120, 80],
  ['4_double_score_lying', L.day('2026-11-02'), 1248, null, 120, 80],
  // (the bot takes it at tick 1399)
  ['5_double_score_taken', L.day('2026-11-02'), 1406, null, 120, 80],
];

/** Cuts both frames at the same place, enlarges them 3x and puts them side by side. */
const PAIR = `
import sys
from PIL import Image
out, x, y, w, h = sys.argv[1], *map(int, sys.argv[2:6])
a, b = [Image.open(f).convert("RGB").crop((x, y, x + w, y + h)).resize((w * 3, h * 3), Image.NEAREST) for f in sys.argv[6:8]]
sheet = Image.new("RGB", (w * 6 + 6, h * 3), (217, 210, 192))
sheet.paste(a, (0, 0))
sheet.paste(b, (w * 3 + 6, 0))
sheet.save(out, optimize=True)
`;

(async () => {
  const other = process.argv[2];
  if (!other) throw new Error('usage: node tests-e2e/softer_fx_shots.cjs <checkout before the change>');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'softer_fx-'));
  fs.mkdirSync(OUT, { recursive: true });
  const srv = await Promise.all([L.serve(path.resolve(other), 4318), L.serve(L.ROOT, 4319)]);
  const browser = await L.chromium.launch();
  try {
    for (const [name, o, tick, centre, w, h] of SHOTS) {
      const got = [];
      for (const side of [0, 1]) {
        const p = await L.open(browser, { url: srv[side].url, ...o });
        // where the pickup is: kept on every tick, so that it is known after it is taken
        const t = await L.run(p.page, `(s.pickup && (window.__at = [s.pickup.x, s.pickup.y]), s.tick >= ${tick})`, tick + 60);
        if (t !== tick) throw new Error(`${name}: tick ${t}, not ${tick}`);
        const f = await L.shot(p.page);
        const state = await p.page.evaluate(() => {
          const s = window.__scene.sim.state;
          return JSON.stringify([s.tick, s.hero, s.projectiles, s.pickup]);
        });
        const at = await p.page.evaluate(() => window.__at);
        if (p.errors.length) throw new Error(`${name}: ${p.errors[0]}`);
        await p.close();
        const file = path.join(tmp, `${name}-${side}.png`);
        fs.writeFileSync(file, f.png);
        got.push({ file, state, at });
      }
      if (got[0].state !== got[1].state) throw new Error(`${name}: the two runs differ`);
      const [cx, cy] = centre ?? got[1].at;
      const x = Math.max(0, Math.min(480 - w, Math.round(cx - w / 2)));
      const y = Math.max(0, Math.min(270 - h, Math.round(cy - h / 2)));
      execFileSync('python3', ['-c', PAIR, path.join(OUT, `${name}.png`), x, y, w, h, got[0].file, got[1].file].map(String));
      console.log(`${name}.png: tick ${tick}, ${w}x${h} at ${x},${y}`);
    }
  } finally {
    await browser.close();
    for (const s of srv) s.stop();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
})();
