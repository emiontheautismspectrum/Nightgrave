/**
 * No boss body hides a threat or the hero, in real pixels (src/render/overBoss.ts; the draw order in every pose is
 * tests/over_boss.test.ts). At moments of a fight with each boss a blade or an orb is laid on the body, above, on and below its
 * centre, and the hero into the robe, and the same moment is drawn twice: with the body and without it. No opaque pixel of theirs
 * may differ between the two (so a prop or a label in front of them does not count, only the body does).
 * Writes docs/screenshots/over_boss/<after|before>_<boss>.png (the blade below, on and above the centre; orbs; the hero).
 * Run: node tests-e2e/over_boss.cjs           (its own dev server)
 *      ROOT=<another checkout> NAME=before node tests-e2e/over_boss.cjs   (the same pictures of older code; it only reports)
 */
const fs = require('node:fs');
const path = require('node:path');
const L = require('./fx_lab.cjs');

const OUT = path.join(L.ROOT, 'docs', 'screenshots', 'over_boss');
const NAME = process.env.NAME ?? 'after';
const DATES = { toller: '2026-11-25', thorn: '2026-11-04', lich: '2026-11-17', eye: '2026-11-03' };
/** Where the shots lie, from the sim position (the point they leave from): [kind, dx, dy]. */
const SPOTS = [['blade', 0, -12], ['blade', 0, 0], ['blade', 0, 14], ['blade', 0, 26], ['orb_small', -9, 20], ['orb_large', 9, -6], ['orb_small', 5, 32]];
/** The rows every fight must have shown (the drawn attacks differ from fight to fight; every row is in the unit test). */
const ROWS = { toller: ['idle', 'hit', 'strike', 'death'], thorn: ['idle', 'hit', 'cast', 'sink', 'emerge', 'death'], lich: ['idle', 'hit', 'cast', 'teleport_out', 'teleport_in', 'death'], eye: ['idle', 'hit', 'charge', 'death'] };
const PICTURE = [
  ['blade below the centre', [['blade', 0, 18]], null],
  ['blade on the centre', [['blade', 0, 0]], null],
  ['blade above the centre', [['blade', 0, -12]], null],
  ['orbs on the body', [['orb_small', -6, 24], ['orb_large', 5, 12], ['orb_split', -5, -4], ['rune_shard', 6, -12], ['wraith', 2, 30]], null],
  ['hero 12 px below it', [], [0, 12]],
];

/** In the page, without a tick: lay `shots` and the hero over the boss, draw, count their pixels, put the state back. */
function lay([shots, hero]) {
  const s = window.__scene;
  const st = s.sim.state;
  const b = st.boss;
  const keep = [st.projectiles, st.hero.x, st.hero.y, st.hero.dashStart];
  st.hero.dashStart = -1e9;
  s.driver.advance = () => 0; // (the clock stands: a frame of 0 ms may still owe a tick)
  st.projectiles = shots.map(([kind, dx, dy], i) => ({ id: 9e6 + (window.__n = (window.__n ?? 0) + 1) + i / 100, kind, x: Math.round(b.x) + dx, y: Math.round(b.y) + dy, vx: 0, vy: -1, radius: 4, parryable: kind !== 'blade', born: st.tick - 60, expires: -1, fadeEnd: -1, armor: 0, boss: 0 }));
  if (hero) [st.hero.x, st.hero.y] = [b.x + hero[0], b.y + hero[1]];
  else [st.hero.x, st.hero.y] = [b.x > 240 ? 70 : 410, 220];
  s.draw();
  const sprites = st.projectiles.map((q) => s.orbs.get(q.id));
  for (const q of sprites) (s.tweens.killTweensOf(q), q.setAlpha(1));
  if (hero) sprites.push(s.hero);
  const c = document.querySelector('#game canvas');
  const paint = () => {
    window.__pump(0);
    const o = document.createElement('canvas');
    [o.width, o.height] = [c.width, c.height];
    o.getContext('2d', { willReadFrequently: true }).drawImage(c, 0, 0);
    return o;
  };
  // his pose settles, and the props in front of them fade (Phaser smooths its frame time); nobody has to see that
  s.sys.renderer.render = () => {};
  for (let i = 0; i < 16; i++) window.__pump(0);
  delete s.sys.renderer.render;
  const o = paint();
  const data = (q) => q.getContext('2d').getImageData(0, 0, q.width, q.height).data;
  const bodies = s.children.list.filter((q) => q.frame && /^(eye_sentinel|thorn_mother|toller|lich_king_(?!soulfire))/.test(q.frame.name));
  const cams = bodies.map((q) => q.cameraFilter);
  for (const q of bodies) q.cameraFilter = 0xffff;
  const bare = data(paint());
  bodies.forEach((q, i) => (q.cameraFilter = cams[i]));
  const px = data(o);
  // (a pixel under another of the laid pictures is not the body's fault)
  const owner = new Map();
  for (const q of [...sprites].sort((a, z) => a.depth - z.depth)) {
    const f = q.frame;
    for (let y = 0; y < f.cutHeight; y++)
      for (let x = 0; x < f.cutWidth; x++) {
        const p = s.textures.getPixel(x, y, q.texture.key, f.name);
        if (p?.alpha !== 255) continue;
        const [X, Y] = [Math.round(q.x - q.displayOriginX) + (q.flipX ? f.realWidth - 1 - f.x - x : f.x + x), Math.round(q.y - q.displayOriginY) + f.y + y];
        if (X >= 0 && Y >= 0 && X < o.width && Y < o.height) owner.set(Y * o.width + X, f.name);
      }
  }
  const count = {};
  if (sprites.some((q) => !q.visible || q.alpha < 1)) count.unseen = [0, 1]; // (then the comparison would prove nothing)
  for (const [at, n] of owner) {
    const k = n.replace(/_\d+$/, '').replace(/^(knight|wisp|mage|monk)_.*/, 'hero');
    const e = (count[k] ??= [0, 0]);
    e[1]++;
    if ([0, 1, 2].every((k) => px[at * 4 + k] === bare[at * 4 + k])) e[0]++;
  }
  // the picture: 88 x 96 game px round the boss, four times as large
  const cut = document.createElement('canvas');
  [cut.width, cut.height] = [88 * 4, 96 * 4];
  const cc = cut.getContext('2d');
  cc.imageSmoothingEnabled = false;
  cc.drawImage(o, Math.round(b.x) - 44, Math.round(b.y) - 44, 88, 96, 0, 0, cut.width, cut.height);
  for (const q of st.projectiles) s.parried.add(q.id); // (gone at once, not faded out)
  [st.projectiles, st.hero.x, st.hero.y, st.hero.dashStart] = keep;
  s.draw();
  delete s.driver.advance;
  return { count, png: cut.toDataURL('image/png'), pose: s.bossView.body.frame.name, tick: st.tick };
}

/** From now on the hero cannot be hit (always in the first tick of a dash, on the spot): the fight goes on to its end. */
const spare = async () => {
  const { InputCollector } = await import('/src/render/input.ts');
  InputCollector.prototype.sample = function () {
    const st = this.scene.sim.state;
    st.hero.dashStart = st.tick;
    [st.hero.x, st.hero.y] = [70, 220];
    return { cursor: false, mx: 0, my: 0, buttons: 0 };
  };
};

/** In the page: the cells side by side with their captions. */
async function sheet(cells) {
  const c = document.createElement('canvas');
  [c.width, c.height] = [cells.length * 360 - 8, 384 + 22];
  const x = c.getContext('2d');
  x.fillStyle = '#0b0d12';
  x.fillRect(0, 0, c.width, c.height);
  x.font = '14px monospace';
  for (const [i, [text, src]] of cells.entries()) {
    const im = new Image();
    im.src = src;
    await im.decode();
    x.drawImage(im, i * 360, 22);
    x.fillStyle = '#d9d2c0';
    x.fillText(text, i * 360 + 4, 15);
  }
  return c.toDataURL('image/png').split(',')[1];
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const srv = await L.serve(process.env.ROOT ?? L.ROOT, Number(process.env.PORT) || 4317);
  const browser = await L.chromium.launch();
  let bad = 0;
  await Promise.all(Object.entries(DATES).map(async ([boss, date]) => {
    const t = await L.open(browser, { url: srv.url, ...L.boss(boss, date, 'monk') });
    const sum = {};
    const poses = new Set();
    const add = (r) => {
      poses.add(r.pose.replace(/_\d+$/, ''));
      for (const [k, [a, n]] of Object.entries(r.count)) sum[k] = [(sum[k]?.[0] ?? 0) + a, (sum[k]?.[1] ?? 0) + n];
    };
    await L.run(t.page, 's.boss && s.tick > s.boss.introEnd + 45', 2000);
    const cells = [];
    for (const [text, shots, hero] of PICTURE) {
      const r = await t.page.evaluate(lay, [shots, hero]);
      cells.push([text, r.png]);
      add(r);
    }
    fs.writeFileSync(path.join(OUT, `${NAME}_${boss}.png`), Buffer.from(await t.page.evaluate(sheet, cells), 'base64'));
    // and on through the fight to its end, whatever the body does (a figure under the ground hides nothing)
    await t.page.evaluate(spare);
    let n = 0;
    while (n < 400 && (await L.run(t.page, `!s.boss || (s.tick % 41 === 0 && window.__scene.bossView.body.visible)`, 400)) > 0 && (await t.page.evaluate(() => !!window.__scene.sim.state.boss)))
      add(await t.page.evaluate(lay, [SPOTS, [((n % 5) - 2) * 7, -30 + ((n++ * 7) % 12) * 6]]));
    const want = ROWS[boss];
    const missed = want.filter((r) => ![...poses].some((q) => q.endsWith(`_${r}`)));
    const lost = Object.values(sum).some(([a, n]) => a < n);
    if (lost || t.errors.length || missed.length) bad++;
    console.log(`${lost ? 'HIDDEN' : 'ok    '} ${boss}: ${Object.entries(sum).map(([k, [a, n]]) => `${k} ${((100 * a) / n).toFixed(1)}%`).join(', ')} of the pixels untouched; ${n} moments, ${poses.size} rows of poses${missed.length ? `, NOT SEEN: ${missed}` : ''}${t.errors.length ? ` ERRORS ${t.errors.slice(0, 2).join(' | ')}` : ''}`);
    await t.close();
  }));
  await browser.close();
  srv.stop();
  process.exit(bad && NAME === 'after' ? 1 : 0);
})();
