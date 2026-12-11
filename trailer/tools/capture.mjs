// Capture the real app states the trailer shows, in one coherent sample vault.
//
//   node tools/capture.mjs            first run: build the vault, capture "unsealed",
//                                     seal Moth Queen for real, capture "waiting"
//   node tools/capture.mjs --confirm  later runs: check Bitcoin, capture "confirmed"
//                                     once every Moth Queen stage has confirmed
//
// The vault lives in .capture-profile (browser private storage, tied to the
// fixed port below). Every seal in these captures is a real stamp; nothing is
// faked. Output: assets/art/stage-N.png, assets/ui/*.png (1920x1080 at 2x).
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, serve, ROOT, sleep } from '../../tools/cdp.mjs';

const HERE = resolve(fileURLToPath(new URL('..', import.meta.url)));
const PORT = 8295;
const CONFIRM = process.argv.includes('--confirm');
const ART = join(HERE, 'assets', 'art');
const UI = join(HERE, 'assets', 'ui');
mkdirSync(ART, { recursive: true });
mkdirSync(UI, { recursive: true });

const server = await serve(ROOT, PORT);
const page = await launch({ profileDir: join(HERE, '.capture-profile'), width: 1920, height: 1080, scale: 2 });
const errors = [];
page.on((m) => { if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description); });

const b64ToFile = (b64, file) => writeFileSync(file, Buffer.from(b64, 'base64'));
async function shot(name) {
  await sleep(700);
  writeFileSync(join(UI, `${name}.png`), await page.shot({ format: 'png' }));
  console.log('  captured', name);
}
async function openArtwork(name) {
  await page.eval(`[...document.querySelectorAll('.side-item')].find(x => x.textContent.includes(${JSON.stringify(name)})).click()`);
  await page.until('document.querySelectorAll(".tile img").length >= 6', 20000, 'thumbnails');
  await page.eval('window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))');
}

try {
  await page.goto(`http://127.0.0.1:${PORT}/app/?opfs`);
  await page.until('window.__cp', 10000, 'app hook');
  await page.eval('localStorage.setItem("cloverprint.lang", "en")');

  // The six stage files, as PNG, for the film itself.
  for (let i = 0; i < 6; i++) {
    const f = join(ART, `stage-${i + 1}.png`);
    if (existsSync(f)) continue;
    const b64 = await page.eval(`(async () => {
      const { stageSvg } = await import('/trailer/tools/moth-art.js');
      const img = new Image();
      img.src = URL.createObjectURL(new Blob([stageSvg(${i}, 'width="1600" height="2000"')], { type: 'image/svg+xml' }));
      await img.decode();
      const c = document.createElement('canvas'); c.width = 1600; c.height = 2000;
      c.getContext('2d').drawImage(img, 0, 0);
      return c.toDataURL('image/png').split(',')[1];
    })()`);
    b64ToFile(b64, f);
    console.log('  rendered', `stage-${i + 1}.png`);
  }

  const fresh = await page.eval(`(async () => {
    const root = await navigator.storage.getDirectory();
    for await (const [n] of root.entries()) if (n === 'Moth Queen') return false;
    const { STAGES, stageSvg } = await import('/trailer/tools/moth-art.js');
    const toPng = async (svg) => {
      const img = new Image();
      img.src = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
      await img.decode();
      const c = document.createElement('canvas'); c.width = 1600; c.height = 2000;
      c.getContext('2d').drawImage(img, 0, 0);
      return new Promise((r) => c.toBlob(r, 'image/png'));
    };
    const put = async (dir, name, blob) => { const f = await dir.getFileHandle(name, { create: true }); const w = await f.createWritable(); await w.write(blob); await w.close(); };
    const doodle = async (hue, seed) => {
      const c = new OffscreenCanvas(1200, 1500); const g = c.getContext('2d');
      g.fillStyle = '#f4efe4'; g.fillRect(0, 0, 1200, 1500);
      let s = seed; const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
      g.strokeStyle = 'hsl(' + hue + ' 35% 30%)'; g.lineCap = 'round';
      for (let i = 0; i < 26; i++) { g.lineWidth = 3 + r() * 5; g.beginPath(); const x = 200 + r() * 800; g.moveTo(x, 1400); g.bezierCurveTo(x + (r() - .5) * 400, 1000, x + (r() - .5) * 500, 600, x + (r() - .5) * 600, 200 + r() * 300); g.stroke(); }
      return c.convertToBlob({ type: 'image/png' });
    };
    const nm = await root.getDirectoryHandle('Night Market', { create: true });
    await put(nm, 'layout.png', await doodle(30, 5));
    await put(nm, 'figures.png', await doodle(200, 9));
    const fern = await root.getDirectoryHandle('Fern Study', { create: true });
    await put(fern, 'page 1.png', await doodle(140, 3));
    const mq = await root.getDirectoryHandle('Moth Queen', { create: true });
    for (let i = 0; i < STAGES.length; i++) { await put(mq, STAGES[i].name, await toPng(stageSvg(i, 'width="1600" height="2000"'))); await new Promise((r) => setTimeout(r, 40)); }
    return true;
  })()`);

  await page.eval('window.__cp.openOpfs()');
  await page.until('document.querySelector(".topbar")', 10000, 'vault');

  if (fresh) {
    // The other two artworks were sealed earlier: only Moth Queen is new.
    await page.eval(`(async () => {
      const V = await import('/lib/vault.js');
      const { artworks } = await V.scanVault(window.__cp.state.root);
      await V.seal(artworks.filter(a => a.name !== 'Moth Queen'));
    })()`);
    await page.eval('window.dispatchEvent(new Event("focus"))');
    await sleep(800);
    await openArtwork('Moth Queen');
    await shot('vault-unsealed');
    console.log('sealing Moth Queen on the real calendars…');
    await page.eval(`[...document.querySelectorAll('.topbar button')].find(b => /Seal \\d+ new/.test(b.textContent)).click()`);
    await page.until(`document.querySelector('.topbar .primary')?.textContent.includes('Everything is sealed')`, 60000, 'seal');
    await page.eval(`(() => { const t = document.getElementById('toast'); if (t) t.className = ''; })()`);
    await shot('vault-waiting');
  }

  if (CONFIRM || !fresh) {
    const r = await page.eval(`(async () => {
      const V = await import('/lib/vault.js');
      const { artworks } = await V.scanVault(window.__cp.state.root);
      const res = await V.confirm(artworks);
      const mq = (await V.scanVault(window.__cp.state.root)).artworks.find(a => a.name === 'Moth Queen');
      return { ...res, mothConfirmed: mq.trail.stages.filter(s => s.state === 'confirmed').length };
    })()`);
    console.log(`Bitcoin: ${r.confirmed} newly confirmed, Moth Queen ${r.mothConfirmed}/6 confirmed`);
    if (r.mothConfirmed === 6) {
      await page.eval('window.dispatchEvent(new Event("focus"))');
      await sleep(800);
      await openArtwork('Moth Queen');
      await shot('vault-confirmed');
    } else {
      console.log('  not all confirmed yet: run again later for vault-confirmed and carmen-confirmed');
    }
  }

  // Ask Carmen with the Moth Queen folder, in whatever state it's in now.
  const list = await page.eval(`(async () => {
    const out = [];
    const walk = async (dir, prefix) => { for await (const [n, h] of dir.entries()) { if (h.kind === 'directory') await walk(h, prefix + n + '/'); else out.push(prefix + n); } };
    await walk(await (await navigator.storage.getDirectory()).getDirectoryHandle('Moth Queen'), '');
    return out;
  })()`);
  const exportDir = join(HERE, '.capture-export', 'Moth Queen');
  for (const p of list) {
    const b64 = await page.eval(`(async () => {
      let d = await (await navigator.storage.getDirectory()).getDirectoryHandle('Moth Queen');
      const parts = ${JSON.stringify(p)}.split('/'); const name = parts.pop();
      for (const x of parts) d = await d.getDirectoryHandle(x);
      const blob = await (await d.getFileHandle(name)).getFile();
      return await new Promise(r => { const f = new FileReader(); f.onload = () => r(f.result.split(',')[1]); f.readAsDataURL(blob); });
    })()`);
    const f = join(exportDir, ...p.split('/'));
    mkdirSync(join(f, '..'), { recursive: true });
    b64ToFile(b64, f);
  }
  await page.goto(`http://127.0.0.1:${PORT}/verify/`);
  await page.until('document.querySelector(".dropzone")', 10000, 'verify');
  const { root } = await page.send('DOM.getDocument', { depth: -1 });
  const { nodeId } = await page.send('DOM.querySelector', { nodeId: root.nodeId, selector: 'input[webkitdirectory]' });
  await page.send('DOM.setFileInputFiles', { nodeId, files: [exportDir] });
  await page.until('document.querySelector(".chain")', 90000, 'trail');
  const allGood = await page.eval('[...document.querySelectorAll(".chain li")].every(li => li.classList.contains("good"))');
  await shot(allGood ? 'carmen-confirmed' : 'carmen-waiting');
  if (errors.length) console.log('page errors:', errors);
} catch (e) {
  console.error('FAILED:', e.message);
  process.exitCode = 1;
} finally {
  page.close();
  server.close();
}
