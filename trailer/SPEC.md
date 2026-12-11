# Cloverprint trailer: SPEC (storyline A, "The Rewind")

GOAL:    an artist who has had work reposted feels "I could prove that was mine" and opens the site.
OUTPUT:  HyperFrames, 1920 x 1080, 30 fps. Vertical 1080 x 1920 and a square rewind loop are cut from it later.
TIME:    40 s x 30 fps = 1200 frames. Music-led: the cut points sit on the track's phrases, chosen once the edit is locked.

## LOOK

The film lives in two worlds, both taken from the subject, plus the brand's own paper for the end:

- **Night (the artwork's world):** the Moth Queen sky. Ground is the artwork itself, full bleed, never an empty navy void. Sky #121733 → #3a4a85 (the art's own gradient), moon #efe0b8, wings ochre #d99a3c and rust #c2662f, eyespots teal #2f7f7a.
- **Desk (the product's world):** the real Cloverprint app, captured at 2x (3840 x 2160) so punch-ins stay sharp. Paper #f6f1e7, card #fffdf8, ink #1f2a22, green #2f8f4e.
- **Accent:** green #2f8f4e, rationed to the seal chips, the verdict and the end card. Nothing else is green.
- **Type:** display is EB Garamond 600 (bundled, closest to the site's Palatino), titles at 96 px, tracking -1%. The second line of the key title is EB Garamond Italic 600 in green, as on the website. Labels and dates are Inter 700 at 30 px (bundled). Every title is one line, at most 6 words, with no full stop.
- **Light and depth:** UI panels cast one soft shadow (0 24 px 60 px, black at 18%). No grain, glow or vignette on the UI. The night world keeps the art's own moon glow and nothing added.

## OBJECTS

- **The stolen post:** a phone (1080 x 2220 at 0.42 scale, 44 px corner radius, 14 px black bezel) showing an invented, neutral feed post: avatar circle, handle `@not_the_artist`, "2m", the final artwork, a heart count. No real platform's UI, logo or layout.
- **The six stages:** the files from `trailer/tools/moth-art.js`, rendered to PNG at 1600 x 2000.
- **The date stamp:** a dark chip (#121733 at 82%, 12 px radius) with the stage name in Inter 700 and the date in Inter 700 green-tinted #9fd3ae, the same as the website's rewind stamp.
- **The vault:** the real app, Moth Queen open, six tiles. Captured in three real states: before sealing ("Seal 6 new files"), sealed and waiting, and confirmed in Bitcoin (recaptured once the seals confirm; until then the board shows "waiting").
- **The cursor:** a black macOS-style arrow at 5% of frame height, entering from off-screen; its click causes the next change on the same frame.
- **Ask Carmen:** the real verify page with the Moth Queen folder dropped in: the trail list, then the verdict card.
- **The mark:** `brand/logo-mark.svg`; its ridges draw on as strokes, then the green fills.

## MOTION

- Eases: enter `power3.out`, move `power2.inOut`, exit `power2.in`, camera `expo.inOut`.
- Durations: titles land in 14 frames and then hold still while they're read; camera moves take 15 to 18 frames; un-draw crossfades take 10 frames per stage.
- Staggers: tiles 3 frames apart, trail rows 6 frames apart.
- One hero move per shot. Secondary moves travel 60% as far and start 4 to 6 frames later.

## SHOTS

| # | Frames | Seconds | Hero move | Reads (window) | Sound | Hand-off |
|---|---|---|---|---|---|---|
| 1 | 0-105 | 0.0-3.5 | the phone is already on screen; the heart count ticks 2,104 → 2,391 | "Someone posted your art" (0.3-3.3) | flutes enter (Vltava opening); a soft tick on each heart jump | the post image is the next shot |
| 2 | 105-210 | 3.5-7.0 | camera pushes into the post's image until it fills the frame; the feed chrome slides off | "They have the final" (4.0-6.8) | the flutes thin out; near silence on the hold | the final, full frame, starts to un-draw |
| 3 | 210-450 | 7.0-15.0 | the art un-draws 6 → 1 (shading, flats, lines, sketch, thumbnail), one stage per 1.3 s, the date stamp ticking back 14 Mar → 2 Mar | "You have everything before it" (8.0-11.0), then the stamps only | a pencil scratch on each stage change (two takes, rotated) | the thumbnail shrinks into a file tile |
| 4 | 450-525 | 15.0-17.5 | the thumbnail tile lands in the real vault grid; the other five tiles fall in beside it, 3 frames apart | "Moth Queen" folder, six files (15.5-17.3) | soft pops as tiles land | the cursor enters toward Seal |
| 5 | 525-675 | 17.5-22.5 | the cursor clicks "Seal 6 new files"; the camera punches into the tile row | "Seal every stage" (18.0-21.0) | a dry stamp on the click; the main theme enters | the chips are the next shot |
| 6 | 675-795 | 22.5-26.5 | punch-in on the chips: "Not sealed" → "Sealed · waiting" → "Sealed · Bitcoin ✓", left to right | "Anchored in Bitcoin" (23.2-26.0) | a pop per chip | the folder slides out toward Ask Carmen |
| 7 | 795-990 | 26.5-33.0 | Ask Carmen: the stolen final plus the folder drop in; the six trail rows light one by one, then the verdict card rises | the trail (27.0-30.0); "This exact file existed by …" (30.2-32.8) | one clear chord on the verdict | the verdict's date is the claim |
| 8 | 990-1080 | 33.0-36.0 | the claim on the art's own sky, the moon large on the right | "Proof, not promises" (33.3-35.8) | music swells into the cadence | the moon becomes the mark |
| 9 | 1080-1200 | 36.0-40.0 | the ridges draw on, the clover fills green, the wordmark wipes in | "Cloverprint" (36.8); "Free · open source" + opencloverprint.github.io (37.4-40.0) | the cadence lands on the mark; a short fade | end |

## SOUND

- **Bed:** Smetana, *Vltava*, Musopen Symphony recording (`F:\AssetLibrary\Music\Classical-PublicDomain\clean-modern\Smetana_Vltava_Moldau_MusopenCC0.ogg`). CC0, a human orchestra. The opening flutes run under shots 1-4; a cut to the main theme lands on the Seal click in shot 5; it ends on a phrase cadence under the mark.
- **Effects:** pencil scratch (shot 3), pops (shots 4 and 6), one stamp (shot 5). Recorded foley from the CC0 library, never synthesised. Peaks land one frame after their picture.
- No voiceover. Titles carry the words.

## BANNED

- Anything AI-generated: art, voice, music, footage.
- A real social platform's UI, logo or name.
- Features that don't exist yet: takedown letters, "post removed", reports.
- Faked states: every "Bitcoin ✓" on screen is a real confirmed seal.
- From the defaults list: an empty dark void with small UI floating in it, glow or particles added, three cards in a row, a title over a dimmed screenshot, the logo docked in a corner, everything fading and sliding up, titles that drift after they land.

## QA

- Frame 45: the post reads at phone size, and the handle and heart count are legible.
- Frame 330: a mid-rewind stage (line art) with its stamp "03 · Line art · 6 Mar".
- Frame 600: the cursor on "Seal 6 new files", with the button legible at 26 px or more.
- Frame 760: the chips at 1.8x, all three states readable.
- Frame 960: the verdict card legible, the date at 30 px or more.
- Frame 1170: the end card holds still; the URL is inside the title-safe box.
- Throughout: nothing green except seals, the verdict and the mark.

The sample art is "Moth Queen", drawn by code in `trailer/tools/moth-art.js`. The end card's fine print says so.

> **Out of date (December 2026).** The website and the screenshots no longer use "Moth Queen": they show Georges Seurat's studies for *A Sunday on La Grande Jatte* and the finished painting (`site/art/`). This draft still uses the code-drawn art, and its "night" look is taken from it, so LOOK, OBJECTS and shots 1-4 and 8 need redoing around the real artwork before the film is finished.
