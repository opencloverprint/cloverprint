// Folders on disk, in the shape of the browser's File System Access API,
// so the vault code runs unchanged in Node (the command-line tool).
//
// Only what the vault uses. Symbolic links are never followed: a link could
// point outside the folder, or back into it forever.

import { promises as fs, openAsBlob, constants } from 'node:fs';
import { join, basename, resolve } from 'node:path';

const err = (name, message) => Object.assign(new Error(message), { name });
const notFound = (p) => err('NotFoundError', `${p} not found`);
const mismatch = (p) => err('TypeMismatchError', `${p} is the wrong kind`);
// A name is one path segment: never a way up or across.
function safe(name) {
  if (!name || name === '.' || name === '..' || /[/\\\0]/.test(name)) throw err('TypeError', `bad name: ${name}`);
  return name;
}

async function kindOf(path) {
  try {
    const st = await fs.lstat(path);
    return st.isDirectory() ? 'directory' : st.isFile() ? 'file' : 'other';
  } catch (e) {
    if (e.code === 'ENOENT' || e.code === 'ENOTDIR') return null;
    throw e;
  }
}

export class NodeFile {
  constructor(path) { this.kind = 'file'; this.path = path; this.name = basename(path); }

  // A File backed by the disk: nothing is read until someone asks for bytes.
  async getFile() {
    const st = await fs.stat(this.path);
    return new File([await openAsBlob(this.path)], this.name, { lastModified: Math.floor(st.mtimeMs) });
  }

  // Writes go to a temporary file that replaces the real one on close, so a
  // crash can't leave half a trail.
  async createWritable() {
    const tmp = `${this.path}.cloverprint-tmp`;
    const fh = await fs.open(tmp, 'w');
    const path = this.path;
    return {
      async write(data) {
        // A Blob can be a whole video: it goes to disk piece by piece.
        if (data instanceof Blob) { for await (const chunk of data.stream()) await fh.write(chunk); return; }
        await fh.write(typeof data === 'string' ? Buffer.from(data, 'utf8') : data);
      },
      async close() { await fh.close(); await fs.rename(tmp, path); },
      async abort() { try { await fh.close(); } catch { /* closed */ } await fs.rm(tmp, { force: true }); },
    };
  }

  async isSameEntry(o) { return o instanceof NodeFile && resolve(o.path) === resolve(this.path); }
}

export class NodeDir {
  constructor(path) { this.kind = 'directory'; this.path = resolve(path); this.name = basename(this.path); }

  async *entries() {
    const list = await fs.readdir(this.path, { withFileTypes: true });
    list.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const d of list) {
      const p = join(this.path, d.name);
      if (d.isDirectory()) yield [d.name, new NodeDir(p)];
      else if (d.isFile()) yield [d.name, new NodeFile(p)];
    }
  }

  async getDirectoryHandle(name, { create = false } = {}) {
    const p = join(this.path, safe(name));
    const k = await kindOf(p);
    if (k === 'directory') return new NodeDir(p);
    if (k) throw mismatch(name);
    if (!create) throw notFound(name);
    await fs.mkdir(p);
    return new NodeDir(p);
  }

  async getFileHandle(name, { create = false } = {}) {
    const p = join(this.path, safe(name));
    const k = await kindOf(p);
    if (k === 'file') return new NodeFile(p);
    if (k) throw mismatch(name);
    if (!create) throw notFound(name);
    await (await fs.open(p, 'wx')).close();
    return new NodeFile(p);
  }

  async removeEntry(name, { recursive = false } = {}) {
    const p = join(this.path, safe(name));
    if (!(await kindOf(p))) throw notFound(name);
    await fs.rm(p, { recursive });
  }

  // Copy a file in as `name` without reading it through memory. Where the
  // disk can share the bytes between the two (APFS, Btrfs, XFS) the copy is
  // instant and takes no extra space until one of them changes. `was` is the
  // File that was fingerprinted: if the file has changed since, the copy is
  // of something else, so it is thrown away.
  async cloneFile(src, name, was) {
    const dst = join(this.path, safe(name));
    await fs.copyFile(src.path, dst, constants.COPYFILE_FICLONE | constants.COPYFILE_EXCL);
    const st = await fs.stat(src.path);
    if (st.size !== was.size || Math.floor(st.mtimeMs) !== was.lastModified) {
      await fs.rm(dst, { force: true });
      throw err('NotReadableError', `${src.name} changed while it was being copied`);
    }
    await fs.chmod(dst, 0o444).catch(() => { /* some disks have no such thing */ });
  }

  async isSameEntry(o) { return o instanceof NodeDir && o.path === this.path; }
}

export async function openDir(path) {
  const p = resolve(path);
  if ((await kindOf(p)) !== 'directory') throw notFound(path);
  return new NodeDir(p);
}
