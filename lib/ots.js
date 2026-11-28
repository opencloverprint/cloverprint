// Cloverprint's own OpenTimestamps module.
//
// Reads and writes the standard .ots proof format, talks to the public
// calendar servers, and checks Bitcoin attestations against block headers.
// Every proof it writes must pass the official `ots verify`.
//
// Format reference: python-opentimestamps (opentimestamps/core/*.py).

import { sha256, toHex, fromHex } from './sha256.js';
import { ripemd160 } from './ripemd160.js';

export const MAGIC = new Uint8Array([
  0x00, 0x4f, 0x70, 0x65, 0x6e, 0x54, 0x69, 0x6d, 0x65, 0x73, 0x74, 0x61, 0x6d, 0x70, 0x73, 0x00,
  0x00, 0x50, 0x72, 0x6f, 0x6f, 0x66, 0x00, 0xbf, 0x89, 0xe2, 0xe8, 0x84, 0xe8, 0x92, 0x94,
]);
const MAJOR_VERSION = 1;

export const OP = {
  SHA1: 0x02, RIPEMD160: 0x03, SHA256: 0x08, KECCAK256: 0x67,
  APPEND: 0xf0, PREPEND: 0xf1, REVERSE: 0xf2, HEXLIFY: 0xf3,
};
const BINARY_OPS = new Set([OP.APPEND, OP.PREPEND]);
const OP_NAMES = {
  0x02: 'sha1', 0x03: 'ripemd160', 0x08: 'sha256', 0x67: 'keccak256',
  0xf0: 'append', 0xf1: 'prepend', 0xf2: 'reverse', 0xf3: 'hexlify',
};
const MAX_MSG = 4096;
const MAX_ARG = 4096;
const MAX_PAYLOAD = 8192;
const RECURSION_LIMIT = 256;

const ATT_TAG = {
  pending: new Uint8Array([0x83, 0xdf, 0xe3, 0x0d, 0x2e, 0xf9, 0x0c, 0x8e]),
  bitcoin: new Uint8Array([0x05, 0x88, 0x96, 0x0d, 0x73, 0xd7, 0x19, 0x01]),
  litecoin: new Uint8Array([0x06, 0x86, 0x9a, 0x0d, 0x73, 0xd7, 0x1b, 0x45]),
  ethereum: new Uint8Array([0x30, 0xfe, 0x80, 0x87, 0xb5, 0xc7, 0xea, 0xd7]),
};

export class OtsError extends Error {}

// ---------- byte helpers ----------

const concat = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
};
const equal = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
function compareBytes(a, b) {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return a.length - b.length;
}
const utf8 = new TextEncoder();
const fromUtf8 = new TextDecoder('utf-8', { fatal: true });

class Writer {
  constructor() { this.parts = []; }
  bytes(b) { this.parts.push(b instanceof Uint8Array ? b : new Uint8Array(b)); }
  byte(x) { this.parts.push(new Uint8Array([x])); }
  varuint(n) {
    if (!Number.isSafeInteger(n) || n < 0) throw new OtsError('bad varuint');
    const out = [];
    do {
      let b = n % 128;
      n = Math.floor(n / 128);
      if (n > 0) b |= 0x80;
      out.push(b);
    } while (n > 0);
    this.bytes(out);
  }
  varbytes(b) { this.varuint(b.length); this.bytes(b); }
  done() { return concat(...this.parts); }
}

class Reader {
  constructor(buf) { this.buf = buf; this.pos = 0; }
  bytes(n) {
    if (this.pos + n > this.buf.length) throw new OtsError('proof file ends too early');
    const out = this.buf.subarray(this.pos, this.pos + n);
    this.pos += n;
    return out;
  }
  byte() { return this.bytes(1)[0]; }
  varuint() {
    let value = 0, mult = 1;
    for (;;) {
      const b = this.byte();
      value += (b & 0x7f) * mult;
      if (!(b & 0x80)) break;
      mult *= 128;
      if (mult > 2 ** 49) throw new OtsError('varuint too large');
    }
    return value;
  }
  varbytes(max, min = 0) {
    const n = this.varuint();
    if (n > max || n < min) throw new OtsError(`length ${n} out of range`);
    return this.bytes(n);
  }
  eof() { return this.pos === this.buf.length; }
}

// ---------- operations ----------

export function makeOp(tag, arg) {
  if (!OP_NAMES[tag]) throw new OtsError(`unknown operation 0x${tag.toString(16)}`);
  return BINARY_OPS.has(tag) ? { tag, arg } : { tag };
}
const opKey = (op) => op.tag.toString(16) + (op.arg ? ':' + toHex(op.arg) : '');
function compareOps(a, b) {
  if (a.tag !== b.tag) return a.tag - b.tag;
  return a.arg ? compareBytes(a.arg, b.arg) : 0;
}
export function opName(op) {
  return OP_NAMES[op.tag] + (op.arg ? ' ' + toHex(op.arg) : '');
}

export function applyOp(op, msg) {
  let out;
  switch (op.tag) {
    case OP.SHA256: out = sha256(msg); break;
    case OP.RIPEMD160: out = ripemd160(msg); break;
    case OP.APPEND: out = concat(msg, op.arg); break;
    case OP.PREPEND: out = concat(op.arg, msg); break;
    case OP.REVERSE: out = msg.slice().reverse(); break;
    case OP.HEXLIFY: out = utf8.encode(toHex(msg)); break;
    default:
      throw new OtsError(`this proof uses ${OP_NAMES[op.tag]}, which Cloverprint can't check yet`);
  }
  if (out.length > MAX_MSG) throw new OtsError('operation result too long');
  return out;
}

// ---------- attestations ----------

function attPayload(att) {
  const w = new Writer();
  if (att.kind === 'pending') w.varbytes(utf8.encode(att.uri));
  else if (att.kind === 'unknown') return att.payload;
  else w.varuint(att.height);
  return w.done();
}
const attTag = (att) => (att.kind === 'unknown' ? att.tag : ATT_TAG[att.kind]);
function compareAtts(a, b) {
  const t = compareBytes(attTag(a), attTag(b));
  if (t) return t;
  if (a.kind === 'pending') return a.uri < b.uri ? -1 : a.uri > b.uri ? 1 : 0;
  if (a.kind === 'unknown') return compareBytes(a.payload, b.payload);
  return a.height - b.height;
}
const sameAtt = (a, b) => compareAtts(a, b) === 0;

function writeAtt(w, att) {
  w.bytes(attTag(att));
  w.varbytes(attPayload(att));
}

const URI_OK = /^[a-zA-Z0-9.\-_/:]{1,1000}$/;

function readAtt(r) {
  const tag = r.bytes(8);
  const payload = r.varbytes(MAX_PAYLOAD);
  const pr = new Reader(payload);
  let att;
  if (equal(tag, ATT_TAG.pending)) {
    const raw = pr.varbytes(1000);
    let uri;
    try { uri = fromUtf8.decode(raw); } catch { throw new OtsError('calendar address is not text'); }
    if (!URI_OK.test(uri)) throw new OtsError('calendar address has invalid characters');
    att = { kind: 'pending', uri };
  } else if (equal(tag, ATT_TAG.bitcoin)) {
    att = { kind: 'bitcoin', height: pr.varuint() };
  } else if (equal(tag, ATT_TAG.litecoin)) {
    att = { kind: 'litecoin', height: pr.varuint() };
  } else if (equal(tag, ATT_TAG.ethereum)) {
    att = { kind: 'ethereum', height: pr.varuint() };
  } else {
    return { kind: 'unknown', tag: tag.slice(), payload: payload.slice() };
  }
  if (!pr.eof()) throw new OtsError('attestation has trailing bytes');
  return att;
}

// ---------- timestamps ----------

export class Timestamp {
  constructor(msg) {
    if (!(msg instanceof Uint8Array)) throw new OtsError('message must be bytes');
    this.msg = msg;
    this.attestations = [];
    this.ops = new Map(); // opKey -> { op, ts }
  }

  // Add an operation, returning the timestamp of its result (reused if present).
  add(op) {
    const k = opKey(op);
    let e = this.ops.get(k);
    if (!e) {
      e = { op, ts: new Timestamp(applyOp(op, this.msg)) };
      this.ops.set(k, e);
    }
    return e.ts;
  }

  addAttestation(att) {
    if (!this.attestations.some((a) => sameAtt(a, att))) this.attestations.push(att);
  }

  merge(other) {
    if (!equal(this.msg, other.msg)) throw new OtsError("can't merge timestamps for different messages");
    for (const a of other.attestations) this.addAttestation(a);
    for (const [k, e] of other.ops) {
      const mine = this.ops.get(k);
      if (mine) mine.ts.merge(e.ts);
      else this.ops.set(k, e);
    }
  }

  serialize(w) {
    const atts = [...this.attestations].sort(compareAtts);
    const ops = [...this.ops.values()].sort((a, b) => compareOps(a.op, b.op));
    if (!atts.length && !ops.length) throw new OtsError('empty timestamp');
    for (let i = 0; i < atts.length - 1; i++) { w.byte(0xff); w.byte(0x00); writeAtt(w, atts[i]); }
    if (!ops.length) {
      w.byte(0x00); writeAtt(w, atts[atts.length - 1]);
      return;
    }
    if (atts.length) { w.byte(0xff); w.byte(0x00); writeAtt(w, atts[atts.length - 1]); }
    for (let i = 0; i < ops.length; i++) {
      if (i < ops.length - 1) w.byte(0xff);
      const { op, ts } = ops[i];
      w.byte(op.tag);
      if (op.arg) w.varbytes(op.arg);
      ts.serialize(w);
    }
  }

  static deserialize(r, msg, depth = RECURSION_LIMIT) {
    if (depth <= 0) throw new OtsError('proof is nested too deeply');
    const ts = new Timestamp(msg);
    const one = (tag) => {
      if (tag === 0x00) {
        ts.addAttestation(readAtt(r));
        return;
      }
      if (!OP_NAMES[tag]) throw new OtsError(`unknown operation 0x${tag.toString(16)}`);
      const op = BINARY_OPS.has(tag) ? makeOp(tag, r.varbytes(MAX_ARG, 1).slice()) : makeOp(tag);
      const child = Timestamp.deserialize(r, applyOp(op, msg), depth - 1);
      const k = opKey(op);
      const existing = ts.ops.get(k);
      if (existing) existing.ts.merge(child);
      else ts.ops.set(k, { op, ts: child });
    };
    let tag = r.byte();
    while (tag === 0xff) {
      one(r.byte());
      tag = r.byte();
    }
    one(tag);
    return ts;
  }

  // Every attestation in the tree, with the message it attests to.
  *walk(path = []) {
    for (const att of this.attestations) yield { att, msg: this.msg, node: this, path };
    for (const { op, ts } of this.ops.values()) yield* ts.walk([...path, op]);
  }
}

// ---------- detached proof files (.ots) ----------

// A bare timestamp with no file header, the shape a calendar replies with.
export function serializeTimestamp(ts) {
  const w = new Writer();
  ts.serialize(w);
  return w.done();
}

export function serializeDetached(fileDigest, ts) {
  if (fileDigest.length !== 32) throw new OtsError('expected a SHA-256 digest');
  const w = new Writer();
  w.bytes(MAGIC);
  w.varuint(MAJOR_VERSION);
  w.byte(OP.SHA256);
  w.bytes(fileDigest);
  ts.serialize(w);
  return w.done();
}

export function parseDetached(bytes) {
  const r = new Reader(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
  if (bytes.length < MAGIC.length || !equal(r.bytes(MAGIC.length), MAGIC)) {
    throw new OtsError("this isn't an OpenTimestamps proof file");
  }
  const version = r.varuint();
  if (version !== MAJOR_VERSION) throw new OtsError(`unsupported proof version ${version}`);
  const hashTag = r.byte();
  if (hashTag !== OP.SHA256) {
    throw new OtsError(`this proof was made with ${OP_NAMES[hashTag] || 'an unknown hash'}; Cloverprint only checks SHA-256 proofs`);
  }
  const fileDigest = r.bytes(32).slice();
  const timestamp = Timestamp.deserialize(r, fileDigest);
  if (!r.eof()) throw new OtsError('proof file has extra bytes at the end');
  return { fileDigest, timestamp };
}

// ---------- building stamps ----------

// One file's proof starts at its digest, appends `extra` (random nonce, plus
// optionally the previous stage's digest), then hashes. Returns { root, tip }.
export function fileTimestamp(fileDigest, extra) {
  const root = new Timestamp(fileDigest);
  const tip = root.add(makeOp(OP.APPEND, extra)).add(makeOp(OP.SHA256));
  return { root, tip };
}

// Join tips into one Merkle tree, exactly like the official client, so one
// calendar request covers a whole batch. Returns the tree's top timestamp.
export function merkleJoin(tips) {
  if (!tips.length) throw new OtsError('nothing to join');
  let level = tips;
  while (level.length > 1) {
    const next = [];
    for (let i = 0; i + 1 < level.length; i += 2) {
      const left = level[i], right = level[i + 1];
      // left+right and right-with-left-prepended are the same bytes, so both
      // sides share one subtree, as in the official client.
      const appendOp = makeOp(OP.APPEND, right.msg);
      const joined = right.add(makeOp(OP.PREPEND, left.msg));
      left.ops.set(opKey(appendOp), { op: appendOp, ts: joined });
      next.push(joined.add(makeOp(OP.SHA256)));
    }
    if (level.length % 2) next.push(level[level.length - 1]);
    level = next;
  }
  return level[0];
}

// ---------- calendars ----------

export const DEFAULT_CALENDARS = [
  'https://alice.btc.calendar.opentimestamps.org',
  'https://bob.btc.calendar.opentimestamps.org',
  'https://finney.calendar.eternitywall.com',
  // btc.calendar.catallaxy.com is a fine calendar but sends no CORS header,
  // so browsers can't reach it. Proofs that name it still verify.
];
// Same whitelist as the official client. A proof file can name any address;
// we only ever contact these.
const CALENDAR_OK = /^https:\/\/([a-z0-9-]+\.)*(calendar\.opentimestamps\.org|calendar\.eternitywall\.com|calendar\.catallaxy\.com)$/;
export const isTrustedCalendar = (uri) => CALENDAR_OK.test(uri);

const ACCEPT = 'application/vnd.opentimestamps.v1';

async function fetchWithTimeout(fetchImpl, url, init, ms) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    return await fetchImpl(url, { ...init, signal: ctl.signal });
  } finally {
    clearTimeout(t);
  }
}

// Send the batch's top message to the calendars and merge their replies in.
// Resolves to { ok: [uri], failed: [{ uri, error }] }.
export async function submit(tip, {
  calendars = DEFAULT_CALENDARS, fetchImpl = fetch, timeoutMs = 15000, minOk = 2,
} = {}) {
  const results = await Promise.all(calendars.map(async (uri) => {
    try {
      const res = await fetchWithTimeout(fetchImpl, uri + '/digest', {
        method: 'POST',
        headers: { Accept: ACCEPT, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: tip.msg,
      }, timeoutMs);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = new Uint8Array(await res.arrayBuffer());
      return { uri, ts: Timestamp.deserialize(new Reader(body), tip.msg) };
    } catch (e) {
      return { uri, error: e.name === 'AbortError' ? 'timed out' : String(e.message || e) };
    }
  }));
  const ok = [], failed = [];
  for (const r of results) {
    if (r.ts) { tip.merge(r.ts); ok.push(r.uri); } else failed.push(r);
  }
  if (ok.length < Math.min(minOk, calendars.length)) {
    const why = failed.map((f) => `${f.uri}: ${f.error}`).join('; ');
    throw new OtsError(`only ${ok.length} timestamp server(s) answered (${why})`);
  }
  return { ok, failed };
}

// Ask calendars whether pending attestations have reached Bitcoin.
// Merges anything new into the tree. Resolves to { changed, pending, errors }.
export async function upgrade(root, { fetchImpl = fetch, timeoutMs = 15000 } = {}) {
  const jobs = [];
  for (const { att, node } of root.walk()) {
    if (att.kind !== 'pending') continue;
    if (!isTrustedCalendar(att.uri)) continue;
    // Skip nodes whose subtree already reached Bitcoin.
    if ([...node.walk()].some((x) => x.att.kind === 'bitcoin')) continue;
    jobs.push({ uri: att.uri, node });
  }
  let changed = false, pending = 0;
  const errors = [];
  await Promise.all(jobs.map(async ({ uri, node }) => {
    try {
      const res = await fetchWithTimeout(fetchImpl, `${uri}/timestamp/${toHex(node.msg)}`, {
        headers: { Accept: ACCEPT },
      }, timeoutMs);
      if (res.status === 404) { pending++; return; }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = new Uint8Array(await res.arrayBuffer());
      node.merge(Timestamp.deserialize(new Reader(body), node.msg));
      changed = true;
    } catch (e) {
      errors.push({ uri, error: e.name === 'AbortError' ? 'timed out' : String(e.message || e) });
    }
  }));
  return { changed, pending, errors };
}

// ---------- verifying against Bitcoin ----------

export const DEFAULT_EXPLORERS = ['https://blockstream.info/api', 'https://mempool.space/api'];

async function blockFrom(explorer, height, fetchImpl, timeoutMs) {
  const hRes = await fetchWithTimeout(fetchImpl, `${explorer}/block-height/${height}`, {}, timeoutMs);
  if (!hRes.ok) throw new Error(`HTTP ${hRes.status}`);
  const hash = (await hRes.text()).trim();
  if (!/^[0-9a-f]{64}$/.test(hash)) throw new Error('bad block hash');
  const bRes = await fetchWithTimeout(fetchImpl, `${explorer}/block/${hash}`, {}, timeoutMs);
  if (!bRes.ok) throw new Error(`HTTP ${bRes.status}`);
  const b = await bRes.json();
  return { hash, merkleRoot: String(b.merkle_root), time: Number(b.timestamp) };
}

// For each Bitcoin attestation: does the proof's final message match that
// block's Merkle root? Asks several explorers and refuses on any disagreement.
// Resolves to [{ height, ok, time, agreed, asked, error? }].
export async function verifyBitcoin(root, {
  fetchImpl = fetch, explorers = DEFAULT_EXPLORERS, timeoutMs = 15000,
} = {}) {
  const out = [];
  for (const { att, msg } of root.walk()) {
    if (att.kind !== 'bitcoin') continue;
    const result = { height: att.height, ok: false, agreed: 0, asked: explorers.length };
    if (msg.length !== 32) { result.error = 'attested message is not 32 bytes'; out.push(result); continue; }
    const expected = toHex(msg.slice().reverse());
    const answers = await Promise.all(explorers.map((e) =>
      blockFrom(e, att.height, fetchImpl, timeoutMs).catch((err) => ({ error: String(err.message || err) }))));
    const good = answers.filter((a) => !a.error);
    const matching = good.filter((a) => a.merkleRoot === expected);
    result.agreed = matching.length;
    if (!good.length) result.error = 'no block explorer could be reached';
    else if (matching.length !== good.length) result.error = "the block's Merkle root doesn't match this proof";
    else { result.ok = true; result.time = Math.min(...matching.map((a) => a.time)); result.blockHash = matching[0].hash; }
    out.push(result);
  }
  return out;
}

// ---------- summaries ----------

export function summarize(root) {
  const atts = [...root.walk()].map((x) => x.att);
  return {
    pending: [...new Set(atts.filter((a) => a.kind === 'pending').map((a) => a.uri))],
    bitcoin: [...new Set(atts.filter((a) => a.kind === 'bitcoin').map((a) => a.height))].sort((a, b) => a - b),
    other: atts.filter((a) => a.kind !== 'pending' && a.kind !== 'bitcoin').map((a) => a.kind),
  };
}

// Text tree in the same shape as `ots info`, for debugging and the advanced view.
export function strTree(ts, indent = 0) {
  const pad = ' '.repeat(indent);
  let s = '';
  for (const a of ts.attestations) {
    s += pad + 'verify ' + (a.kind === 'pending' ? `PendingAttestation('${a.uri}')`
      : a.kind === 'unknown' ? `UnknownAttestation(${toHex(a.tag)})`
        : `${a.kind[0].toUpperCase() + a.kind.slice(1)}BlockHeaderAttestation(${a.height})`) + '\n';
  }
  const ops = [...ts.ops.values()].sort((a, b) => compareOps(a.op, b.op));
  for (const { op, ts: child } of ops) {
    const branch = ops.length > 1;
    s += pad + (branch ? ' -> ' : '') + opName(op) + '\n';
    s += strTree(child, indent + (branch ? 4 : 0));
  }
  return s;
}

export { toHex, fromHex };
