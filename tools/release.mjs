// Package a release: build the offline pages, zip them, write SHA256SUMS, and
// timestamp the zip with Cloverprint itself (so the download can be checked
// in Ask Carmen like any other file).
//   node tools/release.mjs            -> dist/release-<version>/
// Publishing to GitHub is a separate, manual step (see docs/RELEASING.md).
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, readdirSync, mkdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { deflateRawSync, crc32 } from 'node:zlib';
import { createHash } from 'node:crypto';
import { ROOT } from './cdp.mjs';
import * as ots from '../lib/ots.js';

const VERSION = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version;
const NAME = `cloverprint-${VERSION}`;
execFileSync(process.execPath, [join(ROOT, 'tools', 'build-offline.mjs'), VERSION], { stdio: 'inherit' });
const SRC = join(ROOT, 'dist', NAME);
const OUT = join(ROOT, 'dist', `release-${VERSION}`);
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

// ---- a small, deterministic zip writer (deflate, fixed timestamps) ----
function zip(entries) {
  const local = [], central = [];
  let offset = 0;
  // 2026-11-28 00:00 in DOS time, so the same build gives the same bytes.
  const dosTime = 0, dosDate = ((2026 - 1980) << 9) | (11 << 5) | 28;
  for (const { name, data } of entries) {
    const nameBuf = Buffer.from(name, 'utf8');
    const comp = deflateRawSync(data, { level: 9 });
    const crc = crc32(data);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x0800, 6); lh.writeUInt16LE(8, 8);
    lh.writeUInt16LE(dosTime, 10); lh.writeUInt16LE(dosDate, 12); lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(nameBuf.length, 26); lh.writeUInt16LE(0, 28);
    local.push(lh, nameBuf, comp);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x0800, 8); ch.writeUInt16LE(8, 10);
    ch.writeUInt16LE(dosTime, 12); ch.writeUInt16LE(dosDate, 14); ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(nameBuf.length, 28);
    ch.writeUInt32LE(offset, 42);
    central.push(ch, nameBuf);
    offset += 30 + nameBuf.length + comp.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, cd, end]);
}

const files = readdirSync(SRC).sort().filter((f) => statSync(join(SRC, f)).isFile());
const zipName = `${NAME}.zip`;
const zipBytes = zip(files.map((f) => ({ name: `${NAME}/${f}`, data: readFileSync(join(SRC, f)) })));
writeFileSync(join(OUT, zipName), zipBytes);

const hex = (b) => createHash('sha256').update(b).digest('hex');
const sums = [[zipName, zipBytes], ...files.map((f) => [`${NAME}/${f}`, readFileSync(join(SRC, f))])]
  .map(([n, b]) => `${hex(b)}  ${n}`).join('\n') + '\n';
writeFileSync(join(OUT, 'SHA256SUMS.txt'), sums);

// Timestamp the zip on the public calendars.
const digest = new Uint8Array(createHash('sha256').update(zipBytes).digest());
const stamp = ots.fileTimestamp(digest, crypto.getRandomValues(new Uint8Array(16)));
const r = await ots.submit(stamp.tip);
writeFileSync(join(OUT, `${zipName}.ots`), ots.serializeDetached(digest, stamp.root));
console.log(`release in ${OUT}`);
console.log(`  ${zipName}  ${zipBytes.length} bytes  sha256 ${hex(zipBytes)}`);
console.log(`  stamped on ${r.ok.length} calendars`);
