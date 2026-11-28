# Cloverprint plan

## The pitch

Turn an artist's process into evidence. A timestamp alone only proves *when* a file existed. A trail of sealed work-in-progress files, each one dated before the final, is what makes it strong evidence of *who* made it.

## Principles

1. **One button, opinionated defaults.** A beginner sees five things. Extras are toggles.
2. **The vault is a plain folder.** No database, no lock-in. Delete the app and the proofs remain.
3. **Never touch her files unasked.** The app writes into `cloverprint/` folders on its own and does anything else only when she clicks. Deletes go to `.trash/`.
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

## Phases

### v1: the core loop
- [ ] Open a folder as a vault (File System Access API: desktop Chrome/Edge, ChromeOS)
- [ ] Sidebar tree + thumbnail grid + preview (images, video; embedded previews from `.procreate`, `.kra`, `.psd` where present)
- [ ] File actions: new artwork, drag in, rename, move, duplicate, delete to `.trash/`, multi-select
- [ ] "Seal what's new": chunked SHA-256 (large time-lapses), batch stamp, write `.ots` + `trail.json`
- [ ] Upgrade pending stamps to Bitcoin-confirmed on later opens
- [ ] Status per artwork: sealed / N new / original missing / waiting for confirmation
- [ ] Clover Card + process strip
- [ ] Ask Carmen check page (proof in the URL fragment, no server)
- [ ] Phone inbox mode (no folder access on iOS/Firefox): seal, save proofs next to the file
- [ ] Installable (PWA), works offline, queues stamps until online
- [ ] English + Spanish

### v2: toggles
- [ ] Compare two stages, timeline scrubber
- [ ] Tags + search, `notes.md` editor
- [ ] Command palette (Ctrl+P), shortcuts, right-click menus
- [ ] Post-ready copy: web size, watermark, strip GPS, "do not train" metadata
- [ ] Proof pack zip, DMCA takedown letter
- [ ] Optional artist key (signs cards, short code for her bio)
- [ ] Android share target

### Later
- Desktop wrapper (adds "open in app", "show in Explorer", auto-seal on save)
- Krita / GIMP plugins
- Community-run calendar servers

## Open decisions

- **OpenTimestamps code.** The official `javascript-opentimestamps` (v0.4.5, LGPL-3.0) ships no browser build and pulls old dependencies (`web3` 0.18, `request`, `bitcore-lib` 0.13). Leaning towards a small in-house module: stamping is one POST of the digest to each calendar, plus writing the documented `.ots` format. Verification parses the proof ops and checks the block header. Its output must pass the official `ots verify`, tested in CI.
- **Moving files on disk.** `FileSystemHandle.move()` needs testing on real setups. The fallback is copy-then-delete.
