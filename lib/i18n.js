// English strings are the keys; other languages map them.
// t('Sealed {n} files', { n: 3 })

import { es } from './i18n-es.js';

const LANGS = { es };
let lang = (() => {
  try {
    const saved = localStorage.getItem('cloverprint.lang');
    if (saved) return saved;
  } catch { /* storage blocked */ }
  return (navigator.language || 'en').toLowerCase().startsWith('es') ? 'es' : 'en';
})();

export const getLang = () => lang;
export function setLang(l) {
  lang = l;
  try { localStorage.setItem('cloverprint.lang', l); } catch { /* storage blocked */ }
  document.documentElement.lang = l;
}

export function t(key, vars) {
  let s = (LANGS[lang] && LANGS[lang][key]) || key;
  if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
  return s;
}

// Plural helper: tn(n, 'one file', '{n} files')
export function tn(n, one, many, vars = {}) {
  return t(n === 1 ? one : many, { n, ...vars });
}
