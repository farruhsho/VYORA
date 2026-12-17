"""Put the reference images of the character-reference tasks into ComfyUI's input folder.

The workflows in production/jobs/rang-pepel/workflows/ load every reference by name
(LoadImage "kit_<character>_<file>.png"), the same name the lab's comfy_client.upload()
gives it. The runner's ComfyUI provider queues a workflow as it is and uploads nothing,
so this CPU step copies the canonical files there first.

    python -I production/jobs/rang-pepel/stage_inputs.py production/jobs/rang-pepel/character-refs.json [--dest DIR] [--dry-run]
    python -I production/jobs/rang-pepel/stage_inputs.py --selftest

It refuses (exit 4) when a canonical reference no longer has the sha256 recorded in the
tasks file: the identity lock changed, rebuild the tasks first. A file of the same name
that differs is replaced, exactly as upload() does, and the old sha256 is printed.
Standard library only; no GPU, no network.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
import sys
import tempfile

LAB = os.environ.get("DASTOVIA_LAB", "C:/project/vyora-lab")
DEFAULT_DEST = f"{LAB}/comfyui/input"


def sha(p):
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""):
            h.update(b)
    return h.hexdigest()


def wanted(doc):
    """{comfy name: {"from": path, "sha256": hex}} over every task, checked for one source per name."""
    out = {}
    for t in doc["tasks"]:
        for name, c in ((t.get("inputs") or {}).get("params") or {}).get("comfyInputs", {}).items():
            if name in out and out[name] != c:
                raise SystemExit(f"ERROR two different sources for {name}: {out[name]['from']} and {c['from']}")
            out[name] = c
    return out


def stage(doc, dest, dry=False):
    want = wanted(doc)
    bad = [f"{n}: {c['from']}" for n, c in want.items() if not os.path.exists(c["from"]) or sha(c["from"]) != c["sha256"]]
    if bad:
        print("REFUSED: these canonical references are missing or changed since the tasks were built "
              "(rebuild with build_character_refs.py):\n  " + "\n  ".join(bad))
        return 4
    if not os.path.isdir(dest):
        print(f"REFUSED: no ComfyUI input folder at {dest}")
        return 4
    copied = 0
    for name, c in sorted(want.items()):
        target = os.path.join(dest, name)
        if os.path.exists(target) and sha(target) == c["sha256"]:
            print(f"same     {name}")
            continue
        old = sha(target)[:16] if os.path.exists(target) else None
        print(f"{'would copy' if dry else 'copy'}  {name}  <- {c['from']}" + (f"  (replaces sha256 {old}...)" if old else ""))
        if not dry:
            tmp = target + ".part"
            shutil.copyfile(c["from"], tmp)
            os.replace(tmp, target)
            copied += 1
    print(f"{len(want)} reference names, {copied} copied")
    return 0


def selftest():
    ok = True
    with tempfile.TemporaryDirectory() as d:
        src = os.path.join(d, "aren"); os.makedirs(src)
        a = os.path.join(src, "front.png")
        open(a, "wb").write(b"\x89PNG fake front")
        dest = os.path.join(d, "input"); os.makedirs(dest)
        doc = {"tasks": [{"inputs": {"params": {"comfyInputs": {"kit_aren_front.png": {"from": a, "sha256": sha(a)}}}}}]}

        def t(name, cond):
            nonlocal ok
            print(("PASS " if cond else "FAIL ") + name)
            ok = ok and cond
        t("copies a missing reference", stage(doc, dest) == 0 and sha(os.path.join(dest, "kit_aren_front.png")) == sha(a))
        open(os.path.join(dest, "kit_aren_front.png"), "wb").write(b"other")
        t("replaces a different file of the same name", stage(doc, dest) == 0 and sha(os.path.join(dest, "kit_aren_front.png")) == sha(a))
        open(a, "wb").write(b"\x89PNG changed")
        t("refuses when the canonical file changed", stage(doc, dest) == 4)
        t("refuses without the input folder", stage({"tasks": []}, os.path.join(d, "nope")) == 4)
    print("selftest " + ("OK" if ok else "FAILED"))
    return 0 if ok else 1


def main():
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("tasks", nargs="?")
    ap.add_argument("--dest", default=DEFAULT_DEST)
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--selftest", action="store_true")
    a = ap.parse_args()
    if a.selftest:
        return selftest()
    if not a.tasks:
        ap.error("tasks file required")
    with open(a.tasks, encoding="utf-8") as f:
        doc = json.load(f)
    return stage(doc, a.dest, a.dry_run)


if __name__ == "__main__":
    sys.exit(main())
