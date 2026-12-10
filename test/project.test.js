// Whole-folder snapshots: games, repositories, sites.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { MemDir } from './helpers/memfs.js';
import * as V from '../lib/vault.js';
import { Timestamp, serializeTimestamp, parseDetached, OP, DEFAULT_CALENDARS } from '../lib/ots.js';
import { parseManifest } from '../lib/snapshot.js';
import { sha256, toHex } from '../lib/sha256.js';
import { pythonParses } from './helpers/referee.js';

let calls = 0;
const fakeCalendar = async (url, init) => {
  calls++;
  const t = new Timestamp(new Uint8Array(init.body));
  t.add({ tag: 0xf0, arg: new Uint8Array(randomBytes(8)) }).add({ tag: 0x08 })
    .addAttestation({ kind: 'pending', uri: url.replace('/digest', '') });
  return new Response(serializeTimestamp(t));
};
const opts = { submitOptions: { fetchImpl: fakeCalendar } };
const ID1 = '1'.repeat(40), ID2 = '2'.repeat(40);
const text = (bytes) => new TextDecoder().decode(bytes);

function game() {
  return new MemDir('moth-game')
    .put('.git/HEAD', 'ref: refs/heads/main\n', 1).put('.git/refs/heads/main', ID1 + '\n', 1)
    .put('.git/objects/ab/cdef', 'blob', 1)
    .put('.gitignore', 'export/\n', 1000)
    .put('project.godot', 'config', 1000)
    .put('src/player.gd', 'extends CharacterBody2D', 2000)
    .put('assets/moth.png', 'pixels', 3000)
    .put('export/moth.exe', 'binary', 4000)
    .put('node_modules/x/index.js', 'dep', 5000);
}
const the = async (root) => (await V.scanVault(root)).artworks[0];
const sealAll = async (root) => V.seal((await V.scanVault(root)).artworks, opts);

test('a project folder opens as one work and seals as one snapshot', async () => {
  const root = game();
  calls = 0;
  const scan = await V.scanVault(root);
  assert.equal(scan.layout, 'single');
  assert.equal(scan.artworks.length, 1);
  const art = scan.artworks[0];
  assert.equal(art.name, V.SELF);
  assert.equal(art.title, 'moth-game');
  assert.equal(art.mode, 'snapshot');
  assert.deepEqual(art.project.files.map((f) => f.name), ['.gitignore', 'assets/moth.png', 'project.godot', 'src/player.gd']);
  assert.deepEqual(art.project.git, { commit: ID1, ref: 'refs/heads/main' });
  assert.equal(art.counts.new, 1);

  const r = await V.seal(scan.artworks, opts);
  assert.deepEqual([r.sealed, r.snapshots, r.files], [1, 1, 0]);
  assert.equal(calls, DEFAULT_CALENDARS.length, 'one request per calendar for the whole project');

  const after = await the(root);
  assert.equal(after.counts.new, 0, 'clean after sealing');
  assert.equal(after.counts.pending, 1);
  const [st] = after.trail.stages;
  assert.equal(st.kind, 'snapshot');
  assert.equal(st.files, 4);
  assert.deepEqual(st.git, { commit: ID1, ref: 'refs/heads/main' });
  assert.equal(after.trail.mode, 'snapshot');

  // The list is what was stamped: its own SHA-256 is the proof's file digest.
  const list = await V.readManifest(after.dir, st.sha256);
  assert.equal(toHex(sha256(list)), st.sha256);
  assert.equal(toHex(parseDetached(await V.readProof(after.dir, st.sha256)).fileDigest), st.sha256);
  const m = parseManifest(text(list));
  assert.deepEqual(m.entries.map((e) => e.path), ['.gitignore', 'assets/moth.png', 'project.godot', 'src/player.gd']);
  assert.equal(m.entries[3].sha256, toHex(sha256(new TextEncoder().encode('extends CharacterBody2D'))));
  assert.equal(m.git.commit, ID1);
  assert.equal(m.work, 'moth-game');
  assert.equal(m.previous, null);

  // Nothing outside cloverprint/ was touched.
  assert.deepEqual(root.tree().filter((p) => !p.startsWith('cloverprint/')), game().tree());
  assert.deepEqual(root.tree().filter((p) => p.startsWith('cloverprint/')).map((p) => p.replace(st.sha256, 'SHA')), [
    'cloverprint/.gitattributes', 'cloverprint/.gitignore', 'cloverprint/index.json',
    'cloverprint/snapshots/SHA.sha256', 'cloverprint/stamps/SHA.ots', 'cloverprint/trail.json',
  ]);

  const again = await sealAll(root);
  assert.equal(again.sealed, 0, 'nothing new the second time');
});

test('an edit makes a new snapshot that names and chains to the one before', async () => {
  const root = game();
  await sealAll(root);
  root.put('src/player.gd', 'extends CharacterBody2D # now with wings', 9000);
  root.put('src/enemy.gd', 'extends Node', 9000);
  root.children.get('assets').children.delete('moth.png');
  const art = await the(root);
  assert.deepEqual(art.project.added, ['src/enemy.gd']);
  assert.deepEqual(art.project.touched, ['src/player.gd']);
  assert.deepEqual(art.project.removed, ['assets/moth.png']);
  assert.equal(art.counts.new, 1);

  const r = await V.seal([art], opts);
  assert.equal(r.snapshots, 1);
  const after = await the(root);
  const [first, second] = after.trail.stages;
  assert.equal(second.prev, first.sha256);
  assert.equal(parseManifest(text(await V.readManifest(after.dir, second.sha256))).previous, first.sha256);
  const { timestamp } = parseDetached(await V.readProof(after.dir, second.sha256));
  const [op] = timestamp.ops.values();
  assert.equal(op.op.tag, OP.APPEND);
  assert.equal(toHex(op.op.arg.slice(16)), first.sha256, 'the link is inside the proof');
  assert.equal(after.counts.new, 0);
});

test('re-saved files with the same bytes don\'t earn a new stamp', async () => {
  const root = game();
  await sealAll(root);
  root.put('src/player.gd', 'extends CharacterBody2D', 7777); // same bytes, new date
  const art = await the(root);
  assert.deepEqual(art.project.touched, ['src/player.gd']);
  calls = 0;
  const r = await V.seal([art], opts);
  assert.deepEqual([r.sealed, r.unchanged], [0, 1]);
  assert.equal(calls, 0, 'no calendar is asked');
  const after = await the(root);
  assert.equal(after.trail.stages.length, 1);
  assert.equal(after.counts.new, 0, 'and it reads as clean afterwards');
});

test('a snapshot\'s proof passes the official library', async () => {
  const root = game();
  await sealAll(root);
  const art = await the(root);
  const [st] = art.trail.stages;
  const list = await V.readManifest(art.dir, st.sha256);
  const proof = await V.readProof(art.dir, st.sha256);
  const [hex, n, same] = pythonParses(proof);
  assert.equal(hex, toHex(sha256(list)), 'the proof is for the file list, exactly as it is on disk');
  assert.equal(hex, st.sha256);
  assert.equal(n, String(DEFAULT_CALENDARS.length));
  assert.equal(same, 'same', 'python re-serializes our file to identical bytes');
});

test('committing the proofs doesn\'t ask for another snapshot', async () => {
  const root = game();
  await sealAll(root);
  root.put('.git/refs/heads/main', ID2 + '\n', 1); // the commit that adds cloverprint/
  const art = await the(root);
  assert.equal(art.project.newCommit, true);
  assert.equal(art.project.dirty, false, 'same files: nothing new, or sealing would never end');
  assert.equal(art.counts.new, 0);
  calls = 0;
  const r = await V.seal([art], opts);
  assert.equal(r.sealed, 0);
  assert.equal(calls, 0, 'no calendar is asked');
  assert.equal((await the(root)).trail.stages.length, 1);

  // The next real change is sealed together with the commit it sits on.
  root.put('src/player.gd', 'extends Node2D', 9000);
  await sealAll(root);
  const after = await the(root);
  assert.equal(after.trail.stages.length, 2);
  assert.equal(after.trail.stages[1].git.commit, ID2);
  assert.notEqual(after.trail.stages[1].tree, after.trail.stages[0].tree);
});

test('a fresh copy without the index is checked, not stamped again', async () => {
  const root = game();
  await sealAll(root);
  root.children.get('cloverprint').children.delete('index.json'); // what a git clone would lack
  const art = await the(root);
  assert.equal(art.project.touched.length, 4);
  assert.deepEqual(art.project.added, []);
  const r = await V.seal([art], opts);
  assert.deepEqual([r.sealed, r.unchanged], [0, 1]);
  assert.equal((await the(root)).counts.new, 0);
});

test('fingerprints are remembered even when the timestamp servers are down', async () => {
  const root = game();
  const down = { submitOptions: { fetchImpl: async () => new Response('no', { status: 503 }) } };
  await assert.rejects(V.seal((await V.scanVault(root)).artworks, down));
  const art = await the(root);
  assert.equal(art.trail.stages.length, 0, 'nothing was sealed');
  assert.ok(art.project.files.every((f) => f.sha256), 'but nothing needs reading again');
  assert.equal(art.counts.new, 1);
});

test('a snapshot whose file list was deleted is reported, and a new one is made', async () => {
  const root = game();
  await sealAll(root);
  const sha = (await the(root)).trail.stages[0].sha256;
  root.children.get('cloverprint').children.get('snapshots').children.delete(`${sha}.sha256`);
  const art = await the(root);
  assert.equal(art.counts.missing, 1);
  assert.equal(art.project.last, null);
  assert.equal(art.counts.new, 1);
});

test('an existing collection stays a collection, even under git', async () => {
  const root = new MemDir('My Art')
    .put('.git/HEAD', 'ref: refs/heads/main\n', 1)
    .put('Moth Queen/01 thumb.png', 'thumb', 1000)
    .put('Night Market/final.png', 'final', 3000);
  assert.equal(await V.layoutOf(root), 'single', 'before anything is sealed, .git says project');
  await V.setLayout(root, 'collection');
  let scan = await V.scanVault(root);
  assert.deepEqual(scan.artworks.map((a) => [a.name, a.mode]), [['Moth Queen', 'stages'], ['Night Market', 'stages']]);
  await V.seal(scan.artworks, opts);
  root.children.get('cloverprint').children.delete('vault.json');
  assert.equal(await V.layoutOf(root), 'collection', 'sealed subfolders decide');
  scan = await V.scanVault(root);
  assert.equal(scan.artworks.length, 2);
});

test('a folder with no project signs is a collection; the choice can be turned around', async () => {
  const root = new MemDir('Story').put('chapter 1.md', 'Once', 1).put('drafts/old.md', 'Twice', 2);
  assert.equal((await V.scanVault(root)).layout, 'collection');
  await V.setLayout(root, 'single');
  const scan = await V.scanVault(root);
  assert.equal(scan.layout, 'single');
  assert.equal(scan.artworks[0].mode, 'stages', 'one work, sealed file by file');
  assert.deepEqual(scan.artworks[0].files.map((f) => f.name), ['chapter 1.md', 'drafts/old.md']);
  const r = await V.seal(scan.artworks, opts);
  assert.equal(r.files, 2);
  assert.equal(await V.layoutOf(root), 'single');
  await assert.rejects(V.trashArtwork(root, V.SELF), V.VaultError);
  await assert.rejects(V.renameArtwork(root, V.SELF, 'x'), V.VaultError);
});

test('a collection can hold drawings and a game side by side, sealed in one round', async () => {
  const root = new MemDir('Everything')
    .put('Moth Queen/01 thumb.png', 'thumb', 1000)
    .put('Moth Queen/02 final.png', 'final', 2000)
    .put('Moth Game/project.godot', 'config', 1000)
    .put('Moth Game/main.gd', 'extends Node', 1000)
    .put('Moth Game/cloverprint/old.txt', 'ignored', 1000);
  calls = 0;
  const scan = await V.scanVault(root);
  assert.deepEqual(scan.artworks.map((a) => [a.name, a.mode]), [['Moth Game', 'snapshot'], ['Moth Queen', 'stages']]);
  const r = await V.seal(scan.artworks, opts);
  assert.deepEqual([r.sealed, r.files, r.snapshots], [3, 2, 1]);
  assert.equal(calls, DEFAULT_CALENDARS.length);
  const [gameArt, art] = (await V.scanVault(root)).artworks;
  assert.equal(gameArt.counts.new + art.counts.new, 0);
  assert.equal(parseManifest(text(await V.readManifest(gameArt.dir, gameArt.trail.stages[0].sha256))).entries.length, 2);
});

test('switching how a work is sealed keeps everything sealed before', async () => {
  const root = new MemDir('Vault').put('Album/01 demo.wav', 'la', 1000).put('Album/02 mix.wav', 'la la', 2000);
  await sealAll(root);
  await V.setMode(root, 'Album', 'snapshot');
  let art = await the(root);
  assert.equal(art.mode, 'snapshot');
  assert.equal(art.counts.new, 1);
  await V.seal([art], opts);
  art = await the(root);
  assert.deepEqual(art.trail.stages.map((s) => s.kind || 'file'), ['file', 'file', 'snapshot']);
  assert.equal(art.trail.stages[2].prev, art.trail.stages[1].sha256, 'the snapshot continues the same chain');

  await V.setMode(root, 'Album', 'stages');
  art = await the(root);
  assert.equal(art.mode, 'stages');
  assert.ok(art.files.every((f) => f.status === 'pending'), 'the file stamps still stand');
  assert.equal(art.missing.length, 0, 'a snapshot is not a missing file');
  assert.equal(art.counts.pending, 3);
});

test('a single work sealed file by file: rename, trash and restore all work on the folder itself', async () => {
  const root = new MemDir('Novel').put('chapter 1.md', 'Once', 1000).put('chapter 2.md', 'Twice', 2000);
  await V.setLayout(root, 'single');
  await sealAll(root);
  await V.renameFile(root, V.SELF, 'chapter 2.md', 'chapter two.md');
  let art = await the(root);
  assert.deepEqual(art.files.map((f) => [f.name, f.status]), [['chapter 1.md', 'pending'], ['chapter two.md', 'pending']]);
  await V.trashFile(root, V.SELF, 'chapter 1.md');
  art = await the(root);
  assert.equal(art.files.length, 1);
  assert.equal(art.missing.length, 0);
  const trash = await V.listTrash(root);
  assert.deepEqual(trash.map((x) => [x.artwork, x.name]), [[V.SELF, 'chapter 1.md']]);
  await V.restoreFromTrash(root, V.SELF, 'chapter 1.md');
  art = await the(root);
  assert.deepEqual(art.files.map((f) => f.status), ['pending', 'pending']);
  assert.equal((await V.scanVault(root)).layout, 'single');
});
