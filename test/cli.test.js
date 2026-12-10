// The command line, run in-process against real folders on disk.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync, readdirSync, existsSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { run } from '../cli/run.mjs';
import { bitcoinWorld, fakeCalendar, stillWaiting } from './helpers/fakes.js';

const has = (cmd) => spawnSync(cmd, ['--version'], { stdio: 'ignore' }).status === 0;

function tmp(files) {
  const dir = mkdtempSync(join(tmpdir(), 'cp-cli-'));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  return dir;
}
async function cli(args, fetchImpl = fakeCalendar) {
  const out = [], err = [];
  const code = await run(args, { out: (s) => out.push(s), err: (s) => err.push(s), fetchImpl });
  return { code, out: out.join('\n'), err: err.join('\n') };
}
const gitIn = (dir) => (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: dir, encoding: 'utf8' }).trim();

test('help, version and mistakes', async () => {
  assert.equal((await cli(['--help'])).code, 0);
  assert.match((await cli(['--help'])).out, /cloverprint seal/);
  assert.match((await cli(['--version'])).out, /^\d+\.\d+\.\d+$/);
  assert.equal((await cli([])).code, 2);
  assert.equal((await cli(['explode'])).code, 2);
  assert.equal((await cli(['seal', '--force'])).code, 2);
  const missing = await cli(['seal', join(tmpdir(), 'cp-no-such-folder')]);
  assert.equal(missing.code, 1);
  assert.match(missing.err, /not found/);
});

test('a git repository: seal, status, upgrade and verify', { skip: !has('git') }, async () => {
  const dir = tmp({
    'README.md': '# Moth Game\n', 'src/main.js': 'console.log("moth")\n',
    '.gitignore': 'dist/\n', 'dist/bundle.js': 'built', 'node_modules/dep/index.js': 'dep',
  });
  const git = gitIn(dir);
  try {
    git('init', '-q', '-b', 'main'); git('add', '.'); git('commit', '-q', '-m', 'first');
    const head = git('rev-parse', 'HEAD');

    let r = await cli(['status', dir]);
    assert.match(r.out, /one project, 3 files/);
    assert.match(r.out, new RegExp(`git commit ${head.slice(0, 10)} on main`));
    assert.match(r.out, /never sealed/);
    assert.match(r.out, /skipping dist\/, node_modules\//);

    r = await cli(['seal', dir]);
    assert.equal(r.code, 0, r.err);
    assert.match(r.out, /Sealed 1 snapshot with 3 timestamp servers/);
    const [list] = readdirSync(join(dir, 'cloverprint', 'snapshots'));
    const text = readFileSync(join(dir, 'cloverprint', 'snapshots', list), 'utf8');
    assert.match(text, new RegExp(`# git-commit: ${head}`));
    assert.ok(existsSync(join(dir, 'cloverprint', 'stamps', list.replace('.sha256', '.ots'))));
    assert.ok(!existsSync(join(dir, 'cloverprint', 'trail.json.cloverprint-tmp')), 'no temporary files left behind');

    // The proofs can be committed, and the index stays out of the repository.
    git('add', '.'); git('commit', '-q', '-m', 'proofs');
    assert.ok(!git('ls-files').includes('index.json'));
    assert.ok(git('ls-files').includes(`cloverprint/snapshots/${list}`));
    if (has('sha256sum')) execFileSync('sha256sum', ['-c', '--quiet', `cloverprint/snapshots/${list}`], { cwd: dir });

    // Committing the proofs made a new commit, but the files are the sealed ones: nothing to do.
    r = await cli(['seal', dir]);
    assert.match(r.out, new RegExp(`matches the last snapshot \\(taken at commit ${head.slice(0, 10)}\\)`));
    assert.match(r.out, /Nothing new to seal/);

    // Real work, committed, is a second snapshot: it names the new commit and the snapshot before it.
    writeFileSync(join(dir, 'src/level.js'), 'export const level = 1\n');
    git('add', '.'); git('commit', '-q', '-m', 'a level');
    const head2 = git('rev-parse', 'HEAD');
    r = await cli(['seal', dir, '--json']);
    const j = JSON.parse(r.out);
    assert.deepEqual([j.ok, j.snapshots], [true, 1]);
    const second = readdirSync(join(dir, 'cloverprint', 'snapshots')).find((n) => n !== list);
    const secondText = readFileSync(join(dir, 'cloverprint', 'snapshots', second), 'utf8');
    assert.match(secondText, new RegExp(`# git-commit: ${head2}`));
    assert.match(secondText, new RegExp(`# previous: ${list.replace('.sha256', '')}`));

    r = await cli(['upgrade', dir], stillWaiting);
    assert.match(r.out, /2 stamps are still waiting/);

    const world = bitcoinWorld();
    r = await cli(['verify', dir], world);
    assert.equal(r.code, 0, r.out + r.err);
    assert.match(r.out, /✓ snapshot of ".*" \(3 files\): existed by 2026-06-09/);
    assert.match(r.out, /✓ snapshot of ".*" \(4 files\): existed by 2026-06-09/);
    assert.match(r.out, new RegExp(`names git commit ${head}`));
    assert.match(r.out, new RegExp(`names git commit ${head2}`));
    assert.match(r.out, /all 4 files here match it, byte for byte/);
    assert.match(r.out, /Every proof checks out/);

    r = await cli(['upgrade', dir], world);
    assert.match(r.out, /2 stamps are now anchored in Bitcoin/);
    r = await cli(['status', dir]);
    assert.match(r.out, /matches the last snapshot; 2 snapshots, all anchored in Bitcoin/);

    // Someone edits a file after the fact.
    writeFileSync(join(dir, 'src/main.js'), 'console.log("moth, but stolen")\n');
    r = await cli(['verify', dir], world);
    assert.equal(r.code, 0, 'the proofs themselves are still genuine');
    assert.match(r.out, /3 of 4 files here match; 1 changed, 0 not found/);
    assert.match(r.out, /changed {2}src\/main\.js/);
    assert.equal((await cli(['verify', dir, '--strict'], world)).code, 1);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a folder of separate works, and single files with their proofs', async () => {
  const dir = tmp({ 'Song/01 demo.wav': 'la', 'Song/02 mix.wav': 'la la', 'Story/draft.md': 'Once', 'stray.txt': 'x' });
  try {
    let r = await cli(['seal', dir]);
    assert.equal(r.code, 0, r.err);
    assert.match(r.out, /Sealed 3 files with 3 timestamp servers/);
    assert.match(r.out, /1 file sits outside any work folder/);
    r = await cli(['status', dir, '--json']);
    assert.deepEqual(JSON.parse(r.out).works.map((w) => [w.title, w.mode, w.counts.pending]), [['Song', 'stages', 2], ['Story', 'stages', 1]]);

    r = await cli(['verify', dir], stillWaiting);
    assert.equal(r.code, 0);
    assert.match(r.out, /… \S+\/Song\/01 demo\.wav: sealed, waiting for Bitcoin/);
    assert.match(r.out, /still waiting for Bitcoin/);
    assert.equal((await cli(['verify', dir, '--strict'], stillWaiting)).code, 1, 'strict wants Bitcoin');

    const [stamp] = readdirSync(join(dir, 'Story', 'cloverprint', 'stamps'));
    r = await cli(['verify', join(dir, 'Story', 'draft.md'), join(dir, 'Story', 'cloverprint', 'stamps', stamp)], bitcoinWorld());
    assert.equal(r.code, 0);
    assert.match(r.out, /✓ draft\.md: existed by/);

    r = await cli(['verify', join(dir, 'stray.txt')]);
    assert.equal(r.code, 1);
    assert.match(r.out, /no proof for this file/);

    // The same folder, taken as one work instead.
    r = await cli(['status', dir, '--single']);
    assert.match(r.out, /: one work/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
