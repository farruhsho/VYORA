"""make_planner_briefs.py: write the planner inputs and the control plan P0 from scenes.json.

python -I tools/make_planner_briefs.py [--check]

- planner_briefs/<scene>.md: the brief of planner_prompt.md (the part after the --- line) with {scene} filled in,
  followed by ONLY the fields a planner may see: screenplay, characters (look, wardrobe, identity marks, age),
  location, targetSec and the style sentence. Never the production prompts or the shot list (those are the answer).
  Every hosted planner gets exactly this text as its prompt; the runner sends it as the user message.
- plans_P0/<scene>.json: the existing production plan (shot list + the locked prompts) in the plan.schema.json shape,
  so judges rate it blind next to P1-P3.
--check rebuilds in memory and exits 1 if a file on disk differs or a brief is longer than the planner input
ceiling (4000 tokens, counted the way the runner estimates: characters / 3).
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from bench_common import bench_path, load_json  # noqa: E402

IN_CEILING = 4000
ALLOWED_CHAR_FIELDS = ("id", "nameRu", "age", "look", "wardrobe", "identityMarks", "wardrobeChecklist")


def brief_text(template, scene, common):
    head = template.split("\n---\n", 1)[1].strip()
    head = head.replace("{scene}", scene["id"])
    data = {"scene": scene["id"], "aspect": common["aspect"], "targetSec": scene["targetSec"],
            "screenplay": scene["screenplay"],
            "characters": [{k: c[k] for k in ALLOWED_CHAR_FIELDS if k in c} for c in scene["characters"]],
            "location": scene["location"], "style": common["style"]}
    return head + "\n\nScene fields (JSON):\n\n" + json.dumps(data, ensure_ascii=False, indent=1) + "\n"


def p0_plan(scene):
    shots = []
    for s in scene["shotList"]:
        beats = "; ".join(f"{b['t']:.2f} s: {b['what']}" for b in s.get("beats", []))
        speaker = scene["screenplay"].get("speaker")
        on_camera = bool(speaker) and scene.get("audio", {}).get("lipVisible", False)
        shots.append({"seconds": scene["targetSec"], "framing": s["framing"], "camera": s["camera"], "action": beats,
                      "speaker": speaker if on_camera else None,
                      "lineRu": scene["screenplay"].get("lineRu") if on_camera else None,
                      "keyframePrompt": scene["prompts"]["keyframe"], "motionPrompt": scene["prompts"]["motion"]})
    return {"scene": scene["id"], "planner": "P0", "model": "existing e01 plan (control)", "shots": shots,
            "notes": "the locked production plan used by every pipeline; rated blind next to P1-P3"}


def build():
    scenes = load_json(bench_path("scenes.json"))
    with open(bench_path("planner_prompt.md"), encoding="utf-8") as f:
        template = f.read()
    files = {}
    for sc in scenes["scenes"]:
        files[bench_path("planner_briefs", sc["id"] + ".md")] = brief_text(template, sc, scenes["common"])
        files[bench_path("plans_P0", sc["id"] + ".json")] = json.dumps(p0_plan(sc), ensure_ascii=False, indent=1) + "\n"
    return files


def main(argv):
    files = build()
    problems = []
    for path, text in files.items():
        if path.endswith(".md") and -(-len(text) // 3) > IN_CEILING:
            problems.append(f"{os.path.basename(path)}: about {-(-len(text) // 3)} input tokens > ceiling {IN_CEILING}")
        if "--check" in argv:
            current = None
            if os.path.exists(path):
                with open(path, encoding="utf-8") as f:
                    current = f.read()
            if current != text:
                problems.append(f"{path} differs from scenes.json; run tools/make_planner_briefs.py")
        else:
            os.makedirs(os.path.dirname(path), exist_ok=True)
            with open(path, "w", encoding="utf-8", newline="\n") as f:
                f.write(text)
    for path, text in files.items():
        print(("checked " if "--check" in argv else "wrote ") + os.path.relpath(path, bench_path()), len(text), "chars")
    for p in problems:
        print("PROBLEM", p)
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
