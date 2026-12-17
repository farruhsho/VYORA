"""blind.py: make the blind judging pack. Judges never see which pipeline made a clip.

    python -I production/benchmarks/2026-12-film/tools/blind.py --manifest M.json --out DIR [--judges 3]
           [--contracts contracts.json] [--seconds 3.0] [--size 1080x1920] [--dry-run] [--seed N]
           [--plans DIR --plans-p0 DIR --planners P1,P2]

- Manifest: {"entries": [{"pipeline","scene","take","file","nativeAudio"}], "calibration": [...]}. If the file does not
  exist it is built from the blind task of contracts.judging.json (params.manifestEntries + params.calibration) and
  written.
- Every clip is conformed the same way: first --seconds from frame 0, 24 fps, scaled to --size (lanczos), H.264 crf 16,
  all metadata and stream titles stripped, bit-exact flags. Picture round: no audio. Audio round (dialogue clips with
  an audio track): same picture plus the audio, loudness-normalised to -18 LUFS so loudness does not decide.
- Each clip gets a random id (secrets), a different id in each round. File names carry nothing else.
- judge_pack.json: per judge, its own random play order per round and scene. SEALED_key.json maps ids to pipelines;
  its sha256 goes to key.sha256 and to stdout so a later change of the key is detectable. Open it only after every
  score sheet is merged.
- A missing take (failed or refused generation) is listed in the key as failed and gets no clip.
- Plan round (--plans): every DIR/<planner>/<scene>.json and plans_P0/<scene>.json is copied to plan/<scene>/<id>.json
  with only {"scene", "shots"} kept (planner, model and notes removed, they would reveal the source). A plan that is
  missing or not valid JSON is listed in the key as failed.
"""
import hashlib
import json
import os
import random
import secrets
import string
import subprocess
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from bench_common import bench_path, dump_json, load_json, sha256_file  # noqa: E402

ALPHA = "".join(c for c in string.ascii_uppercase if c not in "IO")


def new_id(used):
    while True:
        i = "".join(secrets.choice(ALPHA) for _ in range(2)) + "-" + "".join(secrets.choice("23456789") for _ in range(3))
        if i not in used:
            used.add(i)
            return i


def manifest_from_contracts(path):
    c = load_json(path)
    for t in c["tasks"]:
        if "/prep/blind" in t["id"]:
            return {"entries": t["inputs"]["params"]["manifestEntries"],
                    "calibration": t["inputs"]["params"].get("calibration", [])}
    raise SystemExit("no prep/blind task in " + path)


def has_audio(path):
    r = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "a", "-show_entries", "stream=index", "-of", "csv=p=0",
                        path], capture_output=True, text=True)
    return bool(r.stdout.strip())


def conform(src, dst, seconds, size, audio, dry):
    w, h = size.split("x")
    cmd = ["ffmpeg", "-v", "error", "-y", "-i", src, "-t", f"{seconds:.3f}", "-map", "0:v:0"]
    cmd += (["-map", "0:a:0", "-af", "loudnorm=I=-18:TP=-1.5:LRA=11", "-c:a", "aac", "-b:a", "192k", "-ar", "48000"]
            if audio else ["-an"])
    cmd += ["-vf", f"fps=24,scale={w}:{h}:flags=lanczos,setsar=1,format=yuv420p", "-c:v", "libx264", "-crf", "16",
            "-preset", "medium", "-map_metadata", "-1", "-map_chapters", "-1", "-metadata:s", "title=",
            "-metadata:s", "handler_name=", "-fflags", "+bitexact", "-flags:v", "+bitexact", "-flags:a", "+bitexact", dst]
    if dry:
        print("DRY", " ".join(cmd))
        return
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0:
        raise RuntimeError("ffmpeg failed for " + src + ": " + r.stderr[-300:])


def make_pack(manifest, out, judges=3, seconds=3.0, size="1080x1920", dry=False, rng=None):
    rng = rng or random.SystemRandom()
    used, key, clips = set(), {}, {}
    entries = list(manifest["entries"]) + [dict(e, calibration=True) for e in manifest.get("calibration", [])]
    for e in entries:
        src = e["file"]
        base = {k: e.get(k) for k in ("pipeline", "scene", "take", "file", "metrics", "nativeAudio")}
        base["calibration"] = bool(e.get("calibration"))
        if not os.path.exists(src):
            key["failed:" + f"{e['pipeline']}/{e['scene']}/t{e['take']}"] = dict(base, round=None, status="failed")
            continue
        base["sourceSha256"] = None if dry else sha256_file(src)
        rounds = ["picture"]
        if e["scene"] == "dialogue" and (dry or has_audio(src)):
            rounds.append("audio")
        for rnd in rounds:
            i = new_id(used)
            dst = os.path.join(out, rnd, e["scene"], i + ".mp4").replace("\\", "/")
            conform(src, dst, seconds, size, rnd == "audio", dry)
            key[i] = dict(base, round=rnd, status="ok", blindFile=dst)
            clips[i] = {"round": rnd, "scene": e["scene"], "file": dst}
    for e in manifest.get("plans", []):
        base = {"pipeline": e["planner"], "scene": e["scene"], "take": 0, "file": e["file"], "calibration": False}
        try:
            plan = load_json(e["file"])
            blind_plan = {"scene": plan["scene"], "shots": plan["shots"]}
        except (OSError, ValueError, KeyError, TypeError):
            key["failed:plan:" + f"{e['planner']}/{e['scene']}"] = dict(base, round="plan", status="failed")
            continue
        i = new_id(used)
        dst = os.path.join(out, "plan", e["scene"], i + ".json").replace("\\", "/")
        if dry:
            print("DRY plan", e["file"], "->", dst)
        else:
            dump_json(dst, blind_plan)
        key[i] = dict(base, round="plan", status="ok", blindFile=dst)
        clips[i] = {"round": "plan", "scene": e["scene"], "file": dst}
    pack = {"benchmark": "2026-12-film", "seconds": seconds, "size": size,
            "instructions": "production/benchmarks/2026-12-film/rubric.md", "clips": clips, "judges": []}
    for j in range(1, judges + 1):
        order = {}
        for rnd in ("picture", "audio", "plan"):
            for sc in sorted({c["scene"] for c in clips.values() if c["round"] == rnd}):
                ids = [i for i, c in clips.items() if c["round"] == rnd and c["scene"] == sc]
                rng.shuffle(ids)
                order.setdefault(rnd, {})[sc] = ids
        pack["judges"].append({"judge": f"J{j}", "order": order})
    return pack, key


def plan_entries(plans_dir, p0_dir, scenes=("dialogue", "action", "wide"), planners=("P1", "P2", "P3")):
    out = [{"planner": "P0", "scene": sc, "file": os.path.join(p0_dir, sc + ".json")} for sc in scenes]
    out += [{"planner": p, "scene": sc, "file": os.path.join(plans_dir, p, sc + ".json")} for p in planners for sc in scenes]
    return out


def main(argv):
    def arg(name, default=None):
        return argv[argv.index(name) + 1] if name in argv else default
    dry = "--dry-run" in argv
    out = arg("--out")
    mpath = arg("--manifest")
    if mpath and os.path.exists(mpath):
        manifest = load_json(mpath)
    else:
        manifest = manifest_from_contracts(arg("--contracts", bench_path("contracts.judging.json")))
        if mpath and not dry:
            os.makedirs(os.path.dirname(os.path.abspath(mpath)), exist_ok=True)
            dump_json(mpath, manifest)
    if arg("--plans"):
        manifest["plans"] = plan_entries(arg("--plans"), arg("--plans-p0", bench_path("plans_P0")),
                                         planners=tuple(arg("--planners", "P1,P2,P3").split(",")))
    rng = random.Random(int(arg("--seed"))) if arg("--seed") else None
    pack, key = make_pack(manifest, out, int(arg("--judges", 3)), float(arg("--seconds", 3.0)),
                          arg("--size", "1080x1920"), dry, rng)
    if dry:
        print("DRY pack:", len(pack["clips"]), "clips,", sum(1 for k in key.values() if k["status"] == "failed"),
              "failed takes")
        return 0
    os.makedirs(out, exist_ok=True)
    dump_json(os.path.join(out, "judge_pack.json"), pack)
    kp = os.path.join(out, "SEALED_key.json")
    dump_json(kp, {"benchmark": "2026-12-film", "doNotOpenBefore": "every score sheet is merged", "key": key})
    digest = hashlib.sha256(open(kp, "rb").read()).hexdigest()
    with open(os.path.join(out, "key.sha256"), "w", encoding="utf-8") as f:
        f.write(digest + "  SEALED_key.json\n")
    print("pack:", len(pack["clips"]), "clips for", len(pack["judges"]), "judges; key sha256", digest)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
