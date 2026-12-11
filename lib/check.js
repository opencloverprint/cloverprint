// Checking proofs: the one piece of logic behind Ask Carmen and
// `cloverprint verify`.
//
// Give it files (anything dropped or found in a folder) and it pairs each
// proof with the file it is for, checks the proofs against Bitcoin, compares
// snapshots with the files they list, and follows each trail's chain.
// Nothing is uploaded: files are fingerprinted here, and only calendar and
// block lookups go out.
//
// No user-interface text in here: results carry codes and numbers, and the
// page or the command line puts them into words.

import * as ots from './ots.js';
import { sha256, sha256Blob, toHex } from './sha256.js';
import { parseManifest, isManifestText, MANIFEST_EXT } from './snapshot.js';
import { isJunk } from './ignore.js';

const TRAIL_RE = /^(.*\/)?cloverprint\/trail\.json$/i;
const SNAPSHOT_RE = /^(.*\/)?cloverprint\/snapshots\/[^/]+$/i;
// Copies of earlier versions that Cloverprint kept when a file was sealed
// again under the same name (see keepVersions in lib/vault.js).
const VERSIONS_RE = /^cloverprint\/versions\/[^/]+$/i;
const MAX_LIST_BYTES = 64 * 1024 * 1024;

const baseName = (path) => path.slice(path.lastIndexOf('/') + 1);
const dirName = (path) => path.slice(0, path.lastIndexOf('/') + 1);
// An entry is { path, file } or, for sources that open files lazily,
// { path, open() }.
const fileOf = async (e) => e.file || (e.file = await e.open());

// list: [{ path, file }]. onProgress({ phase, i, n, name }) is optional:
// phases are 'read', 'hash' and 'verify'.
// Resolves to { items, works }:
//   items: one per proof, per snapshot, and per file that has neither.
//     { sha, art?, proofName?, snapshot?, files?, verdict?, noProof?, error? }
//   works: one per trail or snapshot folder found.
//     { root, title, trail, chain, unlisted }
export async function checkFiles(list, { onProgress = () => {}, otsOptions = {} } = {}) {
  onProgress({ phase: 'read' });
  const works = new Map(); // root -> work
  const work = (root) => {
    if (!works.has(root)) works.set(root, { root, title: '', trail: null, chain: null, snapshots: [], unlisted: 0 });
    return works.get(root);
  };
  const proofs = [], rest = [];

  // 1. Sort what we were given: trails, file lists, proofs, everything else.
  for (const e of list) {
    if (e.path.split('/').some(isJunk)) continue;
    const name = baseName(e.path).toLowerCase();
    let m;
    if (name.endsWith('.ots')) proofs.push(e);
    else if ((m = TRAIL_RE.exec(e.path))) {
      try {
        const j = JSON.parse(await (await fileOf(e)).text());
        if (j.format === 'cloverprint-trail' && Array.isArray(j.stages)) work(m[1] || '').trail = j;
      } catch { /* not a trail */ }
    } else if (name.endsWith(MANIFEST_EXT)) {
      const file = await fileOf(e);
      let snap = null;
      if (file.size <= MAX_LIST_BYTES) {
        const bytes = new Uint8Array(await file.arrayBuffer());
        try {
          const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
          if (isManifestText(text)) snap = { path: e.path, sha: toHex(sha256(bytes)), manifest: parseManifest(text) };
        } catch { /* some other .sha256 file */ }
      }
      if (snap) {
        m = SNAPSHOT_RE.exec(e.path);
        snap.root = m ? (m[1] || '') : dirName(e.path);
        work(snap.root).snapshots.push(snap);
      } else rest.push(e);
    } else rest.push(e);
  }
  const roots = [...works.keys()].sort((a, b) => b.length - a.length);
  const proofPaths = new Set(proofs.map((p) => p.path));

  // 2. Which files need a fingerprint. In a project only the files a snapshot
  // lists (or a stage names) are read: the rest was never sealed.
  const arts = [];
  for (const e of rest) {
    const root = roots.find((r) => e.path.startsWith(r));
    const w = root === undefined ? null : works.get(root);
    const rel = w ? e.path.slice(root.length) : e.path;
    e.kept = !!w && VERSIONS_RE.test(rel);
    if (w && /^cloverprint\//i.test(rel) && !e.kept) continue; // Cloverprint's own files
    const name = baseName(e.path).toLowerCase();
    e.rel = rel; e.work = w;
    if (e.kept) arts.push(e);
    else if (w && w.snapshots.length) {
      e.listed = w.snapshots.some((s) => (s.paths ||= new Set(s.manifest.entries.map((x) => x.path))).has(rel));
      const staged = (w.trail?.stages || []).some((s) => s.kind !== 'snapshot' && s.name === rel);
      if (e.listed || staged || proofPaths.has(e.path + '.ots')) arts.push(e);
      else w.unlisted++;
    } else if (!name.startsWith('.') && name !== 'notes.md') arts.push(e);
  }

  // 3. Fingerprint them.
  const byDigest = new Map();
  let i = 0;
  for (const a of arts) {
    onProgress({ phase: 'hash', i: ++i, n: arts.length, name: baseName(a.path) });
    a.file = await fileOf(a);
    a.sha = toHex(await sha256Blob(a.file));
    // The file itself comes before a kept copy of it.
    if (!byDigest.has(a.sha) || (byDigest.get(a.sha).kept && !a.kept)) byDigest.set(a.sha, a);
    if (a.work && !a.kept) (a.work.files ||= new Map()).set(a.rel, a);
  }

  // 4. Read the proofs; pair each with its file or its snapshot.
  const snapBySha = new Map();
  for (const w of works.values()) for (const s of w.snapshots) if (!snapBySha.has(s.sha)) snapBySha.set(s.sha, s);
  const items = [];
  const seen = new Set();
  const byProof = new Map();
  for (const p of proofs) {
    const item = { proofName: p.path };
    try {
      const parsed = ots.parseDetached(new Uint8Array(await (await fileOf(p)).arrayBuffer()));
      item.sha = toHex(parsed.fileDigest);
      // Two proofs for the same file (a download next to the vault's own
      // copy) are one proof: whatever either has learned counts.
      const twin = byProof.get(item.sha);
      if (twin) { twin.timestamp.merge(parsed.timestamp); continue; }
      byProof.set(item.sha, item);
      item.timestamp = parsed.timestamp;
      item.snapshot = snapBySha.get(item.sha) || null;
      item.art = item.snapshot ? null : byDigest.get(item.sha) || null;
      if (item.art || item.snapshot) seen.add(item.sha);
    } catch (e) {
      item.error = e.message || String(e);
    }
    items.push(item);
  }
  for (const s of snapBySha.values()) if (!seen.has(s.sha)) items.push({ snapshot: s, sha: s.sha, noProof: true });
  for (const a of arts) {
    if (seen.has(a.sha) || a.listed) continue;
    seen.add(a.sha);
    items.push({ art: a, sha: a.sha, noProof: true });
  }

  // 5. Snapshots: do the files here match the list?
  for (const item of items) {
    if (!item.snapshot) continue;
    const s = item.snapshot;
    const files = works.get(s.root)?.files || new Map();
    const r = { total: s.manifest.entries.length, matched: 0, changed: [], missing: [] };
    for (const e of s.manifest.entries) {
      const f = files.get(e.path);
      if (!f) r.missing.push(e.path);
      else if (f.sha === e.sha256) r.matched++;
      else r.changed.push(e.path);
    }
    item.files = r;
  }

  // 6. Check each proof against Bitcoin.
  i = 0;
  const withProof = items.filter((x) => x.timestamp);
  for (const item of withProof) {
    onProgress({ phase: 'verify', i: ++i, n: withProof.length });
    let s = ots.summarize(item.timestamp);
    if (!s.bitcoin.length && s.pending.length) {
      try {
        const up = await ots.upgrade(item.timestamp, otsOptions);
        if (up.changed) { item.upgraded = true; s = ots.summarize(item.timestamp); }
      } catch { /* offline: report as pending */ }
    }
    item.summary = s;
    if (s.bitcoin.length) {
      const checks = await ots.verifyBitcoin(item.timestamp, otsOptions);
      const good = checks.filter((c) => c.ok).sort((a, b) => a.time - b.time)[0];
      if (good) item.verdict = { ok: true, ...good };
      else item.verdict = { ok: false, code: 'unverified', error: checks.map((c) => c.error).filter(Boolean)[0] || null };
    } else if (s.pending.length) {
      item.verdict = { pending: true };
    } else {
      item.verdict = { ok: false, code: 'no-attestation', error: null };
    }
  }

  // 7. Trails: the order of the stages, and each one's link to the one before.
  const bySha = new Map(items.filter((x) => x.sha).map((x) => [x.sha, x]));
  const order = new Map();
  let n = 0;
  const sorted = [...works.values()].sort((a, b) => (a.root < b.root ? -1 : 1));
  for (const w of sorted) {
    const latest = w.snapshots.find((s) => s.sha === w.trail?.stages.filter((x) => x.kind === 'snapshot').at(-1)?.sha256)
      || w.snapshots.at(-1) || null;
    for (const s of w.snapshots) s.latest = s === latest;
    w.title = w.trail?.artwork || w.snapshots[0]?.manifest.work || w.root.replace(/\/$/, '');
    // Results are listed with a project's latest snapshot first: it is the one
    // the files in hand should match. Earlier snapshots follow, newest first,
    // then the stages of a file-by-file work in the order they were made.
    if (!w.trail) {
      const when = (s) => String(s.manifest.taken || '');
      const byDate = [...w.snapshots].sort((a, b) => (when(a) < when(b) ? 1 : when(a) > when(b) ? -1 : 0));
      for (const s of [latest, ...byDate.filter((x) => x !== latest)].filter(Boolean)) order.set(s.sha, n++);
      continue;
    }
    const snapStages = w.trail.stages.filter((st) => st.kind === 'snapshot').reverse();
    for (const st of [...snapStages, ...w.trail.stages.filter((x) => x.kind !== 'snapshot')]) order.set(st.sha256, n++);
    w.chain = w.trail.stages.map((st, idx) => {
      const item = bySha.get(st.sha256);
      if (item) item.stage = st;
      // A proof names the stage it follows: that is its first step. In an
      // honest trail it is the stage right before this one. Only a stage that
      // was moved in from another work (or whose neighbour was moved away)
      // names one that isn't in this trail at all. Anything else means the
      // trail was put in an order the proofs don't back.
      let link = null;
      if (idx > 0 && item?.timestamp) {
        const first = [...item.timestamp.ops.values()][0];
        const arg = first && first.op.tag === ots.OP.APPEND ? first.op.arg : null;
        const named = arg && arg.length === 48 ? toHex(arg.slice(16)) : null;
        if (!named || named !== st.prev) link = false;
        else if (named === w.trail.stages[idx - 1].sha256) link = true;
        else link = w.trail.stages.some((x) => x.sha256 === named) ? false : 'elsewhere';
      }
      return { stage: st, item, link };
    });
  }
  const key = (x) => (order.has(x.sha) ? order.get(x.sha) : 1e9);
  const label = (x) => String(x.art?.path || x.snapshot?.path || x.proofName);
  items.sort((a, b) => key(a) - key(b) || (label(a) < label(b) ? -1 : label(a) > label(b) ? 1 : 0));
  return { items, works: sorted };
}

// For the look-alike check (lib/lookalike.js): the files nothing vouches for,
// and the files a proof or a snapshot covers, each with the proof that dates
// it. When several proofs cover the same bytes, the earliest counts.
// Resolves to { unknown: [item], known: [{ art, item }] }.
export function lookalikeSets({ items, works = [] }) {
  const best = new Map(); // fingerprint -> { art, item }
  const earlier = (a, b) => (a.verdict.ok ? !b.verdict.ok || a.verdict.time < b.verdict.time : false);
  const add = (art, item) => {
    if (!art?.file || !(item.verdict?.ok || item.verdict?.pending)) return;
    const had = best.get(art.sha);
    if (!had || earlier(item, had.item)) best.set(art.sha, { art, item });
  };
  const byRoot = new Map(works.map((w) => [w.root, w]));
  for (const item of items) {
    if (item.art) add(item.art, item);
    if (!item.snapshot) continue;
    const files = byRoot.get(item.snapshot.root)?.files;
    if (!files) continue;
    for (const e of item.snapshot.manifest.entries) {
      const f = files.get(e.path);
      if (f && f.sha === e.sha256) add(f, item);
    }
  }
  return { unknown: items.filter((x) => x.noProof && x.art?.file), known: [...best.values()] };
}

// One line for the whole result: 'good' when every proof checks out and
// every file matches, 'pending' when the only thing missing is Bitcoin,
// 'bad' when something doesn't hold, 'none' when there was nothing to check.
export function overall({ items, works = [] }) {
  if (!items.some((x) => x.timestamp || x.error || (x.snapshot && x.noProof))) return 'none';
  if (items.some((x) => x.error || (x.verdict && !x.verdict.ok && !x.verdict.pending))) return 'bad';
  // A file list with no proof behind it, or a trail whose order its own proofs don't back.
  if (items.some((x) => x.snapshot && x.noProof)) return 'bad';
  if (works.some((w) => (w.chain || []).some((c) => c.link === false))) return 'bad';
  return items.some((x) => x.verdict?.pending) ? 'pending' : 'good';
}
