# Releasing

1. Bump `version` in `package.json`.
2. Run the checks: `npm.cmd test`, `node tools/smoke.mjs`, `node tools/strings.mjs es`.
3. `node tools/release.mjs` builds `dist/release-<version>/`:
   - `cloverprint-<version>.zip`: `Cloverprint.html`, `Ask-Carmen.html`, `README.txt`, `LICENSE.txt`. Every module, the CSS and the logo are inlined, and each page's security policy pins its inline script and style by hash.
   - `SHA256SUMS.txt`: the zip and every file inside it.
   - `cloverprint-<version>.zip.ots`: the zip, timestamped on the public calendars.
4. `node tools/test-offline.mjs` opens the build from `file://` and verifies a real Bitcoin proof with it.
5. Commit, tag `v<version>`, push, then publish:

```bash
gh release create v<version> dist/release-<version>/* --title "Cloverprint <version>" --notes-file <notes>
```

The zip is deterministic: the same code gives the same bytes, so anyone can rebuild it and compare checksums.

## Reference screenshots

`node tools/screens.mjs` captures the real app with a sample vault and a small sample game, "moth-game". The artwork in the vault is real: Georges Seurat's studies for *A Sunday on La Grande Jatte* and the finished painting, the museum files kept in `site/art/` (credits in `site/art/CREDITS.md`; `node tools/credits.mjs` rewrites that file from `site/art.js`, and `test/art.test.js` checks every image against its recorded fingerprint). The game's three commits are real ones, made with git in `scratch/sample-game`, and a snapshot is sealed after each. The vault lives in `scratch/screens-profile` and its seals are real, so rerunning it a few hours after the first run shows them confirmed in Bitcoin. Nothing is faked. `--reset` starts the vault over, which means new seals.
