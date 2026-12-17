"""run_stills.py <tasks.json> <task id> [--dry-run]

Runs ONE image task of character-refs.json through the lab's measured FLUX.2 klein 4B path
(episodes/rang-pepel/cast/scripts/stills.py batch(): one ComfyUI job, models loaded once, a .json beside every picture).
Use it when the runner's ComfyUI adapter cannot build the klein graph itself; the runner calls it through
inputs.params.labScript. Needs the ComfyUI venv python (Pillow, the ComfyUI client) unless --dry-run.

Refuses to start when:
- the GPU lock file exists and does not name the owner given in env DASTOVIA_GPU_LOCK_OWNER (never steals the GPU);
- a reference image changed since the tasks file was built (sha256 differs);
- a candidate file already exists (nothing is overwritten; delete or rename it on purpose first).
Exit codes: 0 done (or dry run), 2 bad arguments or task, 3 GPU locked, 4 inputs changed or outputs exist."""
import hashlib, json, os, sys


def sha(p):
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""):
            h.update(b)
    return h.hexdigest()


def plan(tasks_file, task_id):
    with open(tasks_file, encoding="utf-8") as f:
        doc = json.load(f)
    t = next((t for t in doc.get("tasks", []) if t.get("id") == task_id), None)
    if t is None or not t.get("kind", "").startswith("image."):
        raise SystemExit(f"no image task {task_id!r} in {tasks_file}") if t is None else SystemExit(f"{task_id} is not an image task")
    p = t["inputs"]["params"]
    refs = [t["inputs"]["files"][k] for k in sorted(t["inputs"]["files"], key=lambda k: int(k[5:]))]
    jobs = []
    for seed, out in zip(p["seeds"], t["outputs"]):
        assert out.endswith(".png"), out
        jobs.append({"dest": out[:-4], "prompt": p["prompt"], "refs": refs, "w": p["width"], "h": p["height"],
                     "seed": seed, "engine": "klein", "steps": p["comfy"]["steps"]})
    return t, p, jobs


def preflight(t, p):
    problems = []
    for k, f in t["inputs"]["files"].items():
        if not os.path.exists(f):
            problems.append(f"input missing: {f}")
        elif sha(f) != p["refsSha256"][k]:
            problems.append(f"input changed since the build: {f}")
    for o in t["outputs"]:
        if os.path.exists(o):
            problems.append(f"candidate exists, not overwritten: {o}")
    return problems


def gpu_locked(lock):
    if not os.path.exists(lock):
        return None
    with open(lock, encoding="utf-8", errors="replace") as f:
        text = f.read()
    owner = os.environ.get("DASTOVIA_GPU_LOCK_OWNER", "").strip()
    if owner and owner in text:
        return None
    return text.strip().splitlines()[0] if text.strip() else "(empty lock file)"


def main(argv):
    args = [a for a in argv if not a.startswith("--")]
    dry = "--dry-run" in argv
    if len(args) != 2:
        print(__doc__)
        return 2
    try:
        t, p, jobs = plan(*args)
    except SystemExit as e:
        print("ERROR", e)
        return 2
    print(f"{t['id']}: {len(jobs)} candidates, {p['width']}x{p['height']}, {len(jobs[0]['refs'])} reference(s), seeds {p['seeds']}")
    for j in jobs:
        print("  ->", j["dest"] + ".png")
    problems = preflight(t, p)
    for x in problems:
        print("STOP", x)
    if problems:
        return 4
    held = gpu_locked(p.get("gpuLock") or os.path.join(os.environ.get("DASTOVIA_LAB", "C:/project/vyora-lab"), "GPU_LOCK.txt"))
    if held:
        print(f"GPU LOCKED, not started: {held}")
        return 3 if not dry else 0
    if dry:
        print("dry run: nothing sent to ComfyUI")
        return 0
    sys.path.insert(0, os.path.dirname(p["comfy"]["graph"].split(" ")[0]))
    from stills import batch  # lab module: ComfyUI client + the klein graph of the locked cast
    batch(jobs, ref_mp=p["comfy"]["referenceMegapixels"])
    missing = [o for o in t["outputs"] if not os.path.exists(o)]
    for o in missing:
        print("MISSING", o)
    return 1 if missing else 0


if __name__ == "__main__":
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    sys.exit(main(sys.argv[1:]))
