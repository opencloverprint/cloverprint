// Generates the Cloverprint logo files: a four-leaf clover whose leaves are
// made of fingerprint ridges.
//   node tools/logo.mjs   -> brand/*.svg, icon.svg
import { writeFileSync, mkdirSync } from 'node:fs';

const GREEN = '#2f8f4e';
const DARK = '#1f6b39';
const PAPER = '#f6f1e7';
const INK = '#1f2a22';

// One heart-shaped leaf, point at the origin, lobes up.
const HEART = 'M0 0 C-20 -24 -98 -56 -98 -118 C-98 -162 -60 -186 -30 -172 C-14 -164 -4 -150 0 -136 C4 -150 14 -164 30 -172 C60 -186 98 -162 98 -118 C98 -56 20 -24 0 0 Z';
const C = { x: 256, y: 250 };

const leaves = (attrs) => [45, 135, 225, 315].map((a) =>
  `<path d="${HEART}" transform="translate(${C.x} ${C.y}) rotate(${a})" ${attrs}/>`).join('');

// Fingerprint ridges: concentric loops around an off-centre core, each with a
// small break where a real ridge would end.
function ridges({ count, step, width, color }) {
  let out = '';
  for (let k = 1; k <= count; k++) {
    const rx = k * step, ry = k * step * 0.9;
    const cx = C.x + 6 - k * 0.8, cy = C.y - 10 + k * 0.9;
    const circ = Math.PI * (3 * (rx + ry) - Math.sqrt((3 * rx + ry) * (rx + 3 * ry)));
    const gap = Math.min(circ * 0.08, 10 + k * 1.2);
    const offset = ((k * 137) % 360) / 360 * circ;
    out += `<ellipse cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" rx="${rx.toFixed(1)}" ry="${ry.toFixed(1)}" transform="rotate(-14 ${cx.toFixed(1)} ${cy.toFixed(1)})" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-dasharray="${(circ - gap).toFixed(1)} ${gap.toFixed(1)}" stroke-dashoffset="${offset.toFixed(1)}"/>`;
  }
  return out;
}

const STEM = `<path d="M${C.x + 8} ${C.y + 10} C${C.x + 40} ${C.y + 90} ${C.x + 70} ${C.y + 150} ${C.x + 128} ${C.y + 196}" fill="none" stroke="${DARK}" stroke-width="22" stroke-linecap="round"/>`;

function mark({ count = 13, step = 15.5, width = 5.2, gapLine = 7, bg = PAPER } = {}) {
  return `<defs><clipPath id="clover">${leaves('')}</clipPath></defs>
  ${STEM}
  <g clip-path="url(#clover)">
    <rect width="512" height="512" fill="${GREEN}"/>
    ${ridges({ count, step, width, color: bg })}
  </g>
  <path d="M${C.x} ${C.y - 240} V${C.y + 240} M${C.x - 240} ${C.y} H${C.x + 240}" stroke="${bg}" stroke-width="${gapLine}"/>`;
}

const svg = (body, vb = '0 0 512 512', extra = '') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" ${extra}>\n<title>Cloverprint</title>\n${body}\n</svg>\n`;

mkdirSync(new URL('../brand/', import.meta.url), { recursive: true });
const out = (name, s) => writeFileSync(new URL(`../${name}`, import.meta.url), s);

// Mark on transparent (the paper-coloured gaps assume a light background).
out('brand/logo-mark.svg', svg(mark()));
// Mark for dark backgrounds.
out('brand/logo-mark-dark.svg', svg(mark({ bg: '#121a15' })));
// App icon / favicon: rounded paper tile, fewer, bolder ridges so it reads small.
out('icon.svg', svg(`<rect width="512" height="512" rx="116" fill="${PAPER}"/>
<g transform="translate(26 18) scale(.9)">${mark({ count: 7, step: 27, width: 11, gapLine: 13 })}</g>`));
out('brand/favicon.svg', svg(mark({ count: 4, step: 44, width: 18, gapLine: 20 })));
// Wordmark: mark + name. Text uses the system UI font stack.
out('brand/logo-wordmark.svg', svg(`<g transform="scale(.25)">${mark()}</g>
<text x="140" y="84" font-family="system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif" font-weight="800" font-size="62" letter-spacing="-1" fill="${INK}">Cloverprint</text>`, '0 0 560 128'));
// Social preview card (GitHub 1280x640).
out('brand/social.svg', svg(`<rect width="1280" height="640" fill="${PAPER}"/>
<g transform="translate(70 70) scale(1)">${mark()}</g>
<text x="640" y="250" font-family="system-ui, 'Segoe UI', sans-serif" font-weight="800" font-size="92" letter-spacing="-2" fill="${INK}">Cloverprint</text>
<text x="644" y="330" font-family="Georgia, 'Times New Roman', serif" font-size="42" fill="${INK}">They have the final.</text>
<text x="644" y="384" font-family="Georgia, 'Times New Roman', serif" font-size="42" fill="${GREEN}" font-style="italic">You have everything before it.</text>
<text x="644" y="470" font-family="system-ui, 'Segoe UI', sans-serif" font-size="28" fill="#5d6b60">Free, open-source proof of authorship for artists.</text>
<text x="644" y="510" font-family="system-ui, 'Segoe UI', sans-serif" font-size="28" fill="#5d6b60">Your art never leaves your device.</text>`, '0 0 1280 640'));
console.log('logo files written');
