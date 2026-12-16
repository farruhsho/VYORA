"""Text + OFL font -> SVG outlines, one editable <path> per glyph.

  outline.py --font inter/Inter.ttf --axes wght=800 --text VYORA --cap 100 --out wordmark.svg

Writes next to each other:
  wordmark.svg        one <path id="g0-V">, <path id="g1-Y"> ... on a shared baseline
  wordmark.json       the same glyphs as data: path, advance, x, bounds (for build scripts)
  wordmark.live.svg   the live-text source (real <text>, same font, axes and spacing)
"""
import argparse, html, json, os, pathlib, re, subprocess, sys
from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont

for stream in (sys.stdout, sys.stderr):
    stream.reconfigure(encoding="utf-8")
TOOLS = pathlib.Path(__file__).resolve().parent
FONTS = TOOLS.parent / "fonts"


def num(v):
    s = f"{v:.3f}".rstrip("0").rstrip(".")
    return "0" if s in ("-0", "") else s


def pairs(text, sep):
    return dict((k, float(v)) for k, v in (p.split(sep) for p in text.split(","))) if text else {}


p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
p.add_argument("--font", required=True, help="path under brand/fonts, or any path")
g = p.add_mutually_exclusive_group(required=True)
g.add_argument("--text", help="characters; one glyph per character, no shaping")
g.add_argument("--glyphs", help="glyph names, comma separated (for ligatures, alternates, Arabic forms)")
p.add_argument("--axes", default="", help="variable axes, e.g. wght=800,wdth=80")
p.add_argument("--cap", type=float, default=100, help="cap height in SVG units (default 100)")
p.add_argument("--track", type=float, default=0, help="extra space after every glyph, SVG units")
p.add_argument("--kern", default="", help="space per pair, SVG units, e.g. VY:-6,RA:-3")
p.add_argument("--fill", default="#0A0C10")
p.add_argument("--raw", action="store_true", help="keep overlapping contours of variable fonts")
p.add_argument("--out", required=True)
o = p.parse_args()

path = FONTS / o.font if (FONTS / o.font).exists() else pathlib.Path(o.font)
font = TTFont(path)
axes = pairs(o.axes, "=")
known = {a.axisTag: a for a in font["fvar"].axes} if "fvar" in font else {}
for tag, v in axes.items():
    if tag not in known:
        sys.exit(f"{path.name} has no axis '{tag}'. Axes: {', '.join(known) or 'none (static font)'}")
    if not known[tag].minValue <= v <= known[tag].maxValue:
        sys.exit(f"{tag}={v:g} is outside {known[tag].minValue:g}..{known[tag].maxValue:g}")
glyphset = font.getGlyphSet(location=axes) if known else font.getGlyphSet()
cmap = font.getBestCmap()


def bounds(name):
    b = BoundsPen(glyphset)
    glyphset[name].draw(b)
    return b.bounds


# Hebrew, Arabic, Indic, Thai ... need joining, reordering and right-to-left layout, which this tool does not do
if o.text and len(o.text) > 1 and re.search(r"[\u0590-\u109F\u1780-\u17FF]", o.text):
    sys.exit("This script needs text shaping: letters would come out unjoined or in the wrong order. Use --glyphs with the "
             "joined forms from left to right as they appear (Arabic: the uniFE70-uniFEFF glyphs), or one character at a time, "
             "and have a reader of the language check the result.")
if o.text:
    missing = [c for c in o.text if ord(c) not in cmap]
    if missing:
        sys.exit(f"{path.name} has no glyph for: {' '.join(missing)}")
    items = [(c, cmap[ord(c)]) for c in o.text]
else:
    items = [(n, n) for n in o.glyphs.split(",")]
    for _, n in items:
        if n not in glyphset:
            sys.exit(f"{path.name} has no glyph named {n}")

# the real height of H beats the OS/2 value, which is missing or rounded in some fonts
cap = bounds(cmap[0x48])[3] if 0x48 in cmap else getattr(font["OS/2"], "sCapHeight", 0) or font["head"].unitsPerEm * 0.7
s = o.cap / cap
kern = pairs(o.kern, ":")

x, rows = 0.0, []
for i, (char, name) in enumerate(items):
    pen = SVGPathPen(glyphset, ntos=num)
    glyphset[name].draw(TransformPen(pen, (s, 0, 0, -s, x, 0)))
    b = bounds(name)
    rows.append(dict(id=f"g{i}-{re.sub(r'[^A-Za-z0-9_.-]', '', char) or name}", char=char, glyph=name, x=round(x, 3), advance=round(glyphset[name].width * s, 3),
                     bounds=[round(v, 3) for v in (b[0] * s + x, -b[3] * s, b[2] * s + x, -b[1] * s)] if b else None, d=pen.getCommands()))
    x += glyphset[name].width * s + o.track
    if i + 1 < len(items):
        x += kern.get(char + items[i + 1][0], 0)
unused = [k for k in kern if o.text and k not in (o.text or "")]
if unused:
    print(f"warning: kerning pairs not in the text: {', '.join(unused)}", file=sys.stderr)

if known and not o.raw:  # variable fonts draw letters as overlapping strokes: merge them into clean outlines
    r = subprocess.run(["node", str(TOOLS / "pathops.mjs"), "simplify-json"], input=json.dumps([r["d"] for r in rows]), capture_output=True, text=True, encoding="utf-8")
    if r.returncode:
        sys.exit("could not merge overlaps (use --raw to skip):\n" + r.stderr)
    for row, d in zip(rows, json.loads(r.stdout)):
        row["d"] = d

inked = [r["bounds"] for r in rows if r["bounds"]]
if not inked:
    sys.exit("nothing to draw")
x0, y0, x1, y1 = (f(b[i] for b in inked) for i, f in enumerate((min, min, max, max)))
box = " ".join(num(v) for v in (x0, y0, x1 - x0, y1 - y0))
label = html.escape(o.text or o.glyphs)
spec = f"{font['name'].getDebugName(4)}{' ' + o.axes if o.axes else ''}, cap height {num(o.cap)}, track {num(o.track)}{', kern ' + o.kern if o.kern else ''}"
out = pathlib.Path(o.out)
out.parent.mkdir(parents=True, exist_ok=True)

paths = "\n".join(f'    <path id="{r["id"]}" d="{r["d"]}"/>' for r in rows if r["d"])
out.write_text(f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="{box}" role="img" aria-label="{label}">
  <!-- Outlines of {html.escape(spec)}. Baseline y = 0, cap line y = -{num(o.cap)}. SIL OFL 1.1. -->
  <g fill="{o.fill}">
{paths}
  </g>
</svg>
''', "utf-8", newline="\n")

out.with_suffix(".json").write_text(json.dumps(dict(font=o.font, axes=axes, cap=o.cap, track=o.track, kern=kern, glyphs=rows), indent=1, ensure_ascii=False) + "\n", "utf-8", newline="\n")

if o.text:
    size = font["head"].unitsPerEm * s
    family = font["name"].getDebugName(16) or font["name"].getDebugName(1)
    rel = os.path.relpath(path, out.parent).replace("\\", "/")
    css = f"font-variation-settings:{','.join(f'&quot;{k}&quot; {v:g}' for k, v in axes.items())}" if axes else ""
    spans = "".join(f'<tspan x="{num(r["x"])}">{html.escape(r["char"])}</tspan>' for r in rows)
    out.with_suffix(".live.svg").write_text(f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="{box}" role="img" aria-label="{label}">
  <!-- Live-text source of {out.name}: {html.escape(spec)}. Install the font from brand/fonts/ to edit it in a vector editor. -->
  <style>@font-face {{ font-family: "{family}"; src: url("{rel}"); font-weight: 1 1000 }}</style>
  <text y="0" font-family="{family}" font-size="{num(size)}" fill="{o.fill}" style="{css}">{spans}</text>
</svg>
''', "utf-8", newline="\n")

print(f"{out}  {len(rows)} glyphs, box {box}")
for r in rows:
    print(f"  #{r['id']:<8} x {num(r['x']):>8}  advance {num(r['advance']):>8}  ink {r['bounds']}")
