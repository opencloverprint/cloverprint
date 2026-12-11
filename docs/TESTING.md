# Testing

```bash
npm.cmd test              # unit tests: hashing, the .ots format, the vault, snapshots, checking, look-alikes, the command-line tool
LIVE=1 node --test test/ots.test.js   # also stamps on the real calendars and checks a real Bitcoin proof
node tools/smoke.mjs      # the real app in headless Chrome (add --shots for screenshots in scratch/)
node tools/strings.mjs es # every UI string has a Spanish translation
```

On macOS and Linux it is plain `npm test`. The browser tools look for Chrome or Edge in the usual places; set `CHROME` to a Chrome or Chromium binary if they don't find one.

## The referee

Our `.ots` files must be accepted by the official implementation. `test/ots.test.js` hands every proof it builds to the **python-opentimestamps** library and checks that it parses the file and re-serializes it to identical bytes. Set it up once:

```bash
python -m venv C:/tmp/cloverprint-otsref/venv
C:/tmp/cloverprint-otsref/venv/Scripts/pip install opentimestamps-client
# or point OTS_PYTHON at any python that has `opentimestamps` installed
```

On macOS and Linux the tests use `python3` unless `OTS_PYTHON` says otherwise, so `pip install opentimestamps-client` into the environment you run them from, or:

```bash
python3 -m venv ~/.cache/cloverprint-otsref
~/.cache/cloverprint-otsref/bin/pip install opentimestamps-client
OTS_PYTHON=~/.cache/cloverprint-otsref/bin/python npm test
```

Snapshots have a second referee: the file list Cloverprint seals must be accepted by GNU `sha256sum -c`, awkward file names included. That test, and the ones that need a real `git`, are skipped where those commands aren't installed.

On Windows, the `ots` *command* from that package currently crashes on import (python-bitcoinlib can't load OpenSSL). The library itself works, and the tests only use the library.

## What the unit tests cover

| File | What it checks |
|---|---|
| `sha256.test.js`, `ots.test.js` | Hashing and the `.ots` format, against the official library and real fixtures |
| `trail.test.js` | The vault: stages, chaining, renames, moves, trash, kept versions, what is waiting to be sealed |
| `ignore.test.js` | Which files a snapshot leaves out (`.gitignore` syntax, caches, engines) |
| `snapshot.test.js` | The file list format, reading a real git repository |
| `project.test.js` | Snapshots in the vault: chaining, changes, the fingerprint cache, one work or a collection |
| `check.test.js` | Verification as Ask Carmen and the tool do it: genuine, waiting, forged, edited files, kept versions |
| `lookalike.test.js` | Look-alike matching on eight small grey pictures: copies resized, cropped, mirrored, framed and degraded are found; different pictures, a turned copy and blank pages are not |
| `cli.test.js` | The command-line tool end to end, on real folders and a real git repository: `watch` on a clock the test moves, and the hook through real commits |

None of them touch the network: `test/helpers/fakes.js` stands in for the calendars and the block explorers.

## Fixtures

`test/fixtures/lookalike/` holds the look-alike pictures as small grey PGM files, made from the museum images in `site/art/` by `node tools/lookalike-fixtures.mjs` (Chrome decodes them, as it does in Ask Carmen).

`test/fixtures/` also holds example proofs from the official `javascript-opentimestamps` repository (LGPL-3.0), including `hello-world.txt.ots`, anchored in Bitcoin block 358391 on 2015-05-28. `pending-ref.txt.ots` was made with the official Python library on 2026-11-28.

## What the smoke run does

It builds a throwaway vault in the browser's private storage (the folder picker can't be clicked headless, so `?opfs` on 127.0.0.1 opens private storage instead). Then it:

- seals four real files on the public calendars, which checks the security policy and CORS for real;
- checks the trail and the chain between stages;
- renames a file;
- renders the Clover Card;
- adds a small game project with a `.git` folder, seals it as one snapshot, and checks that the list is what was sealed and that `.gitignore` was followed;
- turns on auto-seal, saves a new picture and saves over an old one, and waits for both to be sealed without pressing anything, with a copy of each version kept;
- switches to Spanish;
- drops the project folder into Ask Carmen and checks that every listed file matches;
- drops a sealed folder together with a cropped, shrunk JPEG copy of one of its pictures, and checks that Carmen names the picture it was cut from;
- verifies the 2015 Bitcoin proof in Ask Carmen through the real file input.

A seal this fresh can't be confirmed yet, so the calendars answer "not found" when Ask Carmen asks. The browser logs that, and the run ignores exactly those lines.

It fails on any console error or failed request.

Note: each smoke run puts a few random test hashes on the public calendars. That's harmless and free, but don't loop it.
