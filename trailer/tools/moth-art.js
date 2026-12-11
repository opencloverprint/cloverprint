// "Moth Queen": an illustration drawn by code in six stages. The website and the
// reference screenshots no longer use it (they show museum art, see site/art.js);
// only this trailer draft still does. No AI involved: every shape is written out below.

const W = 800, H = 1000;

export const STAGES = [
  { key: 'thumb', name: '01 thumbnail.png', label: 'Thumbnail', es: 'Miniatura', day: 2 },
  { key: 'sketch', name: '02 sketch.png', label: 'Sketch', es: 'Boceto', day: 4 },
  { key: 'lines', name: '03 lines.png', label: 'Line art', es: 'Entintado', day: 6 },
  { key: 'flats', name: '04 flats.png', label: 'Flat colours', es: 'Colores planos', day: 9 },
  { key: 'shading', name: '05 shading.png', label: 'Shading', es: 'Sombreado', day: 11 },
  { key: 'final', name: '06 final.png', label: 'Final', es: 'Final', day: 14 },
];

// Seeded randomness, so every render of a stage is identical.
function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
function jitter(d, amount, rand) {
  return d.replace(/-?\d+(\.\d+)?/g, (n) => (parseFloat(n) + (rand() - 0.5) * 2 * amount).toFixed(1));
}

// ---- geometry (left half; mirrored for the right) ----
const UPPER = 'M392 452 C330 360 220 286 140 300 C78 312 70 380 104 430 C140 482 250 532 392 528 Z';
const LOWER = 'M394 540 C320 548 226 600 214 664 C204 724 252 760 300 742 C350 722 384 650 396 600 Z';
const UPPER_INNER = 'M370 462 C318 398 238 346 172 350 C130 354 122 394 146 426 C178 466 270 506 370 506 Z';
const VEINS = [
  'M392 470 C320 430 230 380 150 352', 'M392 486 C320 470 230 452 120 410',
  'M392 500 C330 500 250 500 160 470', 'M396 560 C340 590 280 640 240 700',
  'M396 572 C360 620 330 680 300 730',
];
const BODY = 'M400 410 C424 410 430 470 428 540 C426 610 414 650 400 652 C386 650 374 610 372 540 C370 470 376 410 400 410 Z';
const HEAD = { cx: 400, cy: 396, r: 28 };
const ANTENNA = 'M392 374 C380 330 350 290 312 270 M312 270 C304 266 298 274 306 280';
const MOON = { cx: 400, cy: 330, r: 230 };
const SPOTS = [{ cx: 214, cy: 412, r: 40 }, { cx: 286, cy: 668, r: 24 }];
const STEMS = [
  { d: 'M150 1000 C160 900 150 820 120 760', leaves: [[138, 900, -30], [128, 830, 25], [122, 780, -40]] },
  { d: 'M250 1000 C248 930 268 880 300 840', leaves: [[252, 950, 30], [262, 896, -20], [288, 852, 40]] },
  { d: 'M660 1000 C650 910 672 840 700 790', leaves: [[656, 940, -35], [664, 870, 30], [690, 806, -25]] },
  { d: 'M560 1000 C570 940 556 890 530 860', leaves: [[566, 952, 25], [552, 900, -35]] },
];
const LEAF = 'M0 0 C14 -10 34 -10 46 0 C34 10 14 10 0 0 Z';

const mirror = (inner) => `<g>${inner}</g><g transform="translate(${W} 0) scale(-1 1)">${inner}</g>`;
const leaves = (s, fill, stroke, sw, extra = '') => s.leaves.map(([x, y, a]) =>
  `<path d="${LEAF}" transform="translate(${x} ${y}) rotate(${a}) scale(1.4)" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" ${extra}/>`).join('');

const PAPER = '#f4efe4';
const INK = '#2a2420';

function thumb() {
  const r = rng(7);
  const blob = (d, fill, op) => `<path d="${jitter(d, 14, r)}" fill="${fill}" opacity="${op}"/>`;
  return `<rect width="${W}" height="${H}" fill="${PAPER}"/>
  <rect x="40" y="40" width="720" height="920" fill="none" stroke="#8a847a" stroke-width="3" opacity=".5"/>
  <circle cx="${MOON.cx}" cy="${MOON.cy}" r="${MOON.r}" fill="#cfc8bb" opacity=".7"/>
  ${mirror(blob(UPPER, '#6e675d', 0.75) + blob(LOWER, '#6e675d', 0.65))}
  ${blob(BODY, '#4a443c', 0.9)}
  <rect x="40" y="840" width="720" height="120" fill="#7d776c" opacity=".55"/>`;
}

function sketch() {
  const r = rng(11);
  const pass = (d, n, amt, w = 1.6) => Array.from({ length: n }, () =>
    `<path d="${jitter(d, amt, r)}" fill="none" stroke="#5b5650" stroke-width="${w}" stroke-linecap="round" opacity=".55"/>`).join('');
  const circle = (c, n) => Array.from({ length: n }, () => {
    const dx = (r() - 0.5) * 8, dy = (r() - 0.5) * 8, dr = (r() - 0.5) * 8;
    return `<circle cx="${c.cx + dx}" cy="${c.cy + dy}" r="${c.r + dr}" fill="none" stroke="#5b5650" stroke-width="1.4" opacity=".45"/>`;
  }).join('');
  return `<rect width="${W}" height="${H}" fill="${PAPER}"/>
  ${circle(MOON, 3)}
  ${mirror(pass(UPPER, 3, 7) + pass(LOWER, 3, 7) + pass(UPPER_INNER, 2, 6, 1.2) + SPOTS.map((s) => circle(s, 2)).join(''))}
  ${pass(BODY, 3, 5)}${circle(HEAD, 2)}${mirror(pass(ANTENNA, 2, 4))}
  ${STEMS.map((s) => pass(s.d, 2, 6) + leaves(s, 'none', '#5b5650', 1.3, 'opacity=".5"')).join('')}
  <path d="M60 940 C200 930 600 930 740 942" stroke="#5b5650" stroke-width="1.4" fill="none" opacity=".4"/>`;
}

function lines(withFill) {
  const st = `fill="none" stroke="${INK}" stroke-width="3.2" stroke-linejoin="round" stroke-linecap="round"`;
  const thin = `fill="none" stroke="${INK}" stroke-width="1.8" stroke-linecap="round"`;
  const f = withFill || {};
  const wing = (d, fill) => `<path d="${d}" fill="${fill || 'none'}" stroke="${INK}" stroke-width="3.2" stroke-linejoin="round"/>`;
  return `
  <circle cx="${MOON.cx}" cy="${MOON.cy}" r="${MOON.r}" fill="${f.moon || 'none'}" stroke="${INK}" stroke-width="2.4"/>
  ${STEMS.map((s) => `<path d="${s.d}" ${st}/>` + leaves(s, f.leaf || 'none', INK, 2.2)).join('')}
  ${mirror(
    wing(UPPER, f.upper) + wing(LOWER, f.lower)
    + `<path d="${UPPER_INNER}" fill="${f.inner || 'none'}" stroke="${INK}" stroke-width="2"/>`
    + VEINS.map((v) => `<path d="${v}" ${thin}/>`).join('')
    + SPOTS.map((s) => `<circle cx="${s.cx}" cy="${s.cy}" r="${s.r}" fill="${f.spot || 'none'}" stroke="${INK}" stroke-width="2.6"/>
       <circle cx="${s.cx}" cy="${s.cy}" r="${s.r * 0.45}" fill="${f.pupil || 'none'}" stroke="${INK}" stroke-width="2"/>`).join('')
    + `<path d="${ANTENNA}" ${st}/>`)}
  <path d="${BODY}" fill="${f.body || 'none'}" stroke="${INK}" stroke-width="3.2"/>
  ${[450, 490, 530, 570, 610].map((y) => `<path d="M${380 + (y - 450) / 20} ${y} Q400 ${y + 8} ${420 - (y - 450) / 20} ${y}" ${thin}/>`).join('')}
  <circle cx="${HEAD.cx}" cy="${HEAD.cy}" r="${HEAD.r}" fill="${f.body || 'none'}" stroke="${INK}" stroke-width="3.2"/>`;
}

const FLATS = {
  moon: '#efe0b8', upper: '#d99a3c', lower: '#c2662f', inner: '#e8b75a', spot: '#2f7f7a',
  pupil: '#1d2b3a', body: '#6b4a3a', leaf: '#3f6f55',
};

function flats() {
  return `<rect width="${W}" height="${H}" fill="#26305a"/>${lines(FLATS)}`;
}

const DEFS = `<defs>
  <radialGradient id="moonG" cx="45%" cy="40%" r="65%"><stop offset="0" stop-color="#fff6dc"/><stop offset=".7" stop-color="#efdcae"/><stop offset="1" stop-color="#d9c08a"/></radialGradient>
  <radialGradient id="skyG" cx="50%" cy="32%" r="80%"><stop offset="0" stop-color="#3a4a85"/><stop offset=".55" stop-color="#1f2850"/><stop offset="1" stop-color="#121733"/></radialGradient>
  <radialGradient id="glowG" cx="50%" cy="50%" r="50%"><stop offset=".55" stop-color="#ffe9b0" stop-opacity=".35"/><stop offset="1" stop-color="#ffe9b0" stop-opacity="0"/></radialGradient>
  <linearGradient id="upperG" x1="1" y1=".5" x2="0" y2=".2"><stop offset="0" stop-color="#b8752a"/><stop offset=".5" stop-color="#e3a84a"/><stop offset="1" stop-color="#f2c56a"/></linearGradient>
  <linearGradient id="lowerG" x1="1" y1="0" x2=".2" y2="1"><stop offset="0" stop-color="#9c4a22"/><stop offset="1" stop-color="#d77b3a"/></linearGradient>
  <radialGradient id="spotG" cx="40%" cy="35%" r="70%"><stop offset="0" stop-color="#57b3a9"/><stop offset="1" stop-color="#1f5d5a"/></radialGradient>
  <linearGradient id="bodyG" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#4a3127"/><stop offset=".5" stop-color="#8a634d"/><stop offset="1" stop-color="#4a3127"/></linearGradient>
  <linearGradient id="leafG" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#3b7357"/><stop offset="1" stop-color="#7fb894"/></linearGradient>
  <linearGradient id="groundG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#121733" stop-opacity="0"/><stop offset="1" stop-color="#0b0f24" stop-opacity=".7"/></linearGradient>
</defs>`;

function shading(final) {
  const fills = {
    moon: 'url(#moonG)', upper: 'url(#upperG)', lower: 'url(#lowerG)', inner: '#f0c066',
    spot: 'url(#spotG)', pupil: '#16202c', body: 'url(#bodyG)', leaf: 'url(#leafG)',
  };
  const r = rng(23);
  const stars = final ? Array.from({ length: 70 }, () => {
    const x = r() * W, y = r() * 760, s = r() * 1.8 + 0.4;
    return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${s.toFixed(2)}" fill="#fff8e6" opacity="${(0.35 + r() * 0.6).toFixed(2)}"/>`;
  }).join('') : '';
  const scales = final ? mirror(Array.from({ length: 46 }, () => {
    const t = r(), x = 150 + t * 220, y = 330 + r() * 170 + (1 - t) * 40;
    return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${(1.5 + r() * 2.5).toFixed(1)}" fill="#fff2c8" opacity=".45"/>`;
  }).join('')) : '';
  const craters = `<circle cx="330" cy="260" r="26" fill="#d8c18f" opacity=".45"/><circle cx="470" cy="210" r="16" fill="#d8c18f" opacity=".4"/><circle cx="520" cy="420" r="34" fill="#d8c18f" opacity=".35"/>`;
  return `${DEFS}<rect width="${W}" height="${H}" fill="url(#skyG)"/>
  ${final ? `<circle cx="${MOON.cx}" cy="${MOON.cy}" r="${MOON.r + 120}" fill="url(#glowG)"/>` : ''}
  ${stars}
  ${lines(fills)}
  ${craters}
  ${mirror(`<path d="${UPPER}" fill="#000" opacity=".12" transform="translate(6 10)"/>`)}
  ${scales}
  ${final ? `<rect y="780" width="${W}" height="220" fill="url(#groundG)"/>
    ${mirror('<path d="M300 380 C270 360 230 352 200 360" stroke="#fff6dc" stroke-width="3" fill="none" opacity=".6" stroke-linecap="round"/>')}
    <circle cx="392" cy="388" r="5" fill="#fff6dc" opacity=".8"/>` : ''}`;
}

const RENDER = { thumb, sketch, lines: () => `<rect width="${W}" height="${H}" fill="${PAPER}"/>${lines()}`, flats, shading: () => shading(false), final: () => shading(true) };

export function stageSvg(i, attrs = '') {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" ${attrs}>${RENDER[STAGES[i].key]()}</svg>`;
}
