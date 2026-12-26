"""lint_shots.py: check an episode's shots.json against the rules of production/skills/write-episode.md and shot-list.md.

Python standard library only. Read-only: it never changes a file.

    python -I production/skills/tools/lint_shots.py <shots.json> [--series <series.json>] [--json] [--min-age 25]

Exit code 0 = no errors (warnings may remain), 1 = errors, 2 = the file could not be read.
Errors break a rule of the founder or of the recipe. Warnings are soft rules: read them, then decide. Notes (--notes) are style hints.

Two formats exist (shot-list.md, "Two formats of shots.json"). A shot with keyPrompt has the tool format of e01_v2:
ids like a07 or a08b, the scene in the field "scene", the length in "frames". Every other shot has the story format.

What it checks (codes in brackets; L-codes are the lint table of shot-list.md):
- [F01] required fields of every shot are present (tool format: the fields that keys.py, clips.py, make_edl.py and
  build_mix.py of e01_v2 read; a spoken line needs a voice file, a time and an English text)
- [F02] shot ids look like s01a, s01b, s02a ... (tool format: a07, a08b)
- [B01] every character in a shot whose block is in series.json has that block WORD FOR WORD in keyframePrompt
  (story format only: the blocks of series.json describe the first cast, not cast_v2)
- [S01] a scene (shots with the same sNN prefix) lasts 4.5-5.5 s (scenes are 5 seconds; story format only)
- [S02] the episode lasts 45-65 s
- [S03] a clip is not longer than a render gives (73 frames = 3.04 s at 24 fps), or 96 frames when it is slowed (4.0 s)
- [D01] a spoken line has at most 9 words
- [D02] at least 5 lines with the mouth visible
- [D03] 8-12 spoken lines per episode
- [M01] motionPrompt has at most 100 words (Wan's own rule), best 30-70
- [L09] negative wording in a motion prompt (no, not, never, without): at cfg 1 the words are read as wishes
- [L10] frozen / motionless / perfectly still / stands still
- [L11] grotesque face changes (jaw drops, eyes snap wide, mouth gapes)
- [L23] a lip-sync shot (lipVisible) must start with CLOSED lips: its keyframePrompt says "lips closed" and never
  "lips parting" / "parted lips" / "mouth open" (RECIPE.md section 5: first frame with the lips closed)
- [A01] every cast member is an adult; this series asks 25 or older (--min-age)
"""
import argparse
import json
import re
import sys
from collections import OrderedDict

REQUIRED = ["id", "seconds", "location", "characters", "framing", "action", "camera", "speaker", "lineRu",
            "delivery", "lipVisible", "keyframePrompt", "motionPrompt", "graphics", "sound"]
TOOL_REQUIRED = ["id", "scene", "frames", "faceHeightPct", "characters", "refFiles", "framing", "keyPrompt", "keyFile",
                 "keyVariants", "motionPrompt", "renderFrames", "takes", "lipVisible", "transition"]
TOOL_LINE_REQUIRED = ["speaker", "lineEn", "voiceAt"]
ID_RE = re.compile(r"^s(\d{2})([a-z])$")
TOOL_ID_RE = re.compile(r"^[a-z]\d{2}[a-z]?$")
NEG_RE = re.compile(r"\b(no|not|never|without|don't|doesn't|nobody|nothing)\b", re.I)
FROZEN_RE = re.compile(r"\b(frozen|motionless|perfectly still|stands still|standing still|nothing moves)\b", re.I)
GROTESQUE_RE = re.compile(r"\b(jaw drops|jaw dropping|eyes snap wide|mouth gapes|gaping mouth)\b", re.I)
# Wan 2.2 I2V A14B gives 73 frames at 24 fps (shoot-shot.md); the longest slowed clip of e01 v2 had 96 (retime.py).
MAX_CLIP_SEC = 96 / 24
WARN_CLIP_SEC = 73 / 24


def words(text):
    """Spoken words of a line: tokens with at least one letter or digit (drops dashes and ellipses)."""
    return [t for t in re.split(r"\s+", text or "") if re.search(r"\w", t)]


def load_blocks(series_path):
    with open(series_path, encoding="utf-8") as f:
        s = json.load(f)
    return {c["id"]: c["block"] for c in s.get("cast", []) if c.get("block")}


OPEN_LIPS_RE = re.compile(r"\blips (?:parting|parted|apart|open(?:ing)?)\b|\bparted lips\b|\bmouth (?:open|opening)\b|"
                          r"\bopen mouth\b")


def lint(doc, blocks, min_age=25):
    errors, warnings, notes = [], [], []
    shots = doc["shots"] if isinstance(doc, dict) else doc
    E = lambda code, where, msg: errors.append({"code": code, "where": where, "msg": msg})
    W = lambda code, where, msg: warnings.append({"code": code, "where": where, "msg": msg})
    N = lambda code, where, msg: notes.append({"code": code, "where": where, "msg": msg})

    if isinstance(doc, dict):
        for c in doc.get("cast", []):
            age = c.get("age")
            if not isinstance(age, int):
                E("A01", c.get("id", "?"), "cast member has no integer age")
            elif age < 18:
                E("A01", c.get("id", "?"), f"age {age}: every character must be an adult")
            elif age < min_age:
                W("A01", c.get("id", "?"), f"age {age}: this series asks {min_age}+ for every character")

    scenes, tool_scenes = OrderedDict(), set()
    lines, lip_lines = 0, 0
    total = 0.0
    for s in shots:
        sid = s.get("id", "?")
        tool = "keyPrompt" in s
        missing = [k for k in (TOOL_REQUIRED if tool else REQUIRED) if k not in s]
        if tool and s.get("lineRu"):
            missing += [k for k in TOOL_LINE_REQUIRED if s.get(k) is None]
            if not (s.get("reuseVoice") or s.get("newVoiceFile")):
                missing.append("newVoiceFile (or reuseVoice)")
        if missing:
            E("F01", sid, "missing fields: " + ", ".join(missing))
        m = ID_RE.match(sid)
        if tool and not TOOL_ID_RE.match(sid):
            E("F02", sid, "id must look like a07 or a08b (clips.py cuts the take off at _t)")
        elif not tool and not m:
            E("F02", sid, "id must look like s01a")
        sec = float(s.get("frames") or 0) / 24 if tool else float(s.get("seconds") or 0)
        total += sec
        if tool:
            tool_scenes.add(s.get("scene"))
        else:
            scenes.setdefault(m.group(1) if m else sid, []).append(sec)
        if sec > MAX_CLIP_SEC:
            E("S03", sid, f"{sec} s is longer than the longest clip made so far (73 frames slowed to 96 = {MAX_CLIP_SEC:.2f} s): split the shot")
        elif sec > WARN_CLIP_SEC:
            W("S03", sid, f"{sec} s is longer than one render (73 frames = {WARN_CLIP_SEC:.2f} s): split it, or slow a part without moving lips (retime.py)")

        kp = s.get("keyframePrompt") or s.get("keyPrompt") or ""
        for who in s.get("characters") or []:
            if not tool and who in blocks and blocks[who] not in kp:
                E("B01", sid, f"keyframePrompt does not contain the series.json block of '{who}' word for word")

        line = s.get("lineRu") or ""
        n = len(words(line))
        if n:
            lines += 1
            if s.get("lipVisible"):
                lip_lines += 1
                kp = kp.lower()
                if OPEN_LIPS_RE.search(kp):
                    W("L23", sid, "lip-sync shot: the keyframe asks for open or parting lips; LatentSync needs the "
                      "first frame with the lips closed (RECIPE.md section 5)")
                elif "lips closed" not in kp and "closed lips" not in kp:
                    N("L23", sid, "lip-sync shot: say \"lips closed\" in the keyframe prompt (RECIPE.md section 5)")
            if n > 9:
                E("D01", sid, f"line has {n} words; at most 9")

        mp = s.get("motionPrompt") or ""
        mw = len(words(mp))
        if mw > 100:
            E("M01", sid, f"motionPrompt has {mw} words; Wan's rule is at most 100")
        elif mw and not 30 <= mw <= 70:
            N("M01", sid, f"motionPrompt has {mw} words; 30-70 works best (soft rule, shown with --notes)")
        for rx, code, msg in ((NEG_RE, "L09", "negative wording in motionPrompt"),
                              (FROZEN_RE, "L10", "asks for stillness; name a small action instead"),
                              (GROTESQUE_RE, "L11", "grotesque face change; use small signs")):
            hit = rx.search(mp)
            if hit:
                W(code, sid, f"{msg}: '{hit.group(0)}'")

    for k, secs in scenes.items():
        t = round(sum(secs), 2)
        if not 4.5 <= t <= 5.5:
            W("S01", "s" + k if k.isdigit() else k, f"scene lasts {t} s; scenes are 5 seconds (4.5-5.5)")
    if not 45 <= total <= 65:
        W("S02", "episode", f"episode lasts {round(total, 2)} s; target about 60 (45-65)")
    if lip_lines < 5:
        W("D02", "episode", f"{lip_lines} lines with the mouth visible; at least 5")
    if not 8 <= lines <= 12:
        W("D03", "episode", f"{lines} spoken lines; 8-12")

    return {"shots": len(shots), "scenes": len(scenes) + len(tool_scenes), "seconds": round(total, 2), "lines": lines,
            "lipVisibleLines": lip_lines, "errors": errors, "warnings": warnings, "notes": notes}


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("shots")
    ap.add_argument("--series", help="series.json with cast[].block (the character blocks)")
    ap.add_argument("--json", action="store_true", help="print the report as JSON")
    ap.add_argument("--min-age", type=int, default=25)
    ap.add_argument("--notes", action="store_true", help="also print soft notes (motion prompt length)")
    a = ap.parse_args(argv)
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass
    try:
        with open(a.shots, encoding="utf-8") as f:
            doc = json.load(f)
        blocks = load_blocks(a.series) if a.series else {}
    except (OSError, ValueError, KeyError) as e:
        print(f"cannot read input: {e}", file=sys.stderr)
        return 2
    r = lint(doc, blocks, a.min_age)
    r["file"] = a.shots
    r["blocksChecked"] = sorted(blocks)
    if a.json:
        print(json.dumps(r, ensure_ascii=False, indent=1))
    else:
        print(f"{a.shots}: {r['shots']} clips, {r['scenes']} scenes, {r['seconds']} s, {r['lines']} lines "
              f"({r['lipVisibleLines']} with mouth visible); blocks checked: {', '.join(r['blocksChecked']) or 'none'}")
        for kind in ("errors", "warnings") + (("notes",) if a.notes else ()):
            for x in r[kind]:
                print(f"  {kind[:-1].upper():7s} {x['code']} {x['where']}: {x['msg']}")
        print(f"  {len(r['errors'])} errors, {len(r['warnings'])} warnings, {len(r['notes'])} notes")
    return 1 if r["errors"] else 0


if __name__ == "__main__":
    sys.exit(main())
