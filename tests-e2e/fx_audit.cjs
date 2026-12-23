/**
 * Pixel audit of FX_V2: the same run is played twice by the same bot, without and with `?fx=2`, and the two canvases are
 * compared around every threat, telegraph and the hero (their masks come from the atlas frames themselves):
 *  - own pixels: no opaque pixel of a threat, a telegraph or the hero may look different (nothing covers it, nothing
 *    tints it). Next to a pickup the layer lifts threats over props, so there they must only be at least as true (the same
 *    where a crow of the gallows sat over one: the boss scene sends the crows away);
 *  - contrast: body (the pixels of its signal colour) against the 3 px ring round it, the WCAG ratio of
 *    tools/check_readability.py: on >= its threshold
 *    (violet 3.0, red 2.5) or within 5% of the old look at the line; where the old look is already below it (over a prop)
 *    it may lose at most 15%, and the share of threats below the threshold stays under the tool's goal (violet 10%, red 25%).
 * What a prop covers that is more translucent now (it lies over the golden shield) may only become truer too.
 * The pixels under the Knight's old arc (drawn over everything) are left out: the golden shield took its place.
 * Run: node tests-e2e/fx_audit.cjs [names]   (starts its own dev server; writes nothing)
 * The light layer (docs/LIGHT_V2.md) instead of the effects: LOOK=light=1, both together: LOOK='light=1&fx=2'.
 */
const L = require('./fx_lab.cjs');

const LOOK = process.env.LOOK || 'fx=2';
const STEP = 37; // sampled ticks: a prime, so that no animation stays in phase
const RUNS = [
  ['run', L.day('2026-11-02'), 1500],
  ['wisp', L.day('2026-11-04', { hero: 'wisp' }), 1500],
  ['late', { ...L.day('2026-11-05'), query: 'play=1&wave=6' }, 900],
  ['eye', { ...L.day('2026-11-03'), query: 'play=1&wave=3' }, 1000],
  ['thorn', L.boss('thorn', '2026-11-04'), 1100],
  ['toller', L.boss('toller', '2026-11-25'), 1100],
  ['lich', L.boss('lich', '2026-11-17'), 1100],
  // FEATURES.newHeroes (dark): the palm and the ward are drawn in both looks, here with the layer round them
  ['mage', { ...L.day('2026-11-04'), query: 'play=1&flags=newHeroes&hero=mage' }, 1500],
  ['monk', { ...L.day('2026-11-05'), query: 'play=1&flags=newHeroes&hero=monk' }, 1500],
];

/** In the page: the objects to check with their opaque pixels, the popup boxes, and the canvas. */
function look() {
  window.__pump(1000 / 60);
  const c = document.querySelector('#game canvas');
  const o = document.createElement('canvas');
  [o.width, o.height] = [c.width, c.height];
  const cx = o.getContext('2d', { willReadFrequently: true });
  cx.drawImage(c, 0, 0);
  const s = window.__scene;
  const VIOLET = /^(orb_|rune_shard|wraith_|hex_knot)/;
  const RED = /^(blade_|blood_sigil|briar_)/;
  const TELE = /^(rune_glow_|root_bloom|portal_ignite|altar_flame_tele|forest_eyes|bone_hand|grasp_crack|chain_|lich_king_soulfire|bell_ring|shade_|stalker_)/;
  const masks = (window.__masks ??= {});
  const items = [];
  for (const q of s.children.list) {
    if (!q.visible || !q.frame || q.alpha < 1 || q.angle || q.scaleX !== 1 || q.scaleY !== 1 || q.depth < 3) continue;
    const n = q.frame.name;
    const kind = VIOLET.test(n) ? 'violet' : RED.test(n) ? 'red' : TELE.test(n) ? 'tele' : /^(knight|wisp|mage|monk)_/.test(n) && q.depth > 9 ? 'hero' : null;
    if (!kind) continue;
    const key = `${n}|${q.flipX}`;
    if (!masks[key]) {
      const f = q.frame;
      const m = [];
      for (let y = 0; y < f.cutHeight; y++)
        for (let x = 0; x < f.cutWidth; x++) {
          const p = s.textures.getPixel(x, y, q.texture.key, n);
          if (p && p.alpha === 255) m.push([q.flipX ? f.realWidth - 1 - (x + f.x) : x + f.x, y + f.y, p.red, p.green, p.blue]);
        }
      masks[key] = m;
    }
    items.push({ n, kind, x: Math.round(q.x - q.displayOriginX), y: Math.round(q.y - q.displayOriginY), m: key, d: q.depth, fw: q.width, fh: q.height });
  }
  // hazards drawn in code: points on the beams, the rings (outside their gaps) and the wind-up lines
  const lines = [];
  const at = (x, y) => lines.push([Math.round(x), Math.round(y)]);
  const S = s.sim.state;
  for (const b of S.beams) for (let d = 30; d < b.length; d += 3) at(b.x + b.dirX * d, b.y + b.dirY * d);
  for (const g of S.rings ?? []) for (let a = 0; a < 6.28; a += 3 / Math.max(6, g.r)) if (!g.gaps.some((q) => Math.cos(a) * q.x + Math.sin(a) * q.y > q.cos - 0.12)) at(g.x + Math.cos(a) * g.r, g.y + Math.sin(a) * g.r);
  const A = S.boss?.attack;
  if (A && S.tick >= A.windStart && S.tick <= A.fire && /^(beam|pendulum|lash)$/.test(A.pattern)) for (let d = 30; d < 130; d += 2) at(S.boss.x + A.dirX * d, S.boss.y + A.dirY * d);
  const labels = s.children.list.filter((q) => q.type === 'BitmapText' && q.visible && q.depth === 1007).map((q) => { const b = q.getBounds(); return [b.x - 1, b.y - 1, b.right + 1, b.bottom + 1]; });
  const st = s.sim.state;
  // the old look lays the violet arc of the Knight OVER everything, the golden shield of the layer lies under it: where
  // the old arc covered a pixel the two looks cannot be equal (window.__nightgrave.arc: the arc as drawn)
  const drawn = window.__nightgrave?.arc;
  const arc = drawn && !drawn.shield ? s.arcPx.slice(0, drawn.pixels * 2) : [];
  return { arc, tick: st.tick, alive: st.alive, w: o.width, h: o.height, px: (() => { const d = cx.getImageData(0, 0, o.width, o.height).data; let b = ''; for (let i = 0; i < d.length; i += 0x8000) b += String.fromCharCode(...d.subarray(i, i + 0x8000)); return btoa(b); })(), items, lines, labels, masks: Object.fromEntries(items.map((i) => [i.m, masks[i.m]])),
    props: s.props.map((q) => [q.x0, q.y0, q.x1, q.y1, q.s.alpha]),
    crows: s.children.list.filter((q) => q.frame && /^crow_/.test(q.frame.name)).map((q) => [q.x, q.y]),
    pickup: st.pickup && [st.pickup.x, st.pickup.y], score: st.score };
}

const lin = Array.from({ length: 256 }, (_, i) => (i / 255 <= 0.03928 ? i / 255 / 12.92 : ((i / 255 + 0.055) / 1.055) ** 2.4));
const lum = (v) => 0.2126 * lin[v & 255] + 0.7152 * lin[(v >> 8) & 255] + 0.0722 * lin[(v >> 16) & 255];

/** The body of a threat = its pixels of the signal colour, as in tools/check_readability.py. */
const HUE = { violet: 0x9b6bff, red: 0xd12b3a };

(async () => {
  const only = process.argv.slice(2);
  const srv = await L.serve(L.ROOT, Number(process.env.PORT) || 4313);
  const browser = await L.chromium.launch();
  const bad = [];
  const sum = { frames: 0, objects: 0, pixels: 0, violet: [9, 9], red: [9, 9], near: 0, lines: 0, share: { violet: [0, 0, 0], red: [0, 0, 0] }, kinds: new Set() };
  const audit = (name, off, on) => {
    sum.frames++;
    const at = `${name}@${on.tick}`;
    if (off.tick !== on.tick || off.score !== on.score) return void bad.push(`${at}: the runs differ (${off.tick} / ${on.tick})`);
    const { w, h } = on;
    const covered = (x, y) => [...off.labels, ...on.labels].some((b) => x >= b[0] && x < b[2] && y >= b[1] && y < b[3]);
    const arced = new Uint8Array(w * h);
    if (!on.arc.length) for (let i = 0; i < off.arc.length; i += 2) if (off.arc[i] >= 0 && off.arc[i] < w && off.arc[i + 1] >= 0 && off.arc[i + 1] < h) arced[off.arc[i + 1] * w + off.arc[i]] = 1;
    const whole = new Uint8Array(w * h);
    for (const it of on.items) for (const [mx, my] of on.masks[it.m]) if (it.x + mx >= 0 && it.x + mx < w && it.y + my >= 0 && it.y + my < h) whole[(it.y + my) * w + it.x + mx] = 1;
    for (const [x, y] of on.lines) {
      if (x < 0 || y < 18 || x >= w || y >= h || covered(x, y) || arced[y * w + x]) continue;
      const [a, z] = [on.px[y * w + x], off.px[y * w + x]];
      if ((z & 255) < 90 || (z & 255) < 2 * ((z >> 8) & 255)) continue; // not red here (under a prop, between two dots)
      sum.lines++;
      if (a !== z) bad.push(`${at}: a red line or ring changed at ${x},${y}`);
    }
    for (const it of on.items) {
      const mask = on.masks[it.m];
      const near = on.pickup && Math.abs(it.x + 8 - on.pickup[0]) < 40 && Math.abs(it.y + 8 - on.pickup[1]) < 40;
      let diff = 0;
      let seen = 0;
      let errOn = 0;
      let errOff = 0;
      const body = [0, 0, 0];
      const own = new Set();
      for (const [mx, my, r, g, b] of mask) {
        const [x, y] = [it.x + mx, it.y + my];
        own.add(y * w + x);
        if (x < 0 || y < 18 || x >= w || y >= h || covered(x, y) || arced[y * w + x]) continue;
        const [a, z] = [on.px[y * w + x], off.px[y * w + x]];
        seen++;
        if (a !== z) diff++;
        const e = (v) => Math.abs((v & 255) - r) + Math.abs(((v >> 8) & 255) - g) + Math.abs(((v >> 16) & 255) - b);
        errOn += e(a);
        errOff += e(z);
        if ((r << 16) + (g << 8) + b === HUE[it.kind]) {
          body[0] += lum(a);
          body[1] += lum(z);
          body[2]++;
        }
      }
      if (seen < 8) continue;
      sum.objects++;
      sum.pixels += seen;
      sum.kinds.add(it.n.replace(/_\d+$/, ''));
      if (near) sum.near++;
      // the crows of the gallows leave when a boss comes (the boss scene): what they covered may only become truer
      const crow = off.crows.some(([x, y]) => x < it.x + it.fw && x + 8 > it.x && y < it.y + it.fh && y + 6 > it.y);
      // a prop over the golden shield is translucent, as one over the hero: what it covered may only become truer
      const bared = on.props.some(([x0, y0, x1, y1, a], i) => a < off.props[i][4] && x0 < it.x + it.fw && x1 > it.x && y0 < it.y + it.fh && y1 > it.y);
      if (near ? errOn > errOff * 1.02 + 6 * seen : crow || bared ? errOn > errOff : diff) bad.push(`${at}: ${it.n} at ${it.x},${it.y}: ${diff} of ${seen} own pixels changed`);
      if ((it.kind !== 'violet' && it.kind !== 'red') || !body[2]) continue;
      // the ring: 3 px round the silhouette, without other objects and popups
      const ring = new Set();
      for (const i of own) for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) ring.add(i + dy * w + dx);
      const sums = [0, 0, 0];
      for (const i of ring) {
        const [x, y] = [((i % w) + w) % w, Math.floor(i / w)];
        if (own.has(i) || y < 18 || y >= h || whole[i] || covered(x, y) || arced[i]) continue;
        sums[0] += lum(on.px[i]);
        sums[1] += lum(off.px[i]);
        sums[2]++;
      }
      if (sums[2] < 12) continue;
      const ratio = (k) => {
        const [a, b] = [body[k] / body[2] + 0.05, sums[k] / sums[2] + 0.05];
        return Math.max(a, b) / Math.min(a, b);
      };
      const [cOn, cOff] = [ratio(0), ratio(1)];
      const need = it.kind === 'violet' ? 3 : 2.5;
      const inside = own.size && it.x >= 48 && it.y >= 27 && it.x + it.fw <= 432 && it.y + it.fh <= 243; // as the tool: whole in the arena
      if (!inside) continue;
      const t = sum.share[it.kind];
      t[0]++;
      if (cOff < need) t[1]++;
      if (cOn < need) t[2]++;
      if (process.env.CROSS && cOn < need && cOff >= need) console.log(`cross ${at}: ${it.n} at ${it.x},${it.y} ${cOff.toFixed(2)} -> ${cOn.toFixed(2)}`);
      if (cOff >= need) sum[it.kind] = [Math.min(sum[it.kind][0], cOff), Math.min(sum[it.kind][1], cOn)];
      if (cOn < Math.min(need, cOff * (cOff >= need ? 0.95 : 0.85))) bad.push(`${at}: ${it.n} at ${it.x},${it.y}: contrast ${cOff.toFixed(2)} -> ${cOn.toFixed(2)}`);
    }
  };
  const jobs = RUNS.filter((r) => !only.length || only.includes(r[0]));
  const worker = async () => {
    for (let j = jobs.shift(); j; j = jobs.shift()) {
      const [name, o, end] = j;
      try {
        const [a, b] = await Promise.all(['', LOOK].map((q) => L.open(browser, { url: srv.url, ...o, query: `${o.query}${q && `&${q}`}` })));
        let n = 0;
        for (let t = 20; t < end; t += STEP) {
          const [ta, tb] = await Promise.all([a, b].map((p) => L.run(p.page, `s.tick >= ${t}`, STEP + 60)));
          if (ta < t || tb < t) break; // the bot died
          const [x, y] = await Promise.all([a, b].map((p) => p.page.evaluate(look)));
          for (const q of [x, y]) q.px = new Uint32Array(new Uint8Array(Buffer.from(q.px, 'base64')).buffer);
          audit(name, x, y);
          n++;
        }
        for (const p of [a, b]) {
          if (p.errors.length) bad.push(`${name}: ${p.errors[0]}`);
          await p.close();
        }
        console.log(`${name}: ${n} frames`);
        if (n < 10) bad.push(`${name}: only ${n} frames`);
      } catch (e) {
        bad.push(`${name}: ${e.message}`);
      }
    }
  };
  try {
    await Promise.all([worker(), worker(), worker()]);
  } finally {
    await browser.close();
    srv.stop();
  }
  const f = (v) => `${v[0].toFixed(2)} -> ${v[1].toFixed(2)}`;
  console.log(`${sum.frames} frames, ${sum.objects} objects (${sum.near} near a pickup), ${sum.pixels} own pixels, ${sum.lines} points on red lines and rings; worst contrast off -> on: violet ${f(sum.violet)}, red ${f(sum.red)}`);
  console.log(`seen: ${[...sum.kinds].sort().join(', ')}`);
  for (const [k, goal] of [['violet', 0.1], ['red', 0.25]]) {
    const [n, a, b] = sum.share[k];
    console.log(`${k}: ${n} in the arena, below the target ${a} -> ${b} (${((100 * b) / Math.max(1, n)).toFixed(1)}%, goal < ${100 * goal}%)`);
    if (n && b / n >= goal) bad.push(`${k}: too many below the target`);
  }
  for (const l of bad.slice(0, 25)) console.log(`FAIL ${l}`);
  console.log(bad.length ? `FX AUDIT: ${bad.length} FAILED` : 'FX AUDIT: OK');
  process.exit(bad.length ? 1 : 0);
})();
