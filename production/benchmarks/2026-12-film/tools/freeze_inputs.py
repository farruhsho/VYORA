"""freeze_inputs.py [--verify]: lock every input file of the benchmark by sha256.

Without --verify: writes inputs.lock.json (run once on 2026-12-17). With --verify: recomputes every hash and fails
(exit 1) if a file is missing or changed, writing the result to --out (default LAB/bench/2026-12-film/inputs.verified.json).
This is the first task of contracts.json: no pipeline starts on changed inputs.
    python -I production/benchmarks/2026-12-film/tools/freeze_inputs.py [--verify] [--out path]
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from bench_common import OUT_ROOT, bench_path, dump_json, lab_abs, load_json, sha256_file  # noqa: E402


def input_files(scenes):
    files = []
    for sc in scenes["scenes"]:
        files += sc["refs"]
        files += [c["canonicalFace"] for c in sc["characters"]]
        if sc["audio"].get("voiceWav"):
            files.append(sc["audio"]["voiceWav"])
        pc = sc.get("productionControl")
        if pc:
            files += [pc["take"], pc["keyframe"]]
    for c in ["aren", "mira"]:
        files.append(f"episodes/rang-pepel/voices/{c}/anchor.wav")
    out = []
    for f in files:
        if f not in out:
            out.append(f)
    return out


def main(argv):
    scenes = load_json(bench_path("scenes.json"))
    lock_path = bench_path("inputs.lock.json")
    if "--verify" not in argv:
        lock = {"schemaVersion": 1, "created": "2026-12-17", "root": "C:/project/vyora-lab",
                "files": {f: {"sha256": sha256_file(lab_abs(f)), "bytes": os.path.getsize(lab_abs(f))}
                          for f in input_files(scenes)}}
        dump_json(lock_path, lock)
        print("locked", len(lock["files"]), "files ->", lock_path)
        return 0
    out = argv[argv.index("--out") + 1] if "--out" in argv else OUT_ROOT + "/inputs.verified.json"
    lock = load_json(lock_path)
    bad = []
    for f, meta in lock["files"].items():
        p = lab_abs(f)
        if not os.path.exists(p):
            bad.append({"file": f, "problem": "missing"})
        elif sha256_file(p) != meta["sha256"]:
            bad.append({"file": f, "problem": "changed"})
    os.makedirs(os.path.dirname(out), exist_ok=True)
    dump_json(out, {"ok": not bad, "checked": len(lock["files"]), "problems": bad})
    print("verified", len(lock["files"]), "files,", len(bad), "problems ->", out)
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
