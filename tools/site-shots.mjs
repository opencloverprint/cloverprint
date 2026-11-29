// Screenshot the landing page for review: full page at desktop and phone,
// plus frames of the rewind at several scroll positions.
//   node tools/site-shots.mjs [--es]
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { launch, serve, ROOT, sleep } from './cdp.mjs';

const ES = process.argv.includes('--es');
const out = join(ROOT, 'scratch', 'site');
mkdirSync(out, { recursive: true });
const server = await serve();
const page = await launch({ width: 1440, height: 900 });
const problems = [];
await page.send('Log.enable');
page.on((m) => {
  if (m.method === 'Runtime.exceptionThrown') problems.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') problems.push(m.params.entry.text + ' ' + (m.params.entry.url || ''));
});
try {
  await page.goto(`${server.origin}/`);
  if (ES) { await page.eval('localStorage.setItem("cloverprint.lang","es"); location.reload()'); await sleep(800); }
  await page.until('document.querySelectorAll(".fan-card").length === 6', 10000, 'hero');
  await sleep(1600);
  const sfx = ES ? '-es' : '';
  writeFileSync(join(out, `hero${sfx}.png`), await page.shot());
  // Rewind frames.
  const top = await page.eval('document.querySelector("#rewind").offsetTop');
  const span = await page.eval('document.querySelector("#rewind").offsetHeight - innerHeight');
  for (const p of [0.02, 0.5, 0.97]) {
    await page.eval(`window.scrollTo(0, ${Math.round(top + span * p)})`);
    await sleep(700);
    writeFileSync(join(out, `rewind-${Math.round(p * 100)}${sfx}.png`), await page.shot());
  }
  // Walk the page so every reveal fires, then capture sections.
  const h = await page.eval('document.documentElement.scrollHeight');
  for (let y = 0; y < h; y += 500) { await page.eval(`window.scrollTo(0, ${y})`); await sleep(120); }
  for (const id of ['how', 'lab', 'travel', 'chain', 'showcase', 'honest', 'faq', 'get']) {
    await page.eval(`document.getElementById('${id}').scrollIntoView({ behavior: 'instant' })`);
    await sleep(id === 'travel' ? 1800 : 900);
    writeFileSync(join(out, `${id}${sfx}.png`), await page.shot());
  }
  // Phone.
  await page.size(390, 844, 2, true);
  await page.eval('window.scrollTo(0, 0)');
  await sleep(1200);
  writeFileSync(join(out, `phone-hero${sfx}.png`), await page.shot());
  await page.eval(`window.scrollTo(0, document.querySelector("#rewind").offsetTop + 600)`);
  await sleep(800);
  writeFileSync(join(out, `phone-rewind${sfx}.png`), await page.shot());
  await page.eval(`document.getElementById('lab').scrollIntoView({ behavior: 'instant' })`);
  await sleep(800);
  writeFileSync(join(out, `phone-lab${sfx}.png`), await page.shot());
  console.log('shots in scratch/site');
  if (problems.length) console.log('PROBLEMS:', problems);
} finally {
  page.close();
  server.close();
}
