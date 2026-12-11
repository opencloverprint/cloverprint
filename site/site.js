// The landing page's moving parts. Everything runs locally; this page's
// security policy blocks all network requests (connect-src 'none').
import { STAGES, stageSvg } from './art.js';
import { sha256, sha256Blob, toHex } from '../lib/sha256.js';
import { ES } from './i18n-site.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const enc = new TextEncoder();

// ---------- language ----------
let lang = (() => {
  try { const s = localStorage.getItem('cloverprint.lang'); if (s) return s; } catch { /* blocked */ }
  return (navigator.language || 'en').toLowerCase().startsWith('es') ? 'es' : 'en';
})();
const EN = {};
for (const el of $$('[data-t]')) EN[el.dataset.t] = el.innerHTML;
const tr = (key, en) => (lang === 'es' && ES[key]) || en;
function applyLang() {
  document.documentElement.lang = lang;
  for (const el of $$('[data-t]')) el.innerHTML = lang === 'es' && ES[el.dataset.t] ? ES[el.dataset.t] : EN[el.dataset.t];
  $('#lang').textContent = lang === 'es' ? 'EN' : 'ES';
  renderRewind(true);
  renderChain();
  updateShotAlt();
}
$('#lang').addEventListener('click', () => {
  lang = lang === 'es' ? 'en' : 'es';
  try { localStorage.setItem('cloverprint.lang', lang); } catch { /* blocked */ }
  applyLang();
});

// ---------- the artwork ----------
const svgs = STAGES.map((_, i) => stageSvg(i));
const urls = svgs.map((s) => URL.createObjectURL(new Blob([s], { type: 'image/svg+xml' })));
const hashes = svgs.map((s) => toHex(sha256(enc.encode(s))));
const DATES = STAGES.map((s) => new Date(Date.UTC(2026, 2, s.day, 9 + s.day % 5, 12 + s.day * 3)));
const fmtDay = (d) => d.toLocaleDateString(lang === 'es' ? 'es-MX' : 'en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const stageLabel = (i) => (lang === 'es' ? STAGES[i].es : STAGES[i].label);
const short = (h) => `${h.slice(0, 4)} ${h.slice(4, 8)} … ${h.slice(-8, -4)} ${h.slice(-4)}`;

// Hero: a fanned deck of the six stages, final on top.
const fan = $('#fan');
STAGES.forEach((s, i) => {
  const card = document.createElement('div');
  card.className = 'fan-card';
  card.innerHTML = `<img src="${urls[i]}" alt="">`;
  card.style.zIndex = i;
  card.style.transform = 'none';
  fan.append(card);
});
requestAnimationFrame(() => setTimeout(() => {
  $$('.fan-card').forEach((c, i) => {
    const k = 5 - i; // final (k = 0) stays upright on top; earlier stages fan out to the right
    c.style.transform = reduced ? 'none' : `translate(${k * 12}px, ${-k * 4}px) rotate(${k * 2.6}deg)`;
    c.style.opacity = String(1 - k * 0.06);
  });
}, 250));
$('#travel-art')?.setAttribute('href', urls[5]);

// ---------- rewind (sticky, scroll-driven) ----------
const stack = $('#stack');
urls.forEach((u, i) => {
  const img = document.createElement('img');
  img.src = u; img.alt = '';
  img.dataset.i = i;
  stack.append(img);
});
const timeline = $('#timeline');
let current = -1;
function renderTimeline() {
  timeline.innerHTML = STAGES.map((s, i) => `<li data-i="${i}"><span class="node"></span><span>${stageLabel(i)}</span><span class="when">${fmtDay(DATES[i])}</span></li>`).join('');
}
function renderRewind(force = false) {
  const sec = $('#rewind');
  const r = sec.getBoundingClientRect();
  const span = sec.offsetHeight - innerHeight;
  const p = Math.min(1, Math.max(0, -r.top / span));
  const idx = 5 - Math.min(5, Math.floor(p * 6.0001));
  if (idx === current && !force) return;
  current = idx;
  if (force || !timeline.children.length) renderTimeline();
  $$('img', stack).forEach((im) => im.classList.toggle('on', Number(im.dataset.i) === idx));
  $$('li', timeline).forEach((li) => {
    const i = Number(li.dataset.i);
    li.classList.toggle('on', i >= idx);
    li.classList.toggle('current', i === idx);
  });
  let title, sub;
  if (idx === 5) {
    title = tr('rw.t5', 'This is what a thief has.');
    sub = tr('rw.s5', 'One finished file, copied from your post. Nothing before it.');
  } else if (idx === 0) {
    title = tr('rw.t0', 'All the way back to the first thumbnail.');
    sub = tr('rw.s0', 'Six stages, each sealed before the next existed. Nobody can fake this after the fact.');
  } else {
    title = tr('rw.tn', 'This is what you have.');
    sub = tr('rw.sn', '{stage}, sealed on {date}, days before the final existed.')
      .replace('{stage}', stageLabel(idx)).replace('{date}', fmtDay(DATES[idx]));
  }
  $('#rw-title').textContent = title;
  $('#rw-sub').textContent = sub;
  $('#stamp-stage').textContent = `${String(idx + 1).padStart(2, '0')} · ${stageLabel(idx)}`;
  $('#stamp-date').textContent = (lang === 'es' ? 'sellado ' : 'sealed ') + fmtDay(DATES[idx]);
  $('#stamp-fp').textContent = hashes[idx];
}
addEventListener('scroll', () => renderRewind(), { passive: true });
addEventListener('resize', () => renderRewind(true));

// ---------- reveal on scroll ----------
const io = new IntersectionObserver((entries) => {
  for (const e of entries) {
    if (!e.isIntersecting) continue;
    e.target.classList.add('in');
    e.target.dispatchEvent(new CustomEvent('reveal'));
    io.unobserve(e.target);
  }
}, { threshold: 0.18 });
$$('.reveal, .chain').forEach((el) => io.observe(el));

// Nav border once you've scrolled.
const nav = $('.nav');
// Dark nav over the night sections. The rewind fades from paper to night at
// its edges, so only its middle counts.
function navState() {
  nav.classList.toggle('scrolled', scrollY > 10);
  const y = nav.offsetHeight / 2;
  const rw = $('#rewind').getBoundingClientRect();
  const ch = $('#chain').getBoundingClientRect();
  const overRewind = rw.top < -innerHeight * 0.25 && rw.bottom > innerHeight * 0.35;
  const overChain = ch.top <= y && ch.bottom >= y;
  nav.classList.toggle('dark', overRewind || overChain);
}
addEventListener('scroll', navState, { passive: true });

// ---------- step 2: a fingerprint that settles ----------
const HEX = '0123456789abcdef';
function scramble(el, finalText, ms = 1200) {
  if (reduced) { el.textContent = finalText; return Promise.resolve(); }
  return new Promise((res) => {
    const start = performance.now();
    const tick = (now) => {
      const t = Math.min(1, (now - start) / ms);
      const fixed = Math.floor(t * finalText.length);
      el.textContent = finalText.split('').map((c, i) => (i < fixed || c === ' ' ? c : HEX[(Math.random() * 16) | 0])).join('');
      if (t < 1) requestAnimationFrame(tick); else res();
    };
    requestAnimationFrame(tick);
  });
}
const stepSeal = $('[data-scramble]');
stepSeal.closest('.step').addEventListener('reveal', () => {
  const h = hashes[5];
  scramble(stepSeal, `${h.slice(0, 4)} ${h.slice(4, 8)} ${h.slice(8, 12)} ${h.slice(12, 16)}`, 1600);
});

// ---------- lab: fingerprint any file, locally ----------
const drop = $('#lab-drop');
const fileInput = $('#lab-file');
async function fingerprint(file) {
  const out = $('#lab-hash');
  const bar = $('#lab-bar');
  out.classList.remove('done');
  $('#lab-name').textContent = `${file.name} · ${(file.size / 1024 / 1024).toFixed(file.size > 1e6 ? 1 : 2)} MB`;
  let spinning = true;
  const spin = () => {
    if (!spinning) return;
    out.textContent = Array.from({ length: 64 }, () => HEX[(Math.random() * 16) | 0]).join('');
    setTimeout(spin, 60);
  };
  if (!reduced) spin();
  const digest = toHex(await sha256Blob(file, (d, t) => { bar.style.width = `${(d / t) * 100}%`; }));
  spinning = false;
  bar.style.width = '100%';
  await scramble(out, digest, 600);
  out.classList.add('done');
}
drop.addEventListener('click', () => fileInput.click());
drop.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); } });
fileInput.addEventListener('change', () => fileInput.files[0] && fingerprint(fileInput.files[0]));
drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
drop.addEventListener('dragleave', () => drop.classList.remove('over'));
drop.addEventListener('drop', (e) => {
  e.preventDefault(); drop.classList.remove('over');
  const f = e.dataTransfer.files[0];
  if (f) fingerprint(f);
});

// ---------- lab: one pixel ----------
const pa = $('#px-a'), pb = $('#px-b');
const ga = pa.getContext('2d', { willReadFrequently: true }), gb = pb.getContext('2d', { willReadFrequently: true });
let ring;
async function pixelDemo() {
  const img = new Image();
  // Explicit size, so the crop below is in the artwork's own pixels.
  img.src = URL.createObjectURL(new Blob([stageSvg(5, 'width="800" height="1000"')], { type: 'image/svg+xml' }));
  await img.decode();
  // A crop around the moth's left eyespot.
  ga.imageSmoothingEnabled = true;
  ga.drawImage(img, 120, 330, 200, 200, 0, 0, 160, 160);
  change();
}
function change() {
  const a = ga.getImageData(0, 0, 160, 160);
  const b = new ImageData(new Uint8ClampedArray(a.data), 160, 160);
  const x = 20 + ((Math.random() * 120) | 0), y = 20 + ((Math.random() * 120) | 0);
  const k = (y * 160 + x) * 4;
  b.data[k] = Math.min(255, b.data[k] + 9); // one pixel, slightly redder: invisible to the eye
  gb.putImageData(b, 0, 0);
  const ha = toHex(sha256(new Uint8Array(a.data.buffer)));
  const hb = toHex(sha256(new Uint8Array(b.data.buffer)));
  $('#px-ha').textContent = ha;
  $('#px-hb').innerHTML = hb.split('').map((c, i) => (c !== ha[i] ? `<b>${c}</b>` : c)).join('');
  if (!ring) {
    ring = document.createElement('span');
    Object.assign(ring.style, { position: 'absolute', width: '22px', height: '22px', border: '2px solid #b3412e', borderRadius: '50%', pointerEvents: 'none', transform: 'translate(-50%, -50%)', transition: 'left .3s, top .3s' });
    pb.parentElement.style.position = 'relative';
    pb.parentElement.append(ring);
  }
  ring.style.left = `${(x / 160) * pb.clientWidth}px`;
  ring.style.top = `${(y / 160) * pb.clientWidth}px`;
}
$('#px-again').addEventListener('click', change);
pixelDemo().catch(() => {});

// ---------- travel: the packet's trip ----------
const diagram = $('#travel-diagram');
const route = $('#route');
const packet = $('#packet');
let traveling = false;
function trip() {
  if (reduced) { diagram.classList.add('done'); return; }
  const len = route.getTotalLength();
  const start = performance.now();
  const dur = 2600;
  diagram.classList.remove('done');
  packet.style.opacity = 1;
  const step = (now) => {
    const t = Math.min(1, (now - start) / dur);
    const e = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
    const p = route.getPointAtLength(e * len);
    packet.setAttribute('transform', `translate(${p.x} ${p.y})`);
    if (t < 1) requestAnimationFrame(step);
    else { packet.style.opacity = 0; diagram.classList.add('done'); setTimeout(trip, 2200); }
  };
  requestAnimationFrame(step);
}
diagram.addEventListener('reveal', () => { if (!traveling) { traveling = true; setTimeout(trip, 400); } });

// ---------- chain ----------
function renderChain() {
  $('#chain-row').innerHTML = STAGES.map((s, i) => `<div class="link-card">
    <img src="${urls[i]}" alt="${stageLabel(i)}" loading="lazy">
    <div class="lc-name">${String(i + 1).padStart(2, '0')} · ${stageLabel(i)}</div>
    <code>${lang === 'es' ? 'huella' : 'print'} ${hashes[i].slice(0, 8)}…</code>
    <code class="prev">${i ? `↳ ${lang === 'es' ? 'enlaza' : 'links'} ${hashes[i - 1].slice(0, 8)}…` : (lang === 'es' ? '↳ el inicio' : '↳ the start')}</code>
  </div>`).join('');
  // Inline style attributes are blocked by the CSP; CSSOM is fine.
  [...$('#chain-row').children].forEach((c, i) => { c.style.transitionDelay = `${i * 0.12}s`; });
}

// ---------- showcase tabs ----------
const SHOTS = {
  'app-vault': { url: 'opencloverprint.github.io/cloverprint/app/', alt: 'The Cloverprint vault: six sealed stages of an artwork', es: 'La bóveda de Cloverprint: seis etapas selladas de una obra' },
  'app-project': { url: 'opencloverprint.github.io/cloverprint/app/', alt: 'A game project in Cloverprint: three sealed snapshots, each naming a git commit, and what changed since the last one', es: 'Un proyecto de juego en Cloverprint: tres instantáneas selladas, cada una con su commit de git, y lo que cambió desde la última' },
  'app-new-work': { url: 'opencloverprint.github.io/cloverprint/app/', alt: 'A new artwork with a file waiting to be sealed', es: 'Una obra nueva con un archivo por sellar' },
  'ask-carmen': { url: 'opencloverprint.github.io/cloverprint/verify/', alt: 'Ask Carmen checking the trail of an artwork', es: 'Pregúntale a Carmen revisando el historial de una obra' },
  'app-welcome': { url: 'opencloverprint.github.io/cloverprint/app/', alt: 'The Cloverprint welcome screen', es: 'La pantalla de bienvenida de Cloverprint' },
};
let shotKey = 'app-vault';
function updateShotAlt() { $('#shot').alt = lang === 'es' ? SHOTS[shotKey].es : SHOTS[shotKey].alt; }
$$('#shot-tabs button').forEach((b) => b.addEventListener('click', () => {
  shotKey = b.dataset.shot;
  $$('#shot-tabs button').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
  const img = $('#shot');
  img.classList.add('swap');
  setTimeout(() => {
    img.src = `site/screens/${shotKey}.webp`;
    img.classList.toggle('portrait', shotKey === 'ask-carmen');
    img.width = shotKey === 'ask-carmen' ? 900 : 1440;
    img.height = shotKey === 'ask-carmen' ? 1100 : 900;
    $('#shot-url').textContent = SHOTS[shotKey].url;
    updateShotAlt();
    img.onload = () => img.classList.remove('swap');
  }, 180);
}));

// Folder tree: highlight what Cloverprint writes.
const tree = $('#tree');
tree.innerHTML = tree.textContent.split('\n').map((l) => (/cloverprint\/|trail\.json|stamps|snapshots|card\.png/.test(l) ? `<span class="hl">${l}</span>` : l)).join('\n');

applyLang();
renderRewind(true);
