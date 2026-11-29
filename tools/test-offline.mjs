// Open the offline build straight from disk (file://) in headless Chrome and
// check it works: no console errors, the app renders, and Ask Carmen
// verifies a real 2015 Bitcoin proof from the network under a null origin.
//   node tools/test-offline.mjs [dist/cloverprint-x.y.z]
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readFileSync } from 'node:fs';
import { launch, ROOT } from './cdp.mjs';

const version = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version;
const dir = resolve(process.argv[2] || join(ROOT, 'dist', `cloverprint-${version}`));
const page = await launch();
const problems = [];
await page.send('Log.enable');
page.on((m) => {
  if (m.method === 'Runtime.exceptionThrown') problems.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') problems.push(m.params.entry.text);
});
let failed = 0;
const check = (name, ok, detail = '') => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ' - ' + detail : ''}`); };
try {
  await page.goto(pathToFileURL(join(dir, 'Cloverprint.html')).href);
  const h1 = await page.until('document.querySelector(".welcome h1")?.textContent', 10000, 'app welcome');
  check('app renders from file://', !!h1, h1);
  check('logo is inlined', await page.eval('document.querySelector(".brand img")?.src.startsWith("data:image/svg+xml")'));
  check('folder vault available', await page.eval('typeof showDirectoryPicker === "function"'));
  await page.goto(pathToFileURL(join(dir, 'Ask-Carmen.html')).href);
  await page.until('document.querySelector(".dropzone")', 10000, 'verify page');
  const { root } = await page.send('DOM.getDocument', { depth: -1 });
  const { nodeId } = await page.send('DOM.querySelector', { nodeId: root.nodeId, selector: '.dropzone input[type=file]:not([webkitdirectory])' });
  const fx = join(ROOT, 'test', 'fixtures');
  await page.send('DOM.setFileInputFiles', { nodeId, files: [join(fx, 'hello-world.txt'), join(fx, 'hello-world.txt.ots')] });
  const verdict = await page.until('document.querySelector(".verdict")?.textContent', 60000, 'verdict');
  check('Ask Carmen verifies a Bitcoin proof offline-page', verdict.includes('✓') && verdict.includes('2015'), verdict.slice(0, 100));
} catch (e) {
  check('run', false, e.message);
} finally {
  check('no console errors or CSP violations', !problems.length, problems.slice(0, 3).join(' | '));
  page.close();
  process.exitCode = failed ? 1 : 0;
}
