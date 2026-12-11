// The sample artwork: the files on disk are the ones site/art.js describes,
// so the fingerprints the website prints are real.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { STAGES, EXTRAS, SOURCE, artUrl, stageUrl } from '../site/art.js';

const all = [...STAGES, ...EXTRAS];
const bytes = (a) => readFileSync(fileURLToPath(artUrl(a.file)));

// Width and height from a JPEG's frame header.
function jpegSize(b) {
  let i = 2;
  while (i < b.length) {
    const marker = b[i + 1];
    const len = b.readUInt16BE(i + 2);
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return { height: b.readUInt16BE(i + 5), width: b.readUInt16BE(i + 7) };
    }
    i += 2 + len;
  }
  throw new Error('no frame header');
}

test('every sample image matches its fingerprint and size', () => {
  for (const a of all) {
    const b = bytes(a);
    assert.equal(createHash('sha256').update(b).digest('hex'), a.sha256, a.file);
    assert.deepEqual(jpegSize(b), { width: a.width, height: a.height }, a.file);
  }
});

test('the folder holds exactly the listed images, each credited', () => {
  const dir = fileURLToPath(new URL('../site/art/', import.meta.url));
  const onDisk = readdirSync(dir).filter((f) => f !== 'CREDITS.md').sort();
  assert.deepEqual(onDisk, all.map((a) => a.file).sort());
  const credits = readFileSync(dir + 'CREDITS.md', 'utf8');
  for (const a of all) {
    for (const part of [a.file, a.title, a.sha256, a.ref, SOURCE.page(a.id)]) assert.ok(credits.includes(part), `${a.file}: ${part}`);
  }
});

test('six stages, in the museum\'s date order, ending with the painting', () => {
  assert.equal(STAGES.length, 6);
  const year = (a) => Number(a.date.match(/\d{4}/)[0]);
  for (let i = 1; i < STAGES.length; i++) assert.ok(year(STAGES[i]) >= year(STAGES[i - 1]));
  assert.equal(STAGES[5].title, 'A Sunday on La Grande Jatte — 1884');
  assert.ok(stageUrl(5).endsWith('/site/art/06-final.jpg'));
  assert.equal(new Set(all.map((a) => a.sha256)).size, all.length);
});
