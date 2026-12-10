// Snapshots: one seal for a whole project folder.
//
// A drawing has a handful of stages, so each file gets its own stamp. A game
// or a code repository has thousands of files that change together, so the
// whole folder is sealed as ONE fingerprint: a plain-text list of every file
// and its SHA-256, and that list is what gets timestamped.
//
// The list is in the format the standard `sha256sum` tool reads, so a
// snapshot can be checked with nothing but that and the official `ots`:
//
//   ots verify <list>.ots -f <list>     when did this list exist?
//   sha256sum -c <list>                 are these the files it lists?
//
// Works on directory handles (browser, or lib/nodefs.js in Node).

import { sha256, toHex } from './sha256.js';
import { parseIgnore, skips, defaultRules, engineRules, isJunk } from './ignore.js';

export const SNAPSHOT_DIR = 'snapshots';
export const MANIFEST_EXT = '.sha256';
const HEADER = '# Cloverprint snapshot 1';
const utf8 = new TextEncoder();

// ---------- is this folder a project? ----------

// Files and folders that mark a project root. Lower case.
const MARKER_NAMES = new Set([
  '.git', '.hg', '.svn',
  'package.json', 'cargo.toml', 'pyproject.toml', 'setup.py', 'requirements.txt', 'go.mod',
  'pom.xml', 'build.gradle', 'build.gradle.kts', 'gemfile', 'composer.json', 'mix.exs',
  'makefile', 'cmakelists.txt', 'meson.build', 'deno.json', 'pubspec.yaml', 'package.swift',
  'project.godot', 'game.project', 'conf.lua', 'main.lua', 'index.html',
]);
const MARKER_ENDINGS = [
  '.sln', '.csproj', '.xcodeproj', '.uproject', '.yyp', '.rpgproject', '.rvproj2', '.gmx',
  '.gdevelop', '.c3proj', '.tscproj', '.unity',
];

// Does a folder with these entry names look like one project (a game, a
// repository, a site) rather than a collection of separate files?
export function looksLikeProject(names) {
  const lower = names.map((n) => n.toLowerCase());
  if (lower.some((n) => MARKER_NAMES.has(n) || MARKER_ENDINGS.some((e) => n.endsWith(e)))) return true;
  return lower.includes('assets') && lower.includes('projectsettings'); // Unity
}

// ---------- listing the files ----------

async function readText(dir, name, max = 1024 * 1024) {
  try {
    const f = await (await dir.getFileHandle(name)).getFile();
    return f.size > max ? null : await f.text();
  } catch { return null; }
}

// Every file in the project that belongs in a snapshot, as
// { name: 'path/from/root', handle, size, modified }, sorted by path.
// `skipped` lists what the ignore rules left out (folders end in "/").
export async function listTree(root, { appDir = 'cloverprint' } = {}) {
  const top = [];
  for await (const [n] of root.entries()) top.push(n);
  const own = parseIgnore((await readText(root, '.cloverprintignore')) || '');
  const base = [...defaultRules(), ...parseIgnore(engineRules(top).join('\n'))];
  const files = [];
  const skipped = [];
  const walk = async (dir, prefix, shared) => {
    const entries = [];
    for await (const e of dir.entries()) entries.push(e);
    if (entries.some(([n, h]) => n === '.gitignore' && h.kind === 'file')) {
      shared = [...shared, ...parseIgnore((await readText(dir, '.gitignore')) || '', prefix)];
    }
    for (const [name, h] of entries) {
      const path = prefix + name;
      const isDir = h.kind === 'directory';
      if (isJunk(name) || (!prefix && name === appDir && isDir)) continue;
      if (skips({ own, shared }, path, isDir)) { skipped.push(isDir ? path + '/' : path); continue; }
      if (isDir) await walk(h, path + '/', shared);
      else {
        const f = await h.getFile();
        files.push({ name: path, handle: h, size: f.size, modified: f.lastModified });
      }
    }
  };
  await walk(root, '', base);
  files.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  skipped.sort();
  return { files, skipped };
}

// ---------- git ----------

const HEX_ID = /^[0-9a-f]{40}([0-9a-f]{24})?$/;
const REF_OK = /^refs\/[A-Za-z0-9._\-/@+]+$/;

async function readPath(dir, path) {
  const parts = path.split('/');
  const name = parts.pop();
  try {
    let d = dir;
    for (const p of parts) d = await d.getDirectoryHandle(p);
    return await readText(d, name);
  } catch { return null; }
}

// The commit that is checked out, read straight from the .git folder.
// A commit id covers the whole history behind it, so sealing a list that
// names it seals that history too. Resolves to { commit, ref } or null.
export async function readGit(root) {
  let git;
  try { git = await root.getDirectoryHandle('.git'); } catch { return null; }
  const head = ((await readText(git, 'HEAD')) || '').trim();
  if (HEX_ID.test(head)) return { commit: head, ref: null };
  const m = /^ref: (\S+)$/.exec(head);
  if (!m || !REF_OK.test(m[1]) || m[1].includes('..')) return null;
  const ref = m[1];
  let commit = ((await readPath(git, ref)) || '').trim();
  if (!HEX_ID.test(commit)) {
    commit = '';
    for (const line of ((await readText(git, 'packed-refs', 64 * 1024 * 1024)) || '').split('\n')) {
      const sp = line.indexOf(' ');
      if (sp > 0 && line.slice(sp + 1).trim() === ref && HEX_ID.test(line.slice(0, sp))) { commit = line.slice(0, sp); break; }
    }
  }
  return commit ? { commit, ref } : null; // no commit yet: nothing to name
}

// ---------- the list itself ----------

// File names are written the way GNU sha256sum writes them: a name with a
// backslash or a line break gets a leading "\" on its line and is escaped.
const needsEscape = (p) => /[\\\n\r]/.test(p);
const escapeName = (p) => p.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/\r/g, '\\r');
const unescapeName = (p) => p.replace(/\\([\\nr])/g, (m, c) => (c === 'n' ? '\n' : c === 'r' ? '\r' : '\\'));
const oneLine = (s) => String(s).replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();

const entryLine = (e) => `${needsEscape(e.path) ? '\\' : ''}${e.sha256} *${needsEscape(e.path) ? escapeName(e.path) : e.path}\n`;

// The fingerprint of the file list alone, without the header. Two snapshots
// with the same tree hold byte-for-byte the same files under the same names.
export function treeOf(entries) {
  return toHex(sha256(utf8.encode(entries.map(entryLine).join(''))));
}

// entries: [{ path, sha256 }] sorted by path. Resolves to the list's text.
export function buildManifest({ work, taken, entries, bytes, git = null, previous = null }) {
  const head = [
    HEADER,
    `# work: ${oneLine(work)}`,
    `# taken: ${taken}`,
    `# files: ${entries.length}`,
    `# bytes: ${bytes}`,
  ];
  if (git?.commit) head.push(`# git-commit: ${git.commit}`);
  if (git?.ref) head.push(`# git-ref: ${oneLine(git.ref)}`);
  if (previous) head.push(`# previous: ${previous}`);
  head.push(
    '#',
    '# Each line below is a file\'s SHA-256 and its path inside the work folder,',
    '# as the files were on disk. A git-commit above is the commit that was',
    '# checked out then; files not yet committed are listed too.',
    '# To check without Cloverprint: "ots verify" this list with its .ots proof,',
    '# then run "sha256sum -c" on it from the work folder.',
  );
  return head.join('\n') + '\n' + entries.map(entryLine).join('');
}

export const isManifestText = (text) => text.startsWith(HEADER.slice(0, -1));

// Read a list back. Throws on anything that isn't one.
export function parseManifest(text) {
  if (!isManifestText(text)) throw new Error('not a Cloverprint snapshot');
  const meta = {};
  const entries = [];
  for (const raw of text.split('\n')) {
    const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
    if (!line) continue;
    if (line.startsWith('#')) {
      const m = /^# ([a-z-]+): (.*)$/.exec(line);
      if (m && !(m[1] in meta)) meta[m[1]] = m[2];
      continue;
    }
    const escaped = line.startsWith('\\');
    const m = /^([0-9a-f]{64}) [ *](.+)$/.exec(escaped ? line.slice(1) : line);
    if (!m) throw new Error('snapshot has a line that is not a file entry');
    entries.push({ sha256: m[1], path: escaped ? unescapeName(m[2]) : m[2] });
  }
  return {
    work: meta.work || '',
    taken: meta.taken || null,
    bytes: Number(meta.bytes) || 0,
    git: meta['git-commit'] ? { commit: meta['git-commit'], ref: meta['git-ref'] || null } : null,
    previous: meta.previous || null,
    entries,
  };
}

export const manifestPath = (sha) => `${SNAPSHOT_DIR}/${sha}${MANIFEST_EXT}`;
