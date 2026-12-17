"""run_local.py <contracts.json> <task id> [--dry-run]: run ONE local stage of the benchmark with the lab's measured path.

The runner calls it through inputs.params.labScript (model tasks on local models) or inputs.params.command (steps):
- image.t2i on FLUX.2 klein 4B: kit-cinematic/scripts/comfy_client.py klein(dest, prompt, refs, w, h, seed), the
  call e01/work/keys.py makes (4 steps), in the ComfyUI venv.
- video.i2v on Wan 2.2 TI2V-5B: tools-series/wan_batch.py with every take of the same pipeline x scene whose first
  frame exists, so the models load once (RECIPE.md section 4); each take's mp4 is then copied to its raw.mp4.
- lipsync: tools-series/talk.sh on the clip (hosted clips conformed to 704x1280 at 24 fps first) and the voice line
  padded by voiceAt.
- render: tools-series/finish_1080.sh (hosted clips conformed first; the 1080P tier is only conformed).
Never steals the GPU: if C:/project/vyora-lab/GPU_LOCK.txt exists and does not contain the text of env
DASTOVIA_GPU_LOCK_OWNER, a GPU stage exits with code 3. Never overwrites an existing output (exit 4).
Exit codes: 0 done or dry run, 2 bad task, 3 GPU locked, 4 output exists, 5 a tool failed.
"""
import json
import os
import shutil
import subprocess
import sys
import tempfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from bench_common import LAB, OUT_ROOT, bench_path, load_json  # noqa: E402

COMFY_PY = os.environ.get("DASTOVIA_LAB_PYTHON", LAB + "/comfyui/.venv/Scripts/python.exe")
T = LAB + "/tools-series"
KIT = LAB + "/kit-cinematic/scripts"
LOCK = LAB + "/GPU_LOCK.txt"


def bash():
    return os.environ.get("DASTOVIA_BASH") or shutil.which("bash") or "bash"


def gpu_free():
    if not os.path.exists(LOCK):
        return True
    owner = os.environ.get("DASTOVIA_GPU_LOCK_OWNER", "").strip()
    with open(LOCK, encoding="utf-8", errors="replace") as f:
        return bool(owner) and owner in f.read()


def sh(cmd, dry):
    if dry:
        print("DRY", " ".join(str(c) for c in cmd))
        return
    r = subprocess.run([str(c) for c in cmd], text=True, capture_output=True, encoding="utf-8", errors="replace",
                       env=dict(os.environ, PYTHONUTF8="1"))
    sys.stdout.write(r.stdout[-2000:])
    if r.returncode != 0:
        sys.stderr.write(r.stderr[-2000:])
        raise SystemExit(5)


def conform(src, dst, dry, tier1080=False):
    vf = "scale=1080:1920:flags=lanczos,fps=24" if tier1080 else "crop=704:1280,fps=24"
    sh(["ffmpeg", "-v", "error", "-y", "-i", src, "-vf", vf, "-c:v", "libx264", "-crf", "12", "-preset", "medium",
        "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "256k", dst], dry)


def keyframe(t, dry):
    p, out = t["inputs"]["params"], t["outputs"][0]
    model = (t.get("needs") or {}).get("model") or ""
    if "flux2" not in model:  # only the measured klein path is wired; Qwen-Image-2512 (B-local) has no graph here
        print("run_local.py has no local graph for", model, "- blocked:", p.get("blockedBy"))
        raise SystemExit(2)
    job = {"dest": out, "prompt": p["prompt"], "refs": t["inputs"]["files"]["refs"], "w": p["w"], "h": p["h"],
           "seed": p["seed"]}
    spec = out[:-4] + ".job.json"  # kept beside the keyframe as the record of what was asked
    code = ("import json,sys; sys.path.insert(0, %r); from comfy_client import klein; j = json.load(open(%r, "
            "encoding='utf-8')); klein(j['dest'], j['prompt'], j['refs'], j['w'], j['h'], j['seed'])" % (KIT, spec))
    if not dry:
        os.makedirs(os.path.dirname(out), exist_ok=True)
        with open(spec, "w", encoding="utf-8") as f:
            json.dump(job, f, ensure_ascii=False, indent=1)
    sh([COMFY_PY, "-c", code], dry)


def video(doc, t, dry):
    p = t["inputs"]["params"]
    cell = [x for x in doc["tasks"] if x["kind"] == "video.i2v" and x["inputs"]["params"].get("batchKey") == p["batchKey"]]
    todo = [x for x in cell if not os.path.exists(x["outputs"][0])
            and (dry or os.path.exists(x["inputs"]["files"]["firstFrame"]))]
    if not todo:
        return
    out = f"{OUT_ROOT}/_wan/{p['batchKey']}"
    shots = []
    for x in todo:
        q = x["inputs"]["params"]
        shots.append({"name": f"{q['pipeline']}-{q['scene']}-t{q['take']}", "image": x["inputs"]["files"]["firstFrame"],
                      "w": q["w"], "h": q["h"], "n": q["n"], "seed": q["seed"], "prompt": q["prompt"], "out": out})
    spec = f"{out}/shots.json"
    if not dry:
        os.makedirs(out, exist_ok=True)
        with open(spec, "w", encoding="utf-8") as f:
            json.dump(shots, f, ensure_ascii=False, indent=1)
    sh([COMFY_PY, T + "/wan_batch.py", spec], dry)
    for x, s in zip(todo, shots):
        src = f"{out}/{s['name']}/{s['name']}.mp4"
        if dry:
            print("DRY copy", src, "->", x["outputs"][0])
        elif os.path.exists(src):
            os.makedirs(os.path.dirname(x["outputs"][0]), exist_ok=True)
            shutil.copy(src, x["outputs"][0])


def lipsync(t, dry):
    p, f, out = t["inputs"]["params"], t["inputs"]["files"], t["outputs"][0]
    tmp = "<tmp>" if dry else tempfile.mkdtemp(prefix="bench_ls_").replace("\\", "/")
    voice = tmp + "/voice.wav"
    sh(["ffmpeg", "-v", "error", "-y", "-i", f["voice"], "-af", "adelay=%d:all=1" % int(round(p["voiceAtSec"] * 1000)),
        voice], dry)
    clip = f["video"]
    if p.get("conform"):
        clip = tmp + "/clip_704.mp4"
        conform(f["video"], clip, dry)
    extra = ["mode=lips"] if p.get("talkMode") == "lips" else []
    sh([bash(), T + "/talk.sh", clip, voice, out] + extra, dry)


def render(t, dry):
    p, src, out = t["inputs"]["params"], t["inputs"]["files"]["video"], t["outputs"][0]
    if p.get("conform") and p["conform"].startswith("1080P tier"):
        conform(src, out, dry, tier1080=True)
        return
    if p.get("conform"):
        tmp = ("<tmp>" if dry else tempfile.mkdtemp(prefix="bench_fin_").replace("\\", "/")) + "/clip_704.mp4"
        conform(src, tmp, dry)
        src = tmp
    sh([bash(), T + "/finish_1080.sh", src, out, "5"], dry)


def main(argv):
    if len(argv) < 2:
        print(__doc__)
        return 2
    dry = "--dry-run" in argv
    path = argv[0] if os.path.isabs(argv[0]) else bench_path(os.path.basename(argv[0]))
    doc = load_json(path)
    t = next((x for x in doc["tasks"] if x["id"] == argv[1]), None)
    if t is None:
        print("no task", argv[1])
        return 2
    if not dry and all(os.path.exists(o) for o in t["outputs"]):
        print("outputs exist, nothing to do:", t["outputs"])
        return 0 if t["kind"] == "video.i2v" else 4
    if t.get("gpu") and not dry and not gpu_free():
        print("GPU locked by another owner (", LOCK, "); not starting")
        return 3
    k = t["kind"]
    if k == "image.t2i":
        keyframe(t, dry)
    elif k == "video.i2v":
        video(doc, t, dry)
    elif k == "lipsync":
        lipsync(t, dry)
    elif k == "render":
        render(t, dry)
    else:
        print("run_local.py runs keyframe, video, lipsync and render tasks only; got", k)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
