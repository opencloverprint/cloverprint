// Reference screenshots of the real app, for the README and the website.
//
//   node tools/screens.mjs          build the sample vault (first run) and capture
//   node tools/screens.mjs --reset  start the sample vault over
//
// The sample vault lives in the browser's private storage inside a persistent
// profile (scratch/screens-profile), so a later run shows the SAME seals,
// confirmed in Bitcoin by then. Nothing in these screenshots is faked: the
// seals are real stamps on the public calendars, and the sample game's
// commits are real commits (made with git in scratch/sample-game).
//
// Output: docs/screens/*.png (README) and site/screens/*.webp (website).
import { mkdirSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { launch, serve, ROOT, sleep } from './cdp.mjs';
import { stageSvg } from '../site/art.js';

const RESET = process.argv.includes('--reset');
const profileDir = join(ROOT, 'scratch', 'screens-profile');
if (RESET && existsSync(profileDir)) rmSync(profileDir, { recursive: true, force: true });
mkdirSync(profileDir, { recursive: true });
const PNG = join(ROOT, 'docs', 'screens');
const WEBP = join(ROOT, 'site', 'screens');
mkdirSync(PNG, { recursive: true });
mkdirSync(WEBP, { recursive: true });

// ---- the sample project: a small game, built in three commits ----
const GAME = 'moth-game';
const godot = (scene) => `; Engine configuration file.
config_version=5

[application]
config/name="Moth Game"
${scene ? `run/main_scene="res://${scene}"\n` : ''}config/features=PackedStringArray("4.3")
`;
const mothGd = (extra = '') => `extends CharacterBody2D
# The moth drifts toward the nearest light.

@export var speed := 120.0
var light: Node2D
${extra}
func _physics_process(delta: float) -> void:
	if light == null:
		return
	velocity = global_position.direction_to(light.global_position) * speed
	move_and_slide()
`;
const FLUTTER = `var t := 0.0

func _process(delta: float) -> void:
	t += delta
	$Wings.rotation = sin(t * 18.0) * 0.35
`;
const GAME_STEPS = [
  {
    message: 'Prototype: a moth that follows the light',
    files: {
      '.gitignore': 'export/\n.godot/\n',
      'README.md': '# Moth Game\n\nA small game about a moth and a garden full of lanterns.\n',
      'project.godot': godot(null),
      'src/moth.gd': mothGd(),
      'art/moth.svg': stageSvg(1),
    },
  },
  {
    message: 'Garden level and lanterns',
    files: {
      'project.godot': godot('levels/garden.tscn'),
      'levels/garden.tscn': '[gd_scene load_steps=3 format=3]\n\n[ext_resource type="Script" path="res://src/moth.gd" id="1"]\n[ext_resource type="Script" path="res://src/lantern.gd" id="2"]\n\n[node name="Garden" type="Node2D"]\n\n[node name="Moth" type="CharacterBody2D" parent="."]\nscript = ExtResource("1")\n\n[node name="Lantern" type="Area2D" parent="."]\nposition = Vector2(640, 220)\nscript = ExtResource("2")\n',
      'src/lantern.gd': 'extends Area2D\n# A lantern the moth can find. Lit lanterns call the moth over.\n\nsignal lit(lantern: Area2D)\n@export var burning := false\n\nfunc light_up() -> void:\n\tburning = true\n\tlit.emit(self)\n',
      'src/moth.gd': mothGd(FLUTTER),
    },
  },
  {
    message: 'Title screen and the finished moth',
    files: {
      'project.godot': godot('ui/title.tscn'),
      'README.md': '# Moth Game\n\nA small game about a moth and a garden full of lanterns.\n\nOpen `project.godot` in Godot 4.3 and press Play.\n',
      'ui/title.tscn': '[gd_scene load_steps=2 format=3]\n\n[ext_resource type="Script" path="res://src/game.gd" id="1"]\n\n[node name="Title" type="Control"]\nscript = ExtResource("1")\n\n[node name="Start" type="Button" parent="."]\ntext = "Light the first lantern"\n',
      'src/game.gd': 'extends Control\n\nfunc _ready() -> void:\n\t$Start.pressed.connect(_start)\n\nfunc _start() -> void:\n\tget_tree().change_scene_to_file("res://levels/garden.tscn")\n',
      'art/moth.svg': stageSvg(5),
    },
  },
];
// Work since the last commit and the last snapshot, plus a build that .gitignore leaves out.
const GAME_WIP = {
  'levels/pond.tscn': '[gd_scene format=3]\n\n[node name="Pond" type="Node2D"]\n',
  'src/moth.gd': mothGd(FLUTTER + '\nfunc rest_on(lantern: Area2D) -> void:\n\tlight = null\n\tglobal_position = lantern.global_position\n'),
  'export/moth-game.pck': 'a build: left out by .gitignore\n',
};

// The same three steps as real commits, so the snapshots name real commit ids.
// Resolves to one id per step, or null where git isn't installed.
function gameCommits() {
  const dir = join(ROOT, 'scratch', 'sample-game');
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const git = (...a) => execFileSync('git', ['-c', 'user.name=Cloverprint sample', '-c', 'user.email=sample@cloverprint.invalid',
    '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...a], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  try { git('init', '-q', '-b', 'main'); } catch { return null; }
  return GAME_STEPS.map((step) => {
    for (const [path, text] of Object.entries(step.files)) {
      const f = join(dir, ...path.split('/'));
      mkdirSync(dirname(f), { recursive: true });
      writeFileSync(f, text);
    }
    git('add', '-A');
    git('commit', '-q', '-m', step.message);
    return git('rev-parse', 'HEAD');
  });
}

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
  // ---- the sample game: three commits, a snapshot after each, then work in progress ----
  const hasGame = await page.eval(`(async () => {
    for await (const [n] of (await navigator.storage.getDirectory()).entries()) if (n === ${JSON.stringify(GAME)}) return true;
    return false;
  })()`);
  if (!hasGame) {
    console.log('building and sealing the sample game…');
    const commits = gameCommits();
    const write = (files) => page.eval(`(async () => {
      const game = await (await navigator.storage.getDirectory()).getDirectoryHandle(${JSON.stringify(GAME)}, { create: true });
      for (const [path, text] of Object.entries(${JSON.stringify(files)})) {
        const parts = path.split('/'); const name = parts.pop();
        let d = game; for (const p of parts) d = await d.getDirectoryHandle(p, { create: true });
        const w = await (await d.getFileHandle(name, { create: true })).createWritable(); await w.write(text); await w.close();
      }
    })()`);
    for (let i = 0; i < GAME_STEPS.length; i++) {
      await write(GAME_STEPS[i].files);
      if (commits) await write({ '.git/HEAD': 'ref: refs/heads/main\n', '.git/refs/heads/main': commits[i] + '\n' });
      const sealed = await page.eval(`(async () => {
        const V = await import('/lib/vault.js');
        const { artworks } = await V.scanVault(window.__cp.state.root);
        return (await V.seal(artworks.filter(a => a.name === ${JSON.stringify(GAME)}))).snapshots;
      })()`);
      if (sealed !== 1) throw new Error(`snapshot ${i + 1} of the sample game was not sealed`);
    }
    await write(GAME_WIP);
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

  // ---- 2. cards + strip, as files ----
  const imgs = await page.eval(`(async () => {
    const { makeCard, makeStrip } = await import('/lib/card.js');
    const find = (name) => window.__cp.state.scan.artworks.find(a => a.name === name);
    const b64 = (blob) => new Promise(r => { const f = new FileReader(); f.onload = () => r(f.result.split(',')[1]); f.readAsDataURL(blob); });
    const url = 'opencloverprint.github.io/cloverprint/verify';
    return {
      card: await b64(await makeCard(find('Moth Queen'), url)), strip: await b64(await makeStrip(find('Moth Queen'))),
      project: await b64(await makeCard(find(${JSON.stringify(GAME)}), url)),
    };
  })()`);
  writeFileSync(join(PNG, 'clover-card.png'), Buffer.from(imgs.card, 'base64'));
  writeFileSync(join(PNG, 'process-strip.png'), Buffer.from(imgs.strip, 'base64'));
  writeFileSync(join(PNG, 'clover-card-project.png'), Buffer.from(imgs.project, 'base64'));
  console.log('  captured clover-card, process-strip, clover-card-project');

  // ---- 2b. a project: its snapshots, the latest one open, and what changed since ----
  await page.eval(`[...document.querySelectorAll('.side-item')].find(x => x.querySelector('.side-name').textContent === ${JSON.stringify(GAME)}).click()`);
  await page.until(`document.querySelectorAll('.snap-row').length === ${GAME_STEPS.length}`, 15000, 'snapshots');
  await page.eval('document.querySelector(".snap-row").click()');
  await page.until('document.querySelector(".detail .cmd")', 10000, 'snapshot detail');
  await page.eval('(() => { const d = document.querySelector("details.diff"); if (d) d.open = true; })()');
  await save('app-project');

  // ---- 3. unsealed work + selection bar ----
  await page.eval(`[...document.querySelectorAll('.side-item')].find(x => x.textContent.includes('Fern Study')).click()`);
  await sleep(600);
  await save('app-new-work');

  // ---- 4. Ask Carmen with a whole folder: the artwork, then the game ----
  // Copies a work out of the browser's private storage to a real folder.
  const exportWork = async (name) => {
    const list = await page.eval(`(async () => {
      const root = await navigator.storage.getDirectory();
      const out = [];
      const walk = async (dir, prefix) => {
        for await (const [n, h] of dir.entries()) {
          if (h.kind === 'directory') await walk(h, prefix + n + '/'); else out.push(prefix + n);
        }
      };
      await walk(await root.getDirectoryHandle(${JSON.stringify(name)}), '');
      return out;
    })()`);
    const dir = join(ROOT, 'scratch', 'export', name);
    rmSync(dir, { recursive: true, force: true });
    for (const p of list) {
      const b64 = await page.eval(`(async () => {
        let d = await (await navigator.storage.getDirectory()).getDirectoryHandle(${JSON.stringify(name)});
        const parts = ${JSON.stringify(p)}.split('/'); const file = parts.pop();
        for (const x of parts) d = await d.getDirectoryHandle(x);
        const blob = await (await d.getFileHandle(file)).getFile();
        return await new Promise(r => { const f = new FileReader(); f.onload = () => r(f.result.split(',')[1]); f.readAsDataURL(blob); });
      })()`);
      const f = join(dir, ...p.split('/'));
      mkdirSync(dirname(f), { recursive: true });
      writeFileSync(f, Buffer.from(b64, 'base64'));
    }
    return dir;
  };
  const askCarmen = async (dir, shot) => {
    await page.goto(`${server.origin}/verify/`);
    await page.until('document.querySelector(".dropzone")', 10000, 'verify');
    const { root } = await page.send('DOM.getDocument', { depth: -1 });
    const { nodeId } = await page.send('DOM.querySelector', { nodeId: root.nodeId, selector: 'input[webkitdirectory]' });
    await page.send('DOM.setFileInputFiles', { nodeId, files: [dir] });
    await page.until('document.querySelector(".chain")', 90000, 'trail view');
    await sleep(800);
    await save(shot, { w: 900, h: 1100 });
  };
  const queenDir = await exportWork('Moth Queen');
  const gameDir = await exportWork(GAME);
  // Someone who receives the game gets it as it was at the last snapshot: undo the work in progress.
  rmSync(join(gameDir, 'levels', 'pond.tscn'), { force: true });
  writeFileSync(join(gameDir, 'src', 'moth.gd'), GAME_STEPS[1].files['src/moth.gd']);
  await askCarmen(queenDir, 'ask-carmen');
  await askCarmen(gameDir, 'ask-carmen-project');

  // ---- 5. welcome, desktop + phone ----
  await page.goto(`${server.origin}/app/`);
  await page.until('document.querySelector(".welcome h1")', 10000, 'welcome');
  // A first visit has no recent vaults. Forgetting them here doesn't touch the sample vault itself.
  for (let i = 0; i < 5 && await page.eval('!!document.querySelector(".recent")'); i++) {
    await page.eval('document.querySelector(".recent button:last-child").click()');
    await sleep(400);
  }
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
