// The vault: a plain folder on the maker's disk.
//
// Two layouts:
// - a collection: each subfolder is one work (an artwork, a song, a story);
// - a single work: the folder itself is the work (a game project, a code
//   repository, a website). Its name is SELF.
//
// And two ways to seal a work:
// - 'stages':   each file is a stage with its own stamp (drawings, drafts);
// - 'snapshot': the whole folder gets one stamp per seal (projects with
//   thousands of files). See lib/snapshot.js.
//
// Works on the File System Access API's directory handles (or anything with
// the same shape: the tests' in-memory folder, lib/nodefs.js for the CLI).
//
// Rules:
// - Cloverprint writes into <work>/cloverprint/ on its own, nowhere else.
// - It changes the maker's files only when asked (rename, move, trash...).
// - Proofs follow the fingerprint, not the filename.

import { sha256, sha256Blob, toHex, fromHex } from './sha256.js';
import * as ots from './ots.js';
import {
  listTree, readGit, looksLikeProject, buildManifest, parseManifest, treeOf, manifestPath, SNAPSHOT_DIR,
} from './snapshot.js';

export const APP_DIR = 'cloverprint';
export const TRASH_DIR = '.trash';
export const INBOX_DIR = '_Inbox';
export const SELF = '.';
const TRAIL_FILE = 'trail.json';
const INDEX_FILE = 'index.json';
const VAULT_FILE = 'vault.json';
const utf8 = new TextEncoder();
const NOT_ART = new Set(['notes.md', 'desktop.ini', 'thumbs.db', '.ds_store']);

export class VaultError extends Error {}

// ---------- names and paths ----------

const BAD_NAME = /[\\/:*?"<>|\u0000-\u001f]/;
export function checkName(name) {
  const n = (name || '').trim();
  if (!n) throw new VaultError('The name is empty.');
  if (BAD_NAME.test(n)) throw new VaultError('Names can\'t contain \\ / : * ? " < > |');
  if (n.startsWith('.')) throw new VaultError('Names can\'t start with a dot.');
  if (n.toLowerCase() === APP_DIR) throw new VaultError(`"${APP_DIR}" is reserved for proofs.`);
  if (n.length > 200) throw new VaultError('That name is too long.');
  return n;
}

const isHidden = (name) => name.startsWith('.') || NOT_ART.has(name.toLowerCase());

async function exists(dir, name) {
  for await (const [n] of dir.entries()) if (n === name) return true;
  return false;
}

// "sketch.png" -> "sketch (2).png" until it's free.
export async function freeName(dir, name) {
  if (!(await exists(dir, name))) return name;
  const dot = name.lastIndexOf('.');
  const base = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : '';
  for (let i = 2; ; i++) {
    const n = `${base} (${i})${ext}`;
    if (!(await exists(dir, n))) return n;
  }
}

// Resolve "refs/a.png" inside dir to { parent, base }.
async function resolve(dir, path, create = false) {
  const parts = path.split('/');
  const base = parts.pop();
  let d = dir;
  for (const p of parts) d = await d.getDirectoryHandle(p, { create });
  return { parent: d, base };
}

// ---------- low-level file moves ----------

async function writeFile(dir, name, data) {
  const fh = await dir.getFileHandle(name, { create: true });
  const w = await fh.createWritable();
  try {
    if (data instanceof Blob && typeof w.getWriter === 'function') await data.stream().pipeTo(w);
    else { await w.write(data); await w.close(); }
  } catch (e) {
    try { await w.abort(); } catch { /* already closed */ }
    throw e;
  }
}

async function readJson(dir, name) {
  try {
    const fh = await dir.getFileHandle(name);
    return JSON.parse(await (await fh.getFile()).text());
  } catch (e) {
    if (e.name === 'NotFoundError' || e.name === 'TypeMismatchError') return null;
    throw e;
  }
}

async function copyEntry(srcDir, name, dstDir, newName) {
  let fh = null;
  try { fh = await srcDir.getFileHandle(name); } catch { /* it's a folder */ }
  if (fh) {
    await writeFile(dstDir, newName, await fh.getFile());
    return;
  }
  const src = await srcDir.getDirectoryHandle(name);
  const dst = await dstDir.getDirectoryHandle(newName, { create: true });
  for await (const [n] of src.entries()) await copyEntry(src, n, dst, n);
}

// Move a file or folder. Uses the browser's native move when it works, and
// copy-then-delete when it doesn't. Never overwrites: callers pick a free name.
export async function moveEntry(srcDir, name, dstDir, newName = name) {
  if (await exists(dstDir, newName) && !(srcDir === dstDir && name === newName)) {
    throw new VaultError(`"${newName}" already exists there.`);
  }
  let handle;
  try { handle = await srcDir.getFileHandle(name); } catch { handle = await srcDir.getDirectoryHandle(name); }
  if (typeof handle.move === 'function') {
    try {
      if (srcDir === dstDir || (srcDir.isSameEntry && await srcDir.isSameEntry(dstDir))) await handle.move(newName);
      else await handle.move(dstDir, newName);
      return;
    } catch (e) {
      if (e instanceof VaultError) throw e;
      // Some setups refuse native moves; fall through to copying.
    }
  }
  await copyEntry(srcDir, name, dstDir, newName);
  await srcDir.removeEntry(name, { recursive: true });
}

// ---------- works ----------

// The folder of a work: a subfolder of the vault, or the vault itself.
export const workDir = (root, name) => (name === SELF ? root : root.getDirectoryHandle(name));
const titleOf = (root, name) => (name === SELF ? root.name : name);

// Stages that are single files (as opposed to whole-folder snapshots).
const isSnapshot = (s) => s.kind === 'snapshot';
const fileStages = (trail) => trail.stages.filter((s) => !isSnapshot(s));

// ---------- trails ----------

export function emptyTrail(artwork) {
  return { format: 'cloverprint-trail', version: 1, artwork, stages: [], events: [] };
}

async function loadTrail(artDir, artwork) {
  let app;
  try { app = await artDir.getDirectoryHandle(APP_DIR); } catch { return emptyTrail(artwork); }
  const t = await readJson(app, TRAIL_FILE);
  if (!t) return emptyTrail(artwork);
  if (t.format !== 'cloverprint-trail') throw new VaultError(`${artwork}: trail.json isn't a Cloverprint trail.`);
  t.stages ||= []; t.events ||= [];
  return t;
}

async function saveTrail(artDir, trail) {
  const app = await artDir.getDirectoryHandle(APP_DIR, { create: true });
  // createWritable() writes to a swap file and swaps it in on close, so a
  // crash can't leave half a trail.
  await writeFile(app, TRAIL_FILE, JSON.stringify(trail, null, 2) + '\n');
}

async function stampsDir(artDir, create = false) {
  const app = await artDir.getDirectoryHandle(APP_DIR, { create });
  return app.getDirectoryHandle('stamps', { create });
}

export async function readProof(artDir, sha) {
  const fh = await (await stampsDir(artDir)).getFileHandle(`${sha}.ots`);
  return new Uint8Array(await (await fh.getFile()).arrayBuffer());
}

// The file list of a snapshot, exactly as it was sealed.
export async function readManifest(artDir, sha) {
  const app = await artDir.getDirectoryHandle(APP_DIR);
  const fh = await (await app.getDirectoryHandle(SNAPSHOT_DIR)).getFileHandle(`${sha}.sha256`);
  return new Uint8Array(await (await fh.getFile()).arrayBuffer());
}

const now = () => new Date().toISOString();

// ---------- kept versions ----------

// A proof is only worth something next to the bytes it is for, and a file
// that is saved over again takes its earlier versions with it. When asked to
// (seal's `keep`), a copy of each sealed version stays in
// <work>/cloverprint/versions/, named by its fingerprint.
export const VERSIONS_DIR = 'versions';
const extOf = (name) => { const base = name.slice(name.lastIndexOf('/') + 1); const dot = base.lastIndexOf('.'); return dot > 0 ? base.slice(dot) : ''; };

async function versionsDir(artDir, create = false) {
  const app = await artDir.getDirectoryHandle(APP_DIR, { create });
  return app.getDirectoryHandle(VERSIONS_DIR, { create });
}

// Copy the bytes that were just fingerprinted. `file` is the very File that
// was read for the fingerprint: if the file on disk has changed since, the
// platform refuses to read it and nothing is kept (the next seal sees the
// change). Resolves to the copy's path inside cloverprint/.
async function keepVersion(artDir, sha, f, file) {
  const dir = await versionsDir(artDir, true);
  const name = sha + extOf(f.name);
  if (!(await exists(dir, name))) {
    try {
      if (typeof dir.cloneFile === 'function') await dir.cloneFile(f.handle, name, file);
      else await writeFile(dir, name, file);
      const copy = await (await dir.getFileHandle(name)).getFile();
      if (copy.size !== file.size) throw new VaultError('the copy came out a different size');
    } catch (e) {
      try { await dir.removeEntry(name); } catch { /* nothing was written */ }
      throw e;
    }
  }
  return `${VERSIONS_DIR}/${name}`;
}

// The kept copy of a stage, or null.
export async function readVersion(artDir, stage) {
  if (!stage.kept) return null;
  try {
    const fh = await (await versionsDir(artDir)).getFileHandle(stage.kept.slice(VERSIONS_DIR.length + 1));
    return await fh.getFile();
  } catch { return null; }
}

// ---------- scanning ----------

async function listFiles(dir, prefix = '') {
  const out = [];
  for await (const [name, h] of dir.entries()) {
    if (isHidden(name) || (!prefix && name === APP_DIR)) continue;
    if (h.kind === 'directory') out.push(...await listFiles(h, prefix + name + '/'));
    else {
      const f = await h.getFile();
      out.push({ name: prefix + name, handle: h, size: f.size, modified: f.lastModified });
    }
  }
  return out.sort((a, b) => a.modified - b.modified || a.name.localeCompare(b.name));
}

// After Cloverprint itself moved or copied a file, the bytes are identical but
// the copy may carry a new modified date. Re-sync so it doesn't read as edited.
async function resync(artDir, trail, names = null) {
  const files = new Map((await listFiles(artDir)).map((f) => [f.name, f]));
  for (const st of fileStages(trail)) {
    if (names && !names.includes(st.name)) continue;
    const f = files.get(st.name);
    if (f && f.size === st.size) st.modified = f.modified;
  }
}

// Latest stage recorded under each current name.
function latestByName(trail) {
  const m = new Map();
  for (const s of fileStages(trail)) m.set(s.name, s);
  return m;
}

// File status:
//   sealed   - matches its stage, confirmed on Bitcoin
//   pending  - matches its stage, waiting for Bitcoin
//   new      - never sealed
//   changed  - same name as a sealed stage, but different size or date
function classify(file, stage) {
  if (!stage) return 'new';
  if (stage.size !== file.size || stage.modified !== file.modified) return 'changed';
  return stage.state === 'confirmed' ? 'sealed' : 'pending';
}

async function entryNames(dir) {
  const names = [];
  for await (const [n] of dir.entries()) names.push(n);
  return names;
}

// How a work is sealed. Once chosen (or once it has stages) it stays put;
// before that, a folder that looks like a project gets snapshots.
async function modeOf(dir, trail) {
  if (trail.mode === 'snapshot' || trail.mode === 'stages') return trail.mode;
  if (trail.stages.length) return trail.stages.some(isSnapshot) ? 'snapshot' : 'stages';
  return looksLikeProject(await entryNames(dir)) ? 'snapshot' : 'stages';
}

// Two files saved in the same millisecond can read 1 ms apart in different
// programs (the browser and the command line round differently).
const sameTime = (a, b) => Math.abs(a - b) <= 1;

async function snapshotNames(dir) {
  const names = new Set();
  try {
    const d = await (await dir.getDirectoryHandle(APP_DIR)).getDirectoryHandle(SNAPSHOT_DIR);
    for await (const [n] of d.entries()) names.add(n);
  } catch { /* none yet */ }
  return names;
}

// A project, compared with its last snapshot.
//
// The last snapshot's own file list says what was sealed. index.json is only
// a memory of fingerprints (by size and date), so unchanged files aren't
// read again; without it every file counts as "touched" until the next seal
// reads it.
async function scanProject(dir, trail) {
  const { files, skipped } = await listTree(dir, { appDir: APP_DIR });
  const have = await snapshotNames(dir);
  const snapshots = trail.stages.filter(isSnapshot);
  const missing = snapshots.filter((s) => !have.has(`${s.sha256}.sha256`));
  const last = snapshots.filter((s) => !missing.includes(s)).at(-1) || null;
  const sealed = new Map();
  if (last) {
    const text = new TextDecoder().decode(await readManifest(dir, last.sha256));
    for (const e of parseManifest(text).entries) sealed.set(e.path, e.sha256);
  }
  let cache = {};
  try { cache = (await readJson(await dir.getDirectoryHandle(APP_DIR), INDEX_FILE))?.files || {}; } catch { /* no proofs yet */ }
  const added = [], changed = [], touched = [];
  for (const f of files) {
    const k = Object.hasOwn(cache, f.name) ? cache[f.name] : null;
    if (k && k[0] === f.size && sameTime(k[1], f.modified)) f.sha256 = k[2];
    const was = sealed.get(f.name);
    if (was === undefined) added.push(f.name);
    else if (!f.sha256) touched.push(f.name);
    else if (f.sha256 !== was) changed.push(f.name);
  }
  const present = new Set(files.map((f) => f.name));
  const removed = [...sealed.keys()].filter((p) => !present.has(p));
  const git = await readGit(dir);
  // A new commit of files that are already sealed is not news. It is usually
  // the commit that adds the proofs themselves, and asking for a snapshot of
  // it would never end: only different files call for a new seal.
  const newCommit = !!last && (git?.commit || null) !== (last.git?.commit || null);
  const differs = added.length + changed.length + touched.length + removed.length > 0;
  return {
    files, skipped, git, last, snapshots, missing, added, changed, touched, removed, newCommit,
    dirty: files.length > 0 && (!last || differs),
    bytes: files.reduce((n, f) => n + f.size, 0),
  };
}

export async function scanArtwork(root, name) {
  const dir = await workDir(root, name);
  const title = titleOf(root, name);
  const trail = await loadTrail(dir, title);
  const mode = await modeOf(dir, trail);
  const pendingStages = trail.stages.filter((s) => s.state !== 'confirmed').length;
  if (mode === 'snapshot') {
    const project = await scanProject(dir, trail);
    return {
      name, title, dir, trail, mode, project, files: [], missing: project.missing,
      counts: {
        new: project.dirty ? 1 : 0, pending: pendingStages,
        sealed: trail.stages.length - pendingStages, missing: project.missing.length,
      },
    };
  }
  const byName = latestByName(trail);
  const files = await listFiles(dir);
  for (const f of files) {
    f.stage = byName.get(f.name) || null;
    f.status = classify(f, f.stage);
    f.versions = fileStages(trail).filter((s) => s.name === f.name).length;
  }
  const present = new Set(files.map((f) => f.name));
  const missing = [...byName.values()].filter((s) => !present.has(s.name) && !s.trashed);
  const count = (st) => files.filter((f) => f.status === st).length;
  return {
    name, title, dir, trail, mode, project: null, files, missing,
    counts: {
      new: count('new') + count('changed'),
      pending: count('pending') + trail.stages.filter((s) => isSnapshot(s) && s.state !== 'confirmed').length,
      sealed: count('sealed'), missing: missing.length,
    },
  };
}

// ---------- layout: one work, or a collection of works ----------

async function hasTrail(dir) {
  try { return !!(await readJson(await dir.getDirectoryHandle(APP_DIR), TRAIL_FILE)); } catch { return false; }
}

// 'single' when the folder itself is the work, 'collection' when each
// subfolder is. The maker's own choice wins; then whatever is already
// sealed; then what the folder looks like.
export async function layoutOf(root) {
  let chosen = null;
  try { chosen = (await readJson(await root.getDirectoryHandle(APP_DIR), VAULT_FILE))?.layout; } catch { /* none */ }
  if (chosen === 'single' || chosen === 'collection') return chosen;
  if (await hasTrail(root)) return 'single';
  const names = [];
  for await (const [name, h] of root.entries()) {
    names.push(name);
    if (h.kind === 'directory' && !isHidden(name) && name !== APP_DIR && await hasTrail(h)) return 'collection';
  }
  return looksLikeProject(names) ? 'single' : 'collection';
}

export async function setLayout(root, layout) {
  if (layout !== 'single' && layout !== 'collection') throw new VaultError('Unknown layout.');
  const app = await root.getDirectoryHandle(APP_DIR, { create: true });
  await writeFile(app, VAULT_FILE, JSON.stringify({ format: 'cloverprint-vault', version: 1, layout }, null, 2) + '\n');
}

// Choose how a work is sealed from now on. Earlier stamps stay in its trail.
export async function setMode(root, name, mode) {
  if (mode !== 'snapshot' && mode !== 'stages') throw new VaultError('Unknown way of sealing.');
  const dir = await workDir(root, name);
  const trail = await loadTrail(dir, titleOf(root, name));
  trail.mode = mode;
  trail.events.push({ at: now(), type: 'mode', mode });
  await saveTrail(dir, trail);
}

export async function scanVault(root, { layout = null } = {}) {
  const how = layout || await layoutOf(root);
  if (how === 'single') return { artworks: [await scanArtwork(root, SELF)], loose: [], layout: 'single' };
  const artworks = [];
  const loose = [];
  for await (const [name, h] of root.entries()) {
    if (isHidden(name)) continue;
    if (h.kind === 'directory') {
      if (name === APP_DIR) continue;
      artworks.push(await scanArtwork(root, name));
    } else {
      const f = await h.getFile();
      loose.push({ name, handle: h, size: f.size, modified: f.lastModified });
    }
  }
  artworks.sort((a, b) => (a.name === INBOX_DIR ? -1 : b.name === INBOX_DIR ? 1 : a.name.localeCompare(b.name)));
  return { artworks, loose, layout: 'collection' };
}

// What is waiting to be sealed, for sealing on its own (the command line's
// `watch`, the app's auto-seal): a key that changes whenever any waiting file
// does, and when the newest of them was last saved. A file still being
// written keeps changing its size or date, so its key keeps changing.
export function pendingOf(scan) {
  const parts = [];
  let newest = 0;
  const add = (art, f) => { parts.push(`${art.name}/${f.name}|${f.size}|${f.modified}`); newest = Math.max(newest, f.modified); };
  for (const art of scan.artworks) {
    if (art.mode === 'snapshot') {
      if (!art.project.dirty) continue;
      const p = art.project;
      const moved = new Set([...p.added, ...p.changed, ...p.touched]);
      for (const f of p.files) if (!p.last || moved.has(f.name)) add(art, f);
      for (const name of p.removed) parts.push(`${art.name}/${name}|gone`);
    } else {
      for (const f of art.files) if (f.status === 'new' || f.status === 'changed') add(art, f);
    }
  }
  return { count: parts.length, key: parts.sort().join('\n'), newest };
}

// ---------- sealing ----------

// Git would rewrite line endings in the file lists and break their
// fingerprints, and the index is only this computer's memory of file dates.
async function writeRepoHints(artDir) {
  const app = await artDir.getDirectoryHandle(APP_DIR, { create: true });
  if (!(await exists(app, '.gitattributes'))) await writeFile(app, '.gitattributes', '* -text\n');
  if (!(await exists(app, '.gitignore'))) await writeFile(app, '.gitignore', `${INDEX_FILE}\n`);
}

async function writeIndex(artDir, files) {
  const app = await artDir.getDirectoryHandle(APP_DIR, { create: true });
  const map = {};
  for (const f of files) map[f.name] = [f.size, f.modified, f.sha256];
  await writeFile(app, INDEX_FILE, JSON.stringify({ format: 'cloverprint-index', version: 1, files: map }) + '\n');
}

// Seal everything new in the given works with ONE calendar request: each new
// or changed file of a 'stages' work, and one snapshot per changed project.
// onProgress({ phase, done, total, name }) is optional.
// keep: also keep a copy of each file sealed stage by stage (see "kept
// versions" above).
// Resolves to { sealed, files, snapshots, unchanged, calendars, kept,
// notKept, replaced }: notKept lists { work, name, error } for copies that
// could not be made, and replaced lists { work, name } for files whose
// earlier sealed version is now gone, because it was saved over and no copy
// of it was kept.
export async function seal(artworks, { onProgress = () => {}, submitOptions = {}, keep = false } = {}) {
  const jobs = [];     // single files
  const projects = []; // whole folders
  for (const art of artworks) {
    if (art.mode === 'snapshot') {
      if (art.project.dirty) projects.push({ art, todo: art.project.files.filter((f) => !f.sha256) });
    } else {
      for (const f of art.files) if (f.status === 'new' || f.status === 'changed') jobs.push({ art, f });
    }
  }
  const none = { sealed: 0, files: 0, snapshots: 0, unchanged: 0, calendars: [], kept: 0, notKept: [], replaced: [] };
  if (!jobs.length && !projects.length) return none;

  const totalBytes = jobs.reduce((n, j) => n + j.f.size, 0)
    + projects.reduce((n, p) => n + p.todo.reduce((m, f) => m + f.size, 0), 0);
  let doneBytes = 0;
  const fingerprint = async (f, file) => {
    file ||= await f.handle.getFile();
    const base = doneBytes;
    const digest = await sha256Blob(file, (d) => onProgress({ phase: 'hash', done: base + d, total: totalBytes, name: f.name }));
    doneBytes += file.size;
    return digest;
  };
  for (const j of jobs) {
    j.file = await j.f.handle.getFile();
    j.digest = await fingerprint(j.f, j.file);
    j.sha = toHex(j.digest);
  }
  for (const p of projects) {
    for (const f of p.todo) f.sha256 = toHex(await fingerprint(f));
    // Remember the fingerprints straight away: if the timestamp servers are
    // down, the next try doesn't have to read a big project again.
    await writeIndex(p.art.dir, p.art.project.files);
    await writeRepoHints(p.art.dir);
  }

  // Same bytes as a stage we already have (re-saved without changes, or a
  // copy): update the record, no new stamp needed.
  const fresh = [];
  let unchanged = 0;
  for (const j of jobs) {
    const known = fileStages(j.art.trail).find((s) => s.sha256 === j.sha);
    if (known) {
      if (known.name !== j.f.name) {
        j.art.trail.events.push({ at: now(), type: 'renamed', sha256: j.sha, from: known.name, to: j.f.name });
        known.name = j.f.name;
      }
      known.size = j.f.size; known.modified = j.f.modified;
      unchanged++;
    } else fresh.push(j);
  }
  // A project whose files are exactly those of its last snapshot needs no
  // new stamp either: only its index is brought up to date.
  for (const p of projects) {
    const { files, git, last } = p.art.project;
    const entries = files.map((f) => ({ path: f.name, sha256: f.sha256 }));
    const tree = treeOf(entries);
    if (last && last.tree === tree) {
      p.same = true;
      unchanged++;
      continue;
    }
    const bytes = files.reduce((n, f) => n + f.size, 0);
    p.manifest = utf8.encode(buildManifest({
      work: p.art.title, taken: now(), entries, bytes, git, previous: last?.sha256 || null,
    }));
    p.digest = sha256(p.manifest);
    p.sha = toHex(p.digest);
    p.record = { tree, files: entries.length, bytes, git: git || null };
    fresh.push(p);
  }

  let calendars = [], kept = 0;
  const notKept = [], replaced = [];
  if (fresh.length) {
    // Each stage commits to the stage before it in the same work, so the
    // order of the trail is inside the proofs themselves.
    const lastSha = new Map(artworks.map((a) => [a, a.trail.stages.at(-1)?.sha256 || null]));
    for (const j of fresh) {
      j.prev = lastSha.get(j.art);
      lastSha.set(j.art, j.sha);
      const nonce = crypto.getRandomValues(new Uint8Array(16));
      const extra = j.prev ? new Uint8Array([...nonce, ...fromHex(j.prev)]) : nonce;
      Object.assign(j, ots.fileTimestamp(j.digest, extra));
    }
    onProgress({ phase: 'stamp', done: 0, total: 1 });
    const top = ots.merkleJoin(fresh.map((j) => j.tip));
    const r = await ots.submit(top, submitOptions);
    calendars = r.ok;
    onProgress({ phase: 'write', done: 0, total: fresh.length });
    let i = 0;
    for (const j of fresh) {
      const proof = ots.serializeDetached(j.digest, j.root);
      await writeFile(await stampsDir(j.art.dir, true), `${j.sha}.ots`, proof);
      const stamp = {
        sealedAt: now(), proof: `stamps/${j.sha}.ots`, prev: j.prev,
        state: 'pending', calendars, bitcoin: null,
      };
      if (j.manifest) {
        const app = await j.art.dir.getDirectoryHandle(APP_DIR, { create: true });
        await writeFile(await app.getDirectoryHandle(SNAPSHOT_DIR, { create: true }), `${j.sha}.sha256`, j.manifest);
        j.art.trail.stages.push({
          sha256: j.sha, kind: 'snapshot', name: `${APP_DIR}/${manifestPath(j.sha)}`, ...j.record, ...stamp,
        });
        j.art.trail.mode = 'snapshot';
      } else {
        const before = fileStages(j.art.trail).filter((s) => s.name === j.f.name).at(-1);
        if (before && !before.kept) replaced.push({ work: j.art.title, name: j.f.name });
        const stage = { sha256: j.sha, name: j.f.name, size: j.f.size, modified: j.f.modified, ...stamp };
        if (keep) {
          try { stage.kept = await keepVersion(j.art.dir, j.sha, j.f, j.file); kept++; } catch (e) {
            notKept.push({ work: j.art.title, name: j.f.name, error: String(e.message || e) });
          }
        }
        j.art.trail.stages.push(stage);
      }
      onProgress({ phase: 'write', done: ++i, total: fresh.length });
    }
  }
  for (const art of new Set([...jobs, ...projects.filter((p) => !p.same)].map((j) => j.art))) await saveTrail(art.dir, art.trail);
  const snapshots = fresh.filter((j) => j.manifest).length;
  return { sealed: fresh.length, files: fresh.length - snapshots, snapshots, unchanged, calendars, kept, notKept, replaced };
}

// ---------- confirming ----------

// Ask calendars about pending stamps; check confirmed ones against Bitcoin.
// Resolves to { confirmed: n, stillPending: n, errors: [...] }.
export async function confirm(artworks, { otsOptions = {} } = {}) {
  let confirmed = 0, stillPending = 0;
  const errors = [];
  for (const art of artworks) {
    let dirty = false;
    for (const st of art.trail.stages) {
      if (st.state !== 'pending') continue;
      try {
        const bytes = await readProof(art.dir, st.sha256);
        const { timestamp } = ots.parseDetached(bytes);
        const up = await ots.upgrade(timestamp, otsOptions);
        if (up.changed) {
          await writeFile(await stampsDir(art.dir, true), `${st.sha256}.ots`, ots.serializeDetached(fromHex(st.sha256), timestamp));
        }
        if (ots.summarize(timestamp).bitcoin.length) {
          const checks = await ots.verifyBitcoin(timestamp, otsOptions);
          const good = checks.filter((c) => c.ok).sort((a, b) => a.time - b.time)[0];
          if (good) {
            st.state = 'confirmed';
            st.bitcoin = { height: good.height, time: good.time, blockHash: good.blockHash };
            confirmed++; dirty = true;
            continue;
          }
          errors.push({ name: st.name, error: checks.map((c) => c.error).filter(Boolean).join('; ') });
        }
        stillPending++;
      } catch (e) {
        errors.push({ name: st.name, error: String(e.message || e) });
      }
    }
    if (dirty) await saveTrail(art.dir, art.trail);
  }
  return { confirmed, stillPending, errors };
}

// ---------- file actions (only ever on her request) ----------

export async function createArtwork(root, name) {
  const n = checkName(name);
  if (await exists(root, n)) throw new VaultError(`A work called "${n}" already exists.`);
  await root.getDirectoryHandle(n, { create: true });
  return n;
}

// Copy dropped/picked files into an artwork. Resolves to the names used.
export async function importFiles(root, artwork, files) {
  const dir = await workDir(root, artwork);
  const names = [];
  for (const file of files) {
    const n = await freeName(dir, checkName(file.name));
    await writeFile(dir, n, file);
    names.push(n);
  }
  return names;
}

export async function renameFile(root, artwork, from, to) {
  const art = await scanArtwork(root, artwork);
  const { parent, base } = await resolve(art.dir, from);
  const newBase = checkName(to);
  if (newBase === base) return from;
  await moveEntry(parent, base, parent, newBase);
  const newPath = from.includes('/') ? from.slice(0, from.lastIndexOf('/') + 1) + newBase : newBase;
  let touched = false;
  for (const st of fileStages(art.trail)) {
    if (st.name === from) { st.name = newPath; touched = true; }
  }
  if (touched) {
    art.trail.events.push({ at: now(), type: 'renamed', from, to: newPath });
    await resync(art.dir, art.trail, [newPath]);
    await saveTrail(art.dir, art.trail);
  }
  return newPath;
}

// Move a file to another artwork. Its stages and proofs go with it.
export async function moveFile(root, fromArt, name, toArt) {
  if (fromArt === toArt) return name;
  const src = await scanArtwork(root, fromArt);
  const dst = await scanArtwork(root, toArt);
  const { parent, base } = await resolve(src.dir, name);
  const newName = await freeName(dst.dir, base);
  await moveEntry(parent, base, dst.dir, newName);
  const moving = fileStages(src.trail).filter((s) => s.name === name);
  if (moving.length) {
    const dstStamps = await stampsDir(dst.dir, true);
    for (const st of moving) {
      try {
        await moveEntry(await stampsDir(src.dir), `${st.sha256}.ots`, dstStamps);
      } catch (e) {
        if (!(e instanceof VaultError)) throw e; // already there (a copy): fine
        await (await stampsDir(src.dir)).removeEntry(`${st.sha256}.ots`);
      }
      if (st.kept) {
        const base = st.kept.slice(VERSIONS_DIR.length + 1);
        try {
          await moveEntry(await versionsDir(src.dir), base, await versionsDir(dst.dir, true));
        } catch (e) {
          if (!(e instanceof VaultError)) throw e; // the other work keeps the same bytes already
          await (await versionsDir(src.dir)).removeEntry(base);
        }
      }
      dst.trail.stages.push({ ...st, name: newName, movedFrom: fromArt });
    }
    src.trail.stages = src.trail.stages.filter((s) => isSnapshot(s) || s.name !== name);
    const at = now();
    src.trail.events.push({ at, type: 'moved-out', name, to: toArt, sha256: moving.map((s) => s.sha256) });
    dst.trail.events.push({ at, type: 'moved-in', name: newName, from: fromArt, sha256: moving.map((s) => s.sha256) });
    await resync(dst.dir, dst.trail, [newName]);
    await saveTrail(dst.dir, dst.trail);
    await saveTrail(src.dir, src.trail);
  }
  return newName;
}

export async function duplicateFile(root, artwork, name) {
  const dir = await workDir(root, artwork);
  const { parent, base } = await resolve(dir, name);
  const dot = base.lastIndexOf('.');
  const copyName = await freeName(parent, dot > 0 ? `${base.slice(0, dot)} copy${base.slice(dot)}` : `${base} copy`);
  await copyEntry(parent, base, parent, copyName);
  return copyName;
}

// Trash is kept per work. A folder that is itself the work has no name of
// its own inside the vault, so its trash goes under this one.
const SELF_TRASH = '_this folder';
const trashKey = (artwork) => (artwork === SELF ? SELF_TRASH : artwork);

async function trashDir(root, artwork) {
  const t = await root.getDirectoryHandle(TRASH_DIR, { create: true });
  return t.getDirectoryHandle(trashKey(artwork), { create: true });
}

// Trash keeps the proof: the stage stays in the trail, marked trashed.
export async function trashFile(root, artwork, name) {
  const art = await scanArtwork(root, artwork);
  const { parent, base } = await resolve(art.dir, name);
  const t = await trashDir(root, artwork);
  const trashedAs = await freeName(t, name.replaceAll('/', ' - '));
  await moveEntry(parent, base, t, trashedAs);
  let touched = false;
  for (const st of fileStages(art.trail)) if (st.name === name) { st.trashed = trashedAs; touched = true; }
  if (touched) {
    art.trail.events.push({ at: now(), type: 'trashed', name, as: trashedAs });
    await saveTrail(art.dir, art.trail);
  }
}

export async function listTrash(root) {
  let t;
  try { t = await root.getDirectoryHandle(TRASH_DIR); } catch { return []; }
  const out = [];
  for await (const [key, h] of t.entries()) {
    if (h.kind !== 'directory') continue;
    const artwork = key === SELF_TRASH ? SELF : key;
    for await (const [name, fh] of h.entries()) {
      out.push({ artwork, name, kind: fh.kind, handle: fh });
    }
  }
  return out;
}

export async function restoreFromTrash(root, artwork, trashedAs) {
  const t = await (await root.getDirectoryHandle(TRASH_DIR)).getDirectoryHandle(trashKey(artwork));
  let dir;
  try { dir = await workDir(root, artwork); } catch { dir = null; }
  if (!dir) {
    // The whole artwork was trashed, or its folder is gone: restore the folder.
    const restored = await freeName(root, trashedAs);
    await moveEntry(t, trashedAs, root, restored);
    const art = await scanArtwork(root, restored);
    if (art.trail.stages.length) {
      art.trail.events.push({ at: now(), type: 'restored', name: restored });
      await resync(art.dir, art.trail);
      await saveTrail(art.dir, art.trail);
    }
    return;
  }
  const art = await scanArtwork(root, artwork);
  const stage = art.trail.stages.find((s) => s.trashed === trashedAs);
  const wanted = stage ? stage.name.split('/').pop() : trashedAs;
  const name = await freeName(art.dir, wanted);
  await moveEntry(t, trashedAs, art.dir, name);
  let touched = false;
  for (const st of art.trail.stages) {
    if (st.trashed === trashedAs) { delete st.trashed; st.name = name; touched = true; }
  }
  if (touched) {
    art.trail.events.push({ at: now(), type: 'restored', name });
    await resync(art.dir, art.trail, [name]);
    await saveTrail(art.dir, art.trail);
  }
}

export async function deleteForever(root, artwork, trashedAs) {
  const t = await (await root.getDirectoryHandle(TRASH_DIR)).getDirectoryHandle(trashKey(artwork));
  await t.removeEntry(trashedAs, { recursive: true });
}

export async function renameArtwork(root, from, to) {
  if (from === SELF) throw new VaultError('Rename this folder on your computer: it is the work itself.');
  const n = checkName(to);
  if (n === from) return n;
  if (await exists(root, n)) throw new VaultError(`A work called "${n}" already exists.`);
  await moveEntry(root, from, root, n);
  const art = await scanArtwork(root, n);
  if (art.trail.stages.length || art.trail.events.length) {
    art.trail.events.push({ at: now(), type: 'artwork-renamed', from, to: n });
    art.trail.artwork = n;
    await resync(art.dir, art.trail);
    await saveTrail(art.dir, art.trail);
  }
  return n;
}

// The whole folder goes to trash, proofs included.
export async function trashArtwork(root, name) {
  if (name === SELF) throw new VaultError('This folder is the work itself, so it can\'t go into its own trash.');
  const t = await root.getDirectoryHandle(TRASH_DIR, { create: true });
  const holder = await t.getDirectoryHandle(name, { create: true });
  await moveEntry(root, name, holder, await freeName(holder, name));
}

// Move loose files from the vault root into an artwork.
export async function adoptLoose(root, name, artwork) {
  const dir = await workDir(root, artwork);
  const n = await freeName(dir, name);
  await moveEntry(root, name, dir, n);
  return n;
}

// ---------- notes ----------

export async function readNotes(root, artwork) {
  const dir = await workDir(root, artwork);
  try { return await (await (await dir.getFileHandle('notes.md')).getFile()).text(); } catch { return ''; }
}
export async function writeNotes(root, artwork, text) {
  await writeFile(await workDir(root, artwork), 'notes.md', text);
}

// ---------- app files (card, strip) ----------

export async function writeAppFile(artDir, name, data) {
  await writeFile(await artDir.getDirectoryHandle(APP_DIR, { create: true }), name, data);
}
