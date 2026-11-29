# Cloverprint trailer: plan

Status: **plan only.** Three storylines are in [trailer/STORYLINES.md](trailer/STORYLINES.md); the picked one becomes `SPEC.md` and the storyboard. Nothing is rendered until the storyboard frames are approved.

## The one rule this trailer can't break

The audience is artists who are angry about AI. **No AI-generated anything in it:** no generated art, no AI voice, no AI music, no "AI-enhanced" footage. If one frame looks generated, the trailer betrays the product. Every image is real art, a real screen capture of the app, or plain typography.

## The idea

> **They have the final. You have everything before it.**

A stolen repost only ever has the finished image. The trailer shows the artwork *un-drawing* back through its real stages (thumbnail, sketch, lines, flats, final), each one carrying its sealed date. Then it shows how cheaply Cloverprint makes that true.

## Beat sheet (16:9 master, ~40 s)

| Time | Beat | On screen | Motion |
|---|---|---|---|
| 0–4 s | **The theft** | A finished illustration inside a fake social post under someone else's handle. Caption: "Someone reposted your art." | Hard cut in, a slow push |
| 4–7 s | **They have one file** | The post falls away and the final stands alone. "They have the final." | Hold, then stillness before the turn |
| 7–16 s | **You have the process** | The piece rewinds through its real work-in-progress files, each landing with its sealed date stamp: "3 Mar · 5 Mar · 9 Mar…". "You have everything before it." | Waterfall cascade, dates ticking backwards |
| 16–23 s | **Cloverprint** | Real app capture: the art folder opens, "Seal 12 new files", the chips flip to "Sealed · Bitcoin ✓" | Zoom-through from the art into the folder grid |
| 23–29 s | **Anyone can check** | Ask Carmen: the folder is dropped in, the verdict reads "This exact file existed by 3 Mar 2026" and the trail lights up stage by stage | Rack-focus from the trail to the verdict |
| 29–34 s | **The honest part** | Plain type on paper: "It doesn't poison AI. Nothing can. It gives you proof." | No motion: type only, the one quiet beat |
| 34–40 s | **The offer** | "Free. Open source. Your art never leaves your device." Then the logo and URL. | Clover logo resolves, end card |

## Cuts

- **16:9, ~40 s**: the README, the GitHub social preview and YouTube.
- **9:16, ~30 s**: Reels, TikTok and Shorts. Drops beat 6's second line and keeps the rewind.
- **1:1 loop, ~12 s**: just the un-drawing rewind with dates, plus the logo. This is what artists will repost.
- **Spanish version** of all three. The app is already bilingual.

## What it needs (and from whom)

1. **One real artwork with 8–15 saved stages.** Clover's own work is the right choice, *with her explicit permission and credit on screen*, since she's the reason the tool exists. The alternative is the owner's art, or an artist who opts in. Never stock art.
2. **Real app footage.** `tools/smoke.mjs` already drives the app headless. A capture variant can script the exact vault (her stages, a real seal, and a real Bitcoin-confirmed Ask Carmen check once the stamps confirm) at 1920×1080 and 1080×1920. No mockups.
3. **Music:** a human-made track with a clear license. Check `F:\AssetLibrary\MANIFEST.md` for CC0 first.
4. **Voice:** none by default (type on screen carries it). If there's a voice, it's the owner's or Clover's, recorded in the booth. Never TTS.
5. **The fake repost** uses an invented handle and a neutral platform-like frame, not a real platform's UI.

## Build

- A HyperFrames composition. Load the `motion-doctrine` gateway skill first, then `cut-the-curve` for the seams: the zoom-through for beat 3→4, the waterfall for the dates, the rack-focus for beat 4→5.
- Palette and type come straight from the app (`--paper #f6f1e7`, `--leaf #2f8f4e`, system UI type), so the trailer and the product look like one thing.
- Workflow: storyboard stills, then owner approval, then a draft render, then approval, then the final and the Spanish cut.

## Open decisions

1. **Whose art?** Clover's, if she says yes (recommended).
2. **Text only, or a voice?** Text only is the default.
3. **When?** After the GitHub Pages site is live, so the end card's URL works.
