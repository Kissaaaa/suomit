// SuomiT app shell: router, header, bottom nav, boot.
import * as store from './store.js';
import { setLang, t } from './i18n.js';
import { initViewport } from './viewport.js';
import { icon } from './icons.js';
import { applyTheme, claimQuests } from './gamify.js';
import { initWordTaps, closePop, toast, fmtNum } from './ui.js';
import { sfx, buzz, press } from './audio.js';
import { maybeShowTutorial } from './tutorial.js';
import { lookup } from './lexicon.js';
import { renderHome } from './views/home.js';
import { renderPath, renderLesson } from './views/path.js';
import { renderWords } from './views/words.js';
import { renderRead, renderStory } from './views/read.js';
import { renderMe, renderShop, renderSettings, renderAbout } from './views/me.js';
import { renderSet } from './practice.js';
import { renderTwisters } from './views/twisters.js';

const routes = [
  [/^\/?$|^\/home$/, renderHome, 'home'],
  [/^\/path$/, renderPath, 'path'],
  [/^\/lesson\/([\w-]+)(?:\/(\w+))?$/, renderLesson, 'path'],
  [/^\/words(?:\/(\w+))?(?:\/(.+))?$/, renderWords, 'words'],
  [/^\/read$/, renderRead, 'read'],
  [/^\/twisters$/, renderTwisters, 'read'],
  [/^\/read\/([\w-]+)$/, renderStory, 'read'],
  [/^\/set\/([\w-]+)\/(\d+)$/, renderSet, 'path'],
  [/^\/me$/, renderMe, 'me'],
  [/^\/shop$/, renderShop, 'me'],
  [/^\/settings$/, renderSettings, 'me'],
  [/^\/about$/, renderAbout, 'me'],
];
const CALM = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: true };
const NAV = [['home', '#/home', 'Koti', icon('home')], ['path', '#/path', 'Polku', icon('map')], ['words', '#/words', 'Sanat', icon('book')], ['read', '#/read', 'Lue', icon('read')], ['me', '#/me', 'Minä', icon('seal')]];

export function go(hash) { if (location.hash === hash) route(); else location.hash = hash; }
export function rerender() { route(true); }

function route(keepScroll) {
  closePop();
  const path = decodeURIComponent(location.hash.slice(1) || '/home');
  const main = document.getElementById('main');
  for (const [re, fn, tab] of routes) {
    const m = path.match(re);
    if (m) {
      const tabs = [...document.querySelectorAll('.nav a')];
      tabs.forEach(a => a.classList.toggle('on', a.dataset.tab === tab));
      document.querySelector('.nav')?.style.setProperty('--i', Math.max(0, tabs.findIndex(a => a.dataset.tab === tab)));
      const y = scrollY;
      main.innerHTML = '';
      fn(main, ...m.slice(1));
      // a new screen slides in softly (not on a re-render of the same screen)
      // (Web Animations: no forced layout to restart a CSS animation; skipped for reduced motion)
      if (!keepScroll && !CALM.matches) main.animate?.([{ opacity: 0 }, {}], { duration: 220, easing: 'cubic-bezier(.22,1,.36,1)' });
      if (keepScroll) scrollTo(0, y); else scrollTo(0, 0);
      renderHeader();
      return;
    }
  }
  location.hash = '#/home';
}
export function renderHeader() {
  const S = store.state(), st = store.streak(), todayMet = store.metOn(store.today());
  document.getElementById('hdr').innerHTML = `
    <a href="#/home" class="logo">Suomi<span>T</span></a>
    <div class="hstats">
      <a href="#/me" class="hs streak ${todayMet ? 'lit' : ''}" title="${t('Streak')}">${icon('flame')}<b>${st}</b></a>
      <a href="#/shop" class="hs coins" title="Markkaa">${icon('coin')}<b>${fmtNum(store.coins())}</b></a>
      <a href="#/me" class="hs lvl" title="${t('Level')}">${icon('star')}<b>${store.level()}</b></a>
    </div>`;
}
/** Weak phones (little memory / few cores, not iPhones) get the "lite" look: same design, no live blur. */
function markLite() {
  const n = navigator, ios = /iPhone|iPad|iPod/.test(n.userAgent) || (n.platform === 'MacIntel' && n.maxTouchPoints > 1);
  if (!ios && ((n.deviceMemory && n.deviceMemory <= 3) || (n.hardwareConcurrency && n.hardwareConcurrency <= 4))) document.documentElement.classList.add('lite');
}
/** The tab bar's glass bubble can be dragged: it follows the finger, never past either end of the bar, ticks as it
 *  passes a tab and springs onto the nearest tab when you let go (which opens that tab). A plain tap still works. */
function initNavDrag(nav) {
  const lens = nav.querySelector('.nav-lens');
  const links = [...nav.querySelectorAll('a')];
  let d = null, suppress = false;
  // the bar is full width; its side padding (css/app.css --navpad) centres the tabs on a wide screen
  const geo = () => { const r = nav.getBoundingClientRect(), pad = parseFloat(getComputedStyle(nav).paddingLeft) || 0, inner = r.width - pad * 2, w = inner / NAV.length; return { r, pad, inner, w }; };
  const end = commit => {
    if (!d) return;
    const { moved, over, from, raf } = d; d = null; if (raf) cancelAnimationFrame(raf);
    nav.classList.remove('dragging'); lens.style.transform = '';
    links.forEach(a => a.classList.remove('hover'));
    if (!moved) return;
    suppress = true; setTimeout(() => { suppress = false; }, 400); // the click that follows a drag is not a tap
    if (commit && over !== from) { nav.style.setProperty('--i', over); sfx('tap'); location.hash = NAV[over][1].slice(1); }
  };
  nav.addEventListener('pointerdown', e => {
    if (e.button > 0 || document.body.classList.contains('in-session')) return;
    const from = Math.max(0, NAV.findIndex(n => nav.querySelector(`a[data-tab="${n[0]}"].on`)));
    d = { id: e.pointerId, x0: e.clientX, moved: false, from, over: from, ...geo() };
  });
  nav.addEventListener('pointermove', e => {
    if (!d || e.pointerId !== d.id) return;
    if (!d.moved) {
      if (Math.abs(e.clientX - d.x0) < 8) return;
      d.moved = true; nav.classList.add('dragging');
      try { nav.setPointerCapture(e.pointerId); } catch { }
    }
    // the accent line follows the finger, clamped inside the bar.
    // Geometry was measured once at pointerdown; moves are applied once per frame (transform only).
    d.x = Math.min(d.inner - d.w, Math.max(0, e.clientX - d.r.left - d.pad - d.w / 2));
    if (!d.raf) d.raf = requestAnimationFrame(() => { if (!d) return; d.raf = 0; lens.style.transform = `translateX(${d.x}px)`; });
    const over = Math.min(NAV.length - 1, Math.max(0, Math.round(d.x / d.w)));
    if (over !== d.over) {
      d.over = over; buzz('light');
      links.forEach((a, i) => a.classList.toggle('hover', i === over));
    }
  });
  nav.addEventListener('pointerup', e => { if (d && e.pointerId === d.id) end(true); });
  nav.addEventListener('pointercancel', () => end(false));
  // with a mouse, dragging a link would start the browser's own link drag (and dropping it reloads the page)
  nav.addEventListener('dragstart', e => e.preventDefault());
  nav.addEventListener('click', e => { if (suppress) { e.preventDefault(); e.stopPropagation(); suppress = false; } }, true);
}
/** The stylesheets load without blocking the splash (index.html); wait for them before drawing anything styled. */
function cssReady() {
  return Promise.all([...document.querySelectorAll('link[rel="stylesheet"]')].map(l => new Promise(done => {
    const ok = () => { l.media = 'all'; done(); };
    if (l.sheet) return ok();
    l.addEventListener('load', ok, { once: true }); l.addEventListener('error', ok, { once: true });
    setTimeout(ok, 4000); // never leave the splash up because one file is slow
  })));
}
function hideSplash() {
  const sp = document.getElementById('splash'); if (!sp) return;
  requestAnimationFrame(() => { sp.classList.add('gone'); setTimeout(() => sp.remove(), 300); });
}
async function boot() {
  markLite();
  const css = cssReady();
  // the language pack must be loaded before anything renders (strings are translated as they are built)
  try { await setLang(store.state().profile.lang); } catch (e) { console.error('language pack', e); await setLang('en'); }
  await css;
  applyTheme();
  document.getElementById('nav').innerHTML = '<span class="nav-lens" aria-hidden="true"></span>' + NAV.map(([tab, h, n, i]) => `<a href="${h}" data-tab="${tab}" draggable="false"><span>${i}</span><small>${n}</small></a>`).join('');
  initNavDrag(document.getElementById('nav'));
  initWordTaps();
  // every button and link answers a tap with a soft click (+ a light haptic tick). Answer buttons are left out:
  // they get the right/wrong sound instead.
  // The sounds are NeduGames' (js/audio.js): back / close go down, a switch, chip or tab flicks up (on) or down (off),
  // the big Start buttons confirm with two taps up, everything else is one soft tap.
  document.addEventListener('click', e => {
    const b = e.target.closest('button, a, .chip, label.tog, summary, [role="button"]');
    if (!b || b.disabled || b.closest('.choice, [data-quiet]')) return;
    const toggle = b.closest('label.tog, .chip, .tabs a, .tabs button, [role="tab"], summary');
    const on = toggle && (b.matches('label.tog') ? !b.querySelector('input')?.checked : b.matches('summary') ? !b.parentElement.open : !b.classList.contains('on'));
    press(toggle ? (on ? 'on' : 'off') : b.closest('.back, .x, .x-sm, .s-x, [data-close], #untry') ? 'back' : b.closest('.big-btn, #mix, .btn.go, .lb-btns [data-eq]') ? 'select' : 'tap');
    buzz('light');
  }, { capture: true });
  initViewport();
  // a new day: use Sisu shields for missed days and pay yesterday's finished quests. At start, and again when the
  // app comes back from the background on a later day (an installed iPhone app is often resumed for days on end).
  let day = store.today();
  const newDay = () => {
    const used = store.applyFreezes();
    if (used) setTimeout(() => toast(used > 1 ? t('A Sisu shield saved your streak ({n} days)', { n: used }) : t('A Sisu shield saved your streak ({n} day)', { n: used }), 'shield', 4000), 600);
    claimQuests();
  };
  newDay();
  // a sync code in another language reloaded the app (js/views/me.js): say it worked, now in that language
  try { if (sessionStorage.getItem('suomit.merged')) { sessionStorage.removeItem('suomit.merged'); setTimeout(() => toast(t('Progress merged!'), 'check', 3000), 400); } } catch { }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && store.today() !== day) { day = store.today(); newDay(); renderHeader(); } });
  window.addEventListener('hashchange', () => route());
  // the header is redrawn at most once per frame (one answer can save the state several times)
  let hdrQ = false;
  store.subscribe(() => { if (hdrQ) return; hdrQ = true; requestAnimationFrame(() => { hdrQ = false; renderHeader(); }); });
  route();
  hideSplash();
  maybeShowTutorial();
  // build the tap-to-translate index and the sentence bank while idle, so the first lesson or Start tap does not wait
  const idle = f => (window.requestIdleCallback ? requestIdleCallback(f, { timeout: 4000 }) : setTimeout(f, 1500));
  idle(() => { try { lookup('talo'); } catch { } idle(() => import('./sentences.js').then(m => m.bank()).catch(() => { })); });
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    // the app is served from the offline cache. When a new version has been downloaded, switch to it at once if you
    // have not touched the app yet; otherwise wait until the app goes to the background, so it never reloads in your
    // hands (mid-session, mid-story, mid-download). It then opens on the new version next time.
    const hadController = !!navigator.serviceWorker.controller;
    let reloaded = false, touched = false, waiting = false;
    for (const ev of ['pointerdown', 'keydown']) addEventListener(ev, () => { touched = true; }, { capture: true, once: true });
    // never in the middle of something: a session, a pop-up or the tutorial, a quiz you are filling in, a download
    const safe = () => document.getElementById('session').hidden && !offlineBusy() && !document.querySelector('.modal-wrap, .tut')
      && !/^#\/(set|read)\//.test(location.hash);
    const apply = () => { if (reloaded) return; reloaded = true; store.flush(); location.reload(); };
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || reloaded) return;
      if (!touched && safe()) return apply();
      if (waiting) return; waiting = true;
      document.addEventListener('visibilitychange', () => { if (document.hidden && safe()) apply(); });
    });
    // updateViaCache 'none': the service worker's own files are always checked against the server
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(reg => {
      reg.update?.();
      // a home-screen app is often resumed instead of restarted: look for a new version then too (at most hourly)
      let last = Date.now();
      document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - last > 36e5) { last = Date.now(); reg.update?.().catch(() => { }); } });
    }).catch(() => { });
    // voice clips saved by older versions in Cache Storage made every cold start slow on iPhone: remove them
    setTimeout(() => import('./offline.js').then(m => { m.migrateAudioCache(); offlineMod = m; }).catch(() => { }), 2500);
  }
}
let offlineMod = null;
/** true while "Download everything" runs (then the app does not reload into a new version) */
const offlineBusy = () => !!offlineMod?.downloading();
/** Something went wrong while starting: say so on the splash with a way out, instead of a splash that stays forever. */
function bootFailed(e) {
  console.error('boot', e);
  const sp = document.getElementById('splash');
  if (sp && !sp.querySelector('.retry')) sp.insertAdjacentHTML('beforeend', '<a class="retry" href="" style="color:#64d2ff;font:600 1rem system-ui;padding:12px">Tap to try again</a>');
}
if (typeof document.getElementById === 'function') boot().catch(bootFailed); // not when imported by the Node tools
