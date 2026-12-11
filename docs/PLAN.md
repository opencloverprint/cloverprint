# Cloverprint plan

## The pitch

Turn a maker's process into evidence. A timestamp alone only proves *when* a file existed. A trail of sealed work-in-progress, each stage dated before the final, is what makes it strong evidence of *who* made it.

It started with artists and now covers anything made of files: games, code repositories, writing, music, websites. The short version is a **decentralized alibi**: the date is vouched for by a public network, not by the maker, not by us, and not by any one company.

## Principles

1. **One button, opinionated defaults.** A beginner sees five things. Extras are toggles.
2. **The vault is a plain folder.** No database, no lock-in. Delete the app and the proofs remain.
3. **Never touch their files unasked.** The app writes into `cloverprint/` folders on its own and does anything else only when they click. Deletes go to `.trash/`.
4. **Only fingerprints leave the device.** No analytics, no CDNs, no third-party scripts.
5. **Proofs outlive the project.** Standard `.ots` files, verifiable with the official `ots verify`.
6. **Honest labels everywhere.** It proves timing and process, not copyright.
7. **Bare setups first.** Runs from a static page or a downloaded zip, with no install, account or admin rights.

## Vault layout

```
My Art/                      ← vault (any folder)
  .cloverprint-vault.json    vault settings
  _Inbox/                    phone seals and quick drops land here
  .trash/                    deleted files, recoverable
  Moth Queen/                ← one folder = one artwork
    01 thumbnail.png
    02 sketch.procreate
    final.png
    notes.md                 title, description, tags (optional)
    cloverprint/             ← the only place the app writes on its own
      trail.json             fingerprints + events, in order
      stamps/<sha256>.ots    one timestamp proof per file version
      card.png
      strip.png
      certificate.html       opens offline
```

The trail is keyed by **fingerprint, not path**. Renames and moves are recorded as events and never break a proof. A changed file is a new stage, and the old fingerprint stays in the trail.

A work can also be a whole **project** (a game, a repository, a site), sealed as snapshots instead of file by file. And the folder you open can itself be the one work. See [SNAPSHOTS.md](SNAPSHOTS.md).

```
moth-game/                   ← one project = one work
  project.godot
  src/ …
  cloverprint/
    trail.json               snapshots, in order
    snapshots/<sha256>.sha256   the file list that was sealed (sha256sum format)
    stamps/<sha256>.ots      its timestamp proof
    index.json               fingerprint cache, not part of any proof
```

## Phases

### v1: the core loop
- [x] Open a folder as a vault (File System Access API: desktop Chrome/Edge, ChromeOS), with recent vaults remembered
- [x] Sidebar + thumbnail grid + preview (images, video; embedded previews from `.procreate`, `.kra`, `.ora`). PSD previews still to do
- [x] File actions: new artwork, add/drag in, rename, move (drag onto an artwork too), duplicate, trash + restore, multi-select, right-click menu, keyboard (Del, F2, Ctrl+A, Ctrl+S)
- [x] "Seal what's new": chunked SHA-256, one calendar round for the whole vault, `.ots` + `trail.json`; each stage commits to the one before
- [x] Upgrade pending stamps and check Bitcoin against two block explorers (on open, every 10 min, and on demand)
- [x] Status per artwork and file: not sealed / changed / waiting / Bitcoin ✓ / missing
- [x] Clover Card + process strip (saved into `cloverprint/` and downloaded)
- [x] Ask Carmen: drop files or a whole artwork folder; verdicts, trail order and stage links. Proof-in-a-link (QR) still to do
- [x] Quick seal for browsers without folder access (downloads one `.ots` per file). Merging those into a vault later is still to do
- [x] Installable (manifest + service worker), works offline for everything except stamping
- [x] English + Spanish (vault error messages are still English only)

### v0.1.0 release (2026-11-28)
- [x] Logo: a four-leaf clover made of fingerprint ridges (`tools/logo.mjs` generates every variant)
- [x] Website at the repo root: scroll-driven rewind, live in-page fingerprint lab, one-pixel demo, travel diagram, trail chain, screenshot gallery, honest does/doesn't, FAQ; English + Spanish; `connect-src 'none'`
- [x] Reference screenshots of the real app with real seals (`tools/screens.mjs`). Recaptured on 2026-12-11 with the sample vault's seals confirmed in Bitcoin (block 979647)
- [x] Offline zip: two self-contained pages, deterministic zip, SHA256SUMS, and the zip timestamped with Cloverprint itself

### Every kind of work (2026-12, not in a release yet)
- [x] Snapshots: one seal for a whole folder. The sealed thing is a `sha256sum`-format list of every file, so it can be checked with `ots` and `sha256sum` alone
- [x] Each snapshot commits to the one before, and names the git commit that is checked out
- [x] Leaves out `.git`, what `.gitignore` says, common caches, and Unity / Unreal / Godot caches; `.cloverprintignore` overrules
- [x] A folder can be one work or a collection; a work can be sealed file by file or as snapshots. Both are guessed and both can be switched
- [x] Command-line tool (`cli/`): `seal`, `status`, `upgrade`, `verify`, on the same library and the same folders as the app
- [x] Ask Carmen checks snapshots (proof, then every listed file) and shows one trail per work
- [x] Previews for audio and text files; wording no longer assumes art
- [ ] Run the tool on Windows and macOS (so far only tested on Linux)
- [ ] A tested GitHub Action that seals on every push (a sketch is in SNAPSHOTS.md)
- [ ] Publish the tool to npm (see [NPM.md](NPM.md))
- [x] New website and README screenshots that show a project next to an artwork (`tools/screens.mjs` now builds a sample game with real commits)
- [x] Real sample artwork: Seurat's studies and the finished *La Grande Jatte* from the Art Institute of Chicago's open-access collection (CC0) replace the code-drawn illustration on the website and in the screenshots. The fingerprints shown are the files' real ones
- [x] Clover Card and process strip show each stage whole instead of cropping it to the tile
- [ ] Trailer draft (`trailer/`) still uses the code-drawn "Moth Queen"; its look needs redoing around the real artwork
- [ ] Read git's own tree, so a snapshot can say whether the files are exactly the commit's

### Sealing by itself, and copies that were saved again (2026-12, not in a release yet)

Two things a first honest look at the tool turned up: a seal only helps if it was made before the copy, and nobody remembers to press a button; and a stolen copy has almost never got the same bytes as the original.

- [x] Auto-seal in the app: while the tab is open, new and changed work is sealed once it has stopped changing. See [AUTOSEAL.md](AUTOSEAL.md)
- [x] `cloverprint watch`: the same from a terminal, for as long as it runs; completes waiting stamps, survives network trouble
- [x] `cloverprint hook`: a git post-commit hook that seals every commit in the background
- [x] Keep a copy of every sealed version (`--keep`, or the third auto-seal choice), so a file that is saved over again still has the bytes each proof is for. Ask Carmen, `verify` and the app's side panel know these copies
- [x] Ask Carmen finds the sealed picture a copy was made from when it was saved again, resized, cropped, mirrored or framed in a screenshot. Measured on museum pictures, line art, comics and pixel art. See [LOOKALIKE.md](LOOKALIKE.md)
- [ ] Put the look-alike measuring set and its script in the repository, so the numbers can be re-run by anyone
- [ ] Look-alikes for rotated or stretched copies, and for anything that isn't a picture (audio, video, text)
- [ ] `watch` that starts with the computer (a tray app or a packaged service); today it is a command left running
- [ ] Editor plugins that seal on save (Krita, Blender, Photoshop, game engines)
- [ ] Run `watch` and the hook on Windows and macOS (so far only tested on Linux)

### v2: toggles
- [ ] Compare two stages, timeline scrubber
- [ ] Tags + search, `notes.md` editor
- [ ] Command palette (Ctrl+P), shortcuts, right-click menus
- [ ] Post-ready copy: web size, watermark, strip GPS, "do not train" metadata
- [ ] Proof pack zip, DMCA takedown letter
- [ ] Optional maker's key (signs cards, short code for a bio)
- [ ] Android share target

### Later
- Desktop wrapper (adds "open in app", "show in Explorer", auto-seal on save)
- Krita / GIMP plugins
- Community-run calendar servers

## Decided

- **OpenTimestamps code:** our own module (`lib/ots.js`), zero dependencies, tested against the official Python library. See [TESTING.md](TESTING.md).
- **Calendars:** alice + bob (opentimestamps.org) and finney (eternitywall). Catallaxy sends no CORS header, so browsers can't use it.

## Open decisions

- **Moving files on disk.** Native `move()` is used when the browser allows it, with copy-then-delete as the fallback. Still needs testing on a real Windows folder with big files.
- **Trailer:** see [TRAILER.md](TRAILER.md). **npm:** see [NPM.md](NPM.md).
