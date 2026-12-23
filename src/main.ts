import '@fontsource/press-start-2p/400.css';
import './style.css';
import Phaser from 'phaser';
import { TITLE, VIEW_HEIGHT, VIEW_WIDTH } from './config';
import { dailySeed, utcDateKey } from './daily';
import { getServerDate } from './net/api';
import { audio } from './render/audio';
import { onAudioEvent } from './render/events';
import { setDevice } from './render/hints';
import { GameScene, type RunConfig } from './render/GameScene';
import { TitleScene, type TitleConfig } from './render/TitleScene';
import { save } from './storage';
import { resolveLang, setLang, t } from './i18n';
import { BoardPanel } from './web/boardPanel';
import { parseDevPreview, previewHero, type DevPreview } from './web/devPreview';
import { computeLayout } from './web/layout';
import { initBoardOverlay } from './web/boardOverlay';
import { isInRun, onRunChange, setRelayout } from './web/runFlag';
import { portraitGameSize, setScreen } from './web/screen';
import { installTextFocusWatch, layoutGate, onTextFocusEnd, textFieldFocused } from './web/textFocus';

document.title = TITLE;
// the language first (the stored choice, else the browser's): every scene, the first-run card and the board panel are
// built in it. 'auto' is never replaced by the detected language in storage
setLang(resolveLang(save().settings.language));

/** URL parameters that change behaviour (?wave, ?play) only work in dev and in the smoke-test build. */
const DEV_PARAMS = import.meta.env.DEV || import.meta.env.VITE_SMOKE === '1';

/** Touch device: a coarse pointer, or any touch seen so far. */
let touchSeen = false;
const isTouch = (): boolean => touchSeen || (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches);

/** Safe-area insets (phone notch) read from a probe element padded with env(safe-area-inset-*). */
function safeInsets(): { l: number; r: number; t: number; b: number } {
  const p = document.getElementById('safe');
  if (!p) return { l: 0, r: 0, t: 0, b: 0 };
  const cs = getComputedStyle(p);
  const n = (v: string) => parseFloat(v) || 0;
  return { l: n(cs.paddingLeft), r: n(cs.paddingRight), t: n(cs.paddingTop), b: n(cs.paddingBottom) };
}

let board: BoardPanel | null = null;

/**
 * Everything the layout depends on, as one string. iOS (above all an installed web app) can report a stale viewport on
 * the first frames and then change it WITHOUT a resize event: the layout is redone whenever this changes.
 */
let lastMeasure = '';
function measureKey(): string {
  const ins = isTouch() ? safeInsets() : { l: 0, r: 0, t: 0, b: 0 };
  const vv = window.visualViewport;
  return [innerWidth, innerHeight, window.devicePixelRatio, ins.l, ins.r, ins.t, ins.b, vv ? Math.round(vv.width) : 0, vv ? Math.round(vv.height) : 0].join(',');
}

/**
 * Lay out the page: the framed game (crisp integer device-pixel scaling, Polish 1) with the board panel next to it
 * (desktop), the panel under it on narrow windows, the whole screen on phones (no side panel, no footer). The game
 * size is 480x270, or the 9:16 zoomed view while a phone in portrait plays; a phone in portrait outside a run shows
 * the board under the canvas.
 */
function applyLayout(game: Phaser.Game): void {
  const dpr = window.devicePixelRatio || 1;
  const phone = isTouch();
  const ins = phone ? safeInsets() : { l: 0, r: 0, t: 0, b: 0 };
  const vw = innerWidth - ins.l - ins.r;
  const vh = innerHeight - ins.t - ins.b;
  const base = { w: game.scale.width || VIEW_WIDTH, h: game.scale.height || VIEW_HEIGHT };
  const boardBelow = phone && vh > vw && !isInRun() && base.w === VIEW_WIDTH;
  const L = computeLayout(vw, vh, dpr, phone, base, boardBelow);
  const frame = document.getElementById('frame');
  const footer = document.getElementById('footer');
  const page = document.getElementById('page');
  if (!frame || !page) return;
  document.body.classList.toggle('stack', L.mode === 'stack');
  document.body.classList.toggle('phone', L.mode === 'phone');
  page.style.setProperty('--gp', `${L.gp}px`);
  page.style.height = `${L.pageH}px`;
  frame.style.left = `${L.game.x + ins.l}px`;
  frame.style.top = `${L.game.y + ins.t}px`;
  frame.style.width = `${L.game.w}px`;
  frame.style.height = `${L.game.h}px`;
  game.scale.setZoom(L.zoom);
  const c = game.canvas;
  if (c) {
    c.style.width = `${L.game.w}px`;
    c.style.height = `${L.game.h}px`;
  }
  if (L.panel) {
    board ??= new BoardPanel('bpanel');
    if (!board.root.isConnected) page.append(board.root);
    board.root.classList.toggle('bp-under', phone);
    const st = board.root.style;
    st.display = '';
    st.left = `${L.panel.x + ins.l}px`;
    st.top = `${L.panel.y + ins.t}px`;
    st.width = `${L.panel.w}px`;
    st.height = L.panel.h ? `${L.panel.h}px` : '';
    board.start();
  } else if (board) {
    board.root.style.display = 'none';
    board.stop();
  }
  if (footer) {
    footer.style.top = `${L.footerY}px`;
    footer.hidden = phone;
  }
  game.scale.updateBounds(); // Phaser maps pointers with the canvas bounds: refresh them after moving the canvas
  lastMeasure = measureKey();
  // dev / smoke builds: what the layout was computed from (the crispness checks compare it with the real canvas)
  if (DEV_PARAMS) (window as unknown as { __ngScreen?: object }).__ngScreen = { vw, vh, dpr, ins, device: L.device, exact: L.exact, zoom: L.zoom, base, portraitSize: portraitGameSize(vw, vh, dpr) };
  // what the scenes need: touch target sizes (CSS px per game px), the phone layouts, the portrait game size. The
  // canvas already sits inside the safe area (notch, home indicator), so nothing inside the game needs an inset.
  setScreen({
    cssPerPx: L.game.w / base.w,
    phone,
    portrait: phone && vh > vw,
    portraitSize: portraitGameSize(vw, vh, dpr),
    safe: { t: 0, b: 0, l: 0, r: 0 },
  });
}

async function boot(): Promise<void> {
  try {
    await document.fonts.load(`8px "Press Start 2P"`);
  } catch {
    /* fall back to monospace */
  }
  const q = new URLSearchParams(location.search);
  // dev-only start wave (screenshots of boss fights); never available in a production build, never saved
  const devWave = DEV_PARAMS && q.get('wave') ? Math.max(0, Math.min(99, Number(q.get('wave')) | 0)) : 0;
  // dev-only preview of dark feature blocks (`npm run dev`, ?flags=bosses,knot,briar,patternPack,newHeroes and
  // ?boss=thorn|toller, src/web/devPreview.ts): the run is simulated under the variant flags; never saved, never submitted,
  // tagged PREVIEW
  let devPreview: DevPreview | null = null;
  if (import.meta.env.DEV) {
    devPreview = parseDevPreview(q);
    if (devPreview) console.info('[dev preview]', devPreview.flags.join(','), devPreview.firstBoss ?? '', devPreview.forceAttack?.pattern ?? '', devPreview.forceAttack?.chain ?? '');
  }
  // smoke builds take ?fx=2, ?light=1 and ?flags= too: tests-e2e/perf.cjs measures the dark layers on the bundled game,
  // tests-e2e/layout.cjs and phone_menus.cjs check the hero page of four heroes (never in production)
  if (import.meta.env.VITE_SMOKE === '1' && (q.get('fx') === '2' || q.get('light') === '1' || q.has('flags'))) devPreview = parseDevPreview(q);
  // the hero of a preview's runs (?hero=knight|wisp, with ?flags=newHeroes also mage|monk, or a pick on the title's hero
  // page) goes before the saved one and is never saved. Dead code in a production build (tests/prodbundle.test.ts)
  const devHero = DEV_PARAMS && (devPreview || q.has('hero')) ? previewHero(q, devPreview?.features, () => save().hero) : null;

  const runConfig = (): RunConfig => {
    const difficulty = save().difficulty;
    return {
      difficulty,
      hero: devHero?.get() ?? save().hero,
      ...(devHero ? { devHero: devHero.get() } : {}),
      // Hard: the same daily seed for everyone. The UTC date is read ONCE per run and both the seed and the HUD label
      // come from it, so they can never disagree at midnight.
      makeRun:
        difficulty === 'hard'
          ? () => {
              // the server's date when the API answered (a wrong local clock cannot shift the seed), else local UTC
              const key = getServerDate() ?? utcDateKey(new Date());
              return { seed: dailySeed(key), label: t('run.dailyLabel', { date: key }), date: key };
            }
          : () => ({ seed: crypto.getRandomValues(new Uint32Array(1))[0] ?? 1, label: '' }),
      ...(devWave ? { startWave: devWave } : {}),
      ...(devPreview ? { preview: { features: devPreview.features, ...(devPreview.firstBoss ? { firstBoss: devPreview.firstBoss } : {}), ...(devPreview.forceAttack ? { forceAttack: devPreview.forceAttack } : {}), ...(devPreview.fx ? { fx: true } : {}), ...(devPreview.light ? { light: true } : {}), ...(devPreview.relief ? { relief: true } : {}),
        // (?skin= and ?hitbox=1: `npm run dev` only, not even in a smoke build)
        ...(import.meta.env.DEV && devPreview.skin ? { skin: devPreview.skin } : {}), ...(import.meta.env.DEV && devPreview.hitbox ? { hitbox: true } : {}) } } : {}),
      isTouch,
      quit: (scene) => scene.scene.start('title', titleConfig),
    };
  };
  const titleConfig: TitleConfig = {
    isTouch,
    startRun: (scene) => scene.scene.start('game', runConfig()),
    ...(devHero ? { hero: devHero } : {}),
  };

  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent: 'game',
    width: VIEW_WIDTH,
    height: VIEW_HEIGHT,
    backgroundColor: '#0b0d12',
    pixelArt: true,
    roundPixels: true,
    input: { gamepad: true, activePointers: 4 },
    scale: { mode: Phaser.Scale.NONE, zoom: computeLayout(innerWidth, innerHeight, window.devicePixelRatio || 1, isTouch()).zoom },
    banner: false,
    disableContextMenu: true,
  });
  game.scene.add('title', TitleScene, false);
  game.scene.add('game', GameScene, false);
  // dev: ?play=1 (screenshots, smoke tests) jumps straight into a run
  // dev/test only: ?play=1 jumps straight into a run; production builds ignore every URL parameter
  if (DEV_PARAMS && q.get('play') === '1') game.scene.start('game', runConfig());
  else game.scene.start('title', titleConfig);

  // audio: unlock on the first user input (autoplay policy; iOS needs a touch), mute while hidden
  onAudioEvent((e) => audio.sfx(e));
  const unlock = (e: Event) => {
    if ((e as PointerEvent).pointerType === 'touch' && !touchSeen) {
      touchSeen = true;
      applyLayout(game); // a touch screen without a coarse pointer: switch to the phone layout
    }
    // the active input device (controls line on the title, first-run card)
    if (e.type === 'keydown') setDevice('desktop');
    else if (e.type === 'pointerdown') setDevice((e as PointerEvent).pointerType === 'touch' ? 'touch' : 'desktop');
    audio.unlock();
  };
  for (const t of ['pointerdown', 'keydown', 'touchend']) addEventListener(t, unlock, { capture: true, passive: true });
  document.addEventListener('visibilitychange', () => audio.setHidden(document.hidden));
  // never re-lay out under a focused text field: on a phone the viewport changes ARE the on-screen keyboard, and a
  // relayout there used to rebuild the field and close the keyboard at once. A real rotation (orientationchange) may
  // still re-measure (the submit panel keeps its fields). The owed re-measure runs ~150 ms after the focus leaves.
  let owed = false;
  const relayout = (forced = false) => {
    const g = layoutGate(textFieldFocused(), forced, owed);
    owed = g.pending;
    if (g.run) applyLayout(game);
  };
  const resize = () => relayout();
  installTextFocusWatch();
  onTextFocusEnd(() => relayout());
  setRelayout(resize);
  onRunChange(resize);
  initBoardOverlay();
  addEventListener('resize', resize);
  // mobile browser bars showing / hiding change the visual viewport (not always the window): lay out again
  window.visualViewport?.addEventListener('resize', resize);
  window.visualViewport?.addEventListener('scroll', resize);
  // a rotation: forced, and again shortly after (browsers report the new size a little after orientationchange)
  addEventListener('orientationchange', () => {
    relayout(true);
    setTimeout(() => relayout(true), 300);
    setTimeout(() => relayout(true), 800);
  });
  // back from the bfcache / an installed web app brought to the front: measure again
  addEventListener('pageshow', resize);
  // iOS can settle the viewport after the first frames without any event: measure again shortly after boot, and keep a
  // cheap watch (a string compare once a second; the layout only runs when a measurement really changed)
  setTimeout(resize, 100);
  setTimeout(resize, 500);
  setInterval(() => {
    if (measureKey() !== lastMeasure) resize();
  }, 1000);
  document.addEventListener('fullscreenchange', resize);
  // devicePixelRatio changes (browser zoom, moving the window to another monitor): re-arm a resolution query each time
  const watchDpr = () => {
    try {
      matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`).addEventListener('change', () => {
        resize();
        watchDpr();
      }, { once: true });
    } catch {
      /* old browser: resize events still cover most cases */
    }
  };
  watchDpr();
  game.events.once(Phaser.Core.Events.READY, resize);
  setTimeout(resize, 0);
  if (isTouch()) setDevice('touch');
  addEventListener('gamepadconnected', () => setDevice('gamepad'));
}

void boot();
