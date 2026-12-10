// The official python-opentimestamps library is the referee for every proof
// we write. See docs/TESTING.md for how to install it.
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PY = process.env.OTS_PYTHON
  || (process.platform === 'win32' ? 'C:/tmp/cloverprint-otsref/venv/Scripts/python.exe' : 'python3');

// Hands a detached .ots file to the official library. Resolves to
// [file digest (hex), number of attestations, 'same' | 'different'], where
// 'same' means the library wrote the file back out byte for byte.
export function pythonParses(otsBytes) {
  const dir = mkdtempSync(join(tmpdir(), 'cp-ots-'));
  const f = join(dir, 'x.ots');
  writeFileSync(f, otsBytes);
  const script = [
    'import sys',
    'from opentimestamps.core.timestamp import DetachedTimestampFile',
    'from opentimestamps.core.serialize import StreamDeserializationContext, StreamSerializationContext',
    'import io',
    'raw = open(sys.argv[1], "rb").read()',
    'd = DetachedTimestampFile.deserialize(StreamDeserializationContext(io.BytesIO(raw)))',
    'out = io.BytesIO()',
    'd.serialize(StreamSerializationContext(out))',
    'print(d.file_digest.hex())',
    'print(len(list(d.timestamp.all_attestations())))',
    'print("same" if out.getvalue() == raw else "different")',
  ].join('\n');
  try {
    return execFileSync(PY, ['-I', '-c', script, f], { encoding: 'utf8' }).trim().split(/\r?\n/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
