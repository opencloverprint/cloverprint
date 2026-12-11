// Cloverprint on the command line: the same vault, proofs and checks as the
// app, for people who live in a terminal and for scripts.
//
//   cloverprint seal [folder]      seal what's new
//   cloverprint watch [folder]     keep sealing what's new, until stopped
//   cloverprint hook [folder]      seal every git commit from now on
//   cloverprint status [folder]    what is sealed, waiting or new
//   cloverprint upgrade [folder]   ask whether waiting stamps reached Bitcoin
//   cloverprint verify [paths…]    check proofs, like Ask Carmen
//
// Zero dependencies. Nothing leaves the computer but fingerprints.

import { readFileSync } from 'node:fs';
import { promises as fs, openAsBlob } from 'node:fs';
import { basename, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as V from '../lib/vault.js';
import { checkFiles, overall } from '../lib/check.js';
import { openDir } from '../lib/nodefs.js';
import { isJunk } from '../lib/ignore.js';
import { kindOf } from '../lib/preview.js';

const HELP = `Cloverprint: proof of when your work existed.

Usage
  cloverprint seal [folder]       Seal what's new in a folder (default: this one)
  cloverprint watch [folder]      Keep watching a folder and seal what's new by itself
  cloverprint hook [folder]       Seal every commit of a git repository from now on
  cloverprint status [folder]     Show what is sealed, waiting or new
  cloverprint upgrade [folder]    Ask whether waiting stamps have reached Bitcoin
  cloverprint verify [paths...]   Check proofs: a sealed folder, or files with their .ots

A project folder (a git repository, a game, a site) is sealed as one work:
one fingerprint for all its files, plus the commit that is checked out.
Any other folder is a collection, where each subfolder is one work.

Options
  --single        Treat the folder as one work, whatever it looks like
  --collection    Treat each subfolder as its own work
  --keep          seal, watch: keep a copy of every sealed version of a file, so
                  a version you later save over can still be shown (uses disk space)
  --settle <s>    watch: seal once files were left alone this many seconds (30)
  --every <min>   watch: seal at most once in this many minutes (10)
  --remove        hook: take the hook out again
  --strict        verify: also fail if files differ from the latest snapshot
  --json          Print the result as JSON
  -h, --help      Show this help
  -v, --version   Show the version

Only fingerprints leave your computer. Proofs are written to a "cloverprint"
folder inside each work: keep it with the work (in a repository, commit it).
https://github.com/opencloverprint/cloverprint
`;

const short = (sha) => (sha || '').slice(0, 10);
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const utc = (v) => `${new Date(typeof v === 'number' && v < 1e11 ? v * 1000 : v).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
function size(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(0)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}

const VALUE_FLAGS = new Set(['--every', '--settle']);
function parseArgs(argv) {
  const flags = new Set();
  const values = {};
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-h') flags.add('--help');
    else if (a === '-v') flags.add('--version');
    else if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      const name = eq > 0 ? a.slice(0, eq) : a;
      flags.add(name);
      if (VALUE_FLAGS.has(name)) values[name] = eq > 0 ? a.slice(eq + 1) : argv[++i];
    } else rest.push(a);
  }
  return { flags, values, command: rest[0] || null, paths: rest.slice(1) };
}

const KNOWN_FLAGS = new Set(['--help', '--version', '--single', '--collection', '--strict', '--json', '--keep', '--every', '--settle', '--remove']);

// A number given with an option, or its default.
function amount(values, name, fallback) {
  if (!(name in values)) return fallback;
  const n = Number(values[name]);
  if (values[name] === undefined || values[name] === '' || !Number.isFinite(n) || n < 0) throw new Error(`${name} needs a number, like ${name} ${fallback}`);
  return n;
}

function gitLine(git) {
  if (!git?.commit) return '';
  const branch = git.ref ? ` on ${git.ref.replace(/^refs\/heads\//, '')}` : '';
  return `git commit ${short(git.commit)}${branch}`;
}

// One line saying what a work is and what state it is in.
function describe(art) {
  if (art.mode === 'snapshot') {
    const p = art.project;
    const bits = [`${plural(p.files.length, 'file', 'files')} (${size(p.bytes)})`, gitLine(p.git)].filter(Boolean);
    return `${art.title}: one project, ${bits.join(', ')}`;
  }
  return `${art.title}: ${plural(art.files.length, 'file', 'files')}, sealed one by one`;
}

function changes(p) {
  if (!p.last) return 'never sealed';
  const bits = [
    p.added.length && `${p.added.length} new`,
    (p.changed.length + p.touched.length) && `${p.changed.length + p.touched.length} changed or re-saved`,
    p.removed.length && `${p.removed.length} removed`,
  ].filter(Boolean);
  if (bits.length) return `${bits.join(', ')} since the last snapshot`;
  // Same files, later commit: usually the commit that added the proofs.
  return p.newCommit && p.last.git ? `matches the last snapshot (taken at commit ${short(p.last.git.commit)})` : 'matches the last snapshot';
}

function state(art) {
  const c = art.counts;
  if (art.mode === 'snapshot') {
    const n = art.project.snapshots.length;
    const sealed = n ? `${plural(n, 'snapshot', 'snapshots')}, ${c.pending ? `${c.pending} waiting for Bitcoin` : 'all anchored in Bitcoin'}` : '';
    return [changes(art.project), sealed].filter(Boolean).join('; ');
  }
  return [
    c.new && `${c.new} not sealed`, c.pending && `${c.pending} waiting for Bitcoin`,
    c.sealed && `${c.sealed} anchored in Bitcoin`, c.missing && `${c.missing} sealed but missing`,
  ].filter(Boolean).join(', ') || 'empty';
}

async function open(path, flags) {
  const root = await openDir(path || '.');
  const layout = flags.has('--single') ? 'single' : flags.has('--collection') ? 'collection' : null;
  return { root, scan: await V.scanVault(root, { layout }) };
}

// What sealing has to say about kept copies and versions that were lost.
function keepNotes(r, keep, io) {
  for (const x of r.notKept) io.err(`Could not keep a copy of ${x.work}/${x.name}: ${x.error}`);
  if (!r.replaced.length) return;
  const names = r.replaced.slice(0, 3).map((x) => `${x.work}/${x.name}`).join(', ') + (r.replaced.length > 3 ? ` and ${r.replaced.length - 3} more` : '');
  io.out(`Note: ${plural(r.replaced.length, 'file was', 'files were')} saved over since the seal before (${names}). The earlier version is gone, so its proof can no longer be shown next to a file.`
    + (keep ? ' From now on a copy of each sealed version is kept.' : ' To keep a copy of every sealed version, add --keep.'));
}

async function cmdSeal({ paths, flags }, io) {
  const { scan } = await open(paths[0], flags);
  const todo = scan.artworks.filter((a) => a.counts.new);
  for (const art of scan.artworks) io.out(`${describe(art)}\n  ${state(art)}`);
  if (scan.loose.length) io.out(`${plural(scan.loose.length, 'file sits', 'files sit')} outside any work folder and won't be sealed. Move them into a subfolder, or use --single.`);
  if (!todo.length) {
    io.out('Nothing new to seal.');
    return { code: 0, result: { sealed: 0, unchanged: 0 } };
  }
  let lastPct = -1;
  const keep = flags.has('--keep');
  const r = await V.seal(todo, {
    submitOptions: io.otsOptions, keep,
    onProgress: (p) => {
      if (p.phase !== 'hash' || !io.progress || !p.total) return;
      const pct = Math.floor((p.done / p.total) * 20) * 5;
      if (pct !== lastPct) { lastPct = pct; io.progress(`  fingerprinting… ${pct}%`); }
    },
  });
  if (io.progress) io.progress('');
  if (r.sealed) {
    const what = [r.snapshots && plural(r.snapshots, 'snapshot', 'snapshots'), r.files && plural(r.files, 'file', 'files')].filter(Boolean).join(' and ');
    io.out(`Sealed ${what} with ${plural(r.calendars.length, 'timestamp server', 'timestamp servers')}.`);
    io.out('Proofs are in the "cloverprint" folder of each work. Keep it with the work; in a git repository, commit it.');
    if (r.kept) io.out(`Kept a copy of ${plural(r.kept, 'sealed version', 'sealed versions')} in cloverprint/versions.`);
    io.out('Bitcoin confirmation usually takes a few hours. Run "cloverprint upgrade" after that.');
  } else {
    io.out('Checked: nothing has changed since the last seal, so no new stamp was made.');
  }
  keepNotes(r, keep, io);
  return { code: 0, result: r };
}

// ---------- watch: sealing on its own ----------

const UPGRADE_EVERY = 30 * 60 * 1000;
const RETRY_AFTER = 60 * 1000;
const RESTLESS_AFTER = 10 * 60 * 1000;

// Which waiting file is different from the last look (see V.pendingOf).
function changedSince(was, is) {
  const old = new Set((was || '').split('\n'));
  const line = is.split('\n').find((l) => !old.has(l));
  return line ? line.replace(/\|(\d+\|[\d.]+|gone)$/, '') : null;
}

// What a round is about to seal, by name.
function namesOf(todo) {
  const names = todo.flatMap((a) => (a.mode === 'snapshot'
    ? [`a snapshot of ${a.title}`]
    : a.files.filter((f) => f.status === 'new' || f.status === 'changed').map((f) => `${a.title}/${f.name}`)));
  return names.slice(0, 4).join(', ') + (names.length > 4 ? ` and ${names.length - 4} more` : '');
}

// Look at the folder again and again. Work is sealed once it has stopped
// changing: the same files, sizes and dates on two looks in a row, the newest
// of them `settle` old. That keeps half-written files out, and a burst of
// saves is one seal. `every` spaces the seals, to go easy on the free
// timestamp servers. Waiting stamps are asked about every half hour.
async function cmdWatch({ paths, flags, values }, io) {
  if (flags.has('--json')) throw new Error('watch prints as it goes, so --json is not available for it');
  const settle = amount(values, '--settle', 30) * 1000;
  const every = amount(values, '--every', 10) * 60 * 1000;
  const keep = flags.has('--keep');
  const layout = flags.has('--single') ? 'single' : flags.has('--collection') ? 'collection' : null;
  const root = await openDir(paths[0] || '.');
  const w = io.watch;
  const clock = () => new Date(w.now()).toTimeString().slice(0, 5);
  io.out(`Watching ${root.path}. New and changed work is sealed once it has been left alone for ${settle / 1000} seconds, at most once every ${every / 60000} minutes. Stop with Ctrl+C.`);
  if (keep) io.out('A copy of every sealed version is kept in each work\'s cloverprint/versions folder.');
  let before = null, lastSeal = -Infinity, lastUpgrade = -Infinity;
  let failing = null; // the trouble last told about, until the network has worked again
  let restless = null; // since when something has kept changing without a pause
  const total = { sealed: 0, confirmed: 0, rounds: 0 };
  while (!w.stopped()) {
    const started = w.now();
    total.rounds++;
    try {
      const scan = await V.scanVault(root, { layout });
      const pending = V.pendingOf(scan);
      const quiet = pending.count && before?.key === pending.key && w.now() - pending.newest >= settle;
      // A file that never stops changing (a log, a database) would hold
      // everything back without a word: say so, once.
      if (!pending.count || quiet) restless = null;
      else if (!restless) restless = { since: w.now(), told: false };
      else if (!restless.told && w.now() - restless.since >= Math.max(RESTLESS_AFTER, 4 * settle)) {
        restless.told = true;
        const name = changedSince(before?.key, pending.key);
        io.out(`${clock()} Still waiting to seal: ${name ? `"${name}" keeps` : 'the files keep'} changing. A seal is made once nothing has changed for ${settle / 1000} seconds.`);
      }
      before = pending;
      if (quiet && w.now() - lastSeal >= every) {
        const todo = scan.artworks.filter((a) => a.counts.new);
        const names = namesOf(todo);
        const r = await V.seal(todo, { submitOptions: io.otsOptions, keep });
        lastSeal = w.now();
        before = null;
        if (failing) io.out(`${clock()} Working again.`);
        failing = null;
        if (r.sealed) {
          total.sealed += r.sealed;
          io.out(`${clock()} Sealed ${names}.`);
          keepNotes(r, keep, io);
        }
      }
      const waiting = scan.artworks.filter((a) => a.counts.pending);
      if (waiting.length && w.now() - lastUpgrade >= UPGRADE_EVERY) {
        lastUpgrade = w.now();
        const r = await V.confirm(waiting, { otsOptions: io.otsOptions });
        if (r.confirmed) {
          total.confirmed += r.confirmed;
          io.out(`${clock()} ${plural(r.confirmed, 'stamp is', 'stamps are')} now anchored in Bitcoin.`);
        }
      }
    } catch (e) {
      // The network going away, a file vanishing mid-read: say it once, try again.
      const what = String(e.message || e);
      if (failing !== what) io.err(`${clock()} ${what}. Nothing is lost: trying again every minute.`);
      failing = what;
      lastSeal = w.now() - every + RETRY_AFTER;
    }
    // Look often enough to notice, seldom enough that a huge folder isn't read all day.
    const took = w.now() - started;
    if (!w.stopped()) await w.sleep(Math.max(2000, Math.min(15000, settle / 2), took * 10));
  }
  io.out(`Stopped watching. Sealed ${plural(total.sealed, 'stamp', 'stamps')}; ${total.confirmed} reached Bitcoin meanwhile.`);
  if (before?.count) io.out(`Not sealed yet: ${plural(before.count, 'file', 'files')} changed since the last seal. Run "cloverprint seal" to seal ${before.count === 1 ? 'it' : 'them'} now.`);
  return { code: 0, result: total };
}

// ---------- hook: sealing every commit ----------

const HOOK_START = '# >>> cloverprint: seal each commit';
const HOOK_END = '# <<< cloverprint';
const sh = (s) => `'${String(s).replaceAll("'", "'\\''")}'`;

// The repository's own .git folder (a worktree or submodule keeps a file
// there that says where the real one is).
async function gitDirOf(top) {
  const dot = join(top, '.git');
  let st;
  try { st = await fs.stat(dot); } catch { throw new Error(`${top} is not a git repository (no .git there). Give the top folder of one.`); }
  if (st.isDirectory()) return dot;
  const m = /^gitdir:\s*(.+)$/m.exec(await fs.readFile(dot, 'utf8'));
  if (!m) throw new Error(`${dot} is not something git made`);
  return isAbsolute(m[1].trim()) ? m[1].trim() : resolve(top, m[1].trim());
}

function hookBlock() {
  const cli = fileURLToPath(new URL('./cloverprint.mjs', import.meta.url));
  return [
    HOOK_START,
    '# Added by "cloverprint hook". Take it out with "cloverprint hook --remove".',
    '# Runs in the background so a commit never waits for the network. One at a',
    '# time: while a seal is running, later commits leave it to the next one.',
    '(',
    '  top=$(git rev-parse --show-toplevel) && dir=$(git rev-parse --absolute-git-dir) || exit 0',
    '  lock="$dir/cloverprint.lock"',
    '  find "$lock" -maxdepth 0 -mmin +15 -exec rmdir {} \\; 2>/dev/null',
    '  mkdir "$lock" 2>/dev/null || exit 0',
    '  run() {',
    '    if command -v cloverprint >/dev/null 2>&1; then cloverprint "$@"',
    `    elif [ -f ${sh(cli)} ]; then ${sh(process.execPath)} ${sh(cli)} "$@"`,
    `    else echo ${sh(`Cloverprint is no longer at ${cli}. Run "cloverprint hook" again in this repository.`)}; return 1; fi`,
    '  }',
    '  run seal "$top" && run upgrade "$top" # upgrade: earlier seals that have reached Bitcoin since',
    '  rmdir "$lock"',
    ') >> "$(git rev-parse --absolute-git-dir)/cloverprint.log" 2>&1 &',
    HOOK_END,
  ].join('\n');
}

async function cmdHook({ paths, flags }, io) {
  const top = resolve(paths[0] || '.');
  const git = await gitDirOf(top);
  const file = join(git, 'hooks', 'post-commit');
  let text = '';
  try { text = await fs.readFile(file, 'utf8'); } catch { /* no hook yet */ }
  const a = text.indexOf(HOOK_START), b = text.indexOf(HOOK_END);
  const had = a >= 0 && b > a;
  const rest = had ? (text.slice(0, a) + text.slice(b + HOOK_END.length)).replace(/\n{3,}/g, '\n\n') : text;
  const onlyShebang = !rest.replace(/^#!.*$/m, '').trim();
  if (flags.has('--remove')) {
    if (!had) { io.out('There is no Cloverprint hook in this repository.'); return { code: 0, result: { hook: null } }; }
    if (onlyShebang) await fs.rm(file); else await fs.writeFile(file, rest.trimEnd() + '\n');
    io.out('Removed the Cloverprint hook. Commits are no longer sealed by themselves.');
    return { code: 0, result: { hook: null } };
  }
  // A repository can keep its hooks elsewhere (husky and friends): git then
  // never looks in .git/hooks, and a hook written there would do nothing.
  let config = '';
  try { config = await fs.readFile(join(git, 'config'), 'utf8'); } catch { /* none */ }
  const elsewhere = /^\s*hooksPath\s*=\s*(.+)$/m.exec(config);
  if (elsewhere) {
    io.out(`This repository keeps its hooks in "${elsewhere[1].trim()}" (core.hooksPath), so git would not run a hook in .git/hooks.`);
    io.out('Add this to the post-commit hook there instead:\n');
    io.out(hookBlock());
    return { code: 1, result: { hook: null } };
  }
  await fs.mkdir(join(git, 'hooks'), { recursive: true });
  await fs.writeFile(file, `${onlyShebang ? '#!/bin/sh' : rest.trimEnd()}\n\n${hookBlock()}\n`);
  await fs.chmod(file, 0o755);
  io.out(`${had ? 'Updated' : 'Added'} a post-commit hook: from now on every commit here is sealed, in the background, and earlier seals are completed once Bitcoin has them.`);
  io.out('Proofs land in the "cloverprint" folder: commit them along with your next commit.');
  io.out(`If a seal fails (no network), the next commit tries again. What happened is in ${join(git, 'cloverprint.log')}.`);
  return { code: 0, result: { hook: file } };
}

async function cmdStatus({ paths, flags }, io) {
  const { root, scan } = await open(paths[0], flags);
  io.out(`${root.name}: ${scan.layout === 'single' ? 'one work' : plural(scan.artworks.length, 'work', 'works')}`);
  for (const art of scan.artworks) {
    io.out(`${describe(art)}\n  ${state(art)}`);
    if (art.mode === 'snapshot' && art.project.skipped.length) {
      const s = art.project.skipped;
      io.out(`  skipping ${s.slice(0, 6).join(', ')}${s.length > 6 ? ` and ${s.length - 6} more` : ''}`);
    }
  }
  const result = {
    layout: scan.layout,
    works: scan.artworks.map((a) => ({
      title: a.title, mode: a.mode, counts: a.counts,
      ...(a.project ? { files: a.project.files.length, bytes: a.project.bytes, git: a.project.git, skipped: a.project.skipped } : { files: a.files.length }),
    })),
  };
  return { code: 0, result };
}

async function cmdUpgrade({ paths, flags }, io) {
  const { scan } = await open(paths[0], flags);
  const waiting = scan.artworks.filter((a) => a.counts.pending);
  if (!waiting.length) {
    io.out('Nothing is waiting for Bitcoin.');
    return { code: 0, result: { confirmed: 0, stillPending: 0, errors: [] } };
  }
  const r = await V.confirm(waiting, { otsOptions: io.otsOptions });
  if (r.confirmed) io.out(`${plural(r.confirmed, 'stamp is', 'stamps are')} now anchored in Bitcoin.`);
  if (r.stillPending) io.out(`${plural(r.stillPending, 'stamp is', 'stamps are')} still waiting. This usually takes a few hours.`);
  for (const e of r.errors) io.err(`${e.name}: ${e.error}`);
  return { code: r.errors.length ? 1 : 0, result: r };
}

// Every file under a folder, opened only if the check needs it.
async function walk(dir, prefix, out) {
  for (const d of await fs.readdir(dir, { withFileTypes: true })) {
    if (isJunk(d.name)) continue;
    const p = join(dir, d.name);
    if (d.isDirectory()) await walk(p, `${prefix}${d.name}/`, out);
    else if (d.isFile()) {
      out.push({
        path: prefix + d.name,
        open: async () => new File([await openAsBlob(p)], d.name, { lastModified: Math.floor((await fs.stat(p)).mtimeMs) }),
      });
    }
  }
  return out;
}

function verdictLine(v) {
  if (v.ok) return `existed by ${utc(v.time)} (Bitcoin block ${v.height}, ${v.agreed} of ${v.asked} explorers agree)`;
  if (v.pending) return 'sealed, waiting for Bitcoin';
  return `does not check out${v.error ? `: ${v.error}` : v.code === 'no-attestation' ? ': no attestation Cloverprint can check' : ''}`;
}
const mark = (item) => (item.error || item.noProof ? '✗' : item.verdict.ok ? '✓' : item.verdict.pending ? '…' : '✗');

// A kept copy is named after the file it is an earlier version of.
function artName(item) {
  const a = item.art;
  if (!a.kept) return a.path;
  const work = a.path.replace(/cloverprint\/versions\/[^/]+$/i, '');
  return item.stage ? `${work}${item.stage.name} (an earlier version, kept)` : `${a.path} (a kept version)`;
}

async function cmdVerify({ paths, flags }, io) {
  const list = [];
  const named = new Set(); // files asked about by name: each one needs a proof
  for (const p of paths.length ? paths : ['.']) {
    const full = resolve(p);
    const st = await fs.stat(full);
    if (st.isDirectory()) await walk(full, `${basename(full)}/`, list);
    else {
      const entry = { path: basename(full), open: async () => new File([await openAsBlob(full)], basename(full), { lastModified: Math.floor(st.mtimeMs) }) };
      list.push(entry);
      named.add(entry);
    }
  }
  const r = await checkFiles(list, { otsOptions: io.otsOptions });
  let filesDiffer = false;
  for (const item of r.items) {
    const name = item.snapshot
      ? `snapshot of "${item.snapshot.manifest.work}" (${plural(item.files.total, 'file', 'files')})`
      : item.art ? artName(item) : item.proofName;
    if (item.error) { io.out(`✗ ${name}: not a readable proof (${item.error})`); continue; }
    if (item.noProof) {
      // In a folder, a file nobody sealed is just noise; a file asked about by name is an answer.
      item.asked = !!item.snapshot || named.has(item.art);
      if (item.asked) io.out(`✗ ${name}: no proof for this ${item.snapshot ? 'file list' : 'file'}`);
      if (item.asked && item.art && ['image', 'zipped'].includes(kindOf(item.art.path))) {
        io.out('    is it a resized or cropped copy of a sealed picture? Ask Carmen (in a browser) can look for the picture it was made from; the command line can\'t open images');
      }
      continue;
    }
    io.out(`${mark(item)} ${name}: ${verdictLine(item.verdict)}`);
    if (!item.art && !item.snapshot) io.out('    the file this proof is for wasn\'t found, so this only shows the proof is genuine');
    if (item.snapshot) {
      const f = item.files, m = item.snapshot.manifest;
      if (m.git?.commit) io.out(`    names git commit ${m.git.commit}`);
      if (f.matched === f.total) io.out(`    all ${f.total} files here match it, byte for byte`);
      else if (!f.matched && !f.changed.length) io.out('    its files weren\'t found here, so this only shows the list is genuine');
      else {
        io.out(`    ${f.matched} of ${f.total} files here match; ${f.changed.length} changed, ${f.missing.length} not found${item.snapshot.latest ? '' : ' (normal for an earlier snapshot)'}`);
        for (const p of [...f.changed.map((x) => `changed  ${x}`), ...f.missing.map((x) => `missing  ${x}`)].slice(0, 12)) io.out(`      ${p}`);
      }
      if (item.snapshot.latest && f.matched !== f.total) filesDiffer = true;
    }
  }
  for (const w of r.works) {
    const broken = (w.chain || []).filter((c) => c.link === false);
    if (broken.length) io.out(`✗ ${w.title}: ${plural(broken.length, 'stage does', 'stages do')} not link to the stage before, so the order of this trail is not proven`);
  }
  const verdict = overall(r);
  const noProofAsked = r.items.some((x) => x.asked);
  const summary = {
    good: 'Every proof checks out.',
    pending: 'Nothing is wrong, but some stamps are still waiting for Bitcoin. Check again in a few hours.',
    bad: 'Something does not check out.',
    none: 'No proofs were found here.',
  }[verdict];
  io.out(summary);
  io.out('A proof shows when these exact bytes existed. It does not show who made them: the trail of earlier stages is the evidence for that.');
  const strictFail = flags.has('--strict') && (filesDiffer || verdict === 'pending');
  const code = verdict === 'bad' || verdict === 'none' || noProofAsked || strictFail ? 1 : 0;
  const result = {
    verdict,
    items: r.items.map((x) => ({
      name: x.art?.path || x.snapshot?.path || x.proofName, sha256: x.sha || null,
      kind: x.snapshot ? 'snapshot' : 'file', verdict: x.verdict || null, error: x.error || null,
      noProof: !!x.noProof, files: x.files || null, git: x.snapshot?.manifest.git || null,
      ...(x.art?.kept ? { kept: true, versionOf: x.stage?.name || null } : {}),
    })),
  };
  return { code, result };
}

const COMMANDS = {
  seal: cmdSeal, watch: cmdWatch, hook: cmdHook, status: cmdStatus,
  upgrade: cmdUpgrade, confirm: cmdUpgrade, verify: cmdVerify, check: cmdVerify,
};

// The clock `watch` runs on. Ctrl+C (or a polite kill) lets the round in
// progress finish, so a proof is never left half-written.
function realWatch() {
  let stop = false, wake = null;
  const end = () => { stop = true; wake?.(); };
  process.once('SIGINT', end);
  process.once('SIGTERM', end);
  return {
    now: () => Date.now(),
    stopped: () => stop,
    sleep: (ms) => new Promise((res) => { const timer = setTimeout(res, ms); wake = () => { clearTimeout(timer); res(); }; }),
  };
}

// Resolves to the exit code. io can swap the output and the network (tests).
export async function run(argv, io = {}) {
  const args = parseArgs(argv);
  const json = args.flags.has('--json');
  const lines = [];
  const real = {
    out: io.out || ((s) => console.log(s)),
    err: io.err || ((s) => console.error(s)),
    otsOptions: io.fetchImpl ? { fetchImpl: io.fetchImpl } : {},
    watch: io.watch || (args.command === 'watch' ? realWatch() : null),
    progress: !json && !io.out && process.stderr.isTTY ? (s) => process.stderr.write(`\r\x1b[K${s}`) : null,
  };
  const quiet = { ...real, out: (s) => lines.push(s), progress: null };
  if (args.flags.has('--version')) {
    real.out(JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version);
    return 0;
  }
  if (args.flags.has('--help') || !args.command) { real.out(HELP); return args.command || args.flags.has('--help') ? 0 : 2; }
  const unknown = [...args.flags].filter((f) => !KNOWN_FLAGS.has(f));
  const cmd = COMMANDS[args.command];
  if (!cmd || unknown.length) {
    real.err(unknown.length ? `Unknown option ${unknown[0]}.` : `Unknown command "${args.command}".`);
    real.err('Run "cloverprint --help" to see what it can do.');
    return 2;
  }
  try {
    const { code, result } = await cmd(args, json ? quiet : real);
    if (json) real.out(JSON.stringify({ ok: code === 0, ...result, messages: lines }, null, 2));
    return code;
  } catch (e) {
    const msg = e.name === 'NotFoundError' ? `${e.message}. Give the path of a folder.` : e.message || String(e);
    if (json) real.out(JSON.stringify({ ok: false, error: msg }, null, 2));
    else real.err(`Cloverprint: ${msg}`);
    return 1;
  }
}
