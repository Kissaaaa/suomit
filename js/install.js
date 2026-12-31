// "Add to Home Screen": a short picture guide for this phone's browser, ported from NeduGames (src/ui/InstallGuide.tsx,
// src/ui/homeScreenInstall.ts) in SuomiT's colours.
//   Safari on iPhone/iPad   a big arrow at Safari's Share button (from iOS 26: the ⋯ menu that holds it), then one card
//                           with the rest: View More, Add to Home Screen, Add. iOS has no install API.
//   other iOS browsers      only Safari can add to the home screen: copy the link, open it in Safari
//   Android Chrome          the browser's own one-tap install when it offers one, else its menu's three steps
//   Android in-app browser  open it in Chrome first
//   a computer              Chrome/Edge's install button, or Safari's File → Add to Dock
// The drawings are pictures of the browser's own buttons (what to look for on the screen), not app icons.
import { t, lang } from './i18n.js';
import { esc, modal, toast } from './ui.js';

const UA = () => navigator.userAgent || '';
const touch = () => navigator.maxTouchPoints || 0;
const IN_APP = /FBAN|FBAV|FB_IAB|Instagram|Line\/|Snapchat|TikTok|musical_ly|Twitter|LinkedInApp|Pinterest|GSA\/|DuckDuckGo\/\d/i;
const isIOS = () => /iPhone|iPad|iPod/i.test(UA()) || (/Macintosh/i.test(UA()) && touch() > 1); // iPadOS says "Macintosh"
const isIpad = () => /iPad/i.test(UA()) || (/Macintosh/i.test(UA()) && touch() > 1);

/** ios-safari | ios-other | android | android-inapp | other */
export function installBrowser() {
  const ua = UA();
  if (isIOS()) {
    // every iOS browser says "Safari"; the others add their own mark (CriOS, FxiOS, EdgiOS, OPiOS) or are an app's browser
    if (/CriOS|FxiOS|EdgiOS|OPiOS|OPT\/|YaBrowser|Brave/i.test(ua) || IN_APP.test(ua)) return 'ios-other';
    return /Safari\//.test(ua) ? 'ios-safari' : 'ios-other';
  }
  if (/Android/i.test(ua)) return IN_APP.test(ua) || /; wv\)/.test(ua) ? 'android-inapp' : 'android';
  return 'other';
}
/** Opened from the home screen already: nothing to add. */
export const runsInstalled = () => matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches || navigator.standalone === true;
/** Safari's major version on iOS ("Version/26.1" → 26), or null. From 26 the compact bar keeps Share in its ⋯ menu. */
const safariVersion = () => { const m = /Version\/(\d+)/.exec(UA()); return m ? +m[1] : null; };
const compact = v => v === null || v >= 26;
/** Where Safari's Share button is: the edge, where along it, and whether it hides in the ⋯ menu. */
function shareTarget() {
  const v = safariVersion(), landscape = innerWidth > innerHeight;
  if (isIpad()) return { edge: 'top', right: 128, via: 'share' };
  if (landscape) return compact(v) ? { edge: 'top', left: .3, via: 'more' } : { edge: 'top', right: 104, via: 'share' };
  return compact(v) ? { edge: 'bottom', left: .22, via: 'more' } : { edge: 'bottom', left: .5, via: 'share' };
}

// ------------------------------------------------------------ the browser's own one-tap install (Chrome on Android)
let deferred = null;
if (typeof addEventListener === 'function') { // not in the Node tests
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e; });
  addEventListener('appinstalled', () => { deferred = null; });
}
async function promptInstall() {
  const e = deferred; if (!e) return false; deferred = null;
  try { await e.prompt(); return (await e.userChoice).outcome === 'accepted'; } catch { return false; }
}

// ------------------------------------------------------------ drawings
const ST = 'fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"';
const svg = (inner, vb = '0 0 120 52') => `<svg viewBox="${vb}" aria-hidden="true">${inner}</svg>`;
const toolbar = inner => svg(`<rect x="2" y="8" width="116" height="36" rx="18" class="ig-well" stroke-width="2"/>
  <g class="ig-q" ${ST}><path d="M22 20l-6 6 6 6"/><rect x="34" y="18" width="10" height="16" rx="2" opacity=".6"/></g>${inner}`);
/** Safari's Share button: a box with an arrow out of its top. */
const shareDrawing = () => toolbar(`<circle cx="88" cy="26" r="17" class="ig-hi" stroke-width="2.5"/>
  <g class="ig-ink" ${ST}><path d="M82 23h-2v12h16V23h-2"/><path d="M88 29V14m-5 5l5-5 5 5"/></g>`);
/** Safari's compact bottom bar (iOS 26): back, the address pill with the ⋯ page menu ringed, reload, tabs. */
const safariBarDrawing = () => svg(`<circle cx="11" cy="26" r="9" class="ig-well" stroke-width="1.5"/>
  <path d="M13 21l-4.5 5 4.5 5" class="ig-q" ${ST} stroke-width="2"/>
  <rect x="24" y="12" width="74" height="28" rx="14" class="ig-well" stroke-width="1.5"/>
  <circle cx="37" cy="26" r="11" class="ig-hi" stroke-width="2.5"/>
  <g class="ig-fill"><circle cx="32" cy="26" r="2.2"/><circle cx="37" cy="26" r="2.2"/><circle cx="42" cy="26" r="2.2"/></g>
  <rect x="52" y="24" width="26" height="4" rx="2" class="ig-fill2"/>
  <path d="M90 22.5a5 5 0 1 0 1.2 4.6M90 19v4h-4" class="ig-q" ${ST} stroke-width="1.8"/>
  <rect x="104" y="18" width="10" height="12" rx="2.5" class="ig-line" stroke-width="1.8"/><rect x="107" y="21" width="10" height="12" rx="2.5" class="ig-well" stroke-width="1.8"/>`);
/** The share sheet's bottom row (iOS 26): Copy, Bookmarks, Reading List and the round View More (ringed). */
const viewMoreDrawing = () => svg(`<g class="ig-well" stroke-width="1.5"><circle cx="13" cy="26" r="11"/><circle cx="40" cy="26" r="11"/><circle cx="67" cy="26" r="11"/></g>
  <g class="ig-q" ${ST} stroke-width="2"><rect x="9" y="21" width="7" height="9" rx="1.5"/><path d="M36 20h8v12l-4-3-4 3z"/><circle cx="63" cy="26" r="2.6"/><circle cx="71.5" cy="26" r="2.6"/></g>
  <circle cx="101" cy="26" r="15" class="ig-hi" stroke-width="2.5"/><path d="M94 23l7 7 7-7" class="ig-ink" ${ST}/>`);
/** A ringed row of the share sheet: a box with a plus and the words. */
const addRowWord = word => `<span class="ig-chip">${svg(`<rect x="4" y="4" width="16" height="16" rx="4"/><path d="M12 8.5v7M8.5 12h7"/>`, '0 0 24 24').replace('<svg', `<svg ${ST} stroke-width="2.2"`)}<span>${esc(word)}</span></span>`;
/** The confirm screen: "Open as Web App" on, and Add at the top right. */
const addScreenDrawing = word => svg(`<rect x="2" y="4" width="116" height="44" rx="10" class="ig-well" stroke-width="1.5"/>
  <rect x="10" y="12" width="30" height="4" rx="2" class="ig-fill2" opacity=".6"/><rect x="10" y="32" width="44" height="4" rx="2" class="ig-fill2"/>
  <rect x="62" y="27" width="22" height="14" rx="7" class="ig-ok"/><circle cx="77" cy="34" r="5" fill="#fff"/>
  <rect x="84" y="8" width="32" height="14" rx="7" class="ig-hi" stroke-width="2"/>
  <text x="100" y="18.3" text-anchor="middle" class="ig-txt"${word.length > 4 ? ' textLength="27" lengthAdjust="spacingAndGlyphs"' : ''}>${esc(word)}</text>`);
/** Chrome's menu: three dots stacked. */
const menuDrawing = () => toolbar(`<circle cx="98" cy="26" r="15" class="ig-hi" stroke-width="2.5"/>
  <g class="ig-fill"><circle cx="98" cy="18.5" r="2.6"/><circle cx="98" cy="26" r="2.6"/><circle cx="98" cy="33.5" r="2.6"/></g>`);
/** A menu row: a box with a plus, and lines for the words. */
const addRowDrawing = () => svg(`<rect x="2" y="8" width="116" height="36" rx="12" class="ig-hi" stroke-width="2.5"/>
  <g class="ig-ink" ${ST}><rect x="14" y="17" width="18" height="18" rx="4"/><path d="M23 21v10m-5-5h10"/></g>
  <rect x="42" y="21" width="62" height="4" rx="2" class="ig-fill2"/><rect x="42" y="29" width="40" height="4" rx="2" class="ig-fill2" opacity=".6"/>`);
const confirmWord = word => `<span class="ig-pill">${esc(word)}</span>`;
const chevron = `<svg class="ig-chev" viewBox="0 0 12 12" aria-hidden="true" ${ST}><path d="M4 2l4 4-4 4"/></svg>`;

// the browser's own words, as the phone shows them (Dutch/Spanish phones show their own language)
const PHONE = {
  en: { add: 'Add to Home Screen', confirm: 'Add', install: 'Install' },
  nl: { add: 'Zet op beginscherm', confirm: 'Voeg toe', install: 'Installeer' },
  es: { add: 'Añadir a pantalla de inicio', confirm: 'Añadir', install: 'Instalar' },
  pt: { add: 'Adicionar ao ecrã principal', confirm: 'Adicionar', install: 'Instalar' },
};
const W = { add: () => (PHONE[lang()] || PHONE.en).add, confirm: () => (PHONE[lang()] || PHONE.en).confirm, install: () => (PHONE[lang()] || PHONE.en).install };
const afterShareLine = () => compact(safariVersion()) ? t('Tap View More, then Add to Home Screen, then Add') : t('Tap Add to Home Screen, then Add');
const afterSharePictures = () => {
  const pics = [...(compact(safariVersion()) ? [viewMoreDrawing()] : []), addRowWord(W.add()), addScreenDrawing(W.confirm())];
  return `<div class="ig-after">${pics.map(p => `<span class="ig-mini">${p}</span>`).join(chevron)}</div>`;
};
const stepsHTML = steps => `<ol class="ig-steps">${steps.map((s, i) => `<li><span class="ig-n">${i + 1}</span><span class="ig-pic">${s.pic}</span><span class="ig-tx"><b>${esc(s.text)}</b>${s.note ? `<small>${esc(s.note)}</small>` : ''}</span></li>`).join('')}</ol>`;
const appLine = () => `<p class="ig-why">${esc(t('It opens full screen like an app, and works offline.'))}</p>`;

/** Copy the page's address (for opening it in Safari or Chrome). */
async function copyLink() {
  const url = location.origin + location.pathname;
  try { await navigator.clipboard.writeText(url); toast(t('Link copied')); } catch { prompt(t('Copy link'), url); }
}

/** Show the guide for this browser. */
export function showInstallGuide() {
  const b = installBrowser();
  if (b === 'ios-safari') return safariGuide();
  if (b === 'android' && deferred) {
    const m = modal(`<h3>${esc(t('Add to Home Screen'))}</h3>${appLine()}<button class="btn wide" id="ig-now">${esc(t('Install SuomiT'))}</button>`, { cls: 'ig-modal' });
    m.el.querySelector('#ig-now').onclick = () => promptInstall().then(() => m.close());
    return;
  }
  let body;
  if (b === 'android') body = stepsHTML([
    { pic: menuDrawing(), text: t('Tap the menu'), note: t('Top right of Chrome') },
    { pic: addRowDrawing(), text: t('Add to Home screen'), note: t('Or "Install app"') },
    { pic: confirmWord(W.install()), text: t('Tap Install') }]);
  else if (b === 'ios-other' || b === 'android-inapp') body = `<p>${esc(b === 'ios-other' ? t('Only Safari can put SuomiT on your home screen. Copy the link and open it in Safari.') : t("This app's browser can't put SuomiT on your home screen. Copy the link and open it in Chrome."))}</p><button class="btn ghost wide" id="ig-copy">${esc(t('Copy link'))}</button>`;
  else body = `<p>${esc(t('On your phone: open this page in Safari (iPhone) or Chrome (Android) and tap Add to Home Screen again.'))}</p><p class="small">${esc(t('On a computer: Chrome or Edge have an install button at the right of the address bar. Safari on a Mac: File → Add to Dock.'))}</p>`;
  const m = modal(`<h3>${esc(t('Add to Home Screen'))}</h3>${appLine()}${body}<button class="btn wide" id="ig-ok">${esc(t('Got it'))}</button>`, { cls: 'ig-modal' });
  m.el.querySelector('#ig-copy')?.addEventListener('click', copyLink);
  m.el.querySelector('#ig-ok').onclick = () => m.close();
}

/** Safari: a big arrow nudging at Share (or the ⋯ menu that holds it), "Tap Share", and one card with the rest. */
function safariGuide() {
  const wrap = document.createElement('div');
  wrap.className = 'ig-over';
  wrap.setAttribute('role', 'dialog'); wrap.setAttribute('aria-modal', 'true'); wrap.setAttribute('aria-label', t('Add to Home Screen'));
  const draw = () => {
    const tg = shareTarget(), top = tg.edge === 'top';
    const label = tg.via === 'more' ? t('Tap ⋯, then Share') : t('Tap Share');
    const hint = tg.via === 'more' ? t('A Share button in your bar? Tap that.') : top ? t('At the top right of Safari') : t('Bar hidden? Tap the bottom edge.');
    const pos = tg.right !== undefined ? `right:${tg.right}px;transform:translateX(50%)` : `left:${tg.left * 100}%;transform:translateX(-50%)`;
    const arrow = `<div class="ig-arrow-row${top ? ' top' : ''}"><div class="ig-arrow" style="${pos}"><div class="${top ? 'ig-flip' : ''}"><svg class="ig-big" viewBox="0 0 64 96" aria-hidden="true"><path d="M21 6h22v44h15L32 88 6 50h15z"/></svg></div></div></div>`;
    const callout = `<div class="ig-call"><p class="ig-label">${esc(label).replace('⋯', '<span class="ig-dots">⋯</span>')}</p><p class="ig-hint">${esc(hint)}</p></div>`;
    const card = `<div class="ig-card"><p class="eyebrow">${esc(t('Then'))}</p><h3>${esc(afterShareLine())}</h3>${afterSharePictures()}${appLine()}<button class="btn wide" id="ig-ok">${esc(t('Got it'))}</button></div>`;
    wrap.innerHTML = top ? `${arrow}<div class="ig-stack">${callout}${card}</div>` : `<div class="ig-sp"></div>${card}<div class="ig-sp2"></div>${callout}${arrow}`;
    wrap.classList.toggle('top', top);
    wrap.querySelector('#ig-ok').onclick = close;
  };
  const onKey = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); close(); } };
  const close = () => { removeEventListener('resize', draw); document.removeEventListener('keydown', onKey, true); wrap.classList.remove('in'); setTimeout(() => wrap.remove(), 220); };
  draw();
  addEventListener('resize', draw); // turning the phone moves Safari's bar
  document.addEventListener('keydown', onKey, true);
  wrap.addEventListener('click', e => { if (!e.target.closest('.ig-card')) close(); });
  document.body.appendChild(wrap);
  requestAnimationFrame(() => wrap.classList.add('in'));
}
