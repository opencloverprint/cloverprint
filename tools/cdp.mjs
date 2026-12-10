// Shared zero-dependency headless Chrome driver (Node 24 fetch + WebSocket),
// plus a tiny static server for the repo.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const TYPES = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json', '.json': 'application/json', '.png': 'image/png',
  '.webp': 'image/webp', '.woff2': 'font/woff2',
};

// Chrome or Chromium, wherever this system keeps it. CHROME overrides.
export function findChrome() {
  return [
    process.env.CHROME,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    `${process.env.LOCALAPPDATA}/Google/Chrome/Application/chrome.exe`,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser',
    '/snap/bin/chromium',
  ].find((p) => p && existsSync(p) && statSync(p).isFile());
}
// Chrome refuses to sandbox itself when run as root (containers, CI).
export const sandboxFlags = () => (process.getuid?.() === 0 ? ['--no-sandbox'] : []);

export async function serve(root = ROOT, port = 0) {
  const server = createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.endsWith('/')) p += 'index.html';
    const file = join(root, p);
    if (!file.startsWith(root) || !existsSync(file)) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(readFileSync(file));
  });
  await new Promise((r, j) => { server.once('error', j); server.listen(port, '127.0.0.1', r); });
  return { origin: `http://127.0.0.1:${server.address().port}`, close: () => server.close() };
}

// profileDir: pass a path to keep state (OPFS, IndexedDB) between runs.
export async function launch({ profileDir = null, width = 1440, height = 900, scale = 1 } = {}) {
  const CHROME = findChrome();
  if (!CHROME) throw new Error('Chrome not found. Set CHROME to the path of a Chrome or Chromium binary.');
  const temp = !profileDir;
  const profile = profileDir || mkdtempSync(join(tmpdir(), 'cloverprint-cdp-'));
  try { rmSync(join(profile, 'DevToolsActivePort')); } catch { /* first run */ }
  const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, ...sandboxFlags(),
    '--no-first-run', '--no-default-browser-check', '--mute-audio', '--hide-scrollbars',
    '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', 'about:blank'], { stdio: 'ignore' });
  let port;
  for (let i = 0; i < 150 && !port; i++) {
    const f = join(profile, 'DevToolsActivePort');
    if (existsSync(f)) { const l = readFileSync(f, 'utf8').trim().split('\n'); if (l.length >= 2) port = l; }
    await new Promise((r) => setTimeout(r, 100));
  }
  if (!port) { chrome.kill(); throw new Error('Chrome never wrote DevToolsActivePort'); }
  const ws = new WebSocket(`ws://127.0.0.1:${port[0]}${port[1]}`);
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
  await S('Runtime.enable'); await S('Page.enable');
  const page = {
    send: S,
    on: (fn) => listeners.push(fn),
    async size(w, h, s = scale, mobile = false) {
      await S('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: s, mobile });
    },
    async eval(expr) {
      const r = await S('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result.value;
    },
    async until(expr, ms = 30000, label = expr) {
      const end = Date.now() + ms;
      for (;;) {
        const v = await page.eval(expr).catch(() => null);
        if (v) return v;
        if (Date.now() > end) throw new Error('timed out waiting for: ' + label);
        await new Promise((r) => setTimeout(r, 200));
      }
    },
    async goto(url) {
      await S('Page.navigate', { url });
      await page.until('document.readyState === "complete"', 20000, 'load ' + url);
    },
    async shot({ format = 'png', quality, clip, full = false } = {}) {
      const params = { format, captureBeyondViewport: full };
      if (quality) params.quality = quality;
      if (clip) params.clip = { ...clip, scale: 1 };
      if (full) {
        const m = await S('Page.getLayoutMetrics');
        params.clip = { x: 0, y: 0, width: m.cssContentSize.width, height: m.cssContentSize.height, scale: 1 };
      }
      const { data } = await S('Page.captureScreenshot', params);
      return Buffer.from(data, 'base64');
    },
    close() {
      try { ws.close(); } catch { /* closed */ }
      try { chrome.kill(); } catch { /* gone */ }
      if (temp) setTimeout(() => { try { rmSync(profile, { recursive: true, force: true }); } catch { /* locked */ } }, 800);
    },
  };
  await page.size(width, height, scale);
  return page;
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
