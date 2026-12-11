// Boot Cloverprint in headless Chrome and check the real thing works:
// modules load under the CSP, a vault opens, sealing reaches the real
// calendars (CORS included), and Ask Carmen verifies a real Bitcoin proof.
//
//   node tools/smoke.mjs            run the checks
//   node tools/smoke.mjs --shots    also save screenshots to scratch/
//
// Zero dependencies: Node 24's fetch + WebSocket drive Chrome over CDP.
// NOTE: this stamps a few random test files on the public calendars.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findChrome, sandboxFlags } from './cdp.mjs';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const SHOTS = process.argv.includes('--shots');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.json': 'application/json' };

// --- static server on a free port ---
const server = createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p.endsWith('/')) p += 'index.html';
  const file = join(ROOT, p);
  if (!file.startsWith(ROOT) || !existsSync(file)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  res.end(readFileSync(file));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const ORIGIN = `http://127.0.0.1:${server.address().port}`;

// --- chrome on its own profile; port read from the profile, never guessed ---
const CHROME = findChrome();
if (!CHROME) { console.error('Chrome not found. Set CHROME to the path of a Chrome or Chromium binary.'); process.exit(2); }
const profile = mkdtempSync(join(tmpdir(), 'cloverprint-smoke-'));
const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, ...sandboxFlags(),
  '--no-first-run', '--no-default-browser-check', '--mute-audio', '--window-size=1400,900',
  '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', 'about:blank'], { stdio: 'ignore' });

let ws;
const cleanup = () => { try { ws?.close(); } catch {} try { chrome.kill(); } catch {} server.close(); setTimeout(() => { try { rmSync(profile, { recursive: true, force: true }); } catch {} }, 500); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let portFile;
for (let i = 0; i < 100; i++) {
  const f = join(profile, 'DevToolsActivePort');
  if (existsSync(f)) { portFile = readFileSync(f, 'utf8').trim().split('\n'); if (portFile.length >= 2) break; }
  await sleep(100);
}
if (!portFile) { console.error('Chrome never wrote DevToolsActivePort'); cleanup(); process.exit(2); }
ws = new WebSocket(`ws://127.0.0.1:${portFile[0]}${portFile[1]}`);
await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });

let id = 0;
const pending = new Map();
const listeners = [];
ws.onmessage = (m) => {
  const msg = JSON.parse(m.data);
  if (msg.id && pending.has(msg.id)) { const { res, rej } = pending.get(msg.id); pending.delete(msg.id); msg.error ? rej(new Error(msg.error.message)) : res(msg.result); }
  else for (const l of listeners) l(msg);
};
const send = (method, params = {}, sessionId) => new Promise((res, rej) => {
  const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params, sessionId }));
});

const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
const S = (m, p) => send(m, p, sessionId);
await S('Runtime.enable'); await S('Page.enable'); await S('Log.enable'); await S('Network.enable');

const problems = [];
listeners.push((msg) => {
  if (msg.method === 'Runtime.exceptionThrown') problems.push('exception: ' + (msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text));
  if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') problems.push('log: ' + msg.params.entry.text + ' ' + (msg.params.entry.url || ''));
  if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') problems.push('console: ' + msg.params.args.map((a) => a.value ?? a.description).join(' '));
  if (msg.method === 'Network.responseReceived' && msg.params.response.status >= 400 && !/\/timestamp\//.test(msg.params.response.url)) problems.push(`HTTP ${msg.params.response.status} ${msg.params.response.url}`);
});

const evaluate = async (expr) => {
  const r = await S('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
};
async function until(expr, ms = 30000, label = expr) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await evaluate(expr).catch(() => null);
    if (v) return v;
    if (Date.now() > end) throw new Error('timed out waiting for: ' + label);
    await sleep(250);
  }
}
async function goto(url) {
  await S('Page.navigate', { url });
  await until('document.readyState === "complete"', 15000, 'page load');
}
async function shot(name) {
  if (!SHOTS) return;
  mkdirSync(join(ROOT, 'scratch'), { recursive: true });
  const { data } = await S('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(ROOT, 'scratch', name), Buffer.from(data, 'base64'));
  console.log('  saved scratch/' + name);
}

const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok }); console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ' - ' + detail : ''}`); };

try {
  // 1. Welcome screen renders in English and Spanish.
  await goto(`${ORIGIN}/app/?opfs`);
  await until('document.querySelector(".welcome h1")', 10000, 'welcome screen');
  check('welcome screen renders', true, await evaluate('document.querySelector(".welcome h1").textContent'));
  await shot('01-welcome.png');

  // 2. Build a small vault in private storage: two artworks, real PNGs.
  await evaluate(`(async () => {
    const root = await navigator.storage.getDirectory();
    for await (const [n] of root.entries()) await root.removeEntry(n, { recursive: true });
    const png = async (hue, label) => {
      const c = new OffscreenCanvas(600, 600); const g = c.getContext('2d');
      g.fillStyle = 'hsl(' + hue + ' 50% 80%)'; g.fillRect(0, 0, 600, 600);
      g.fillStyle = '#223'; g.font = 'bold 64px sans-serif'; g.fillText(label, 60, 320);
      g.strokeStyle = '#223'; g.lineWidth = 8; g.beginPath(); g.arc(300, 300, 180 - hue / 4, 0, 6.28); g.stroke();
      return c.convertToBlob({ type: 'image/png' });
    };
    const put = async (dir, name, blob) => { const f = await dir.getFileHandle(name, { create: true }); const w = await f.createWritable(); await w.write(blob); await w.close(); };
    const mq = await root.getDirectoryHandle('Moth Queen', { create: true });
    await put(mq, '01 thumbnail.png', await png(30, 'thumb ' + Math.random().toFixed(4)));
    await put(mq, '02 sketch.png', await png(90, 'sketch ' + Math.random().toFixed(4)));
    await put(mq, '03 final.png', await png(150, 'final ' + Math.random().toFixed(4)));
    const nm = await root.getDirectoryHandle('Night Market', { create: true });
    await put(nm, 'wip.png', await png(210, 'wip ' + Math.random().toFixed(4)));
    await put(root, 'loose.png', await png(300, 'loose'));
    return true;
  })()`);
  await evaluate('window.__cp.openOpfs()');
  await until('document.querySelector(".topbar")', 10000, 'vault screen');
  const sealLabel = await evaluate('document.querySelector(".topbar .primary").textContent');
  check('vault opens and counts new files', sealLabel.includes('4'), sealLabel);
  check('sidebar lists artworks + unsorted', (await evaluate('[...document.querySelectorAll(".side-item .side-name")].map(e=>e.textContent).join("|")')).includes('Unsorted'));
  await until('document.querySelectorAll(".tile img").length === 3', 10000, 'thumbnails');
  check('thumbnails render', true);

  // 3. Seal: real calendars, through the CSP, with CORS.
  await evaluate('document.querySelector(".topbar .primary").click()');
  const outcome = await until(`(() => { const t = document.querySelector('#toast.show'); return t && t.textContent; })()`, 60000, 'seal result');
  check('seal reaches the real calendars', /Sealed 4 files/.test(outcome), outcome);
  await until('document.querySelector(".topbar .primary")?.textContent.includes("Everything is sealed")', 10000, 'all sealed');
  const chips = await evaluate('[...document.querySelectorAll(".chip")].map(c=>c.textContent).join("|")');
  check('tiles show sealed and waiting', chips.split('|').every((c) => c.includes('waiting')), chips);
  const trail = await evaluate(`(async () => {
    const root = await navigator.storage.getDirectory();
    const d = await (await root.getDirectoryHandle('Moth Queen')).getDirectoryHandle('cloverprint');
    const t = JSON.parse(await (await (await d.getFileHandle('trail.json')).getFile()).text());
    const stamps = []; for await (const [n] of (await d.getDirectoryHandle('stamps')).entries()) stamps.push(n);
    return { stages: t.stages.length, chained: t.stages[1].prev === t.stages[0].sha256, stamps: stamps.length, calendars: t.stages[0].calendars.length };
  })()`);
  check('trail.json written with chained stages', trail.stages === 3 && trail.chained && trail.stamps === 3, JSON.stringify(trail));

  // 4. Select a file: detail panel shows the fingerprint.
  await evaluate('document.querySelector(".tile").click()');
  await until('document.querySelector(".detail code")', 5000, 'detail panel');
  check('detail panel shows fingerprint', /^[0-9a-f]{64}$/.test(await evaluate('document.querySelector(".detail code").textContent')));
  await sleep(400);
  await shot('02-vault-sealed.png');

  // 5. Rename keeps the seal.
  await evaluate(`(async () => {
    const V = await import('/lib/vault.js');
    await V.renameFile(window.__cp.state.root, 'Moth Queen', '02 sketch.png', '02 rough sketch.png');
  })()`);
  await evaluate('window.dispatchEvent(new Event("focus"))');
  await until('[...document.querySelectorAll(".tile-name")].some(e => e.textContent === "02 rough sketch.png")', 5000, 'renamed tile');
  const renamedChip = await evaluate('[...document.querySelectorAll(".tile")].find(t => t.querySelector(".tile-name").textContent === "02 rough sketch.png").querySelector(".chip").textContent');
  check('rename keeps the seal', renamedChip.includes('waiting'), renamedChip);

  // 6. Clover Card and process strip render without errors.
  const card = await evaluate(`(async () => {
    const { makeCard, makeStrip } = await import('/lib/card.js');
    const art = window.__cp.state.scan.artworks.find(a => a.name === 'Moth Queen');
    const c = await makeCard(art, location.origin + '/verify/');
    const s = await makeStrip(art);
    const fr = new FileReader();
    const url = await new Promise(r => { fr.onload = () => r(fr.result); fr.readAsDataURL(c); });
    window.__card = url;
    return [c.size, s.size];
  })()`);
  check('Clover Card and strip render', card[0] > 10000 && card[1] > 10000, `${card[0]} / ${card[1]} bytes`);
  if (SHOTS) {
    const b64 = (await evaluate('window.__card')).split(',')[1];
    writeFileSync(join(ROOT, 'scratch', '03-clover-card.png'), Buffer.from(b64, 'base64'));
    console.log('  saved scratch/03-clover-card.png');
  }

  // 7. A project: a whole folder (a small game, with a .git inside) sealed as one snapshot.
  await evaluate(`(async () => {
    const root = await navigator.storage.getDirectory();
    const put = async (dir, path, text) => {
      const parts = path.split('/'); const name = parts.pop();
      let d = dir; for (const p of parts) d = await d.getDirectoryHandle(p, { create: true });
      const f = await d.getFileHandle(name, { create: true }); const w = await f.createWritable(); await w.write(text); await w.close();
    };
    const g = await root.getDirectoryHandle('Moth Game', { create: true });
    await put(g, 'project.godot', 'config_version=5 ; ' + Math.random());
    await put(g, 'src/player.gd', 'extends CharacterBody2D');
    await put(g, 'README.md', '# Moth Game');
    await put(g, '.gitignore', 'export/\\n');
    await put(g, 'export/moth.exe', 'a build, left out by .gitignore');
    await put(g, '.git/HEAD', 'ref: refs/heads/main\\n');
    await put(g, '.git/refs/heads/main', '${'a'.repeat(40)}\\n');
    return true;
  })()`);
  await evaluate('window.dispatchEvent(new Event("focus"))');
  await until('[...document.querySelectorAll(".side-item .side-name")].some(e => e.textContent === "Moth Game")', 10000, 'project in the sidebar');
  await evaluate('[...document.querySelectorAll(".side-item")].find(b => b.querySelector(".side-name").textContent === "Moth Game").click()');
  const projectHead = await until('document.querySelector(".main .summary")?.textContent', 5000, 'project view');
  check('a project folder is recognised, with its git commit', /4 files/.test(projectHead) && projectHead.includes('git commit aaaaaaaaaa on main'), projectHead);
  check('the Seal button offers a snapshot', (await evaluate('document.querySelector(".topbar .primary").textContent')) === 'Seal a snapshot');
  await evaluate('document.querySelector(".topbar .primary").click()');
  const snapToast = await until(`(() => { const t = document.querySelector('#toast.show'); return t && /napshot|sealed:/i.test(t.textContent) && t.textContent; })()`, 60000, 'snapshot seal result');
  check('a snapshot is sealed on the real calendars', /Sealed 1 snapshot/.test(snapToast), snapToast);
  await until('document.querySelectorAll(".snap-row").length === 1', 10000, 'snapshot row');
  const snap = await evaluate(`(async () => {
    const root = await navigator.storage.getDirectory();
    const d = await (await root.getDirectoryHandle('Moth Game')).getDirectoryHandle('cloverprint');
    const t = JSON.parse(await (await (await d.getFileHandle('trail.json')).getFile()).text());
    const st = t.stages[0];
    const list = await (await (await (await d.getDirectoryHandle('snapshots')).getFileHandle(st.sha256 + '.sha256')).getFile()).text();
    const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(list)))].map(b => b.toString(16).padStart(2, '0')).join('');
    const paths = list.split('\\n').filter(l => l && !l.startsWith('#')).map(l => l.slice(66));
    return { kind: st.kind, files: st.files, commit: st.git.commit.length, listIsWhatWasSealed: digest === st.sha256, paths: paths.join(',') };
  })()`);
  check('the snapshot lists the project, minus what .gitignore leaves out',
    snap.kind === 'snapshot' && snap.files === 4 && snap.commit === 40 && snap.listIsWhatWasSealed && snap.paths === '.gitignore,README.md,project.godot,src/player.gd', JSON.stringify(snap));
  await evaluate('document.querySelector(".snap-row").click()');
  const cmd = await until('document.querySelector(".detail .cmd")?.textContent', 5000, 'snapshot detail');
  check('the snapshot shows how to check it without Cloverprint', cmd.includes('ots verify') && cmd.includes('sha256sum -c'));
  const projectCard = await evaluate(`(async () => {
    const { makeCard } = await import('/lib/card.js');
    const art = window.__cp.state.scan.artworks.find(a => a.name === 'Moth Game');
    return (await makeCard(art, location.origin + '/verify/')).size;
  })()`);
  check('a project gets a Clover Card too', projectCard > 10000, `${projectCard} bytes`);
  await shot('03b-project.png');

  // 7b. Auto-seal: work saved into the folder is sealed without anyone pressing Seal,
  //     and a file saved over again keeps the version that was sealed before.
  const nightMarket = `(async () => {
    const root = await navigator.storage.getDirectory();
    const d = await (await root.getDirectoryHandle('Night Market')).getDirectoryHandle('cloverprint');
    const t = JSON.parse(await (await (await d.getFileHandle('trail.json')).getFile()).text());
    const kept = []; try { for await (const [n] of (await d.getDirectoryHandle('versions')).entries()) kept.push(n); } catch {}
    return { stages: t.stages.map(s => s.name + (s.kept ? '+' : '-')).join(','), kept: kept.length };
  })()`;
  await evaluate('Object.assign(window.__cp.AUTO, { look: 400, settle: 1200, every: 0 })');
  await evaluate('document.querySelector("#auto-seal").click()');
  await until('document.querySelectorAll(".modal .choice").length === 3', 5000, 'auto-seal choices');
  await evaluate('document.querySelectorAll(".modal .choice")[2].click()');
  check('auto-seal can be turned on', (await until('document.querySelector("#auto-seal.on")?.textContent', 5000, 'auto-seal on')) === 'Auto-seal: on');
  await evaluate(`(async () => {
    const nm = await (await navigator.storage.getDirectory()).getDirectoryHandle('Night Market');
    const put = async (name, blob) => { const f = await nm.getFileHandle(name, { create: true }); const w = await f.createWritable(); await w.write(blob); await w.close(); };
    // A picture with enough in it to be told from the others: a street of lit windows.
    const c = new OffscreenCanvas(900, 600); const g = c.getContext('2d');
    g.fillStyle = '#1b2440'; g.fillRect(0, 0, 900, 600);
    for (let i = 0; i < 70; i++) {
      g.fillStyle = 'hsl(' + Math.floor(Math.random() * 360) + ' 70% ' + (35 + Math.random() * 45) + '%)';
      const x = Math.random() * 860, y = Math.random() * 560, w = 20 + Math.random() * 110, hh = 20 + Math.random() * 90;
      if (i % 3) g.fillRect(x, y, w, hh); else { g.beginPath(); g.arc(x, y, w / 2, 0, 6.28); g.fill(); }
    }
    await put('02 lights.png', await c.convertToBlob({ type: 'image/png' }));
    const again = new OffscreenCanvas(300, 300); const a = again.getContext('2d');
    a.fillStyle = '#eef'; a.fillRect(0, 0, 300, 300); a.fillStyle = '#223'; a.font = 'bold 40px sans-serif'; a.fillText('wip 2 ' + Math.random().toFixed(4), 20, 160);
    await put('wip.png', await again.convertToBlob({ type: 'image/png' }));
    return true;
  })()`);
  let nm = await until(`${nightMarket}.then(r => r.stages.split(',').length === 3 && r)`, 60000, 'auto-seal of the new and the changed file');
  check('new and changed work is sealed by itself, and a copy of each version kept', nm.stages === 'wip.png-,02 lights.png+,wip.png+' && nm.kept === 2, JSON.stringify(nm));
  await evaluate(`(async () => {
    const nm = await (await navigator.storage.getDirectory()).getDirectoryHandle('Night Market');
    const f = await nm.getFileHandle('wip.png', { create: true }); const w = await f.createWritable(); await w.write('saved over a third time ' + Math.random()); await w.close();
    return true;
  })()`);
  nm = await until(`${nightMarket}.then(r => r.stages.split(',').length === 4 && r)`, 60000, 'auto-seal after saving over');
  await evaluate('[...document.querySelectorAll(".side-item")].find(b => b.querySelector(".side-name").textContent === "Night Market").click()');
  await until('[...document.querySelectorAll(".tile-name")].some(e => e.textContent === "wip.png")', 5000, 'Night Market view');
  await evaluate('[...document.querySelectorAll(".tile")].find(t => t.querySelector(".tile-name").textContent === "wip.png").click()');
  const versions = await until('document.querySelectorAll(".detail .version").length === 3 && [...document.querySelectorAll(".detail .version")].map(v => v.lastElementChild.textContent).join("|")', 10000, 'versions in the detail panel');
  check('earlier versions that were kept can be downloaded; the one saved over before is marked gone', nm.kept === 3 && versions === 'this file|↓|gone', `${versions} ${JSON.stringify(nm)}`);
  await shot('03d-auto-seal.png');

  // 8. Spanish.
  await evaluate('[...document.querySelectorAll(".topbar button")].find(b => b.textContent === "Español").click()');
  const es = await evaluate('document.querySelector(".topbar .primary").textContent');
  check('switches to Spanish', es.includes('sellado'), es);

  // 9. Ask Carmen checks the project: the folder is dropped in, as a person would.
  //    The page is in Spanish by now, so this reads the Spanish wording too.
  await goto(`${ORIGIN}/verify/`);
  await until('document.querySelector(".dropzone")', 10000, 'verify page');
  await evaluate(`(async () => {
    // A dropped folder arrives as a tree of entries; build the same tree from private storage.
    const entryOf = (handle, name) => (handle.kind === 'file'
      ? { isFile: true, name, file: (res, rej) => handle.getFile().then(res, rej) }
      : { isFile: false, name, createReader: () => {
        let done = false;
        return { readEntries: (res, rej) => (async () => {
          if (done) return res([]);
          done = true;
          const out = []; for await (const [n, h] of handle.entries()) out.push(entryOf(h, n));
          res(out);
        })().catch(rej) };
      } });
    const game = await (await navigator.storage.getDirectory()).getDirectoryHandle('Moth Game');
    const drop = new Event('drop', { bubbles: true, cancelable: true });
    drop.dataTransfer = { items: [{ kind: 'file', webkitGetAsEntry: () => entryOf(game, 'Moth Game') }], files: [] };
    document.querySelector('.dropzone').dispatchEvent(drop);
    return true;
  })()`);
  const projectVerdict = await until('document.querySelector(".results .result")?.textContent', 60000, 'project verdict');
  check('Ask Carmen matches the project to its snapshot', projectVerdict.includes('Instantánea de «Moth Game»') && projectVerdict.includes('Los 4 archivos que hay aquí coinciden con la lista') && /esperando a Bitcoin/.test(projectVerdict), projectVerdict.slice(0, 200));
  const trailText = await evaluate('document.querySelector(".chain")?.textContent || ""');
  check('Ask Carmen shows the project\'s trail', trailText.includes('Instantánea de 4 archivos') && trailText.includes('Hay 1 archivo más'), trailText.slice(0, 200));
  await shot('03c-carmen-project.png');

  // 9b. A copy that was resized, cropped and saved again as a JPEG has no proof of its own:
  //     Carmen finds the sealed picture it was made from.
  await evaluate('document.querySelector(".results ~ button.ghost, .carmen > button.ghost").click()');
  await until('document.querySelector(".dropzone") && !document.querySelector(".results")', 10000, 'verify page reset');
  await evaluate(`(async () => {
    const entryOf = (handle, name) => (handle.kind === 'file'
      ? { isFile: true, name, file: (res, rej) => handle.getFile().then(res, rej) }
      : { isFile: false, name, createReader: () => {
        let done = false;
        return { readEntries: (res, rej) => (async () => {
          if (done) return res([]);
          done = true;
          const out = []; for await (const [n, h] of handle.entries()) out.push(entryOf(h, n));
          res(out);
        })().catch(rej) };
      } });
    const market = await (await navigator.storage.getDirectory()).getDirectoryHandle('Night Market');
    const bmp = await createImageBitmap(await (await market.getFileHandle('02 lights.png')).getFile());
    const c = new OffscreenCanvas(480, 300);
    c.getContext('2d').drawImage(bmp, 90, 60, 720, 450, 0, 0, 480, 300); // the middle of it, smaller
    const copy = new File([await c.convertToBlob({ type: 'image/jpeg', quality: 0.6 })], 'seen on a feed.jpg');
    const drop = new Event('drop', { bubbles: true, cancelable: true });
    drop.dataTransfer = { items: [
      { kind: 'file', webkitGetAsEntry: () => entryOf(market, 'Night Market') },
      { kind: 'file', webkitGetAsEntry: () => ({ isFile: true, name: copy.name, file: (res) => res(copy) }) },
    ], files: [] };
    document.querySelector('.dropzone').dispatchEvent(drop);
    return true;
  })()`);
  const look = await until('document.querySelector(".verdict.look")?.textContent', 60000, 'look-alike verdict');
  const framed = await evaluate('document.querySelectorAll(".verdict.look .look-pic img").length + "/" + document.querySelectorAll(".verdict.look .look-frame").length');
  check('Ask Carmen finds the sealed picture a re-saved, cropped copy was made from', look.includes('02 lights.png') && /recort/i.test(look) && framed === '2/1', `${framed} ${look.slice(0, 220)}`);
  const others = await evaluate('[...document.querySelectorAll(".results .result")].filter(r => r.querySelector(".verdict.good, .verdict.pending, .verdict.wait")).length');
  check('the sealed files in the same drop still get their own verdicts', others >= 3, String(others));
  await shot('03e-carmen-lookalike.png');

  // 10. Ask Carmen verifies a real 2015 Bitcoin proof.
  await evaluate('document.querySelector(".results ~ button.ghost, .carmen > button.ghost").click()');
  await until('document.querySelector(".dropzone") && !document.querySelector(".results")', 10000, 'verify page reset');
  const { root } = await S('DOM.getDocument', { depth: -1, pierce: true });
  const { nodeId } = await S('DOM.querySelector', { nodeId: root.nodeId, selector: '.dropzone input[type=file]:not([webkitdirectory])' });
  const fx = join(ROOT, 'test', 'fixtures');
  await S('DOM.setFileInputFiles', { nodeId, files: [join(fx, 'hello-world.txt'), join(fx, 'hello-world.txt.ots')] });
  const verdict = await until('document.querySelector(".verdict")?.textContent', 60000, 'verdict');
  check('Ask Carmen verifies a real Bitcoin proof', /2015/.test(verdict) && verdict.includes('✓'), verdict.slice(0, 140));
  await shot('04-ask-carmen.png');
} catch (e) {
  check('smoke run', false, e.message);
} finally {
  // A calendar answers "not yet" for a seal this fresh with a 404 the browser logs; that is the normal wait.
  const real = problems.filter((p) => !/favicon/.test(p) && !/\/timestamp\/[0-9a-f]+/.test(p));
  check('no console errors, exceptions or failed requests', !real.length, real.slice(0, 5).join(' | '));
  cleanup();
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exitCode = failed ? 1 : 0;
}
