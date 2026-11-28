import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { sha256, toHex } from '../lib/sha256.js';
import {
  parseDetached, serializeDetached, serializeTimestamp, fileTimestamp, merkleJoin, submit,
  upgrade, verifyBitcoin, summarize, Timestamp, OtsError,
} from '../lib/ots.js';

const FIX = new URL('./fixtures/', import.meta.url);
const read = (n) => new Uint8Array(readFileSync(new URL(n, FIX)));
const LIVE = process.env.LIVE === '1';
// The official python library is the referee. See docs/TESTING.md.
const PY = process.env.OTS_PYTHON || 'C:/tmp/cloverprint-otsref/venv/Scripts/python.exe';

function pythonParses(otsBytes) {
  const dir = mkdtempSync(join(tmpdir(), 'cp-ots-'));
  const f = join(dir, 'x.ots');
  writeFileSync(f, otsBytes);
  const script = [
    'import sys',
    'from opentimestamps.core.timestamp import DetachedTimestampFile',
    'from opentimestamps.core.serialize import StreamDeserializationContext, StreamSerializationContext',
    'import io',
    'raw = open(sys.argv[1], "rb").read()',
    'd = DetachedTimestampFile.deserialize(StreamDeserializationContext(io.BytesIO(raw)))',
    'out = io.BytesIO()',
    'd.serialize(StreamSerializationContext(out))',
    'print(d.file_digest.hex())',
    'print(len(list(d.timestamp.all_attestations())))',
    'print("same" if out.getvalue() == raw else "different")',
  ].join('\n');
  return execFileSync(PY, ['-I', '-c', script, f], { encoding: 'utf8' }).trim().split(/\r?\n/);
}

const fixtures = readdirSync(FIX).filter((n) => n.endsWith('.ots'));

for (const name of fixtures) {
  test(`fixture ${name}: parses and re-serializes byte for byte`, () => {
    const bytes = read(name);
    let parsed;
    try { parsed = parseDetached(bytes); } catch (e) {
      // Proofs using hash ops we don't implement must fail with a clear error.
      assert.ok(e instanceof OtsError, String(e));
      return;
    }
    assert.deepEqual(serializeDetached(parsed.fileDigest, parsed.timestamp), bytes);
    if (name === 'bad-stamp.txt.ots') return; // deliberately broken upstream
    const original = read(name.replace(/\.ots$/, ''));
    assert.equal(toHex(parsed.fileDigest), toHex(sha256(original)), 'file digest matches the fixture file');
  });
}

test('hello-world fixture has a Bitcoin attestation', () => {
  const s = summarize(parseDetached(read('hello-world.txt.ots')).timestamp);
  assert.deepEqual(s.bitcoin, [358391]);
});

test('rejects files that are not proofs', () => {
  assert.throws(() => parseDetached(new TextEncoder().encode('hello')), OtsError);
  const good = read('hello-world.txt.ots');
  assert.throws(() => parseDetached(good.subarray(0, good.length - 3)), OtsError);
  assert.throws(() => parseDetached(new Uint8Array([...good, 0])), OtsError);
});

// A fake calendar that answers like the real one: append, sha256, pending.
const fakeCalendar = async (url, init) => {
  assert.ok(url.endsWith('/digest'));
  const t = new Timestamp(new Uint8Array(init.body));
  const leaf = t.add({ tag: 0xf0, arg: new Uint8Array(randomBytes(8)) }).add({ tag: 0x08 });
  leaf.addAttestation({ kind: 'pending', uri: url.replace('/digest', '') });
  return new Response(serializeTimestamp(t));
};
const TWO = ['https://alice.btc.calendar.opentimestamps.org', 'https://bob.btc.calendar.opentimestamps.org'];

test('batch of five files: every proof passes the official library', async () => {
  const digests = [100, 5000, 1, 7, 64].map((n) => sha256(randomBytes(n)));
  const stamps = digests.map((d, i) => fileTimestamp(d, new Uint8Array([
    ...randomBytes(16), ...(i ? digests[i - 1] : []),
  ])));
  const top = merkleJoin(stamps.map((s) => s.tip));
  await submit(top, { calendars: TWO, fetchImpl: fakeCalendar });
  stamps.forEach((s, i) => {
    const bytes = serializeDetached(digests[i], s.root);
    assert.equal(summarize(parseDetached(bytes).timestamp).pending.length, 2);
    const [hex, n, same] = pythonParses(bytes);
    assert.equal(hex, toHex(digests[i]));
    assert.equal(n, '2');
    assert.equal(same, 'same', 'python re-serializes our file to identical bytes');
  });
});

test('submit fails loudly when too few calendars answer', async () => {
  const top = fileTimestamp(sha256(randomBytes(4)), new Uint8Array(16)).tip;
  const fetchImpl = async () => new Response('nope', { status: 500 });
  await assert.rejects(submit(top, { fetchImpl, minOk: 1 }), OtsError);
});

test('upgrade never contacts a calendar outside the whitelist', async () => {
  const s = fileTimestamp(sha256(randomBytes(4)), new Uint8Array(16));
  s.tip.addAttestation({ kind: 'pending', uri: 'https://evil.example.com' });
  const asked = [];
  await upgrade(s.root, { fetchImpl: async (u) => { asked.push(u); return new Response('', { status: 404 }); } });
  assert.deepEqual(asked, []);
});

test('verify rejects a proof whose Merkle root does not match', async () => {
  const { timestamp } = parseDetached(read('hello-world.txt.ots'));
  const fetchImpl = async (url) => (url.includes('block-height')
    ? new Response('0'.repeat(64))
    : new Response(JSON.stringify({ merkle_root: 'ab'.repeat(32), timestamp: 1 })));
  const [r] = await verifyBitcoin(timestamp, { fetchImpl });
  assert.equal(r.ok, false);
});

test('live: stamp with real calendars, official library accepts it', { skip: !LIVE }, async () => {
  const d = sha256(randomBytes(64));
  const s = fileTimestamp(d, new Uint8Array(randomBytes(16)));
  const r = await submit(s.tip);
  assert.ok(r.ok.length >= 2, JSON.stringify(r));
  const bytes = serializeDetached(d, s.root);
  const [hex, , same] = pythonParses(bytes);
  assert.equal(hex, toHex(d));
  assert.equal(same, 'same');
  const u = await upgrade(s.root);
  assert.equal(u.changed, false, 'a seconds-old stamp is still pending');
});

test('live: hello-world verifies against Bitcoin block 358391', { skip: !LIVE }, async () => {
  const [r] = await verifyBitcoin(parseDetached(read('hello-world.txt.ots')).timestamp);
  assert.equal(r.ok, true, r.error);
  assert.equal(r.agreed, 2);
  assert.equal(new Date(r.time * 1000).toISOString().slice(0, 10), '2015-05-28');
});
