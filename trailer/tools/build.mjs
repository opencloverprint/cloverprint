// Builds the trailer: nine animated scenes (from the approved storyboard
// stills) and the root with music and foley.
//   node tools/build.mjs
//
// UI captures are real. The "Bitcoin ✓" frames use vault-confirmed.png and
// carmen-confirmed.png when tools/capture.mjs --confirm has produced them;
// until then the film shows the real "waiting" state.
import { writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = resolve(fileURLToPath(new URL('..', import.meta.url)));
mkdirSync(join(HERE, 'compositions'), { recursive: true });
const has = (p) => existsSync(join(HERE, p));
const VAULT_TO = has('assets/ui/vault-confirmed.png') ? 'assets/ui/vault-confirmed.png' : 'assets/ui/vault-waiting.png';
const CARMEN = has('assets/ui/carmen-confirmed.png') ? 'assets/ui/carmen-confirmed.png' : 'assets/ui/carmen-waiting.png';

const C = {
  paper: '#f6f1e7', ink: '#1f2a22', muted: '#5d6b60', green: '#2f8f4e', greenDark: '#1f6b39',
  night: '#161d3a', mint: '#9fd3ae', cream: '#fff8e6', dim: '#6f75a3',
};
const SERIF = "'EB Garamond', serif";
const SANS = "'Inter', sans-serif";

// A crop of a 1920x1080 (2x) capture placed into a box; returns the HTML and
// the scale, so callers can map capture coordinates into the frame.
function crop(id, src, { x, y, w, h }, box, extra = '') {
  const s = box.w / w;
  return `<div id="${id}" class="crop" style="left:${box.x}px;top:${box.y}px;width:${box.w}px;height:${Math.round(h * s)}px;${extra}">
    <img src="${src}" style="width:${Math.round(1920 * s)}px;height:${Math.round(1080 * s)}px;left:${Math.round(-x * s)}px;top:${Math.round(-y * s)}px" alt=""></div>`;
}
const CURSOR = (id) => `<svg id="${id}" class="cursor" viewBox="0 0 24 24" width="56" height="56"><path d="M4 2 L4 20 L9 15.5 L12.5 22.5 L15.5 21 L12 14 L19 14 Z" fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>`;

const BASE = `
  #root { position: absolute; inset: 0; overflow: hidden; }
  .title { position: absolute; font-family: ${SERIF}; font-weight: 600; font-size: 96px; letter-spacing: -0.01em; line-height: 1.05; margin: 0; text-wrap: balance; }
  .crop { position: absolute; overflow: hidden; border-radius: 18px; box-shadow: 0 24px 60px rgba(0,0,0,.18); }
  .crop img { position: absolute; max-width: none; }
  .cursor { position: absolute; left: 0; top: 0; z-index: 10; filter: drop-shadow(0 4px 8px rgba(0,0,0,.25)); }
  .label { font-family: ${SANS}; font-weight: 700; }
`;
// Titles arrive with a left-to-right wipe, then hold perfectly still.
const WIPE = (sel, at, dur = 0.45) => `tl.fromTo("${sel}", { clipPath: "inset(-10% 100% -10% 0)" }, { clipPath: "inset(-10% 0% -10% 0)", duration: ${dur}, ease: "power3.out" }, ${at});`;

const scenes = [];

// ---------- 1. the stolen post ----------
scenes.push({
  id: 's1-post', start: 0, dur: 3.5,
  css: `#root { background: ${C.paper}; }
    #s1-title { left: 150px; top: 420px; width: 1000px; color: ${C.ink}; }
    #s1-phone { position: absolute; left: 1150px; top: 64px; width: 480px; height: 952px; border-radius: 52px; background: #111; padding: 14px; box-shadow: 0 30px 80px rgba(0,0,0,.25); transform-origin: 240px 436px; }
    #s1-screen { width: 100%; height: 100%; border-radius: 40px; background: #fff; overflow: hidden; font-family: ${SANS}; color: #222; }
    .s1-head { display: flex; align-items: center; gap: 14px; padding: 64px 22px 16px; }
    .s1-av { width: 46px; height: 46px; border-radius: 50%; background: #c9c3d9; }
    .s1-handle { font-weight: 700; font-size: 28px; } .s1-time { color: #555; font-size: 28px; }
    #s1-art { width: 100%; height: 565px; object-fit: cover; display: block; }
    .s1-bar { display: flex; align-items: center; gap: 12px; padding: 18px 22px 6px; font-size: 30px; font-weight: 700; }
    #s1-heart { color: #e0245e; font-size: 30px; display: inline-block; }
    .s1-cap { padding: 4px 22px; font-size: 28px; color: #333; }`,
  html: `<h1 id="s1-title" class="title">Someone posted your art</h1>
    <div id="s1-phone"><div id="s1-screen">
      <div class="s1-head"><div class="s1-av"></div><div><div class="s1-handle">@not_the_artist</div><div class="s1-time">2m</div></div></div>
      <img id="s1-art" src="assets/art/stage-6.png" alt="">
      <div class="s1-bar"><span id="s1-heart">♥</span><span id="s1-count">2,104</span></div>
      <div class="s1-cap">my latest piece ✨</div>
    </div></div>`,
  js: `const likes = { v: 2104 };
    tl.fromTo(likes, { v: 2104 }, { v: 2391, duration: 2.4, ease: "power1.inOut", onUpdate: () => { document.getElementById("s1-count").textContent = Math.round(likes.v).toLocaleString("en-US"); } }, 0.6);
    [0.7, 1.5, 2.3].forEach((t) => tl.to("#s1-heart", { scale: 1.35, duration: 0.12, yoyo: true, repeat: 1, ease: "power2.out" }, t));
    tl.fromTo("#s1-phone", { scale: 1 }, { scale: 1.035, duration: 2.9, ease: "power1.inOut" }, 0);
    tl.to("#s1-title", { opacity: 0, duration: 0.25, ease: "power2.in" }, 2.95);
    // Push into the post's image: it becomes the next shot.
    tl.to("#s1-phone", { x: -430, y: 40, scale: 4.3, duration: 0.55, ease: "expo.in" }, 2.95);`,
});

// ---------- 2. the final, full frame ----------
scenes.push({
  id: 's2-final', start: 3.5, dur: 3.5,
  css: `#root { background: ${C.night}; }
    #s2-art { position: absolute; left: 520px; top: -330px; width: 1840px; height: 2300px; object-fit: cover; -webkit-mask-image: linear-gradient(90deg, transparent 0, #000 20%); mask-image: linear-gradient(90deg, transparent 0, #000 20%); transform-origin: 60% 40%; }
    #s2-cam { position: absolute; inset: 0; transform-origin: 0 0; }
    #s2-title { left: 120px; top: 420px; width: 600px; color: ${C.cream}; text-shadow: 0 4px 30px rgba(10,14,40,.6); }`,
  html: `<div id="s2-cam"><img id="s2-art" src="assets/art/stage-6.png" alt=""></div><h1 id="s2-title" class="title">They have the final</h1>`,
  js: `tl.fromTo("#s2-art", { x: -480, scale: 1.12 }, { x: 0, scale: 1, duration: 0.9, ease: "expo.out" }, 0);
    ${WIPE('#s2-title', 0.5)}
    tl.to("#s2-title", { opacity: 0, duration: 0.25, ease: "power2.in" }, 3.0);
    // Land on shot 3's first frame: the art full width, centred on the moth.
    tl.fromTo("#s2-cam", { x: 0, y: 0, scale: 1 }, { x: -542.6, y: -315.6, scale: 1.0435, duration: 0.45, ease: "power2.inOut" }, 3.05);`,
});

// ---------- 3. the rewind ----------
const STAGES = [
  ['01 · Thumbnail', '2 Mar'], ['02 · Sketch', '4 Mar'], ['03 · Line art', '6 Mar'],
  ['04 · Flat colours', '9 Mar'], ['05 · Shading', '11 Mar'], ['06 · Final', '14 Mar'],
];
const STEP0 = 1.3, STEP = 1.2;
scenes.push({
  id: 's3-rewind', start: 7, dur: 8,
  css: `#root { background: ${C.night}; }
    #s3-title { left: 120px; top: 300px; width: 900px; color: ${C.mint}; font-style: italic; }
    #s3-card { position: absolute; left: 1110px; top: 70px; width: 752px; height: 940px; border-radius: 22px; overflow: hidden; box-shadow: 0 40px 100px rgba(0,0,0,.5); }
    #s3-card img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
    .s3-stamp { position: absolute; left: 22px; right: 22px; bottom: 22px; background: rgba(18,23,51,.86); border-radius: 14px; padding: 18px 24px; display: flex; justify-content: space-between; color: ${C.cream}; font-size: 32px; opacity: 0; }
    .s3-stamp b { color: ${C.mint}; }
    #s3-dates { position: absolute; left: 120px; top: 640px; display: flex; gap: 26px; font-family: ${SANS}; font-weight: 700; font-size: 30px; color: ${C.cream}; }`,
  html: `<h1 id="s3-title" class="title">You have everything before it</h1>
    <div id="s3-dates">${STAGES.map((s, i) => `<span id="s3-d${i + 1}">${s[1]}</span>`).join('')}</div>
    <div id="s3-card">
      ${STAGES.map((_, i) => `<img id="s3-i${i + 1}" src="assets/art/stage-${i + 1}.png" alt="">`).join('\n      ')}
      ${STAGES.map((s, i) => `<div id="s3-s${i + 1}" class="s3-stamp label"><span>${s[0]}</span><b>sealed ${s[1]}</b></div>`).join('\n      ')}
    </div>`,
  js: `// From full frame (where shot 2 left the art) into the card.
    tl.fromTo("#s3-card", { x: -526, y: 0, scale: 2.553, borderRadius: 0 }, { x: 0, y: 0, scale: 1, borderRadius: 22, duration: 0.9, ease: "expo.inOut" }, 0);
    tl.fromTo("#s3-s6", { opacity: 0 }, { opacity: 1, duration: 0.2 }, 0.55);
    ${WIPE('#s3-title', 1.0)}
    tl.fromTo("#s3-dates", { opacity: 0 }, { opacity: 1, duration: 0.3 }, 1.3);
    // Un-draw: each step removes the newest stage and steps the stamp back.
    ${[6, 5, 4, 3, 2].map((n, k) => {
      const t = (STEP0 + k * STEP).toFixed(2);
      return `tl.to("#s3-i${n}", { opacity: 0, duration: 0.33, ease: "power1.inOut" }, ${t});
    tl.to("#s3-s${n}", { opacity: 0, duration: 0.15 }, ${t});
    tl.fromTo("#s3-s${n - 1}", { opacity: 0 }, { opacity: 1, duration: 0.2 }, ${t} + 0.12);
    tl.to("#s3-d${n}", { color: "${C.dim}", duration: 0.25 }, ${t});`;
    }).join('\n    ')}
    // Out: the thumbnail shrinks into the first tile of the vault.
    tl.to(["#s3-title", "#s3-dates", "#s3-s1"], { opacity: 0, duration: 0.25, ease: "power2.in" }, 7.3);
    tl.to("#s3-card", { x: -1254, y: 44, scale: 0.31, borderRadius: 40, duration: 0.6, ease: "expo.in" }, 7.4);`,
});

// ---------- 4. into the vault ----------
scenes.push({
  id: 's4-vault', start: 15, dur: 2.5,
  css: `#root { background: ${C.paper}; }
    #s4-label { position: absolute; left: 60px; top: 220px; font-family: ${SANS}; font-weight: 700; font-size: 30px; color: ${C.muted}; }
    #s4-panel { transform-origin: 88% 0%; }`,
  html: `${crop('s4-panel', 'assets/ui/vault-unsealed.png', { x: 240, y: 85, w: 1130, h: 300 }, { x: 60, y: 300, w: 1800 })}
    <div id="s4-label">Six real files</div>`,
  js: `// The thumbnail tile is already there; the other five fall in beside it.
    tl.fromTo("#s4-panel", { clipPath: "inset(0 83% 0 0 round 18px)" }, { clipPath: "inset(0 0% 0 0 round 18px)", duration: 0.95, ease: "power2.inOut" }, 0.1);
    ${WIPE('#s4-label', 0.25)}
    tl.to("#s4-label", { opacity: 0, duration: 0.2 }, 2.05);
    tl.to("#s4-panel", { scale: 1.25, duration: 0.45, ease: "expo.in" }, 2.05);`,
});

// ---------- 5. seal ----------
const S5 = { x: 1000, y: 0, w: 920, h: 380 };
scenes.push({
  id: 's5-seal', start: 17.5, dur: 5,
  css: `#root { background: ${C.paper}; }
    #s5-ui { position: absolute; inset: 0; transform-origin: 70% 5%; }
    #s5-title { left: 120px; top: 870px; color: ${C.ink}; }`,
  html: `<div id="s5-ui">${crop('s5-before', 'assets/ui/vault-unsealed.png', S5, { x: 0, y: 0, w: 1920 }, 'border-radius:0')}
    ${crop('s5-after', 'assets/ui/vault-waiting.png', S5, { x: 0, y: 0, w: 1920 }, 'border-radius:0;opacity:0')}</div>
    <h1 id="s5-title" class="title">Seal every stage</h1>${CURSOR('s5-cursor')}`,
  js: `tl.fromTo("#s5-ui", { scale: 1.08 }, { scale: 1, duration: 0.6, ease: "expo.out" }, 0);
    tl.fromTo("#s5-cursor", { x: 1900, y: 760 }, { x: 1318, y: 52, duration: 0.85, ease: "power3.out" }, 0.3);
    ${WIPE('#s5-title', 0.6)}
    // The click causes the change, on the same frame.
    tl.fromTo("#s5-cursor", { scale: 1 }, { scale: 0.82, duration: 0.08, yoyo: true, repeat: 1, ease: "power2.out" }, 1.3);
    tl.fromTo("#s5-after", { opacity: 0 }, { opacity: 1, duration: 0.2, ease: "none" }, 1.33);
    tl.to("#s5-cursor", { x: 1960, y: 900, duration: 0.6, ease: "power2.in" }, 3.9);`,
});

// ---------- 6. the chips ----------
const S6 = { x: 700, y: 140, w: 660, h: 240 };
const s6scale = 1800 / S6.w;
// Tile columns (1080p capture x): tile k starts at 264 + (k-1)*180.5, 168 wide.
const cols = [3, 4, 5, 6].map((k) => {
  const x0 = 264 + (k - 1) * 180.5, x1 = x0 + 172;
  return [Math.max(0, Math.round((x0 - S6.x) * s6scale)), Math.round((x1 - S6.x) * s6scale)];
});
scenes.push({
  id: 's6-chips', start: 22.5, dur: 4,
  css: `#root { background: ${C.paper}; }
    #s6-ui { position: absolute; inset: 0; transform-origin: 50% 30%; }
    #s6-title { left: 120px; top: 780px; color: ${C.ink}; }`,
  html: `<div id="s6-ui">${crop('s6-base', 'assets/ui/vault-waiting.png', S6, { x: 60, y: 60, w: 1800 })}
    ${cols.map(([a, b], i) => crop(`s6-c${i}`, VAULT_TO, S6, { x: 60, y: 60, w: 1800 }, `clip-path:inset(0 ${1800 - b}px 0 ${a}px);box-shadow:none;opacity:0`)).join('\n    ')}</div>
    <h1 id="s6-title" class="title">Anchored in Bitcoin</h1>`,
  js: `tl.fromTo("#s6-ui", { scale: 1 }, { scale: 1.03, duration: 4, ease: "none" }, 0);
    ${cols.map((_, i) => `tl.fromTo("#s6-c${i}", { opacity: 0 }, { opacity: 1, duration: 0.18 }, ${(0.25 + i * 0.25).toFixed(2)});`).join('\n    ')}
    ${WIPE('#s6-title', 0.7)}`,
});

// ---------- 7. Ask Carmen ----------
const S7 = { x: 560, y: 400, w: 800, h: 540 }, s7s = 1500 / S7.w;
const rowY = [697, 733, 770, 806, 842, 878].map((d) => Math.round(34 + (d * 0.745 - S7.y) * s7s));
scenes.push({
  id: 's7-carmen', start: 26.5, dur: 6.5,
  css: `#root { background: ${C.paper}; }
    #s7-ui { position: absolute; inset: 0; transform-origin: 50% 82%; }
    .s7-row { position: absolute; left: 236px; width: 1440px; height: 54px; border-radius: 10px; background: rgba(47,143,78,.13); border-left: 6px solid ${C.green}; opacity: 0; }`,
  html: `<div id="s7-ui">${crop('s7-panel', CARMEN, S7, { x: 210, y: 34, w: 1500 })}
    ${rowY.map((y, i) => `<div id="s7-r${i}" class="s7-row" style="top:${y - 27}px"></div>`).join('\n    ')}</div>`,
  js: `tl.fromTo("#s7-panel", { scale: 0.94 }, { scale: 1, duration: 0.5, ease: "power3.out" }, 0);
    ${rowY.map((_, i) => `tl.fromTo("#s7-r${i}", { opacity: 0 }, { opacity: 1, duration: 0.2 }, ${(0.9 + i * 0.4).toFixed(2)});`).join('\n    ')}
    // Then the camera moves to the verdict.
    tl.to("#s7-ui", { scale: 1.35, y: -120, duration: 0.7, ease: "power2.inOut" }, 3.6);`,
});

// ---------- 8. the claim ----------
scenes.push({
  id: 's8-claim', start: 33, dur: 3,
  css: `#root { background: #182048; }
    #s8-art { position: absolute; left: 900px; top: -120px; width: 1680px; height: 2100px; object-fit: cover; -webkit-mask-image: linear-gradient(90deg, transparent 0, #000 22%); mask-image: linear-gradient(90deg, transparent 0, #000 22%); transform-origin: 50% 30%; }
    #s8-title { left: 120px; top: 470px; color: ${C.cream}; font-size: 120px; }
    #s8-wipe { position: absolute; inset: 0; background: ${C.paper}; clip-path: circle(0% at 1740px 573px); }`,
  html: `<img id="s8-art" src="assets/art/stage-6.png" alt=""><h1 id="s8-title" class="title">Proof, not promises</h1><div id="s8-wipe"></div>`,
  js: `tl.fromTo("#s8-art", { scale: 1 }, { scale: 1.06, duration: 3, ease: "none" }, 0);
    ${WIPE('#s8-title', 0.3, 0.5)}
    // The moon opens into the paper of the end card.
    tl.fromTo("#s8-wipe", { clipPath: "circle(0% at 1740px 573px)" }, { clipPath: "circle(130% at 1740px 573px)", duration: 0.5, ease: "expo.in" }, 2.5);`,
});

// ---------- 9. end card ----------
scenes.push({
  id: 's9-end', start: 36, dur: 4,
  css: `#root { background: ${C.paper}; }
    #s9-lockup { position: absolute; left: 0; right: 0; top: 300px; display: flex; align-items: center; justify-content: center; gap: 36px; }
    #s9-mark { width: 230px; height: 230px; }
    #s9-word { font-family: ${SANS}; font-weight: 900; font-size: 150px; letter-spacing: -0.03em; color: ${C.ink}; }
    #s9-sub { position: absolute; left: 0; right: 0; top: 620px; text-align: center; font-family: ${SANS}; font-weight: 700; font-size: 40px; color: ${C.greenDark}; }
    #s9-url { position: absolute; left: 0; right: 0; top: 690px; text-align: center; font-family: ${SANS}; font-weight: 400; font-size: 36px; color: ${C.muted}; }
    #s9-fine { position: absolute; left: 0; right: 0; top: 940px; text-align: center; font-family: ${SANS}; font-size: 28px; color: ${C.muted}; }`,
  html: `<div id="s9-lockup"><img id="s9-mark" src="assets/brand/logo-mark.svg" alt=""><div id="s9-word">Cloverprint</div></div>
    <div id="s9-sub">Free · open source · your art never leaves your device</div>
    <div id="s9-url">opencloverprint.github.io/cloverprint</div>
    <div id="s9-fine">Sample artwork drawn with code, not AI</div>`,
  js: `// The fingerprint opens out from its core, like a print being pressed.
    tl.fromTo("#s9-mark", { clipPath: "circle(0% at 50% 47%)", rotation: -10 }, { clipPath: "circle(75% at 50% 47%)", rotation: 0, duration: 0.9, ease: "expo.out" }, 0.1);
    tl.fromTo("#s9-word", { clipPath: "inset(-20% 100% -20% 0)" }, { clipPath: "inset(-20% 0% -20% 0)", duration: 0.55, ease: "power3.out" }, 0.65);
    ${WIPE('#s9-sub', 1.3)}
    ${WIPE('#s9-url', 1.55)}
    tl.fromTo("#s9-fine", { opacity: 0 }, { opacity: 1, duration: 0.35 }, 1.6);`,
});

for (const s of scenes) {
  writeFileSync(join(HERE, 'compositions', `${s.id}.html`), `<template>
  <style>${BASE}${s.css}</style>
  <div id="root" data-composition-id="${s.id}" data-width="1920" data-height="1080">
    ${s.html}
  </div>
  <script>
    const tl = gsap.timeline({ paused: true });
    ${s.js}
    window.__timelines["${s.id}"] = tl;
  </script>
</template>
`);
}

// ---------- sound ----------
// Peaks: pencil/tap ~0.04 s into the file, the latch at 0.278 s. Each lands
// one frame (0.033 s) after its picture.
const at = (t, peak) => Math.max(0, +(t - peak + 0.033).toFixed(3));
const sfx = [];
[6, 5, 4, 3, 2].forEach((_, k) => sfx.push(['pencil-' + (k % 2 ? 'b' : 'a'), at(7 + STEP0 + k * STEP, 0.045), 0.55, 1.0]));
[0.3, 0.45, 0.6, 0.75, 0.9].forEach((t, k) => sfx.push(['tap-' + (k % 2 ? 'b' : 'a'), at(15 + t, 0.035), 0.35, 0.8]));
sfx.push(['seal-latch', at(17.5 + 1.3, 0.278), 0.55, 1.4]);
[0.25, 0.5, 0.75, 1.0].forEach((t, k) => sfx.push(['tap-' + (k % 2 ? 'a' : 'b'), at(22.5 + t, 0.035), 0.35, 0.9]));
rowY.forEach((_, k) => sfx.push(['tap-' + (k % 2 ? 'b' : 'a'), at(26.5 + 0.9 + k * 0.4, 0.035), 0.35, 0.5]));

const audio = [
  `<audio id="music-flutes" src="assets/audio/vltava-flutes.wav" data-start="0" data-duration="19.0" data-volume="1" data-fade-out="0.4" data-track-index="10"></audio>`,
  // The theme's first strong beat (61.9 s in the recording) lands on the Seal click at 18.8 s.
  `<audio id="music-theme" src="assets/audio/vltava-theme.wav" data-start="18.65" data-duration="21.35" data-volume="1" data-track-index="11"></audio>`,
  ...sfx.map(([name, t, d, v], i) => `<audio id="sfx-${i + 1}" src="assets/audio/${name}.wav" data-start="${t}" data-duration="${d}" data-volume="${v}" data-track-index="${12 + (i % 3)}"></audio>`),
];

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
    <div id="root" data-composition-id="main" data-start="0" data-duration="40" data-width="1920" data-height="1080">
${scenes.map((s) => `      <div id="${s.id}" class="clip" data-composition-id="${s.id}" data-composition-src="compositions/${s.id}.html" data-start="${s.start}" data-duration="${s.dur}" data-track-index="1" data-track-kind="graphics" data-width="1920" data-height="1080"></div>`).join('\n')}
      ${audio.join('\n      ')}
    </div>
    <script>
      window.__timelines = window.__timelines || {};
      window.__timelines["main"] = gsap.timeline({ paused: true });
    </script>
  </body>
</html>
`);
console.log(`built ${scenes.length} scenes, ${sfx.length} effects; vault: ${VAULT_TO}; carmen: ${CARMEN}`);
