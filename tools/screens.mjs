// Reference screenshots of the real app, for the README and the website.
//
//   node tools/screens.mjs          build the sample vault (first run) and capture
//   node tools/screens.mjs --reset  start the sample vault over
//
// The sample vault lives in the browser's private storage inside a persistent
// profile (scratch/screens-profile), so a later run shows the SAME seals,
// confirmed in Bitcoin by then. Nothing in these screenshots is faked: the
// seals are real stamps on the public calendars.
//
// Output: docs/screens/*.png (README) and site/screens/*.webp (website).
import { mkdirSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { launch, serve, ROOT, sleep } from './cdp.mjs';

const RESET = process.argv.includes('--reset');
const profileDir = join(ROOT, 'scratch', 'screens-profile');
if (RESET && existsSync(profileDir)) rmSync(profileDir, { recursive: true, force: true });
mkdirSync(profileDir, { recursive: true });
const PNG = join(ROOT, 'docs', 'screens');
const WEBP = join(ROOT, 'site', 'screens');
mkdirSync(PNG, { recursive: true });
mkdirSync(WEBP, { recursive: true });

// A fixed port: browser storage belongs to the origin, port included.
const server = await serve(ROOT, 8294);
const page = await launch({ profileDir, width: 1440, height: 900 });
const errors = [];
page.on((m) => {
  if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
});

async function save(name, { w = 1440, h = 900, mobile = false } = {}) {
  await sleep(500);
  await page.size(w, h, 1, mobile);
  await sleep(300);
  writeFileSync(join(PNG, `${name}.png`), await page.shot({ format: 'png' }));
  await page.size(w, h, 2, mobile);
  await sleep(400);
  writeFileSync(join(WEBP, `${name}.webp`), await page.shot({ format: 'webp', quality: 82 }));
  await page.size(w, h, 1, mobile);
  console.log('  captured', name);
}

try {
  await page.goto(`${server.origin}/app/?opfs`);
  await page.until('window.__cp', 10000, 'app hook');
  await page.eval('localStorage.setItem("cloverprint.lang", "en")');

  // ---- the sample vault: built once, then reused ----
  const fresh = await page.eval(`(async () => {
    const root = await navigator.storage.getDirectory();
    for await (const [n] of root.entries()) if (n === 'Moth Queen') return false;
    const { STAGES, stageSvg } = await import('/site/art.js');
    const toPng = (svg, w, h) => new Promise((res, rej) => {
      const img = new Image();
      img.onload = () => { const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(img, 0, 0, w, h); c.toBlob(res, 'image/png'); };
      img.onerror = rej;
      img.src = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    });
    const put = async (dir, name, blob) => { const f = await dir.getFileHandle(name, { create: true }); const w = await f.createWritable(); await w.write(blob); await w.close(); };
    const mq = await root.getDirectoryHandle('Moth Queen', { create: true });
    for (let i = 0; i < STAGES.length; i++) {
      await put(mq, STAGES[i].name, await toPng(stageSvg(i), 1600, 2000));
      await new Promise((r) => setTimeout(r, 30));
    }
    await put(mq, 'notes.md', '# Moth Queen\\n\\nPrint for the spring zine. Moon reference: my own photo, 3 March.\\n');
    // Two more artworks so the vault looks lived in. Simple drawings by code.
    const doodle = async (hue, seed) => {
      const c = new OffscreenCanvas(1200, 1500); const g = c.getContext('2d');
      g.fillStyle = '#f4efe4'; g.fillRect(0, 0, 1200, 1500);
      let s = seed; const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
      g.strokeStyle = 'hsl(' + hue + ' 35% 30%)'; g.lineCap = 'round';
      for (let i = 0; i < 26; i++) {
        g.lineWidth = 3 + r() * 5; g.beginPath();
        const x = 200 + r() * 800, y = 1400;
        g.moveTo(x, y); g.bezierCurveTo(x + (r() - .5) * 400, 1000, x + (r() - .5) * 500, 600, x + (r() - .5) * 600, 200 + r() * 300); g.stroke();
      }
      return c.convertToBlob({ type: 'image/png' });
    };
    const nm = await root.getDirectoryHandle('Night Market', { create: true });
    await put(nm, 'layout.png', await doodle(30, 5));
    await put(nm, 'figures.png', await doodle(200, 9));
    const fern = await root.getDirectoryHandle('Fern Study', { create: true });
    await put(fern, 'page 1.png', await doodle(140, 3));
    return true;
  })()`);
  await page.eval('window.__cp.openOpfs()');
  await page.until('document.querySelector(".topbar")', 10000, 'vault');
  if (fresh) {
    console.log('sealing the sample vault on the real calendars…');
    await page.eval(`(async () => {
      const V = await import('/lib/vault.js');
      const { artworks } = await V.scanVault(window.__cp.state.root);
      await V.seal(artworks.filter(a => a.name !== 'Fern Study'));
    })()`);
    // Fern Study stays unsealed on purpose: new work waiting to be sealed.
  }
  // Pick up any Bitcoin confirmations since the last run.
  const conf = await page.eval(`(async () => {
    const V = await import('/lib/vault.js');
    const { artworks } = await V.scanVault(window.__cp.state.root);
    return V.confirm(artworks);
  })()`);
  console.log(`confirmations: ${conf.confirmed} new, ${conf.stillPending} still waiting`);
  await page.eval('window.dispatchEvent(new Event("focus"))');
  await sleep(800);

  // ---- 1. the vault, final selected ----
  await page.eval(`(() => {
    const b = [...document.querySelectorAll('.side-item')].find(x => x.textContent.includes('Moth Queen')); b.click();
  })()`);
  await page.until('document.querySelectorAll(".tile img").length >= 6', 15000, 'thumbnails');
  await page.eval(`[...document.querySelectorAll('.tile')].find(t => t.textContent.includes('06 final')).click()`);
  await page.until('document.querySelector(".detail .preview img")', 10000, 'preview');
  await save('app-vault');

  // ---- 2. card + strip, as files ----
  const imgs = await page.eval(`(async () => {
    const { makeCard, makeStrip } = await import('/lib/card.js');
    const art = window.__cp.state.scan.artworks.find(a => a.name === 'Moth Queen');
    const b64 = (blob) => new Promise(r => { const f = new FileReader(); f.onload = () => r(f.result.split(',')[1]); f.readAsDataURL(blob); });
    return { card: await b64(await makeCard(art, 'opencloverprint.github.io/cloverprint/verify')), strip: await b64(await makeStrip(art)) };
  })()`);
  writeFileSync(join(PNG, 'clover-card.png'), Buffer.from(imgs.card, 'base64'));
  writeFileSync(join(PNG, 'process-strip.png'), Buffer.from(imgs.strip, 'base64'));
  console.log('  captured clover-card, process-strip');

  // ---- 3. unsealed work + selection bar ----
  await page.eval(`[...document.querySelectorAll('.side-item')].find(x => x.textContent.includes('Fern Study')).click()`);
  await sleep(600);
  await save('app-new-work');

  // ---- 4. Ask Carmen with the whole Moth Queen folder ----
  const list = await page.eval(`(async () => {
    const root = await navigator.storage.getDirectory();
    const out = [];
    const walk = async (dir, prefix) => {
      for await (const [n, h] of dir.entries()) {
        if (h.kind === 'directory') await walk(h, prefix + n + '/'); else out.push(prefix + n);
      }
    };
    await walk(await root.getDirectoryHandle('Moth Queen'), '');
    return out;
  })()`);
  const exportDir = join(ROOT, 'scratch', 'export', 'Moth Queen');
  rmSync(exportDir, { recursive: true, force: true });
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
    writeFileSync(f, Buffer.from(b64, 'base64'));
  }
  await page.goto(`${server.origin}/verify/`);
  await page.until('document.querySelector(".dropzone")', 10000, 'verify');
  const { root } = await page.send('DOM.getDocument', { depth: -1 });
  const { nodeId } = await page.send('DOM.querySelector', { nodeId: root.nodeId, selector: 'input[webkitdirectory]' });
  await page.send('DOM.setFileInputFiles', { nodeId, files: [exportDir] });
  await page.until('document.querySelector(".chain")', 90000, 'trail view');
  await sleep(800);
  await save('ask-carmen', { w: 900, h: 1100 });

  // ---- 5. welcome, desktop + phone ----
  await page.goto(`${server.origin}/app/`);
  await page.until('document.querySelector(".welcome h1")', 10000, 'welcome');
  await save('app-welcome');
  await save('app-phone', { w: 390, h: 844, mobile: true });

  if (errors.length) console.log('page errors:', errors);
} catch (e) {
  console.error("FAILED:", e.message);
  process.exitCode = 1;
} finally {
  page.close();
  server.close();
}
