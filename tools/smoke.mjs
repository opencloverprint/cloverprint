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
const CHROME = ['C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  `${process.env.LOCALAPPDATA}/Google/Chrome/Application/chrome.exe`].find((p) => existsSync(p));
if (!CHROME) { console.error('chrome.exe not found'); process.exit(2); }
const profile = mkdtempSync(join(tmpdir(), 'cloverprint-smoke-'));
const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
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

  // 7. Spanish.
  await evaluate('[...document.querySelectorAll(".topbar button")].find(b => b.textContent === "Español").click()');
  const es = await evaluate('document.querySelector(".topbar .primary").textContent');
  check('switches to Spanish', es.includes('sellado'), es);

  // 8. Ask Carmen verifies a real 2015 Bitcoin proof.
  await goto(`${ORIGIN}/verify/`);
  await until('document.querySelector(".dropzone")', 10000, 'verify page');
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
  const real = problems.filter((p) => !/favicon/.test(p));
  check('no console errors, exceptions or failed requests', !real.length, real.slice(0, 5).join(' | '));
  cleanup();
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exitCode = failed ? 1 : 0;
}
