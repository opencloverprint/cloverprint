import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { MemDir } from './helpers/memfs.js';
import * as V from '../lib/vault.js';
import { Timestamp, serializeTimestamp, parseDetached, OP, DEFAULT_CALENDARS } from '../lib/ots.js';
import { toHex } from '../lib/sha256.js';

let calls = 0;
const fakeCalendar = async (url, init) => {
  calls++;
  const t = new Timestamp(new Uint8Array(init.body));
  t.add({ tag: 0xf0, arg: new Uint8Array(randomBytes(8)) }).add({ tag: 0x08 })
    .addAttestation({ kind: 'pending', uri: url.replace('/digest', '') });
  return new Response(serializeTimestamp(t));
};
const opts = { submitOptions: { fetchImpl: fakeCalendar } };

function vault() {
  return new MemDir('My Art')
    .put('Moth Queen/01 thumb.png', 'thumb', 1000)
    .put('Moth Queen/02 sketch.procreate', 'sketch', 2000)
    .put('Moth Queen/refs/pose.jpg', 'pose', 1500)
    .put('Moth Queen/notes.md', 'notes are not art', 900)
    .put('Night Market/final.png', 'final', 3000)
    .put('loose.png', 'loose', 100);
}

test('scan finds artworks, loose files, and skips notes', async () => {
  const { artworks, loose } = await V.scanVault(vault());
  assert.deepEqual(artworks.map((a) => a.name), ['Moth Queen', 'Night Market']);
  assert.deepEqual(loose.map((f) => f.name), ['loose.png']);
  const mq = artworks[0];
  assert.deepEqual(mq.files.map((f) => f.name), ['01 thumb.png', 'refs/pose.jpg', '02 sketch.procreate']);
  assert.ok(mq.files.every((f) => f.status === 'new'));
});

test('one seal stamps every artwork in a single calendar round, and chains stages', async () => {
  const root = vault();
  calls = 0;
  const { artworks } = await V.scanVault(root);
  const r = await V.seal(artworks, opts);
  assert.equal(r.sealed, 4);
  assert.equal(calls, DEFAULT_CALENDARS.length, 'one request per calendar, not per file');

  const again = await V.scanVault(root);
  const mq = again.artworks[0];
  assert.ok(mq.files.every((f) => f.status === 'pending'));
  const st = mq.trail.stages;
  assert.equal(st[0].prev, null);
  assert.equal(st[1].prev, st[0].sha256);
  assert.equal(st[2].prev, st[1].sha256);

  // The link to the previous stage is inside the proof itself.
  const proof = await V.readProof(mq.dir, st[1].sha256);
  const { timestamp } = parseDetached(proof);
  const [first] = timestamp.ops.values();
  assert.equal(first.op.tag, OP.APPEND);
  assert.equal(toHex(first.op.arg.slice(16)), st[0].sha256);

  // Only cloverprint/ was written to.
  assert.deepEqual(root.tree().filter((p) => !p.includes('/cloverprint/')), vault().tree());

  const second = await V.seal((await V.scanVault(root)).artworks, opts);
  assert.equal(second.sealed, 0, 'nothing new the second time');
});

test('an edited file becomes a new stage; the old one stays', async () => {
  const root = vault();
  await V.seal((await V.scanVault(root)).artworks, opts);
  root.put('Night Market/final.png', 'final, but better', 5000);
  let nm = (await V.scanVault(root)).artworks[1];
  assert.equal(nm.files[0].status, 'changed');
  await V.seal([nm], opts);
  nm = (await V.scanVault(root)).artworks[1];
  assert.equal(nm.trail.stages.length, 2);
  assert.equal(nm.files[0].versions, 2);
  assert.equal(nm.trail.stages[1].prev, nm.trail.stages[0].sha256);
});

test('rename keeps the proof attached', async () => {
  const root = vault();
  await V.seal((await V.scanVault(root)).artworks, opts);
  await V.renameFile(root, 'Night Market', 'final.png', 'night market final.png');
  const nm = (await V.scanVault(root)).artworks[1];
  assert.equal(nm.files[0].name, 'night market final.png');
  assert.equal(nm.files[0].status, 'pending');
  assert.equal(nm.trail.events.at(-1).type, 'renamed');
});

test('a file renamed outside the app is re-matched by fingerprint, not re-stamped', async () => {
  const root = vault();
  await V.seal((await V.scanVault(root)).artworks, opts);
  const d = root.children.get('Night Market');
  const f = d.children.get('final.png');
  d.children.delete('final.png'); f.name = 'renamed.png'; d.children.set('renamed.png', f);
  const nm = (await V.scanVault(root)).artworks[1];
  assert.equal(nm.files[0].status, 'new');
  const r = await V.seal([nm], opts);
  assert.equal(r.sealed, 0);
  assert.equal(r.unchanged, 1);
  const after = (await V.scanVault(root)).artworks[1];
  assert.equal(after.files[0].status, 'pending');
  assert.equal(after.missing.length, 0);
});

test('move between artworks carries stages and proofs', async () => {
  const root = vault();
  await V.seal((await V.scanVault(root)).artworks, opts);
  await V.moveFile(root, 'Moth Queen', '01 thumb.png', 'Night Market');
  const { artworks } = await V.scanVault(root);
  const [mq, nm] = artworks;
  assert.ok(!mq.files.some((f) => f.name === '01 thumb.png'));
  const moved = nm.files.find((f) => f.name === '01 thumb.png');
  assert.equal(moved.status, 'pending');
  const proof = await V.readProof(nm.dir, moved.stage.sha256);
  assert.ok(proof.length > 0);
  assert.equal(mq.missing.length, 0);
});

test('trash keeps the record, restore brings it back', async () => {
  const root = vault();
  await V.seal((await V.scanVault(root)).artworks, opts);
  await V.trashFile(root, 'Moth Queen', 'refs/pose.jpg');
  let mq = (await V.scanVault(root)).artworks[0];
  assert.ok(!mq.files.some((f) => f.name.endsWith('pose.jpg')));
  assert.equal(mq.missing.length, 0, 'trashed is not missing');
  const trash = await V.listTrash(root);
  assert.deepEqual(trash.map((t) => t.name), ['refs - pose.jpg']);
  await V.restoreFromTrash(root, 'Moth Queen', 'refs - pose.jpg');
  mq = (await V.scanVault(root)).artworks[0];
  const back = mq.files.find((f) => f.name === 'pose.jpg');
  assert.equal(back.status, 'pending');
});

test('a sealed file deleted outside the app shows as missing', async () => {
  const root = vault();
  await V.seal((await V.scanVault(root)).artworks, opts);
  root.children.get('Night Market').children.delete('final.png');
  const nm = (await V.scanVault(root)).artworks[1];
  assert.equal(nm.counts.missing, 1);
});

test('artwork rename, trash and restore', async () => {
  const root = vault();
  await V.seal((await V.scanVault(root)).artworks, opts);
  await V.renameArtwork(root, 'Night Market', 'Night Market II');
  let names = (await V.scanVault(root)).artworks.map((a) => a.name);
  assert.deepEqual(names, ['Moth Queen', 'Night Market II']);
  await V.trashArtwork(root, 'Night Market II');
  names = (await V.scanVault(root)).artworks.map((a) => a.name);
  assert.deepEqual(names, ['Moth Queen']);
  await V.restoreFromTrash(root, 'Night Market II', 'Night Market II');
  const nm = (await V.scanVault(root)).artworks[1];
  assert.equal(nm.files[0].status, 'pending');
});

test('names are checked', async () => {
  const root = vault();
  for (const bad of ['', 'a/b', '.hidden', 'cloverprint', 'what?']) {
    await assert.rejects(V.createArtwork(root, bad), V.VaultError, bad);
  }
  await assert.rejects(V.createArtwork(root, 'Moth Queen'), V.VaultError);
  assert.equal(await V.createArtwork(root, '  Fresh  '), 'Fresh');
});

test('import never overwrites', async () => {
  const root = vault();
  const names = await V.importFiles(root, 'Night Market', [new File(['x'], 'final.png'), new File(['y'], 'new.png')]);
  assert.deepEqual(names, ['final (2).png', 'new.png']);
});

test('kept versions: a file saved over again keeps every sealed version', async () => {
  const root = vault();
  const keep = { ...opts, keep: true };
  const first = await V.seal((await V.scanVault(root)).artworks, keep);
  assert.equal(first.kept, 4, 'every file sealed stage by stage is copied');
  assert.deepEqual([first.notKept, first.replaced], [[], []]);
  root.put('Night Market/final.png', 'final, but better', 5000);
  const second = await V.seal((await V.scanVault(root)).artworks, keep);
  assert.deepEqual([second.sealed, second.kept, second.replaced], [1, 1, []]);
  const nm = (await V.scanVault(root)).artworks[1];
  assert.equal(nm.trail.stages.length, 2);
  // Each stage names its copy, and the copy is the bytes that were sealed.
  const texts = [];
  for (const st of nm.trail.stages) {
    assert.equal(st.kept, `versions/${st.sha256}.png`);
    texts.push(await (await V.readVersion(nm.dir, st)).text());
  }
  assert.deepEqual(texts, ['final', 'final, but better']);
  // The copies live with the proofs, and are never taken for works of their own.
  assert.deepEqual(nm.files.map((f) => f.name), ['final.png']);
  assert.equal(root.tree().filter((p) => p.startsWith('Night Market/cloverprint/versions/')).length, 2);
  // Nothing new: nothing more is kept.
  assert.equal((await V.seal((await V.scanVault(root)).artworks, keep)).kept, 0);
});

test('without kept versions, sealing says which earlier version is now gone', async () => {
  const root = vault();
  await V.seal((await V.scanVault(root)).artworks, opts);
  root.put('Night Market/final.png', 'second', 5000);
  const r = await V.seal((await V.scanVault(root)).artworks, opts);
  assert.deepEqual([r.kept, r.replaced], [0, [{ work: 'Night Market', name: 'final.png' }]]);
  // Keeping starts late: the first version is still gone, later ones are not.
  root.put('Night Market/final.png', 'third', 6000);
  assert.equal((await V.seal((await V.scanVault(root)).artworks, { ...opts, keep: true })).replaced.length, 1);
  root.put('Night Market/final.png', 'fourth', 7000);
  assert.equal((await V.seal((await V.scanVault(root)).artworks, { ...opts, keep: true })).replaced.length, 0);
  const nm = (await V.scanVault(root)).artworks[1];
  assert.deepEqual(nm.trail.stages.map((s) => !!s.kept), [false, false, true, true]);
  assert.equal(await V.readVersion(nm.dir, nm.trail.stages[0]), null);
});

test('a kept version moves with its file to another work', async () => {
  const root = vault();
  await V.seal((await V.scanVault(root)).artworks, { ...opts, keep: true });
  await V.moveFile(root, 'Moth Queen', '01 thumb.png', 'Night Market');
  const [mq, nm] = (await V.scanVault(root)).artworks;
  const moved = nm.trail.stages.find((s) => s.name === '01 thumb.png');
  assert.equal(await (await V.readVersion(nm.dir, moved)).text(), 'thumb');
  assert.ok(!root.tree().some((p) => p === `Moth Queen/cloverprint/${moved.kept}`));
  assert.equal(mq.trail.stages.length, 2);
});

test('a copy that cannot be made is reported, and the seal still stands', async () => {
  const root = vault();
  const { artworks } = await V.scanVault(root);
  // The folder for copies can't be created: something else has its name.
  root.put('Night Market/cloverprint/versions', 'in the way', 1);
  const r = await V.seal(artworks, { ...opts, keep: true });
  assert.equal(r.sealed, 4);
  assert.equal(r.kept, 3);
  assert.deepEqual(r.notKept.map((x) => [x.work, x.name]), [['Night Market', 'final.png']]);
  const nm = (await V.scanVault(root)).artworks[1];
  assert.equal(nm.files[0].status, 'pending');
  assert.equal(nm.trail.stages[0].kept, undefined);
});

test('pendingOf: what is waiting to be sealed, and a key that follows every change', async () => {
  const root = vault().put('Game/project.godot', 'config', 4000).put('Game/src/a.gd', 'a', 4500);
  let p = V.pendingOf(await V.scanVault(root));
  assert.equal(p.count, 6, 'four loose stages and two project files');
  assert.equal(p.newest, 4500);
  await V.seal((await V.scanVault(root)).artworks, opts);
  p = V.pendingOf(await V.scanVault(root));
  assert.deepEqual([p.count, p.key, p.newest], [0, '', 0]);
  // A stage file that changes, then keeps changing.
  root.put('Night Market/final.png', 'more', 6000);
  const a = V.pendingOf(await V.scanVault(root));
  root.put('Night Market/final.png', 'more and more', 6500);
  const b = V.pendingOf(await V.scanVault(root));
  assert.deepEqual([a.count, b.count, b.newest], [1, 1, 6500]);
  assert.notEqual(a.key, b.key);
  // In a project only what differs from the last snapshot is waiting.
  root.put('Game/src/a.gd', 'a, edited', 7000);
  root.children.get('Game').children.delete('project.godot');
  const c = V.pendingOf(await V.scanVault(root));
  assert.equal(c.count, 3);
  assert.match(c.key, /Game\/project\.godot\|gone/);
  assert.match(c.key, /Game\/src\/a\.gd\|9\|7000/);
  assert.equal(c.newest, 7000);
});
