// Cloverprint on the command line: the same vault, proofs and checks as the
// app, for people who live in a terminal and for scripts.
//
//   cloverprint seal [folder]      seal what's new
//   cloverprint status [folder]    what is sealed, waiting or new
//   cloverprint upgrade [folder]   ask whether waiting stamps reached Bitcoin
//   cloverprint verify [paths…]    check proofs, like Ask Carmen
//
// Zero dependencies. Nothing leaves the computer but fingerprints.

import { readFileSync } from 'node:fs';
import { promises as fs, openAsBlob } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import * as V from '../lib/vault.js';
import { checkFiles, overall } from '../lib/check.js';
import { openDir } from '../lib/nodefs.js';
import { isJunk } from '../lib/ignore.js';

const HELP = `Cloverprint: proof of when your work existed.

Usage
  cloverprint seal [folder]       Seal what's new in a folder (default: this one)
  cloverprint status [folder]     Show what is sealed, waiting or new
  cloverprint upgrade [folder]    Ask whether waiting stamps have reached Bitcoin
  cloverprint verify [paths...]   Check proofs: a sealed folder, or files with their .ots

A project folder (a git repository, a game, a site) is sealed as one work:
one fingerprint for all its files, plus the commit that is checked out.
Any other folder is a collection, where each subfolder is one work.

Options
  --single        Treat the folder as one work, whatever it looks like
  --collection    Treat each subfolder as its own work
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

function parseArgs(argv) {
  const flags = new Set();
  const rest = [];
  for (const a of argv) {
    if (a === '-h') flags.add('--help');
    else if (a === '-v') flags.add('--version');
    else if (a.startsWith('--')) flags.add(a);
    else rest.push(a);
  }
  return { flags, command: rest[0] || null, paths: rest.slice(1) };
}

const KNOWN_FLAGS = new Set(['--help', '--version', '--single', '--collection', '--strict', '--json']);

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
  const r = await V.seal(todo, {
    submitOptions: io.otsOptions,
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
    io.out('Bitcoin confirmation usually takes a few hours. Run "cloverprint upgrade" after that.');
  } else {
    io.out('Checked: nothing has changed since the last seal, so no new stamp was made.');
  }
  return { code: 0, result: r };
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
      : item.art ? item.art.path : item.proofName;
    if (item.error) { io.out(`✗ ${name}: not a readable proof (${item.error})`); continue; }
    if (item.noProof) {
      // In a folder, a file nobody sealed is just noise; a file asked about by name is an answer.
      item.asked = !!item.snapshot || named.has(item.art);
      if (item.asked) io.out(`✗ ${name}: no proof for this ${item.snapshot ? 'file list' : 'file'}`);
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
    })),
  };
  return { code, result };
}

const COMMANDS = { seal: cmdSeal, status: cmdStatus, upgrade: cmdUpgrade, confirm: cmdUpgrade, verify: cmdVerify, check: cmdVerify };

// Resolves to the exit code. io can swap the output and the network (tests).
export async function run(argv, io = {}) {
  const args = parseArgs(argv);
  const json = args.flags.has('--json');
  const lines = [];
  const real = {
    out: io.out || ((s) => console.log(s)),
    err: io.err || ((s) => console.error(s)),
    otsOptions: io.fetchImpl ? { fetchImpl: io.fetchImpl } : {},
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
