# Snapshots: sealing a whole project

An artwork is a handful of files, and each one is a stage worth its own seal. A game, a code repository or a website is thousands of files that only make sense together. For those, Cloverprint seals a **snapshot**: one fingerprint for the whole folder as it is right now.

<p align="center">
  <img src="screens/app-project.png" alt="A game project in Cloverprint: three sealed snapshots, each naming a git commit, and what changed since the last one" width="900">
</p>

## What a snapshot is

A snapshot is a plain text file that lists every file in the project with its SHA-256 fingerprint. Cloverprint takes the fingerprint of *that list* and timestamps it, exactly as it would a single file. Change one byte in one file and the list changes, so its fingerprint no longer matches the proof.

```
moth-game/
  project.godot
  src/ …
  cloverprint/                         ← the only folder Cloverprint writes to
    trail.json                         the snapshots, in order
    snapshots/<fingerprint>.sha256     the file list that was sealed
    stamps/<fingerprint>.ots           its OpenTimestamps proof
    index.json                         a cache of fingerprints (safe to delete)
```

The list is in the format that `sha256sum` reads, with a short header:

```
# Cloverprint snapshot 1
# work: moth-game
# taken: 2026-12-10T15:49:01.240Z
# files: 412
# bytes: 39845120
# git-commit: 9c1e04ab77…          (only in a git repository)
# git-ref: refs/heads/main
# previous: 5fd37b87c1…            (the fingerprint of the snapshot before)
#
# …
3f9a77c2…5d48 *project.godot
0b51e2d9…a1c7 *src/player.gd
```

- **`previous`** chains each snapshot to the one before, so a row of snapshots shows the order in which the project grew. Nobody can slip an "earlier" one in afterwards.
- **`git-commit`** is the commit that was checked out when the snapshot was taken. A commit id covers all the history behind it, so the seal dates that history too.
- The files are listed **as they were on disk**, including changes that weren't committed yet. Seal right after you commit if you want the list and the commit to describe the same files.

The list contains file names and fingerprints, never file contents. Only the fingerprint of the list goes to the timestamp servers, mixed with random noise.

## What is left out

Cloverprint leaves out what isn't your work:

1. Always: `.git`, `.hg`, `.svn`, `.trash`, `.DS_Store`, `Thumbs.db`, `desktop.ini`, and the `cloverprint/` folder itself.
2. Whatever the project's own **`.gitignore`** files say, including ones in subfolders. The everyday syntax is supported: comments, `!` to bring something back, a leading or trailing `/`, `*`, `?`, `**` and `[a-z]`.
3. A short list of well-known caches, in any project: `node_modules/`, `__pycache__/`, `*.pyc`, `.venv/`, `.gradle/`, `.vs/`, `.cache/`, `.parcel-cache/`, `.next/`, `.nuxt/`, `.svelte-kit/`, `.turbo/`, `.pytest_cache/`, `.mypy_cache/`, `.ruff_cache/`, `.tox/`.
4. Engine caches, when the folder is that engine's project. Unity: `Library/`, `Temp/`, `Logs/`, `Obj/`, `UserSettings/`, `MemoryCaptures/`. Unreal: `Intermediate/`, `Saved/`, `DerivedDataCache/`, `Binaries/`. Godot: `.godot/`, `.import/`.

To change any of this, put a **`.cloverprintignore`** file in the project's top folder. It uses the same syntax and has the last word: a line like `secret-notes/` leaves something out, and `!node_modules/` brings something back.

Not read: git's global ignore file and `.git/info/exclude`. If you rely on those, repeat the lines in `.cloverprintignore`.

The app and `cloverprint status` both show what is being left out, so you can check before you seal.

## Which folders are projects

Cloverprint looks at what's in a folder. It treats it as a project if it finds, for example, a `.git` folder, `package.json`, `Cargo.toml`, `pyproject.toml`, `go.mod`, `project.godot`, a `.uproject` or `.sln` file, Unity's `Assets` and `ProjectSettings`, an `index.html` or a `Makefile`. Anything else is sealed file by file.

Both guesses can be overruled:

- In the app, **Seal as one snapshot** and **Seal file by file** switch a work between the two. Seals that already exist are kept.
- In the app's top bar, **One work** / **Collection** says whether the folder you opened *is* the work or *holds* several works. From a terminal: `--single` and `--collection`.

## The command-line tool

It needs Node 20 or newer and has no dependencies. It reads and writes exactly the same folders as the app, so you can use both on the same project.

```bash
npx github:opencloverprint/cloverprint seal [folder]      # seal what's new (default: this folder)
npx github:opencloverprint/cloverprint status [folder]    # what is sealed, waiting or new
npx github:opencloverprint/cloverprint upgrade [folder]   # ask whether waiting stamps reached Bitcoin
npx github:opencloverprint/cloverprint verify [paths...]  # check proofs: a sealed folder, or files with their .ots
npx github:opencloverprint/cloverprint watch [folder]     # keep sealing what changes, until stopped
npx github:opencloverprint/cloverprint hook [repository]  # seal every git commit from now on
```

`watch` and `hook` are described in [AUTOSEAL.md](AUTOSEAL.md).

From a clone of this repository it is `node cli/cloverprint.mjs …`. It isn't on npm yet (see [NPM.md](NPM.md)).

`verify` exits with 0 when every proof is genuine (or still waiting for Bitcoin) and 1 when something is wrong. With `--strict` it also fails when a stamp is still waiting or when the files in the folder differ from the latest snapshot. `--json` prints the result for scripts.

## In a git repository

**Commit the `cloverprint/` folder.** Then every clone and fork carries the proof, and anyone can run `verify` on it. Cloverprint adds two small files there to keep git out of the way: a `.gitignore` that leaves `index.json` out, and a `.gitattributes` that stops git from converting line endings in proofs and lists.

A typical round:

```bash
git commit -m "Add the moth boss"
npx github:opencloverprint/cloverprint seal
git add cloverprint && git commit -m "Seal"
# a few hours later
npx github:opencloverprint/cloverprint upgrade
git add cloverprint && git commit -m "Seal: Bitcoin confirmations"
```

The commit that adds the proofs is a new commit, but its files are the sealed ones, so Cloverprint doesn't ask for another snapshot of it. Only different files call for a new seal.

To skip the `seal` step, run `cloverprint hook` once in the repository: every commit is then sealed in the background ([AUTOSEAL.md](AUTOSEAL.md)). Committing the proofs is still yours to do.

Three things to know:

- **Line endings.** A snapshot lists the files as they are on disk. If git converts line endings on checkout (`core.autocrlf` on Windows), text files in someone else's checkout can differ byte for byte and show up as "changed" when they check, even though the commit is the same. The commit id in the snapshot doesn't have this problem. To avoid it, seal from a checkout that doesn't convert (CI on Linux is one), or pin line endings in `.gitattributes`.
- **Files you haven't committed.** The list names every file that isn't ignored, committed or not. If the repository is public, those names become public with the `cloverprint/` folder. Keep private files in `.gitignore` or `.cloverprintignore`. A fingerprint can't be turned back into a file, but for a short, guessable file it can confirm a guess.
- **Commit ids.** Most repositories still use SHA-1 commit ids, which are weaker than SHA-256. The file list, with a SHA-256 fingerprint for every file, is the stronger half of a snapshot. The commit id is what ties it to the history.

### Sealing on every push

A sketch of a GitHub Actions workflow. We haven't run this one in CI ourselves yet, so treat it as a starting point:

```yaml
name: Cloverprint
on:
  push:
    branches: [main]
permissions:
  contents: write
jobs:
  seal:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
      - run: npx --yes github:opencloverprint/cloverprint upgrade
      - run: npx --yes github:opencloverprint/cloverprint seal
      - run: |
          git add cloverprint
          git diff --cached --quiet && exit 0
          git -c user.name="cloverprint" -c user.email="cloverprint@users.noreply.github.com" commit -m "Cloverprint: seal"
          git push
```

For anything you depend on, pin the tool to a commit (`github:opencloverprint/cloverprint#<commit>`) so a later change to it can't surprise you.

## Checking a snapshot without Cloverprint

Two standard tools are enough. Run both from the project folder:

```bash
pip install opentimestamps-client
ots verify cloverprint/stamps/<fingerprint>.ots -f cloverprint/snapshots/<fingerprint>.sha256
sha256sum -c cloverprint/snapshots/<fingerprint>.sha256        # on macOS: shasum -a 256 -c
```

The first says when the list existed. The second says whether the files in front of you are the ones in the list. To check the commit as well, compare the `# git-commit:` line with `git rev-parse HEAD`, or look it up with `git log <commit>`.

Or drop the whole folder into [Ask Carmen](https://opencloverprint.github.io/cloverprint/verify/): it does both steps on your device and explains the result. It reads only the files a snapshot lists; anything else in the folder is counted but not opened.

<p align="center">
  <img src="screens/ask-carmen-project.png" alt="Ask Carmen checking a game project: the trail of three snapshots, and every file matching the latest one" width="620">
</p>

## What a snapshot proves, and what it doesn't

It proves that this exact list of files, with these exact contents, existed by the date in Bitcoin. A row of snapshots proves the order they were taken in.

It doesn't prove who made the files. Anyone can seal a copy of a project that is already public, and get an honest proof of the day they did it. That is why the alibi that counts is the early one: snapshots from when the project was half-built and unpublished, which a copier has no way to produce. Seal early, and keep sealing as the work grows.

It says nothing about files that were left out, and it isn't a copyright registration.
