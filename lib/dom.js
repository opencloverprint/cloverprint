// Small DOM and dialog helpers shared by the app and Ask Carmen.
import { t, getLang } from './i18n.js';

export function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

export const $ = (sel, root = document) => root.querySelector(sel);

const LOGO = new URL('../brand/logo-mark.svg', import.meta.url).href;
export function brand(href) {
  const inner = [h('img', { src: LOGO, alt: '', width: 26, height: 26 }), h('span', {}, 'Cloverprint')];
  return href ? h('a', { class: 'brand', href }, inner) : h('div', { class: 'brand' }, inner);
}

// In-page dialogs. Never window.alert/confirm/prompt.
function modal(build) {
  return new Promise((resolve) => {
    const prev = document.activeElement;
    const close = (v) => { back.remove(); prev?.focus?.(); resolve(v); };
    const box = h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true' });
    const back = h('div', { class: 'modal-back', onclick: (e) => { if (e.target === back) close(null); } }, box);
    back.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(null); } });
    build(box, close);
    document.body.append(back);
    (box.querySelector('[autofocus]') || box.querySelector('button'))?.focus();
  });
}

export function ask({ title, label, value = '', okText = t('OK'), selectStem = false }) {
  return modal((box, close) => {
    const input = h('input', { type: 'text', value, autofocus: true, 'aria-label': label || title });
    const form = h('form', { onsubmit: (e) => { e.preventDefault(); close(input.value); } },
      h('h2', {}, title),
      label && h('p', {}, label),
      input,
      h('div', { class: 'modal-actions' },
        h('button', { type: 'button', class: 'ghost', onclick: () => close(null) }, t('Cancel')),
        h('button', { type: 'submit', class: 'primary' }, okText)));
    box.append(form);
    setTimeout(() => {
      const dot = value.lastIndexOf('.');
      if (selectStem && dot > 0) input.setSelectionRange(0, dot); else input.select();
    }, 0);
  });
}

export function confirmBox({ title, body, okText = t('OK'), danger = false }) {
  return modal((box, close) => {
    box.append(
      h('h2', {}, title),
      body && h('p', {}, body),
      h('div', { class: 'modal-actions' },
        h('button', { type: 'button', class: 'ghost', onclick: () => close(false) }, t('Cancel')),
        h('button', { type: 'button', class: danger ? 'danger' : 'primary', autofocus: true, onclick: () => close(true) }, okText)));
  });
}

export function choose({ title, body, options }) {
  return modal((box, close) => {
    box.append(
      h('h2', {}, title),
      body && h('p', {}, body),
      h('div', { class: 'choice-list' }, options.map((o) =>
        h('button', { type: 'button', class: 'choice', onclick: () => close(o.value) }, o.label))),
      h('div', { class: 'modal-actions' },
        h('button', { type: 'button', class: 'ghost', onclick: () => close(null) }, t('Cancel'))));
  });
}

export function editText({ title, value, okText = t('Save') }) {
  return modal((box, close) => {
    const ta = h('textarea', { rows: 14, autofocus: true }, value);
    box.classList.add('wide');
    box.append(
      h('h2', {}, title), ta,
      h('div', { class: 'modal-actions' },
        h('button', { type: 'button', class: 'ghost', onclick: () => close(null) }, t('Cancel')),
        h('button', { type: 'button', class: 'primary', onclick: () => close(ta.value) }, okText)));
  });
}

let toastTimer;
export function toast(msg, kind = 'info', ms = 5000) {
  let el = $('#toast');
  if (!el) { el = h('div', { id: 'toast', role: 'status', 'aria-live': 'polite' }); document.body.append(el); }
  el.className = `show ${kind}`;
  el.textContent = msg;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.className = ''; }, ms);
}

export function download(bytes, name, type = 'application/octet-stream') {
  const url = URL.createObjectURL(bytes instanceof Blob ? bytes : new Blob([bytes], { type }));
  const a = h('a', { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export function fmtDate(v) {
  const d = typeof v === 'number' && v < 1e11 ? new Date(v * 1000) : new Date(v);
  return d.toLocaleString(getLang(), { dateStyle: 'medium', timeStyle: 'short' });
}
export function fmtDay(v) {
  const d = typeof v === 'number' && v < 1e11 ? new Date(v * 1000) : new Date(v);
  return d.toLocaleDateString(getLang(), { dateStyle: 'medium' });
}
export function fmtSize(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(0)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}
