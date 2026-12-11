# Sealing by itself

A seal made after someone copied your work proves nothing. The seals that count are the early ones, made while the work was still unfinished, and nobody remembers to press a button every time they save.

So Cloverprint can press it for you. There are three ways, and they all write the same proofs into the same `cloverprint/` folders:

| | Where | Runs while |
|---|---|---|
| **Auto-seal** | the app (Chrome or Edge on a computer) | the tab is open |
| **`cloverprint watch`** | a terminal | the command is running |
| **`cloverprint hook`** | a git repository | you make commits |

None of them uploads anything new: as with the Seal button, only fingerprints leave your device.

## When a seal is made

Auto-seal and `watch` follow the same rule. They look at the folder every few seconds, and seal what is new or changed once it has **stopped changing**: the same files, with the same sizes and dates, on two looks in a row, and the newest of them saved at least 30 seconds ago. A file that is still being written is left alone, and a burst of saves becomes one seal.

Seals are also spaced out, by default at most one every 10 minutes, so that a long working session doesn't flood the free timestamp servers. Everything that piled up in between goes into the next one.

Each new version of a file is a new stage in the trail. Nothing is ever replaced: the earlier stages and their proofs stay.

## In the app

Open your folder and press **Auto-seal: off** in the top bar. Choose:

- **Off**: seal only when you press the button.
- **On**: seal new and changed work by itself.
- **On, and keep a copy of every sealed version** (see below).

The choice is remembered for that folder, in that browser.

It only works while the tab stays open. A browser tab can't run once it is closed, and a tab in the background is slowed down by the browser, so a seal there can come a minute or two later. With the computer asleep, nothing is sealed. Very large projects (more than 5,000 files) are not watched from the app: use the command line for those.

## From a terminal

```bash
npx github:opencloverprint/cloverprint watch [folder]
```

It needs Node 20 or newer and keeps running until you stop it with Ctrl+C. It prints a line for every seal, completes waiting stamps every half hour, and carries on through network trouble: if the timestamp servers can't be reached it says so once and tries again every minute.

```
Watching /home/ana/My Art. New and changed work is sealed once it has been left alone for 30 seconds, at most once every 10 minutes. Stop with Ctrl+C.
14:02 Sealed Moth Queen/03 lineart.png.
14:31 Sealed Moth Queen/03 lineart.png, Moth Queen/04 colour.png.
16:40 3 stamps are now anchored in Bitcoin.
```

| Option | |
|---|---|
| `--settle <seconds>` | how long files must have been left alone (default 30) |
| `--every <minutes>` | the shortest time between two seals (default 10) |
| `--keep` | keep a copy of every sealed version (see below) |
| `--single`, `--collection` | as for `seal` |

If one file never stops changing (a log, a database an editor keeps open), nothing in that folder can settle. After ten minutes `watch` names the file. Leave it out with `.cloverprintignore` (in a project) or move it out of the work's folder.

To have it start with your computer, add the command to your system's startup items (Task Scheduler on Windows, Login Items on macOS, a systemd user service on Linux). We haven't packaged or tested that yet.

## In a git repository

```bash
npx github:opencloverprint/cloverprint hook [repository]
```

This adds a few lines to `.git/hooks/post-commit`. From then on every commit is sealed as a snapshot, in the background, so the commit itself never waits for the network. The same run completes earlier seals that have reached Bitcoin since (what `upgrade` does). If a hook is already there, it is kept and the lines are added after it. `cloverprint hook --remove` takes them out again.

- The proofs land in the repository's `cloverprint/` folder. Commit them with your next commit, as in [SNAPSHOTS.md](SNAPSHOTS.md). That next commit doesn't cause another seal on its own: only different files do.
- One seal runs at a time. A commit made while one is running is covered by the next.
- What happened is in `.git/cloverprint.log`. If a seal fails (no network), the next commit tries again.
- Repositories that keep their hooks elsewhere (`core.hooksPath`, as husky sets it) aren't touched: the command prints the lines to add to your own `post-commit` hook.
- The hook runs `cloverprint` if that is on your PATH, and otherwise the copy that added the hook. If that copy is gone later (npx cleans its cache now and then), the log says so: run the `hook` command again.
- The hook is a POSIX shell script. Git for Windows runs those, but we have only tested it on Linux.

A hook runs on your computer, on the clones where you installed it. To seal what reaches the server instead, see "Sealing on every push" in [SNAPSHOTS.md](SNAPSHOTS.md). That workflow is still an untested sketch.

## Keeping every sealed version

A proof says "these exact bytes existed by this date". To use it, you have to show those bytes. If you paint in one file and save over it all day, every seal but the last one points at a version that no longer exists anywhere: the proofs are genuine, but there is nothing left to show with them.

`--keep` (on `seal` and `watch`), or the third choice in the app, fixes that: each time a file is sealed, a copy of exactly what was sealed goes into the work's `cloverprint/versions/` folder, named by its fingerprint.

```
Moth Queen/
  final.png                              today's version
  cloverprint/
    trail.json
    stamps/<fingerprint>.ots             one proof per sealed version
    versions/<fingerprint>.png           the bytes each proof is for
```

- It applies to works sealed file by file. A project sealed as snapshots keeps its earlier versions in git, or wherever you keep them.
- It uses disk space: one copy per sealed version. From the command line, on file systems that can share data between copies (APFS, Btrfs, XFS), a copy takes no extra room until the original changes.
- The copies are read-only, and Cloverprint never seals them as works of their own. Deleting one harms no proof; it only means that version can't be shown any more.
- Ask Carmen and `cloverprint verify` pair each copy with its proof and name it after the file it is a version of. In the app, a file's earlier versions are listed in its side panel, with a download button for each one that was kept.
- Without it, sealing tells you when a file was saved over since its last seal, so you know what is being lost.

## What isn't there yet

- Plugins that seal from inside Krita, Blender, Photoshop or a game engine. `watch` on the folder they save into does the same job from outside.
- A small program in the system tray that starts by itself. Today that is the `watch` command in a terminal.
- Phones and tablets: their browsers don't let a page read a folder.
- A tested GitHub Action.
- The command line has only been run on Linux so far.
