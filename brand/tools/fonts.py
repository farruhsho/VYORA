"""OFL font library for the brand work (brand/fonts/).

  list                               what is available, with axes and licence
  import FILE FAMILY                 add a font file already on this machine (must declare the OFL)
  plan FAMILY...                     show exactly what fetch would download from google/fonts (names, sizes)
  fetch FAMILY... --approved "WHO"   download from the official google/fonts repository

FAMILY is the google/fonts folder name: notoserifdisplay, cormorant, inter ...
"""
import argparse, hashlib, json, os, pathlib, re, shutil, sys, tempfile, urllib.parse, urllib.request
from fontTools.ttLib import TTFont

for stream in (sys.stdout, sys.stderr):
    stream.reconfigure(encoding="utf-8")
TOOLS = pathlib.Path(__file__).resolve().parent
FONTS = pathlib.Path(os.environ.get("BRAND_FONTS", TOOLS.parent / "fonts"))
MANIFEST = FONTS / "fonts.json"
BASE = os.environ.get("GFONTS_BASE", "https://raw.githubusercontent.com/google/fonts/main/ofl")


def manifest():
    return json.loads(MANIFEST.read_text("utf-8")) if MANIFEST.exists() else []


def describe(path):
    with TTFont(path, lazy=True) as f:  # closed again: Windows cannot delete or replace an open file
        name = lambda i: (f["name"].getDebugName(i) or "").strip()
        licence = " ".join(name(i) for i in (0, 13, 14))
        if not re.search(r"open font licen[sc]e|scripts\.sil\.org/OFL|openfontlicense\.org", licence, re.I):
            raise SystemExit(f"{path}: the font does not declare the SIL Open Font License. Not added.")
        cmap = f.getBestCmap()
        scripts = [n for n, c in dict(Latin=0x41, Cyrillic=0x416, Greek=0x3A9, Arabic=0x627, Devanagari=0x915, Kana=0x3042, Han=0x4E00).items() if c in cmap]
        axes = {a.axisTag: [a.minValue, a.defaultValue, a.maxValue] for a in f["fvar"].axes} if "fvar" in f else {}
        return dict(name=name(4), version=name(5), copyright=name(0), axes=axes, scripts=scripts)


def add(path, family, filename, source, licence_text=None, approved=None):
    info = describe(path)
    folder = FONTS / family
    folder.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(path, folder / filename)
    if licence_text is None:
        licence_text = info["copyright"] + "\n\nThis Font Software is licensed under the SIL Open Font License, Version 1.1.\nThis license is copied below, and is also available with a FAQ at:\nhttps://openfontlicense.org\n\n\n" + (TOOLS / "OFL-1.1.txt").read_text("utf-8")
    (folder / "OFL.txt").write_text(licence_text, "utf-8", newline="\n")
    rel = f"{family}/{filename}"
    entry = dict(file=rel, **info, source=source, sha256=hashlib.sha256((folder / filename).read_bytes()).hexdigest())
    if approved:
        entry["downloadApprovedBy"] = approved
    rows = sorted([r for r in manifest() if r["file"] != rel] + [entry], key=lambda r: r["file"])
    MANIFEST.write_text(json.dumps(rows, indent=2, ensure_ascii=False) + "\n", "utf-8", newline="\n")
    print(f"added {rel}  ({info['name']}, {info['version']})")


def request(url, method="GET"):
    return urllib.request.urlopen(urllib.request.Request(url, method=method, headers={"User-Agent": "font-fetch"}), timeout=60)


def remote(family):
    """[(filename, url, bytes)] for one google/fonts family, licence included."""
    if not re.fullmatch(r"[a-z0-9]+", family):
        raise SystemExit(f"{family}: use the google/fonts folder name (lower case, no spaces)")
    meta = request(f"{BASE}/{family}/METADATA.pb").read().decode("utf-8")
    files = list(dict.fromkeys(re.findall(r'^\s*filename: "([^"/\\]+)"', meta, re.M)))
    out = []
    for f in files + ["OFL.txt"]:
        url = f"{BASE}/{family}/{urllib.parse.quote(f)}"
        out.append((f, url, int(request(url, "HEAD").headers.get("Content-Length") or 0)))
    return out


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    s = p.add_subparsers(dest="cmd", required=True)
    s.add_parser("list")
    a = s.add_parser("import"); a.add_argument("file"); a.add_argument("family"); a.add_argument("--source", help="where the file came from")
    a = s.add_parser("plan"); a.add_argument("family", nargs="+")
    a = s.add_parser("fetch"); a.add_argument("family", nargs="+"); a.add_argument("--approved", required=True, help="who approved the download, and when")
    o = p.parse_args()

    if o.cmd == "list":
        for r in manifest():
            axes = " ".join(f"{k}={v[0]:g}..{v[2]:g}" for k, v in r["axes"].items()) or "static"
            print(f"{r['file']:<46} {axes:<26} {', '.join(r['scripts'])}")
    elif o.cmd == "import":
        src = pathlib.Path(o.file)
        add(src, o.family, src.name.replace(" ", ""), o.source or f"local file {src.name}")
    elif o.cmd == "plan":
        total = 0
        for fam in o.family:
            for f, url, size in remote(fam):
                total += size
                print(f"{size / 1024:8.0f} KB  {url}")
        print(f"{total / 1048576:8.1f} MB in total. Nothing was downloaded.")
    elif o.cmd == "fetch":
        for fam in o.family:
            rows = remote(fam)
            licence = request(rows[-1][1]).read().decode("utf-8")
            for f, url, _ in rows[:-1]:
                with tempfile.TemporaryDirectory() as tmp:
                    t = pathlib.Path(tmp) / "font.ttf"
                    t.write_bytes(request(url).read())
                    add(t, fam, f, url, licence, o.approved)


if __name__ == "__main__":
    main()
