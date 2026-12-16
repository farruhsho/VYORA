# DASTOVIA "Lens": stone, then light

**Status:** proposal, 2026-12-16. A variant of the Monument direction the founder chose (D-015), with the new name (D-016). No trademark or image search has been done. No motion yet. Start with [board.png](board.png).

## 1. Idea

In the Monument direction every letter is a block of stone opened by one cut. Here the cut itself becomes the thing people remember: **a lens of light in the proportion of a phone screen, 9:16.**

- **The D is two stones with light between them.** The cut runs from the cap line to the baseline and parts the block. This D is the symbol, and it is also the first letter of the name: one drawing, not two.
- **The O holds the same kind of lens, closed.** It is the O of the original Monument logo, unchanged.
- **The epic opens with an initial.** *Dastan* means epic tale, and old books open a tale with one large letter. In the horizontal logo the symbol is that letter, so the D never appears twice.

| Logo | Content | Use |
|---|---|---|
| `main` | Name + tagline | Titles, key art, press |
| `wordmark` | Name | 160 px and wider |
| `wordmark-small` | The name, redrawn | App header, 72 to 160 px |
| `symbol` | D | Avatar, watermark |
| `horizontal` | Symbol as the initial + tagline | Banners, partner rows, end cards |
| `horizontal-tagline` | Name, rule, tagline in three lines | Plain wide version, where the large initial is too much |
| `vertical` | Symbol over name and tagline | 9:16 end cards, posters |

## 2. How it was found

All sheets are in `source/sketches/`.

| Sheet | What it decided |
|---|---|
| `sheet-1-symbols` | Twelve symbol ideas. Closed lens (03), split block (02), tilted lens (05) and blade bowl (10) went on. Dropped: a sliver inside the lens (12), which is a cat's eye, and a lens wider than the letter (08), which is no longer a D |
| `sheet-2-symbol-refine` | Eight refinements. "Two stones" (t3, t4) won: it is calm, symmetrical, and the light is clearly passing through |
| `sheet-3-wordmarks` | Three treatments: Broad (7.4 : 1), Tall (6.1 : 1), Cut-through (6.3 : 1). Broad is too small on a phone |
| `sheet-3b-openings` | With both D and O split, the O starts to read as "( )". Final: D open, O closed |
| `sheet-4-symbol-final` | Weight, waist and opening of the D; drawings for 16 px |
| `sheet-5-app-icons` | Filling the tile with the D, or showing only the lens, turns into an eye under a round mask. The D stands free |
| `sheet-6-horizontal` | Five ways to put a D beside a name that starts with D. The initial (h3) won |

## 3. Construction

See [source/construction-grid.png](source/construction-grid.png). Module 10u, cap height 16 modules (160u).

| Element | Geometry |
|---|---|
| Light in the D | 90 x 160u: 9 x 16 modules, exactly 9:16. Two arcs of radius 100u, set by a 60-80-100 triangle. Openings 10u |
| D | 176u wide. Back waisted by 10u, front a half circle of radius 80u. At mid-height the stem is 34u and the bowl 42u |
| O | Circle of radius 83u. Lens 79.8 x 141.9u, the overlap of two more circles of the same radius |
| V and A | 144u wide, narrower than the 170u of Monument. The A is the V after a half-turn, plus one chisel stroke |
| S | 100u wide, its own half-turn: two cuts, one from each side |
| T and I | 114u and 60u, waisted stems of 37u. The arms of the T end in the same blades as the S |
| Whole name | 1030u, 6.44 : 1 |

**Eight letters.** The letters are narrower than in Monument, except the two that carry light. The round D and O are the slow beats; S, T and I are the quick ones.

**Joins.** The A tucks its foot under the D. The blades of S and T face each other across a narrow gap. The V leans into the shoulder of the O. V, I and A are spaced as one group, because (apart from the bar of the A) that group is the same figure upside down.

**No letters fuse.** The smallest distance between neighbours is 9u in the main drawing and 14.8u in the small one. `source/check.mjs` measures every pair, and the build stops below 8u.

**About the font.** As in Monument, the letters are drawn on the grid, not converted from a font. Playfair Display SemiBold (OFL) was the model for stress and weight. `source/dastovia.live.svg` shows it as live text above the drawn letters. The tagline is outlined Inter (OFL), weight 560; its live text is in the same file.

## 4. Small sizes

Checked as true pixels on dark and light: [source/small-sizes.png](source/small-sizes.png), enlarged in [source/small-sizes-enlarged.png](source/small-sizes-enlarged.png).

| Logo | Screen, min. width | Below that |
|---|---:|---|
| Main, vertical | 260 px | Wordmark |
| Horizontal (initial) | 280 px | Wordmark |
| Horizontal, plain | 300 px | Wordmark |
| Wordmark | 160 px | Wordmark-small |
| Wordmark-small | 72 px | Symbol |
| Symbol | 32 px | `symbol-small` |
| `symbol-small`, `favicon` | 16 px | nothing |

- **At 72 px** the capitals are 12 px high. `wordmark-small` is a separate drawing: closed lenses, blunt beaks, much heavier thin strokes and wider gaps. In the main drawing the thin strokes of V and A fade to grey at this size.
- **At 16 px** the favicon has a 3 px stem, a 5 x 9 px lens and a 4 px bowl, with a straight back. The flat edges sit on whole pixels.
- **Print sizes** have not been proofed.

**Clear space:** 80u on all sides (half the cap height), 60u for `wordmark-small`. The `-dark` and `-light` files include it.

## 5. Colour

The palette is Monument's. The logo is always one colour, and **colour belongs to the light behind it.** On Lamp amber (`#F59E1F`) a Nero D (`#100E0C`) shows an amber lens without a second ink: contrast 8.98.

The master app icon is Travertine on Nero. `app-icon-lamp`, `-light` and `-velvet` are alternatives. The Lamp icon is the one most worth testing against the master: it shows the idea best and stands out on both wallpapers.

## 6. Misuse

Do not:
- crop the D or fill a round shape with it: it becomes an eye
- show the lens alone, or put anything inside it (iris, play triangle, star, picture)
- close or widen the openings of the large D, or open the O
- use `wordmark-small` large, or the main wordmark under 160 px
- place the symbol directly before the full name: it reads "D DASTOVIA"
- type the name in a font, outline it, bevel it, or add glow or shadow

## 7. Compared with marks we can name

From memory, without a register or image search. **This is not clearance.** Only a professional search can say whether the mark is free.

| Mark | Why ours is different | Closeness |
|---|---|---|
| Daihatsu | Also a D with an inner cut, as far as we remember slanted and one piece. Ours is upright, in two pieces, with a lens | **Check first** |
| Opera | A red O with an upright oval counter. Our O has a pointed lens, and the symbol is a D | **Check the O** |
| Dolby | Two facing D shapes. Ours is one D, and its counter is the subject | Check |
| CBS | A lens shape inside a circle, lying down, with a pupil. Ours stands upright, has no pupil and sits in a D | Check |
| Dior, Vogue and other fashion serifs | Same family of contrast. Ours has no flat hairline serifs | Style, not shape |
| Disney, Discovery, Dailymotion, Deezer, DAZN | Other letterforms or no D at all | Low |
| Netflix, TikTok, YouTube, ReelShort | No shared letter or shape | Low |

D is a common initial, so many smaller companies use one. The search should cover D marks in film, streaming, software and telecoms.

## 8. What we are unsure about

1. **First reading of the split D.** Next to seven letters it reads as a D. Alone and large, some people may see "I)" or two objects. Nobody outside the team has been asked. Test it with about 10 people, including readers of Cyrillic, Arabic and Chinese.
2. **The large initial** may be read as "D, Astovia", most likely by people who do not know drop caps. `horizontal-tagline` is the safe fallback.
3. **The eye.** The straight back keeps the symbol a letter, but the lens is still an almond shape. It needs a cultural check in the launch markets.
4. **Two lenses, not one.** The light in the D is open and 90u wide; the lens in the O is closed and 80u wide. Both are exactly 9:16, but a careful eye will see the difference.
5. **Idea versus familiarity.** At 16 to 32 px the openings close, so small users see a D with a lens, not two stones.
6. **The end of the name is airier.** V-I-A has open triangles that D-A-S-T does not have. We balanced them by eye.
7. **Thin strokes** of V and A need a heavier cut for embroidery, engraving and poor print.
8. **Missing:** motion, PDF and PNG exports, and the name in Cyrillic, Arabic or other scripts.

Recraft, Ideogram, GPT Image, Illustrator and Figma (named in the brief): awaiting configuration. All artwork was constructed as vectors, without them.

## 9. Files

| Folder | Content |
|---|---|
| `svg/` | 7 logos x 6 versions: `-dark` and `-light` (background and clear space included), `-transparent-on-dark`, `-transparent-on-light`, `-mono-black`, `-mono-white`. Plus app icons, Android layers, favicons and `symbol-small` |
| `source/` | `geometry.mjs` (the drawing), build scripts, `dastovia.live.svg`, `construction-grid.svg`, size tests, all sketches |

Rebuild everything: `bash brand/directions/dastovia-lens/source/render.sh`
