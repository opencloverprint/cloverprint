// Build the offline release: two self-contained HTML files that open with a
// double-click (ES modules don't load from file://, so everything is inlined).
//
//   node tools/build-offline.mjs [version]   -> dist/cloverprint-<version>/
//
// A tiny bundler, enough for this codebase: named and namespace imports,
// exported functions/classes/consts, and `export { a, b }`. It refuses
// anything else rather than guessing.
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync, copyFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { ROOT } from './cdp.mjs';

const VERSION = process.argv[2] || JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version || '0.0.0';
const OUT = join(ROOT, 'dist', `cloverprint-${VERSION}`);

const dataUrl = (file) => {
  const svg = readFileSync(file, 'utf8');
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
};

function bundle(entry, substitutions) {
  const order = [];
  const seen = new Set();
  const ids = new Map();
  const visit = (file) => {
    if (seen.has(file)) return;
    seen.add(file);
    let src = readFileSync(file, 'utf8');
    for (const [from, to] of substitutions[relative(ROOT, file).replaceAll('\\', '/')] || []) {
      if (!src.includes(from)) throw new Error(`${file}: substitution not found: ${from}`);
      src = src.replaceAll(from, to);
    }
    const deps = [];
    src = src.replace(/import\s*\{([^}]*)\}\s*from\s*'([^']+)';/gs, (m, names, spec) => {
      const dep = resolve(dirname(file), spec);
      deps.push(dep);
      const list = names.split(',').map((n) => n.trim()).filter(Boolean)
        .map((n) => n.replace(/^(\w+)\s+as\s+(\w+)$/, '$1: $2')).join(', ');
      return `const { ${list} } = __m[${JSON.stringify(relative(ROOT, dep).replaceAll('\\', '/'))}];`;
    });
    src = src.replace(/import\s*\*\s*as\s*(\w+)\s*from\s*'([^']+)';/g, (m, name, spec) => {
      const dep = resolve(dirname(file), spec);
      deps.push(dep);
      return `const ${name} = __m[${JSON.stringify(relative(ROOT, dep).replaceAll('\\', '/'))}];`;
    });
    // new URL('<file>', import.meta.url).href -> an inline data URL
    src = src.replace(/new URL\('([^']+)', import\.meta\.url\)\.href/g, (m, spec) => JSON.stringify(dataUrl(resolve(dirname(file), spec))));
    if (/\bimport\s|import\.meta|import\(/.test(src.replace(/\/\/.*$/gm, ''))) throw new Error(`${file}: unsupported import form left over`);
    const exported = [];
    src = src.replace(/^export\s+((?:async\s+)?function\s*\*?\s*([\w$]+)|class\s+([\w$]+)|const\s+([\w$]+)|let\s+([\w$]+))/gm, (m, decl, f, c, k, l) => {
      exported.push(f || c || k || l);
      return decl;
    });
    src = src.replace(/^export\s*\{([^}]*)\};?\s*$/gm, (m, names) => {
      exported.push(...names.split(',').map((n) => n.trim()).filter(Boolean));
      return '';
    });
    if (/^export\s/m.test(src)) throw new Error(`${file}: unsupported export form`);
    for (const d of deps) visit(d);
    const id = relative(ROOT, file).replaceAll('\\', '/');
    ids.set(file, id);
    order.push(`// ---- ${id} ----\n__m[${JSON.stringify(id)}] = (() => {\n${src}\nreturn { ${[...new Set(exported)].join(', ')} };\n})();`);
  };
  visit(resolve(ROOT, entry));
  return `'use strict';\nconst __m = Object.create(null);\n${order.join('\n\n')}\n`;
}

const sha = (s) => `'sha256-${createHash('sha256').update(s, 'utf8').digest('base64')}'`;
const CONNECT = "https://*.calendar.opentimestamps.org https://finney.calendar.eternitywall.com https://blockstream.info https://mempool.space";

function page({ title, css, js, lang = 'en' }) {
  const csp = `default-src 'none'; script-src ${sha(js)}; style-src ${sha(css)}; img-src blob: data:; media-src blob:; connect-src ${CONNECT}; base-uri 'none'; form-action 'none'`;
  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="referrer" content="no-referrer">
<title>${title}</title>
<link rel="icon" href="${dataUrl(join(ROOT, 'icon.svg'))}">
<style>${css}</style>
</head>
<body>
<div id="app"><noscript>This page needs JavaScript. Everything runs on your device.</noscript></div>
<script>${js}</script>
</body>
</html>
`;
}

// Links between the two pages, and the app's brand link, point at siblings.
const SUBS = {
  'app/main.js': [
    ["const VERIFY_URL = new URL('../verify/', location.href).href;", "const VERIFY_URL = new URL('Ask-Carmen.html', location.href).href;"],
    ["brand('../')", "brand()"],
  ],
  'verify/main.js': [
    ["const APP_URL = new URL('../app/', location.href).href;", "const APP_URL = new URL('Cloverprint.html', location.href).href;"],
    ["brand('../')", "brand()"],
  ],
};

if (existsSync(OUT)) rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
const appCss = readFileSync(join(ROOT, 'app', 'app.css'), 'utf8');
const verifyCss = appCss + '\n' + readFileSync(join(ROOT, 'verify', 'verify.css'), 'utf8');
writeFileSync(join(OUT, 'Cloverprint.html'), page({ title: 'Cloverprint', css: appCss, js: bundle('app/main.js', SUBS) }));
writeFileSync(join(OUT, 'Ask-Carmen.html'), page({ title: 'Ask Carmen · Cloverprint', css: verifyCss, js: bundle('verify/main.js', SUBS) }));
copyFileSync(join(ROOT, 'LICENSE'), join(OUT, 'LICENSE.txt'));
writeFileSync(join(OUT, 'README.txt'), `Cloverprint ${VERSION} (offline)
================================

Turn your process into evidence: proof of when your art, games, code,
writing or music existed. Free and open source (AGPL-3.0).
https://opencloverprint.github.io/cloverprint/

  Cloverprint.html   the app: open a folder of your work, seal, browse
  Ask-Carmen.html    check a proof: drop in a file and its .ots, or a
                     whole sealed folder

Double-click to open. Use Chrome or Edge for the folder vault. In other
browsers you can still seal single files and check proofs.

Your work never leaves your computer. Sealing sends only fingerprints to the
public OpenTimestamps servers, and checking asks two Bitcoin block
explorers. Nothing else goes anywhere.

Is this download genuine? Compare its SHA-256 with SHA256SUMS on the
release page, and check the .ots file next to the zip in Ask Carmen: it
proves when this exact zip existed.

Source code: https://github.com/opencloverprint/cloverprint

Cloverprint proves when files existed. It does not stop AI training,
downloads or screenshots, and it is not a copyright registration.
`.replace(/\n/g, '\r\n'));
console.log(`built ${relative(ROOT, OUT)}`);
