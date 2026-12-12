// Session planning: what to study next, in what mix. This is where the learning-science lives.
import * as store from './store.js';
import { VOCAB, VOCAB_BY_ID, TOPIC_BY_ID } from '../data/vocab.js';
import { LESSONS, LESSON_BY_ID } from '../data/course.js';
import { vocabQ, flashQ, skillQs, topicWords, SKILL_NAMES } from './exercises.js';
import { isLeech, retrievability, isLearned } from './srs.js';
import { t } from './i18n.js';
import { sentenceQs } from './sentences.js';

const shuffle = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const tagSkill = qs => qs.map(q => ({ ...q, skillName: SKILL_NAMES[q.skill] || '' }));
export const lessonWords = l => topicWords(l.topics);
/** How many of a lesson's words you know (practised, and remembered for at least a day). */
export function wordsKnown(l) {
  const ws = lessonWords(l), cards = store.state().cards;
  return { known: ws.filter(w => isLearned(cards[w.id])).length, total: ws.length };
}
export const itemWord = id => VOCAB_BY_ID[id] || (store.state().custom[id] && { id, ...store.state().custom[id], pos: 'custom', topics: [] });
/** A word's meaning in the learner's language (your own words keep the translation you typed). */
export const meaning = w => w.pos === 'custom' ? w.en : t(w.en);

/** First lesson that isn't complete: the "you are here" marker. */
export function currentLesson() {
  return LESSONS.find(l => (store.state().lessons[l.id]?.stars || 0) < 1) || LESSONS[LESSONS.length - 1];
}
/** Interleave: spread items of different kinds so the same skill never repeats back-to-back. */
function interleave(groups) {
  const out = [], gs = groups.filter(g => g.length).map(g => [...g]);
  while (gs.some(g => g.length)) {
    gs.sort((a, b) => b.length - a.length);
    for (const g of gs) {
      if (!g.length) continue;
      const last = out.at(-1)?.skill;
      // avoid the same skill twice in a row, but only if another group can go next (no infinite loop)
      if (last && g[0].skill === last && gs.some(o => o !== g && o.length && o[0].skill !== last)) continue;
      out.push(g.shift());
    }
  }
  return out;
}
/** New words not yet introduced, in course order (current lesson first). */
export function newWordsQueue(limit) {
  const S = store.state(), out = [];
  const cur = currentLesson(), order = [cur, ...LESSONS.filter(l => l !== cur)];
  for (const l of order) for (const w of lessonWords(l)) {
    if (!S.cards[w.id] && !out.includes(w)) out.push(w);
    if (out.length >= limit) return out;
  }
  return out;
}
/** The one-tap optimal session: due reviews + weakest due grammar + a few new words. */
export function dailyMix() {
  const S = store.state(), now = Date.now();
  const due = store.dueIds(now).map(itemWord).filter(Boolean);
  const reviews = due.slice(0, 18).map(w => vocabQ(w));
  // grammar skills: due ones first, then the current lesson's skills
  const cur = currentLesson();
  const touched = Object.entries(S.skills).filter(([, c]) => c.due <= now).sort((a, b) => a[1].due - b[1].due).map(([k]) => k);
  const skills = [...new Set([...touched, ...cur.skills.filter(s => s !== 'vocab')])].filter(s => SKILL_NAMES[s]).slice(0, due.length > 12 ? 1 : 2);
  const grammar = skills.map(s => tagSkill(skillQs(s, 4)));
  // whole sentences from your language into Finnish, once you know enough words to build them
  const sentences = Object.keys(S.cards).length >= 8 ? sentenceQs(3) : [];
  const nNew = Math.max(0, Math.min(6, 20 - reviews.length - grammar.flat().length - sentences.length));
  const fresh = newWordsQueue(nNew).map(w => vocabQ(w));
  const qs = [...fresh.slice(0, 2), ...interleave([reviews, ...grammar, fresh.slice(2), sentences])];
  return { questions: qs, summary: { reviews: reviews.length, fresh: fresh.length, skills } };
}
export function mixSummary() {
  // cards whose word was removed from the data are not reviewable, so don't count them
  const due = store.dueIds().filter(itemWord).length, nNew = due >= 18 ? 0 : Math.min(6, Math.max(0, 12 - due));
  return { due, fresh: nNew };
}

// ------------------------------------------------------------ lesson sessions
export function lessonLearn(l) {
  const S = store.state();
  const words = lessonWords(l);
  const unseen = words.filter(w => !S.cards[w.id]).slice(0, 7);
  const known = shuffle(words.filter(w => S.cards[w.id])).slice(0, Math.max(0, 6 - unseen.length));
  const sk = l.skills.filter(s => s !== 'vocab' && SKILL_NAMES[s]);
  const grammar = sk.map(s => tagSkill(skillQs(s, sk.length > 3 ? 3 : 4)));
  return [...unseen.map(w => vocabQ(w)), ...interleave([known.map(w => vocabQ(w)), ...grammar, sentenceQs(2, { lesson: l.id })])];
}
export function lessonPractice(l, n = 16) {
  const S = store.state();
  const words = lessonWords(l).sort((a, b) => retrievability(S.cards[a.id]) - retrievability(S.cards[b.id]));
  const sk = l.skills.filter(s => s !== 'vocab' && SKILL_NAMES[s]);
  const nWords = sk.length ? Math.min(words.length, Math.ceil(n * (l.revision ? .35 : .5))) : n;
  const vq = words.slice(0, nWords).map(w => S.cards[w.id] ? vocabQ(w) : vocabQ(w, { force: 'intro' }));
  const per = sk.length ? Math.ceil((n - vq.length) / sk.length) : 0;
  return interleave([vq, ...sk.map(s => tagSkill(skillQs(s, per))), sentenceQs(3, { lesson: l.id })]);
}
export function lessonTest(l, n = 20) {
  const words = shuffle(lessonWords(l)).slice(0, l.skills.length > 1 ? 8 : n);
  const sk = l.skills.filter(s => s !== 'vocab' && SKILL_NAMES[s]);
  const vq = words.map(w => vocabQ(w, { force: w.pos === 'p' || w.fi.includes(' ') ? 'mcEnFi' : 'typeEnFi' }));
  const per = sk.length ? Math.ceil((n - vq.length) / sk.length) : 0;
  return shuffle([...vq, ...sk.flatMap(s => tagSkill(skillQs(s, per)))]).slice(0, n);
}
export const skillDrill = (s, n = 12) => tagSkill(skillQs(s, n));

// ------------------------------------------------------------ vocab trainer sources
export function sourceWords(src) {
  const S = store.state();
  if (src === 'due') return store.dueIds().map(itemWord).filter(Boolean);
  if (src === 'weak') return Object.entries(S.cards).filter(([, c]) => isLeech(c) || (c.lapses >= 2 && retrievability(c) < .85)).map(([id]) => itemWord(id)).filter(Boolean);
  if (src === 'learned') return Object.keys(S.cards).map(itemWord).filter(Boolean);
  if (src === 'all') return VOCAB;
  if (src === 'new') return VOCAB.filter(w => !S.cards[w.id]);
  if (src.startsWith('list:')) return (S.lists.find(l => l.id === src.slice(5))?.items || []).map(itemWord).filter(Boolean);
  if (src.startsWith('topic:')) return (TOPIC_BY_ID[src.slice(6)]?.words || []).map(id => VOCAB_BY_ID[id]).filter(Boolean);
  if (src.startsWith('lesson:')) { const l = LESSON_BY_ID[src.slice(7)]; return l ? lessonWords(l) : []; }
  return [];
}
/** Trainer order: words you have never practised first (in list order), then the ones practised longest ago.
 *  Session after session this walks through the whole selection instead of drawing random words. */
export function trainerPick(words, n = 20) {
  const S = store.state(), seen = w => S.cards[w.id];
  const fresh = words.filter(w => !seen(w)), old = words.filter(seen).sort((a, b) => (seen(a).last || 0) - (seen(b).last || 0));
  return [...fresh, ...old].slice(0, n);
}
/** How far through a selection you are: words practised at least once / all. */
export const trainerProgress = words => ({ done: words.filter(w => store.state().cards[w.id]).length, total: words.length });

export function trainerQuestions(words, mode, n = 20) {
  const pool = shuffle(trainerPick(words, n));
  const one = w => w.pos === 'custom' ? customQ(w, mode) : null;
  // a word you have never seen gets its intro card first (meaning, forms, audio), then the exercise
  const intro = (w, q) => w.pos !== 'custom' && !store.state().cards[w.id] ? [vocabQ(w, { force: 'intro' }), q] : [q];
  switch (mode) {
    case 'flashFi': return pool.map(w => flashQ(w, 'fi'));
    case 'flashEn': return pool.map(w => flashQ(w, 'en'));
    case 'write': return pool.flatMap(w => intro(w, one(w) || vocabQ(w, { force: w.fi.split(' ').length >= 3 ? 'tiles' : 'typeEnFi' })));
    case 'listen': return pool.flatMap(w => intro(w, one(w) || vocabQ(w, { force: 'listenType' })));
    case 'mc': return pool.flatMap(w => intro(w, one(w) || vocabQ(w, { force: Math.random() < .5 ? 'mcFiEn' : 'mcEnFi' })));
    // a short list goes round again (a 10-word list ended a 60-second round in seconds)
    case 'speed': { const seq = []; while (words.length && seq.length < 60) seq.push(...shuffle(words)); return seq.slice(0, 80).map(w => one(w) || vocabQ(w, { force: Math.random() < .5 ? 'mcFiEn' : 'mcEnFi' })); }
    default: return pool.map(w => one(w) || vocabQ(w));
  }
}
function customQ(w, mode) {
  if (mode === 'flashFi' || mode === 'flashEn') return flashQ(w, mode === 'flashEn' ? 'en' : 'fi');
  if (mode === 'listen') return { kind: 'type', listen: true, item: w.id, say: w.fi, prompt: '<div class="big"><svg class="ic xl" viewBox="0 0 24 24"><path d="M4 9h4l5-4v14l-5-4H4zM16.5 9a4 4 0 0 1 0 6M19 6.5a7.5 7.5 0 0 1 0 11"/></svg></div>', sub: t('Type what you hear'), answer: w.fi, reveal: w.en };
  return { kind: 'type', item: w.id, say: w.fi, prompt: `<div class="big">${w.en.replace(/</g, '&lt;')}</div>`, sub: t('In Finnish'), answer: w.fi };
}
