# Direction "Monument": stone, then cut

**Status:** proposal, 2026-12-16. The name VYORA is provisional. Nothing here has been through a trademark search. Start with [board.png](board.png).

## 1. Idea

Stone carvers make a letter with one groove, the V-cut. The block stays and light does the drawing. This direction treats the name that way: **every letter is a solid block opened by one cut of light.** Four things follow:

- **Symbol, "the cut".** A V made of two mirrored arcs and a single off-centre cut. The left stays heavy, the right becomes a thin stroke of light.
- **The O is the screen.** Its counter (the inner space) is a pointed lens with a width-to-height ratio of exactly 9:16, the shape of a vertical episode. The intro film enters and leaves through it.
- **First and last letter are the same letter.** The A is the V after a half-turn, plus one chisel stroke. The end of one story is the opening of the next.
- **Joined like architecture.** V and Y meet on the cap line and form an arch. R and A meet on the baseline and form its reflection.

| Logo | Content | Use |
|---|---|---|
| Main | Name + "Stories Without Limits" | Titles, key art, press |
| Wordmark | Name only | App header, small spaces |
| Secondary, "the seal" | Solid 9:16 lens with the V cut in | Stamp, watermark, merchandise |
| Symbol | V | Avatar, app icon, favicon |
| Monogram | V, lens, A | End card, title-page signature |
| Horizontal | Seal, rule, name | Partner rows, footers |
| Horizontal with tagline | Name, rule, tagline in three lines | Wide banners, letterheads |
| Vertical | Seal over name and tagline | 9:16 end cards, posters |

## 2. How we got here

| Sheet in `source/sketches/` | What it decided |
|---|---|
| `contact-sheet-1-ideas.png` | Twelve ideas. 10 (blade) won: the only one that was sharp, simple, clearly a V and still typographic. 04 (lens) moved into the O |
| `contact-sheet-2-refine.png` | Eight blades. The thin right stroke (e) had the most drama. Splitting it in two (b) came too close to the existing "Vertical Cut" symbol |
| `contact-sheet-3-refine.png` | Wider cut, rounder shoulders, and a separate drawing for 16 px |
| `contact-sheet-4-monogram.png` | Monogram. Dropped the four-point star (m7), which looks like today's generic "AI sparkle" |
| `contact-sheet-5-seal.png` | Seal. Dropped the disc (x8), too close to other circled Vs |

Also dropped: filling the cut with amber. It turned the V into a wedge and lost the letter.

## 3. Construction

See [source/construction-grid.png](source/construction-grid.png). Module 10u, cap height 16 modules (160u).

| Element | Geometry |
|---|---|
| V | 170 x 160u. One arc, mirrored. Tip 6u, ends ("beaks") 2.5u high, so no point is infinitely thin |
| O | Circle, radius 83u, 3u overshoot. Counter: the overlap of two more circles of the same radius, shifted 43.1u left and right. Lens 79.8 x 141.9u |
| A | V turned 180 degrees + curved bar |
| Y, R | 164u and 166u wide. Waisted stems, about 39u. The R's leg is a second blade |
| Spacing | V/Y and R/A overlap by 22u. Y/O -17u, O/R +18u. Total 793u |
| Monogram | V + its half-turn, shifted 85u. 255 x 160u |
| Seal | Lens 180 x 320u, V at 85% |
| Vertical | The seal stands on the axis of the O, lens over lens. That is 18u left of the middle of the name |

`source/geometry.mjs` holds the whole drawing. Every file and film is generated from it, so the versions cannot drift apart.

**About the font.** The five letters are drawn on this grid, not converted from a font. Playfair Display SemiBold (OFL) was the model for stress and weight; `source/vyora.live.svg` shows it as live text above the drawn letters. Only the tagline is an outlined font: Inter, weight 560, justified to the name.

## 4. Clear space and minimum size

**Clear space:** half the cap height on all sides (80u), about the width of the lens in the O. For the seal, use a quarter of its height, which is also 80u. The `-dark` and `-light` files already include it.

| Logo | Screen, min. width | Print, min. width | Below that |
|---|---:|---:|---|
| Main, vertical | 260 px | 60 mm | Wordmark |
| Horizontal with tagline | 280 px | 70 mm | Horizontal |
| Horizontal | 160 px | 35 mm | Wordmark |
| Wordmark | 96 px | 25 mm | Symbol |
| Monogram | 40 px | 10 mm | Symbol |
| Seal | 27 px (48 px high) | 8 mm | Symbol |
| Symbol | 32 px | 8 mm | `symbol-small.svg`, down to 16 px |

Screen sizes were checked at true pixels on dark and light. Print sizes are estimates from the thinnest stroke and have not been proofed.

## 5. Colour

The logo is always one colour. Colour belongs to the background.

| Name | Hex | Role | Contrast |
|---|---|---|---|
| Nero | `#100E0C` | Main background, ink on light | 16.40 with Travertine |
| Travertine | `#F3ECDF` | The logo on dark, paper | 16.40 with Nero |
| Velvet | `#5A0F1C` | Second background: campaigns, premieres | 11.76 with Travertine |
| Lamp | `#F59E1F` | Interface accent (= Lumen 500 in the tokens). Never in the logo | 8.98 on Nero, 6.44 on Velvet. 1.83 on Travertine: never as text there |
| Basalt | `#26211D` | Raised surfaces | 13.57 with Travertine |
| Ash | `#A79E90` | Secondary text on dark | 7.28 on Nero, 6.02 on Basalt. 2.25 on Travertine: not as text |

Contrast is WCAG 2.x; normal text needs 4.5. Velvet and Nero do not separate from each other (1.39), so never put one on the other. The interface can keep its current Ink and Lumen tokens; this palette sits on top.

## 6. Typography

- **The name** is always the drawing, never typed.
- **Everything next to it** is Inter: tagline in capitals, weight 560. It covers Cyrillic for the CIS launch; other scripts follow BRAND.md section 6.3.
- **Headlines and series titles** stay with Noto Serif Display, as in BRAND.md. That font is not on this machine, so the pairing has not been seen yet.
- Do not set headlines in the logo's letters. Only five letters exist.

## 7. Motion

**Principle: stone, then cut.** Letters arrive as solid blocks, then light opens them. Fast in, slow to settle, no bounce, glow or blur.

| Film | Length | Story |
|---|---:|---|
| `motion/logo.mp4` | 2.5 s | A block is driven down, cut open into the V and takes its place; the other letters follow |
| `motion/intro.mp4` | 4 s | We start inside the lens of the O, pull back until the name stands there, and leave through the same lens into the film |
| `motion/outro.mp4` | 3 s | V falls, its half-turn rises, they lock into the monogram, hold, and part like a curtain for the next episode |

All are 1080 x 1920, 30 fps, silent. The `.webm` files have a transparent background. With reduced motion on, show the still main logo.

## 8. App icon and favicon

The V hangs from the top edge and fills the tile, so it uses the whole icon. `app-icon.svg` (Nero) is the master; the light and Velvet versions are alternatives. Android has its own foreground and monochrome layers: the V starts above the visible window, so a parallax shift does not show its top edge. The favicon has no hairline. The icons were previewed with round and rounded masks, not on real devices.

## 9. Misuse

Do not:
- type the name in a font, or rebuild it with Playfair
- separate V from Y or R from A, or tighten the other gaps
- fill the cut or the lens with colour, a picture or a gradient
- outline, bevel, gild, emboss in 3D, or add shadow or glow
- stretch it, slant it, or turn the symbol upside down (that is the A)
- place the seal directly before the name without the rule: it reads as "0VYORA"
- place it on a busy frame without a scrim, or use the symbol as a play button

## 10. Compared with marks we can name

From memory, without a register or image search. **This is not clearance.**

| Mark | Why ours is different | Closeness |
|---|---|---|
| V&A museum (Bodoni V, &, A) | Also a thick-and-thin serif V and A. Theirs has an ampersand and upright serif letters; our monogram has no "&" and its thin strokes enclose a lens | **Check first** |
| Tesla (T) | Also concave arcs running to a point. Theirs is symmetrical with a separate cap bar; ours has one off-centre cut, open at the top | **Check** |
| Vertu (V) | A luxury V, as far as we remember nested and symmetrical | **Check** |
| Valentino (V in an oval ring) | Fine V touching an outlined ring. Our seal is a solid pointed lens | Check the seal |
| Vogue and other fashion serifs | Same family of contrast; ours has no flat serifs, and joined pairs | Style, not shape |
| Vimeo, Viki, Viu, Vine | Rounded or script letters in bright colours | Low |
| Vivaldi, Verizon, Valorant | Rounded V; check mark; two angular blades | Low. The Velvet icon is nearest to Vivaldi's white V on red |
| ReelShort, Netflix, TikTok, YouTube | No shared letter or shape | Low |

## 11. What we are unsure about

1. **Reading "VY".** The join makes the V and the left arm of the Y share a bar. Some people may first read "W" or "VV". Test it with about 10 people who do not know the name, including readers of Cyrillic and Arabic. If it fails, raise `GAP.VY` in `source/geometry.mjs` to about +8 and the two letters separate.
2. **The monogram alone** can read as "N" or as Cyrillic "И". Use it only where the full name is near.
3. **The lens** may remind some viewers of an eye, a leaf or something less welcome. Get a cultural check for the launch markets, especially of the seal.
4. **Tone.** It is prestigious and slightly theatrical. It may feel older or more expensive than a free-to-start app wants.
5. **Thin strokes** survive on screen at 96 px, but embroidery, engraving and low-resolution print need a heavier cut. Only the symbol has one (`symbol-small.svg`).
6. **Velvet** is dark wine, but BRAND.md asks to stay away from red with black. It is optional.
7. **The name.** Another site already trades as VYORA in our category (NAMING.md). If the name changes, the V, O, R, A and the lens idea can be reused, but this wordmark cannot.
8. **Other scripts.** There is no Cyrillic, Arabic or other version of the name.

Recraft, Ideogram, GPT Image, Illustrator and Figma (named in the brief): awaiting configuration. All artwork here was constructed as vectors, without them.

## 12. Files

| Folder | Content |
|---|---|
| `svg/` | 8 logos x 6 versions: `-dark` and `-light` (background and clear space included), `-transparent-on-dark`, `-transparent-on-light`, `-mono-black`, `-mono-white`. Plus app icons, Android layers, favicons, `symbol-small` |
| `source/` | `geometry.mjs` (the drawing), build scripts, live-text SVGs, construction grid, all sketches |
| `export/` | `pdf/` (vector), `png/`, `ico/` |
| `motion/` | HTML sources, MP4, transparent WebM, contact sheets |

Rebuild everything: `bash brand/directions/monument-serif/source/render.sh`
