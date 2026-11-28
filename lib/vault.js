// The vault: a plain folder on the artist's disk, one subfolder per artwork.
//
// Works on the File System Access API's directory handles (or anything with
// the same shape, which is how the tests run it in Node).
//
// Rules:
// - Cloverprint writes into <artwork>/cloverprint/ on its own, nowhere else.
// - It changes her files only when she asks (rename, move, trash...).
// - Proofs follow the fingerprint, not the filename.

import { sha256Blob, toHex, fromHex } from './sha256.js';
import * as ots from './ots.js';

export const APP_DIR = 'cloverprint';
export const TRASH_DIR = '.trash';
export const INBOX_DIR = '_Inbox';
const TRAIL_FILE = 'trail.json';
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
    if (data instanceof Blob) await data.stream().pipeTo(w);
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

const now = () => new Date().toISOString();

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
  for (const st of trail.stages) {
    if (names && !names.includes(st.name)) continue;
    const f = files.get(st.name);
    if (f && f.size === st.size) st.modified = f.modified;
  }
}

// Latest stage recorded under each current name.
function latestByName(trail) {
  const m = new Map();
  for (const s of trail.stages) m.set(s.name, s);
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

export async function scanArtwork(root, name) {
  const dir = await root.getDirectoryHandle(name);
  const trail = await loadTrail(dir, name);
  const byName = latestByName(trail);
  const files = await listFiles(dir);
  for (const f of files) {
    f.stage = byName.get(f.name) || null;
    f.status = classify(f, f.stage);
    f.versions = trail.stages.filter((s) => s.name === f.name).length;
  }
  const present = new Set(files.map((f) => f.name));
  const missing = [...byName.values()].filter((s) => !present.has(s.name) && !s.trashed);
  const count = (st) => files.filter((f) => f.status === st).length;
  return {
    name, dir, trail, files, missing,
    counts: {
      new: count('new') + count('changed'), pending: count('pending'),
      sealed: count('sealed'), missing: missing.length,
    },
  };
}

export async function scanVault(root) {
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
  return { artworks, loose };
}

// ---------- sealing ----------

// Seal every new or changed file in the given artworks with ONE calendar
// request. onProgress({ phase, done, total, name }) is optional.
// Resolves to { sealed: n, unchanged: n, calendars: [...] }.
export async function seal(artworks, { onProgress = () => {}, submitOptions = {} } = {}) {
  const jobs = [];
  for (const art of artworks) {
    for (const f of art.files) if (f.status === 'new' || f.status === 'changed') jobs.push({ art, f });
  }
  if (!jobs.length) return { sealed: 0, unchanged: 0, calendars: [] };

  const totalBytes = jobs.reduce((n, j) => n + j.f.size, 0);
  let doneBytes = 0;
  for (const j of jobs) {
    const file = await j.f.handle.getFile();
    const base = doneBytes;
    j.digest = await sha256Blob(file, (d) => onProgress({ phase: 'hash', done: base + d, total: totalBytes, name: j.f.name }));
    doneBytes += file.size;
    j.sha = toHex(j.digest);
  }

  // Same bytes as a stage we already have (re-saved without changes, or a
  // copy): update the record, no new stamp needed.
  const fresh = [];
  let unchanged = 0;
  for (const j of jobs) {
    const known = j.art.trail.stages.find((s) => s.sha256 === j.sha);
    if (known) {
      if (known.name !== j.f.name) {
        j.art.trail.events.push({ at: now(), type: 'renamed', sha256: j.sha, from: known.name, to: j.f.name });
        known.name = j.f.name;
      }
      known.size = j.f.size; known.modified = j.f.modified;
      unchanged++;
    } else fresh.push(j);
  }

  let calendars = [];
  if (fresh.length) {
    // Each stage commits to the stage before it in the same artwork, so the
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
      j.art.trail.stages.push({
        sha256: j.sha, name: j.f.name, size: j.f.size, modified: j.f.modified,
        sealedAt: now(), proof: `stamps/${j.sha}.ots`, prev: j.prev,
        state: 'pending', calendars, bitcoin: null,
      });
      onProgress({ phase: 'write', done: ++i, total: fresh.length });
    }
  }
  for (const art of new Set(jobs.map((j) => j.art))) await saveTrail(art.dir, art.trail);
  return { sealed: fresh.length, unchanged, calendars };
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
  if (await exists(root, n)) throw new VaultError(`An artwork called "${n}" already exists.`);
  await root.getDirectoryHandle(n, { create: true });
  return n;
}

// Copy dropped/picked files into an artwork. Resolves to the names used.
export async function importFiles(root, artwork, files) {
  const dir = await root.getDirectoryHandle(artwork);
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
  for (const st of art.trail.stages) {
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
  const moving = src.trail.stages.filter((s) => s.name === name);
  if (moving.length) {
    const dstStamps = await stampsDir(dst.dir, true);
    for (const st of moving) {
      try {
        await moveEntry(await stampsDir(src.dir), `${st.sha256}.ots`, dstStamps);
      } catch (e) {
        if (!(e instanceof VaultError)) throw e; // already there (a copy): fine
        await (await stampsDir(src.dir)).removeEntry(`${st.sha256}.ots`);
      }
      dst.trail.stages.push({ ...st, name: newName, movedFrom: fromArt });
    }
    src.trail.stages = src.trail.stages.filter((s) => s.name !== name);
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
  const dir = await root.getDirectoryHandle(artwork);
  const { parent, base } = await resolve(dir, name);
  const dot = base.lastIndexOf('.');
  const copyName = await freeName(parent, dot > 0 ? `${base.slice(0, dot)} copy${base.slice(dot)}` : `${base} copy`);
  await copyEntry(parent, base, parent, copyName);
  return copyName;
}

async function trashDir(root, artwork) {
  const t = await root.getDirectoryHandle(TRASH_DIR, { create: true });
  return t.getDirectoryHandle(artwork, { create: true });
}

// Trash keeps the proof: the stage stays in the trail, marked trashed.
export async function trashFile(root, artwork, name) {
  const art = await scanArtwork(root, artwork);
  const { parent, base } = await resolve(art.dir, name);
  const t = await trashDir(root, artwork);
  const trashedAs = await freeName(t, name.replaceAll('/', ' - '));
  await moveEntry(parent, base, t, trashedAs);
  let touched = false;
  for (const st of art.trail.stages) if (st.name === name) { st.trashed = trashedAs; touched = true; }
  if (touched) {
    art.trail.events.push({ at: now(), type: 'trashed', name, as: trashedAs });
    await saveTrail(art.dir, art.trail);
  }
}

export async function listTrash(root) {
  let t;
  try { t = await root.getDirectoryHandle(TRASH_DIR); } catch { return []; }
  const out = [];
  for await (const [artwork, h] of t.entries()) {
    if (h.kind !== 'directory') continue;
    for await (const [name, fh] of h.entries()) {
      out.push({ artwork, name, kind: fh.kind, handle: fh });
    }
  }
  return out;
}

export async function restoreFromTrash(root, artwork, trashedAs) {
  const t = await (await root.getDirectoryHandle(TRASH_DIR)).getDirectoryHandle(artwork);
  let dir;
  try { dir = await root.getDirectoryHandle(artwork); } catch { dir = null; }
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
  const t = await (await root.getDirectoryHandle(TRASH_DIR)).getDirectoryHandle(artwork);
  await t.removeEntry(trashedAs, { recursive: true });
}

export async function renameArtwork(root, from, to) {
  const n = checkName(to);
  if (n === from) return n;
  if (await exists(root, n)) throw new VaultError(`An artwork called "${n}" already exists.`);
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
  const t = await root.getDirectoryHandle(TRASH_DIR, { create: true });
  const holder = await t.getDirectoryHandle(name, { create: true });
  await moveEntry(root, name, holder, await freeName(holder, name));
}

// Move loose files from the vault root into an artwork.
export async function adoptLoose(root, name, artwork) {
  const dir = await root.getDirectoryHandle(artwork);
  const n = await freeName(dir, name);
  await moveEntry(root, name, dir, n);
  return n;
}

// ---------- notes ----------

export async function readNotes(root, artwork) {
  const dir = await root.getDirectoryHandle(artwork);
  try { return await (await (await dir.getFileHandle('notes.md')).getFile()).text(); } catch { return ''; }
}
export async function writeNotes(root, artwork, text) {
  await writeFile(await root.getDirectoryHandle(artwork), 'notes.md', text);
}

// ---------- app files (card, strip) ----------

export async function writeAppFile(artDir, name, data) {
  await writeFile(await artDir.getDirectoryHandle(APP_DIR, { create: true }), name, data);
}
