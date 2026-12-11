// Look-alikes: finding a picture that was saved again.
//
// A proof covers exact bytes, and a copy that went through a social network
// was resized and recompressed: not one byte is the same, so its fingerprint
// matches nothing. This compares pictures the way an eye does, roughly: as
// small grey images. It finds a copy that was recompressed, resized, cropped,
// mirrored, framed (a screenshot) or lightly retouched.
//
// What it is not: proof. A high score says "these two look like the same
// picture, compare them yourself". The proof is still the sealed file and its
// timestamp. It does not see through rotation, stretching, redrawing or heavy
// edits, and a cropped page of plain text is too regular for it to place.
//
// How: each picture becomes a grey copy of about 128 x 128 pixels. To compare
// two, one is slid over the other at several sizes, coarse first (32, then
// 64, then 128 pixels), looking for the place where the greys rise and fall
// together (normalised correlation). That alone is fooled by soft shapes: any
// dark figure on pale paper resembles any other. So at the best place the
// blurred shape is taken away from both, and the edges and texture that are
// left must agree too, patch by patch, so that one strong line two pictures
// share (the edge of a frame) can't carry the score. The score is the lowest
// of these agreements.
//
// The comparing is plain arithmetic on grey pixels and runs anywhere.
// Decoding an image file needs a browser, so that part is passed in.

export const SIDE = 128;       // every picture is reduced to a grey copy of about SIDE x SIDE pixels
const LEVELS = [32, 64, SIDE]; // searched coarse to fine
const SCALES = [1, 0.92, 0.85, 0.78, 0.72, 0.66, 0.61, 0.56, 0.52]; // part of the most a picture could fill
const NUDGES = [null, [0.92, 0.96, 1, 1.04, 1.08], [0.97, 0.985, 1, 1.015, 1.03]]; // sizes tried again at each finer level
const GATE = [null, 0.5, 0.7]; // what a place must have scored for the next level to look at it
const MIN_TEMPLATE = 8;        // pixels, at the coarsest level
const FLAT = 4;                // grey levels (of 255): below this spread there is nothing to compare
const FLAT_DETAIL = 1.5;       // the same, for edges and texture
const PATCH = 14;               // pixels: the size of the patches edges and texture are counted in
const DETAIL_DIV = 12;         // the blur that counts as "shape" is 1/12 of the picture wide
export const MIN_SIDE = 48;    // pictures smaller than this are not compared

// Scores run from 0 to 1. Measured on museum photographs of paintings and
// drawings, line art, comic pages, pixel art and pages of text, each saved
// again about twenty ways (docs/LOOKALIKE.md has the numbers): nearly every
// copy scored 0.85 or more, and no two different pictures more than 0.65,
// even studies of the same subject by the same hand.
export const LIKELY = 0.85;
export const POSSIBLE = 0.75;

// ---------- small grey images ----------

// Area-average resize of a grey image (row by row), optionally mirrored.
export function resample(src, sw, sh, dw, dh, mirror = false) {
  const tmp = new Float32Array(dw * sh);
  const fx = sw / dw;
  for (let x = 0; x < dw; x++) {
    const a = x * fx, b = a + fx;
    const i0 = Math.floor(a), i1 = Math.min(sw, Math.ceil(b));
    const dx = mirror ? dw - 1 - x : x;
    for (let y = 0; y < sh; y++) {
      let sum = 0;
      const row = y * sw;
      for (let i = i0; i < i1; i++) sum += src[row + i] * (Math.min(b, i + 1) - Math.max(a, i));
      tmp[y * dw + dx] = sum / fx;
    }
  }
  const out = new Float32Array(dw * dh);
  const fy = sh / dh;
  for (let y = 0; y < dh; y++) {
    const a = y * fy, b = a + fy;
    const j0 = Math.floor(a), j1 = Math.min(sh, Math.ceil(b));
    for (let x = 0; x < dw; x++) {
      let sum = 0;
      for (let j = j0; j < j1; j++) sum += tmp[j * dw + x] * (Math.min(b, j + 1) - Math.max(a, j));
      out[y * dw + x] = sum / fy;
    }
  }
  return out;
}

// Each pixel replaced by the mean of the square around it (radius r).
function blur(px, w, h, r) {
  const W = w + 1;
  const S = new Float64Array(W * (h + 1));
  for (let y = 0; y < h; y++) {
    let rs = 0;
    for (let x = 0; x < w; x++) { rs += px[y * w + x]; S[(y + 1) * W + x + 1] = S[y * W + x + 1] + rs; }
  }
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
      out[y * w + x] = (S[y1 * W + x1] - S[y0 * W + x1] - S[y1 * W + x0] + S[y0 * W + x0]) / ((x1 - x0) * (y1 - y0));
    }
  }
  return out;
}

// A picture softened by a pixel, so that a hair's breadth of misalignment
// doesn't matter, and its edges and texture: what is left of that once the
// blurred shape is taken away.
function softAndDetail(px, w, h) {
  const soft = blur(px, w, h, 1);
  const shape = blur(soft, w, h, Math.max(2, Math.round(Math.min(w, h) / DETAIL_DIV)));
  const detail = new Float32Array(soft.length);
  for (let i = 0; i < soft.length; i++) detail[i] = soft[i] - shape[i];
  return { soft, detail };
}

// How much two images of the same size rise and fall together: 1 is
// perfectly, 0 not at all. Null when either is flatter than `flat`.
function agreement(a, b, flat) {
  let ma = 0, mb = 0;
  for (let i = 0; i < a.length; i++) { ma += a[i]; mb += b[i]; }
  ma /= a.length; mb /= a.length;
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i] - ma, y = b[i] - mb;
    dot += x * y; na += x * x; nb += y * y;
  }
  if (Math.sqrt(Math.min(na, nb) / a.length) < flat) return null;
  return dot / Math.sqrt(na * nb);
}

function spread(px) {
  let s = 0, q = 0;
  for (let i = 0; i < px.length; i++) { s += px[i]; q += px[i] * px[i]; }
  const mean = s / px.length;
  return Math.sqrt(Math.max(0, q / px.length - mean * mean));
}

// The grey copy of a picture that everything else works from.
// gray: one luminance value (0 to 255) per pixel, row by row.
export function signature(gray, width, height) {
  if (!(width > 0 && height > 0) || gray.length < width * height) throw new Error('not a picture');
  const k = Math.min(1, SIDE / Math.sqrt(width * height));
  const w = Math.max(1, Math.round(width * k)), h = Math.max(1, Math.round(height * k));
  const px = resample(gray, width, height, w, h);
  return {
    w, h, px, width, height,
    // Nothing to go on: a blank page, a soft gradient, or a picture too
    // small to tell apart from others.
    plain: Math.min(width, height) < MIN_SIDE || spread(px) < FLAT || spread(softAndDetail(px, w, h).detail) < FLAT_DETAIL,
    levels: new Map(),
  };
}

// The picture at one of the LEVELS, with running sums so the mean and spread
// of any window cost four lookups.
function level(sig, side) {
  if (sig.levels.has(side)) return sig.levels.get(side);
  const k = side >= SIDE ? 1 : Math.min(1, side / Math.sqrt(sig.w * sig.h));
  const w = Math.max(1, Math.round(sig.w * k)), h = Math.max(1, Math.round(sig.h * k));
  const px = k === 1 ? sig.px : resample(sig.px, sig.w, sig.h, w, h);
  const W = w + 1;
  const S = new Float64Array(W * (h + 1)), Q = new Float64Array(W * (h + 1));
  for (let y = 0; y < h; y++) {
    let rs = 0, rq = 0;
    for (let x = 0; x < w; x++) {
      const v = px[y * w + x];
      rs += v; rq += v * v;
      S[(y + 1) * W + x + 1] = S[y * W + x + 1] + rs;
      Q[(y + 1) * W + x + 1] = Q[y * W + x + 1] + rq;
    }
  }
  const lv = { w, h, px, S, Q };
  sig.levels.set(side, lv);
  return lv;
}

// A picture resized to tw x th with its mean taken out. Null when it is plain.
function template(sig, tw, th, mirror) {
  const px = resample(sig.px, sig.w, sig.h, tw, th, mirror);
  let mean = 0;
  for (let i = 0; i < px.length; i++) mean += px[i];
  mean /= px.length;
  let norm = 0;
  for (let i = 0; i < px.length; i++) { px[i] -= mean; norm += px[i] * px[i]; }
  if (Math.sqrt(norm / px.length) < FLAT) return null;
  return { w: tw, h: th, px, norm: Math.sqrt(norm) };
}

// Slide the template over part of a level: the place where the greys rise
// and fall together most, and how much (1 is perfectly).
function slide(lv, t, x0, x1, y0, y1) {
  const { w, px, S, Q } = lv;
  const n = t.w * t.h, W = w + 1;
  let best = null;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const a = y * W + x, b = a + t.w, c = (y + t.h) * W + x, d = c + t.w;
      const sum = S[d] - S[b] - S[c] + S[a];
      const varN = Q[d] - Q[b] - Q[c] + Q[a] - (sum * sum) / n;
      if (varN < FLAT * FLAT * n) continue; // a plain patch matches nothing
      let dot = 0;
      for (let j = 0; j < t.h; j++) {
        const row = (y + j) * w + x, trow = j * t.w;
        for (let i = 0; i < t.w; i++) dot += t.px[trow + i] * px[row + i];
      }
      const score = dot / (t.norm * Math.sqrt(varN));
      if (!best || score > best.score) best = { score, x, y };
    }
  }
  return best;
}

// The size of T inside a level of C when it takes up the fraction f of the
// most it could.
function fit(T, lv, f) {
  const s = Math.min(lv.w / T.w, lv.h / T.h) * f;
  let tw = Math.max(1, Math.round(T.w * s)), th = Math.max(1, Math.round(T.h * s));
  // Sizes are whole pixels, so a picture that fills the level can come out a
  // pixel short of it: then it is meant to fill it.
  if (Math.abs(tw - lv.w) <= 1) tw = lv.w;
  if (Math.abs(th - lv.h) <= 1) th = lv.h;
  return { tw: Math.min(lv.w, tw), th: Math.min(lv.h, th) };
}

// The same, counted patch by patch: the share of the picture whose edges
// and texture agree. One strong line both pictures happen to have (the edge
// of a frame, a page margin) is then a few patches among many, not most of
// the score. Patches that are blank in both are left out.
function patchAgreement(a, b, w, h) {
  const n = Math.max(2, Math.min(8, Math.round(Math.min(w, h) / PATCH)));
  let sum = 0, counted = 0;
  for (let cy = 0; cy < n; cy++) {
    const y0 = Math.round((cy * h) / n), y1 = Math.round(((cy + 1) * h) / n);
    for (let cx = 0; cx < n; cx++) {
      const x0 = Math.round((cx * w) / n), x1 = Math.round(((cx + 1) * w) / n);
      let dot = 0, na = 0, nb = 0;
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) { const u = a[y * w + x], v = b[y * w + x]; dot += u * v; na += u * u; nb += v * v; }
      }
      const size = (x1 - x0) * (y1 - y0);
      const sa = Math.sqrt(na / size), sb = Math.sqrt(nb / size);
      if (sa < FLAT_DETAIL && sb < FLAT_DETAIL) continue;
      counted++;
      if (sa >= FLAT_DETAIL && sb >= FLAT_DETAIL) sum += Math.max(0, dot / Math.sqrt(na * nb));
    }
  }
  return counted ? sum / counted : null;
}

// The score of T laid over its place in C: how well the two agree as whole
// pictures, how well their edges and texture agree, and over how much of the
// picture they do, whichever is lowest. Null when there is no detail to
// speak of.
function scoreAt(T, lv, c, mirror) {
  const { tw, th } = c;
  const mine = softAndDetail(resample(T.px, T.w, T.h, tw, th, mirror), tw, th);
  const cut = new Float32Array(tw * th);
  for (let j = 0; j < th; j++) for (let i = 0; i < tw; i++) cut[j * tw + i] = lv.px[(c.y + j) * lv.w + c.x + i];
  const theirs = softAndDetail(cut, tw, th);
  const whole = agreement(mine.soft, theirs.soft, FLAT);
  const fine = agreement(mine.detail, theirs.detail, FLAT_DETAIL);
  const patches = patchAgreement(mine.detail, theirs.detail, tw, th);
  if (whole === null || fine === null || patches === null) return null;
  return Math.max(0, Math.min(whole, fine, patches));
}

const clamp = (v, hi) => Math.max(0, Math.min(hi, v));

// Look for the whole of T somewhere inside C: T is a part of C, or the same
// picture. Coarse first, then the best places again in more detail.
function findInside(T, C, mirror) {
  let lv = level(C, LEVELS[0]);
  let cands = [];
  for (const f of SCALES) {
    const { tw, th } = fit(T, lv, f);
    if (tw < MIN_TEMPLATE || th < MIN_TEMPLATE) continue;
    const t = template(T, tw, th, mirror);
    const r = t && slide(lv, t, 0, lv.w - tw, 0, lv.h - th);
    if (r) cands.push({ f, ...r, tw, th, lw: lv.w });
  }
  cands = cands.sort((a, b) => b.score - a.score).slice(0, 3);
  for (let li = 1; li < LEVELS.length; li++) {
    lv = level(C, LEVELS[li]);
    const next = [];
    for (const c of cands) {
      if (c.score < GATE[li]) continue;
      const k = lv.w / c.lw;
      // Keep the centre where the coarser level found it.
      const cx = (c.x + c.tw / 2) * k, cy = (c.y + c.th / 2) * k;
      const tried = new Set();
      let best = null;
      for (const nudge of NUDGES[li]) {
        const f = Math.min(1, c.f * nudge);
        const { tw, th } = fit(T, lv, f);
        if (tried.has(`${tw}x${th}`)) continue;
        tried.add(`${tw}x${th}`);
        const t = template(T, tw, th, mirror);
        if (!t) continue;
        const x = Math.round(cx - tw / 2), y = Math.round(cy - th / 2);
        const r = slide(lv, t, clamp(x - 2, lv.w - tw), clamp(x + 2, lv.w - tw), clamp(y - 2, lv.h - th), clamp(y + 2, lv.h - th));
        if (r && (!best || r.score > best.score)) best = { f, ...r, tw, th, lw: lv.w };
      }
      if (best) next.push(best);
    }
    cands = next.sort((a, b) => b.score - a.score).slice(0, 2);
    if (!cands.length) return null;
  }
  const c = cands[0];
  const score = scoreAt(T, lv, c, mirror);
  if (score === null) return null;
  return {
    score, mirrored: mirror,
    // Where T sits in C, as fractions of C's width and height.
    box: { x: c.x / lv.w, y: c.y / lv.h, w: c.tw / lv.w, h: c.th / lv.h },
  };
}

// Compare a picture with a known one (two signatures). Null when they can't
// be compared, else { score, kind, mirrored, box }:
// kind    'same'   the same picture, edge to edge (or nearly);
//         'part'   the picture is a part of the known one (it was cropped);
//         'inside' the known one appears inside the picture (a frame, a screenshot).
// box     where the smaller sits in the larger, as fractions of its size.
export function compare(picture, known) {
  if (!picture || !known || picture.plain || known.plain) return null;
  let best = null;
  for (const mirror of [false, true]) {
    for (const [T, C, kind] of [[picture, known, 'part'], [known, picture, 'inside']]) {
      const r = findInside(T, C, mirror);
      if (r && (!best || r.score > best.score)) best = { ...r, kind };
    }
  }
  if (best && best.box.w * best.box.h >= 0.9) best.kind = 'same';
  return best;
}

// ---------- reading image files (browser) ----------

// The signature of an image file. Transparent areas count as white.
// Throws when the browser can't decode it.
export async function signatureOfBlob(blob) {
  const bmp = await createImageBitmap(blob);
  try {
    const k = Math.min(1, (SIDE * 2) / Math.sqrt(bmp.width * bmp.height));
    const w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k));
    const c = new OffscreenCanvas(w, h);
    const g = c.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingQuality = 'high';
    g.fillStyle = '#fff';
    g.fillRect(0, 0, w, h);
    g.drawImage(bmp, 0, 0, w, h);
    const d = g.getImageData(0, 0, w, h).data;
    const gray = new Float32Array(w * h);
    for (let i = 0; i < gray.length; i++) gray[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
    const sig = signature(gray, w, h);
    sig.width = bmp.width; sig.height = bmp.height;
    sig.plain ||= Math.min(bmp.width, bmp.height) < MIN_SIDE;
    return sig;
  } finally {
    bmp.close();
  }
}

// ---------- matching unknown pictures against known ones ----------

// unknown, known: lists of anything. read(x) resolves to its signature, or
// to null (or throws) when it isn't a picture that can be read.
// onProgress({ i, n }) is optional. Resolves to a Map from each unknown that
// looks like something to its best match at or above `least`:
//   { known, score, kind, mirrored, box }
export async function findLookalikes(unknown, known, { read, least = POSSIBLE, onProgress = () => {} } = {}) {
  const best = new Map();
  if (!unknown.length || !known.length) return best;
  const n = unknown.length + known.length;
  let i = 0;
  const sigOf = async (x) => {
    onProgress({ i: ++i, n });
    try { return await read(x); } catch { return null; }
  };
  const want = [];
  for (const u of unknown) {
    const sig = await sigOf(u);
    if (sig && !sig.plain) want.push([u, sig]);
  }
  if (!want.length) return best;
  for (const k of known) {
    const ks = await sigOf(k);
    if (!ks || ks.plain) continue;
    for (const [u, us] of want) {
      const r = compare(us, ks);
      if (r && r.score >= least && (!best.has(u) || r.score > best.get(u).score)) best.set(u, { known: k, ...r });
    }
  }
  // In the order the unknown pictures were given.
  return new Map(want.filter(([u]) => best.has(u)).map(([u]) => [u, best.get(u)]));
}
