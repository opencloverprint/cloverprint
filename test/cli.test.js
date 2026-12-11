// The command line, run in-process against real folders on disk.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync, readdirSync, existsSync, utimesSync, statSync, chmodSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { run } from '../cli/run.mjs';
import { bitcoinWorld, fakeCalendar, stillWaiting } from './helpers/fakes.js';

const has = (cmd) => spawnSync(cmd, ['--version'], { stdio: 'ignore' }).status === 0;
const hasSh = spawnSync('sh', ['-c', 'exit 0'], { stdio: 'ignore' }).status === 0;

function tmp(files) {
  const dir = mkdtempSync(join(tmpdir(), 'cp-cli-'));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  return dir;
}
async function cli(args, fetchImpl = fakeCalendar, more = {}) {
  const out = [], err = [];
  const code = await run(args, { out: (s) => out.push(s), err: (s) => err.push(s), fetchImpl, ...more });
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

test('seal --keep keeps a copy of each sealed version; without it, sealing says what is gone', async () => {
  const dir = tmp({ 'Painting/final.png': 'first' });
  const versions = join(dir, 'Painting', 'cloverprint', 'versions');
  try {
    let r = await cli(['seal', dir]);
    assert.equal(r.code, 0, r.err);
    assert.ok(!existsSync(versions), 'nothing is copied unless asked');

    writeFileSync(join(dir, 'Painting/final.png'), 'second, saved over the first');
    r = await cli(['seal', dir, '--keep']);
    assert.equal(r.code, 0, r.err);
    assert.match(r.out, /Kept a copy of 1 sealed version in cloverprint\/versions/);
    assert.match(r.out, /Note: 1 file was saved over since the seal before \(Painting\/final\.png\)/);
    assert.match(r.out, /From now on a copy of each sealed version is kept/);
    const [copy] = readdirSync(versions);
    assert.match(copy, /^[0-9a-f]{64}\.png$/);
    assert.equal(readFileSync(join(versions, copy), 'utf8'), 'second, saved over the first');
    assert.equal(statSync(join(versions, copy)).mode & 0o222, 0, 'a kept copy is read-only');

    writeFileSync(join(dir, 'Painting/final.png'), 'third');
    r = await cli(['seal', dir, '--keep', '--json']);
    const j = JSON.parse(r.out);
    assert.deepEqual([j.sealed, j.kept, j.replaced], [1, 1, []]);
    assert.equal(readdirSync(versions).length, 2);

    // All three proofs are genuine; the two kept versions and today's file each stand next to theirs.
    r = await cli(['verify', dir], bitcoinWorld());
    assert.equal(r.code, 0, r.out + r.err);
    assert.equal(r.out.match(/✓ /g).length, 3);
    assert.match(r.out, /✓ \S+\/Painting\/final\.png: existed by/);
    assert.equal(r.out.match(/final\.png \(an earlier version, kept\): existed by/g).length, 1);
    assert.match(r.out, /the file this proof is for wasn't found/);
    assert.ok(!/versions\//.test(r.out), 'kept copies are named after their file');

    // Saved over again without --keep: the note says how to stop losing versions.
    writeFileSync(join(dir, 'Painting/final.png'), 'fourth');
    await cli(['seal', dir]);
    writeFileSync(join(dir, 'Painting/final.png'), 'fifth');
    r = await cli(['seal', dir]);
    assert.match(r.out, /To keep a copy of every sealed version, add --keep/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// A clock that only moves while the watcher sleeps. `onSleep(i)` runs in the
// gap: it can save files, and stops the watcher by returning false.
function fakeWatch(onSleep) {
  let ahead = 0, sleeps = 0, stop = false;
  const w = {
    now: () => Date.now() + ahead,
    stopped: () => stop,
    sleep: async (ms) => { ahead += ms; if ((await onSleep(sleeps++, w)) === false) stop = true; },
    seconds: () => Math.round(ahead / 1000),
  };
  return w;
}
// Saved "now", by the watcher's clock.
function save(path, text, w) {
  writeFileSync(path, text);
  const at = new Date(w.now());
  utimesSync(path, at, at);
}

test('watch seals new work once it has been left alone, and not more often than asked', async () => {
  const dir = tmp({ 'Song/01 demo.wav': 'la', 'Story/draft.md': 'Once' });
  const out = [];
  const sealedAt = [];
  const seen = () => out.filter((l) => / Sealed /.test(l)).length;
  const watch = fakeWatch((i, w) => {
    if (seen() > sealedAt.length) sealedAt.push(w.seconds());
    if (sealedAt.length === 1 && !existsSync(join(dir, 'Song/02 mix.wav'))) save(join(dir, 'Song/02 mix.wav'), 'la la', w);
    return sealedAt.length < 2 && i < 40;
  });
  try {
    const code = await run(['watch', dir, '--every', '2', '--keep'], { out: (s) => out.push(s), err: (s) => out.push('ERR ' + s), fetchImpl: bitcoinWorld(), watch });
    assert.equal(code, 0, out.join('\n'));
    assert.match(out[0], /^Watching .+ left alone for 30 seconds, at most once every 2 minutes\. Stop with Ctrl\+C\.$/);
    assert.match(out[1], /A copy of every sealed version is kept/);
    const sealed = out.filter((l) => / Sealed /.test(l));
    assert.match(sealed[0], /^\d\d:\d\d Sealed Song\/01 demo\.wav, Story\/draft\.md\.$/);
    assert.match(sealed[1], /^\d\d:\d\d Sealed Song\/02 mix\.wav\.$/);
    // Two looks 15 seconds apart must agree, and 30 seconds must have passed since the last save.
    assert.equal(sealedAt[0], 45);
    assert.ok(sealedAt[1] - sealedAt[0] >= 120, `the second seal waited for --every (${sealedAt})`);
    assert.ok(out.some((l) => /stamps are now anchored in Bitcoin/.test(l)), 'proofs are completed while watching');
    assert.match(out.at(-1), /^Stopped watching\. Sealed 3 stamps; \d reached Bitcoin meanwhile\.$/);
    assert.equal(readdirSync(join(dir, 'Song', 'cloverprint', 'versions')).length, 2);
    assert.ok(!out.some((l) => l.startsWith('ERR')), out.join('\n'));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('watch leaves a file alone while it is still being written, and says so if it never stops', async () => {
  const dir = tmp({ 'Song/01 demo.wav': 'la' });
  const out = [];
  let grown = 'la';
  const watch = fakeWatch((i, w) => {
    // Still recording for 12 minutes: the file grows between every two looks.
    if (w.seconds() < 12 * 60) save(join(dir, 'Song/01 demo.wav'), grown += ' la', w);
    return !out.some((l) => / Sealed /.test(l)) && i < 1000;
  });
  try {
    await run(['watch', dir, '--settle', '4'], { out: (s) => out.push(s), err: (s) => out.push('ERR ' + s), fetchImpl: fakeCalendar, watch });
    const told = out.findIndex((l) => /Still waiting to seal: "Song\/01 demo\.wav" keeps changing\. A seal is made once nothing has changed for 4 seconds\./.test(l));
    const sealed = out.findIndex((l) => / Sealed Song\/01 demo\.wav\./.test(l));
    assert.ok(told > 0 && sealed > told, out.join('\n'));
    assert.equal(out.filter((l) => /Still waiting/.test(l)).length, 1, 'said once');
    // What was sealed is the finished file.
    const r = await cli(['verify', dir], stillWaiting);
    assert.match(r.out, /… \S+\/Song\/01 demo\.wav: sealed, waiting for Bitcoin/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('watch keeps going when the network is down', async () => {
  const dir = tmp({ 'Song/01 demo.wav': 'la' });
  const out = [];
  let down = true;
  const net = (...a) => (down ? Promise.reject(new Error('offline')) : fakeCalendar(...a));
  const watch = fakeWatch((i, w) => {
    if (w.seconds() > 300) down = false;
    return !out.some((l) => / Sealed /.test(l)) && i < 200;
  });
  try {
    const code = await run(['watch', dir, '--settle', '4'], { out: (s) => out.push(s), err: (s) => out.push('ERR ' + s), fetchImpl: net, watch });
    assert.equal(code, 0);
    assert.equal(out.filter((l) => l.startsWith('ERR')).length, 1, 'the trouble is said once\n' + out.join('\n'));
    assert.match(out.find((l) => l.startsWith('ERR')), /Nothing is lost: trying again every minute/);
    assert.ok(out.some((l) => /Working again/.test(l)));
    assert.ok(out.some((l) => / Sealed Song\/01 demo\.wav\./.test(l)));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('watch: mistakes', async () => {
  const dir = tmp({ 'Song/01 demo.wav': 'la' });
  try {
    for (const args of [['watch', dir, '--json'], ['watch', dir, '--every', 'soon'], ['watch', dir, '--settle', '-3'], ['watch', dir, '--every']]) {
      const r = await cli(args, fakeCalendar, { watch: fakeWatch(() => false) });
      assert.notEqual(r.code, 0, args.join(' '));
      assert.ok(r.err || /"ok": ?false/.test(r.out), args.join(' '));
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('hook: every commit is sealed in the background', { skip: !has('git') || !hasSh }, async () => {
  const dir = tmp({ 'README.md': '# Moth Game\n', 'bin/cloverprint': '#!/bin/sh\necho "$@" >> "$CP_CALLS"\n' });
  const git = gitIn(dir);
  const calls = join(dir, '..', `cp-calls-${process.pid}-${Date.now()}`);
  const hook = join(dir, '.git', 'hooks', 'post-commit');
  const wait = async (test) => { for (let i = 0; i < 100 && !test(); i++) await new Promise((res) => setTimeout(res, 50)); return test(); };
  const before = { PATH: process.env.PATH, CP_CALLS: process.env.CP_CALLS };
  try {
    git('init', '-q', '-b', 'main');
    chmodSync(join(dir, 'bin/cloverprint'), 0o755);
    // Another tool's hook is already there: it must survive.
    mkdirSync(dirname(hook), { recursive: true });
    writeFileSync(hook, '#!/bin/sh\necho theirs >> "$CP_CALLS"\n', { mode: 0o755 });

    let r = await cli(['hook', dir]);
    assert.equal(r.code, 0, r.err);
    assert.match(r.out, /Added a post-commit hook/);
    let text = readFileSync(hook, 'utf8');
    assert.ok(text.startsWith('#!/bin/sh\necho theirs'));
    assert.match(text, /# >>> cloverprint: seal each commit[\s\S]+# <<< cloverprint\n$/);
    assert.ok(statSync(hook).mode & 0o100, 'the hook can be run');
    assert.equal(spawnSync('sh', ['-n', hook]).status, 0, 'the hook is valid shell');

    // Asking twice changes nothing.
    r = await cli(['hook', dir]);
    assert.match(r.out, /Updated a post-commit hook/);
    assert.equal(readFileSync(hook, 'utf8'), text);

    // A real commit runs it: the stand-in "cloverprint" on the PATH is asked to seal this repository.
    process.env.PATH = `${join(dir, 'bin')}:${before.PATH}`;
    process.env.CP_CALLS = calls;
    git('add', 'README.md'); git('commit', '-q', '-m', 'first');
    assert.ok(await wait(() => existsSync(calls) && /seal /.test(readFileSync(calls, 'utf8'))), 'the hook ran');
    const top = git('rev-parse', '--show-toplevel');
    assert.ok(await wait(() => /upgrade /.test(readFileSync(calls, 'utf8'))), 'earlier seals are completed too');
    assert.deepEqual(readFileSync(calls, 'utf8').trim().split('\n'), ['theirs', `seal ${top}`, `upgrade ${top}`]);
    assert.ok(await wait(() => !existsSync(join(dir, '.git', 'cloverprint.lock'))), 'the lock is given back');
    assert.ok(existsSync(join(dir, '.git', 'cloverprint.log')));

    // While a seal is running, a commit does not start a second one.
    mkdirSync(join(dir, '.git', 'cloverprint.lock'));
    writeFileSync(join(dir, 'README.md'), '# Moth Game 2\n');
    git('commit', '-q', '-am', 'second');
    await new Promise((res) => setTimeout(res, 400));
    assert.equal(readFileSync(calls, 'utf8').match(/^seal /gm).length, 1);
    rmSync(join(dir, '.git', 'cloverprint.lock'), { recursive: true });

    // Taking it out leaves the other hook as it was.
    r = await cli(['hook', dir, '--remove']);
    assert.match(r.out, /Removed the Cloverprint hook/);
    assert.equal(readFileSync(hook, 'utf8'), '#!/bin/sh\necho theirs >> "$CP_CALLS"\n');
    assert.match((await cli(['hook', dir, '--remove'])).out, /There is no Cloverprint hook/);

    // Alone in the file, it takes the file with it.
    rmSync(hook);
    await cli(['hook', dir]);
    text = readFileSync(hook, 'utf8');
    assert.ok(text.startsWith('#!/bin/sh\n\n# >>> cloverprint'));
    assert.equal(spawnSync('sh', ['-n', hook]).status, 0);
    await cli(['hook', dir, '--remove']);
    assert.ok(!existsSync(hook));
  } finally {
    process.env.PATH = before.PATH;
    if (before.CP_CALLS === undefined) delete process.env.CP_CALLS; else process.env.CP_CALLS = before.CP_CALLS;
    rmSync(dir, { recursive: true, force: true }); rmSync(calls, { force: true });
  }
});

test('hook: the hook written here runs this very program', { skip: !has('git') || !hasSh }, async () => {
  const dir = tmp({ 'README.md': '# Moth Game\n', 'main.js': '1\n' });
  const git = gitIn(dir);
  const lock = join(dir, '.git', 'cloverprint.lock'), log = join(dir, '.git', 'cloverprint.log');
  try {
    git('init', '-q', '-b', 'main'); git('add', '.'); git('commit', '-q', '-m', 'first');
    // Sealed and confirmed already (with the stand-in servers), so the hook's own run needs no network.
    assert.equal((await cli(['seal', dir])).code, 0);
    assert.match((await cli(['upgrade', dir], bitcoinWorld())).out, /1 stamp is now anchored in Bitcoin/);
    await cli(['hook', dir]);
    const text = readFileSync(join(dir, '.git', 'hooks', 'post-commit'), 'utf8');
    assert.ok(text.includes(`'${process.execPath}'`) && /cli\/cloverprint\.mjs' "\$@"/.test(text), text);
    git('add', '.'); git('commit', '-q', '-m', 'proofs');
    for (let i = 0; i < 300 && (!existsSync(log) || !/Bitcoin/.test(readFileSync(log, 'utf8')) || existsSync(lock)); i++) await new Promise((res) => setTimeout(res, 100));
    assert.ok(!existsSync(lock), 'the lock is given back');
    assert.match(readFileSync(log, 'utf8'), /Nothing new to seal\.\n[\s\S]*Nothing is waiting for Bitcoin\./);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('hook: not a repository, and hooks kept elsewhere', { skip: !has('git') }, async () => {
  const dir = tmp({ 'README.md': 'x' });
  try {
    let r = await cli(['hook', dir]);
    assert.equal(r.code, 1);
    assert.match(r.err, /is not a git repository/);
    const git = gitIn(dir);
    git('init', '-q', '-b', 'main');
    git('config', 'core.hooksPath', '.husky');
    r = await cli(['hook', dir]);
    assert.equal(r.code, 1);
    assert.match(r.out, /keeps its hooks in "\.husky"/);
    assert.match(r.out, /# >>> cloverprint: seal each commit/);
    assert.ok(!existsSync(join(dir, '.git', 'hooks', 'post-commit')));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
