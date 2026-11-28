// List every UI string passed to t()/tn(), and report any missing from a
// language file. Usage: node tools/strings.mjs [es]
import { readFileSync } from 'node:fs';

const files = ['app/main.js', 'verify/main.js', 'lib/card.js', 'lib/dom.js'];
const q = String.raw`'((?:[^'\\]|\\.)*)'`;
const re = new RegExp(String.raw`\bt\(\s*${q}|\btn\([^,]+,\s*${q},\s*${q}`, 'g');
const keys = new Set();
for (const f of files) {
  const src = readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
  for (const m of src.matchAll(re)) for (const k of [m[1], m[2], m[3]]) if (k) keys.add(k.replace(/\\'/g, "'"));
}
const lang = process.argv[2];
if (!lang) {
  console.log(JSON.stringify([...keys], null, 1));
} else {
  const dict = (await import(`../lib/i18n-${lang}.js`))[lang];
  const missing = [...keys].filter((k) => !(k in dict));
  const unused = Object.keys(dict).filter((k) => !keys.has(k));
  console.log(`${keys.size} strings, ${missing.length} missing, ${unused.length} unused`);
  for (const k of missing) console.log('MISSING ', k);
  for (const k of unused) console.log('UNUSED  ', k);
  process.exitCode = missing.length ? 1 : 0;
}
