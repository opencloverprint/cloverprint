// Checking proofs, as Ask Carmen and `cloverprint verify` do it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MemDir } from './helpers/memfs.js';
import { fakeCalendar, bitcoinWorld, stillWaiting } from './helpers/fakes.js';
import * as V from '../lib/vault.js';
import { checkFiles, overall, lookalikeSets } from '../lib/check.js';
import { sha256, toHex } from '../lib/sha256.js';

const sealOpts = { submitOptions: { fetchImpl: fakeCalendar } };
const world = (o) => ({ otsOptions: { fetchImpl: bitcoinWorld(o) } });
const waiting = { otsOptions: { fetchImpl: stillWaiting } };

// A folder as a drop would deliver it: every file, with its path.
async function dropped(dir, prefix = dir.name + '/', opened = null) {
  const out = [];
  for await (const [name, h] of dir.entries()) {
    if (h.kind === 'directory') out.push(...await dropped(h, prefix + name + '/', opened));
    else out.push({ path: prefix + name, open: async () => { opened?.push(prefix + name); return h.getFile(); } });
  }
  return out;
}

function game() {
  return new MemDir('moth-game')
    .put('.git/HEAD', 'ref: refs/heads/main\n', 1).put('.git/refs/heads/main', 'a'.repeat(40) + '\n', 1)
    .put('.gitignore', 'node_modules/\n', 1000)
    .put('project.godot', 'config', 1000)
    .put('src/player.gd', 'extends CharacterBody2D', 2000)
    .put('assets/moth.png', 'pixels', 3000)
    .put('node_modules/x/index.js', 'dep', 5000);
}
const sealAll = async (root) => V.seal((await V.scanVault(root)).artworks, sealOpts);

test('a stage-by-stage work: every file pairs with its proof and the chain links up', async () => {
  const root = new MemDir('My Art')
    .put('Moth Queen/01 thumb.png', 'thumb', 1000)
    .put('Moth Queen/02 sketch.png', 'sketch', 2000)
    .put('Moth Queen/notes.md', 'not art', 900);
  await sealAll(root);
  const r = await checkFiles(await dropped(root.children.get('Moth Queen')), waiting);
  assert.equal(r.items.length, 2);
  assert.deepEqual(r.items.map((x) => x.art.path), ['Moth Queen/01 thumb.png', 'Moth Queen/02 sketch.png']);
  assert.ok(r.items.every((x) => x.verdict.pending));
  const [w] = r.works;
  assert.equal(w.title, 'Moth Queen');
  assert.deepEqual(w.chain.map((c) => c.link), [null, true]);
  assert.equal(overall(r), 'pending');
});

test('a project: the snapshot matches its files, and unlisted folders are never read', async () => {
  const root = game();
  await sealAll(root);
  const opened = [];
  const r = await checkFiles(await dropped(root, 'moth-game/', opened), world());
  assert.equal(r.items.length, 1);
  const [item] = r.items;
  assert.equal(item.snapshot.manifest.work, 'moth-game');
  assert.equal(item.snapshot.latest, true);
  assert.equal(item.snapshot.manifest.git.commit, 'a'.repeat(40));
  assert.deepEqual(item.files, { total: 4, matched: 4, changed: [], missing: [] });
  assert.equal(item.verdict.ok, true);
  assert.equal(item.upgraded, true);
  assert.equal(overall(r), 'good');
  const [w] = r.works;
  assert.equal(w.unlisted, 1, 'node_modules is counted, not read');
  assert.ok(!opened.some((p) => p.includes('node_modules') || p.includes('.git/')), opened.join(' '));
  assert.equal(w.chain.length, 1);
});

test('a project that moved on: changed, missing and new files are told apart', async () => {
  const root = game();
  await sealAll(root);
  root.put('src/player.gd', 'extends CharacterBody2D # wings', 9000);
  root.children.get('assets').children.delete('moth.png');
  root.put('src/new.gd', 'new', 9000);
  const r = await checkFiles(await dropped(root), waiting);
  const [item] = r.items;
  assert.deepEqual(item.files, { total: 4, matched: 2, changed: ['src/player.gd'], missing: ['assets/moth.png'] });
  assert.equal(r.works[0].unlisted, 2, 'the new file and node_modules');
  assert.equal(r.items.length, 1, 'files a snapshot covers aren\'t listed as "no proof"');
});

test('two snapshots: both are checked, the later one is marked latest, the chain links', async () => {
  const root = game();
  await sealAll(root);
  root.put('src/player.gd', 'extends CharacterBody2D # wings', 9000);
  await sealAll(root);
  const r = await checkFiles(await dropped(root), world());
  assert.equal(r.items.length, 2);
  const [second, first] = r.items; // the latest snapshot is listed first: it is the one the files should match
  assert.deepEqual([first.snapshot.latest, second.snapshot.latest], [false, true]);
  assert.deepEqual(first.files.changed, ['src/player.gd'], 'the older snapshot lists the older file');
  assert.equal(second.files.matched, 4);
  assert.equal(second.snapshot.manifest.previous, first.sha);
  assert.deepEqual(r.works[0].chain.map((c) => c.link), [null, true]);
  assert.equal(overall(r), 'good');
});

test('just a file list and its proof: genuine, files not included', async () => {
  const root = game();
  await sealAll(root);
  const all = await dropped(root);
  const only = all.filter((e) => /\.(sha256|ots)$/.test(e.path)).map((e) => ({ ...e, path: e.path.split('/').pop() }));
  const r = await checkFiles(only, world());
  assert.equal(r.items.length, 1);
  assert.equal(r.items[0].verdict.ok, true);
  assert.deepEqual([r.items[0].files.matched, r.items[0].files.missing.length], [0, 4]);
});

test('a file list that was edited no longer matches its proof', async () => {
  const root = game();
  await sealAll(root);
  const snaps = root.children.get('cloverprint').children.get('snapshots');
  const [name, f] = [...snaps.children][0];
  f.bytes = new TextEncoder().encode(new TextDecoder().decode(f.bytes).replace('moth-game', 'my-game!!'));
  const r = await checkFiles(await dropped(root), world());
  const snap = r.items.find((x) => x.snapshot);
  const proof = r.items.find((x) => x.timestamp);
  assert.equal(snap.noProof, true, name);
  assert.equal(proof.snapshot, null);
  assert.equal(proof.art, null);
  assert.equal(overall(r), 'bad', 'a list with no proof behind it is not a pass');
});

test('a trail put in a different order is caught: the proofs know the real one', async () => {
  const root = new MemDir('My Art').put('Moth Queen/01 thumb.png', 'thumb', 1000);
  await sealAll(root);
  root.put('Moth Queen/02 sketch.png', 'sketch', 2000);
  await sealAll(root);
  root.put('Moth Queen/03 final.png', 'final', 3000);
  await sealAll(root);
  const honest = await checkFiles(await dropped(root), waiting);
  assert.deepEqual(honest.works[0].chain.map((c) => c.link), [null, true, true]);
  assert.equal(overall(honest), 'pending');

  // Someone rewrites trail.json so the final looks older than the sketch.
  const trailFile = root.children.get('Moth Queen').children.get('cloverprint').children.get('trail.json');
  const trail = JSON.parse(new TextDecoder().decode(trailFile.bytes));
  trail.stages = [trail.stages[0], trail.stages[2], trail.stages[1]];
  trailFile.bytes = new TextEncoder().encode(JSON.stringify(trail));
  const forged = await checkFiles(await dropped(root), waiting);
  assert.deepEqual(forged.works[0].chain.map((c) => c.link), [null, false, false]);
  assert.equal(overall(forged), 'bad');
});

test('a stage moved in from another work is said plainly, not treated as forged', async () => {
  const root = new MemDir('My Art').put('Moth Queen/01 thumb.png', 'thumb', 1000).put('Night Market/01 stalls.png', 'stalls', 1000);
  await sealAll(root);
  root.put('Moth Queen/02 sketch.png', 'sketch', 2000);
  await sealAll(root);
  await V.moveFile(root, 'Moth Queen', '02 sketch.png', 'Night Market');
  const r = await checkFiles(await dropped(root), waiting);
  const market = r.works.find((w) => w.title === 'Night Market');
  assert.deepEqual(market.chain.map((c) => c.link), [null, 'elsewhere']);
  assert.equal(overall(r), 'pending');
});

test('a proof that points at the wrong block is refused', async () => {
  const root = game();
  await sealAll(root);
  const r = await checkFiles(await dropped(root), world({ honest: false }));
  assert.equal(r.items[0].verdict.ok, false);
  assert.equal(r.items[0].verdict.code, 'unverified');
  assert.equal(overall(r), 'bad');
});

test('a whole collection: each work gets its own trail', async () => {
  const root = new MemDir('Everything')
    .put('Moth Queen/01 thumb.png', 'thumb', 1000)
    .put('Moth Game/project.godot', 'config', 1000)
    .put('Moth Game/main.gd', 'extends Node', 1000)
    .put('loose.txt', 'nobody sealed me', 1);
  await sealAll(root);
  const r = await checkFiles(await dropped(root), waiting);
  assert.deepEqual(r.works.map((w) => [w.root, w.title, w.chain.length]), [
    ['Everything/Moth Game/', 'Moth Game', 1], ['Everything/Moth Queen/', 'Moth Queen', 1],
  ]);
  const loose = r.items.find((x) => x.art?.path === 'Everything/loose.txt');
  assert.equal(loose.noProof, true);
  assert.equal(r.items.length, 3);
});

test('two proofs for one file count as one, with what both know', async () => {
  const root = new MemDir('My Art').put('Moth Queen/final.png', 'final', 1000);
  await sealAll(root);
  const list = await dropped(root);
  const proof = list.find((e) => e.path.endsWith('.ots'));
  list.push({ path: 'My Art/Moth Queen/final.png.ots', open: proof.open });
  const r = await checkFiles(list, waiting);
  assert.equal(r.items.length, 1);
  assert.equal(r.items[0].art.path, 'My Art/Moth Queen/final.png');
});

test('nothing to check, and unreadable proofs', async () => {
  assert.equal(overall(await checkFiles([], waiting)), 'none');
  const r = await checkFiles([{ path: 'x.ots', file: new File(['junk'], 'x.ots') }, { path: 'a.txt', file: new File(['a'], 'a.txt') }], waiting);
  assert.ok(r.items.find((x) => x.proofName === 'x.ots').error);
  assert.equal(r.items.find((x) => x.art).sha, toHex(sha256(new TextEncoder().encode('a'))));
  assert.equal(overall(r), 'bad');
});

test('kept versions: an earlier version saved over is still checked against its proof', async () => {
  const root = new MemDir('My Art').put('Moth Queen/final.png', 'first', 1000);
  const keep = { ...sealOpts, keep: true };
  await V.seal((await V.scanVault(root)).artworks, keep);
  root.put('Moth Queen/final.png', 'second', 2000);
  await V.seal((await V.scanVault(root)).artworks, keep);
  root.put('Moth Queen/final.png', 'third, not sealed yet', 3000);

  const r = await checkFiles(await dropped(root), world());
  // Two proofs, each with the bytes it was made for; the file as it is now has none.
  const proven = r.items.filter((x) => x.verdict?.ok);
  assert.equal(proven.length, 2);
  assert.ok(proven.every((x) => x.art.kept && x.art.path.includes('/cloverprint/versions/')));
  assert.deepEqual(proven.map((x) => x.stage?.name), ['final.png', 'final.png']);
  const now = r.items.find((x) => x.art?.path === 'My Art/Moth Queen/final.png');
  assert.equal(now.noProof, true);
  assert.deepEqual(r.works[0].chain.map((c) => c.link), [null, true]);
  assert.equal(overall(r), 'good');

  // Unchanged since the last seal: the file itself is shown, not the copy of it.
  root.put('Moth Queen/final.png', 'second', 2000);
  const same = await checkFiles(await dropped(root), world());
  assert.deepEqual(same.items.filter((x) => x.verdict?.ok).map((x) => x.art.kept).sort(), [false, true]);
  assert.equal(same.items.length, 2);
});

test('a kept copy that was tampered with matches no proof', async () => {
  const root = new MemDir('My Art').put('Moth Queen/final.png', 'first', 1000);
  await V.seal((await V.scanVault(root)).artworks, { ...sealOpts, keep: true });
  const versions = root.children.get('Moth Queen').children.get('cloverprint').children.get('versions');
  const [name] = [...versions.children.keys()];
  root.children.get('Moth Queen').children.delete('final.png');
  versions.put(name, 'backdated', 1);
  const r = await checkFiles(await dropped(root), world());
  assert.ok(!r.items.some((x) => x.verdict?.ok && x.art));
  assert.ok(r.items.some((x) => x.art?.kept && x.noProof));
});

test('lookalikeSets: what has no proof, and what has one to compare it with', async () => {
  const root = new MemDir('Everything')
    .put('Moth Queen/01 thumb.png', 'thumb', 1000)
    .put('Moth Queen/02 sketch.png', 'sketch', 2000)
    .put('Moth Game/project.godot', 'config', 1000)
    .put('Moth Game/art/moth.png', 'pixels', 1000)
    .put('repost.jpg', 'from a feed', 1);
  await sealAll(root);
  root.put('Moth Game/art/new.png', 'made after the snapshot', 5000);
  root.put('Moth Game/art/moth.png', 'repainted after the snapshot', 5000);
  const r = await checkFiles(await dropped(root), waiting);
  const { unknown, known } = lookalikeSets(r);
  assert.deepEqual(unknown.map((x) => x.art.path), ['Everything/repost.jpg']);
  // Stage files with a proof, and the project files that still match their snapshot.
  assert.deepEqual(known.map((k) => k.art.path).sort(), [
    'Everything/Moth Game/project.godot', 'Everything/Moth Queen/01 thumb.png', 'Everything/Moth Queen/02 sketch.png',
  ]);
  assert.ok(known.every((k) => k.item.verdict.pending && k.art.file instanceof Blob));
  // A proof that fails backs nothing.
  const bad = lookalikeSets(await checkFiles(await dropped(root), world({ honest: false })));
  assert.equal(bad.known.length, 0);
});

test('lookalikeSets: of two proofs for the same bytes, the earlier one speaks', async () => {
  const root = new MemDir('Everything').put('A/one.png', 'same bytes', 1000).put('B/copy.png', 'same bytes', 1000);
  await sealAll(root);
  const r = await checkFiles(await dropped(root), world());
  const { known } = lookalikeSets(r);
  assert.equal(known.length, 1);
});
