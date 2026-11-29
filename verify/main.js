// Ask Carmen: check a Cloverprint (or any OpenTimestamps) proof.
// Nothing is uploaded. The file is fingerprinted here; only block lookups and
// calendar lookups go out.
import * as ots from '../lib/ots.js';
import { sha256Blob, toHex, fromHex } from '../lib/sha256.js';
import { thumbnailUrl } from '../lib/preview.js';
import { t, tn, getLang, setLang } from '../lib/i18n.js';
import { h, $, brand, download, fmtDate, fmtSize } from '../lib/dom.js';

const APP_URL = new URL('../app/', location.href).href;
let results = null; // { items, trail, chain }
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
  const proofs = [], arts = [];
  let trail = null;
  for (const { file, path } of list) {
    const name = file.name.toLowerCase();
    if (name.startsWith('.') || name === 'desktop.ini' || name === 'thumbs.db') continue;
    if (name.endsWith('.ots')) proofs.push({ file, path });
    else if (name === 'trail.json' && /(^|\/)cloverprint\/trail\.json$/i.test(path)) {
      try {
        const j = JSON.parse(await file.text());
        if (j.format === 'cloverprint-trail') trail = j;
      } catch { /* not a trail */ }
    } else if (!/(^|\/)cloverprint\//i.test(path) && name !== 'notes.md') arts.push({ file, path });
  }

  // Fingerprint the art files.
  const byDigest = new Map();
  let i = 0;
  for (const a of arts) {
    busy = t('Fingerprinting {name} ({i} of {n})', { name: a.file.name, i: ++i, n: arts.length }); render();
    a.sha = toHex(await sha256Blob(a.file));
    if (!byDigest.has(a.sha)) byDigest.set(a.sha, a);
  }

  // Read the proofs and pair them with files.
  const items = [];
  const seen = new Set();
  for (const p of proofs) {
    const item = { proofName: p.path };
    try {
      const parsed = ots.parseDetached(new Uint8Array(await p.file.arrayBuffer()));
      item.sha = toHex(parsed.fileDigest);
      item.timestamp = parsed.timestamp;
      item.art = byDigest.get(item.sha) || null;
      if (item.art) seen.add(item.sha);
    } catch (e) {
      item.error = e.message || String(e);
    }
    items.push(item);
  }
  for (const a of arts) if (!seen.has(a.sha)) items.push({ art: a, sha: a.sha, noProof: true });

  // Check each proof against Bitcoin.
  i = 0;
  const withProof = items.filter((x) => x.timestamp);
  for (const item of withProof) {
    busy = t('Checking proof {i} of {n} against Bitcoin…', { i: ++i, n: withProof.length }); render();
    let s = ots.summarize(item.timestamp);
    if (!s.bitcoin.length && s.pending.length) {
      try {
        const up = await ots.upgrade(item.timestamp);
        if (up.changed) { item.upgraded = true; s = ots.summarize(item.timestamp); }
      } catch { /* offline: report as pending */ }
    }
    item.summary = s;
    if (s.bitcoin.length) {
      const checks = await ots.verifyBitcoin(item.timestamp);
      const good = checks.filter((c) => c.ok).sort((a, b) => a.time - b.time)[0];
      if (good) item.verdict = { ok: true, ...good };
      else item.verdict = { ok: false, error: checks.map((c) => c.error).filter(Boolean)[0] || t('No Bitcoin attestation could be checked.') };
    } else if (s.pending.length) {
      item.verdict = { pending: true };
    } else {
      item.verdict = { ok: false, error: t('This proof has no attestation Cloverprint can check.') };
    }
  }

  // The trail: order, and each stage's link to the one before.
  let chain = null;
  if (trail) {
    const bySha = new Map(items.filter((x) => x.sha).map((x) => [x.sha, x]));
    chain = trail.stages.map((st, idx) => {
      const item = bySha.get(st.sha256);
      let link = null;
      if (idx > 0 && item?.timestamp) {
        const first = [...item.timestamp.ops.values()][0];
        const arg = first && first.op.tag === ots.OP.APPEND ? first.op.arg : null;
        link = !!(arg && arg.length === 48 && st.prev && toHex(arg.slice(16)) === st.prev);
      }
      return { stage: st, item, link };
    });
  }
  const order = new Map((trail?.stages || []).map((s, i) => [s.sha256, i]));
  const key = (x) => (order.has(x.sha) ? order.get(x.sha) : 1e6);
  items.sort((a, b) => key(a) - key(b) || String(a.art?.path || a.proofName).localeCompare(String(b.art?.path || b.proofName)));
  busy = null;
  results = { items, trail, chain };
  render();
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
  h('p', { class: 'dz-title' }, t('Drop the artwork and its proof here')),
  h('p', { class: 'muted' }, t('A file plus its .ots proof, or a whole artwork folder from Cloverprint.')),
  h('div', { class: 'dz-buttons' },
    h('button', { class: 'primary', onclick: () => fileInput.click() }, t('Choose files')),
    h('button', { class: 'ghost', onclick: () => dirInput.click() }, t('Choose a folder'))),
  fileInput, dirInput);
  return zone;
}

function verdictBox(item) {
  if (item.error) return h('div', { class: 'verdict bad' }, h('strong', {}, '✗ ' + t('This isn\'t a readable proof.')), ' ', item.error);
  if (item.noProof) {
    return h('div', { class: 'verdict none' }, h('strong', {}, t('No proof for this file.')), ' ',
      t('If the file was edited, even re-saved with changes, its fingerprint changes and the old proof no longer matches.'));
  }
  const v = item.verdict;
  const fileLine = item.art
    ? null
    : h('p', { class: 'muted' }, t('The file this proof is for wasn\'t included, so this only shows the proof is genuine. Add the file to check it matches.'));
  if (v.ok) {
    return h('div', { class: 'verdict good' },
      h('strong', {}, item.art ? '✓ ' + t('This exact file existed by {d}.', { d: fmtDate(v.time) }) : '✓ ' + t('This proof is genuine: its file existed by {d}.', { d: fmtDate(v.time) })),
      h('p', {}, t('Anchored in Bitcoin block #{b}. {a} of {n} independent block explorers agree. Block times can be off by up to two hours.', { b: v.height, a: v.agreed, n: v.asked })),
      fileLine);
  }
  if (v.pending) {
    return h('div', { class: 'verdict wait' },
      h('strong', {}, '⏳ ' + t('Sealed recently, waiting for Bitcoin.')),
      h('p', {}, t('The timestamp servers received it, but it isn\'t in a Bitcoin block yet. That usually takes a few hours. Check again later.')),
      fileLine);
  }
  return h('div', { class: 'verdict bad' }, h('strong', {}, '✗ ' + t('This proof doesn\'t check out.')), ' ', v.error);
}

function itemCard(item) {
  const img = h('div', { class: 'thumb small' }, item.art ? '…' : '?');
  if (item.art) thumbnailUrl(item.art.file).then((r) => { img.replaceChildren(r.url ? h('img', { src: r.url, alt: '' }) : (item.art.file.name.split('.').pop() || '').toUpperCase()); });
  return h('div', { class: 'result' },
    img,
    h('div', { class: 'result-body' },
      h('h3', {}, item.art ? item.art.path : item.proofName),
      item.art ? h('p', { class: 'muted' }, fmtSize(item.art.file.size)) : null,
      verdictBox(item),
      item.sha ? h('p', { class: 'fp' }, h('span', { class: 'muted' }, t('Fingerprint') + ' '), h('code', {}, item.sha)) : null,
      item.upgraded ? h('button', {
        class: 'ghost small',
        onclick: () => download(ots.serializeDetached(fromHex(item.sha), item.timestamp), item.proofName.split('/').pop()),
      }, t('Download the completed proof')) : null));
}

function chainView() {
  const { chain, trail } = results;
  return h('section', { class: 'chain' },
    h('h2', {}, t('The trail of "{name}"', { name: trail.artwork })),
    h('p', { class: 'muted' }, t('Each stage was sealed in this order. A thief only has the final; the artist has every stage before it.')),
    h('ol', {}, chain.map(({ stage, item, link }, i) => {
      const v = item?.verdict;
      const state = !item ? t('proof not included')
        : v?.ok ? '✓ ' + t('existed by {d}', { d: fmtDate(v.time) })
          : v?.pending ? '⏳ ' + t('waiting for Bitcoin') : '✗ ' + t('does not check out');
      return h('li', { class: v?.ok ? 'good' : v?.pending ? 'wait' : 'none' },
        h('span', { class: 'stage-name' }, stage.name),
        h('span', { class: 'muted' }, state),
        i > 0 && link !== null ? h('span', { class: link ? 'link-ok' : 'link-bad' }, link ? t('links to the stage before ✓') : t('does not link to the stage before')) : null,
        item && !item.art ? h('span', { class: 'muted' }, t('(file not included)')) : null);
    })));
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
    h('p', { class: 'lede' }, t('Check when an artwork existed. Your files stay on this device: they are fingerprinted here, never uploaded.')),
    busy ? h('div', { class: 'busy-inline' }, busy) : dropZone(),
    results ? [
      results.chain ? chainView() : null,
      h('section', { class: 'results' }, results.items.length ? results.items.map(itemCard) : h('p', {}, t('No files to check.'))),
      h('button', { class: 'ghost', onclick: () => { results = null; render(); } }, t('Check something else')),
    ] : null,
    h('section', { class: 'explain' },
      h('h2', {}, t('What a proof means')),
      h('ul', {},
        h('li', {}, t('A ✓ means this exact file, byte for byte, existed by that date. Changing even one pixel gives a different fingerprint.')),
        h('li', {}, t('It does not prove who made it. A trail of earlier sketches and drafts, each sealed before the final, is what makes it strong evidence of authorship.')),
        h('li', {}, t('It is not a copyright registration. How much it counts in a dispute depends on the country.')),
        h('li', {}, t('You don\'t have to trust Cloverprint: proofs are standard OpenTimestamps files, checkable with the official tools.'))))));
}

render();
