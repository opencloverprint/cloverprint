// Writes site/art/CREDITS.md from the list in site/art.js, so the two can't drift.
//   node tools/credits.mjs
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { STAGES, EXTRAS, SOURCE } from '../site/art.js';

const row = (a) => `### \`${a.file}\`

- **${a.title}**, ${a.date}
- ${SOURCE.artist} (French, 1859–1891)
- ${a.medium}
- ${SOURCE.museum}, ${a.credit}, ${a.ref}
- Museum page: <${SOURCE.page(a.id)}>
- Image as served: <${SOURCE.image(a.imageId)}>
- ${a.width} × ${a.height} px, SHA-256 \`${a.sha256}\`
`;

const text = `# Sample artwork: credits

The sample work on the Cloverprint website and in its screenshots is by
**${SOURCE.artist}**: studies for *A Sunday on La Grande Jatte — 1884*, the
finished painting, and two other works. They are real stages of a real work,
which is the point of the page they illustrate.

All images come from **${SOURCE.museum}**'s open-access collection. The museum
marks these works as public domain and releases its images of them under
[Creative Commons Zero (CC0 1.0)](https://creativecommons.org/publicdomain/zero/1.0/).
See <https://www.artic.edu/open-access>.

The files here are the museum's own JPEGs at its standard 843 px width, exactly
as its image server sent them in December 2026: not edited, not re-encoded.
Cloverprint is not affiliated with or endorsed by the museum.

This file is written by \`node tools/credits.mjs\` from the list in \`site/art.js\`.

## Studies and the finished painting

${STAGES.map(row).join('\n')}
## Also in the sample vault

${EXTRAS.map(row).join('\n')}`;

writeFileSync(join(fileURLToPath(new URL('../site/art/', import.meta.url)), 'CREDITS.md'), text);
console.log('wrote site/art/CREDITS.md');
