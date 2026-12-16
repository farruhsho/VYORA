# Brand tooling

Small command-line tools for building the VYORA identity as real vectors. Run everything from the repository root, in Git Bash. Each Node tool starts one headless system Chrome and closes it. Put scratch files in a `tmp/` folder: it is gitignored.

| Tool | Does |
|---|---|
| `fonts.py` | OFL font library in `brand/fonts/`, with licences |
| `outline.py` | Text + font to SVG outlines, one path per glyph, plus the live-text source |
| `pathops.mjs` | Cut, join and expand paths (curves stay curves) |
| `export.mjs` | Master SVG to vector PDF, transparent PNG, ICO |
| `icons.mjs` | Symbol to favicon and all web, Android and iOS icon sizes |
| `motion.mjs` | HTML/SVG animation to MP4, WebM with alpha, contact sheet, still |
| `board.mjs` | Presentation board, and contact sheets of sketches |

Recraft, Ideogram, GPT Image, Illustrator and Figma (named in the brief): awaiting configuration. Nothing here imitates them.

## Set up

Already done on this machine. On a fresh clone:

```bash
python -m uv venv brand/tools/.venv
python -m uv pip install -p brand/tools/.venv/Scripts/python.exe -r brand/tools/requirements.txt
```

The environment on this machine was made offline with `uv venv --offline --system-site-packages` and reads fontTools 4.60.0 from the system Python.

Also needed: `npm install` at the root (playwright-core, sharp), Google Chrome, FFmpeg on PATH, and the Flutter SDK. `pathops.mjs` uses the Skia build in Flutter's web SDK (`flutter precache --web`); `CANVASKIT_DIR` overrides the location.

```bash
PY=brand/tools/.venv/Scripts/python.exe     # used below
```

## 1. Fonts and outlines

```bash
$PY brand/tools/fonts.py list
```

These fonts were copied from packages already on this machine; `fonts.json` records source, version and checksum. The set is limited: **Playfair Display is SemiBold only, Geist is Regular only, Inter is version 3.019, and Noto Serif Display (the display face in BRAND.md) is missing.**

More families from the official google/fonts repository need the founder's approval first, because that is a download. `plan` shows file names and sizes and downloads nothing:

```bash
$PY brand/tools/fonts.py plan notoserifdisplay cormorant cinzel bodonimoda
# only after approval, naming who approved and when:
# $PY brand/tools/fonts.py fetch notoserifdisplay --approved "founder, 2026-12-.."
```

Outline a word:

```bash
$PY brand/tools/outline.py --font inter/Inter.ttf --axes wght=800 --text VYORA --cap 100 --track 4 --kern "VY:-6,RA:-3" --out brand/tools/tmp/wordmark.svg
```

| Output | Use |
|---|---|
| `wordmark.svg` | `<path id="g0-V">`, `g1-Y`, ... Baseline at y = 0, cap line at y = -100 |
| `wordmark.json` | The same glyphs as data (`d`, `x`, `advance`, `bounds`) for build scripts |
| `wordmark.live.svg` | Live-text source. Opens correctly in Chrome; a vector editor needs the font installed |

- Kerning built into the font is not applied. Space the letters yourself with `--kern` and `--track` (SVG units).
- `--glyphs name,name` addresses glyphs by name: alternates, ligatures, joined Arabic forms.
- Arabic, Devanagari and similar words are refused: they need shaping, and would come out broken.

## 2. Cut, join, expand

An operand is path data, `file.svg` (all its paths) or `file.svg#id`. Keep masters free of `transform` attributes.

```bash
node brand/tools/pathops.mjs subtract "brand/tools/tmp/wordmark.svg#g0-V" "M49.5 -120H56.5V20H49.5Z" --out brand/tools/tmp/v-cut.svg
node brand/tools/pathops.mjs union "brand/tools/tmp/wordmark.svg#g0-V" "brand/tools/tmp/wordmark.svg#g1-Y" --out brand/tools/tmp/vy.svg
node brand/tools/pathops.mjs stroke "M10 10L50 90L90 10" --width 14 --cap butt --join miter --out brand/tools/tmp/monoline.svg
node brand/tools/pathops.mjs bounds brand/tools/tmp/v-cut.svg
```

Also: `intersect`, `xor`, `simplify`, `transform A --matrix a,b,c,d,e,f`. For a whole logo, write a build script, so that every version shares one construction:

```js
// brand/directions/<slug>/source/build.mjs
import fs from 'node:fs'
import { pathops } from '../../../tools/pathops.mjs'
const P = await pathops()
const [V, Y] = JSON.parse(fs.readFileSync('brand/tools/tmp/wordmark.json', 'utf8')).glyphs
const v = P.subtract(V.d, 'M49.5 -120H56.5V20H49.5Z')
```

For an exact ring, subtract one circle from another: four curves each. `stroke` on a curve gives a close approximation with more points.

## 3. Export

```bash
node brand/tools/export.mjs docs/design/logo/vyora-symbol.svg docs/design/logo/vyora-wordmark.svg --out brand/tools/tmp/export --png 64,256,1024
node brand/tools/export.mjs docs/design/logo/app-icon.svg --out brand/tools/tmp/export --png 16,512 --ico --no-pdf
node brand/tools/icons.mjs --symbol docs/design/logo/vyora-symbol.svg --master docs/design/logo/app-icon.svg --bg "#0A0C10" --out brand/tools/tmp/icons
```

- `--png` is the longest side. PNGs are transparent unless you pass `--bg "#0A0C10"`. `--ico` needs a square master.
- The export stops if a master contains a bitmap or live text, and if the PDF holds any bitmap.
- `icons.mjs` writes `web/`, `android/res/` (legacy, round, adaptive, themed, Play Store) and `ios/AppIcon.appiconset/` (Flutter's file names, no alpha). It sizes the symbol to the Android safe circle and exits with an error if `--scale` or `--shift` pushes it outside.
- Pass `--favicon favicon.svg` with a version drawn for 16 px. Without it the symbol is only shrunk onto a tile.

## 4. Motion

Copy `templates/motion.html`. The page sets `window.duration` and defines `window.renderFrame(seconds)`, which alone decides what is visible at that moment: no CSS animation, timers or randomness. Mark backgrounds `data-bg`: they are hidden in the transparent WebM. Keep SVG paths inline in the page.

```bash
node brand/tools/motion.mjs brand/tools/templates/motion.html --sheet brand/tools/tmp/logo-sheet.png
node brand/tools/motion.mjs brand/tools/templates/motion.html --mp4 brand/tools/tmp/logo.mp4 --webm brand/tools/tmp/logo.webm --size 1080x1920 --fps 30 --max-mb 1.5
node brand/tools/motion.mjs brand/tools/templates/motion.html --still brand/tools/tmp/still.png --at 0.6 --alpha
```

Look at the sheet (12 moments) before rendering the film. The tool draws one frame twice and stops if the two differ. If an MP4 is larger than `--max-mb`, raise `--crf` (default 18). Films have no sound.

## 5. Board and contact sheet

```bash
node brand/tools/board.mjs --sheet docs/design/logo/vyora-symbol.svg docs/design/logo/app-icon.svg brand/tools/tmp/v-cut.svg --out brand/tools/tmp/sheet.png
cat > brand/tools/tmp/board.json <<'JSON'
{ "title": "The Vertical Cut", "note": "A play triangle that points down, split by the editor's cut.",
  "symbol": { "dark": "../../../docs/design/logo/vyora-symbol.svg" },
  "main": { "dark": "../../../docs/design/logo/vyora-wordmark.svg", "light": "../../../docs/design/logo/vyora-wordmark-light.svg" },
  "appIcon": "../../../docs/design/logo/app-icon.svg",
  "lockups": [{ "label": "Symbol", "src": "../../../docs/design/logo/vyora-symbol.svg", "on": "dark" }],
  "palette": [{ "name": "Lumen 500", "hex": "#F59E1F" }, { "name": "Ink 950", "hex": "#0A0C10" }] }
JSON
node brand/tools/board.mjs brand/tools/tmp/board.json --out brand/tools/tmp/board.png
```

Paths in the JSON are relative to that file. `node brand/tools/board.mjs --help` lists every key; `on` takes `dark`, `light` or a hex colour. One-colour panels are made by filling the `mono` logo (or the dark one) with black and white, so a mark that overlaps shapes in two colours needs its own `mono` version with real cut-outs. Small sizes are shown at true pixels: view the board at 100%.

The phones show invented apps. They are a legibility check, not a screenshot.
