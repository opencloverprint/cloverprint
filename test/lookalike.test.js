// Look-alikes: a picture that was saved again is found, a different picture
// is not. The pictures are grey copies of the museum studies in site/art
// (tools/lookalike-fixtures.mjs writes them): real drawings by one hand, two
// of the same woman, two of the same trees, two of the same riverbank.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { signature, compare, findLookalikes, resample, LIKELY, POSSIBLE } from '../lib/lookalike.js';

const DIR = new URL('./fixtures/lookalike/', import.meta.url);
function pgm(name) {
  const b = readFileSync(new URL(name, DIR));
  const m = /^P5\n(\d+) (\d+)\n255\n/.exec(b.subarray(0, 20).toString('latin1'));
  return { name: name.replace('.pgm', ''), w: +m[1], h: +m[2], px: Float32Array.from(b.subarray(m[0].length)) };
}
const PICTURES = readdirSync(DIR).filter((f) => f.endsWith('.pgm')).sort().map(pgm);
const sig = (p) => signature(p.px, p.w, p.h);

// What happens to a picture on its way around the internet, in plain arithmetic.
function rand(seed) { // small repeatable noise source
  let s = seed >>> 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 2 ** 32; };
}
const map = (p, fn) => ({ ...p, px: p.px.map(fn) });
const resized = (p, k) => { const w = Math.round(p.w * k), h = Math.round(p.h * k); return { ...p, w, h, px: resample(p.px, p.w, p.h, w, h) }; };
const noisy = (p, amount, seed = 7) => { const r = rand(seed); return map(p, (v) => Math.max(0, Math.min(255, v + (r() - 0.5) * 2 * amount))); };
const darker = (p) => map(p, (v) => 255 * (v / 255) ** 1.35 * 0.9);
const mirrored = (p) => ({ ...p, px: resample(p.px, p.w, p.h, p.w, p.h, true) });
function cropped(p, x, y, w, h) { // fractions of the picture
  const x0 = Math.round(p.w * x), y0 = Math.round(p.h * y), cw = Math.round(p.w * w), ch = Math.round(p.h * h);
  const px = new Float32Array(cw * ch);
  for (let j = 0; j < ch; j++) for (let i = 0; i < cw; i++) px[j * cw + i] = p.px[(y0 + j) * p.w + x0 + i];
  return { ...p, w: cw, h: ch, px };
}
function framed(p) { // a phone screenshot: the picture between two dark bars, on white
  const w = Math.round(p.w * 1.25), h = Math.round(p.h * 1.9), x0 = Math.round(p.w * 0.125), y0 = Math.round(p.h * 0.4);
  const px = new Float32Array(w * h).fill(250);
  for (let j = 0; j < h; j++) if (j < h * 0.08 || j > h * 0.9) for (let i = 0; i < w; i++) px[j * w + i] = 30;
  for (let j = 0; j < p.h; j++) for (let i = 0; i < p.w; i++) px[(y0 + j) * w + x0 + i] = p.px[j * p.w + i];
  return { ...p, w, h, px };
}
function rotated(p) { // a quarter turn
  const px = new Float32Array(p.w * p.h);
  for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) px[x * p.h + (p.h - 1 - y)] = p.px[y * p.w + x];
  return { ...p, w: p.h, h: p.w, px };
}
const near = (a, b, tol) => Math.abs(a - b) <= tol;

test('the fixtures are the eight sample pictures', () => {
  assert.equal(PICTURES.length, 8);
  for (const p of PICTURES) assert.equal(p.px.length, p.w * p.h, p.name);
});

test('a picture saved again is the same picture: resized, recompressed, darkened', () => {
  for (const p of PICTURES) {
    const known = sig(p);
    for (const [what, copy] of [
      ['itself', p],
      ['smaller and noisy', noisy(resized(p, 0.55), 6)],
      ['half the size', resized(p, 0.5)],
      ['darker, with more contrast', darker(noisy(p, 3))],
    ]) {
      const r = compare(sig(copy), known);
      assert.ok(r && r.score >= LIKELY, `${p.name}, ${what}: ${r?.score}`);
      assert.equal(r.kind, 'same', `${p.name}, ${what}`);
      assert.equal(r.mirrored, false, `${p.name}, ${what}`);
    }
  }
});

test('a cropped copy is found, and where it was cut from', () => {
  for (const p of PICTURES) {
    const known = sig(p);
    // The middle, as when a watermark at the edge is trimmed away.
    let r = compare(sig(noisy(cropped(p, 0.1, 0.1, 0.8, 0.8), 4)), known);
    assert.ok(r && r.score >= LIKELY, `${p.name}, middle: ${r?.score}`);
    assert.equal(r.kind, 'part');
    for (const [k, want] of Object.entries({ x: 0.1, y: 0.1, w: 0.8, h: 0.8 })) assert.ok(near(r.box[k], want, 0.03), `${p.name} box.${k} = ${r.box[k]}`);
    // The bottom cut off, as when a signature is removed.
    r = compare(sig(resized(cropped(p, 0, 0, 1, 0.84), 0.7)), known);
    assert.ok(r && r.score >= LIKELY, `${p.name}, bottom cut: ${r?.score}`);
    assert.equal(r.kind, 'part');
    assert.ok(near(r.box.y, 0, 0.02) && near(r.box.h, 0.84, 0.03), `${p.name}: ${JSON.stringify(r.box)}`);
    // A corner, a little over half the picture each way.
    r = compare(sig(cropped(p, 0.4, 0.38, 0.6, 0.62)), known);
    assert.ok(r && r.score >= LIKELY, `${p.name}, corner: ${r?.score}`);
    assert.ok(near(r.box.x, 0.4, 0.03) && near(r.box.y, 0.38, 0.03), `${p.name}: ${JSON.stringify(r.box)}`);
  }
});

test('a mirrored copy and a screenshot are found too', () => {
  for (const p of PICTURES) {
    const known = sig(p);
    let r = compare(sig(mirrored(resized(p, 0.6))), known);
    assert.ok(r && r.score >= LIKELY && r.mirrored && r.kind === 'same', `${p.name}, mirrored: ${JSON.stringify(r)}`);
    r = compare(sig(framed(p)), known);
    assert.ok(r && r.score >= LIKELY, `${p.name}, in a screenshot: ${r?.score}`);
    assert.equal(r.kind, 'inside');
    assert.ok(near(r.box.w, 0.8, 0.04) && near(r.box.x, 0.1, 0.03), `${p.name}: ${JSON.stringify(r.box)}`);
  }
});

test('different pictures are not look-alikes, however close their subject', () => {
  const sigs = PICTURES.map((p) => [p, sig(p)]);
  let highest = 0;
  for (const [p, a] of sigs) {
    for (const [q, b] of sigs) {
      if (p === q) continue;
      for (const [what, s] of [['whole', a], ['cropped', sig(cropped(p, 0.2, 0.2, 0.6, 0.6))], ['in a screenshot', sig(framed(p))]]) {
        const r = compare(s, b);
        highest = Math.max(highest, r?.score || 0);
        assert.ok(!r || r.score < POSSIBLE, `${p.name} (${what}) is not ${q.name}: ${r?.score}`);
      }
    }
  }
  assert.ok(highest < 0.7, `highest score between different pictures: ${highest}`);
});

test('what it does not see through: a quarter turn', () => {
  for (const p of PICTURES) {
    const r = compare(sig(rotated(p)), sig(p));
    assert.ok(!r || r.score < POSSIBLE, `${p.name}: ${r?.score}`);
  }
});

test('nothing to compare: blank pages, soft gradients, tiny pictures', () => {
  const blank = signature(new Float32Array(200 * 150).fill(240), 200, 150);
  const gradient = signature(Float32Array.from({ length: 200 * 150 }, (_, i) => (i % 200) * 0.9 + Math.floor(i / 200) * 0.4), 200, 150);
  const tiny = sig(resized(PICTURES[0], 0.25));
  const real = sig(PICTURES[0]);
  assert.ok(blank.plain && gradient.plain && tiny.plain && !real.plain);
  for (const s of [blank, gradient, tiny]) {
    assert.equal(compare(s, real), null);
    assert.equal(compare(real, s), null);
    assert.equal(compare(s, s), null, 'two blank pages are not evidence of anything');
  }
  assert.throws(() => signature(new Float32Array(10), 20, 20), /not a picture/);
});

test('findLookalikes pairs each unknown picture with the known one it looks like most', async () => {
  const byName = Object.fromEntries(PICTURES.map((p) => [p.name, p]));
  const unknown = [
    { name: 'repost.jpg', p: noisy(resized(byName['06-final'], 0.5), 5) },
    { name: 'cut.jpg', p: cropped(byName['05-seated-woman'], 0, 0, 1, 0.8) },
    { name: 'someone-else.jpg', p: byName['woman-with-a-muff'] },
    { name: 'notes.txt', p: null },
    { name: 'broken.png', p: 'throws' },
  ];
  const known = PICTURES.filter((p) => /^0\d/.test(p.name)).map((p) => ({ name: p.name, p }));
  known.push({ name: 'model.blend', p: null });
  const progress = [];
  const read = async (x) => { if (x.p === 'throws') throw new Error('cannot decode'); return x.p && sig(x.p); };
  const found = await findLookalikes(unknown, known, { read, onProgress: (p) => progress.push(`${p.i}/${p.n}`) });
  assert.deepEqual([...found].map(([u, m]) => [u.name, m.known.name, m.kind]), [
    ['repost.jpg', '06-final', 'same'],
    ['cut.jpg', '05-seated-woman', 'part'],
  ]);
  assert.equal(progress.at(-1), '12/12');
  assert.equal((await findLookalikes([], known, { read })).size, 0);
  assert.equal((await findLookalikes([unknown[3]], known, { read })).size, 0, 'nothing readable to look for');
});
