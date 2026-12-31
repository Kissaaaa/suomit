// Check translated chunks before assembling: node tools/i18n-validate-chunk.mjs <lang> <chunk> [<chunk> …]
//   chunk = the file name without .json, e.g. ui.3 or practice-m2.1 (in/ and out/ under i18n/_todo/<lang>/)
// Fails on: invalid JSON, missing or extra keys, empty values, {placeholders} that differ, html tags that differ.
import { readFileSync } from 'node:fs';
const [lang, ...chunks] = process.argv.slice(2);
const dir = new URL(`../i18n/_todo/${lang}/`, import.meta.url).pathname;
const ph = s => (String(s).match(/\{\w+\}/g) || []).sort().join();
const tags = s => (String(s).match(/<\/?\w+/g) || []).sort().join();
let bad = 0;
for (const c of chunks) {
  const src = JSON.parse(readFileSync(`${dir}in/${c}.json`, 'utf8'));
  let out; try { out = JSON.parse(readFileSync(`${dir}out/${c}.json`, 'utf8')); } catch (e) { console.log(`${c}: ${e.message}`); bad++; continue; }
  const p = [];
  for (const k of Object.keys(src)) {
    if (!(k in out)) { p.push(`MISSING ${JSON.stringify(k)}`); continue; }
    const v = out[k];
    if (typeof v !== 'string' || !v.trim()) p.push(`EMPTY ${JSON.stringify(k)}`);
    else { if (ph(k) !== ph(v)) p.push(`PLACEHOLDERS ${JSON.stringify(k)} → ${JSON.stringify(v)}`); if (tags(k) !== tags(v)) p.push(`TAGS ${JSON.stringify(k)} → ${JSON.stringify(v)}`); }
  }
  for (const k of Object.keys(out)) if (!(k in src)) p.push(`EXTRA KEY ${JSON.stringify(k)}`);
  bad += p.length;
  console.log(`${c}: ${Object.keys(src).length} keys, ${p.length} problems`); p.slice(0, 20).forEach(x => console.log('  ' + x));
}
process.exit(bad ? 1 : 0);
