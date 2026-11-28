// A tiny in-memory stand-in for the File System Access API, so the vault
// logic can be tested in Node. It has no move(), which exercises the
// copy-then-delete fallback.

const notFound = (n) => Object.assign(new Error(`${n} not found`), { name: 'NotFoundError' });
const mismatch = (n) => Object.assign(new Error(`${n} is the wrong kind`), { name: 'TypeMismatchError' });

export class MemFile {
  constructor(name, bytes = new Uint8Array(), modified = Date.now()) {
    this.kind = 'file'; this.name = name; this.bytes = bytes; this.modified = modified;
  }
  async getFile() {
    return new File([this.bytes], this.name, { lastModified: this.modified });
  }
  async createWritable() {
    const chunks = [];
    const self = this;
    const toBytes = (c) => (typeof c === 'string' ? new TextEncoder().encode(c) : new Uint8Array(c));
    const ws = new WritableStream({
      write(c) { chunks.push(toBytes(c)); },
      close() {
        const n = chunks.reduce((a, c) => a + c.length, 0);
        const out = new Uint8Array(n);
        let o = 0; for (const c of chunks) { out.set(c, o); o += c.length; }
        self.bytes = out; self.modified = Date.now();
      },
    });
    // Act like FileSystemWritableFileStream: a WritableStream with write/close.
    ws.write = async (c) => { const w = ws.getWriter(); await w.write(c instanceof Blob ? new Uint8Array(await c.arrayBuffer()) : c); w.releaseLock(); };
    ws.close = async () => { const w = ws.getWriter(); await w.close(); };
    return ws;
  }
  async isSameEntry(o) { return o === this; }
}

export class MemDir {
  constructor(name = 'root') { this.kind = 'directory'; this.name = name; this.children = new Map(); }
  async *entries() { for (const e of [...this.children]) yield e; }
  async getDirectoryHandle(n, { create = false } = {}) {
    const c = this.children.get(n);
    if (c) { if (c.kind !== 'directory') throw mismatch(n); return c; }
    if (!create) throw notFound(n);
    const d = new MemDir(n); this.children.set(n, d); return d;
  }
  async getFileHandle(n, { create = false } = {}) {
    const c = this.children.get(n);
    if (c) { if (c.kind !== 'file') throw mismatch(n); return c; }
    if (!create) throw notFound(n);
    const f = new MemFile(n); this.children.set(n, f); return f;
  }
  async removeEntry(n, { recursive = false } = {}) {
    const c = this.children.get(n);
    if (!c) throw notFound(n);
    if (c.kind === 'directory' && c.children.size && !recursive) throw new Error('not empty');
    this.children.delete(n);
  }
  async isSameEntry(o) { return o === this; }

  // test helpers
  put(path, text, modified) {
    const parts = path.split('/'); const base = parts.pop();
    let d = this;
    for (const p of parts) {
      if (!d.children.has(p)) d.children.set(p, new MemDir(p));
      d = d.children.get(p);
    }
    d.children.set(base, new MemFile(base, new TextEncoder().encode(text), modified));
    return this;
  }
  tree(prefix = '') {
    const out = [];
    for (const [n, c] of [...this.children].sort()) {
      if (c.kind === 'directory') out.push(...c.tree(prefix + n + '/'));
      else out.push(prefix + n);
    }
    return out;
  }
}
