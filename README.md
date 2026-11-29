<p align="center">
  <img src="brand/logo-mark.svg" width="120" alt="Cloverprint logo: a four-leaf clover made of fingerprint ridges">
</p>

<h1 align="center">Cloverprint</h1>

<p align="center">
  <strong>They have the final. You have everything before it.</strong><br>
  Free, open-source proof of authorship for artists. Your art never leaves your device.
</p>

<p align="center">
  <a href="https://opencloverprint.github.io/cloverprint/"><strong>Website</strong></a> ·
  <a href="https://opencloverprint.github.io/cloverprint/app/"><strong>Open the app</strong></a> ·
  <a href="https://opencloverprint.github.io/cloverprint/verify/">Ask Carmen (check a proof)</a> ·
  <a href="https://github.com/opencloverprint/cloverprint/releases/latest">Offline download</a>
</p>

<p align="center">
  <img src="docs/screens/app-vault.png" alt="The Cloverprint vault: six sealed stages of an artwork, from thumbnail to final" width="900">
</p>

Cloverprint takes a fingerprint of each sketch, layer file, draft and final, and stamps that fingerprint with a public date. If someone steals your art or claims they made it, you can show the whole history: every stage, sealed before the finished piece existed.

Someone who steals your art has one finished image. You have every dated sketch that came before it, and nobody can fake that history after the fact.

> **Status: v0.1.0, first public preview.** It seals, browses, moves and checks proofs end to end, tested against the official OpenTimestamps implementation. See [docs/PLAN.md](docs/PLAN.md) for what's done and what's next.

## How it works

1. **Open your art folder.** Any folder on your computer is a vault. Each subfolder is one artwork: thumbnails, sketches, `.procreate`, `.psd` and `.kra` files, time-lapses, finals.
2. **Press Seal.** Your device computes each new file's fingerprint (SHA-256). Only that fingerprint leaves your device, mixed with random noise, sent to the free [OpenTimestamps](https://opentimestamps.org) servers. Within a few hours it's anchored in Bitcoin, used purely as a public clock. No wallet, no coin, no account.
3. **Anyone can check.** Send the artwork folder to a client, a platform or a lawyer. **Ask Carmen**, the check page, tells them in plain words when each stage existed, without trusting us.

Each stage's proof also carries the fingerprint of the stage before it, so **the order of your process is sealed too.**

<table>
  <tr>
    <td width="40%"><img src="docs/screens/clover-card.png" alt="A Clover Card showing six dated stages"></td>
    <td><img src="docs/screens/ask-carmen.png" alt="Ask Carmen showing the trail of an artwork, stage by stage"></td>
  </tr>
  <tr>
    <td align="center"><em>The Clover Card: post it next to your art.</em></td>
    <td align="center"><em>Ask Carmen: the trail, stage by stage.</em></td>
  </tr>
</table>

## What it does NOT do

We'd rather tell you this up front:

- **It doesn't "poison" or block AI.** No tool can reliably do that, and we won't pretend.
- **It doesn't stop downloads or screenshots.** Nothing can.
- **It proves timing, not copyright.** A seal shows that a file existed by a certain date. The trail of earlier stages is what makes that strong evidence that *you* made it. It's not a legal registration, and its weight in a dispute depends on your country.
- **Your proof is useless without your original files.** Keep them, and back them up.

## Your files stay yours

- **Your vault is just a normal folder.** Cloverprint writes only inside the `cloverprint/` folder of each artwork. Everything else changes only when you click. Back it up, sync it, or zip it like any other folder.
- **Your art is never uploaded.** Only fingerprints leave your device, and a fingerprint can't be turned back into an image.
- **You don't have to trust us.** Every proof is a standard `.ots` file that anyone can check with the official OpenTimestamps tools, even if this project disappears.
- **No analytics, no trackers, no accounts, no CDNs.** Every page carries a strict Content Security Policy. The website itself can't make a single network request.

```
My Art/
  Moth Queen/
    01 thumbnail.png  …  06 final.png
    notes.md
    cloverprint/
      trail.json                 the stages, in order
      stamps/<fingerprint>.ots   one standard proof per file version
      card.png
```

## Where it runs

| | Folder vault | Seal single files | Check proofs |
|---|---|---|---|
| Chrome / Edge on a computer, Chromebook | ✓ | ✓ | ✓ |
| Firefox, Safari, iPhone, iPad, Android | | ✓ | ✓ |

The [offline download](https://github.com/opencloverprint/cloverprint/releases/latest) is two HTML files that open with a double-click. Each release zip is itself timestamped: check `cloverprint-<version>.zip` with its `.ots` in Ask Carmen, and compare it with `SHA256SUMS.txt`.

## Checking a proof without Cloverprint

The easiest way is [Ask Carmen](https://opencloverprint.github.io/cloverprint/verify/): drop in the file and its proof. It runs on your device and asks two independent Bitcoin block explorers. Or use the official OpenTimestamps client (on macOS or Linux; on Windows it currently fails to start):

```bash
pip install opentimestamps-client
ots verify "06 final.png.ots" -f "06 final.png"
```

## Developing

No build step and no dependencies. Serve the folder with any static server and open `/` for the website or `/app/` for the app.

- Tests: [docs/TESTING.md](docs/TESTING.md). The official Python implementation is the referee for every proof we write.
- The OpenTimestamps code is our own, in [lib/ots.js](lib/ots.js): zero dependencies, browser and Node.
- Offline build and release: `node tools/release.mjs`, see [docs/RELEASING.md](docs/RELEASING.md).
- Security reports: [SECURITY.md](SECURITY.md).

The sample artwork in the screenshots and on the website, "Moth Queen", is drawn by code in [site/art.js](site/art.js), not by AI.

## License

Cloverprint is free software under the [GNU Affero General Public License v3.0](LICENSE). You can use it, change it and share it. If you share or host a changed version, you must share its source too, so it can never be locked up and sold back to artists.
