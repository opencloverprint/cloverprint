# Publishing to npm: plan

Status: **nothing is published yet.** Names were free on 2026-11-28. Publishing happens from the owner's npm account and needs his 2FA code, so he runs the publish commands.

The command-line tool itself now exists, in [`cli/`](../cli/), and runs straight from GitHub without npm: `npx github:opencloverprint/cloverprint seal`. See [SNAPSHOTS.md](SNAPSHOTS.md). What is left is packaging it properly.

## What gets published, and why

| Package | What it is | Why |
|---|---|---|
| **`@cloverprint/ots`** | The OpenTimestamps module from `lib/`: `ots.js`, `sha256.js`, `ripemd160.js`. Zero dependencies; runs in browsers and Node. | The official JS library is from 2018, ships no browser build and pulls in `web3`, `request` and `bitcore-lib`. A small, tested, dependency-free one is useful to anyone, and it's the piece other projects can audit. |
| **`cloverprint`** (CLI) | `npx cloverprint seal [folder]`, `status`, `upgrade`, `verify [paths]`. Uses the same library and the same vault format as the app. | Power users and scripts. It's also **a working verifier on Windows**, where the official Python client currently crashes on import (python-bitcoinlib can't find OpenSSL). |

Reserve the names first: create the npm org **`cloverprint`** (free for public packages), so the scope and the unscoped name both belong to the project.

## Before the first publish

- [ ] Split `lib/` into `packages/ots/` with its own `package.json`: `"type": "module"`, an `exports` map, `"license": "AGPL-3.0-or-later"`, `files` limited to the three modules, README and LICENSE.
- [ ] **Decide the library license.** AGPL keeps everything consistent. LGPL or MIT for *just this package* would let more projects use it. Either is defensible; it's the owner's call.
- [ ] Hand-write a `.d.ts` for the public API (no TypeScript build step).
- [ ] Give the root `package.json` a `files` list (`cli/`, `lib/`, LICENSE, README) and drop `"private": true`. Today the package is the whole repository, website and screenshots included: about 11 MB packed.
- [ ] `npm.cmd pack --dry-run` and read the file list. Nothing from `test/`, `scratch/` or `tools/` should ship.
- [ ] Turn on npm **provenance**: publish from a GitHub Action with `--provenance`, so every version links to the commit that built it. For a trust tool, that matters.
- [ ] CI runs `npm test` plus the live calendar test before any publish.

## Commands (the owner runs these)

```bash
npm.cmd login                     # PowerShell blocks npm.ps1; use npm.cmd
npm.cmd org create cloverprint    # or create the org on npmjs.com
cd packages/ots
npm.cmd publish --access public   # asks for the 2FA code
```

After the first manual publish, later versions go through the GitHub Action with provenance.

## Not now

The web app itself isn't an npm package. It ships on GitHub Pages and as a zip on Releases.
