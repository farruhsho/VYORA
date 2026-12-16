# DASTOVIA variant "Blade": one cut, eight letters

**Status:** proposal, 2026-12-16, one of three DASTOVIA variants in the Monument style (D-015, D-016). No trademark or image search has been done. Start with [board.png](board.png).

## 1. Idea

Monument says: a letter is a block of stone, opened by one cut of light. Here one cut opens the whole name.

- **The long cut has a job in almost every letter.** It starts in the opening of the D, gives the first A its crossbar, crosses the exact centre of the O and ends in the opening of the last A. The first stem and the last leg stay whole, so the name begins and ends on solid stone.
- **All short cuts lean the same way: 3 up, 1 across.** The opening of the D, the lens of the O, the light strokes of A, V and A, and the ends of S and T. One light, one direction.
- **The gap between S and T is itself a cut.** Both letters end on the same slanted line.
- **Symbol, "the cut D".** A block with a waisted back and a half-circle front, opened by one straight-backed cut that leaves through the foot. It is the D of the name, unchanged.

| Logo | Content | Use |
|---|---|---|
| Main | Name + "Stories Without Limits" | Titles, key art, press |
| Wordmark | Name | From 200 px wide |
| Wordmark small | Name, drawn again without the long cut | App header, 64 to 200 px wide |
| Symbol | D | Avatar, app icon |
| Horizontal | Symbol, leaning rule, name | Partner rows, footers |
| Vertical | Symbol over name and tagline | End cards, posters |

## 2. How we got here

All sheets are in `source/sketches/`.

| Sheet | What it decided |
|---|---|
| 1, eight symbols | 03 (leaning cut) won. 08 read as an S, 05 was messy at 32 px, 02 looked like a struck-out D |
| 2, wordmarks | Three treatments: a long cut (A), one shared angle (B), letters packed tight (C). Playfair sliced as it comes (D) looked like a filter effect |
| 3 | Gaps are now measured instead of guessed. The shared angle solved the S-T join |
| 4, eight symbols | Refinement 1: size of the opening, width of the exit |
| 5, five paths for the long cut | From D to A won. A level cut looked like a strike-through. A steep one touched only S, T and O |
| 6 | The long cut takes over the bar of the first A. First drawing for small sizes |
| 7 and 10, app icons | 7 exposed a fault: the double-curved opening looked like a **leaf** (tile 8). It was redrawn with a straight back; 10 shows the result |
| 8 and 11, symbols | Refinement 2: straight back, then how round the edge may be before the front turns into a crescent moon |
| 9, the O | A leaning lens kept the O most open. A straight-backed cut made it too dark |
| 12, favicons | Six drawings at true pixels. G won |

## 3. Construction

See [source/construction-grid.png](source/construction-grid.png). Module 10u, cap height 16 modules (160u).

| Element | Geometry |
|---|---|
| D | 154 x 160u. Front: half circle, radius 80u. Cut: straight back at 3 : 1, edge an arc of radius 105u, 8u of stone left above the point |
| O | Circle, radius 83u, 3u overshoot. Lens on a 3 : 1 axis through the centre |
| V, A | The Monument V, 148u wide instead of 170u, with a thicker light stroke. A is V after a half-turn |
| S, T, I | 106, 138 and 54u wide. Heavy strokes about 40u, like the other letters |
| Long cut | Rises 1 in 11, centre line through the centre of the O. 12u wide, narrowing to 7u |
| Spacing | Set by smallest distance: D-A 12, A-S 9, S-T, T-O and O-V 11, V-I and I-A 12u |
| Name | 1021 x 160u, 6.4 : 1 |

**Joins.** No two letters touch, in either drawing. That was the lesson of the old name, where V and Y fused and it could be read as "WORA". A-S is the widest white space; S sits 9u from the A to hold it. The slanted end of T and the corner of V both rest on the shoulder of the O. V, I and A alternate between cap line and baseline.

**About the font.** Playfair Display SemiBold (OFL) was outlined first and is the model for proportion and stress. The letters were then redrawn on this grid, and none of its outlines is left. `source/dastovia.live.svg` shows it as live text above the drawn letters. Only the tagline is an outlined font: Inter, weight 560, spaced to the width of the name.

`source/geometry.mjs` holds the whole drawing. Every file is generated from it.

## 4. Small sizes

At 72 px one unit is 0.07 px, so the long cut would be 0.85 px wide: a grey smear. The name therefore has a second drawing, `wordmark-small`: hairlines about twice as thick, the D closed at the foot, wider gaps, no long cut.

| Logo | Screen, min. width | Below that |
|---|---:|---|
| Main, vertical | 280 px | Wordmark |
| Horizontal | 280 px | Wordmark small |
| Wordmark | 200 px | Wordmark small |
| Wordmark small | 64 px (72 px recommended) | Symbol |
| Symbol | 32 px high | `symbol-small`, then `favicon` at 16 px |

The small wordmark was checked at 72, 96 and 120 true pixels on dark and light, and all eight letters stay separate. D-A is the tightest spot at 72 px. The favicon is drawn on the 16 px grid: flat back on a whole pixel, cut at least 2 px wide. Print sizes have not been tested.

Clear space is half the cap height (80u). The `-dark` and `-light` files already include it (the symbol uses 40u).

## 5. Colour

Same palette as Monument. The logo is always one colour: Travertine `#F3ECDF` on Nero `#100E0C` (16.4 : 1) or the reverse. Velvet `#5A0F1C` is a second background (11.8 : 1 with Travertine). Never fill the cut with amber or any other colour: it is light, not a line.

## 6. Compared with marks we can name

From memory, without a register or image search. **This is not clearance.**

| Mark | Why ours is different | Closeness |
|---|---|---|
| Other short-drama services with a D (DramaBox, Dreame, DramaWave) | We cannot describe their current marks reliably | **Check first** |
| Dashlane, Dunlop | As we remember them, also a D with slanted or pointed cuts. Ours has one curved opening and a serif back | **Check** |
| Dior and other fashion serifs | Same contrast of thick and thin. Ours has no flat serifs and a broken silhouette | Style, not shape |
| Disney, Disney+ | Script D; an arc above the name. Our line is straight and runs through the letters | Low |
| Deezer, Dolby, Dailymotion, Discovery | No shared shape that we remember | Low |
| Sliced lettering in film titles | A known device. The cut alone is not ownable; a cut that forms the bar of the A and joins two openings is more specific | **Judge with care** |

## 7. Doubts

1. **The cut is lost below 200 px.** Phone headers show the small drawing, so the main idea lives in titles, posters, splash and film.
2. **"Sliced text" effect.** Some viewers may see a damaged word first. `geometry.mjs` also holds the name without the long cut (`wordWhole`), and it is strong enough to be the fallback.
3. **The cut I** can look like a lowercase "i" with a heavy dot, mostly under 200 px.
4. **The D** has much more black on the left than the other letters. That makes a strong initial and a slightly uneven line.
5. **Crescent and sail.** The front of the D can be seen as a crescent moon, and the opening as a sail. Neither is offensive in itself, but a crescent carries meaning in several launch markets. Ask local readers.
6. **The lens in the O** may still remind some people of a leaf or a seed.
7. **Repeated D.** In the horizontal and vertical logos the symbol repeats the first letter. The rule helps; "D / DASTOVIA" is still said twice.
8. **The word "blade"** is a working name for the team. Public texts should speak of light and the film cut, not of knives.
9. **Not tested with people.** First-sight reading by readers of Cyrillic, Arabic, Devanagari or CJK is our judgement only. There is no Cyrillic or Arabic version of the name.

Recraft, Ideogram, GPT Image, Illustrator and Figma: awaiting configuration. Everything here was constructed as vectors without them.

## 8. Files

| Folder | Content |
|---|---|
| `svg/` | 6 logos x 6 versions (`-dark`, `-light`, `-transparent-on-dark`, `-transparent-on-light`, `-mono-black`, `-mono-white`), 3 app icons, 2 Android layers, 2 favicons, `symbol-small` (2) |
| `source/` | `geometry.mjs` (the drawing), build scripts, live text, construction grid, sketches |
| `export/` | PNG previews and `favicon.ico`. PDF and store sizes follow if this variant is chosen |

No motion yet. Rebuild everything: `bash brand/directions/dastovia-blade/source/render.sh`
