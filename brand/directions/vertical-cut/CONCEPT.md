# Creative direction: The Vertical Cut

Evolves the existing direction in `docs/design/BRAND.md` §4. Palette and tokens are unchanged; the mark is new. Start with [board.png](board.png), then [motion/intro.mp4](motion/intro.mp4).

## Idea

Two 9:16 frames stand side by side: this shot and the next. The first is cut in half on its diagonal. Of the second, only the cut remains. Together they are a V, and the outline still points down, to where the story continues in a vertical feed.

The frame is neutral. The cut is the only light, Lumen amber.

**What was wrong with the old symbol.** The notch and the centre seam draw a **Y** in the empty space, so it did not read as V. No 9:16 frame was visible in it. Its silhouette, an inverted triangle with a notch, is close to the Vue.js logo.

## How it was chosen

Twelve first ideas, then four more rounds, all in `source/sketches/` (SVG plus a PNG sheet per round).

| Round | Result |
|---|---|
| 1 | 12 ideas. Kept two: a thick frame with a thin cut, and one frame opened by a wedge of light |
| 2 | The wedge marks read as M or N and were dropped |
| 3 | The frame and cut moved onto a strict grid of two 9 × 16 frames |
| 4, first refinement | Blade and gap set so that corners land on whole numbers; colour tested |
| 5, second refinement | A check against real logos showed the same arrangement as Vuetify (see "Known marks"). The seam was turned from diagonal to **upright**. This is the final symbol |

The wordmark took three rounds and the monogram one, in the same folder.

## Construction

Full sheet: `source/construction-grid.svg`. One slope is allowed everywhere: the diagonal of a 9:16 frame (9 across, 16 down).

| Element | Geometry |
|---|---|
| Symbol | 18 × 16 u. Half frame: (0,0) (9,0) (9,16). Cut: (15.75,0) (18,0) (10.125,14) (10.125,10). Seven corners in total |
| Cut and seam | The cut is 2.25 u wide, a quarter of a frame. The seam is 1.125 u, an eighth |
| Small symbol, 16 to 24 px | Upright edge on a pixel line, seam 1.5 px, heavier cut |
| Monogram | 27 × 16 u, three frames: shot, cut, next shot. V and A, the first and last letters, share one cut |
| Wordmark | Cap height 100. Heavy arm 31, hairline 10, seam 6, stem 26, round overshoot 1.6. 604 × 103 |
| Main logo | 606 × 103. The symbol, at cap height, is the V |

**Letters.** They start from Playfair Display SemiBold (SIL OFL 1.1), outlined. O and R keep its curves; their hairlines are thickened and the serifs and tail are cut off. V, Y and A are redrawn on the 9:16 slope with an upright seam. A has no crossbar: it is the V turned half a turn. The line "Stories Without Limits" is Inter 500.

## Versions

| File in `svg/` | Use |
|---|---|
| `main-*` | Default. Title cards, splash, web header, press |
| `secondary-*` | With the line. End cards, campaigns |
| `symbol-*`, `symbol-small-*` | Avatar, watermark, loading. Small version from 16 to 24 px |
| `wordmark-*` | Where the symbol is already nearby, and in legal or credit lines |
| `monogram-*` | Corner bug, seal, merchandise |
| `horizontal-*`, `vertical-*` | Partner rows; posters and tall formats |
| `app-icon.svg`, `app-icon-amber.svg` | Store, iOS and web master; amber alternative |
| `app-icon-android-*.svg` | Adaptive and themed layers, inside the Android safe circle |
| `favicon.svg` | Drawn for 16 px |

Each logo comes as `dark` and `light` (for dark and light backgrounds), `mono-white` and `mono-black`. **All of them have a transparent background**, so there is no separate transparent file. Only the app-icon tiles and the favicon carry a background.

`export/` holds PDF (checked: vector, no bitmaps), PNG at 512 and 2048 px, ICO, and all web, Android and iOS icon sizes.

## Clear space and minimum sizes

Clear space is a quarter of the height (4 u) around the symbol and monogram, and half the cap height around everything with letters.

| Version | Screen, minimum width | Print |
|---|---|---|
| Main, wordmark | 96 px | 24 mm |
| Secondary | 220 px (below that, use main) | 45 mm |
| Horizontal | 140 px | 35 mm |
| Vertical | 96 px | 24 mm |
| Symbol | 24 px; 16 px with `symbol-small` or `favicon` | 6 mm |
| Monogram | 32 px | 8 mm |

Screen sizes were checked by rendering. Print sizes are calculated, not proofed.

## Palette

| Colour | Hex | Role in the logo | Contrast |
|---|---|---|---|
| Ink 950 | `#0A0C10` | Background; frame and letters on light | 17.95:1 against Ink 50 |
| Ink 50 | `#F4F5F8` | Frame and letters on dark | 17.95:1 on Ink 950 |
| Lumen 500 | `#F59E1F` | The cut, on dark | 9.13:1 on Ink 950 |
| Lumen 700 | `#AD6505` | The cut, on light | 4.15:1 on Ink 50, 4.53:1 on white |

Never put a Lumen 500 cut on a light background: it reaches only 1.97:1 and the V falls apart. On amber, use `mono-black`. Supporting neutrals and status colours stay as in `tokens.json`. There are no gradients.

## Typography

As in BRAND.md §6: Noto Serif Display for titles, Inter for interface and reading, JetBrains Mono for data. The wordmark is a drawing, never a font setting. Noto Serif Display is not on this machine, so nothing here shows it beside the logo yet.

## Motion principle

**One gesture.** A frame is cut, the waste half slides off, and the cut swings over the shared edge like a clapperboard and lands as the second arm of the V. The swing lifts slowly and lands hard. The camera only pulls straight back or pushes straight in.

| Film | Length | What happens |
|---|---|---|
| `logo.mp4` | 2.5 s | Frame, cut, swing, name |
| `intro.mp4` | 4.0 s | The viewer's own screen is the first frame. It is cut corner to corner, the camera pulls back, the name and line appear |
| `outro.mp4` | 3.0 s | The reverse: the frame closes, fills the screen and goes dark for the next episode |

All are 1080 × 1920 at 30 fps, under 0.2 MB, and end or rest on the exact logo geometry. There is no sound. The intro and outro each contain one bright full screen, with no flashing. For reduced motion, show the still logo.

## Misuse

- Don't close the seam, make it diagonal again, or extend the cut to the foot of the V.
- Don't colour the frame amber and the cut white, or colour single letters.
- Don't add a crossbar to the A, retype the name, or set the line in another face.
- Don't stretch, rotate, outline, shade or add a glow. Any slope other than 9:16 breaks the mark.
- Don't use the symbol as a play, check or download control.
- Don't place the logo on busy video without the media scrim.
- Don't put the main logo beside the symbol: the V would appear twice. Use `horizontal`.

## Known marks

This is a designer's comparison, not a clearance. **Nobody can say this mark is unique until a trademark search is done.**

| Mark | Its shape | Difference here | Basis |
|---|---|---|---|
| Vuetify | Triangle, *diagonal* channel, thick bar running to the point | Seam is upright; thin cut stops short of the point; open counter; weight on the left | Geometry of the [simple-icons file](https://github.com/simple-icons/simple-icons/blob/develop/icons/vuetify.svg) |
| Vue.js | Two nested symmetrical chevrons | Asymmetrical, two separate parts | [simple-icons file](https://github.com/simple-icons/simple-icons/blob/develop/icons/vuedotjs.svg) |
| Valorant | Two heavy blocks with upright outer edges and flat feet | Pointed foot, upright *inner* edge, thin cut | [simple-icons file](https://github.com/simple-icons/simple-icons/blob/develop/icons/valorant.svg) |
| Vimeo, Viki, Viu | Rounded or script letters | Straight edges only | Model knowledge, UNVERIFIED |
| Avid | Row of solid triangles and bars; same industry | Two parts forming one letter | Model knowledge, UNVERIFIED |

**Vuetify is the nearest relative found.** It is web-developer software, not entertainment, but the search should include it.

## What I am unsure about

1. **Trademark.** Inverted-triangle V marks are common. A search of device marks for triangles and stylised letters is needed, as well as the name search in NAMING.md.
2. **The A without a crossbar** can look like Cyrillic Л or Greek Λ. Several launch languages use Cyrillic, so test the name with those readers before adoption.
3. **The monogram** may be read as N, or as the initials "VA".
4. **The light version** is less luminous, because Lumen 700 is a brown-amber. That is the price of legible contrast.
5. **`horizontal` shows the V twice**, once as symbol and once as letter. The main logo is the better choice almost everywhere.
6. **Sharp points** may need slight blunting for embroidery, engraving and very small print.
7. **No Arabic, Devanagari or CJK version** of the name exists yet.
8. **No audience test** was run. Every judgement here is mine, from rendered sheets.
9. The name VYORA itself is provisional. The symbol depends on the letter V and would not survive a new initial.

Recraft, Ideogram, GPT Image, Illustrator and Figma: awaiting configuration. Nothing here was made with them.

## Rebuild

From the repository root, in Git Bash:

```bash
bash brand/directions/vertical-cut/source/export.sh
bash brand/directions/vertical-cut/source/motion.sh
node brand/tools/board.mjs brand/directions/vertical-cut/source/board.json --out brand/directions/vertical-cut/board.png
```

All measurements live in `source/build.mjs` and `source/wordmark.mjs`. Live text: `source/live-text.svg` and `source/outlines/*.live.svg`.

**If this direction is chosen**, update BRAND.md §4, §9.3 and §10, and replace `docs/design/logo/`. Neither was touched.
