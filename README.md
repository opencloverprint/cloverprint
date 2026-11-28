# 🍀 Cloverprint

**Turn your drawing process into evidence.**

Cloverprint is a free, open-source tool for artists. It takes a fingerprint of each sketch, layer file, draft and final, and stamps that fingerprint with a public date. Later, if someone steals your art or claims they made it, you can show the whole history: every stage, sealed before the finished piece existed.

Someone who steals your art has the final image. You have the forty dated sketches that came before it. Nobody can fake that history after the fact.

> **Status: v1 works, not yet released.** It seals, browses, moves and checks proofs end to end. See [docs/PLAN.md](docs/PLAN.md) for what's done and what's next.

## What it does

- **Seal.** You drop in any file: a PNG, a `.procreate`, a `.psd`, a `.kra`, a time-lapse video. Your device computes its fingerprint (a SHA-256 hash). Only that fingerprint leaves your device. It's sent to the free [OpenTimestamps](https://opentimestamps.org) servers and anchored in the Bitcoin blockchain, which is used purely as a public clock. You need no wallet, no account and no money.
- **Trail.** Each artwork is a folder. Every stage you seal is linked to the one before, so the record shows the piece growing over time.
- **Clover Card.** A shareable image with your artwork's stages, their dates and where to check them. Post it next to your art.
- **Ask Carmen.** The check page. Anyone (a client, a platform, a lawyer) can drop in your file and its proof and get a plain answer.

## What it does NOT do

We'd rather tell you this up front:

- **It doesn't "poison" or block AI.** No tool can reliably do that, and we won't pretend.
- **It doesn't stop downloads or screenshots.** Nothing can.
- **It proves timing, not copyright.** A seal shows that a file existed by a certain date. The trail of earlier stages is what makes that strong evidence that *you* made it. It's not a legal registration, and its weight in a dispute depends on your country.
- **Your proof is useless without your original files.** Keep them, and back them up.

## Your files stay yours

- **Your vault is just a normal folder.** One subfolder per artwork. Cloverprint writes its proofs into a `cloverprint/` folder inside each one. Back it up, sync it, or zip it like any other folder.
- **Your art is never uploaded.** Only fingerprints leave your device, and a fingerprint can't be turned back into an image.
- **You don't have to trust us.** Every proof is a standard `.ots` file that anyone can check with the official OpenTimestamps tools (`ots verify`), even if this project disappears.
- **No analytics, no trackers, no accounts.** Every script is served from this repository, and nothing is loaded from anywhere else.

## Checking a proof without Cloverprint

The easiest way is the **Ask Carmen** page: drop in the file and its proof. It runs on your device and asks two independent Bitcoin block explorers.

Or use the official OpenTimestamps client (on macOS or Linux; on Windows it currently fails to start):

```bash
pip install opentimestamps-client
ots verify "final.png.ots" -f "final.png"
```

Each proof lives in `<artwork>/cloverprint/stamps/<fingerprint>.ots`.

## Developing

No build step and no dependencies. Serve the folder with any static server and open `/app/`. Tests: see [docs/TESTING.md](docs/TESTING.md).

## License

Cloverprint is free software under the [GNU Affero General Public License v3.0](LICENSE). You can use it, change it and share it. If you share or host a changed version, you must share its source too, so it can never be locked up and sold back to artists.
