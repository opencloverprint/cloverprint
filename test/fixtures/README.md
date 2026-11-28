# Test fixtures

Proof files from the official [javascript-opentimestamps](https://github.com/opentimestamps/javascript-opentimestamps) examples (LGPL-3.0), used unmodified so our parser is checked against real proofs. `hello-world.txt.ots` is anchored in Bitcoin block 358391 (2015-05-28).

`pending-ref.txt.ots` was made with the official Python library on 2026-11-28.

These files are byte-exact: `.gitattributes` turns off line-ending conversion here, since changing one byte breaks the proof.
