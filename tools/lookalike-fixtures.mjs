// Write the grey copies of the sample pictures that test/lookalike.test.js
// compares: Node can't decode a JPEG without dependencies, a browser can.
//
//   node tools/lookalike-fixtures.mjs   -> test/fixtures/lookalike/<name>.pgm
//
// Each file is a plain PGM (P5): the grey picture exactly as
// lib/lookalike.js reduces it before comparing. Run this again only when
// site/art changes.
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { launch, serve, ROOT } from './cdp.mjs';

const out = join(ROOT, 'test', 'fixtures', 'lookalike');
mkdirSync(out, { recursive: true });
const server = await serve();
const page = await launch({ width: 800, height: 600 });
try {
  await page.goto(`${server.origin}/verify/`);
  for (const file of readdirSync(join(ROOT, 'site', 'art')).filter((f) => f.endsWith('.jpg')).sort()) {
    const sig = await page.eval(`(async () => {
      const L = await import('/lib/lookalike.js');
      const s = await L.signatureOfBlob(await (await fetch('/site/art/${file}')).blob());
      return { w: s.w, h: s.h, px: Array.from(s.px, (v) => Math.max(0, Math.min(255, Math.round(v)))) };
    })()`);
    const head = Buffer.from(`P5\n${sig.w} ${sig.h}\n255\n`, 'ascii');
    writeFileSync(join(out, file.replace(/\.jpg$/, '.pgm')), Buffer.concat([head, Buffer.from(sig.px)]));
    console.log(`${file}: ${sig.w} x ${sig.h}`);
  }
} finally {
  page.close();
  server.close();
}
