// Ask Carmen: check a Cloverprint (or any OpenTimestamps) proof.
// Nothing is uploaded. Files are fingerprinted here; only block lookups and
// calendar lookups go out. The checking itself lives in lib/check.js, shared
// with the command line.
import * as ots from '../lib/ots.js';
import { fromHex } from '../lib/sha256.js';
import { checkFiles, lookalikeSets } from '../lib/check.js';
import { thumbnailUrl, previewOf, kindOf, ext } from '../lib/preview.js';
import { findLookalikes, signatureOfBlob, LIKELY } from '../lib/lookalike.js';
import { t, tn, getLang, setLang } from '../lib/i18n.js';
import { h, $, brand, download, fmtDate, fmtSize } from '../lib/dom.js';

const APP_URL = new URL('../app/', location.href).href;
let results = null; // { items, works, look? }
let busy = null;

// ---------- collecting dropped files ----------

async function entriesToFiles(entry, path = '') {
  if (entry.isFile) {
    const file = await new Promise((res, rej) => entry.file(res, rej));
    return [{ file, path: path + file.name }];
  }
  const reader = entry.createReader();
  const all = [];
  for (;;) {
    const batch = await new Promise((res, rej) => reader.readEntries(res, rej));
    if (!batch.length) break;
    for (const e of batch) all.push(...await entriesToFiles(e, path + entry.name + '/'));
  }
  return all;
}

async function filesFromDrop(dt) {
  const items = [...dt.items].filter((i) => i.kind === 'file');
  const entries = items.map((i) => i.webkitGetAsEntry?.()).filter(Boolean);
  if (entries.length) return (await Promise.all(entries.map((e) => entriesToFiles(e)))).flat();
  return [...dt.files].map((file) => ({ file, path: file.name }));
}

// ---------- checking ----------

async function check(list) {
  busy = t('Reading files…'); render();
  try {
    results = await checkFiles(list, {
      onProgress: (p) => {
        if (p.phase === 'hash') busy = t('Fingerprinting {name} ({i} of {n})', { name: p.name, i: p.i, n: p.n });
        else if (p.phase === 'verify') busy = t('Checking proof {i} of {n} against Bitcoin…', { i: p.i, n: p.n });
        else busy = t('Reading files…');
        render();
      },
    });
  } catch (e) {
    results = { items: [{ proofName: t('These files'), error: e.message || String(e) }], works: [] };
  }
  busy = null;
  render();
  lookForCopies(results).catch(() => { results.look = null; render(); });
}

// ---------- look-alikes: a picture that was saved again ----------

// A copy that was resized, cropped or recompressed has a new fingerprint, so
// no proof matches it. Pictures without a proof are compared, by eye as it
// were, with the pictures that have one. See lib/lookalike.js.
const MAX_UNKNOWN = 20, MAX_KNOWN = 400;
const isPicture = (name) => (kindOf(name) === 'image' && ext(name) !== 'svg') || kindOf(name) === 'zipped';
async function pictureOf(file) {
  const p = await previewOf(file);
  return p.kind === 'image' ? signatureOfBlob(p.blob) : null;
}

async function lookForCopies(mine) {
  const sets = lookalikeSets(mine);
  const unknown = sets.unknown.filter((x) => isPicture(x.art.file.name));
  const known = sets.known.filter((k) => isPicture(k.art.file.name));
  if (!unknown.length) return;
  const u = unknown.slice(0, MAX_UNKNOWN), k = known.slice(0, MAX_KNOWN);
  mine.look = { known: k.length, done: !k.length, capped: u.length < unknown.length || k.length < known.length };
  for (const x of u) x.compared = true;
  if (results === mine) render();
  if (!k.length) return;
  const found = await findLookalikes(u, k, {
    read: (x) => pictureOf(x.art.file),
    onProgress: (p) => {
      const el = $('#looking');
      if (el && results === mine) el.textContent = t('Looking for pictures that look alike… {i} of {n}', p);
    },
  });
  for (const [item, match] of found) item.lookalike = match;
  mine.look.done = true;
  if (results === mine) render();
}

// ---------- rendering ----------

function langToggle() {
  return h('button', { class: 'ghost small', onclick: () => { setLang(getLang() === 'es' ? 'en' : 'es'); render(); } },
    getLang() === 'es' ? 'English' : 'Español');
}

function dropZone() {
  const fileInput = h('input', { type: 'file', multiple: true, style: { display: 'none' } });
  const dirInput = h('input', { type: 'file', webkitdirectory: true, style: { display: 'none' } });
  const go = (input) => () => {
    check([...input.files].map((file) => ({ file, path: file.webkitRelativePath || file.name })));
  };
  fileInput.addEventListener('change', go(fileInput));
  dirInput.addEventListener('change', go(dirInput));
  const zone = h('div', {
    class: 'dropzone',
    ondragover: (e) => { e.preventDefault(); zone.classList.add('over'); },
    ondragleave: () => zone.classList.remove('over'),
    ondrop: async (e) => { e.preventDefault(); zone.classList.remove('over'); check(await filesFromDrop(e.dataTransfer)); },
  },
  h('p', { class: 'dz-title' }, t('Drop the work and its proof here')),
  h('p', { class: 'muted' }, t('A file plus its .ots proof, or a whole folder sealed with Cloverprint: an artwork, a game, a repository.')),
  h('div', { class: 'dz-buttons' },
    h('button', { class: 'primary', onclick: () => fileInput.click() }, t('Choose files')),
    h('button', { class: 'ghost', onclick: () => dirInput.click() }, t('Choose a folder'))),
  fileInput, dirInput);
  return zone;
}

function why(v) {
  if (v.error) return v.error;
  return v.code === 'no-attestation' ? t('This proof has no attestation Cloverprint can check.') : t('No Bitcoin attestation could be checked.');
}

const blockLine = (v) => t('Anchored in Bitcoin block #{b}. {a} of {n} independent block explorers agree. Block times can be off by up to two hours.', { b: v.height, a: v.agreed, n: v.asked });
const waitBox = (extra) => h('div', { class: 'verdict wait' },
  h('strong', {}, '⏳ ' + t('Sealed recently, waiting for Bitcoin.')),
  h('p', {}, t('The timestamp servers received it, but it isn\'t in a Bitcoin block yet. That usually takes a few hours. Check again later.')),
  extra);

// The name a sealed file goes by: a kept copy of an earlier version is
// stored under its fingerprint, so it is called by the name it was sealed as.
const nameOf = (art, item) => (art.kept && item?.stage ? item.stage.name : art.path);

// A picture, shown whole, with a frame around the part that matters.
function lookPicture(file, caption, box) {
  const pic = h('div', { class: 'look-pic' });
  thumbnailUrl(file).then((r) => {
    if (!r.url) return;
    pic.append(h('img', { src: r.url, alt: '' }));
    if (box) {
      pic.append(h('div', {
        class: 'look-frame',
        style: { left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${box.w * 100}%`, height: `${box.h * 100}%` },
      }));
    }
  });
  return h('figure', {}, pic, h('figcaption', {}, caption));
}

function lookBox(item) {
  const m = item.lookalike;
  const name = nameOf(m.known.art, m.known.item);
  const v = m.known.item.verdict;
  const how = m.kind === 'same' ? t('It looks like the same picture as "{name}", saved again.', { name })
    : m.kind === 'part' ? t('It looks like a part of "{name}": a cropped copy.', { name })
      : t('"{name}" appears inside it, as in a screenshot or a framed copy.', { name });
  return h('div', { class: 'verdict look' },
    h('strong', {}, t('No proof for this exact file, but it looks like one that has a proof.')),
    h('p', {}, how, m.mirrored ? ' ' + t('It is mirrored.') : null),
    h('p', {}, v.ok
      ? t('"{name}" existed by {d}.', { name, d: fmtDate(v.time) })
      : t('"{name}" is sealed and waiting for Bitcoin.', { name })),
    h('div', { class: 'look-pair' },
      lookPicture(item.art.file, t('This file'), m.kind === 'inside' ? m.box : null),
      lookPicture(m.known.art.file, t('Has a proof'), m.kind === 'part' ? m.box : null)),
    h('p', {}, t('Likeness: {p}%.', { p: Math.min(99, Math.round(m.score * 100)) }), ' ',
      m.score >= LIKELY ? null : t('They share most of their shapes but not all: it could also be a variant or a redrawing.') + ' ',
      t('Cloverprint compared small grey copies of the two pictures. That is a pointer, not a proof: compare them yourself. The proof is the sealed file and its date.')));
}

function verdictBox(item) {
  if (item.error) return h('div', { class: 'verdict bad' }, h('strong', {}, '✗ ' + t('This isn\'t a readable proof.')), ' ', item.error);
  if (item.lookalike) return lookBox(item);
  if (item.noProof) {
    const look = results?.look;
    return h('div', { class: 'verdict none' }, h('strong', {}, t('No proof for this file.')), ' ',
      t('If the file was edited, even re-saved with changes, its fingerprint changes and the old proof no longer matches.'),
      !item.compared || !look?.done ? null
        : h('p', {}, look.known
          ? tn(look.known, 'It doesn\'t look like the sealed picture here either.', 'It doesn\'t look like any of the {n} sealed pictures here either.')
          : t('Is it a copy of a picture you sealed: resized, cropped, saved again? Drop it here together with the sealed folder, and Carmen will look for the picture it was made from.')));
  }
  const v = item.verdict;
  const fileLine = item.art
    ? null
    : h('p', { class: 'muted' }, t('The file this proof is for wasn\'t included, so this only shows the proof is genuine. Add the file to check it matches.'));
  if (v.ok) {
    return h('div', { class: 'verdict good' },
      h('strong', {}, item.art ? '✓ ' + t('This exact file existed by {d}.', { d: fmtDate(v.time) }) : '✓ ' + t('This proof is genuine: its file existed by {d}.', { d: fmtDate(v.time) })),
      h('p', {}, blockLine(v)),
      fileLine);
  }
  if (v.pending) return waitBox(fileLine);
  return h('div', { class: 'verdict bad' }, h('strong', {}, '✗ ' + t('This proof doesn\'t check out.')), ' ', why(v));
}

const proofButton = (item, name) => (item.upgraded ? h('button', {
  class: 'ghost small',
  onclick: () => download(ots.serializeDetached(fromHex(item.sha), item.timestamp), name),
}, t('Download the completed proof')) : null);

function itemCard(item) {
  if (item.snapshot) return snapshotCard(item);
  const img = h('div', { class: 'thumb small' }, item.art ? '…' : '?');
  if (item.art) thumbnailUrl(item.art.file).then((r) => { img.replaceChildren(r.url ? h('img', { src: r.url, alt: '' }) : (item.art.file.name.split('.').pop() || '').toUpperCase()); });
  return h('div', { class: 'result' },
    img,
    h('div', { class: 'result-body' },
      h('h3', {}, item.art ? nameOf(item.art, item) : item.proofName),
      item.art ? h('p', { class: 'muted' }, fmtSize(item.art.file.size),
        item.art.kept ? ' · ' + t('an earlier version, kept by Cloverprint') : null) : null,
      verdictBox(item),
      item.sha ? h('p', { class: 'fp' }, h('span', { class: 'muted' }, t('Fingerprint') + ' '), h('code', {}, item.sha)) : null,
      proofButton(item, (item.proofName || 'proof.ots').split('/').pop())));
}

// ---------- a snapshot: one proof for a whole folder ----------

// How the files that were dropped compare with the list that was sealed.
function filesBox(item) {
  const f = item.files;
  const none = !f.matched && !f.changed.length;
  if (f.matched === f.total) {
    return h('div', { class: 'verdict good' }, h('strong', {}, '✓ ' + tn(f.total, 'The 1 file here matches the list, byte for byte.', 'All {n} files here match the list, byte for byte.')));
  }
  if (none) {
    return h('div', { class: 'verdict none' }, h('strong', {}, t('The project\'s files weren\'t included.')), ' ',
      t('So this only shows the list is genuine. Add the project folder to check its files against the list.'));
  }
  const rows = [...f.changed.map((p) => ['~', p]), ...f.missing.map((p) => ['−', p])];
  return h('div', { class: 'verdict none' },
    h('strong', {}, t('{m} of {n} files here match the list.', { m: f.matched, n: f.total })), ' ',
    [f.changed.length ? tn(f.changed.length, '1 is different.', '{n} are different.') : null,
      f.missing.length ? tn(f.missing.length, '1 is not here.', '{n} are not here.') : null].filter(Boolean).join(' '),
    h('p', {}, item.snapshot.latest
      ? t('A file that differs was changed after this snapshot was sealed, or is not the file that was sealed.')
      : t('That is normal for an earlier snapshot: the project moved on. To check it fully, use the files as they were then.')),
    h('details', {}, h('summary', {}, t('Show them')),
      h('ul', { class: 'diff-list' }, rows.slice(0, 200).map(([sign, p]) => h('li', {}, h('span', { class: 'sign' }, sign), ' ', p))),
      rows.length > 200 ? h('p', {}, t('…and {n} more.', { n: rows.length - 200 })) : null));
}

function snapshotCard(item) {
  const m = item.snapshot.manifest;
  const n = item.files.total;
  let box;
  if (item.noProof) {
    box = h('div', { class: 'verdict none' }, h('strong', {}, t('No proof for this file list.')), ' ',
      t('A list is only evidence together with its .ots proof. If the list was edited, its fingerprint changed and the proof no longer matches.'));
  } else if (item.verdict.ok) {
    box = h('div', { class: 'verdict good' },
      h('strong', {}, '✓ ' + tn(n, 'This exact list of 1 file existed by {d}.', 'This exact list of {n} files existed by {d}.', { d: fmtDate(item.verdict.time) })),
      h('p', {}, blockLine(item.verdict)));
  } else if (item.verdict.pending) box = waitBox(null);
  else box = h('div', { class: 'verdict bad' }, h('strong', {}, '✗ ' + t('This proof doesn\'t check out.')), ' ', why(item.verdict));
  return h('div', { class: 'result' },
    h('div', { class: 'thumb small' }, '▦'),
    h('div', { class: 'result-body' },
      h('h3', {}, t('Snapshot of "{name}"', { name: m.work })),
      h('p', { class: 'muted' }, `${tn(n, '1 file', '{n} files')} · ${fmtSize(m.bytes)}`),
      box,
      filesBox(item),
      m.git ? h('p', { class: 'fp' },
        h('span', { class: 'muted' }, t('Git commit') + ' '), h('code', {}, m.git.commit),
        h('span', { class: 'muted' }, ' ' + t('The list names this commit, and a commit id covers all the history behind it.'))) : null,
      h('p', { class: 'fp' }, h('span', { class: 'muted' }, t('Fingerprint of the file list') + ' '), h('code', {}, item.sha)),
      proofButton(item, `${item.sha}.sha256.ots`)));
}

// ---------- a trail: the stages of one work, in order ----------

function chainView(work) {
  return h('section', { class: 'chain' },
    h('h2', {}, t('The trail of "{name}"', { name: work.title })),
    h('p', { class: 'muted' }, t('Each stage was sealed in this order. A copier only has the finished thing; its maker has every stage before it.')),
    h('ol', {}, work.chain.map(({ stage, item, link }, i) => {
      const v = item?.verdict;
      const state = !item ? t('proof not included')
        : v?.ok ? '✓ ' + t('existed by {d}', { d: fmtDate(v.time) })
          : v?.pending ? '⏳ ' + t('waiting for Bitcoin') : '✗ ' + t('does not check out');
      const name = stage.kind === 'snapshot'
        ? tn(stage.files, 'Snapshot of 1 file', 'Snapshot of {n} files') + (stage.git?.commit ? ` · ${stage.git.commit.slice(0, 10)}` : '')
        : stage.name;
      return h('li', { class: v?.ok ? 'good' : v?.pending ? 'wait' : 'none' },
        h('span', { class: 'stage-name' }, name),
        h('span', { class: 'muted' }, state),
        i > 0 && link !== null ? h('span', { class: link === true ? 'link-ok' : link ? 'muted' : 'link-bad' },
          link === true ? t('links to the stage before ✓') : link ? t('follows a stage that is not in this trail') : t('does not link to the stage before')) : null,
        item && !item.art && !item.snapshot ? h('span', { class: 'muted' }, t('(file not included)')) : null);
    })),
    work.unlisted ? h('p', { class: 'muted' }, tn(work.unlisted, '1 other file in this folder was never part of a snapshot, so it wasn\'t checked.', '{n} other files in this folder were never part of a snapshot, so they weren\'t checked.')) : null);
}

function render() {
  document.documentElement.lang = getLang();
  $('#app').replaceChildren(h('main', { class: 'carmen' },
    h('header', { class: 'carmen-head' },
      brand('../'),
      h('div', { class: 'spacer' }),
      h('a', { href: APP_URL, class: 'ghost small button' }, t('Open the app')),
      langToggle()),
    h('h1', {}, t('Ask Carmen')),
    h('p', { class: 'lede' }, t('Check when a work existed. Your files stay on this device: they are fingerprinted here, never uploaded.')),
    busy ? h('div', { class: 'busy-inline' }, busy) : dropZone(),
    results ? [
      results.works.filter((w) => w.chain).map(chainView),
      results.look && !results.look.done ? h('div', { class: 'busy-inline', id: 'looking' }, t('Looking for pictures that look alike…')) : null,
      results.look?.done && results.look.capped ? h('p', { class: 'muted' }, t('There were too many pictures to compare them all, so only some were compared.')) : null,
      // A look-alike is what the person came for: it goes first.
      h('section', { class: 'results' }, results.items.length
        ? [...results.items].sort((a, b) => !!b.lookalike - !!a.lookalike).map(itemCard)
        : h('p', {}, t('No files to check.'))),
      h('button', { class: 'ghost', onclick: () => { results = null; render(); } }, t('Check something else')),
    ] : null,
    h('section', { class: 'explain' },
      h('h2', {}, t('What a proof means')),
      h('ul', {},
        h('li', {}, t('A ✓ means this exact file, byte for byte, existed by that date. Changing even one pixel or one letter gives a different fingerprint.')),
        h('li', {}, t('A snapshot is one proof for a whole folder: a list of every file and its fingerprint. A ✓ on the list covers every file that matches it.')),
        h('li', {}, t('A copy that was resized, cropped or saved again has a different fingerprint, so no proof matches it. Drop it together with the sealed original and Carmen points out which sealed picture it looks like. A likeness is a pointer, not a proof.')),
        h('li', {}, t('It does not prove who made it. A trail of earlier sketches, drafts and snapshots, each sealed before the final, is what makes it strong evidence of authorship.')),
        h('li', {}, t('It is not a copyright registration. How much it counts in a dispute depends on the country.')),
        h('li', {}, t('You don\'t have to trust Cloverprint: proofs are standard OpenTimestamps files, checkable with the official tools.'))))));
}

render();
