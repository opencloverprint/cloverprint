// Writes the nine scenes, each posed at its key moment, and the root that
// mounts them at their SPEC.md times. These are the storyboard stills; once
// approved, motion is added to the same files.
//   node tools/pose-board.mjs
import { writeFileSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = resolve(fileURLToPath(new URL('..', import.meta.url)));
mkdirSync(join(HERE, 'compositions'), { recursive: true });

const C = {
  paper: '#f6f1e7', card: '#fffdf8', ink: '#1f2a22', muted: '#5d6b60', green: '#2f8f4e', greenDark: '#1f6b39',
  night: '#161d3a', moon: '#efe0b8', mint: '#9fd3ae', cream: '#fff8e6',
};
const SERIF = "'EB Garamond', serif";
const SANS = "'Inter', sans-serif";

// UI captures are 3840x2160 (1920x1080 at 2x). crop(x, y, w, h) in 1080p
// coordinates, placed into a box, keeps the real pixels sharp.
function crop(src, { x, y, w, h }, box) {
  const s = box.w / w;
  return `<div class="crop" style="left:${box.x}px;top:${box.y}px;width:${box.w}px;height:${Math.round(h * s)}px">
    <img src="${src}" style="width:${Math.round(1920 * s)}px;height:${Math.round(1080 * s)}px;left:${Math.round(-x * s)}px;top:${Math.round(-y * s)}px" alt=""></div>`;
}

const CURSOR = (x, y) => `<svg class="cursor" style="left:${x}px;top:${y}px" viewBox="0 0 24 24" width="56" height="56"><path d="M4 2 L4 20 L9 15.5 L12.5 22.5 L15.5 21 L12 14 L19 14 Z" fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>`;

const BASE = `
  #root { position: absolute; inset: 0; overflow: hidden; }
  .title { position: absolute; font-family: ${SERIF}; font-weight: 600; font-size: 96px; letter-spacing: -0.01em; line-height: 1.05; margin: 0; text-wrap: balance; }
  .crop { position: absolute; overflow: hidden; border-radius: 18px; box-shadow: 0 24px 60px rgba(0,0,0,.18); }
  .crop img { position: absolute; max-width: none; }
  .cursor { position: absolute; z-index: 10; filter: drop-shadow(0 4px 8px rgba(0,0,0,.25)); }
  .label { font-family: ${SANS}; font-weight: 700; }
`;

const scenes = [
  {
    id: 's1-post', start: 0, dur: 3.5, name: 'Someone posted your art',
    css: `#root { background: ${C.paper}; }
      #s1-title { left: 150px; top: 420px; width: 1000px; color: ${C.ink}; }
      #s1-phone { position: absolute; left: 1150px; top: 64px; width: 480px; height: 952px; border-radius: 52px; background: #111; padding: 14px; box-shadow: 0 30px 80px rgba(0,0,0,.25); }
      #s1-screen { width: 100%; height: 100%; border-radius: 40px; background: #fff; overflow: hidden; font-family: ${SANS}; color: #222; }
      .s1-head { display: flex; align-items: center; gap: 14px; padding: 64px 22px 16px; }
      .s1-av { width: 46px; height: 46px; border-radius: 50%; background: #c9c3d9; }
      .s1-handle { font-weight: 700; font-size: 28px; } .s1-time { color: #555; font-size: 24px; font-weight: 400; }
      #s1-art { width: 100%; height: 565px; object-fit: cover; display: block; }
      .s1-bar { display: flex; align-items: center; gap: 12px; padding: 18px 22px 6px; font-size: 30px; font-weight: 700; }
      .s1-heart { color: #e0245e; font-size: 30px; }
      .s1-cap { padding: 4px 22px; font-size: 28px; color: #333; }`,
    html: `<h1 id="s1-title" class="title">Someone posted your art</h1>
      <div id="s1-phone"><div id="s1-screen">
        <div class="s1-head"><div class="s1-av"></div><div><div class="s1-handle">@not_the_artist</div><div class="s1-time">2m</div></div></div>
        <img id="s1-art" src="assets/art/stage-6.png" alt="">
        <div class="s1-bar"><span class="s1-heart">♥</span><span>2,391</span></div>
        <div class="s1-cap">my latest piece ✨</div>
      </div></div>`,
  },
  {
    id: 's2-final', start: 3.5, dur: 3.5, name: 'They have the final',
    css: `#root { background: ${C.night}; }
      #s2-art { position: absolute; left: 520px; top: -330px; width: 1840px; height: 2300px; object-fit: cover; -webkit-mask-image: linear-gradient(90deg, transparent 0, #000 20%); mask-image: linear-gradient(90deg, transparent 0, #000 20%); }
      #s2-title { left: 120px; top: 420px; width: 600px; color: ${C.cream}; text-shadow: 0 4px 30px rgba(10,14,40,.6); }`,
    html: `<img id="s2-art" src="assets/art/stage-6.png" alt=""><h1 id="s2-title" class="title">They have the final</h1>`,
  },
  {
    id: 's3-rewind', start: 7, dur: 8, name: 'You have everything before it',
    css: `#root { background: ${C.night}; }
      #s3-title { left: 120px; top: 300px; width: 900px; color: ${C.mint}; font-style: italic; }
      #s3-card { position: absolute; left: 1110px; top: 70px; width: 752px; height: 940px; border-radius: 22px; overflow: hidden; box-shadow: 0 40px 100px rgba(0,0,0,.5); }
      #s3-card img { width: 100%; height: 100%; object-fit: cover; }
      #s3-stamp { position: absolute; left: 22px; right: 22px; bottom: 22px; background: rgba(18,23,51,.86); border-radius: 14px; padding: 18px 24px; display: flex; justify-content: space-between; color: ${C.cream}; font-size: 32px; }
      #s3-stamp b { color: ${C.mint}; }
      #s3-dates { position: absolute; left: 120px; top: 640px; display: flex; gap: 26px; font-family: ${SANS}; font-weight: 700; font-size: 30px; color: #6f75a3; }
      #s3-dates .on { color: ${C.cream}; }`,
    html: `<h1 id="s3-title" class="title">You have everything before it</h1>
      <div id="s3-dates"><span>2 Mar</span><span>4 Mar</span><span class="on">6 Mar</span><span class="on">9</span><span class="on">11</span><span class="on">14</span></div>
      <div id="s3-card"><img src="assets/art/stage-3.png" alt=""><div id="s3-stamp" class="label"><span>03 · Line art</span><b>sealed 6 Mar</b></div></div>`,
  },
  {
    id: 's4-vault', start: 15, dur: 2.5, name: 'Into the vault',
    css: `#root { background: ${C.paper}; }`,
    html: `${crop('assets/ui/vault-unsealed.png', { x: 240, y: 85, w: 1130, h: 300 }, { x: 60, y: 300, w: 1800 })}
      <div style="position:absolute;left:60px;top:220px;font-family:${SANS};font-weight:700;font-size:30px;color:${C.muted}">Your Moth Queen folder · six real files</div>`,
  },
  {
    id: 's5-seal', start: 17.5, dur: 5, name: 'Seal every stage',
    css: `#root { background: ${C.paper}; }
      #s5-title { left: 120px; top: 870px; color: ${C.ink}; }`,
    html: `${crop('assets/ui/vault-unsealed.png', { x: 1000, y: 0, w: 920, h: 380 }, { x: 0, y: 0, w: 1920 })}
      <h1 id="s5-title" class="title">Seal every stage</h1>${CURSOR(1318, 52)}`,
  },
  {
    id: 's6-chips', start: 22.5, dur: 4, name: 'Anchored in Bitcoin',
    css: `#root { background: ${C.paper}; }
      #s6-title { left: 120px; top: 780px; color: ${C.ink}; }
      #s6-note { position: absolute; left: 124px; top: 900px; font-family: ${SANS}; font-weight: 700; font-size: 28px; color: ${C.muted}; }`,
    html: `${crop('assets/ui/vault-waiting.png', { x: 700, y: 140, w: 660, h: 240 }, { x: 60, y: 60, w: 1800 })}
      <h1 id="s6-title" class="title">Anchored in Bitcoin</h1>
      <div id="s6-note">Board shows "waiting"; the film uses the confirmed "Bitcoin ✓" capture</div>`,
  },
  {
    id: 's7-carmen', start: 26.5, dur: 6.5, name: 'Ask Carmen checks the trail',
    css: `#root { background: ${C.paper}; }`,
    html: `${crop('assets/ui/carmen-waiting.png', { x: 560, y: 400, w: 800, h: 540 }, { x: 210, y: 34, w: 1500 })}`,
  },
  {
    id: 's8-claim', start: 33, dur: 3, name: 'Proof, not promises',
    css: `#root { background: #182048; }
      #s8-art { position: absolute; left: 900px; top: -120px; width: 1680px; height: 2100px; object-fit: cover; -webkit-mask-image: linear-gradient(90deg, transparent 0, #000 22%); mask-image: linear-gradient(90deg, transparent 0, #000 22%); }
      #s8-title { left: 120px; top: 470px; color: ${C.cream}; font-size: 120px; }`,
    html: `<img id="s8-art" src="assets/art/stage-6.png" alt=""><h1 id="s8-title" class="title">Proof, not promises</h1>`,
  },
  {
    id: 's9-end', start: 36, dur: 4, name: 'Cloverprint',
    css: `#root { background: ${C.paper}; }
      #s9-lockup { position: absolute; left: 0; right: 0; top: 300px; display: flex; align-items: center; justify-content: center; gap: 36px; }
      #s9-lockup img { width: 230px; height: 230px; }
      #s9-word { font-family: ${SANS}; font-weight: 900; font-size: 150px; letter-spacing: -0.03em; color: ${C.ink}; }
      #s9-sub { position: absolute; left: 0; right: 0; top: 620px; text-align: center; font-family: ${SANS}; font-weight: 700; font-size: 40px; color: ${C.greenDark}; }
      #s9-url { position: absolute; left: 0; right: 0; top: 690px; text-align: center; font-family: ${SANS}; font-weight: 400; font-size: 36px; color: ${C.muted}; }
      #s9-fine { position: absolute; left: 0; right: 0; top: 940px; text-align: center; font-family: ${SANS}; font-size: 28px; color: ${C.muted}; }`,
    html: `<div id="s9-lockup"><img src="assets/brand/logo-mark.svg" alt=""><div id="s9-word">Cloverprint</div></div>
      <div id="s9-sub">Free · open source · your art never leaves your device</div>
      <div id="s9-url">opencloverprint.github.io/cloverprint</div>
      <div id="s9-fine">Sample artwork drawn with code, not AI</div>`,
  },
];

for (const s of scenes) {
  writeFileSync(join(HERE, 'compositions', `${s.id}.html`), `<template>
  <style>${BASE}${s.css}</style>
  <div id="root" data-composition-id="${s.id}" data-width="1920" data-height="1080">
    ${s.html}
  </div>
  <script>
    // Posed still for the storyboard; motion is added after approval.
    window.__timelines["${s.id}"] = gsap.timeline({ paused: true });
  </script>
</template>
`);
}

const total = 40;
writeFileSync(join(HERE, 'index.html'), `<!doctype html>
<html lang="en" data-composition-variables='[
  {"id":"color-ground","type":"color","label":"Paper","default":"${C.paper}"},
  {"id":"color-ink","type":"color","label":"Ink","default":"${C.ink}"},
  {"id":"color-accent","type":"color","label":"Accent","default":"${C.green}"},
  {"id":"font-display","type":"string","label":"Display font","default":"EB Garamond"}
]'>
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=1920, height=1080" />
    <script src="https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js"></script>
    <style>
      * { margin: 0; padding: 0; box-sizing: border-box; }
      html, body { margin: 0; width: 1920px; height: 1080px; overflow: hidden; background: ${C.paper}; }
      #root { position: relative; width: 100%; height: 100%; }
    </style>
  </head>
  <body>
    <div id="root" data-composition-id="main" data-start="0" data-duration="${total}" data-width="1920" data-height="1080">
${scenes.map((s, i) => `      <div id="${s.id}" class="clip" data-composition-id="${s.id}" data-composition-src="compositions/${s.id}.html" data-start="${s.start}" data-duration="${s.dur}" data-track-index="1" data-track-kind="graphics" data-width="1920" data-height="1080"></div>`).join('\n')}
    </div>
    <script>
      window.__timelines = window.__timelines || {};
      window.__timelines["main"] = gsap.timeline({ paused: true });
    </script>
  </body>
</html>
`);
console.log(`posed ${scenes.length} scenes`);
export { scenes };
