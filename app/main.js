// Cloverprint app: the vault browser and the seal flow.
import * as V from '../lib/vault.js';
import * as ots from '../lib/ots.js';
import { sha256Blob } from '../lib/sha256.js';
import { thumbnailUrl, previewOf, kindOf, ext } from '../lib/preview.js';
import { makeCard, makeStrip } from '../lib/card.js';
import { manifestPath } from '../lib/snapshot.js';
import { t, tn, getLang, setLang } from '../lib/i18n.js';
import {
  h, $, brand, ask, confirmBox, choose, editText, toast, download, fmtDate, fmtSize,
} from '../lib/dom.js';

// Past this many files a project is only re-read when asked: listing a huge
// folder every time the window gets focus would make the app feel stuck.
const BIG_PROJECT = 5000;

const VERIFY_URL = new URL('../verify/', location.href).href;
const canOpenFolders = typeof window.showDirectoryPicker === 'function';

const state = {
  root: null,          // FileSystemDirectoryHandle
  scan: null,          // { artworks, loose, layout }
  view: null,          // work name ('.' when the folder itself is the work), or '#loose' / '#trash'
  selected: new Set(), // file names in the current view (snapshot fingerprints in a project)
  anchor: null,        // for shift-click ranges
  busy: null,          // { label, pct } while sealing
  checking: false,
  trash: [],
};

// ---------- recent vaults (IndexedDB keeps folder handles between visits) ----------

function db() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('cloverprint', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('vaults', { keyPath: 'name' });
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function recentVaults() {
  try {
    const d = await db();
    return await new Promise((res) => {
      const q = d.transaction('vaults').objectStore('vaults').getAll();
      q.onsuccess = () => res(q.result.sort((a, b) => b.openedAt - a.openedAt));
      q.onerror = () => res([]);
    });
  } catch { return []; }
}
async function rememberVault(handle) {
  try {
    const d = await db();
    d.transaction('vaults', 'readwrite').objectStore('vaults').put({ name: handle.name, handle, openedAt: Date.now() });
  } catch { /* private mode: fine */ }
}
async function forgetVault(name) {
  try { (await db()).transaction('vaults', 'readwrite').objectStore('vaults').delete(name); } catch { /* ignore */ }
}

// ---------- thumbnails ----------

const thumbs = new Map(); // key -> Promise<{kind,url}>
const thumbKey = (art, f) => `${art}/${f.name}|${f.size}|${f.modified}`;
function thumbFor(art, f) {
  const k = thumbKey(art, f);
  if (!thumbs.has(k)) thumbs.set(k, f.handle.getFile().then((file) => thumbnailUrl(file)).catch(() => ({ kind: 'none' })));
  return thumbs.get(k);
}

// ---------- opening ----------

async function openVault(handle) {
  let perm = await handle.queryPermission({ mode: 'readwrite' });
  if (perm !== 'granted') perm = await handle.requestPermission({ mode: 'readwrite' });
  if (perm !== 'granted') { toast(t('Cloverprint needs permission to use that folder.'), 'error'); return; }
  state.root = handle;
  state.view = null;
  state.scan = null;
  state.selected.clear();
  loadAuto();
  await rememberVault(handle);
  state.busy = { label: t('Reading the folder…'), pct: 1 };
  render();
  await rescan();
  state.busy = null;
  if (!state.scan) state.root = null; // the folder couldn't be read: back to the welcome screen
  render();
  checkConfirmations({ quiet: true });
}

async function pickVault() {
  try {
    const handle = await window.showDirectoryPicker({ id: 'cloverprint-vault', mode: 'readwrite' });
    await openVault(handle);
  } catch (e) {
    if (e.name !== 'AbortError') toast(String(e.message || e), 'error');
  }
}

async function rescan() {
  try {
    state.scan = await V.scanVault(state.root);
    state.trash = await V.listTrash(state.root);
  } catch (e) {
    toast(t('Could not read the vault: {e}', { e: e.message || e }), 'error', 9000);
    return;
  }
  const names = state.scan.artworks.map((a) => a.name);
  if (!state.view || (!state.view.startsWith('#') && !names.includes(state.view))) {
    state.view = names[0] || (state.scan.loose.length ? '#loose' : null);
  }
  const art = currentArt();
  const there = art?.mode === 'snapshot' ? art.project.snapshots.map((x) => x.sha256) : currentFiles().map((f) => f.name);
  for (const s of [...state.selected]) if (!there.includes(s)) state.selected.delete(s);
  render();
}

const currentArt = () => state.scan?.artworks.find((a) => a.name === state.view) || null;
function currentFiles() {
  if (!state.scan) return [];
  if (state.view === '#loose') return state.scan.loose;
  if (state.view === '#trash') return [];
  return currentArt()?.files || [];
}
const totalNew = () => state.scan?.artworks.reduce((n, a) => n + a.counts.new, 0) || 0;
const single = () => state.scan?.layout === 'single';
const isProject = (art) => art?.mode === 'snapshot';
const totalPending = () => state.scan?.artworks.reduce((n, a) => n + a.counts.pending, 0) || 0;

// ---------- actions ----------

async function sealAll({ byItself = false } = {}) {
  if (state.busy) return;
  const arts = state.scan.artworks.filter((a) => a.counts.new);
  if (!arts.length) return;
  const keep = auto.mode === 'keep';
  state.busy = { label: t('Getting ready…'), pct: 0 };
  render();
  try {
    const r = await V.seal(arts, {
      keep,
      onProgress: (p) => {
        if (p.phase === 'hash') state.busy = { label: t('Fingerprinting {name}', { name: p.name }), pct: p.total ? p.done / p.total : 0 };
        if (p.phase === 'stamp') state.busy = { label: t('Asking the timestamp servers…'), pct: 1 };
        if (p.phase === 'write') state.busy = { label: t('Saving proofs…'), pct: 1 };
        renderBusy();
      },
    });
    state.busy = null;
    auto.failed = false;
    await rescan();
    // Saving over a file destroys the version sealed before: say so when it happened.
    let more = '';
    if (r.notKept.length) more = ' ' + t('Could not keep a copy of {name}: {e}', { name: r.notKept[0].name, e: r.notKept[0].error });
    else if (r.replaced.length && !keep) {
      more = ' ' + tn(r.replaced.length,
        'One file was saved over since its last seal: that earlier version is gone, only its proof remains. Auto-seal can keep a copy of every version.',
        '{n} files were saved over since their last seal: those earlier versions are gone, only their proofs remain. Auto-seal can keep a copy of every version.');
    }
    const kind = r.notKept.length ? 'info' : 'ok', ms = more ? 14000 : 8000;
    if (r.sealed && !r.snapshots) {
      toast(tn(r.sealed, 'Sealed 1 file. Bitcoin confirmation usually takes a few hours.', 'Sealed {n} files. Bitcoin confirmation usually takes a few hours.') + more, kind, ms);
    } else if (r.sealed && !r.files) {
      toast(tn(r.snapshots, 'Sealed 1 snapshot. Bitcoin confirmation usually takes a few hours.', 'Sealed {n} snapshots. Bitcoin confirmation usually takes a few hours.') + more, kind, ms);
    } else if (r.sealed) {
      toast(t('Sealed {n} new stamps. Bitcoin confirmation usually takes a few hours.', { n: r.sealed }) + more, kind, ms);
    } else if (r.unchanged && !byItself) {
      toast(arts.some(isProject)
        ? t('Checked: nothing has changed since the last seal, so no new stamp was made.')
        : t('Those files were already sealed. Their records are up to date.'), 'ok');
    }
  } catch (e) {
    state.busy = null;
    render();
    // Sealing by itself tries again later: say what went wrong once, not every time.
    if (!byItself || !auto.failed) toast(t('Nothing was sealed: {e}', { e: e.message || e }), 'error', 12000);
    auto.failed = byItself;
  }
}

// ---------- sealing by itself ----------

// A seal made after the copy proves nothing, and nobody remembers to press a
// button. With auto-seal on, the open vault is looked at every few seconds
// and what is new is sealed once it has stopped changing: the same files,
// sizes and dates on two looks in a row, the newest of them `settle` old (the
// rule `cloverprint watch` follows). `every` spaces the seals, to go easy on
// the free timestamp servers. It only works while this tab stays open.
const AUTO = { look: 15 * 1000, settle: 30 * 1000, every: 10 * 60 * 1000 };
const auto = { mode: 'off', before: null, lastSeal: -Infinity, looking: false, failed: false };
const autoKey = () => `cloverprint.auto.${state.root.name}`;

function setAuto(mode) {
  Object.assign(auto, { mode, before: null, lastSeal: -Infinity, failed: false });
}
function loadAuto() {
  let v = null;
  try { v = localStorage.getItem(autoKey()); } catch { /* storage blocked */ }
  setAuto(v === 'on' || v === 'keep' ? v : 'off');
}

async function chooseAuto() {
  const dot = (m) => (auto.mode === m ? '● ' : '○ ');
  const to = await choose({
    title: t('Seal by itself?'),
    body: t('While this tab stays open, Cloverprint can seal new and changed work on its own, about half a minute after you stop saving. With the browser closed nothing is sealed: the command line\'s "cloverprint watch" does that. When you save over a file, the version sealed before is gone and its proof has nothing left to show; keeping a copy of every sealed version fixes that, and uses disk space.'),
    options: [
      { label: dot('off') + t('Off: seal only when I press the button'), value: 'off' },
      { label: dot('on') + t('On: seal new and changed work by itself'), value: 'on' },
      { label: dot('keep') + t('On, and keep a copy of every sealed version'), value: 'keep' },
    ],
  });
  if (!to || to === auto.mode) return;
  try {
    if (to === 'off') localStorage.removeItem(autoKey()); else localStorage.setItem(autoKey(), to);
  } catch { /* storage blocked: it holds until this tab closes */ }
  setAuto(to);
  render();
  toast(to === 'off' ? t('Auto-seal is off.')
    : to === 'keep' ? t('Auto-seal is on while this tab stays open. Copies go in each work\'s cloverprint/versions folder.')
      : t('Auto-seal is on while this tab stays open.'), 'ok', 7000);
}

async function autoLook() {
  if (auto.mode === 'off' || auto.looking || !state.root || !state.scan || state.busy || !navigator.onLine) return;
  if ($('.modal') || $('#menu')) return; // she is in the middle of something
  if (state.scan.artworks.some((a) => a.project && a.project.files.length > BIG_PROJECT)) return;
  auto.looking = true;
  try {
    const root = state.root;
    const pending = V.pendingOf(await V.scanVault(root));
    if (root !== state.root || state.busy || auto.mode === 'off') return;
    const same = auto.before?.key === pending.key;
    const due = pending.count && same && Date.now() - pending.newest >= AUTO.settle && Date.now() - auto.lastSeal >= AUTO.every;
    auto.before = pending;
    if (due || pending.key !== V.pendingOf(state.scan).key) await rescan(); // show what changed in the folder
    if (!due) return;
    auto.lastSeal = Date.now();
    auto.before = null;
    await sealAll({ byItself: true });
  } catch { /* the next look tries again */ } finally { auto.looking = false; }
}
(function lookAgain() { setTimeout(async () => { await autoLook(); lookAgain(); }, AUTO.look); }());

async function checkConfirmations({ quiet = false } = {}) {
  if (state.checking || !state.scan || !totalPending()) {
    if (!quiet && !totalPending()) toast(t('Nothing is waiting for Bitcoin.'), 'ok');
    return;
  }
  if (!navigator.onLine) { if (!quiet) toast(t('You are offline. Cloverprint will check next time.'), 'info'); return; }
  state.checking = true; render();
  try {
    const r = await V.confirm(state.scan.artworks.filter((a) => a.counts.pending));
    state.checking = false;
    await rescan();
    if (r.confirmed) toast(tn(r.confirmed, '1 stamp is now anchored in Bitcoin.', '{n} stamps are now anchored in Bitcoin.'), 'ok', 8000);
    else if (!quiet) toast(t('Still waiting for Bitcoin. This usually takes a few hours.'), 'info');
    if (r.errors.length && !quiet) toast(t('Some checks failed: {e}', { e: r.errors.map((x) => `${x.name}: ${x.error}`).join('; ') }), 'error', 12000);
  } catch (e) {
    state.checking = false; render();
    if (!quiet) toast(String(e.message || e), 'error');
  }
}

async function run(fn, okMsg) {
  try {
    await fn();
    await rescan();
    if (okMsg) toast(okMsg, 'ok');
  } catch (e) {
    toast(e instanceof V.VaultError ? e.message : t('That didn\'t work: {e}', { e: e.message || e }), 'error', 9000);
    await rescan();
  }
}

async function newArtwork() {
  const name = await ask({ title: t('New work'), label: t('One folder per work. You can rename it later.'), okText: t('Create') });
  if (name == null) return;
  await run(async () => { state.view = await V.createArtwork(state.root, name); state.selected.clear(); });
}

async function addFiles(files) {
  const art = currentArt();
  if (!art || isProject(art) || !files.length) return;
  await run(async () => {
    const names = await V.importFiles(state.root, art.name, files);
    state.selected = new Set(names);
  }, tn(files.length, 'Added 1 file. Seal it when you\'re ready.', 'Added {n} files. Seal them when you\'re ready.'));
}

function pickFiles() {
  const input = h('input', { type: 'file', multiple: true, style: { display: 'none' } });
  input.addEventListener('change', () => { addFiles([...input.files]); input.remove(); });
  document.body.append(input);
  input.click();
}

async function renameSelected() {
  const [name] = [...state.selected];
  if (!name) return;
  const base = name.split('/').pop();
  const to = await ask({ title: t('Rename file'), value: base, okText: t('Rename'), selectStem: true });
  if (to == null || to === base) return;
  await run(async () => {
    const n = await V.renameFile(state.root, state.view, name, to);
    state.selected = new Set([n]);
  });
}

async function moveSelected(target) {
  const names = [...state.selected];
  if (!names.length) return;
  if (!target) {
    const options = state.scan.artworks.filter((a) => a.name !== state.view && !isProject(a)).map((a) => ({ label: a.title, value: a.name }));
    options.push({ label: '＋ ' + t('New work…'), value: '#new' });
    target = await choose({ title: tn(names.length, 'Move 1 file to…', 'Move {n} files to…'), options });
    if (!target) return;
    if (target === '#new') {
      const n = await ask({ title: t('New work'), okText: t('Create') });
      if (n == null) return;
      try { target = await V.createArtwork(state.root, n); } catch (e) { toast(e.message, 'error'); return; }
    }
  }
  const from = state.view;
  await run(async () => {
    for (const n of names) {
      if (from === '#loose') await V.adoptLoose(state.root, n, target);
      else await V.moveFile(state.root, from, n, target);
    }
    state.selected.clear();
  }, tn(names.length, 'Moved 1 file to {to}. Its proofs went with it.', 'Moved {n} files to {to}. Their proofs went with them.', { to: target }));
}

async function duplicateSelected() {
  const [name] = [...state.selected];
  if (!name) return;
  await run(async () => { state.selected = new Set([await V.duplicateFile(state.root, state.view, name)]); });
}

async function trashSelected() {
  const names = [...state.selected];
  if (!names.length || state.view === '#loose') return;
  const art = currentArt();
  const sealed = names.filter((n) => art.files.find((f) => f.name === n)?.stage);
  if (sealed.length) {
    const ok = await confirmBox({
      title: tn(names.length, 'Move 1 file to trash?', 'Move {n} files to trash?'),
      body: t('Sealed files are your evidence. A proof is useless without its original file. The trash keeps them until you delete them for good.'),
      okText: t('Move to trash'),
    });
    if (!ok) return;
  }
  await run(async () => {
    for (const n of names) await V.trashFile(state.root, state.view, n);
    state.selected.clear();
  }, tn(names.length, 'Moved 1 file to trash.', 'Moved {n} files to trash.'));
}

async function renameArtwork() {
  const art = currentArt();
  const to = await ask({ title: t('Rename work'), value: art.name, okText: t('Rename') });
  if (to == null || to === art.name) return;
  await run(async () => { state.view = await V.renameArtwork(state.root, art.name, to); });
}

async function trashArtwork() {
  const art = currentArt();
  const ok = await confirmBox({
    title: t('Move "{name}" to trash?', { name: art.title }),
    body: t('The whole folder goes to the trash, proofs included. You can restore it from there.'),
    okText: t('Move to trash'), danger: true,
  });
  if (!ok) return;
  await run(async () => { await V.trashArtwork(state.root, art.name); state.view = null; state.selected.clear(); });
}

async function editNotes() {
  const art = currentArt();
  const text = await editText({ title: t('Notes for {name}', { name: art.title }), value: await V.readNotes(state.root, art.name) });
  if (text == null) return;
  await run(() => V.writeNotes(state.root, art.name, text), t('Notes saved to notes.md.'));
}

async function downloadProof(art, f) {
  try {
    const bytes = await V.readProof(art.dir, f.stage.sha256);
    download(bytes, `${f.name.split('/').pop()}.ots`);
  } catch (e) { toast(String(e.message || e), 'error'); }
}

// An earlier version that was kept when it was sealed.
async function downloadVersion(art, st) {
  try {
    const file = await V.readVersion(art.dir, st);
    if (!file) throw new Error(t('That copy is no longer in the folder.'));
    const base = st.name.split('/').pop(), dot = base.lastIndexOf('.');
    const tag = ` (${st.sha256.slice(0, 8)})`;
    download(file, dot > 0 ? base.slice(0, dot) + tag + base.slice(dot) : base + tag);
  } catch (e) { toast(String(e.message || e), 'error'); }
}

async function makeImage(kind) {
  const art = currentArt();
  try {
    const blob = kind === 'card' ? await makeCard(art, VERIFY_URL) : await makeStrip(art);
    const name = kind === 'card' ? 'card.png' : 'strip.png';
    await V.writeAppFile(art.dir, name, blob);
    download(blob, `${art.title} - ${kind === 'card' ? 'Clover Card' : 'process'}.png`);
    toast(t('Saved to {path} and downloaded.', { path: `${art.title}/cloverprint/${name}` }), 'ok');
  } catch (e) { toast(String(e.message || e), 'error'); }
}

// ---------- how a work is sealed, and how the folder is organised ----------

async function switchMode(to) {
  const art = currentArt();
  const ok = await confirmBox(to === 'snapshot'
    ? {
      title: t('Seal this folder as one snapshot?'),
      body: t('Each seal then stamps the whole folder at once: one fingerprint for all of its files. Best for projects with many files that change together, like a game, a code repository or a website. Everything sealed so far stays in the trail.'),
      okText: t('Use snapshots'),
    }
    : {
      title: t('Seal this folder file by file?'),
      body: t('Each file then gets its own stamp and shows as its own stage. Best for a handful of drafts, pictures or recordings. Snapshots sealed so far stay in the trail.'),
      okText: t('Seal file by file'),
    });
  if (!ok) return;
  await run(async () => { await V.setMode(state.root, art.name, to); state.selected.clear(); });
}

async function chooseLayout() {
  const to = await choose({
    title: t('How is this folder organised?'),
    body: t('Cloverprint guesses from what is inside. If it guessed wrong, say so here; the choice is saved in this folder\'s cloverprint/vault.json.'),
    options: [
      { label: (single() ? '● ' : '○ ') + t('One work: the whole folder is a single project'), value: 'single' },
      { label: (single() ? '○ ' : '● ') + t('A collection: each subfolder is its own work'), value: 'collection' },
    ],
  });
  if (!to || to === state.scan.layout) return;
  await run(async () => { await V.setLayout(state.root, to); state.view = null; state.selected.clear(); });
}

async function downloadSnapshot(art, st, what) {
  try {
    if (what === 'proof') download(await V.readProof(art.dir, st.sha256), `${st.sha256}.sha256.ots`);
    else download(await V.readManifest(art.dir, st.sha256), `${st.sha256}.sha256`, 'text/plain');
  } catch (e) { toast(String(e.message || e), 'error'); }
}

// ---------- quick seal (no folder access: phones, Firefox, Safari) ----------

async function quickSeal(files) {
  if (!files.length) return;
  state.busy = { label: t('Getting ready…'), pct: 0 };
  render();
  try {
    const items = [];
    let i = 0;
    for (const file of files) {
      state.busy = { label: t('Fingerprinting {name}', { name: file.name }), pct: i++ / files.length };
      renderBusy();
      const digest = await sha256Blob(file);
      items.push({ file, digest, ...ots.fileTimestamp(digest, crypto.getRandomValues(new Uint8Array(16))) });
    }
    state.busy = { label: t('Asking the timestamp servers…'), pct: 1 };
    renderBusy();
    await ots.submit(ots.merkleJoin(items.map((x) => x.tip)));
    for (const x of items) download(ots.serializeDetached(x.digest, x.root), `${x.file.name}.ots`);
    state.busy = null;
    render();
    toast(tn(items.length, 'Sealed. Keep the .ots file next to your file: you need both.', 'Sealed {n} files. Keep each .ots file next to its file: you need both.'), 'ok', 12000);
  } catch (e) {
    state.busy = null;
    render();
    toast(t('Nothing was sealed: {e}', { e: e.message || e }), 'error', 12000);
  }
}

function pickQuickSeal() {
  const input = h('input', { type: 'file', multiple: true, style: { display: 'none' } });
  input.addEventListener('change', () => { quickSeal([...input.files]); input.remove(); });
  document.body.append(input);
  input.click();
}

// ---------- rendering ----------

const STATUS = {
  new: () => ({ label: t('Not sealed'), cls: 'new' }),
  changed: () => ({ label: t('Changed'), cls: 'new' }),
  pending: () => ({ label: t('Sealed · waiting'), cls: 'pending' }),
  sealed: () => ({ label: t('Sealed · Bitcoin ✓'), cls: 'sealed' }),
};

function langToggle() {
  return h('button', {
    class: 'ghost small', title: t('Language'),
    onclick: () => { setLang(getLang() === 'es' ? 'en' : 'es'); render(); },
  }, getLang() === 'es' ? 'English' : 'Español');
}

async function renderWelcome(app) {
  const recents = canOpenFolders ? await recentVaults() : [];
  app.replaceChildren(h('main', { class: 'welcome' },
    h('div', { class: 'welcome-card' },
      brand('../'),
      h('h1', {}, t('Turn your process into evidence.')),
      h('p', { class: 'lede' }, t('Seal every sketch, draft, build and commit with a public date. If someone claims your work, you can show every stage, sealed before the finished thing existed.')),
      canOpenFolders
        ? [
          h('button', { class: 'primary big', onclick: pickVault }, t('Open a folder')),
          h('p', { class: 'hint' }, t('An art folder, a game project, a code repository, a manuscript, an album: any folder. Your work is never uploaded: only fingerprints leave your device.')),
          recents.length ? h('div', { class: 'recents' },
            h('h3', {}, t('Recent vaults')),
            recents.map((r) => h('div', { class: 'recent' },
              h('button', { class: 'link', onclick: () => openVault(r.handle).catch((e) => toast(String(e.message || e), 'error')) }, '📁 ' + r.name),
              h('button', { class: 'ghost small', title: t('Forget'), onclick: async () => { await forgetVault(r.name); render(); } }, '×')))) : null,
          h('div', { class: 'or' }, t('or')),
          h('button', { class: 'ghost', onclick: pickQuickSeal }, t('Quick seal a few files')),
        ]
        : [
          h('div', { class: 'notice' },
            h('strong', {}, t('This browser can\'t open folders.')), ' ',
            t('Folder vaults need Chrome or Edge on a computer, or a Chromebook. You can still seal files here: you\'ll get a proof file for each one.')),
          h('button', { class: 'primary big', onclick: pickQuickSeal }, t('Seal files')),
        ],
      h('ul', { class: 'promises' },
        h('li', {}, t('Proves when each stage existed. It doesn\'t "poison" AI or stop copying: nothing can.')),
        h('li', {}, t('Proofs are standard OpenTimestamps files anyone can check, even without us.')),
        h('li', {}, t('Keep your original files. A proof is useless without them.'))),
      h('footer', {}, h('a', { href: VERIFY_URL }, t('Ask Carmen: check a proof')), ' · ', langToggle())),
    state.busy ? busyBox() : null));
}

function busyBox() {
  return h('div', { class: 'busy', id: 'busy' },
    h('div', { class: 'busy-label' }, state.busy.label),
    h('div', { class: 'bar' }, h('div', { style: { width: `${Math.round(state.busy.pct * 100)}%` } })));
}
function renderBusy() {
  const el = $('#busy');
  if (el) el.replaceWith(busyBox()); else render();
}

function sidebar() {
  const { artworks, loose } = state.scan;
  const item = (key, label, badge, extra = {}) => h('button', {
    class: 'side-item' + (state.view === key ? ' active' : ''),
    onclick: () => { state.view = key; state.selected.clear(); render(); },
    ...extra,
  }, h('span', { class: 'side-name' }, label), badge);
  const badgeFor = (a) => (a.counts.missing ? h('span', { class: 'badge warn', title: t('Sealed files missing') }, '⚠ ' + a.counts.missing)
    : a.counts.new ? h('span', { class: 'badge new', title: t('Not sealed yet') }, isProject(a) ? '●' : a.counts.new)
      : a.files.length || a.trail.stages.length ? h('span', { class: 'badge ok', title: t('All sealed') }, a.counts.pending ? '⏳' : '✓') : null);
  return h('nav', { class: 'sidebar' },
    h('div', { class: 'side-head' },
      h('span', {}, t('Works')),
      single() ? null : h('button', { class: 'ghost small', onclick: newArtwork, title: t('New work') }, '＋')),
    artworks.length ? artworks.map((a) => item(a.name, a.name === V.INBOX_DIR ? '📥 ' + t('Inbox') : a.title, badgeFor(a), {
      ondragover: (e) => { if (e.dataTransfer.types.includes('application/x-cloverprint') && a.name !== state.view && !isProject(a)) { e.preventDefault(); e.currentTarget.classList.add('drop'); } },
      ondragleave: (e) => e.currentTarget.classList.remove('drop'),
      ondrop: (e) => {
        e.preventDefault(); e.currentTarget.classList.remove('drop');
        const names = JSON.parse(e.dataTransfer.getData('application/x-cloverprint') || '[]');
        if (names.length) { state.selected = new Set(names); moveSelected(a.name); }
      },
    })) : h('p', { class: 'side-empty' }, t('No works yet.')),
    loose.length ? item('#loose', t('Unsorted files'), h('span', { class: 'badge' }, loose.length)) : null,
    h('div', { class: 'side-foot' },
      item('#trash', '🗑 ' + t('Trash'), state.trash.length ? h('span', { class: 'badge' }, state.trash.length) : null)));
}

// What the Seal button promises: files, snapshots, or both.
function sealLabel() {
  const arts = state.scan.artworks;
  const files = arts.filter((a) => !isProject(a)).reduce((n, a) => n + a.counts.new, 0);
  const snaps = arts.filter((a) => isProject(a) && a.counts.new).length;
  if (!files && !snaps) return t('Everything is sealed ✓');
  if (!snaps) return tn(files, 'Seal 1 new file', 'Seal {n} new files');
  if (!files) return tn(snaps, 'Seal a snapshot', 'Seal {n} snapshots');
  return t('Seal what\'s new');
}

function topbar() {
  const n = totalNew(), p = totalPending();
  return h('header', { class: 'topbar' },
    brand('../'),
    h('div', { class: 'vault-name', title: t('Your vault folder') }, '📁 ' + state.root.name),
    h('button', { class: 'ghost small', onclick: chooseLayout, title: t('How this folder is organised') },
      single() ? t('One work') : t('Collection')),
    h('button', {
      class: 'ghost small' + (auto.mode === 'off' ? '' : ' on'), id: 'auto-seal', onclick: chooseAuto,
      title: t('Seal new and changed work by itself while this tab is open'),
    }, auto.mode === 'off' ? t('Auto-seal: off') : t('Auto-seal: on')),
    h('div', { class: 'spacer' }),
    p ? h('button', { class: 'ghost small', onclick: () => checkConfirmations(), disabled: state.checking },
      state.checking ? t('Checking…') : tn(p, '1 waiting for Bitcoin', '{n} waiting for Bitcoin')) : null,
    h('button', { class: 'primary', onclick: sealAll, disabled: !n || !!state.busy }, sealLabel()),
    h('button', { class: 'ghost small', onclick: rescan, title: t('Look for changes') }, '↻'),
    h('button', { class: 'ghost small', onclick: () => { state.root = null; state.scan = null; render(); }, title: t('Close vault') }, t('Close')),
    langToggle());
}

function tile(art, f, index) {
  const sel = state.selected.has(f.name);
  const st = f.status ? STATUS[f.status]() : null;
  const img = h('div', { class: 'thumb' }, h('span', { class: 'ext' }, ext(f.name).toUpperCase() || '?'));
  if (art) {
    thumbFor(art.name, f).then((r) => {
      if (r.url) img.replaceChildren(h('img', { src: r.url, alt: '', loading: 'lazy', draggable: 'false' }));
      else if (kindOf(f.name) === 'video') img.replaceChildren(h('span', { class: 'ext' }, '▶ ' + ext(f.name).toUpperCase()));
      else if (kindOf(f.name) === 'audio') img.replaceChildren(h('span', { class: 'ext' }, '♪ ' + ext(f.name).toUpperCase()));
    });
  }
  return h('div', {
    class: 'tile' + (sel ? ' selected' : ''), tabindex: 0, draggable: 'true', role: 'option', 'aria-selected': String(sel),
    onclick: (e) => select(f.name, index, e),
    ondblclick: () => { state.selected = new Set([f.name]); render(); },
    onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(f.name, index, e); } },
    oncontextmenu: (e) => { e.preventDefault(); if (!state.selected.has(f.name)) select(f.name, index, {}); contextMenu(e.clientX, e.clientY); },
    ondragstart: (e) => {
      if (!state.selected.has(f.name)) state.selected = new Set([f.name]);
      e.dataTransfer.setData('application/x-cloverprint', JSON.stringify([...state.selected]));
      e.dataTransfer.effectAllowed = 'move';
    },
  }, img,
  h('div', { class: 'tile-name', title: f.name }, f.name),
  st ? h('div', { class: `chip ${st.cls}` }, st.label) : null);
}

function select(name, index, e) {
  const files = currentFiles();
  if (e.shiftKey && state.anchor != null) {
    const [a, b] = [Math.min(state.anchor, index), Math.max(state.anchor, index)];
    state.selected = new Set(files.slice(a, b + 1).map((f) => f.name));
  } else if (e.ctrlKey || e.metaKey) {
    if (state.selected.has(name)) state.selected.delete(name); else state.selected.add(name);
    state.anchor = index;
  } else {
    state.selected = new Set([name]);
    state.anchor = index;
  }
  render();
}

function contextMenu(x, y) {
  closeMenu();
  const one = state.selected.size === 1;
  const loose = state.view === '#loose';
  const items = loose
    ? [[t('Move to…'), () => moveSelected()]]
    : [
      one && [t('Rename'), renameSelected],
      !single() && [t('Move to…'), () => moveSelected()],
      one && [t('Duplicate'), duplicateSelected],
      [t('Move to trash'), trashSelected, 'danger'],
    ].filter(Boolean);
  const menu = h('div', { class: 'menu', id: 'menu', style: { left: `${x}px`, top: `${y}px` }, role: 'menu' },
    items.map(([label, fn, cls]) => h('button', { class: cls || '', role: 'menuitem', onclick: () => { closeMenu(); fn(); } }, label)));
  document.body.append(menu);
  const r = menu.getBoundingClientRect();
  if (r.right > innerWidth) menu.style.left = `${innerWidth - r.width - 8}px`;
  if (r.bottom > innerHeight) menu.style.top = `${innerHeight - r.height - 8}px`;
  setTimeout(() => addEventListener('click', closeMenu, { once: true }), 0);
}
function closeMenu() { $('#menu')?.remove(); }

function selectionBar() {
  const n = state.selected.size;
  if (!n) return null;
  const loose = state.view === '#loose';
  return h('div', { class: 'selbar' },
    h('span', {}, tn(n, '1 selected', '{n} selected')),
    !loose && n === 1 ? h('button', { class: 'ghost small', onclick: renameSelected }, t('Rename')) : null,
    single() ? null : h('button', { class: 'ghost small', onclick: () => moveSelected() }, t('Move to…')),
    !loose && n === 1 ? h('button', { class: 'ghost small', onclick: duplicateSelected }, t('Duplicate')) : null,
    !loose ? h('button', { class: 'ghost small danger', onclick: trashSelected }, t('Trash')) : null,
    h('button', { class: 'ghost small', onclick: () => { state.selected.clear(); render(); } }, t('Clear')));
}

function artworkView(art) {
  const c = art.counts;
  const summary = !art.files.length ? t('Empty. Drop your sketches, drafts and finals here.')
    : [
      c.new ? tn(c.new, '1 not sealed', '{n} not sealed') : null,
      c.pending ? tn(c.pending, '1 waiting for Bitcoin', '{n} waiting for Bitcoin') : null,
      c.sealed ? tn(c.sealed, '1 anchored in Bitcoin', '{n} anchored in Bitcoin') : null,
    ].filter(Boolean).join(' · ');
  const hasStages = art.trail.stages.length > 0;
  return h('section', { class: 'main' },
    h('div', { class: 'art-head' },
      h('div', {},
        h('h1', {}, art.name === V.INBOX_DIR ? '📥 ' + t('Inbox') : art.title),
        h('p', { class: 'summary' }, summary)),
      h('div', { class: 'art-actions' },
        h('button', { class: 'ghost small', onclick: pickFiles }, '＋ ' + t('Add files')),
        h('button', { class: 'ghost small', onclick: editNotes }, t('Notes')),
        hasStages ? h('button', { class: 'ghost small', onclick: () => makeImage('card') }, t('Clover Card')) : null,
        hasStages ? h('button', { class: 'ghost small', onclick: () => makeImage('strip') }, t('Process strip')) : null,
        h('button', { class: 'ghost small', onclick: () => switchMode('snapshot'), title: t('One stamp for the whole folder, instead of one per file') }, t('Seal as one snapshot')),
        single() ? null : h('button', { class: 'ghost small', onclick: renameArtwork }, t('Rename')),
        single() ? null : h('button', { class: 'ghost small danger', onclick: trashArtwork }, t('Trash')))),
    art.missing.length ? h('div', { class: 'notice warn' },
      h('strong', {}, tn(art.missing.length, '1 sealed file is missing from this folder.', '{n} sealed files are missing from this folder.')), ' ',
      t('A proof is useless without its original. Put it back from your backup: Cloverprint will recognise it.'),
      h('ul', {}, art.missing.map((s) => h('li', {}, s.name)))) : null,
    selectionBar(),
    art.files.length
      ? h('div', { class: 'grid', role: 'listbox', 'aria-multiselectable': 'true' }, art.files.map((f, i) => tile(art, f, i)))
      : h('div', { class: 'empty-drop' }, '⬇ ' + t('Drop files here, or use Add files.')));
}

function looseView() {
  return h('section', { class: 'main' },
    h('div', { class: 'art-head' }, h('div', {},
      h('h1', {}, t('Unsorted files')),
      h('p', { class: 'summary' }, t('These files sit in the vault folder itself. Every work needs its own folder: move them into one to seal them.')))),
    selectionBar(),
    h('div', { class: 'grid' }, state.scan.loose.map((f, i) => tile(null, f, i))));
}

function trashView() {
  return h('section', { class: 'main' },
    h('div', { class: 'art-head' }, h('div', {},
      h('h1', {}, '🗑 ' + t('Trash')),
      h('p', { class: 'summary' }, t('Files here are kept in a .trash folder inside your vault. Restore them, or delete them for good.')))),
    state.trash.length ? h('div', { class: 'trash-list' }, state.trash.map((x) => h('div', { class: 'trash-row' },
      h('span', { class: 'trash-name' }, (x.kind === 'directory' ? '📁 ' : '') + x.name),
      h('span', { class: 'muted' }, t('from {a}', { a: x.artwork === V.SELF ? state.root.name : x.artwork })),
      h('button', { class: 'ghost small', onclick: () => run(() => V.restoreFromTrash(state.root, x.artwork, x.name), t('Restored.')) }, t('Restore')),
      h('button', {
        class: 'ghost small danger',
        onclick: async () => {
          const ok = await confirmBox({ title: t('Delete "{name}" forever?', { name: x.name }), body: t('If it was sealed, its proof becomes useless. This can\'t be undone.'), okText: t('Delete forever'), danger: true });
          if (ok) run(() => V.deleteForever(state.root, x.artwork, x.name));
        },
      }, t('Delete forever')))))
      : h('p', { class: 'muted pad' }, t('The trash is empty.')));
}

// ---------- a project: the whole folder, sealed as snapshots ----------

const shortId = (id) => (id || '').slice(0, 10);
function gitText(git) {
  if (!git?.commit) return null;
  const branch = git.ref ? git.ref.replace(/^refs\/heads\//, '') : null;
  return branch ? t('git commit {c} on {b}', { c: shortId(git.commit), b: branch }) : t('git commit {c}', { c: shortId(git.commit) });
}
const sizeLine = (files, bytes) => `${tn(files, '1 file', '{n} files')} · ${fmtSize(bytes)}`;

function projectView(art) {
  const p = art.project;
  const changedN = p.changed.length + p.touched.length;
  let status, cls;
  if (!p.files.length) { status = t('There is nothing in this folder to seal yet.'); cls = ''; }
  else if (!p.last) { status = t('Not sealed yet. Press Seal to stamp the whole folder as one snapshot.'); cls = 'new'; }
  else if (p.dirty) {
    const what = [
      p.added.length ? tn(p.added.length, '1 new file', '{n} new files') : null,
      changedN ? tn(changedN, '1 changed or re-saved', '{n} changed or re-saved') : null,
      p.removed.length ? tn(p.removed.length, '1 removed', '{n} removed') : null,
    ].filter(Boolean).join(' · ');
    status = t('Since the last snapshot: {what}. Press Seal to stamp the folder as it is now.', { what });
    cls = 'changed';
  } else if (p.last.state === 'confirmed') {
    status = t('Matches the last snapshot, proven to exist by {d}.', { d: fmtDate(p.last.bitcoin.time) });
    cls = 'sealed';
  } else {
    status = t('Matches the last snapshot, sealed {d}. Waiting for Bitcoin, which usually takes a few hours.', { d: fmtDate(p.last.sealedAt) });
    cls = 'pending';
  }
  const diff = p.last ? [
    ...p.added.map((x) => ['+', x]),
    ...[...p.changed, ...p.touched].sort().map((x) => ['~', x]),
    ...p.removed.map((x) => ['−', x]),
  ] : [];
  const row = (st, n) => {
    const sel = state.selected.has(st.sha256);
    return h('button', {
      class: 'snap-row' + (sel ? ' selected' : ''), role: 'option', 'aria-selected': String(sel),
      onclick: () => { state.selected = sel ? new Set() : new Set([st.sha256]); render(); },
    },
    h('span', { class: 'snap-n' }, '#' + n),
    h('span', { class: 'snap-date' }, fmtDate(st.sealedAt)),
    h('span', { class: 'muted' }, sizeLine(st.files, st.bytes)),
    h('span', { class: 'muted' }, st.git?.commit ? h('code', {}, shortId(st.git.commit)) : ''),
    h('span', { class: `chip ${st.state === 'confirmed' ? 'sealed' : 'pending'}` }, st.state === 'confirmed' ? t('Sealed · Bitcoin ✓') : t('Sealed · waiting')));
  };
  const shownSkipped = p.skipped.slice(0, 8).join(', ') + (p.skipped.length > 8 ? ' …' : '');
  return h('section', { class: 'main' },
    h('div', { class: 'art-head' },
      h('div', {},
        h('h1', {}, art.title),
        h('p', { class: 'summary' }, [sizeLine(p.files.length, p.bytes), gitText(p.git)].filter(Boolean).join(' · '))),
      h('div', { class: 'art-actions' },
        p.snapshots.length ? h('button', { class: 'ghost small', onclick: () => makeImage('card') }, t('Clover Card')) : null,
        h('button', { class: 'ghost small', onclick: () => switchMode('stages'), title: t('One stamp per file, instead of one for the whole folder') }, t('Seal file by file')),
        single() ? null : h('button', { class: 'ghost small', onclick: renameArtwork }, t('Rename')),
        single() ? null : h('button', { class: 'ghost small danger', onclick: trashArtwork }, t('Trash')))),
    art.missing.length ? h('div', { class: 'notice warn' },
      h('strong', {}, tn(art.missing.length, 'The file list of 1 snapshot is missing.', 'The file lists of {n} snapshots are missing.')), ' ',
      t('A snapshot\'s proof is useless without its list. Put the cloverprint/snapshots folder back from your backup.')) : null,
    h('p', { class: `status-line ${cls}` }, status),
    diff.length ? h('details', { class: 'diff' },
      h('summary', {}, t('What changed')),
      h('ul', {}, diff.slice(0, 200).map(([sign, path]) => h('li', {}, h('span', { class: 'sign' }, sign), ' ', path))),
      diff.length > 200 ? h('p', { class: 'muted' }, t('…and {n} more.', { n: diff.length - 200 })) : null) : null,
    p.snapshots.length ? [
      h('h2', { class: 'sub' }, t('Snapshots')),
      h('div', { class: 'snap-list', role: 'listbox' }, p.snapshots.map((st, i) => row(st, i + 1)).reverse()),
    ] : null,
    h('div', { class: 'explain-box' },
      h('p', {}, t('A snapshot is one fingerprint for every file in this folder at the moment you seal. Seal often: each snapshot is linked to the one before, so together they show how the project grew.')),
      p.git ? h('p', {}, t('Each snapshot also names the git commit that is checked out. A commit id covers all the history behind it, so the seal dates that history too.')) : null,
      p.skipped.length ? h('p', {}, t('Left out: {list}', { list: shownSkipped }), h('br'), t('These come from .gitignore and a short list of caches. A .cloverprintignore file in the folder changes them.')) : null));
}

function snapshotPanel(art) {
  const p = art.project;
  const idx = p.snapshots.findIndex((x) => x.sha256 === [...state.selected][0]);
  if (idx < 0) return null;
  const st = p.snapshots[idx];
  const list = `cloverprint/${manifestPath(st.sha256)}`;
  return h('aside', { class: 'detail' },
    h('h2', {}, t('Snapshot {n}', { n: idx + 1 })),
    h('p', { class: 'muted' }, sizeLine(st.files, st.bytes)),
    h('p', { class: `status-line ${st.state === 'confirmed' ? 'sealed' : 'pending'}` }, st.state === 'confirmed'
      ? t('Proven to exist by {d}, in Bitcoin block #{b}.', { d: fmtDate(st.bitcoin.time), b: st.bitcoin.height })
      : t('Sealed {d}. Waiting for Bitcoin, which usually takes a few hours.', { d: fmtDate(st.sealedAt) })),
    st.git?.commit ? h('div', { class: 'fp' },
      h('span', { class: 'muted' }, t('Git commit')),
      h('code', {}, st.git.commit)) : null,
    h('div', { class: 'fp' },
      h('span', { class: 'muted' }, t('Fingerprint of the file list')),
      h('code', {}, st.sha256),
      h('button', { class: 'ghost small', onclick: () => navigator.clipboard.writeText(st.sha256).then(() => toast(t('Copied.'), 'ok')) }, t('Copy'))),
    art.missing.includes(st) ? null : h('div', { class: 'detail-actions' },
      h('button', { class: 'ghost small', onclick: () => downloadSnapshot(art, st, 'proof') }, t('Download proof (.ots)')),
      h('button', { class: 'ghost small', onclick: () => downloadSnapshot(art, st, 'list') }, t('Download file list')),
      h('a', { class: 'ghost small button', href: VERIFY_URL, target: '_blank', rel: 'noopener' }, t('Check in Ask Carmen'))),
    h('div', { class: 'fp' },
      h('span', { class: 'muted' }, t('To check it without Cloverprint, run these in this folder:')),
      h('pre', { class: 'cmd' }, `ots verify cloverprint/stamps/${st.sha256}.ots -f ${list}\nsha256sum -c ${list}`)));
}

let previewUrl = null;
function detailPanel() {
  const art = currentArt();
  if (!art || state.selected.size !== 1) return null;
  if (isProject(art)) return snapshotPanel(art);
  const f = art.files.find((x) => x.name === [...state.selected][0]);
  if (!f) return null;
  const st = f.stage;
  const versions = art.trail.stages.filter((s) => s.kind !== 'snapshot' && s.name === f.name).reverse();
  const preview = h('div', { class: 'preview' }, h('span', { class: 'ext big' }, ext(f.name).toUpperCase()));
  f.handle.getFile().then(previewOf).then((p) => {
    if (p.kind === 'none') return;
    if (p.kind === 'text') {
      preview.classList.add('text');
      preview.replaceChildren(h('pre', {}, p.text + (p.more ? '\n…' : '')));
      return;
    }
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = URL.createObjectURL(p.blob);
    preview.replaceChildren(p.kind === 'image'
      ? h('img', { src: previewUrl, alt: f.name })
      : p.kind === 'audio' ? h('audio', { src: previewUrl, controls: true })
        : h('video', { src: previewUrl, controls: true, muted: true }));
  });
  let what;
  if (f.status === 'new') what = t('Not sealed yet. Press Seal to give it a public date.');
  else if (f.status === 'changed') what = t('Changed since its last seal. Seal it to add a new stage; the old one stays in the trail.');
  else if (f.status === 'pending') what = t('Sealed {d}. Waiting for Bitcoin, which usually takes a few hours.', { d: fmtDate(st.sealedAt) });
  else what = t('Proven to exist by {d}, in Bitcoin block #{b}.', { d: fmtDate(st.bitcoin.time), b: st.bitcoin.height });
  return h('aside', { class: 'detail' },
    preview,
    h('h2', { title: f.name }, f.name),
    h('p', { class: 'muted' }, `${fmtSize(f.size)} · ${t('modified {d}', { d: fmtDate(f.modified) })}`),
    h('p', { class: `status-line ${f.status}` }, what),
    st ? [
      h('div', { class: 'fp' },
        h('span', { class: 'muted' }, t('Fingerprint')),
        h('code', {}, st.sha256),
        h('button', { class: 'ghost small', onclick: () => navigator.clipboard.writeText(st.sha256).then(() => toast(t('Copied.'), 'ok')) }, t('Copy'))),
      h('div', { class: 'detail-actions' },
        h('button', { class: 'ghost small', onclick: () => downloadProof(art, f) }, t('Download proof (.ots)')),
        h('a', { class: 'ghost small button', href: VERIFY_URL, target: '_blank', rel: 'noopener' }, t('Check in Ask Carmen'))),
    ] : null,
    versions.length > 1 ? h('div', { class: 'versions' },
      h('h3', {}, tn(versions.length, '1 version', '{n} versions')),
      versions.map((s) => h('div', { class: 'version' },
        h('code', {}, s.sha256.slice(0, 10)),
        h('span', {}, fmtDate(s.sealedAt)),
        h('span', { class: 'muted' }, s.state === 'confirmed' ? `₿ #${s.bitcoin.height}` : t('waiting')),
        s.sha256 === st?.sha256 && f.status !== 'changed' ? h('span', { class: 'muted' }, t('this file'))
          : s.kept ? h('button', { class: 'ghost small', title: t('Download the copy kept of this version'), onclick: () => downloadVersion(art, s) }, '↓')
            : h('span', { class: 'muted', title: t('This version was saved over and no copy was kept: only its proof remains.') }, t('gone'))))) : null);
}

function vaultScreen(app) {
  let main;
  if (!state.view) {
    main = h('section', { class: 'main' }, h('div', { class: 'empty-vault' },
      h('h1', {}, t('Your vault is empty')),
      h('p', {}, t('Make one folder per work. Put its sketches, drafts, project files and finals inside.')),
      h('button', { class: 'primary', onclick: newArtwork }, '＋ ' + t('New work'))));
  } else if (state.view === '#loose') main = looseView();
  else if (state.view === '#trash') main = trashView();
  else main = isProject(currentArt()) ? projectView(currentArt()) : artworkView(currentArt());

  const body = h('div', { class: 'body' }, sidebar(), main, detailPanel());
  body.addEventListener('dragover', (e) => {
    if (e.dataTransfer.types.includes('Files') && currentArt() && !isProject(currentArt())) { e.preventDefault(); body.classList.add('dropping'); }
  });
  body.addEventListener('dragleave', (e) => { if (e.target === body || !body.contains(e.relatedTarget)) body.classList.remove('dropping'); });
  body.addEventListener('drop', (e) => {
    if (!e.dataTransfer.types.includes('Files') || isProject(currentArt())) return;
    e.preventDefault(); body.classList.remove('dropping');
    const files = [...e.dataTransfer.items].filter((i) => i.kind === 'file' && (!i.webkitGetAsEntry || i.webkitGetAsEntry()?.isFile)).map((i) => i.getAsFile());
    const skipped = e.dataTransfer.items.length - files.length;
    if (skipped) toast(t('Folders can\'t be dropped in yet: add their files instead.'), 'info');
    addFiles(files);
  });
  app.replaceChildren(...[topbar(), body, state.busy ? busyBox() : null].filter(Boolean));
}

function render() {
  const app = $('#app');
  document.documentElement.lang = getLang();
  if (!state.root || !state.scan) renderWelcome(app);
  else vaultScreen(app);
}

// ---------- keyboard ----------

addEventListener('keydown', (e) => {
  if (!state.root || e.target.closest?.('input, textarea, .modal')) return;
  const files = currentFiles();
  if (isProject(currentArt())) { // a project's files are managed in its own tools
    if (e.key === 'Escape' && state.selected.size) { state.selected.clear(); render(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && totalNew()) { e.preventDefault(); sealAll(); }
    return;
  }
  if (e.key === 'Delete' && state.selected.size) { e.preventDefault(); trashSelected(); }
  else if (e.key === 'F2' && state.selected.size === 1 && state.view !== '#loose') { e.preventDefault(); renameSelected(); }
  else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a' && files.length) { e.preventDefault(); state.selected = new Set(files.map((f) => f.name)); render(); }
  else if (e.key === 'Escape' && state.selected.size) { state.selected.clear(); render(); }
  else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && totalNew()) { e.preventDefault(); sealAll(); }
});

// Notice changes made in other apps when she comes back to this tab.
addEventListener('focus', () => {
  if (!state.root || state.busy) return;
  if (state.scan?.artworks.some((a) => a.project && a.project.files.length > BIG_PROJECT)) return; // use ↻
  rescan();
});
addEventListener('online', () => checkConfirmations({ quiet: true }));
setInterval(() => checkConfirmations({ quiet: true }), 10 * 60 * 1000);

// Test hook for tools/smoke.mjs: a folder picker can't be clicked headless,
// so local runs with ?opfs open the browser's private storage as the vault.
if (location.hostname === '127.0.0.1' && new URLSearchParams(location.search).has('opfs')) {
  window.__cp = { openOpfs: async () => openVault(await navigator.storage.getDirectory()), state, AUTO };
}

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('../sw.js').catch(() => { /* offline support is a bonus */ });
}

render();
