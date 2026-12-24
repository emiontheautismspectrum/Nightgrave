/**
 * Review pictures of the golden magic shield (src/render/knightShield.ts, FX_V2): docs/screenshots/h2_shield/. Staged on
 * the lab of tests-e2e/fx_lab.cjs (the live look, a fixed seed, clock and dice): the Knight stands on a chosen spot, the
 * director is silenced and the threats are put where they are wanted. tools/shield_sheet.py puts the frames together.
 * Run: node tests-e2e/shield_shots.cjs
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const L = require('./fx_lab.cjs');

/** In the page: the run is a stage (see `window.__stage`). */
async function stage() {
  const { InputCollector } = await import('/src/render/input.ts');
  const { SHIELD } = await import('/src/render/knightShield.ts');
  const S = (window.__stage = { in: { cursor: false, mx: 0, my: 0, buttons: 0 }, shield: SHIELD, x: 240, y: 135 });
  InputCollector.prototype.sample = function () {
    window.__scene = this.scene;
    const s = this.scene.sim.state;
    // only what the stage put there lives (ids from 9000 up)
    s.projectiles = s.projectiles.filter((q) => q.id >= 9000);
    s.telegraphs.length = s.casters.length = s.sigils.length = 0;
    // (he walks on the spot: the pose clock sees the step, the camera does not)
    [s.hero.x, s.hero.y] = [S.x, S.y];
    [this.scene.timing.x, this.scene.timing.y] = [S.x, S.y];
    const i = { ...S.in };
    S.in.buttons = 0;
    return i;
  };
  let id = 9000;
  S.put = (kind, dx, dy, vx = 0, vy = 0) => {
    const s = window.__scene.sim.state;
    s.projectiles.push({ id: id++, kind, x: s.hero.x + dx, y: s.hero.y + dy, vx, vy, radius: kind === 'blade' ? 6 : 4, parryable: kind !== 'blade', born: s.tick - 100, speed: Math.hypot(vx, vy), homing: 0, turnC: 1, turnS: 0, expires: -1, fadeEnd: -1, boss: 0, armor: kind === 'orb_armored' ? 1 : 0, crackedBy: -1, safeUntil: -1 });
  };
}

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'shield-'));
  const srv = await L.serve(L.ROOT, 4317);
  const browser = await L.chromium.launch();
  let fails = 0;
  try {
    const open = async (o = {}) => {
      const p = await L.open(browser, { url: srv.url, date: '2026-11-02T12:00:00Z', query: 'play=1', ...o });
      await p.page.evaluate(stage);
      const t = {
        ...p,
        ticks: async (n) => { for (let i = 0; i < n; i++) await L.run(p.page, 'true', 1); },
        /** Aim at `deg` (0 = right, 90 = down) on the spot, everything else cleared, the parry ready. */
        aim: async (deg, x = 240, y = 135) => {
          await p.page.evaluate(([d, px, py]) => {
            const S = window.__stage;
            Object.assign(S, { x: px, y: py });
            Object.assign(S.in, { mx: Math.round(Math.cos((d * Math.PI) / 180) * 60), my: Math.round(Math.sin((d * Math.PI) / 180) * 60) });
            if (window.__scene) window.__scene.sim.state.projectiles.length = 0;
          }, [deg, x, y]);
          await t.ticks(4);
          await L.run(p.page, 's.tick - s.hero.parryStart > 96', 100);
        },
        put: (...a) => p.page.evaluate((q) => window.__stage.put(...q), a),
        press: () => p.page.evaluate(() => (window.__stage.in.buttons = 1)),
        save: async (name) => fs.writeFileSync(path.join(tmp, `${name}.png`), (await L.shot(p.page)).png),
      };
      await t.ticks(5);
      return t;
    };
    const t = await open();
    for (const d of [0, 45, 90, 135, 180, 225, 270, 315]) {
      await t.aim(d);
      await t.save(`idle-${String(d).padStart(3, '0')}`);
    }
    // threats cross in front of the shield: they fly over it, the shield goes dark round them
    const kinds = [['orb_small', 0], ['rune_shard', 45], ['orb_split', 90], ['wraith', 180], ['orb_armored', 270], ['blade', 0], ['blade', 90], ['blade', 315]];
    for (const [i, [kind, d]] of kinds.entries()) {
      await t.aim(d);
      const a = (d * Math.PI) / 180;
      const [cx, cy] = [Math.cos(a) * 17, -7 + Math.sin(a) * (d < 180 ? 21 : 15)];
      await t.put(kind, Math.round(cx + Math.sin(a) * 2), Math.round(cy - Math.cos(a) * 2));
      await t.ticks(12);
      await t.save(`threat-${i}_${kind}`);
    }
    for (const o of [0.6, 0.7, 0.85]) {
      await t.page.evaluate((v) => (window.__stage.shield.opacity = v), o);
      for (const [i, d] of [0, 90, 270, 45].entries()) {
        await t.aim(d);
        if (i === 3) await t.put('orb_small', 12, 6);
        await t.ticks(12);
        await t.save(`opacity-${Math.round(o * 100)}_${i}`);
      }
    }
    await t.page.evaluate(() => (window.__stage.shield.opacity = 0.85));
    for (const d of [0, 45, 90, 270]) {
      await t.aim(d);
      await t.press();
      for (let i = 1; i <= 16; i++) {
        await t.ticks(1);
        if ([1, 4, 6, 8, 10, 12, 16].includes(i)) await t.save(`parry-${String(d).padStart(3, '0')}_${String(i).padStart(2, '0')}`);
      }
    }
    for (const d of [0, 45, 270]) {
      await t.aim(d);
      const a = (d * Math.PI) / 180;
      await t.put('orb_small', Math.cos(a) * 31, Math.sin(a) * 31, -Math.cos(a) * 1.5, -Math.sin(a) * 1.5);
      await t.press();
      for (let i = 1; i <= 14; i++) {
        await t.ticks(1);
        if (i % 2) await t.save(`bash-${String(d).padStart(3, '0')}_${String(i).padStart(2, '0')}`);
      }
    }
    await t.aim(0);
    await t.press();
    for (let i = 1; i <= 90; i++) {
      await t.ticks(1);
      if ([16, 28, 40, 52, 64, 76, 84, 85].includes(i)) await t.save(`cooldown-${String(i).padStart(3, '0')}`);
    }
    // the lightest and the darkest place of the courtyard, read from the ground picture by tools/shield_sheet.py
    const spots = JSON.parse(execFileSync('python3', [path.join(L.ROOT, 'tools', 'shield_sheet.py'), '--floors'], { encoding: 'utf8' }));
    for (const [name, [x, y]] of Object.entries(spots))
      for (const d of [0, 90]) {
        await t.aim(d, x, y);
        await t.ticks(12);
        await t.save(`floor-${name}_${d}`);
      }
    // the gif: parries of real orbs in four directions, one whiff
    let n = 0;
    for (const [d, hit] of [[0, 1], [90, 1], [180, 1], [315, 1], [45, 0]]) {
      await t.aim(d);
      const a = (d * Math.PI) / 180;
      if (hit) await t.put('orb_small', Math.cos(a) * 52, Math.sin(a) * 52, -Math.cos(a) * 1.5, -Math.sin(a) * 1.5);
      for (let i = 0; i < 44; i++) {
        if (i === 17) await t.press();
        await t.ticks(1);
        if (i % 2) await t.save(`gif-${String(n++).padStart(3, '0')}`);
      }
    }
    if (t.errors.length) throw new Error(t.errors[0]);
    await t.close();
    const f = await open({ phone: true, dpr: 3 });
    for (const [i, act] of [async () => {}, async () => { await f.press(); await f.ticks(3); }].entries()) {
      await f.aim(i ? 45 : 0);
      await f.put('orb_small', i ? 40 : 34, i ? -30 : -26);
      await f.put('blade', -46, 20);
      await f.ticks(12);
      await act();
      await f.save(`phone-${i}`);
    }
    if (f.errors.length) throw new Error(f.errors[0]);
    await f.close();
  } catch (e) {
    console.log(`FAIL ${e.stack}`);
    fails++;
  } finally {
    await browser.close();
    srv.stop();
  }
  if (!fails) console.log(execFileSync('python3', [path.join(L.ROOT, 'tools', 'shield_sheet.py'), tmp], { encoding: 'utf8' }).trim());
  fs.rmSync(tmp, { recursive: true, force: true });
  process.exit(fails ? 1 : 0);
})();
