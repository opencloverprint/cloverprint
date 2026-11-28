# Testing

```bash
npm.cmd test              # unit tests: hashing, the .ots format, the vault
LIVE=1 node --test test/ots.test.js   # also stamps on the real calendars and checks a real Bitcoin proof
node tools/smoke.mjs      # the real app in headless Chrome (add --shots for screenshots in scratch/)
node tools/strings.mjs es # every UI string has a Spanish translation
```

## The referee

Our `.ots` files must be accepted by the official implementation. `test/ots.test.js` hands every proof it builds to the **python-opentimestamps** library and checks that it parses the file and re-serializes it to identical bytes. Set it up once:

```bash
python -m venv C:/tmp/cloverprint-otsref/venv
C:/tmp/cloverprint-otsref/venv/Scripts/pip install opentimestamps-client
# or point OTS_PYTHON at any python that has `opentimestamps` installed
```

On Windows, the `ots` *command* from that package currently crashes on import (python-bitcoinlib can't load OpenSSL). The library itself works, and the tests only use the library.

## Fixtures

`test/fixtures/` holds example proofs from the official `javascript-opentimestamps` repository (LGPL-3.0), including `hello-world.txt.ots`, anchored in Bitcoin block 358391 on 2015-05-28. `pending-ref.txt.ots` was made with the official Python library on 2026-11-28.

## What the smoke run does

It builds a throwaway vault in the browser's private storage (the folder picker can't be clicked headless, so `?opfs` on 127.0.0.1 opens private storage instead). Then it:

- seals four real files on the public calendars, which checks the security policy and CORS for real;
- checks the trail and the chain between stages;
- renames a file;
- renders the Clover Card;
- switches to Spanish;
- verifies the 2015 Bitcoin proof in Ask Carmen through the real file input.

It fails on any console error or failed request.

Note: each smoke run puts a few random test hashes on the public calendars. That's harmless and free, but don't loop it.
