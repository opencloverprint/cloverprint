// Render SVGs (or any local page) to PNG in headless Chrome, for looking at
// art and logos while designing them.
//   node tools/shoot-svgs.mjs <out-dir> <file.svg|page.html>... [--size 800x1000]
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, basename, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { findChrome, sandboxFlags } from './cdp.mjs';

const args = process.argv.slice(2);
const sizeArg = args.indexOf('--size');
const [w, h] = sizeArg >= 0 ? args.splice(sizeArg, 2)[1].split('x').map(Number) : [800, 1000];
const out = resolve(args.shift());
mkdirSync(out, { recursive: true });

const CHROME = findChrome();
if (!CHROME) { console.error('Chrome not found. Set CHROME to the path of a Chrome or Chromium binary.'); process.exit(2); }
const profile = mkdtempSync(join(tmpdir(), 'cp-shoot-'));
const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--mute-audio', ...sandboxFlags(),
  '--no-first-run', '--allow-file-access-from-files', 'about:blank'], { stdio: 'ignore' });
let port;
for (let i = 0; i < 100 && !port; i++) {
  const f = join(profile, 'DevToolsActivePort');
  if (existsSync(f)) { const l = readFileSync(f, 'utf8').trim().split('\n'); if (l.length >= 2) port = l; }
  await new Promise((r) => setTimeout(r, 100));
}
const ws = new WebSocket(`ws://127.0.0.1:${port[0]}${port[1]}`);
await new Promise((r) => { ws.onopen = r; });
let id = 0; const pend = new Map();
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); } };
const send = (method, params = {}, sessionId) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params, sessionId })); });
const { result: { targetId } } = await send('Target.createTarget', { url: 'about:blank' });
const { result: { sessionId } } = await send('Target.attachToTarget', { targetId, flatten: true });
const S = (m, p) => send(m, p, sessionId);
await S('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
for (const f of args) {
  await S('Page.navigate', { url: pathToFileURL(resolve(f)).href });
  await new Promise((r) => setTimeout(r, 700));
  const shot = await S('Page.captureScreenshot', { format: 'png' });
  const name = basename(f).replace(/\.\w+$/, '.png');
  writeFileSync(join(out, name), Buffer.from(shot.result.data, 'base64'));
  console.log('wrote', join(out, name));
}
ws.close(); chrome.kill();
setTimeout(() => { try { rmSync(profile, { recursive: true, force: true }); } catch {} }, 500);
