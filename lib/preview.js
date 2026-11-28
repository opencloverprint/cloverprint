// Previews without the art app installed.
// Procreate, Krita and OpenRaster files are zip archives that carry a
// flattened picture inside; we read just that entry, never the whole file.

const IMAGE = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'avif', 'svg']);
const VIDEO = new Set(['mp4', 'webm', 'mov', 'm4v']);
const ZIPPED = {
  procreate: ['QuickLook/Thumbnail.png'],
  kra: ['mergedimage.png', 'preview.png'],
  ora: ['mergedimage.png', 'Thumbnails/thumbnail.png'],
};

export const ext = (name) => (name.includes('.') ? name.split('.').pop().toLowerCase() : '');

export function kindOf(name) {
  const e = ext(name);
  if (IMAGE.has(e)) return 'image';
  if (VIDEO.has(e)) return 'video';
  if (ZIPPED[e]) return 'zipped';
  return 'other';
}

// ---------- minimal zip reader (central directory, stored or deflate) ----------

const u16 = (dv, o) => dv.getUint16(o, true);
const u32 = (dv, o) => dv.getUint32(o, true);

async function bytesAt(blob, start, end) {
  return new DataView(await blob.slice(start, end).arrayBuffer());
}

async function zipEntry(blob, wanted) {
  const tailLen = Math.min(blob.size, 65557);
  const tail = await bytesAt(blob, blob.size - tailLen, blob.size);
  let eocd = -1;
  for (let i = tailLen - 22; i >= 0; i--) if (u32(tail, i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) return null;
  const count = u16(tail, eocd + 10);
  const cdSize = u32(tail, eocd + 12);
  const cdOff = u32(tail, eocd + 16);
  if (cdOff === 0xffffffff || cdOff + cdSize > blob.size) return null; // zip64: skip
  const cd = await bytesAt(blob, cdOff, cdOff + cdSize);
  const dec = new TextDecoder();
  let p = 0;
  for (let i = 0; i < count && p + 46 <= cd.byteLength; i++) {
    if (u32(cd, p) !== 0x02014b50) return null;
    const method = u16(cd, p + 10);
    const compSize = u32(cd, p + 20);
    const nameLen = u16(cd, p + 28), extraLen = u16(cd, p + 30), commentLen = u16(cd, p + 32);
    const localOff = u32(cd, p + 42);
    const name = dec.decode(new Uint8Array(cd.buffer, cd.byteOffset + p + 46, nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if (!wanted.includes(name)) continue;
    const lh = await bytesAt(blob, localOff, localOff + 30);
    const dataStart = localOff + 30 + u16(lh, 26) + u16(lh, 28);
    const data = blob.slice(dataStart, dataStart + compSize);
    if (method === 0) return data;
    if (method === 8 && typeof DecompressionStream === 'function') {
      return new Response(data.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob();
    }
    return null;
  }
  return null;
}

// Resolves to { kind: 'image'|'video'|'none', blob? }.
export async function previewOf(file) {
  const k = kindOf(file.name);
  if (k === 'image') return { kind: 'image', blob: file };
  if (k === 'video') return { kind: 'video', blob: file };
  if (k === 'zipped') {
    try {
      const b = await zipEntry(file, ZIPPED[ext(file.name)]);
      if (b) return { kind: 'image', blob: new Blob([b], { type: 'image/png' }) };
    } catch { /* unreadable: fall back to an icon */ }
  }
  return { kind: 'none' };
}

// A small thumbnail (object URL) for the grid, downscaled so a folder of
// 8K canvases doesn't eat the memory of an old laptop.
export async function thumbnailUrl(file, size = 360) {
  const p = await previewOf(file);
  if (p.kind !== 'image') return { kind: p.kind, url: null };
  if (ext(file.name) === 'svg' || ext(file.name) === 'gif') return { kind: 'image', url: URL.createObjectURL(p.blob) };
  try {
    const bmp = await createImageBitmap(p.blob);
    const scale = Math.min(1, size / Math.max(bmp.width, bmp.height));
    const c = new OffscreenCanvas(Math.max(1, Math.round(bmp.width * scale)), Math.max(1, Math.round(bmp.height * scale)));
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close();
    const blob = await c.convertToBlob({ type: 'image/webp', quality: 0.85 });
    return { kind: 'image', url: URL.createObjectURL(blob), width: c.width, height: c.height };
  } catch {
    return { kind: 'image', url: URL.createObjectURL(p.blob) };
  }
}
