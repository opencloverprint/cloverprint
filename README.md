<p align="center">
  <img src="brand/logo-mark.svg" width="120" alt="Cloverprint logo: a four-leaf clover made of fingerprint ridges">
</p>

<h1 align="center">Cloverprint</h1>

<p align="center">
  <strong>They have the final. You have everything before it.</strong><br>
  Free, open-source proof of authorship for everything you make: art, games, code, writing, music.<br>
  A decentralized alibi. Your work never leaves your device.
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

Cloverprint takes a fingerprint of each sketch, draft, build and commit, and stamps that fingerprint with a public date, anchored in Bitcoin. If someone copies your work or claims they made it, you can show the whole history: every stage, sealed before the finished piece existed.

Someone who copies your work has one finished thing. You have every dated stage that came before it, and nobody can fake that history after the fact.

That is the **decentralized alibi**: the date isn't vouched for by you, by us, or by any one company. It's vouched for by a public network of thousands of computers that nobody can ask to change their story.

> **Status: v0.1.0, first public preview.** It seals, browses, moves and checks proofs end to end, tested against the official OpenTimestamps implementation. Project snapshots, the command-line tool, sealing by itself and look-alike matching are newer: they are on `main` but not in a release yet. See [docs/PLAN.md](docs/PLAN.md) for what's done and what's next.

## What you can seal

Anything made of files.

| | How it's sealed |
|---|---|
| **Art and illustration**: thumbnails, sketches, `.procreate`, `.psd`, `.kra`, time-lapses, finals | File by file. Each new file is a **stage**, linked to the stage before it. |
| **Writing, music, video, 3D**: drafts, stems, project files, renders | File by file, the same way. |
| **Games**: Unity, Unreal, Godot, or your own engine | As one **snapshot** of the whole project. Engine caches and builds are left out. |
| **Code and repositories**: git, GitHub, GitLab, or no host at all | As one snapshot that also names the commit that is checked out. It follows `.gitignore`. |
| **Websites and everything else** | Either way. You can switch a folder between the two. |

## How it works

1. **Open your folder.** Any folder on your computer. It can be a collection, where each subfolder is one work (an artwork's sketches and finals, a song's stems), or a single project such as a game or a repository. Cloverprint works out which, and you can change its mind.
2. **Press Seal.** Your device computes each new file's fingerprint (SHA-256). Only fingerprints leave your device, mixed with random noise, sent to the free [OpenTimestamps](https://opentimestamps.org) servers. Within a few hours they are anchored in Bitcoin, used purely as a public clock. No wallet, no coin, no account.
3. **Anyone can check.** Send the folder to a client, a platform or a lawyer. **Ask Carmen**, the check page, tells them in plain words when each stage existed, without trusting us.

Each stage's proof also carries the fingerprint of the stage before it, so **the order of your process is sealed too.**

<table>
  <tr>
    <td width="40%"><img src="docs/screens/clover-card.png" alt="A Clover Card showing six dated stages"></td>
    <td><img src="docs/screens/ask-carmen.png" alt="Ask Carmen showing the trail of an artwork, stage by stage"></td>
  </tr>
  <tr>
    <td align="center"><em>The Clover Card: post it next to your work.</em></td>
    <td align="center"><em>Ask Carmen: the trail, stage by stage.</em></td>
  </tr>
</table>

## Seal without remembering to

A seal made after someone copied you proves nothing. The seals that count are the early ones, and nobody remembers to press a button every time they save. So Cloverprint can press it for you:

- **In the app**, turn on **Auto-seal**. While the tab stays open, new and changed work is sealed about half a minute after you stop saving.
- **From a terminal**, `cloverprint watch` does the same for any folder, for as long as it runs.
- **In a git repository**, `cloverprint hook` seals every commit, in the background.

If you paint in one file and save over it all day, each proof is for a version that no longer exists. Auto-seal and `watch` can **keep a copy of every sealed version** next to its proof, so every stage can still be shown. The details, and what isn't there yet (editor plugins, a tray app), are in [docs/AUTOSEAL.md](docs/AUTOSEAL.md).

## When the copy was resized, cropped or screenshotted

A proof covers exact bytes, and a picture that went through a social network no longer has them: it was resized and recompressed on the way, so it matches no proof. Drop that copy into Ask Carmen together with your sealed folder, and Carmen compares it with your sealed pictures by how they look. It finds copies that were saved again, resized, cropped, mirrored, or screenshotted with a frame around them, and shows the two side by side with the date yours is proven to have existed by.

<p align="center">
  <img src="docs/screens/ask-carmen-lookalike.png" alt="Ask Carmen: a cropped repost with no proof of its own, next to the sealed painting it was cut from, with a frame around the copied part" width="620">
</p>

It is a pointer for a person to confirm, not a proof on its own, and it works for pictures only. It runs on your device and searches nothing online. What it can and can't find, and how we measured it: [docs/LOOKALIKE.md](docs/LOOKALIKE.md).

## Games, repositories and other projects

A project has too many files to seal one by one, and they only make sense together. So Cloverprint seals a **snapshot**: a plain list of every file's fingerprint and path, stamped once. Each snapshot carries the fingerprint of the snapshot before it, so a row of them shows how the project grew.

In a git repository the snapshot also names the commit that is checked out. A commit id covers the whole history behind it, so one seal dates that history too.

<p align="center">
  <img src="docs/screens/app-project.png" alt="A game project in Cloverprint: three sealed snapshots, each naming a git commit, and what changed since the last one" width="900">
</p>

In the app, open the project folder and press Seal. From a terminal (Node 20 or newer, nothing to install):

```bash
npx github:opencloverprint/cloverprint seal      # seal what's new in this folder
npx github:opencloverprint/cloverprint status    # what is sealed, waiting or new
npx github:opencloverprint/cloverprint upgrade   # a few hours later: fetch the Bitcoin confirmations
npx github:opencloverprint/cloverprint verify    # check the proofs and compare the files
npx github:opencloverprint/cloverprint watch     # keep sealing what changes, until you stop it
npx github:opencloverprint/cloverprint hook      # seal every git commit from now on
```

The proofs land in a small `cloverprint/` folder. Commit it, and the alibi travels with every clone and fork.

Why not rely on git history or on GitHub? Commit dates are whatever the author's computer said, and history can be rewritten. A host's records are better, but they rest on one company and on the repository staying up. A seal doesn't depend on either.

The details (what is left out, the file format, checking by hand, sealing on every push) are in [docs/SNAPSHOTS.md](docs/SNAPSHOTS.md).

## What it does NOT do

We'd rather tell you this up front:

- **It doesn't "poison" or block AI.** No tool can reliably do that, and we won't pretend.
- **It doesn't stop downloads or screenshots.** Nothing can.
- **It doesn't search the internet for copies.** Ask Carmen can tell that a copy you found is your sealed picture. Finding the copy is still up to you, or to a reverse image search.
- **It proves timing, not copyright.** A seal shows that a file existed by a certain date. The trail of earlier stages is what makes that strong evidence that *you* made it. It's not a legal registration, and its weight in a dispute depends on your country.
- **It doesn't say who.** Anyone can seal a copy of something that is already public. The alibi that counts is the early one: seal while the work is still unfinished and unpublished, and keep sealing as it grows.
- **Your proof is useless without your original files.** Keep them, and back them up.

## Your files stay yours

- **Your vault is just a normal folder.** Cloverprint writes only inside the `cloverprint/` folder of each work. Everything else changes only when you click. Back it up, sync it, commit it or zip it like any other folder.
- **Your work is never uploaded.** Only fingerprints leave your device, and a fingerprint can't be turned back into an image, a song or a line of code.
- **You don't have to trust us.** Every proof is a standard `.ots` file that anyone can check with the official OpenTimestamps tools, even if this project disappears.
- **No analytics, no trackers, no accounts, no CDNs.** Every page carries a strict Content Security Policy. The website itself can't make a single network request.

```
My Work/
  Moth Queen/                    an artwork, sealed file by file
    01 thumbnail.png  …  06 final.png
    notes.md
    cloverprint/
      trail.json                 the stages, in order
      stamps/<fingerprint>.ots   one standard proof per file version
      versions/<fingerprint>.png a copy of each sealed version, if you asked for that
      card.png
  moth-game/                     a project, sealed as snapshots
    project.godot
    src/ …
    cloverprint/
      trail.json                         the snapshots, in order
      snapshots/<fingerprint>.sha256     the file list that was sealed
      stamps/<fingerprint>.ots           its standard proof
```

## Where it runs

| | Folder vault | Seal single files | Check proofs |
|---|---|---|---|
| Chrome / Edge on a computer, Chromebook | ✓ | ✓ | ✓ |
| Firefox, Safari, iPhone, iPad, Android | | ✓ | ✓ |
| Terminal (Node 20 or newer) | ✓ | | ✓ |

The [offline download](https://github.com/opencloverprint/cloverprint/releases/latest) is two HTML files that open with a double-click. Each release zip is itself timestamped: check `cloverprint-<version>.zip` with its `.ots` in Ask Carmen, and compare it with `SHA256SUMS.txt`.

## Checking a proof without Cloverprint

The easiest way is [Ask Carmen](https://opencloverprint.github.io/cloverprint/verify/): drop in the file and its proof. It runs on your device and asks two independent Bitcoin block explorers. Or use the official OpenTimestamps client (on macOS or Linux; on Windows it currently fails to start):

```bash
pip install opentimestamps-client
ots verify "06 final.png.ots" -f "06 final.png"
```

A snapshot takes two steps: check the proof of the file list, then check the files against the list. Run both from the project folder:

```bash
ots verify cloverprint/stamps/<fingerprint>.ots -f cloverprint/snapshots/<fingerprint>.sha256
sha256sum -c cloverprint/snapshots/<fingerprint>.sha256     # on macOS: shasum -a 256 -c
```

## Developing

No build step and no dependencies. Serve the folder with any static server and open `/` for the website or `/app/` for the app.

- Tests: [docs/TESTING.md](docs/TESTING.md). The official Python implementation is the referee for every proof we write, and GNU `sha256sum` for the snapshot file lists.
- The app and the command-line tool share one library, in [lib/](lib/). The tool is [cli/](cli/): `node cli/cloverprint.mjs --help`.
- The OpenTimestamps code is our own, in [lib/ots.js](lib/ots.js): zero dependencies, browser and Node.
- Offline build and release: `node tools/release.mjs`, see [docs/RELEASING.md](docs/RELEASING.md).
- Security reports: [SECURITY.md](SECURITY.md).

The sample artwork in the screenshots and on the website is by Georges Seurat: four studies, the oil sketch and the finished *A Sunday on La Grande Jatte — 1884*. They are real stages of a real work, from the Art Institute of Chicago's open-access collection, and they are in the public domain (CC0), not under this project's license. The files are the museum's own, unedited; each is credited in [site/art/CREDITS.md](site/art/CREDITS.md). No AI is involved anywhere.

## License

Cloverprint is free software under the [GNU Affero General Public License v3.0](LICENSE). You can use it, change it and share it. If you share or host a changed version, you must share its source too, so it can never be locked up and sold back to the people who rely on it.
