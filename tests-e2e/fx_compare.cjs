/**
 * The same look in two checkouts, pixel by pixel: the same moments (tests-e2e/fx_lab.cjs `MOMENTS`: title, run, parry, pickup,
 * dash, the bosses, game over; desktop and a 390x844 phone) are played by the same bot at the same ticks in THIS checkout
 * and in another one (a worktree with its node_modules), and the two game canvases must be identical.
 * By default THIS side has every switch of 0.11.0 off (`?flags=dark&fx=0&light=0`) and the other one is a checkout of 0.10.0
 * as it is: nothing but the switches changed what the game looks like. (Then the Thorn Mother and the Toller are left out, they
 * are not in those rules, and the Lich may differ: his old art is gone from the atlas. The atlas is packed anew without it, so a
 * few pixels of a zoomed background may be rounded to the neighbour: up to 40 pixels, each at most 8 / 255 off, pass.)
 * Run: git worktree add ../ng-0.10.0 9fc51c9 && (cd ../ng-0.10.0 && npm ci) && node tests-e2e/fx_compare.cjs ../ng-0.10.0
 * Options: --out <dir> also writes this checkout's frames there; names (e.g. `run toller`) limit the moments; OURS / THEIRS
 * (environment) = the query of each side: OURS= THEIRS= compares two builds as players see them (a render refactor).
 */
const fs = require('node:fs');
const path = require('node:path');
const L = require('./fx_lab.cjs');

/** How many pixels of two PNGs differ, and by how much at most (of 255, any channel). */
const difference = (page, a, b) =>
  page.evaluate(async (two) => {
    const data = [];
    for (const b64 of two) {
      const i = new Image();
      i.src = `data:image/png;base64,${b64}`;
      await i.decode();
      const c = document.createElement('canvas');
      [c.width, c.height] = [i.width, i.height];
      const g = c.getContext('2d');
      g.drawImage(i, 0, 0);
      data.push(g.getImageData(0, 0, c.width, c.height).data);
    }
    let [n, max] = [0, 0];
    for (let k = 0; k < data[0].length; k += 4) {
      const d = Math.max(...[0, 1, 2].map((q) => Math.abs(data[0][k + q] - data[1][k + q])));
      if (d) [n, max] = [n + 1, Math.max(max, d)];
    }
    return { n, max };
  }, [a.toString('base64'), b.toString('base64')]);

(async () => {
  const args = process.argv.slice(2);
  const oi = args.indexOf('--out');
  const out = oi >= 0 ? args.splice(oi, 2)[1] : null;
  const other = args.shift();
  if (!other) throw new Error('usage: node tests-e2e/fx_compare.cjs <checkout of main> [--out dir] [moments]');
  const { OURS, THEIRS } = process.env;
  const old = OURS === undefined && THEIRS === undefined;
  const moments = L.MOMENTS.filter((m) => (args.length ? args.includes(m[0]) : !old || !['thorn', 'toller'].includes(m[0])));
  const looks = [OURS ?? `flags=dark&${L.LOOKS.old}`, THEIRS ?? ''];
  if (out) fs.mkdirSync(out, { recursive: true });
  const [a, b] = await Promise.all([L.serve(L.ROOT, 4311), L.serve(path.resolve(other), 4312)]);
  const browser = await L.chromium.launch();
  const blank = await browser.newPage();
  let fails = 0;
  const jobs = moments.flatMap((m) => [false, true].map((phone) => [m, phone]));
  const worker = async () => {
    for (let j = jobs.shift(); j; j = jobs.shift()) {
      const [m, phone] = j;
      const name = `${m[0]}${phone ? '_phone' : ''}`;
      const shots = [];
      try {
        for (const [i, s] of [a, b].entries()) {
          // (his own skin changes nothing, but makes both sides a preview run: the tag in the HUD)
          const p = await L.playTo(browser, s.url, m, { phone, query: [looks[i], `skin=${m[1].hero ?? 'knight'}`].filter(Boolean).join('&') });
          shots.push(await L.shot(p.page));
          if (p.errors.length) throw new Error(p.errors[0]);
          await p.close();
        }
        const same = shots[0].png.equals(shots[1].png) && shots[0].w === shots[1].w;
        if (out) {
          fs.writeFileSync(path.join(out, `${name}.png`), shots[0].png);
          if (!same) fs.writeFileSync(path.join(out, `${name}_other.png`), shots[1].png);
        }
        const d = same ? { n: 0, max: 0 } : shots[0].w === shots[1].w ? await difference(blank, shots[0].png, shots[1].png) : { n: Infinity, max: 255 };
        const why = !old || same ? '' : d.n <= 40 && d.max <= 8 ? ' (the rounding of the new atlas)' : m[0] === 'lich' ? ' (the new art of the Lich: look at it with --out)' : '';
        console.log(`${same || why ? 'ok  ' : 'FAIL'} ${name}: tick ${shots[0].d?.tick ?? '-'}, ${shots[0].w}x${shots[0].h}, ${same ? 'identical' : `${d.n} pixels differ, by ${d.max} / 255 at most${why}`}`);
        if (!same && !why) fails++;
      } catch (e) {
        console.log(`FAIL ${name}: ${e.message}`);
        fails++;
      }
    }
  };
  try {
    await Promise.all([worker(), worker(), worker()]);
  } finally {
    await browser.close();
    a.stop();
    b.stop();
  }
  console.log(fails ? `FX COMPARE: ${fails} FAILED` : 'FX COMPARE: all passed');
  process.exit(fails ? 1 : 0);
})();
