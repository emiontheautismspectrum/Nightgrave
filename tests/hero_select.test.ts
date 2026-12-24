/**
 * The hero page of the menu. The live game has four heroes: a grid of cells on the desktop and one row per hero on a
 * phone. With two (the page before 0.11.0, still what a dev preview with `flags=dark` shows) it is the page it always
 * was, to the pixel. The REAL MenuView runs on tests/fake_phaser.ts, so the keys, the pad, the mouse and the finger go
 * the way they go in the game.
 */
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { HERO_IDS, heroIds, type HeroId } from '../src/data/heroes';
import { HERO_VIEWS } from '../src/render/heroViews';
import type { HeroChoice } from '../src/render/menus';
import { gridStep, type MenuPage } from '../src/render/ui';
import { portraitGameSize, setScreen } from '../src/web/screen';
import { fakeBrowser, FakeScene, type FakeObject } from './fake_phaser';
import { DARK } from './pins';
import { decode } from './png';

vi.mock('phaser', async () => ({ default: (await import('./fake_phaser')).Phaser }));
beforeAll(() => fakeBrowser());

const load = async () => ({ ...(await import('../src/render/menus')), ...(await import('../src/render/ui')), ...(await import('../src/storage')), ...(await import('../src/i18n')) });

/** What `decorate` puts on the page: sprites as "frame x,y xscale", texts as "text x,y". */
function drawn(page: MenuPage, touch: boolean, W = 480, rowY = (i: number) => 100 + 60 * i): string[] {
  const scene = new FakeScene();
  scene.scale.width = W;
  const out = page.decorate!(scene as never, rowY, touch) as unknown as FakeObject[];
  return out.map((o) => (o.type === 'Text' ? `"${o.text}" ${o.x},${o.y} d${o.depth}` : `${o.frame} ${o.x},${o.y} x${o.scale} d${o.depth}`));
}

/** The page of the two heroes of 0.10.0. */
const two = (hero: HeroId): HeroChoice => ({ heroes: heroIds(DARK), get: () => hero, set: () => {} });

describe('two heroes: the page before 0.11.0', () => {
  it('desktop: side by side, every pixel as before', async () => {
    const { heroPage } = await load();
    const p = heroPage(() => {}, () => {}, two('wisp'));
    expect(p.items.map((i) => [i.label(), i.x, i.y])).toEqual([['KNIGHT', 160, 132], ['WISP', 320, 132]]);
    expect({ top: p.top, gap: p.gap, linesTop: p.linesTop, lines: p.lines!(), title: p.title }).toMatchInlineSnapshot(`
      {
        "gap": 60,
        "lines": [
          "THE SHIELD FACES WHERE YOU MOVE",
        ],
        "linesTop": 186,
        "title": "HERO",
        "top": undefined,
      }
    `);
    expect(drawn(p, false)).toMatchInlineSnapshot(`
      [
        "knight_idle_0 160,98 x2 d1001",
        ""FRONT SHIELD ARC" 160,146 d1001",
        ""3 PARRIES = 1 GUARD" 160,156 d1001",
        "wisp_idle_0 320,104 x2 d1001",
        ""FULL RING PARRY" 320,146 d1001",
        ""DASH BURNS SHOTS" 320,156 d1001",
        ""SELECTED" 320,170 d1001",
      ]
    `);
  });

  it('phones: one row each, every pixel as before', async () => {
    const { heroPage } = await load();
    expect(drawn(heroPage(() => {}, () => {}, two('knight')), true, 291)).toMatchInlineSnapshot(`
      [
        "knight_idle_0 40,98 x1 d0",
        ""FRONT SHIELD ARC" 146,112 d0",
        ""3 PARRIES = 1 GUARD" 146,121 d0",
        ""SELECTED" 239,86 d0",
        "wisp_idle_0 40,161 x1 d0",
        ""FULL RING PARRY" 146,172 d0",
        ""DASH BURNS SHOTS" 146,181 d0",
      ]
    `);
  });
});

// ---------------------------------------------------------------- four heroes

const FOUR = heroIds();
type Box = { x: number; y: number; w: number; h: number };
const inside = (a: Box, b: Box) => a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h;
const apart = (a: Box, b: Box) => a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
interface Layout { title: string; focus: number; touch: boolean; panel: number[]; texts: { box: number[]; text: string }[]; targets: { kind: string; i: number; box: number[]; label: string }[]; list: number[] }
const box = (b: number[]): Box => ({ x: b[0]!, y: b[1]!, w: b[2]!, h: b[3]! });

/** The page of four heroes on the real menu, with hands. `pick`: whom the page last chose. */
async function open(o: { phone?: [number, number]; lang?: 'en' | 'ru'; heroes?: readonly HeroId[]; hero?: HeroId } = {}) {
  const { heroPage, MenuView, setLang } = await load();
  setLang(o.lang ?? 'en');
  const scene = new FakeScene();
  if (o.phone) [scene.scale.width, scene.scale.height] = o.phone;
  setScreen({ cssPerPx: o.phone ? 390 / o.phone[0] : 2, phone: !!o.phone, portrait: !!o.phone && o.phone[1] > o.phone[0], portraitSize: portraitGameSize(390, 844, 3), safe: { t: 0, b: 0, l: 0, r: 0 } });
  const log: string[] = [];
  let hero: HeroId = o.hero ?? 'knight';
  const menu = new MenuView(scene as never, 1000);
  const show = () => menu.show(heroPage(() => log.push('back'), () => log.push(`pick ${hero}`), { heroes: o.heroes ?? FOUR, get: () => hero, set: (h) => (hero = h) }));
  show();
  menu.pollPad(16); // the first frame: a key held since the last page does not act here
  const pad = { down: new Set<number>(), x: 0, y: 0 };
  const frame = () => menu.pollPad(16);
  const usePad = () => Object.assign(scene.input, { gamepad: { total: 1, pad1: { isButtonDown: (b: number) => pad.down.has(b), leftStick: pad } } });
  const layout = () => (globalThis as unknown as { window: { __ngLayout: Layout } }).window.__ngLayout;
  const pointer = (type: string, x: number, y: number, touch: boolean) => scene.input.emit(type, { id: 1, x, y, wasTouch: touch });
  return {
    scene, log, show, layout,
    focus: () => (o.heroes ?? FOUR)[layout().focus],
    key: (code: string) => scene.input.keyboard.emit('keydown', { code, preventDefault: () => {} }),
    /** Press and let go of a pad button, or push the stick and let it go. */
    padPress: (b: number) => (usePad(), pad.down.add(b), frame(), pad.down.clear(), frame()),
    padStick: (x: number, y: number) => (usePad(), Object.assign(pad, { x, y }), frame(), Object.assign(pad, { x: 0, y: 0 }), frame()),
    hover: (x: number, y: number) => pointer('pointermove', x, y, false),
    tap: (x: number, y: number, touch = !!o.phone) => (pointer('pointerdown', x, y, touch), pointer('pointerup', x, y, touch)),
  };
}

describe('the arrows on a page with columns', () => {
  it('go to the neighbour, round the end of a row or a column, and over an empty place', () => {
    const go = (n: number, i: number) => [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => gridStep(n, 2, i, dx!, dy!));
    // 0 1
    // 2 3
    expect([0, 1, 2, 3].map((i) => go(4, i))).toEqual([[1, 1, 2, 2], [0, 0, 3, 3], [3, 3, 0, 0], [2, 2, 1, 1]]);
    // 0 1
    // 2
    expect([0, 1, 2].map((i) => go(3, i))).toEqual([[1, 1, 2, 2], [0, 0, 1, 1], [2, 2, 0, 0]]);
  });
});

describe('four heroes on the desktop', () => {
  for (const lang of ['en', 'ru'] as const)
    it(`${lang}: nothing overlaps, all of it in the panel and on the screen, whoever is chosen and in focus`, async () => {
      for (const [k, hero] of FOUR.entries()) {
        const m = await open({ lang, hero });
        for (let i = 0; i < k; i++) m.key(i === 1 ? 'ArrowDown' : 'ArrowRight');
        const L = m.layout();
        const panel = box(L.panel);
        expect(inside(panel, { x: 0, y: 46, w: 480, h: 224 }), 'the panel').toBe(true);
        const texts = L.texts.map((t) => ({ name: t.text, ...box(t.box) }));
        expect(texts.length).toBe(4 + 8 + 1 + 1); // names, stat lines, SELECTED, the facing line
        const sprites = m.scene.children.list.filter((o) => o.type === 'Sprite').map((o) => ({ name: o.frame, x: o.x - (o.width * o.scale) / 2, y: o.y - (o.height * o.scale) / 2, w: o.width * o.scale, h: o.height * o.scale }));
        expect(sprites.map((s) => s.name)).toEqual(FOUR.map((h) => `${h}_idle_0`));
        const all = [...texts, ...sprites];
        for (const a of all) expect(inside(a, panel), a.name).toBe(true);
        for (const [i, a] of all.entries()) for (const b of all.slice(i + 1)) expect(apart(a, b), `${a.name} / ${b.name}`).toBe(true);
      }
    });

  it('every hero has a cell of his own that takes the mouse: sprite, name and lines are in it, no two cells touch', async () => {
    const m = await open();
    const cells = m.layout().targets.filter((t) => t.kind === 'row').map((t) => box(t.box));
    expect(cells.length).toBe(4);
    for (const [i, a] of cells.entries()) for (const b of cells.slice(i + 1)) expect(apart({ ...a, x: a.x - 4, y: a.y - 4, w: a.w + 8, h: a.h + 8 }, b)).toBe(true);
    const texts = m.layout().texts.map((t) => box(t.box));
    for (const [i, c] of cells.entries()) {
      const sprite = m.scene.children.list.filter((o) => o.type === 'Sprite')[i]!;
      const [w, h] = HERO_VIEWS[FOUR[i]!].size;
      expect(inside({ x: sprite.x - w, y: sprite.y - h, w: 2 * w, h: 2 * h }, c), FOUR[i]).toBe(true);
      expect(texts.filter((t) => inside(t, c)).length, FOUR[i]).toBe(FOUR[i] === 'knight' ? 4 : 3); // name, two lines (and SELECTED)
      m.hover(c.x + 2, c.y + c.h - 2);
      expect(m.focus()).toBe(FOUR[i]);
      m.tap(c.x + c.w - 2, c.y + 2);
    }
    expect(m.log).toEqual(FOUR.map((h) => `pick ${h}`));
  });

  it('the keyboard: arrows and WASD move between neighbours, Enter picks, Escape goes back', async () => {
    const m = await open();
    const walk = (keys: string[]) => keys.map((k) => (m.key(k), m.focus()));
    expect(m.focus()).toBe('knight');
    expect(walk(['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'])).toEqual(['wisp', 'monk', 'mage', 'knight']);
    expect(walk(['KeyS', 'KeyD', 'KeyW', 'KeyA'])).toEqual(['mage', 'monk', 'wisp', 'knight']);
    m.key('ArrowDown');
    m.key('Enter');
    m.key('Escape');
    expect(m.log).toEqual(['pick mage', 'back']);
  });

  it('the gamepad: d-pad and stick move between neighbours, A picks, B goes back', async () => {
    const m = await open();
    m.padPress(15);
    expect(m.focus()).toBe('wisp');
    m.padPress(13);
    expect(m.focus()).toBe('monk');
    m.padStick(-1, 0);
    expect(m.focus()).toBe('mage');
    m.padStick(0, -1);
    expect(m.focus()).toBe('knight');
    m.padStick(0, 1);
    m.padPress(0);
    m.padPress(1);
    expect(m.log).toEqual(['pick mage', 'back']);
  });

  it('two heroes: the arrows as they were (left and right do nothing), only the name takes the mouse', async () => {
    const m = await open({ heroes: ['knight', 'wisp'] });
    for (const k of ['ArrowRight', 'ArrowLeft']) {
      m.key(k);
      expect(m.focus()).toBe('knight');
    }
    m.key('ArrowDown');
    expect(m.focus()).toBe('wisp');
    m.tap(160, 98); // the Knight's sprite
    expect(m.log).toEqual([]);
    m.tap(160, 132);
    expect(m.log).toEqual(['pick knight']);
  });
});

describe('four heroes on a phone', () => {
  const PORTRAIT = [[390, 844, 3], [412, 915, 2.625], [375, 667, 2], [360, 800, 3], [320, 568, 2]] as const;

  for (const lang of ['en', 'ru'] as const)
    it(`${lang}: in every row the sprite, the name, the lines and SELECTED keep clear of each other`, async () => {
      const { heroPage, setLang } = await load();
      setLang(lang);
      expect(heroPage(() => {}, () => {}, { heroes: FOUR, get: () => 'knight', set: () => {} }).lines!()[0]!.length).toBeLessThanOrEqual(26); // one line on the narrowest screen (250 px)
      for (const W of [...PORTRAIT.map(([w, h, d]) => portraitGameSize(w, h, d).w), 480])
        for (const hero of FOUR) {
          const scene = new FakeScene();
          scene.scale.width = W;
          const p = heroPage(() => {}, () => {}, { heroes: FOUR, get: () => hero, set: () => {} });
          const objs = p.decorate!(scene as never, (i) => 100 + p.gap! * i, true) as unknown as FakeObject[];
          const boxes = objs.map((o) => {
            const [w, h] = [o.width * o.scale, o.height * o.scale];
            return { name: o.text || o.frame, x: o.x - w / 2, y: o.y - h / 2, w, h };
          });
          // the names are the rows' own 16 px texts
          p.items.forEach((it, i) => boxes.push({ name: it.label(), x: W / 2 - it.label().length * 8, y: 92 + p.gap! * i, w: it.label().length * 16, h: 16 }));
          expect(boxes.length).toBe(4 + 8 + 1 + 4);
          for (const [i, a] of boxes.entries()) {
            expect(a.x >= 8 && a.x + a.w <= W - 8, `${W}: ${a.name}`).toBe(true);
            for (const b of boxes.slice(i + 1)) expect(apart(a, b), `${W}: ${a.name} / ${b.name}`).toBe(true);
          }
        }
    });

  it('a tap anywhere in a row picks its hero; the rows are >= 44 CSS px; the arrows go down the list', async () => {
    const { w, h } = portraitGameSize(390, 844, 3);
    const m = await open({ phone: [w, h] });
    expect(m.layout().touch).toBe(true);
    const rows = m.layout().targets.filter((t) => t.kind === 'row').map((t) => box(t.box));
    expect(rows.length).toBe(4);
    for (const r of rows) {
      expect((r.h * 390) / w).toBeGreaterThanOrEqual(44);
      m.tap(r.x + 6, r.y + r.h / 2);
    }
    expect(m.log).toEqual(FOUR.map((x) => `pick ${x}`));
    m.show();
    for (const x of ['wisp', 'mage', 'monk', 'knight']) {
      m.key('ArrowDown');
      expect(m.focus()).toBe(x);
    }
    m.key('ArrowRight');
    expect(m.focus()).toBe('knight');
  });
});

describe('whose choice it is', () => {
  it('the live game: the saved hero, and only the heroes of the build', async () => {
    const { heroPage, save } = await load();
    save().hero = 'knight';
    const p = heroPage(() => {}, () => {});
    expect(p.items.map((i) => i.label())).toEqual(['KNIGHT', 'WISP', 'MAGE', 'MONK']);
    HERO_IDS.forEach((hero, i) => {
      p.items[i]!.onActivate!();
      expect(save().hero).toBe(hero);
      expect(JSON.parse(localStorage.getItem('nightgrave.v1')!).hero).toBe(hero);
    });
  });

  it('a preview brings its own: nothing is saved', async () => {
    const { heroPage, save } = await load();
    save().hero = 'knight';
    localStorage.removeItem('nightgrave.v1');
    let hero: HeroId = 'knight';
    heroPage(() => {}, () => {}, { heroes: FOUR, get: () => hero, set: (h) => (hero = h) }).items[3]!.onActivate!();
    expect(hero).toBe('monk');
    expect(save().hero).toBe('knight');
    expect(localStorage.getItem('nightgrave.v1')).toBe(null);
  });
});

describe('the title', () => {
  /** The real title screen, its menu worked by the keyboard. */
  async function title(hero?: HeroChoice) {
    Object.assign(globalThis, { sessionStorage: { getItem: () => '1', setItem: () => {} } }); // no intro
    setScreen({ cssPerPx: 2, phone: false, portrait: false, portraitSize: portraitGameSize(390, 844, 3), safe: { t: 0, b: 0, l: 0, r: 0 } });
    (await load()).setLang('en');
    const { TitleScene } = await import('../src/render/TitleScene');
    const s = new TitleScene() as unknown as FakeScene & { init(c: unknown): void; create(): void; update(t: number, ms: number): void };
    s.init({ isTouch: () => false, startRun: () => {}, ...(hero ? { hero } : {}) });
    s.create();
    s.update(0, 16);
    const layout = () => (globalThis as unknown as { window: { __ngLayout: Layout } }).window.__ngLayout;
    return {
      labels: () => layout().targets.filter((t) => t.kind === 'row').map((t) => t.label),
      row: () => layout().targets.find((t) => t.kind === 'row' && t.label.startsWith('HERO'))!.label,
      title: () => layout().title,
      keys: (...codes: string[]) => codes.forEach((code) => s.input.keyboard.emit('keydown', { code, preventDefault: () => {} })),
    };
  }

  it('the live game offers the four heroes of the build and saves the pick', async () => {
    const { save } = await load();
    save().hero = 'knight';
    const m = await title();
    expect(m.row()).toBe('HERO KNIGHT');
    m.keys('ArrowDown', 'ArrowDown', 'Enter');
    expect(m.labels()).toEqual(['KNIGHT', 'WISP', 'MAGE', 'MONK']);
    m.keys('ArrowDown', 'Enter');
    expect([m.title(), m.row(), save().hero]).toEqual(['NIGHTGRAVE', 'HERO MAGE', 'mage']);
  });

  it('a preview offers its own heroes; the pick is for its next runs and is never saved', async () => {
    const { save } = await load();
    save().hero = 'wisp';
    const { previewHero } = await import('../src/web/devPreview');
    const choice = previewHero(new URLSearchParams('flags=dark'), DARK, () => save().hero);
    const m = await title(choice);
    expect(m.row()).toBe('HERO WISP');
    m.keys('ArrowDown', 'ArrowDown', 'Enter');
    expect(m.labels()).toEqual(['KNIGHT', 'WISP']);
    m.keys('Enter'); // the page opens on the first
    expect([m.title(), m.row(), choice.get(), save().hero]).toEqual(['NIGHTGRAVE', 'HERO KNIGHT', 'knight', 'wisp']);
  });
});

describe('the board', () => {
  it('has an 8 x 8 icon of his own for every hero, and the style that shows it', () => {
    const css = readFileSync('src/style.css', 'utf8');
    const seen = new Set<string>();
    for (const h of HERO_IDS) {
      const icon = decode(`public/icons/hero-${h}.png`);
      expect([icon.w, icon.h], h).toEqual([8, 8]);
      seen.add(Array.from({ length: 64 }, (_, i) => (icon.px[i * 4 + 3] ? '#' : '.')).join('')); // told apart by the shape alone
      expect(css, h).toContain(`.bp-${h} { background-image: url("/icons/hero-${h}.png"); }`);
    }
    expect(seen.size).toBe(HERO_IDS.length);
  });
});
