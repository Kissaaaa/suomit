// Practice session runner: renders questions, checks answers, schedules reviews, awards XP.
import * as store from './store.js';
import { icon } from './icons.js';
import { gradeAnswer, same, norm } from './fi.js';
import { chestHTML, wireChest } from './chest.js';
import { speak, sfx, buzz, stopSpeaking } from './audio.js';
import { esc, fw, fwIf, toast, confetti, mascotSVG, shuffle } from './ui.js';
import { lookup, isFinnish, phraseLookup } from './lexicon.js';
import { vocabQ } from './exercises.js';
import { VOCAB_BY_ID } from '../data/vocab.js';
import { itemWord, meaning } from './plan.js';
import { t, tx } from './i18n.js';
import * as G from './gamify.js';

const PRAISE = ['Oikein!', 'Hienoa!', 'Mahtavaa!', 'Loistavaa!', 'Upeaa!', 'Hyvä!', 'Täydellistä!', 'Juuri niin!', 'Erinomaista!', 'Nappiin!'];
const pickP = a => a[Math.floor(Math.random() * a.length)];
/** After a wrong answer you type the Finnish word yourself before moving on. null = nothing sensible to type
 *  (digits, English answers, whole sentences). */
export function copyTarget(q) {
  const w = q.item && itemWord(q.item);
  let s = w ? w.fi : q.kind === 'mc' && q.fiChoices ? q.answer : q.kind === 'type' && !q.numeric ? (Array.isArray(q.answer) ? q.answer[0] : q.answer) : null;
  if (!s) return null;
  s = String(s).replace(/[.!?]+$/, '').trim();
  // nothing to copy for labels such as "-läinen (ä ö y)": an ending with its rule is not a word
  if (!/[a-zåäö]/i.test(s) || /\d|€|[()]|^-/.test(s) || /^type /i.test(s) || s.split(/\s+/).length > 6) return null;
  return s;
}

/** Your answer against the right one: the letters that are not shared (by the longest common run of letters) are
 *  marked, in yours what is wrong or extra, in the right one what you missed. → [yoursHTML, rightHTML] */
export function diffMarks(a, b) {
  const A = [...a], B = [...b], n = A.length, m = B.length, low = s => s.toLocaleLowerCase('fi');
  const L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = low(A[i]) === low(B[j]) ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const inA = new Array(n).fill(false), inB = new Array(m).fill(false);
  for (let i = 0, j = 0; i < n && j < m;) {
    if (low(A[i]) === low(B[j])) { inA[i++] = inB[j++] = true; } else if (L[i + 1][j] >= L[i][j + 1]) i++; else j++;
  }
  const mark = (chars, keep) => { let out = '', open = false; chars.forEach((c, k) => { if (!keep[k] !== open) { out += open ? '</mark>' : '<mark>'; open = !open; } out += esc(c); }); return out + (open ? '</mark>' : ''); };
  return [mark(A, inA), mark(B, inB)];
}

/** Long text in a text field: press and drag sideways to see its start or end (also once it is answered). */
export function dragScroll(inp) {
  if (!inp) return;
  let x0 = 0, s0 = 0, id = null, moved = false;
  inp.addEventListener('pointerdown', e => { if (inp.scrollWidth <= inp.clientWidth) return; id = e.pointerId; x0 = e.clientX; s0 = inp.scrollLeft; moved = false; });
  inp.addEventListener('pointermove', e => {
    if (e.pointerId !== id) return;
    const dx = e.clientX - x0;
    if (!moved && Math.abs(dx) < 6) return;
    if (!moved) { moved = true; try { inp.setPointerCapture(id); } catch { } }
    inp.scrollLeft = s0 - dx; e.preventDefault();
  });
  const end = e => { if (e.pointerId === id) id = null; };
  inp.addEventListener('pointerup', end); inp.addEventListener('pointercancel', end);
}

/** What the feedback shows for every answer: the whole Finnish answer (a sentence where there is one) and what it
 *  means in the learner's language. Questions say it themselves (full, tr); otherwise it is worked out from the answer. */
export function fullAnswer(q, ans) {
  const a = String(ans ?? '');
  const fi = q.full || (isFinnish(a) || q.fiChoices ? a : '');
  let tr = q.tr || '';
  if (!tr && fi && !fi.includes(' ')) { const e = lookup(fi.replace(/[!?.]$/, '')); if (e) tr = e.en; }
  if (!tr && fi) { const p = phraseLookup(fi); if (p) tr = t(p.en); }  // a phrase from the word list ("Hyvää iltaa!")
  if (!tr && !isFinnish(a) && a !== fi && !/^\d/.test(a)) tr = a; // a meaning was the answer (What does it mean?)
  if (!tr && /^\d[\d\s:.,]* = /.test(fi)) tr = fi.split(' = ')[0];   // "48 = neljäkymmentäkahdeksan": the number is the meaning
  return { fi, tr: tr === fi ? '' : tr };
}
/** Bold the answer's words inside the full sentence ("Minä juon <b>kahvia</b>"). */
function hl(html, ans) {
  const ws = new Set(String(ans || '').toLowerCase().split(/[\s.,!?]+/).filter(Boolean));
  const n = (html.match(/class="fw"/g) || []).length;
  return ws.size && ws.size < n ? html.replace(/<span class="fw">([^<]+)<\/span>/g, (m, w) => ws.has(w.toLowerCase()) ? `<span class="fw hl">${w}</span>` : m) : html;
}

/**
 * opts: { title, questions, mode: 'learn'|'review'|'drill'|'speed'|'flash', seconds, onFinish(result), xpPer }
 */
export function runSession(opts) {
  // nothing to ask (no learned words yet, an empty list, …): don't open an empty session that scores 0 %
  if (!opts.questions?.length) {
    toast(t('Nothing to practise here yet. Learn a few words first!'), 'alert');
    // Again kept the last session's history entry for this one: give it back
    if (history.state?.suomitSession && document.getElementById('session').hidden) history.back();
    return;
  }
  const root = document.getElementById('session');
  const S = store.state();
  const queue = [...opts.questions];
  const total0 = queue.length;
  const graded = new Set(), skillStats = {};
  let noListen = false; // "Can't listen now": the rest of this session skips every listening question
  let i = 0, combo = 0, bestCombo = 0, ok = 0, bad = 0, xp = 0, done = 0, finished = false, startT = Date.now(), qStart = 0;
  const coinsBefore = store.coins();
  let timer = null, timeLeft = opts.seconds || 0;
  root.hidden = false; document.body.classList.add('in-session');
  root.innerHTML = `
    <div class="s-top">
      <button class="s-x" aria-label="${t('Quit')}">${icon('x')}</button>
      <div class="s-bar"><div class="s-fill"></div></div>
      ${opts.seconds ? `<div class="s-timer">${icon('clock')} <b>${timeLeft}</b></div>` : ''}
      <div class="s-combo" title="${t('Combo')}"><span>${icon('flame')}</span><b>0</b></div>
    </div>
    <div class="s-body"><div class="s-card"></div></div>
    <div class="s-foot"></div>`;
  const $ = s => root.querySelector(s);
  // a double tap must not reach the buttons that appear under the finger: Continue → the next question's
  // "I don't know", Check → Continue. Taps in the first moment after the card or the buttons change are ignored.
  let swapT = 0;
  const swapped = () => { swapT = performance.now(); };
  for (const el of [$('.s-body'), $('.s-foot')]) el.addEventListener('click', e => {
    // real taps and clicks only (e.detail > 0): the keyboard shortcuts click buttons on purpose
    if (e.detail > 0 && performance.now() - swapT < 320 && e.target.closest('button')) { e.stopImmediatePropagation(); e.preventDefault(); }
  }, true);
  const quit = () => { if (done < 2 || confirm(t('Quit this session? Progress so far is saved.'))) { finish(true); return true; } return false; };
  $('.s-x').onclick = quit;
  // the phone's back button (or swipe) quits the session like the X, instead of changing the page under it or,
  // on Android, closing the app mid-session. One history entry is shared by back-to-back sessions (Again).
  if (!history.state?.suomitSession) history.pushState({ suomitSession: 1 }, '');
  let popped = false;
  const onPop = () => {
    if (root.hidden) return;
    if (finished) { popped = true; close(); return; }
    if (quit()) popped = true; else history.pushState({ suomitSession: 1 }, '');
  };
  addEventListener('popstate', onPop);
  if (opts.seconds) timer = setInterval(() => { timeLeft--; $('.s-timer b').textContent = timeLeft; if (timeLeft <= 5) $('.s-timer').classList.add('hot'); if (timeLeft <= 0) finish(); }, 1000);

  function progress() {
    const pct = opts.seconds ? (1 - timeLeft / opts.seconds) * 100 : Math.min(100, done / Math.max(1, done + queue.length - i) * 100);
    $('.s-fill').style.width = pct + '%';
    const c = $('.s-combo'); c.querySelector('b').textContent = combo; c.classList.toggle('on', combo >= 3);
  }

  function next() {
    if (finished) return;
    while (noListen && queue[i]?.listen) queue.splice(i, 1);
    if (i >= queue.length) return finish(noListen && ok + bad < 1);
    const q = queue[i];
    qStart = Date.now();
    render(q);
    progress();
  }

  function render(q) {
    const card = $('.s-card'), foot = $('.s-foot');
    card.className = 's-card pop-in no-tap'; foot.innerHTML = ''; foot.className = 's-foot'; swapped();
    const listenBtns = q.listen || q.kind === 'intro' || q.kind === 'flash'
      ? `<div class="listen"><button class="say" data-r="1">${icon('speaker')}</button><button class="say slow" data-r=".55">${icon('slow')}</button></div>` : '';
    const earOff = q.listen ? `<button class="no-ear" data-quiet>${icon('mute')}<span>${t("Can't listen now")}</span></button>` : '';
    if (q.kind === 'intro') {
      const w = q.word;
      card.innerHTML = `<div class="tag new">${t('New word')}</div>
        <div class="big fi">${fw(w.fi)}</div><div class="en-big">${esc(meaning(w))}</div>
        ${w.gen ? `<div class="forms"><span>${t('genitive')} <b>${w.gen}</b></span><span>${t('partitive')} <b>${w.part}</b></span><span>${t('plural')} <b>${w.pl}</b></span></div>` : ''}
        ${w.ex ? `<p class="fi ex">${fw(w.ex.fi)}<br><span class="muted">${esc(tx(w.ex.en))}</span></p>` : ''}${listenBtns}
        <p class="muted small">${t('Say it out loud twice. Saying it helps you remember.')}</p>`;
      foot.innerHTML = `<button class="btn wide go">${t('Got it')} →</button>`;
      card.classList.remove('no-tap'); // the meaning is on the card already: its words (and the example's) can be looked up
      foot.querySelector('.go').onclick = () => {
        // follow up with a recall question 2–3 cards later
        queue.splice(Math.min(queue.length, i + 3), 0, vocabQ(w, { force: Math.random() < .5 ? 'mcFiEn' : 'mcEnFi' }));
        i++; next();
      };
      speak(w.fi); wireSay(q); return;
    }
    if (q.kind === 'flash') return renderFlash(q);
    const tag = q.skill ? q.skillName : q.tag;
    const head = `${tag ? `<div class="tag">${esc(tag)}</div>` : ''}${q.prompt}${q.hint ? `<div class="en-hint">${esc(q.hint)}</div>` : ''}${q.sub ? `<div class="sub">${esc(q.sub)}</div>` : ''}${listenBtns}${earOff}`;
    if (q.kind === 'mc') {
      // one column when a choice would not fit half the width (long Finnish words cannot wrap: kaksikymmentäviisi)
      const fit = innerWidth < 360 ? 9 : innerWidth < 430 ? 11 : 22;
      card.innerHTML = head + `<div class="choices ${q.choices.some(c => String(c).length > fit) ? 'col' : ''}">${q.choices.map((c, k) => `<button class="choice" data-k="${k}"><span class="kn">${k + 1}</span>${q.fiChoices ? fw(c, { known: true }) : esc(c)}</button>`).join('')}</div>`;
      card.querySelectorAll('.choice').forEach(b => b.onclick = e => { if (b.closest('.answered')) return; answer(q, q.choices[+b.dataset.k], b); });
      foot.innerHTML = `<button class="know" data-quiet aria-label="${esc(t('Skip: I know this one'))}" title="${esc(t('Skip: I know this one'))}">${icon('skip')}</button>`;
    } else if (q.kind === 'type') {
      card.innerHTML = head + `<div class="type-wrap"><input class="ans" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="done" placeholder="${q.numeric ? '123' : 'Kirjoita…'}" ${q.numeric ? 'inputmode="numeric"' : ''}>
        ${q.numeric ? '' : `<div class="dots"><button data-ch="ä">ä</button><button data-ch="ö">ö</button></div>`}</div>`;
      foot.innerHTML = `<button class="know" data-quiet aria-label="${esc(t('Skip: I know this one'))}" title="${esc(t('Skip: I know this one'))}">${icon('skip')}</button><button class="btn ghost skip" data-quiet>${t("I don't know")}</button><button class="btn go" data-quiet>${t('Check')}</button>`;
      const inp = card.querySelector('.ans'); dragScroll(inp);
      card.querySelectorAll('[data-ch]').forEach(b => b.onpointerdown = e => { e.preventDefault(); const s = inp.selectionStart; inp.value = inp.value.slice(0, s) + b.dataset.ch + inp.value.slice(inp.selectionEnd); inp.setSelectionRange(s + 1, s + 1); });
      inp.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); if (inp.value.trim()) answer(q, inp.value); } };
      foot.querySelector('.go').onclick = () => inp.value.trim() ? answer(q, inp.value) : inp.focus();
      foot.querySelector('.skip').onclick = () => answer(q, '');
      setTimeout(() => inp.focus({ preventScroll: true }), 60);
    } else if (q.kind === 'tiles') {
      card.innerHTML = head + `<div class="tile-ans"></div><div class="tile-bank">${q.tiles.map((x, k) => `<button class="tile" data-k="${k}">${esc(x)}</button>`).join('')}</div>`;
      const ans = card.querySelector('.tile-ans'), bank = card.querySelector('.tile-bank');
      // tap a word: it moves into the answer box (in the order you tap) and leaves an empty slot in the bank;
      // tap it in the box to send it back
      const locked = () => card.classList.contains('answered');
      bank.onclick = e => {
        const b = e.target.closest('.tile'); if (!b || locked() || b.classList.contains('used')) return;
        sfx('tap'); const c = b.cloneNode(true); c.dataset.src = b.dataset.k; b.classList.add('used'); b.disabled = true; ans.appendChild(c);
      };
      ans.onclick = e => {
        const b = e.target.closest('.tile'); if (!b || locked()) return;
        const src = bank.querySelector(`[data-k="${b.dataset.src}"]`); src.classList.remove('used'); src.disabled = false; b.remove();
      };
      foot.innerHTML = `<button class="know" data-quiet aria-label="${esc(t('Skip: I know this one'))}" title="${esc(t('Skip: I know this one'))}">${icon('skip')}</button><button class="btn ghost skip" data-quiet>${t("I don't know")}</button><button class="btn go" data-quiet>${t('Check')}</button>`;
      foot.querySelector('.go').onclick = () => {
        if (!ans.children.length) { ans.classList.remove('shake'); void ans.offsetWidth; ans.classList.add('shake'); return; }
        answer(q, [...ans.children].map(x => x.textContent).join(' '));
      };
      foot.querySelector('.skip').onclick = () => answer(q, '');
    }
    foot.querySelector('.know')?.addEventListener('click', () => knowIt(q));
    card.querySelector('.no-ear')?.addEventListener('click', () => {
      if (card.classList.contains('answered')) return;
      noListen = true; stopSpeaking(); sfx('off');
      toast(t('No more listening questions in this lesson.'));
      next();
    });
    wireSay(q);
    if (q.listen) { // the big speaker / phone / cloud picture in the prompt plays the sound too
      const big = card.querySelector('.big');
      if (big) { big.classList.add('say-big'); big.setAttribute('role', 'button'); big.setAttribute('aria-label', t('Play again')); big.onclick = () => speak(q.say); }
      setTimeout(() => speak(q.say), 250);
    }
    else if (q.autoSay && store.state().profile.autoSpeak) setTimeout(() => speak(q.say), 200);
  }
  function wireSay(q) { root.querySelectorAll('.say').forEach(b => b.onclick = () => speak(q.say, { rate: +b.dataset.r === 1 ? undefined : +b.dataset.r })); }

  function renderFlash(q) {
    const w = q.word, card = $('.s-card'), foot = $('.s-foot');
    const front = q.dir === 'en' ? `<div class="big">${esc(meaning(w))}</div>` : `<div class="big fi">${fw(w.fi)}</div>`;
    card.innerHTML = `<div class="flash"><div class="flash-front">${front}<div class="sub">${t('Tap to flip')}</div></div></div>`;
    foot.innerHTML = `<button class="btn wide go">${t('Show answer')}</button>`;
    if (q.dir !== 'en') speak(w.fi);
    const flip = () => {
      sfx('flip');
      card.classList.remove('no-tap'); // flipped: the answer is out, so its words can be tapped
      card.innerHTML = `<div class="flash flipped">${front}<hr><div class="${q.dir === 'en' ? 'big fi' : 'en-big'}">${q.dir === 'en' ? fw(w.fi) : esc(meaning(w))}</div>
        ${w.gen ? `<div class="forms"><span>${t('gen')} <b>${w.gen}</b></span><span>${t('part')} <b>${w.part}</b></span><span>${t('pl')} <b>${w.pl}</b></span></div>` : ''}
        <div class="listen"><button class="say" data-r="1">${icon('speaker')}</button><button class="say slow" data-r=".55">${icon('slow')}</button></div></div>`;
      wireSay(q); if (q.dir === 'en') speak(w.fi);
      swapped(); foot.innerHTML = `<div class="grades">${[[t('Again'), 1, 'g1'], [t('Hard'), 2, 'g2'], [t('Good'), 3, 'g3'], [t('Easy'), 4, 'g4']].map(([n, g, c]) => `<button class="btn ${c}" data-g="${g}"><small>${g}</small>${n}</button>`).join('')}</div>`;
      foot.querySelectorAll('[data-g]').forEach(b => b.onclick = () => flashGrade(q, +b.dataset.g));
    };
    card.onclick = e => { if (!e.target.closest('.say,.fw') && !card.querySelector('.flipped')) flip(); };
    foot.querySelector('.go').onclick = flip;
    q._flip = flip;
  }
  function flashGrade(q, g) {
    store.grade(q.item, g);
    const good = g >= 2;
    if (good) { ok++; combo++; addXp(1.25); } else { bad++; combo = 0; if (!q._retry) queue.push({ ...q, _retry: true }); }
    track(good, q); done++; i++; next();
  }

  function addXp(n) { xp += n; store.addXp(n); }
  function track(good, q) {
    const d = store.dayRec(); d.ans++; if (good) d.ok++; if (q.listen && good) d.listen++;
    bestCombo = Math.max(bestCombo, combo); d.best = Math.max(d.best || 0, combo);
    if (combo > (store.state().best.combo || 0)) store.state().best.combo = combo;
    if (q.skill) { const s = skillStats[q.skill] ||= { ok: 0, n: 0 }; s.n++; if (good) s.ok++; }
    store.save();
  }

  /** The red » button: you know this one. Counted as a right answer, no feedback sheet, and graded Easy so the
   *  word comes back much later. */
  function knowIt(q) {
    const card = $('.s-card');
    if (card.classList.contains('answered')) return;
    card.classList.add('answered');
    ok++; combo++; addXp(opts.mode === 'speed' ? 1.25 : q._retry ? 1.25 : 2.5);
    sfx('ok'); buzz('ok');
    track(true, q);
    if (q.item && !graded.has(q.item)) { graded.add(q.item); store.grade(q.item, 4); }
    if (q.sent) { const sent = store.state().sent ||= {}; sent[q.sent] = Date.now(); store.save(); }
    stopSpeaking();
    done++; progress(); i++; next();
  }

  function answer(q, input, btn) {
    const card = $('.s-card'), foot = $('.s-foot');
    if (card.classList.contains('answered')) return;
    card.classList.add('answered'); card.classList.remove('no-tap');
    const res = gradeAnswer(q, input, { strictDots: S.profile.strictDots });
    const good = res.ok, first = !q._retry;
    // UI marks
    if (q.kind === 'mc') card.querySelectorAll('.choice').forEach(b => {
      b.setAttribute('aria-disabled', 'true'); const c = q.choices[+b.dataset.k]; // (not disabled: its words stay tappable)
      if (same(c, q.answer)) b.classList.add('right'); else if (b === btn) b.classList.add('wrong');
    });
    card.querySelectorAll('input').forEach(x => { x.readOnly = true; x.blur(); x.classList.add(good ? 'right' : 'wrong'); }); // readonly: a long answer can still be dragged sideways
    card.querySelector('.tile-ans')?.classList.add(good ? 'right' : 'wrong');
    // scoring
    if (good) {
      ok++; combo++;
      addXp(opts.mode === 'speed' ? 1.25 : first ? 2.5 : 1.25);
      if (combo > 0 && combo % 5 === 0) { addXp(1.25); sfx('combo'); buzz('ok'); $('.s-combo').classList.add('burst'); setTimeout(() => $('.s-combo')?.classList.remove('burst'), 600); }
      else { sfx('ok'); buzz('ok'); }
    } else { bad++; combo = 0; sfx('bad'); buzz('bad'); card.classList.add('shake'); }
    track(good, q);
    // spaced repetition
    if (q.item && !graded.has(q.item)) {
      graded.add(q.item);
      const fast = Date.now() - qStart < 6000;
      const g = !good ? 1 : res.grade !== 'exact' || res.alt ? 2 : (q.kind === 'type' || q.kind === 'tiles') && fast && store.card(q.item)?.reps ? 4 : 3;
      store.grade(q.item, g);
    }
    if (!good && !q._retry && opts.mode !== 'speed') {
      // a missed word comes back as a typing question: you have to produce it, not just recognise it
      const again = q.item && VOCAB_BY_ID[q.item] ? vocabQ(VOCAB_BY_ID[q.item], { force: 'typeEnFi' })
        : { ...q, ...(q.choices && { choices: shuffle(q.choices) }), ...(q.tiles && { tiles: shuffle(q.tiles) }) }; // new order: not answerable by position
      queue.splice(Math.min(queue.length, i + 3 + Math.floor(Math.random() * 3)), 0, { ...again, skill: q.skill, skillName: q.skillName, _retry: true });
    }
    done++; progress();
    if (opts.mode === 'speed') { setTimeout(() => { i++; next(); }, good ? 250 : 700); return; }
    // feedback sheet
    const ansShown = Array.isArray(q.answer) ? q.answer[0] : q.answer;
    const B = x => `<b>${esc(x)}</b>`;
    const note = res.grade === 'dots' ? `<div class="warn">${t('Careful with the dots: {word} (ä/ö change the meaning!)', { word: B(res.best) })}</div>`
      : res.grade === 'typo' ? `<div class="warn">${t('Small typo, the correct spelling is {word}', { word: B(res.best) })}</div>`
        : res.grade === 'length' ? `<div class="warn">${t('Watch the length! Double letters change the meaning in Finnish.')}</div>`
          : res.alt ? `<div class="warn">${t('Also correct! The word we were practising: {word}', { word: B(ansShown) })}</div>` : '';
    const target = good ? null : copyTarget(q);
    if (q.sent) { const sent = store.state().sent ||= {}; sent[q.sent] = Date.now(); store.save(); }
    const { fi: full, tr } = fullAnswer(q, ansShown);
    // typed and wrong: your answer and the right one, the letters that differ marked in each
    const typed = !good && q.kind === 'type' && String(input || '').trim() ? String(input).trim().replace(/\s+/g, ' ') : '';
    const diff = typed ? diffMarks(typed, String(res.best || ansShown)) : null;
    foot.className = 's-foot fb ' + (good ? 'good' : 'bad'); swapped();
    foot.innerHTML = `<div class="fb-txt">
        <div class="fb-h">${good ? '✓ ' + pickP(PRAISE) : '✗ Oikea vastaus:'}</div>
        ${diff ? `<div class="diff"><div class="d-you" aria-label="${esc(t('Your answer'))}"><span class="d-ic">✗</span><span class="fi">${diff[0]}</span></div><div class="d-ok"><span class="d-ic">✓</span><span class="fi">${diff[1]}</span></div></div>` : ''}
        ${!good && !diff && ansShown && (!full || !norm(full).includes(norm(ansShown))) && norm(tr) !== norm(ansShown) ? `<div class="fb-a">${fwIf(ansShown)}</div>` : ''}
        ${full && !(diff && norm(full) === norm(res.best || ansShown)) ? `<div class="fb-a fi">${hl(fw(full), norm(full) === norm(ansShown) ? '' : ansShown)}</div>` : ''}
        ${tr && norm(tr) !== norm(full) ? `<div class="fb-tr">${esc(tr)}</div>` : ''}
        ${q.reveal && ![tr, full].some(x => x && norm(x) === norm(q.reveal)) ? `<div class="muted small">${fwIf(q.reveal)}</div>` : ''}
        ${note}${q.explain && (!good || res.grade !== 'exact') ? `<div class="explain">${q.explain}</div>` : ''}
      </div>
      ${target ? `<div class="copy">
        <div class="copy-row"><input class="ans copy-in" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="go" placeholder="${esc(target)}" aria-label="${esc(t('Type it to continue: {word}', { word: target }))}">
        <div class="dots"><button data-ch="ä">ä</button><button data-ch="ö">ö</button></div></div></div>` : ''}
      <div class="fb-btns">${q.say ? `<button class="say-a" aria-label="${t('Listen')}">${icon('speaker')}</button>` : ''}<button class="btn go" ${target ? 'disabled' : ''}>${good ? t('Continue') : target ? t('Type it first') : t('Got it')}</button></div>`;
    // the right/wrong sound first, then the voice (on iPhone a starting voice clip can cut the sound off)
    const qi = i;
    if ((q.say && !q.listen) || (q.listen && !good)) setTimeout(() => { if (i === qi && !finished) speak(q.say); }, 380);
    foot.querySelector('.say-a')?.addEventListener('click', () => speak(q.say));
    const go = foot.querySelector('.go'); go.onclick = () => { if (!go.disabled) { i++; next(); } };
    if (target) {
      const inp = foot.querySelector('.copy-in'); dragScroll(inp);
      const matches = () => gradeAnswer({ kind: 'type', answer: target }, inp.value, { strictDots: true }).grade === 'exact';
      const update = () => { const m = matches(); if (m && go.disabled) sfx('tap'); go.disabled = !m; go.textContent = m ? t('Continue') : t('Type it first'); inp.classList.toggle('right', m); };
      inp.addEventListener('input', update);
      foot.querySelectorAll('[data-ch]').forEach(b => b.onpointerdown = e => { e.preventDefault(); const p = inp.selectionStart ?? inp.value.length; inp.value = inp.value.slice(0, p) + b.dataset.ch + inp.value.slice(inp.selectionEnd ?? p); inp.setSelectionRange(p + 1, p + 1); update(); });
      inp.onkeydown = e => {
        if (e.key !== 'Enter') return;
        e.preventDefault(); e.stopPropagation();
        if (matches()) go.click(); else { inp.classList.remove('shake'); void inp.offsetWidth; inp.classList.add('shake'); sfx('bad'); buzz('bad'); }
      };
      inp.focus({ preventScroll: true }); // synchronous: still inside the tap, so iOS opens the keyboard
    } else setTimeout(() => go.focus({ preventScroll: true }), 30);
  }

  function onKey(e) {
    if (root.hidden || finished || e.repeat) return; // a held key must not grade card after card
    const q = queue[i]; if (!q) return;
    const card = $('.s-card'), inInput = e.target.tagName === 'INPUT';
    if (q.kind === 'mc' && !card.classList.contains('answered') && /^[1-4]$/.test(e.key)) { const b = card.querySelectorAll('.choice')[+e.key - 1]; b?.click(); }
    else if (q.kind === 'flash') {
      if (!card.querySelector('.flipped') && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); q._flip?.(); }
      else if (card.querySelector('.flipped') && /^[1-4]$/.test(e.key)) flashGrade(q, +e.key);
    } else if (card.classList.contains('answered') && e.key === 'Enter' && !inInput) { e.preventDefault(); $('.s-foot .go')?.click(); }
    else if (card.classList.contains('answered') && e.key === 'Enter' && inInput) { e.preventDefault(); $('.s-foot .go')?.click(); }
    else if (q.kind === 'intro' && e.key === 'Enter') $('.s-foot .go')?.click();
    else if (q.kind === 'tiles' && e.key === 'Enter' && !e.target.closest?.('button')) { e.preventDefault(); $('.s-foot .go')?.click(); } // Check
  }
  document.addEventListener('keydown', onKey);

  function finish(quit = false) {
    if (finished) return; finished = true;
    clearInterval(timer); stopSpeaking(); document.removeEventListener('keydown', onKey);
    for (const [sk, st] of Object.entries(skillStats)) if (st.n >= 3) store.gradeSkill(sk, st.ok / st.n);
    const total = ok + bad, acc = total ? ok / total : 0;
    const result = { ok, bad, total, acc, xp, bestCombo, quit, secs: Math.round((Date.now() - startT) / 1000), coins: store.coins() - coinsBefore };
    if (total >= 1 && !quit) G.unlock('first');
    if (total >= 10 && bad === 0 && opts.mode !== 'flash') G.unlock('perfect');
    opts.onFinish?.(result);
    const chest = total ? G.maybeChest() : 0;
    G.claimQuests(); G.checkAchievements({ session: true });
    if (quit && total < 3) { close(); if (chest) G.chestModal(chest, store.streak()); return; } // goal reached with the last answer: still say so
    showEnd(result, chest);
  }
  function showEnd(r, chest) {
    const goal = store.state().profile.goal, dxp = store.dayRec().xp, pct = Math.min(1, dxp / goal);
    const mood = r.acc >= .8 ? 'wow' : r.acc >= .5 ? 'happy' : 'sad';
    const title = r.acc >= .95 ? 'Täydellistä!' : r.acc >= .8 ? 'Mahtavaa!' : r.acc >= .6 ? 'Hyvää työtä!' : t('Sisua! Keep going');
    if (r.acc >= .8) { confetti(); sfx('win'); }
    root.innerHTML = `<div class="end">
      ${mascotSVG(undefined, { size: 130, mood })}
      <h2>${title}</h2>
      ${chestHTML(r)}
      <div class="end-stats">
        <div><b>${Math.round(r.acc * 100)}%</b><span>${t('accuracy')}</span></div>
        <div><b>${r.bestCombo}</b><span>${t('best combo')}</span></div>
        ${opts.mode === 'speed' ? `<div><b>${r.ok}</b><span>${t('points')}</span></div>` : `<div><b>${Math.floor(r.secs / 60)}:${String(r.secs % 60).padStart(2, '0')}</b><span>${t('time')}</span></div>`}
      </div>
      <div class="goal-bar"><div style="width:${pct * 100}%"></div><span>${t('{xp} / {goal} XP today', { xp: store.fmtXp(dxp), goal })}</span></div>
      ${opts.endExtra?.(r) || ''}
      <div class="end-btns"><button class="btn ghost again">↻ ${t('Again')}</button><button class="btn go">${t('Continue')}</button></div>
    </div>`;
    root.querySelector('.go').onclick = () => close();
    root.querySelector('.again').onclick = () => { close(!!opts.again); opts.again?.(); };
    wireChest(root);
    // the "goal reached" chest opens over the end screen; leaving before that shows it on the screen you go back to,
    // never over a new session
    if (chest) { goalChest = chest; chestT = setTimeout(() => { chestT = 0; G.chestModal(chest, store.streak()); }, 2600); }
  }
  let chestT = 0, goalChest = 0;
  function close(again) {
    if (root.hidden) return;
    removeEventListener('popstate', onPop);
    // leave the session's history entry (not when Again starts a new session straight away: it keeps the entry)
    if (!again && !popped && history.state?.suomitSession) history.back();
    root.hidden = true; root.innerHTML = ''; document.body.classList.remove('in-session'); opts.onClose?.();
    // the daily goal was reached: say so now (with Again, as a toast, so it never covers the new session)
    if (chestT) { clearTimeout(chestT); chestT = 0; if (!again) G.chestModal(goalChest, store.streak()); else toast(`${t('Daily goal reached')} · +${goalChest} markkaa`, 'gift', 3500); }
  }
  next();
}
