# Creative direction "Many Voices"

**Status:** proposal, 2026-12-16. The name VYORA is provisional, so the letters may have to be redrawn; the symbol only depends on the initial V.
**Look first:** `board.png`, then `source/construction.png`, then `motion/intro.mp4`.

## 1. Idea

**One stroke tells the story. Three dots answer it.** Together they draw a V.

The dot is the smallest mark that many writing systems share, and it often changes how a letter is spoken:

| Script | What the dot does | Where it is in the sign |
|---|---|---|
| Devanagari | The dot above a letter marks a nasal sound ([Anusvara](https://en.wikipedia.org/wiki/Anusvara)); a dot below writes sounds taken from other languages ([Nuqta](https://en.wikipedia.org/wiki/Nuqta)). Letters hang from a headline ([Hindi script notes](https://r12a.github.io/scripts/deva/hi)) | Round dot; the headline the stroke hangs from |
| Arabic | The rhombic dot of the reed pen is also the unit that letters are measured by ([Met Museum](https://www.metmuseum.org/learn/educators/curriculum-resources/art-of-the-islamic-world/unit-two/proportional-scripts)) | Rhombic dot, which also sets the clear space |
| Chinese and Japanese | The brush dot is rarely round ([Eight Principles of Yong](https://en.wikipedia.org/wiki/Eight_Principles_of_Yong)). In katakana, U with two voicing ticks, ヴ, is used to write the sound V ([Dakuten](https://en.wikipedia.org/wiki/Dakuten_and_handakuten)) | Brush dot; the long stroke presses and widens like the right-falling stroke nà |
| Latin and Cyrillic | Dots on i, ö, ё, ї. Cyrillic vyaz ties letters into one band ([Vyaz](https://en.wikipedia.org/wiki/Vyaz_(Cyrillic_calligraphy))) | Round dot; the broad-pen contrast of the V; the tied V and Y |
| Korean | The original vowels were built from a dot and two lines ([Origin of Hangul](https://en.wikipedia.org/wiki/Origin_of_Hangul)) | The principle: a stroke and a dot make a letter |

It also fits the product twice. One film is made once and spoken in many languages: one stroke, many dots. And three dots are an ellipsis, the cliffhanger at the end of an episode. The outro uses exactly that.

No flags, no globe, and no letter copied from any one script.

## 2. Construction

Drawing: `source/construction.svg`. Code: `source/mark.mjs`, the only place where the shapes are defined.

- **The pen.** A straight nib 60 units wide, held on a 3-4-5 slope (48 across, 36 up) and never turned. So horizontals are 36 thick, verticals 48, and the stroke reaches 60 where it presses: 3 : 4 : 5. Every cut end is the nib itself.
- **Grid.** 240 x 240 units. Headline at the top edge, foot on the bottom edge.
- **Dots.** Round (r 24), rhombic (51 x 68, sides on the 3-4 slope), brush. The centres lie on a 5-12-13 slope. Every gap measures 12 to 12.5 units.
- **Letters.** Lato Bold (SIL OFL) converted to outlines, then cut with the same pen:
  - V: rising arm thinned, headline added, top and foot cut on the pen slope.
  - V and Y: tied, because the rising arm of the V runs into the headline of the Y.
  - O: outer contour kept, counter redrawn to lean 22 degrees.
  - R: the leg is the symbol's pressed stroke.
  - A: the V turned through 180 degrees, with a rhombic dot instead of a crossbar.
- No gradients, no bitmaps and no live text in any master. The only gradients are the light in the films.

### Versions

| File in `svg/` | What |
|---|---|
| `main` | The symbol as a manuscript initial, 1.5 capitals high, followed by YORA. **Use this first** |
| `secondary` | Tied wordmark with "Stories Without Limits" |
| `symbol`, `wordmark`, `monogram` | The sign; the tied name; the tied VY with one dot |
| `horizontal`, `vertical` | Symbol plus wordmark |
| `app-icon`, `favicon` | 1024 master without baked corners; a separate drawing for 16 px |

Each logo comes as `-dark` and `-light` (named after the ground they sit on), `-mono-white` and `-mono-black`, all transparent, plus `-on-night` and `-on-ivory` with the ground and clear space included.

Live-text sources: `source/lato-bold-vyora.live.svg` and `source/tagline.live.svg`. These are the uncut letters; the custom cuts exist only as outlines.

## 3. Clear space and minimum sizes

Clear space on every side:
- **Symbol, horizontal, vertical:** the height of the symbol's rhombic dot (68 of 240 units, 28% of the symbol's height).
- **Main, secondary, wordmark, monogram:** half a capital height.

| Logo | Screen, minimum width | Print (estimate, not proofed) |
|---|---:|---:|
| Main | 80 px | 20 mm |
| Wordmark | 64 px | 16 mm |
| Secondary | 200 px (below this the line is hard to read) | 45 mm |
| Monogram | 24 px | 8 mm |
| Symbol | 20 px. Below that, use `favicon.svg` | 6 mm |
| Favicon | 16 px | not for print |

The screen sizes were checked by rendering in Chrome at normal pixel density. At 16 px the three dots stay apart, but their shapes can no longer be told apart.

## 4. Palette

| Name | Hex | Use |
|---|---|---|
| Night | `#0E102B` | Main ground |
| Indigo | `#1A1E52` | App icon, raised surfaces |
| Ivory | `#F7F1E3` | The stroke and letters on dark; the light ground |
| Voice gold | `#F0B23E` | The dots on dark |
| Ink indigo | `#14173F` | The stroke and letters on light |
| Ochre | `#BA630A` | The dots on light |
| Cinnabar | `#C2462B` | Rare accent for campaigns; never the main ground |

Why gold on indigo: precious books were made this way in very different places, among them the [Blue Qur'an](https://www.metmuseum.org/toah/works-of-art/2004.88) and [Japanese sutras](https://www.metmuseum.org/art/collection/search/45336).

| Pair | Contrast (WCAG 2) |
|---|---:|
| Ivory on Night / Indigo | 16.54 / 13.80 |
| Voice gold on Night / Indigo | 9.88 / 8.24 |
| Ink indigo on Ivory / white | 15.23 / 17.16 |
| Ochre on Ivory / white | 3.82 / 4.31: shapes only, never body text |
| Voice gold on Ivory | 1.67: do not use |
| Cinnabar on Ivory / white | 4.43 / 4.99 |

Next to the current tokens, Voice gold is close to Lumen 500 and Night is bluer than Ink 950. Choosing this direction means new neutral tokens and a new contrast report. No token file was changed.

## 5. Typography

- **Logo letters:** custom, see section 2. Never type the name in a font.
- **English tagline:** Lato Bold, as outlines, in capitals spaced to the width of the name.
- **Headings and interface:** Inter, as in `docs/design/BRAND.md`. Not Lato: our Lato files have no Cyrillic letters and lack the Turkish İ, ğ and ş, so they cannot serve an international brand. Translated taglines in Latin or Cyrillic are therefore set in Inter SemiBold.
- **Arabic, Devanagari, Chinese, Japanese, Korean:** proper native fonts, right to left where needed. Noto Naskh Arabic is in `brand/fonts/`; the others still have to be added.

## 6. Motion: voices first, then the pen

The dots light up, the pen writes, the dots land with a small press. Nothing spins or bounces. The stroke is written by the same nib, so every frame is a correct drawing. Silent.

| File in `motion/` | Length | What happens |
|---|---:|---|
| `logo.html`, `logo.mp4` | 2.5 s | Three dots wait as an ellipsis, change into their final shapes and climb into place as the stroke is written |
| `intro.html`, `intro.mp4` | 4 s | A dark field of dots in five shapes gathers into three; the sign is written, then the name |
| `outro.html`, `outro.mp4` | 3 s | The name is withdrawn, the dots become an ellipsis and fall out of the frame, towards the next episode |

With reduced motion, show the last frame of the logo or intro and nothing else. For a loader, use the ellipsis beat from the outro.

## 7. Misuse

Do not:
- turn the pen: no rotating, slanting, stretching or mirroring, **also not in right-to-left layouts**;
- change the order, number, shape or spacing of the dots, or give them different colours;
- use one dot to stand for one language or country, or fill dots with flags;
- join YORA to a continuous headline, or set other words in imitation "Indian", "Arabic" or "Chinese" lettering;
- use Voice gold on Ivory or white;
- add outlines, shadows, bevels or glow to the static logo;
- put the symbol directly before YORA except as the `main` file does;
- place the logo on busy video without a dark scrim.

## 8. How it differs from known V-marks

From general knowledge of these marks, not from a register search: **UNVERIFIED**.

| Mark | Difference |
|---|---|
| Vimeo, Viki, Viu | Rounded or bold lettering; none is a hung pen stroke with separate dots |
| YouTube, Netflix, TikTok, ReelShort | No play triangle, no ribbon, no note shape, no red on black |
| Verizon, Vrbo | Not a tick, and not built from parallel stripes |
| Vodafone | Not a quotation mark in a disc |
| Visa, Venmo, Vevo | Not a plain letter V or a typed word |
| VYORA direction "The Vertical Cut" | Not a triangle and not split by a seam |

One web search for a V made of a stroke and three dots found only stock and template galleries and no matching brand. That is not clearance. Only a formal trademark and design search can say whether the mark may be used. `docs/design/NAMING.md` also records a live streaming site with the same name, VYORA.

## 9. What I am unsure about

1. **Legibility of the first letter.** In `main` the V is half stroke, half dots. Someone who does not know the name could read "TYORA" or "LYORA". Test it with at least 20 people. If it fails, `horizontal` becomes the main logo.
2. **Tone.** The pen cuts can feel historical, even like a fantasy title. That suits drama and prestige, less so a fast, youthful feed. The direction needs photoreal key art beside it to stay modern.
3. **Cultural reading.** No native calligrapher or reader of Arabic, Hindi, Chinese, Japanese or Korean has reviewed the sign. It should be checked for accidental letters and unwanted meanings before anyone adopts it.
4. **The brush dot** can be read as a flame, a drop or a seed.
5. **Dark wallpapers.** The indigo app icon has a quiet edge there; the ivory and gold carry it.
6. **Light mode.** Ochre is duller than gold, so the light version is the weaker of the two.
7. **The tagline changes font with the language** (section 5). A display font that covers every launch script would be better; it has to be chosen and approved first.
8. **Not tested:** embroidery, engraving, print proofs, real phones.

Recraft, Ideogram, GPT Image, Illustrator and Figma: awaiting configuration. Everything here is hand-built vector geometry.

## 10. Rebuild

From the repository root:

```bash
node brand/directions/many-voices/source/build.mjs          # svg/
node brand/directions/many-voices/source/construction.mjs   # source/construction.svg
node brand/directions/many-voices/source/motion-build.mjs   # motion/*.html
node brand/tools/motion.mjs brand/directions/many-voices/motion/intro.html --mp4 brand/directions/many-voices/motion/intro.mp4 --crf 17 --max-mb 1.5
node brand/tools/board.mjs brand/directions/many-voices/source/board.json --out brand/directions/many-voices/board.png
```

`export/` (PDF, PNG, ICO, and web, Android and iOS icons) comes from `brand/tools/export.mjs` and `brand/tools/icons.mjs`. The 36 sketches that led here are in `sketches/`, with four contact sheets.
