# Review: Cloverprint trailer, first animated cut

## Creative calls

- Storyline A, "The Rewind", built from the approved storyboard. Storylines B (The Fingerprint) and C (Tuesday, 9:14) are kept in `docs/trailer/STORYLINES.md`, unbuilt.
- **Continuity by camera, not dissolves.** Shot 1 pushes into the post's image until it's centred; shot 2 opens on that framing. Shot 2 lands on shot 3's full-width framing, and the card then pulls back into place. The rewind's thumbnail shrinks into the spot where the vault's first tile sits. The claim's moon opens into the end card's paper.
- **Every UI state is real and happens in order:** unsealed, then the Seal click with "Everything is sealed ✓" and the chips turning "Sealed · waiting", then Ask Carmen with the same folder.
- **Sound:** Smetana's *Vltava* (Musopen, CC0, human orchestra). The opening flutes carry 0 to 19 s. The theme's first strong beat (61.9 s in the recording) lands on the Seal click at 18.8 s. Recorded foley from the Sonniss GDC bundles: two pencil takes rotated on the rewind, wooden taps on tiles, chips and trail rows, and a latch on Seal. Each hit is placed so its peak lands one frame after its picture.

## Measured vs looked at

- `check`: passes with no errors.
- Review sheets: beats, every cut, and the phone view. Seams 1, 2, 5 and 6 were fixed after the first pass and re-snapshotted: the push into the post, the art handoff into the rewind, a repeated seal at 22.5 s, and a blank frame at 26.5 s.
- **The sound was measured, not heard.** Levels: flutes -20.6 LUFS, theme -16 LUFS, hits -20 to -25 LUFS before their volume settings. The mix still needs `npx hyperframes audio <render> --json` after the first render.

## Open, on purpose

- **Shot 6 waits for real data.** It should flip the chips from "Sealed · waiting" to "Sealed · Bitcoin ✓". The trailer vault was sealed on 2026-11-28 and isn't confirmed yet. `node tools/capture.mjs --confirm` writes `vault-confirmed.png` and `carmen-confirmed.png`, and `node tools/build.mjs` picks them up automatically. Until then shot 6 holds the real waiting state, and Ask Carmen's verdict reads "waiting". **Don't render the delivery cut before this.**
- Warning kept: `line_unread` on "sealed 14 Mar" (0.73 s). It's the first stamp, shown while the card is still landing, and the date row says the same thing.
- Warning kept: `duplicate_media_discovery_risk` in shot 6. The same capture is clipped into per-chip columns on purpose.

## Weakest shot, and what I'd change with more time

- **Shot 7, Ask Carmen.** At phone width the trail rows are too small to read. The camera push to the verdict helps, but the shot would be stronger if the stolen final were dropped in visibly (as in the SPEC) before the rows light up.
- **The cut at 17.5 s** (vault row → Seal punch-in) is a hard reframe. A short push across the row would carry it better.
