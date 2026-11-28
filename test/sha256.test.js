import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { Sha256, sha256, sha256Blob, toHex } from '../lib/sha256.js';

const ref = (b) => createHash('sha256').update(b).digest('hex');

test('matches node crypto across sizes around block boundaries', () => {
  for (const n of [0, 1, 3, 55, 56, 57, 63, 64, 65, 119, 120, 127, 128, 129, 1000, 65537]) {
    const b = randomBytes(n);
    assert.equal(toHex(sha256(b)), ref(b), `size ${n}`);
  }
});

test('incremental updates in odd pieces give the same digest', () => {
  const b = randomBytes(10_000);
  const h = new Sha256();
  let i = 0;
  for (const step of [1, 7, 63, 64, 65, 333, 4096]) { h.update(b.subarray(i, i + step)); i += step; }
  h.update(b.subarray(i));
  assert.equal(toHex(h.digest()), ref(b));
});

test('sha256Blob streams a Blob in slices', async () => {
  const b = randomBytes(9 * 1024 * 1024 + 17);
  const seen = [];
  const d = await sha256Blob(new Blob([b]), (done) => seen.push(done));
  assert.equal(toHex(d), ref(b));
  assert.equal(seen.at(-1), b.length);
});
