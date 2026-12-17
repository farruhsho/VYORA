"""pick.py <tasks.json> <task id> <seed | none> [--by NAME] [--replace "reason"] [--note "text"]
pick.py --selftest

The human selection step of character-refs.json. After a person (the founder, the director, or a reviewer they name)
has looked at the 4 candidates of a task:
- "<seed>": copies that candidate (and the .json beside it, which holds its prompt, seed and references) to the task's
  inputs.params.pickTo, the canonical reference path, and appends one line with its sha256 to inputs.params.pickLog;
- "none": rejects all four and logs that; nothing is copied.
A canonical reference that already exists is never overwritten silently: --replace "reason" is required, and the old
file's sha256 goes into the log. Standard library only."""
import datetime, hashlib, json, os, shutil, sys, tempfile


def sha(p):
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""):
            h.update(b)
    return h.hexdigest()


def opt(argv, name):
    if name in argv:
        i = argv.index(name)
        if i + 1 >= len(argv):
            raise SystemExit(f"{name} needs a value")
        v = argv[i + 1]
        del argv[i:i + 2]
        return v
    return None


def pick(tasks_file, task_id, choice, by="unknown", replace=None, note=None):
    with open(tasks_file, encoding="utf-8") as f:
        doc = json.load(f)
    t = next((t for t in doc.get("tasks", []) if t.get("id") == task_id), None)
    if t is None:
        raise SystemExit(f"no task {task_id!r} in {tasks_file}")
    p = t["inputs"]["params"]
    if "pickTo" not in p:
        raise SystemExit(f"{task_id} has no pickTo: not a selection task")
    rec = {"time": datetime.datetime.now().astimezone().isoformat(timespec="seconds"), "task": task_id,
           "by": by, "note": note}
    if choice == "none":
        rec.update(decision="rejected_all", candidates=t["outputs"])
    else:
        seed = int(choice)
        if seed not in p["seeds"]:
            raise SystemExit(f"seed {seed} is not one of {p['seeds']}")
        src = t["outputs"][p["seeds"].index(seed)]
        if not os.path.exists(src):
            raise SystemExit(f"candidate not found: {src}")
        dst = p["pickTo"]
        old = sha(dst) if os.path.exists(dst) else None
        if old and not replace:
            raise SystemExit(f"{dst} exists (sha256 {old[:16]}...): a locked reference is never replaced silently; "
                             f"use --replace \"reason\" if the founder approved the change")
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        shutil.copyfile(src, dst)
        side = src[:-4] + ".json"
        if os.path.exists(side):
            shutil.copyfile(side, dst[:-4] + ".json")
        else:
            # The runner's ComfyUI path writes no sidecar: record the provenance from the task itself.
            with open(dst[:-4] + ".json", "w", encoding="utf-8") as f:
                json.dump({"model": (t.get("needs") or {}).get("model"), "engine": p.get("engine"), "prompt": p.get("prompt"),
                           "seed": seed, "w": p.get("width"), "h": p.get("height"),
                           "refs": list((t["inputs"].get("files") or {}).values()), "refsSha256": p.get("refsSha256"),
                           "workflow": p.get("workflow"), "task": task_id, "candidate": src}, f, ensure_ascii=False, indent=1)
        rec.update(decision="picked", seed=seed, candidate=src, pickTo=dst, sha256=sha(dst),
                   replaced=({"sha256": old, "reason": replace} if old else None))
    log = p["pickLog"]
    os.makedirs(os.path.dirname(log), exist_ok=True)
    with open(log, "a", encoding="utf-8") as f:
        f.write(json.dumps(rec, ensure_ascii=False) + "\n")
        f.flush()
        os.fsync(f.fileno())
    return rec


def selftest():
    d = tempfile.mkdtemp(prefix="pick_selftest_").replace("\\", "/")
    outs = [f"{d}/_tries/x_view_s{s}.png" for s in (41, 42, 43, 44)]
    os.makedirs(f"{d}/_tries")
    for i, o in enumerate(outs):
        with open(o, "wb") as f:
            f.write(b"candidate %d" % i)
        with open(o[:-4] + ".json", "w", encoding="utf-8") as f:
            json.dump({"seed": 41 + i, "is_test": True}, f)
    tf = f"{d}/tasks.json"
    task = {"id": "test/cast/refs/x-view", "inputs": {"files": {}, "params": {"seeds": [41, 42, 43, 44], "pickTo": f"{d}/x/view.png",
            "pickLog": f"{d}/_review/picks.jsonl"}}, "outputs": outs}
    with open(tf, "w", encoding="utf-8") as f:
        json.dump({"schemaVersion": 1, "project": "test", "is_test": True, "tasks": [task]}, f)
    ok = []
    r = pick(tf, task["id"], "none", by="selftest")
    ok.append(r["decision"] == "rejected_all" and not os.path.exists(f"{d}/x/view.png"))
    r = pick(tf, task["id"], "42", by="selftest")
    ok.append(open(f"{d}/x/view.png", "rb").read() == b"candidate 1" and os.path.exists(f"{d}/x/view.json") and r["sha256"] == sha(f"{d}/x/view.png"))
    try:
        pick(tf, task["id"], "43", by="selftest")
        ok.append(False)
    except SystemExit as e:
        ok.append("never replaced silently" in str(e) and open(f"{d}/x/view.png", "rb").read() == b"candidate 1")
    r = pick(tf, task["id"], "43", by="selftest", replace="selftest: approved change")
    ok.append(open(f"{d}/x/view.png", "rb").read() == b"candidate 2" and r["replaced"]["reason"].startswith("selftest"))
    os.remove(outs[3][:-4] + ".json")          # the runner's ComfyUI path writes no sidecar
    r = pick(tf, task["id"], "44", by="selftest", replace="selftest: no sidecar")
    with open(f"{d}/x/view.json", encoding="utf-8") as f:
        prov = json.load(f)
    ok.append(prov.get("seed") == 44 and prov.get("task") == task["id"] and prov.get("candidate") == outs[3])
    try:
        pick(tf, task["id"], "7", by="selftest")
        ok.append(False)
    except SystemExit:
        ok.append(True)
    lines = open(f"{d}/_review/picks.jsonl", encoding="utf-8").read().splitlines()
    ok.append(len(lines) == 4 and all(json.loads(x)["task"] == task["id"] for x in lines))
    shutil.rmtree(d)
    names = ["reject all", "pick copies png+json and logs sha256", "refuses silent overwrite", "replace with reason",
             "no sidecar: provenance written from the task", "unknown seed refused", "log has 4 lines"]
    for n, k in zip(names, ok):
        print("PASS" if k else "FAIL", n)
    return 0 if all(ok) else 1


def main(argv):
    argv = list(argv)
    if argv == ["--selftest"]:
        return selftest()
    by = opt(argv, "--by") or os.environ.get("USERNAME") or "unknown"
    replace = opt(argv, "--replace")
    note = opt(argv, "--note")
    if len(argv) != 3:
        print(__doc__)
        return 2
    rec = pick(*argv, by=by, replace=replace, note=note)
    print(json.dumps(rec, ensure_ascii=False, indent=1))
    if rec["decision"] == "picked":
        print("next: re-run build_character_refs.py (the task drops out); the cast owner adds the view to cast/cast.json")
    return 0


if __name__ == "__main__":
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    sys.exit(main(sys.argv[1:]))
