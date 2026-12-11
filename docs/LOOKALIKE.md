# When a copy was saved again

A proof covers exact bytes. A picture that went through a social network, a chat app or a screenshot was resized and recompressed on the way: not one byte is the same, its fingerprint is different, and it matches no proof. That is how nearly every stolen copy arrives.

So Ask Carmen also *looks*. When you drop in a picture that has no proof, together with a folder of sealed work, Carmen compares it with every sealed picture there and tells you which one it was made from:

- **the same picture, saved again** (resized, recompressed, another format, recoloured);
- **a part of it** (a cropped copy), with a frame showing where the part sits in your sealed picture;
- **your picture inside it** (a screenshot, a framed or collaged copy), with a frame showing where;
- any of these **mirrored**.

Then it shows the two side by side, with the date your sealed file is proven to have existed by.

<p align="center">
  <img src="screens/ask-carmen-lookalike.png" alt="Ask Carmen: a cropped repost with no proof of its own, next to the sealed picture it was made from, with a frame around the part that was copied" width="620">
</p>

## What it is, and what it isn't

**It is a pointer, not a proof.** Carmen says "these two look like the same picture: compare them yourself". The evidence is still your sealed file, its date, and the earlier stages before it. A likeness score has no legal weight of its own, and it says nothing about who made either picture.

Everything happens on your device. No picture is uploaded, and nothing is searched on the internet: Carmen only compares the files you dropped in. To find where copies of your work are posted, you still need a reverse image search. This is for the step after that: showing that the copy you found is your sealed picture.

## How to use it

1. Open [Ask Carmen](https://opencloverprint.github.io/cloverprint/verify/).
2. Drop in your sealed folder (the work's folder, with its `cloverprint/` folder inside) **and** the copy you found, together.
3. The copy gets a purple box if it looks like one of your sealed pictures.

If you turned on "keep a copy of every sealed version" ([AUTOSEAL.md](AUTOSEAL.md)), earlier versions you have since painted over are compared too.

Likeness is shown as a percentage. From 85% Carmen says the pictures look alike. Between 75% and 85% it adds that it could also be a variant or a redrawing. Below 75% it says nothing.

Up to 20 pictures without a proof are compared with up to 400 sealed ones per drop.

## How it works

Each picture is reduced to a small grey copy, about 128 × 128 pixels. To compare two, one is slid over the other at several sizes, coarse first, looking for the place where the greys rise and fall together.

That alone is easy to fool: any dark figure on pale paper resembles any other. So at the best place, the soft overall shape is taken away from both pictures, and the edges and texture that are left must agree as well, patch by patch across the whole overlap, so that one strong line two pictures happen to share (the edge of a frame) can't carry the score. The likeness is the lowest of these agreements.

It is plain arithmetic in [lib/lookalike.js](../lib/lookalike.js), with no model, no training data and no network. Comparing two pictures takes a few thousandths of a second.

## What we measured

In December 2026 we ran it in Chrome on two sets. Every picture was changed in about twenty ways with ImageMagick: JPEG at quality 40 and 12, half size, a 200-pixel thumbnail, WebP and PNG, cropped to 85% and to 55%, bottom cut off, one corner, mirrored, darker, more vivid, grey, sepia, blurred, a caption bar and watermark added, placed in a white frame, and placed in a phone-shaped screenshot. Each changed copy was compared with every original.

**51 museum photographs of paintings, drawings and prints** (Art Institute of Chicago, open access):

| | |
|---|---|
| Copies found (75% or more) | 760 of 762 |
| Copies at 85% or more | 751 of 762 |
| Different pictures, compared 39,324 times | highest likeness 63%; none reached 75% |

The two copies it missed were darkened versions of pictures that were very dark already.

**32 pictures drawn by a script**: line art, comic pages, flat-colour illustrations, pixel art, pages of text, and soft gradients:

| | Copies found |
|---|---|
| Line art, comic pages, flat colour, pixel art | 440 of 440, all at 85% or more |
| Pages of text | 86 of 120: whole pages yes, crops and framed copies mostly no |
| Soft gradients | none: too plain to compare, and Carmen says so |
| Different pictures, compared 22,912 times | highest likeness 65% (two text pages with the same layout); none reached 75% |

This is one run on pictures we chose, not a guarantee. The pictures and the script that made the changes are not in the repository yet. What is in the repository: `test/lookalike.test.js` checks the same things on eight small pictures, on every test run.

## What it can't do

- **Rotation and stretching.** A copy turned on its side, tilted or squashed is not found.
- **Redrawing, tracing, style copies, AI imitations.** It finds copies of the picture, not work inspired by it.
- **Heavy edits.** Large parts painted over, strong filters, or crops smaller than about a quarter of the picture.
- **Plain pictures.** A blank page, a soft gradient, or anything under 48 pixels on a side has nothing to compare.
- **Crops of text pages.** Lines of text look alike everywhere.
- **Photographs of a screen or a print** taken at an angle.
- **Anything but pictures.** Audio, video, 3D, writing and code are not compared.
- **The command line.** `cloverprint verify` can't open images; it points you to Ask Carmen.

Two different pictures can also score high if they really do look alike: two renders of the same scene, two frames of one animation, two photographs taken a second apart. That is why Carmen shows both and asks you to look.
