# Endless Thread

**Creative direction for VYORA, v1, 2026-12-16.** The name is provisional. The symbol, icon and motion depend on an initial V, so a new name with another initial needs a new symbol.

![Board](board.png)

## Idea

One unbroken line comes in from above, draws a V, turns over the top and runs on down, out of the picture. The V is this episode. The line that leaves is the next one.

- **It moves the way the product moves.** In at the top, out at the bottom, like a vertical feed.
- **It is built from the format.** Both arms of the V are diagonals of a 9:16 frame. Every other diagonal in the identity is parallel to them.
- **The red line already has a meaning.** German, French, Swedish and Russian all use "red thread" for what holds a story together, and in China and Japan a red thread ties lovers together. Both fit serial romance. This is general knowledge: have native speakers confirm it for each launch market before using it in copy.

## Which logo to use

| File (`svg/`) | What it is | Use |
|---|---|---|
| `main-*` | The V of the word is the thread, at the weight of the letters | Default |
| `secondary-*` | The line turns into a timeline under the word, with the tagline | End cards, campaigns, press |
| `symbol-*` | The mark alone | Avatar, watermark, loading |
| `symbol-small-*` | The same mark with a wider slit | 16 to 32 px |
| `wordmark-*` | Five plain letters, no thread | Where the name must read at once |
| `monogram-*` | The V in a 9:16 frame, the line passes through | Stickers, episode stamps, social |
| `horizontal-*`, `vertical-*` | Symbol and wordmark | Headers; splash and posters |
| `app-icon*`, `favicon*` | Tiles: the line has no end inside them | Stores, browsers |
| `pattern-feed` | The line as an endless feed, repeats vertically | Backgrounds, packaging |

Each logo has six versions: `dark` and `light` (painted ground with clear space), `transparent-dark` and `transparent-light` (for dark and light grounds), `mono-black` and `mono-white`.

## Construction

![Symbol](export/construction.png)

Unit u = 1/16 of the V's height.

| Part | Value |
|---|---|
| Slope | 9 across for 16 down (29.4 degrees from vertical), everywhere |
| Line | 3.2 u, one thickness from end to end |
| Step from the V's arm to the running line | 5.2 u across, which leaves a slit of 1.33 u |
| Lower turn | Radius 2 u on the centre line |
| Upper turn | Exact half circle, radius 2.27 u |
| Height | V : whole mark = 3 : 4 |
| Ends | Cut horizontally, as if by the edge of a frame |
| Colour change | On the axis of the slit, carried up through the turn |

The symbol is two paths made only of straight lines and circular arcs.

![Wordmark](export/construction-word.png)

**Wordmark.** Starts from Inter, weight 560 (SIL Open Font License), converted to outlines. V, Y and A are re-cut on the 9:16 slope, and A is the V turned over. The right arm of the Y runs on to the baseline. The O is opened to a circle. The R keeps Inter's stem and proportions and gets a half-circle bowl. `source/wordmark.live.svg` is the live-text starting point.

**One colour.** In the main and secondary logos the slit is cut right through the turn. Without a colour change the closed version read as "yYORA". The symbol stays unbroken.

## Clear space and minimum size

Clear space is one step (5.2 u) around the symbol and half the cap height around logos with a word.

| Version | Screen, width | Print, width |
|---|---:|---:|
| Main | 96 px | 22 mm |
| Horizontal | 120 px | 26 mm |
| Secondary (tagline legible) | 240 px | 45 mm |
| Wordmark | 64 px | 15 mm |
| Symbol | 32 px | 8 mm |
| Symbol, small version | 16 px | 5 mm |

Screen sizes keep the slit at 1.25 px or more. Print sizes are calculated, not test-printed.

## Colour

| Name | Hex | Role |
|---|---|---|
| Night | `#0F0A0D` | Main dark ground, ink on light |
| Velvet | `#3D0A1A` | App icon, outro, campaign ground |
| Silk | `#F7EFE4` | The V and the letters on dark, light ground |
| Thread | `#FF5A3C` | The running line on dark |
| Thread Deep | `#DB421F` | The running line on light |
| Smoke | `#B7A6A2` | Secondary text on dark |
| Umber | `#6B5A57` | Secondary text on light |

| Pair | Contrast | Good for |
|---|---:|---|
| Silk on Night / on Velvet | 17.22 / 14.66 | Text |
| Thread on Night / on Velvet | 6.34 / 5.39 | Text, marks |
| Night on Thread | 6.34 | Button labels |
| Smoke on Night / on Velvet | 8.41 / 7.15 | Text |
| Umber on Silk | 5.71 | Text |
| Thread Deep on Silk / on white | 3.83 / 4.36 | Marks and text of 24 px or more only |
| Thread on Silk | 2.72 | Nothing: use Thread Deep |
| Velvet on Night | 1.18 | Decoration only |

Calculated with the WCAG 2 formula. Red stays a line on a dark ground and never becomes the ground of the app, which keeps it away from the red-and-black look BRAND.md tells us to avoid.

## Typography

- **Interface and tagline:** Inter (500 for the tagline, 400 to 700 in the product), as BRAND.md already sets.
- **Titles:** Noto Serif Display, as BRAND.md sets. It is not in `brand/fonts/`, so this pairing has not been tested here.
- **Other scripts:** the wordmark stays in Latin letters. Localised text uses the Noto families in BRAND.md 6.3.

## Motion

**The line is always travelling. The frame decides what we see of it.** The line never fades in, grows or bounces. It arrives, and the edges of the frame cut it to shape. Letters rise along the same 9:16 slope.

| Film (`motion/`) | Length | What happens |
|---|---:|---|
| `logo.mp4`, `logo-alpha.webm` | 2.5 s | The line falls in, draws the V and leaves. The frame cuts it to shape while YORA rises |
| `intro.mp4` | 4 s | One line sews through a feed of 9:16 frames, and each lights up as it is reached. The last V is cut out as the symbol |
| `outro.mp4` | 3 s | The line fills a timeline under the name, turns down and leaves towards the next episode |

All are 1080 x 1920 at 30 fps, silent, under 0.3 MB. With reduced motion on, show the finished logo. In the product the same line can serve as the progress bar and the loading indicator: that is a proposal, not built.

## Misuse

- Do not turn, mirror or stretch the mark. Mirrored, the line leaves in the wrong direction. Right-to-left layouts keep it as it is.
- Do not swap the two colours, colour the V red or use a gradient.
- Do not close the slit, round the cut ends or change the line's thickness.
- Do not shorten the running line to the V's base, or lengthen it, except where it leaves through the edge of a tile or film frame.
- Do not set the mark in place of a Y. It is a V.
- Do not use Thread on light grounds, or place the two-colour mark on red, orange or a busy picture. Use one colour there.

## Compared with other V marks

From memory, without opening the companies' current files. Compare them side by side before any decision.

| Mark | What it does | How this differs |
|---|---|---|
| Vue.js | Two solid V shapes nested, two colours | One line, not two shapes; the second part leaves below |
| Valvoline | Folded V, one red and one blue arm | Both arms share a colour; the red part is a third stroke |
| Vimeo, Vine | Handwritten, curly v | Straight lines, circular arcs, even thickness |
| Vy (Norwegian rail) | The letters V and y | Closest in reading: our one-colour symbol can suggest "Vy" |
| Viki, Viu | Word-led logos | Symbol-led; no shared shape that I know of |

**Nothing here is cleared.** No trademark register was searched. Only a formal search in the target countries and classes can say whether the mark can be registered or used. See also `docs/design/NAMING.md` on the existing vyora.tv.

## What I am unsure about

1. **V or y.** In one colour the symbol can read as a "y" or "Vy". The colours, the short tail and the word beside it help. Test it with people who do not know the name.
2. **Red and error states.** Thread is close to the product's danger red (`#F2445F`). If this direction wins, use Silk for primary buttons, keep Thread for progress and the line, and recheck the token contrast report.
3. **A change of palette.** The product tokens use amber (Lumen). This direction replaces it. The mark should also work in Ink and Lumen, but that was not drawn.
4. **Crowded colour.** Red and orange are common among video apps. The Velvet tile is meant to stand apart, but it was checked only against invented icons.
5. **Wide wordmark.** At 6 : 1 it gets small in narrow headers. Use the symbol there.
6. **Founder's bar of "cinematic and photoreal".** These films are flat graphics on purpose. They still have to be tested over real footage.

## Files and rebuild

`source/geometry.mjs` holds every shape; change a number there and all versions follow.

```bash
node brand/directions/endless-thread/source/build.mjs               # svg/
node brand/directions/endless-thread/source/build-construction.mjs  # construction drawings
node brand/directions/endless-thread/source/build-motion.mjs        # geometry inside motion/*.html
node brand/tools/board.mjs brand/directions/endless-thread/source/board.json --out brand/directions/endless-thread/board.png
```

Exports are in `export/pdf`, `export/png` and `export/favicon.ico`. The full set of store icon sizes was not made: run `brand/tools/icons.mjs` if this direction is chosen. Sketches from all rounds are in `source/sketches/`: 12 first ideas, then five rounds of development. Recraft, Ideogram, GPT Image, Illustrator and Figma: awaiting configuration. Nothing here was made with them.
