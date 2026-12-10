import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { MemDir } from './helpers/memfs.js';
import { openDir } from '../lib/nodefs.js';
import { sha256, sha256Blob, toHex } from '../lib/sha256.js';
import {
  buildManifest, parseManifest, treeOf, isManifestText, looksLikeProject, listTree, readGit,
} from '../lib/snapshot.js';

const hex = (s) => toHex(sha256(new TextEncoder().encode(s)));
const has = (cmd) => spawnSync(cmd, ['--version'], { stdio: 'ignore' }).status === 0;

function tmp(files) {
  const dir = mkdtempSync(join(tmpdir(), 'cp-snap-'));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  return dir;
}

test('a file list reads back exactly, odd names included', () => {
  const entries = [
    { path: 'a b/ünï cödé.txt', sha256: hex('1') },
    { path: 'back\\slash.txt', sha256: hex('2') },
    { path: 'line\nbreak.txt', sha256: hex('3') },
    { path: 'plain.txt', sha256: hex('4') },
  ];
  const text = buildManifest({
    work: 'My\nGame', taken: '2026-12-10T10:00:00.000Z', entries, bytes: 1234,
    git: { commit: 'a'.repeat(40), ref: 'refs/heads/main' }, previous: 'b'.repeat(64),
  });
  assert.ok(isManifestText(text));
  assert.ok(!text.split('\n')[1].includes('\n') && text.includes('# work: My Game'), 'a name can\'t break out of its comment line');
  const back = parseManifest(text);
  assert.deepEqual(back.entries, entries);
  assert.equal(back.work, 'My Game');
  assert.equal(back.bytes, 1234);
  assert.deepEqual(back.git, { commit: 'a'.repeat(40), ref: 'refs/heads/main' });
  assert.equal(back.previous, 'b'.repeat(64));
  assert.equal(treeOf(back.entries), treeOf(entries));
  assert.notEqual(treeOf(entries), treeOf(entries.slice(1)));
});

test('things that are not file lists are refused', () => {
  assert.throws(() => parseManifest('hello'));
  assert.throws(() => parseManifest('# Cloverprint snapshot 1\nnot a hash line\n'));
  assert.equal(parseManifest('# Cloverprint snapshot 1\r\n# work: x\r\n').entries.length, 0);
});

test('the official sha256sum accepts our list and catches a change', { skip: !has('sha256sum') }, async () => {
  const files = {
    'main.gd': 'extends Node\n',
    'assets/hero sprite.png': 'not really a png',
    'docs/ünï.md': '# hi\n',
    'empty.txt': '',
  };
  // Names sha256sum has to escape. Windows can't hold them; Linux and macOS can.
  if (process.platform !== 'win32') { files['odd\\name.txt'] = 'backslash'; files['two\nlines.txt'] = 'newline'; }
  const dir = tmp(files);
  try {
    const root = await openDir(dir);
    const { files: list } = await listTree(root);
    assert.equal(list.length, Object.keys(files).length);
    const entries = [];
    for (const f of list) entries.push({ path: f.name, sha256: toHex(await sha256Blob(await f.handle.getFile())) });
    const text = buildManifest({ work: 'game', taken: new Date().toISOString(), entries, bytes: 1 });
    mkdirSync(join(dir, 'cloverprint'));
    writeFileSync(join(dir, 'cloverprint', 'list.sha256'), text);
    const out = execFileSync('sha256sum', ['-c', 'cloverprint/list.sha256'], { cwd: dir, encoding: 'utf8' });
    assert.equal(out.trim().split('\n').filter((l) => l.endsWith(': OK')).length, entries.length, out);

    writeFileSync(join(dir, 'main.gd'), 'extends Node2D\n');
    const r = spawnSync('sha256sum', ['-c', 'cloverprint/list.sha256'], { cwd: dir, encoding: 'utf8' });
    assert.notEqual(r.status, 0);
    assert.match(r.stdout, /main\.gd: FAILED/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('projects are recognised by what sits in their folder', () => {
  for (const names of [['.git', 'README.md'], ['package.json'], ['project.godot', 'icon.svg'], ['Game.uproject', 'Content'],
    ['Assets', 'ProjectSettings', 'Packages'], ['Cargo.toml', 'src'], ['index.html', 'style.css'], ['MyGame.sln'], ['Makefile']]) {
    assert.equal(looksLikeProject(names), true, names.join(', '));
  }
  for (const names of [['01 thumb.png', '02 sketch.procreate', 'notes.md'], ['chapter 1.docx', 'chapter 2.docx'], ['Assets'], []]) {
    assert.equal(looksLikeProject(names), false, names.join(', '));
  }
});

test('the tree skips what .gitignore, .cloverprintignore and the engine say', async () => {
  const root = new MemDir('my-game')
    .put('project.godot', 'x', 1).put('main.gd', 'x', 1).put('.gitignore', 'export/\n*.tmp\n', 1)
    .put('.github/workflows/ci.yml', 'x', 1)
    .put('export/game.exe', 'x', 1).put('scratch.tmp', 'x', 1)
    .put('.godot/cache.bin', 'x', 1).put('node_modules/a/index.js', 'x', 1)
    .put('.git/HEAD', 'x', 1).put('assets/.DS_Store', 'x', 1)
    .put('tools/.gitignore', '/out\n', 1).put('tools/out/a.txt', 'x', 1).put('tools/keep/out/a.txt', 'x', 1)
    .put('cloverprint/trail.json', '{}', 1).put('src/cloverprint/kept.txt', 'x', 1)
    .put('private/diary.txt', 'x', 1).put('.cloverprintignore', 'private/\n', 1);
  const { files, skipped } = await listTree(root);
  assert.deepEqual(files.map((f) => f.name), [
    '.cloverprintignore', '.github/workflows/ci.yml', '.gitignore', 'main.gd', 'project.godot',
    'src/cloverprint/kept.txt', 'tools/.gitignore', 'tools/keep/out/a.txt',
  ]);
  assert.deepEqual(skipped, ['.godot/', 'export/', 'node_modules/', 'private/', 'scratch.tmp', 'tools/out/']);
});

test('.cloverprintignore can bring a build folder back', async () => {
  const root = new MemDir('g').put('.gitignore', 'build/\n', 1).put('build/game.zip', 'x', 1)
    .put('.cloverprintignore', '!build/\n', 1);
  assert.ok((await listTree(root)).files.some((f) => f.name === 'build/game.zip'));
});

test('the checked-out commit is read from .git: branch, packed refs, detached, none', async () => {
  const id = '1'.repeat(40), id2 = '2'.repeat(40);
  const loose = new MemDir('r').put('.git/HEAD', 'ref: refs/heads/main\n').put('.git/refs/heads/main', id + '\n');
  assert.deepEqual(await readGit(loose), { commit: id, ref: 'refs/heads/main' });
  const packed = new MemDir('r').put('.git/HEAD', 'ref: refs/heads/feat/x\n')
    .put('.git/packed-refs', `# pack-refs with: peeled fully-peeled sorted\n${id} refs/heads/main\n${id2} refs/heads/feat/x\n`);
  assert.deepEqual(await readGit(packed), { commit: id2, ref: 'refs/heads/feat/x' });
  const detached = new MemDir('r').put('.git/HEAD', id2 + '\n');
  assert.deepEqual(await readGit(detached), { commit: id2, ref: null });
  assert.equal(await readGit(new MemDir('r').put('.git/HEAD', 'ref: refs/heads/main\n')), null, 'no commit yet');
  assert.equal(await readGit(new MemDir('r').put('a.txt', 'x')), null);
  assert.equal(await readGit(new MemDir('r').put('.git/HEAD', 'ref: ../../etc/passwd\n')), null);
  assert.equal(await readGit(new MemDir('r').put('.git', 'gitdir: ../elsewhere\n')), null, 'a worktree\'s .git file is left alone');
});

test('a real git repository: our reading agrees with git itself', { skip: !has('git') }, async () => {
  const dir = tmp({ 'a.txt': 'one\n' });
  const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: dir, encoding: 'utf8' }).trim();
  try {
    git('init', '-q', '-b', 'main');
    git('add', '.'); git('commit', '-q', '-m', 'first');
    const root = await openDir(dir);
    assert.deepEqual(await readGit(root), { commit: git('rev-parse', 'HEAD'), ref: 'refs/heads/main' });
    git('pack-refs', '--all');
    assert.equal((await readGit(root)).commit, git('rev-parse', 'HEAD'), 'packed');
    git('checkout', '-q', '--detach');
    assert.deepEqual(await readGit(root), { commit: git('rev-parse', 'HEAD'), ref: null });
    assert.deepEqual((await listTree(root)).files.map((f) => f.name), ['a.txt'], '.git is never listed');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
