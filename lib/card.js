// The Clover Card and the process strip: shareable images of a work's trail.
import { previewOf } from './preview.js';
import { t, tn } from './i18n.js';
import { fmtDay, fmtSize } from './dom.js';

const INK = '#1f2a22';
const MUTED = '#5d6b60';
const PAPER = '#f6f1e7';
const LEAF = '#2f8f4e';
const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

// Stages that still have their file, oldest first, each with its File.
export async function stagesWithFiles(art) {
  const byName = new Map(art.files.map((f) => [f.name, f]));
  const out = [];
  for (const st of art.trail.stages) {
    if (st.kind === 'snapshot') continue;
    const f = byName.get(st.name);
    if (!f || f.size !== st.size) continue;
    out.push({ stage: st, file: await f.handle.getFile() });
  }
  return out;
}

function pick(list, n) {
  if (list.length <= n) return list;
  const out = [];
  for (let i = 0; i < n; i++) out.push(list[Math.round((i * (list.length - 1)) / (n - 1))]);
  return out;
}

async function bitmapFor(file) {
  try {
    const p = await previewOf(file);
    if (p.kind === 'image') return await createImageBitmap(p.blob);
  } catch { /* no preview */ }
  return null;
}

// Draws a stage into its tile whole. A card that cut the top off a tall drawing
// would show less than what was sealed, so an image is only allowed to fill the
// tile when that trims a sliver (under 8%); otherwise it sits inside, uncropped.
function fit(ctx, bmp, x, y, w, h, label) {
  ctx.save();
  ctx.beginPath(); ctx.roundRect(x, y, w, h, 18); ctx.clip();
  ctx.fillStyle = '#e4ddcf'; ctx.fillRect(x, y, w, h);
  if (bmp) {
    const fill = Math.max(w / bmp.width, h / bmp.height);
    const whole = Math.min(w / bmp.width, h / bmp.height);
    const s = fill / whole < 1.08 ? fill : whole;
    const dw = bmp.width * s, dh = bmp.height * s;
    ctx.drawImage(bmp, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
  } else {
    ctx.fillStyle = MUTED; ctx.font = `600 26px ${FONT}`; ctx.textAlign = 'center';
    ctx.fillText(label, x + w / 2, y + h / 2);
    ctx.textAlign = 'left';
  }
  ctx.restore();
}

function fitText(ctx, text, maxW) {
  if (ctx.measureText(text).width <= maxW) return text;
  let s = text;
  while (s.length > 1 && ctx.measureText(s + '…').width > maxW) s = s.slice(0, -1);
  return s + '…';
}

const ext = (n) => (n.includes('.') ? n.split('.').pop().toUpperCase() : 'FILE');
const toBlob = (c) => new Promise((r) => c.toBlob(r, 'image/png'));

const LOGO = new URL('../brand/logo-mark.svg', import.meta.url).href;
let logoImg = null;
function logo() {
  if (!logoImg) {
    logoImg = new Promise((res) => {
      const img = new Image();
      img.onload = () => res(img);
      img.onerror = () => res(null);
      img.src = LOGO;
    });
  }
  return logoImg;
}
async function drawBrand(ctx, x, y, size, align = 'left') {
  const img = await logo();
  ctx.font = `800 ${Math.round(size * 0.78)}px ${FONT}`;
  const tw = ctx.measureText('Cloverprint').width;
  const total = size + 12 + tw;
  const left = align === 'right' ? x - total : x;
  if (img) ctx.drawImage(img, left, y - size * 0.78, size, size);
  ctx.fillStyle = LEAF; ctx.textAlign = 'left';
  ctx.fillText('Cloverprint', left + size + 12, y);
}

// A project has no pictures of its stages, so its card is the list of its
// snapshots: when each was sealed, how big the project was, which commit.
async function makeProjectCard(art, verifyUrl) {
  const list = art.project.snapshots;
  if (!list.length) throw new Error(t('Seal some files first.'));
  const shown = pick(list, 7);

  const W = 1080, H = 1350;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  ctx.fillStyle = PAPER; ctx.fillRect(0, 0, W, H);
  await drawBrand(ctx, 72, 104, 44);
  ctx.fillStyle = INK; ctx.font = `800 72px ${FONT}`;
  ctx.fillText(fitText(ctx, art.title, W - 144), 72, 196);

  const rowH = 92, gap = 12, area = 760;
  const top = 250 + (area - (shown.length * rowH + (shown.length - 1) * gap)) / 2;
  shown.forEach((st, i) => {
    const y = top + i * (rowH + gap);
    ctx.fillStyle = '#fffdf8';
    ctx.beginPath(); ctx.roundRect(72, y, W - 144, rowH, 18); ctx.fill();
    ctx.fillStyle = LEAF; ctx.font = `800 34px ${FONT}`;
    ctx.fillText(String(list.indexOf(st) + 1), 100, y + 58);
    ctx.fillStyle = INK; ctx.font = `700 30px ${FONT}`;
    ctx.fillText(fmtDay(st.sealedAt), 170, y + 40);
    ctx.fillStyle = MUTED; ctx.font = `500 24px ${FONT}`;
    const bits = [tn(st.files, '1 file', '{n} files'), fmtSize(st.bytes), st.git?.commit ? t('commit {c}', { c: st.git.commit.slice(0, 7) }) : null];
    ctx.fillText(fitText(ctx, bits.filter(Boolean).join(' · '), W - 144 - 250), 170, y + 74);
    ctx.textAlign = 'right'; ctx.font = `700 28px ${FONT}`;
    ctx.fillStyle = st.state === 'confirmed' ? LEAF : MUTED;
    ctx.fillText(st.state === 'confirmed' ? '₿ ✓' : '…', W - 100, y + 58);
    ctx.textAlign = 'left';
  });

  const confirmed = list.filter((st) => st.state === 'confirmed').length;
  let y = H - 300;
  ctx.fillStyle = INK; ctx.font = `700 40px ${FONT}`;
  ctx.fillText(tn(list.length, '1 sealed snapshot', '{n} sealed snapshots'), 72, y);
  ctx.font = `500 30px ${FONT}`; ctx.fillStyle = MUTED;
  y += 50;
  ctx.fillText(t('First {a} · latest {b}', { a: fmtDay(list[0].sealedAt), b: fmtDay(list.at(-1).sealedAt) }), 72, y);
  y += 44;
  ctx.fillText(confirmed === list.length ? t('Every snapshot is anchored in Bitcoin')
    : confirmed ? t('{c} of {n} anchored in Bitcoin so far', { c: confirmed, n: list.length })
      : t('Sealed, waiting for Bitcoin confirmation'), 72, y);
  ctx.strokeStyle = '#d6cdbb'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(72, H - 130); ctx.lineTo(W - 72, H - 130); ctx.stroke();
  ctx.font = `500 24px ${FONT}`; ctx.fillStyle = MUTED;
  ctx.fillText(fitText(ctx, t('Latest fingerprint {f}', { f: list.at(-1).sha256.slice(0, 16) + '…' }), W - 144), 72, H - 88);
  ctx.fillText(fitText(ctx, t('Check it yourself: {u}', { u: verifyUrl }), W - 144), 72, H - 52);
  return toBlob(c);
}

export async function makeCard(art, verifyUrl) {
  if (art.mode === 'snapshot') return makeProjectCard(art, verifyUrl);
  const list = await stagesWithFiles(art);
  if (!list.length) throw new Error(t('Seal some files first.'));
  const shown = pick(list, 6);
  const bmps = await Promise.all(shown.map((s) => bitmapFor(s.file)));

  const W = 1080, H = 1350;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  ctx.fillStyle = PAPER; ctx.fillRect(0, 0, W, H);

  await drawBrand(ctx, 72, 104, 44);
  ctx.fillStyle = INK; ctx.font = `800 72px ${FONT}`;
  ctx.fillText(fitText(ctx, art.title, W - 144), 72, 196);

  const cols = shown.length <= 2 ? shown.length : 3;
  const rows = Math.ceil(shown.length / cols);
  const gap = 24, gridW = W - 144, area = 720, label = 44;
  const cw = (gridW - gap * (cols - 1)) / cols;
  const ch = Math.min(cw * 1.25, (area - (gap + label) * (rows - 1) - label) / rows);
  // Centre the grid in the space between the title and the stats.
  const top = 236 + (area - (rows * (ch + label) + (rows - 1) * gap)) / 2;
  shown.forEach((s, i) => {
    const x = 72 + (i % cols) * (cw + gap);
    const y = top + Math.floor(i / cols) * (ch + gap + label);
    fit(ctx, bmps[i], x, y, cw, ch, ext(s.stage.name));
    ctx.fillStyle = MUTED; ctx.font = `600 24px ${FONT}`;
    const n = list.indexOf(s) + 1;
    ctx.fillText(fitText(ctx, `${n} · ${fmtDay(s.stage.sealedAt)}`, cw), x + 4, y + ch + 32);
  });
  bmps.forEach((b) => b?.close());

  const confirmed = list.filter((s) => s.stage.state === 'confirmed').length;
  let y = H - 300;
  ctx.fillStyle = INK; ctx.font = `700 40px ${FONT}`;
  ctx.fillText(tn(list.length, '1 sealed stage', '{n} sealed stages'), 72, y);
  ctx.font = `500 30px ${FONT}`; ctx.fillStyle = MUTED;
  y += 50;
  ctx.fillText(t('First {a} · latest {b}', { a: fmtDay(list[0].stage.sealedAt), b: fmtDay(list.at(-1).stage.sealedAt) }), 72, y);
  y += 44;
  ctx.fillText(confirmed === list.length ? t('Every stage is anchored in Bitcoin')
    : confirmed ? t('{c} of {n} anchored in Bitcoin so far', { c: confirmed, n: list.length })
      : t('Sealed, waiting for Bitcoin confirmation'), 72, y);

  ctx.strokeStyle = '#d6cdbb'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(72, H - 130); ctx.lineTo(W - 72, H - 130); ctx.stroke();
  ctx.font = `500 24px ${FONT}`; ctx.fillStyle = MUTED;
  ctx.fillText(fitText(ctx, t('Latest fingerprint {f}', { f: list.at(-1).stage.sha256.slice(0, 16) + '…' }), W - 144), 72, H - 88);
  ctx.fillText(fitText(ctx, t('Check it yourself: {u}', { u: verifyUrl }), W - 144), 72, H - 52);
  return toBlob(c);
}

export async function makeStrip(art) {
  const list = await stagesWithFiles(art);
  if (!list.length) throw new Error(t('Seal some files first.'));
  const shown = pick(list, 8);
  const bmps = await Promise.all(shown.map((s) => bitmapFor(s.file)));
  const tile = 320, gap = 56, pad = 48;
  const W = pad * 2 + shown.length * tile + (shown.length - 1) * gap;
  const H = 520;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  ctx.fillStyle = PAPER; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = INK; ctx.font = `800 40px ${FONT}`;
  ctx.fillText(fitText(ctx, art.title, W - pad * 2 - 300), pad, 70);
  await drawBrand(ctx, W - pad, 70, 34, 'right');
  shown.forEach((s, i) => {
    const x = pad + i * (tile + gap), y = 110;
    fit(ctx, bmps[i], x, y, tile, tile, ext(s.stage.name));
    if (i < shown.length - 1) {
      ctx.fillStyle = MUTED; ctx.font = `700 34px ${FONT}`; ctx.textAlign = 'center';
      ctx.fillText('→', x + tile + gap / 2, y + tile / 2 + 12);
      ctx.textAlign = 'left';
    }
    ctx.fillStyle = INK; ctx.font = `700 24px ${FONT}`;
    ctx.fillText(fitText(ctx, s.stage.name.split('/').pop(), tile), x, y + tile + 38);
    ctx.fillStyle = MUTED; ctx.font = `500 22px ${FONT}`;
    ctx.fillText(fmtDay(s.stage.sealedAt) + (s.stage.state === 'confirmed' ? ' · ₿ ✓' : ''), x, y + tile + 70);
  });
  bmps.forEach((b) => b?.close());
  return toBlob(c);
}
