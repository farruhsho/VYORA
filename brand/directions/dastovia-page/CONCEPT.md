# DASTOVIA, variant "Page": the open door

**Status:** proposal, 2026-12-16. Style: "Monument: stone, then cut", chosen by the founder. Nothing here has been through a trademark search. Start with [board.png](board.png).

## 1. Idea

A dastan is an epic told night after night. Each night somebody opens a door, a curtain or a page, and the story goes on.

**The D is that moment.** It is a block of stone with one cut. The cut starts at a point under the top edge, widens downwards and leaves the letter through the floor. The heavy part on the left is the cloth or the page drawn aside. The thin part on the right is the stroke of light. No book is drawn.

| Detail | Meaning |
|---|---|
| The opening of the D measures exactly 9:16 | The story comes through an upright screen |
| The counter of the O is also exactly 9:16 (kept from the approved logo) | In the D the door is ajar, in the O it is fully open |
| V, I, A: a half-turn around the middle of the I carries the V onto the A | The end of one night is the start of the next. "Via" is also the Latin word for "road" |

## 2. How we got here

| Sheet in `source/sketches/` | What it decided |
|---|---|
| `contact-sheet-1-ideas` | Ten ways to open a D. 09 (heavy page, thin light) was closest to the approved V. 05 (leaves) was an obvious book; 06 (arch) stopped being a D |
| `contact-sheet-2-refine` | The cut that leaves through the floor (e) won: it looks like light, and it survives 16 px |
| `contact-sheet-3-wordmarks` | Four treatments. Joined letters (W2) turned VIA into "VTA". A tall first letter (W3) read as "D ASTOVIA". Separate blocks (W1) won |
| `contact-sheet-4-d-in-context` | The first D was too heavy next to A and S. Version d, with the cloth drawn aside, fixed that |
| `contact-sheet-5-spacing` | Even spacing (S2). Joining V, I and A failed again (S4) |
| `contact-sheet-6-icon` | The icon's D stands on the lower edge. The opening alone (i5) is only a leaf |
| `contact-sheet-7-lockups` | A square tile replaced a 9:16 slab, which looked like a blank card |

The sketch scripts import the current geometry. Sheets 3 to 5 show earlier drawings, so running those scripts again gives slightly different pictures.

## 3. Construction

See [source/construction-grid.png](source/construction-grid.png). Module 10u, cap height 16 modules (160u). `source/geometry.mjs` holds the whole drawing, and every file is built from it.

| Element | Geometry |
|---|---|
| D | 161 x 160u. Bowl: two equal circles, radius 80u, 26u apart. Opening: 84 x 149.3u (9:16). Its left edge is one arc, radius 275.9u, upright on the baseline |
| O | Unchanged from Monument: radius 83u, lens 79.8 x 141.9u, 3u overshoot |
| V, A | 150u wide (170u in VYORA, narrowed because eight letters are long). The A is the V after a half-turn, plus a chisel bar. The bar stays: without it, Cyrillic readers see "Л" |
| S | 112u box, 108u of ink. Flat top and foot like the other blocks, two blade cuts |
| T | 134u. The arms end in vertical beaks, so it is a stone lintel and not two swept arcs |
| I | 68u. The waisted block |
| Whole name | 1109 x 166u, ratio 6.7 to 1 |

**Spacing.** No two letters touch. Nearest distances: D-A 22u, A-S 13u, S-T 23u, T-O 11u, O-V 24u, V-I 8u, I-A 8u. V-I and I-A meet only at their thin tips, above or below a large open space.

**About the font.** Playfair Display SemiBold (OFL) was the model for stress, weight and widths. The letters were then redrawn on the grid; no outline of the font is left. `source/dastovia.live.svg` shows the live text, our outlines over it, and the result. The tagline is Inter, weight 560, converted to outlines.

## 4. Small sizes

There are two drawings of the name. At 72 px on a 1x screen the V and I of the regular one start to merge. The small cut has thicker light strokes, blunter tips and wider gaps (at least 14u between letters). Proof: [source/small-sizes-72px.png](source/small-sizes-72px.png), with rows for 1x, 2x and 3x screens.

| Logo | Screen, min. width | Print, min. width | Below that |
|---|---:|---:|---|
| Main, vertical | 280 px | 65 mm | Wordmark |
| Horizontal with tagline | 360 px | 90 mm | Wordmark |
| Horizontal | 180 px | 45 mm | Small wordmark |
| Wordmark | 140 px | 35 mm | Small wordmark |
| `wordmark-small` | 72 px | 20 mm | Symbol |
| Symbol | 40 px | 8 mm | `symbol-small` |
| `symbol-small` | 16 px | 5 mm | Nothing smaller |

Wordmarks and symbols were checked at real pixels. The other screen sizes follow from them, and the print sizes are estimates.

- **Favicon:** a separate drawing on a 16 px grid. The floor opening is two whole pixels wide.
- **App icon:** the D stands on the lower edge of the tile, so the light leaves the icon. Previewed under a rounded and a round mask, not on devices.
- **Android and round avatars:** use the centred D from `app-icon-android-foreground.svg`. A circle cuts the feet off the standing version.

## 5. Use

- **Clear space:** half the cap height (80u). The `-dark` and `-light` files include it.
- **Colour:** the logo is always one colour. The palette is Monument's: Nero `#100E0C`, Travertine `#F3ECDF`, Velvet `#5A0F1C`. Lamp `#F59E1F` stays in the interface, never in the logo.
- **Do not:** close the floor of the D; fill the opening with colour or a picture; use the opening as a shape of its own; join letters; type the name in Playfair; put the bare D directly before the name (use the tile); add glow, bevel or gradient.

## 6. Compared with marks we can name

From memory, without a register or image search. **This is not clearance. Only a professional search can say whether the mark is free.**

| Mark | Why ours is different | Closeness |
|---|---|---|
| DramaBox and other drama apps with a D | Same category, same initial. We cannot describe their current icons reliably | **Check first** |
| DiDi (ride hailing) | As we remember it, a rounded D-like shape with a gap, in orange. Ours is a serif D with a pointed opening at the floor | **Check** |
| DoorDash | Shares the "door" idea and a D-like dash. Theirs is a horizontal, streamlined stroke | Check |
| Dior, Vogue and other fashion serifs | Same family of contrast. Ours has no flat hairline serifs, and the D is cut open | Style, not shape |
| Disney | Script D with a loop | Low |
| Dolby | Two facing D shapes inside blocks | Low |
| Tesla (T) | Our T has vertical beaks and a waisted stem, and is only ever used inside the name | Low |

## 7. Doubts

1. **The D is open.** At a glance a few people may see "P" or "n". In the name it reads as D; alone it needs a test. Ask about 10 people who do not know the name, including readers of Cyrillic, Arabic and Chinese.
2. **The opening looks like a leaf or a sail** once you notice it. That is harmless in the letter, but it may suggest nature or wellness.
3. **The story has to be told once.** People will see a beautiful D first, and a door or page only after a hint. The intro film can do that.
4. **Dark and light are not equal.** On light backgrounds the opening is bright, as the idea says. On dark it is the dark part, and the letter is the light.
5. **Length.** The name is 6.7 times as wide as it is tall. In narrow headers the tile or symbol will often do the work.
6. **V and I** are still the weakest pair, because the V's right stroke is thin and the I is heavy.
7. **Tone.** Like Monument, it is prestigious and slightly theatrical. It may feel expensive for a free-to-start app.
8. **Other scripts.** There is no Дастовия or Arabic version yet. The Cyrillic Д would need its own doorway.

Not made yet: motion, PDF and PNG exports. Recraft, Ideogram, GPT Image, Illustrator and Figma (named in the brief): awaiting configuration.

## 8. Files

| Path | Content |
|---|---|
| `svg/` | `main`, `wordmark`, `wordmark-small`, `symbol`, `horizontal`, `horizontal-tagline`, `vertical`. Each in `-dark`, `-light`, `-transparent-on-dark`, `-transparent-on-light`, `-mono-black`, `-mono-white`. Also app icons, Android layers, favicons and `symbol-small` |
| `source/` | `geometry.mjs` (the drawing), build scripts, live text, construction grid, size proof, sketches |
| `source/check.mjs` | Tests the claims above: 9:16, half-turn, letter distances, plain paths, one ink |

Rebuild from the repository root in Git Bash: `bash brand/directions/dastovia-page/source/render.sh`
