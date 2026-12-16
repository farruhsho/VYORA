# Open Aperture

**One sentence:** a lens opens, and a V of light comes through in the 9:16 proportion of a phone screen.

Board: `board.png`. Construction: `source/construction.svg` (and `.png`). Status: creative direction for the founder's choice, not an approved logo.

## 1. Idea

Every film starts the same way: the room is dark, something opens, light comes through. The mark is that moment.

- **The O is the lens.** It is the third of five letters, the exact centre of the name. The light comes from the middle of VYORA.
- **The V is what opens in it.** The opening is 9 wide for every 16 high. Scaled up, it runs from the bottom centre of a phone screen to its two top corners. The logo and the format share one angle.
- **Two rays follow on one side.** They are a quarter and an eighth of the opening: light falling away, one episode after another. They also keep the mark from being a plain V in a circle.
- **The letters are a gobo**, the metal stencil lighting crews slide into a lamp to throw a name on a wall. Each letter has one bridge cut, so the metal would hold together.

It is a title sequence, not a camera icon: there are no iris blades, no camera body and no play triangle.

## 2. How it was found

Seven rounds, 84 sketches: `source/sketches/round-1.png` to `round-7.png`, with the scripts that draw them.

| Dropped | Why |
|---|---|
| V with a striped right arm (rounds 2 to 4) | Looked like an airline in colour. A gallery check later showed VulcanForms uses a V with a striped arm |
| Fans of light (21 to 28) | Read as a shuttlecock, a medal or the Shell shell |
| Symmetric slits in a disc (81, 83, 86) | Read as a lotus or a cannabis leaf |
| Solid amber disc (round 6) | Too close to Viu's yellow circle. The lens became dark and the light became tungsten |

## 3. Construction

| Part | Geometry |
|---|---|
| Lens | Disc, radius R. Focus F on the vertical axis, 0.2 R above the lowest point |
| Angular module | m = 3.927°, one eighth of the opening |
| Opening (V) | 8m = 31.42° = 2 × atan(4.5 / 16), from F to the rim |
| Rays | 8m to 10m and 13m to 14m from upright. They start 0.28 R from F, so the lens stays one connected piece |
| Letters | Inter, weight 560, outlined. Cap height 100, bridges 5.6 |
| Cuts | V, O and A on one slope, 18.5°: V and A are the same shape turned half round. Y and the leg of R lean the same way |
| O | Redrawn as a true ring: radius 51.2, stroke 16.6 |
| Spacing | 24, 29, 40, 27. Chosen by eye, then fixed so the centre of the O is the centre of the word |
| Main lockup | F stands on the baseline and the opening ends at the cap line. Gap between symbol and name: 44 |
| Vertical lockup | Lens 2.2 times as large, on the axis of the O |
| Monogram VY | The V's right stroke stops one bridge before the Y |

`source/build.mjs` draws all 43 masters from this one construction. Change it there, never in an SVG.

## 4. Versions

| File in `svg/` | Use |
|---|---|
| `logo-main-*`, `logo-main-small-*` | Default. `small` has one ray and no bridges, for 90 to 150 px |
| `logo-secondary-*` | Title card: the lens is the O. Large sizes only, where the name is already known |
| `symbol-*`, `symbol-small-*` | Alone. `small` has one ray and wider openings, for 17 to 32 px |
| `wordmark-*`, `wordmark-small-*` | Name alone. `small` has no bridges |
| `horizontal-*` | With the brand line |
| `vertical-*` | Splash, end card, poster foot |
| `monogram-*` | Slates, labels, stamps |
| `app-icon`, `app-icon-dark`, `favicon` | Full-bleed masters and a 16 px drawing |

Endings: `dark` is for dark backgrounds, `light` for light ones, `white` and `black` are one colour with real holes. No logo file has a background, so every SVG and PNG is transparent.

**Never show the lens twice:** beside the symbol, the name uses the plain O.

## 5. Clear space and minimum size

Clear space on every side: half the cap height. For the symbol alone: a quarter of its diameter.

| | Screen | Below that |
|---|---|---|
| Main logo | 150 px wide | `logo-main-small`, down to 90 px |
| Horizontal with brand line | 420 px wide | Main logo |
| Secondary | 160 px wide | Main logo |
| Wordmark with bridges | cap height 20 px | `wordmark-small`, down to 64 px wide |
| Symbol | 33 px | `symbol-small` to 17 px, `favicon` at 16 px |

Print sizes are estimates until a proof is made: main logo 25 mm, symbol 8 mm.

## 6. Colour: lamp temperatures

Tungsten, Daylight, Candle and Moonlight are the calculated sRGB colours of a black-body lamp (`source/temperature.mjs`), not picked by eye.

| Name | Hex | Role |
|---|---|---|
| Blackout | `#0A0C10` | Ground, and the lens on light (token ink.950) |
| Lens steel | `#2F3542` | The lens on dark (token ink.700) |
| **Tungsten 3200 K** | `#FFBF7A` | The light. The brand colour |
| Daylight 5600 K | `#FFEFE5` | Name on dark, warm paper |
| Candle 1900 K | `#FF8700` | Secondary: one strong accent |
| Moonlight 9000 K | `#D6DFFF` | Secondary: night, quiet information |
| Filament brown | `#8A5218` | Tungsten-coloured text on light. Chosen for contrast |

| Pair (WCAG 2.x) | Ratio |
|---|---|
| Daylight on Blackout | 17.46 |
| Tungsten on Blackout, and Blackout on Tungsten | 12.10 |
| Tungsten on Lens steel | 7.60 |
| Candle on Blackout | 8.12 |
| Moonlight on Blackout | 14.78 |
| Filament brown on Daylight / on white | 5.67 / 6.36 |
| Lens steel on Blackout | 1.59: a tone, never text |
| Tungsten on Daylight / on white | 1.44 / 1.62: never text |

**The rule: the lens is dark, the light is warm.** One exception: in the secondary logo on dark, the lens is solid tungsten so that it still reads as an O.

**Proposal for film branding:** the light in the opening may take a film's own colour (rose, moonlight, candle) on that film's material. Same lens, different lamp.

**Token changes if this direction wins:** `accent.default` moves from `#F59E1F` to `#FFBF7A`, and the lumen ramp, coin and premium roles need rebuilding and retesting. Nothing was changed in `packages/design-tokens`.

## 7. Typography

- **Name and brand line:** Inter 560 and 500 (SIL OFL 1.1), outlined. Live text: `source/live-text.svg`.
- **Headings:** Inter 600, sentence case. Wide-spaced capitals only for the brand line and title cards.
- **Text and UI:** Inter, as in BRAND.md. It covers Latin, Cyrillic and Greek.
- **Arabic, Devanagari and CJK:** not designed yet. The name stays in Latin letters until a native type designer draws the other versions.

## 8. Motion

**The lamp warms, the lens opens, the light sets the name.** The light behaves like a filament: it rises from 1000 K to 3200 K, and cools on the way out. Both halves of each letter slide into place along the cut, from the O outwards.

| File in `motion/` | Length | What happens |
|---|---|---|
| `logo.mp4`, `logo-alpha.webm` | 2.5 s | A point of light, a slit, the opening, two rays, the name |
| `intro.mp4` | 4 s | The opening fills the phone from the bottom centre to both top corners. The camera pulls back, and it was the logo |
| `outro.mp4` | 3 s | Rays shut, the lens closes to a slit, a point, dark |

1080x1920, 30 fps, each MP4 under 1.5 MB, no sound. Glow, dust and grain belong to motion only: the logo itself is flat. With reduced motion, show the finished logo and fade it in over 100 ms.

## 9. Do not

1. Mirror or rotate the lens, or move the rays to the left.
2. Add rays, blades, a ring or a camera around it.
3. Change the angle of the opening.
4. Use a solid yellow or amber disc as the symbol. That is close to Viu.
5. Put the symbol on a full-screen sunburst, or use it in red and white. Radiating rays can recall the Rising Sun flag, which is offensive to many people in Korea and China.
6. Put tungsten on white as text.
7. Close the bridges above 20 px cap height, or retype the name in Inter.
8. Add glow, gradient or shadow to the still logo.
9. Use the symbol as a play button.

## 10. Distance from known marks

A short look, not a search. **No trademark register was checked, so nobody can call this mark unique or free to use. That needs a formal trademark search.**

| Mark | Difference |
|---|---|
| Vertiv (seen in a gallery) | **Nearest found.** Also a V cut from a black disc. Theirs is two bands with a closed top and is symmetric. Ours is one solid wedge, open at the rim, with two rays |
| Vezzgroup (seen) | A white letter V with strokes, breaking out of a blue disc |
| Viu (seen) | A yellow ring with a chevron, beside "viu". Ours is a dark disc with no ring and no chevron |
| VulcanForms (seen) | A V with stripes and no disc. The reason to stay away from the striped version |
| Vimeo, Vevo, Viki, YouTube, Netflix, TikTok, ReelShort (from memory, unverified) | Script or wordmark V, play button, N ribbon, note, reel forms. We share none of these shapes |
| Pac-Man, Aperture Science from *Portal* (from memory, unverified) | A disc with a wedge, and an iris with blades. Ours opens upwards, has rays and has no blades |

Sources looked at on 2026-12-16: logotyp.us (Viu), logofav.com (Vertiv), logosandtypes.com (letter V).

## 11. What I am unsure about

- **Food.** Without its disc, the lit wedge can look like a slice or a cone. On very dark screens the steel lens is faint (1.59:1), so the one-colour version or the app icon is safer there.
- **Pie chart.** A disc with a wedge can suggest data. The rays and the off-centre focus help, but test it with viewers.
- **The secondary logo** can be read as "VY RA" or "VYVRA" by someone new to the name. Not for first contact.
- **Direction.** The rays open to the right. An Arabic reader may feel this as backwards. Ask native readers before mirroring anything.
- **Inter is everywhere.** The cuts, the ring and the spacing carry the character. Without the bridges, the small wordmark is close to plain Inter.
- **The tungsten tile** stands out in our mock-up, but the neighbouring apps there are invented.
- **The V is lit space, not a drawn letter.** Beside the name it is clear. Alone, some people will see a beam first.
- **Tools.** Recraft, Ideogram, GPT Image, Illustrator and Figma are awaiting configuration. Everything here is constructed vector geometry.

## 12. Rebuild

From the repository root:

```bash
D=brand/directions/open-aperture
node $D/source/build.mjs          # svg/
node $D/source/construction.mjs   # source/construction.svg
node $D/source/live-text.mjs      # source/live-text.svg
node $D/source/motion.mjs         # motion/*.html
node brand/tools/motion.mjs $D/motion/intro.html --mp4 $D/motion/intro.mp4 --max-mb 1.5
node brand/tools/board.mjs $D/board.json --out $D/board.png
```
