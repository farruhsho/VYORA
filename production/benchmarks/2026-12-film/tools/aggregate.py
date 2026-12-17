"""aggregate.py: turn the merged score sheets, the sealed key, the take metrics and the journal into results.

    python -I production/benchmarks/2026-12-film/tools/aggregate.py --scores scores.csv --key SEALED_key.json \
        [--journal STATE/journal.jsonl] [--out DIR]

Rules (rubric.md section 5):
- Judges are averaged per take first (picture and audio rounds merged by pipeline/scene/take), then takes per
  pipeline x scene. Mean of takes = reliability, best take = what production would keep. Both are reported.
- A take is USABLE when: a majority of judges say usable=yes; no defect is marked R by a majority; for every character
  in the scene a majority say same_person=yes; and on the dialogue scene the SyncNet keep rule passes (offset -1..+1,
  confidence >= 5) for the delivered clip, and for native-audio clips every word of the line is present (STT) or a
  majority of judges tick words_all_present.
- Cost per usable clip = all money spent on the pipeline x scene (every attempt in the journal, failed and refused
  included, shared keyframes charged in full to each pipeline that used them) / usable takes. No usable take = null.
- Quality index (0-100) = weighted mean of the 1-5 components with DEFAULT_WEIGHTS, rescaled; missing components
  (audio outside the dialogue scene) drop out and the weights are renormalised.
- Two pipelines tie on a measure when the difference of their means is smaller than 2 x the combined standard error.
"""
import csv
import json
import math
import os
import re
import sys
from collections import defaultdict

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from bench_common import bench_path, dump_json, load_json  # noqa: E402

COLUMNS = ["judge", "round", "scene", "blind_id", "watched_full",
           "aren_same_person", "aren_likeness", "aren_realism", "aren_appeal", "aren_memorable", "aren_wardrobe_errors",
           "aren_marks_errors",
           "mira_same_person", "mira_likeness", "mira_realism", "mira_appeal", "mira_memorable", "mira_wardrobe_errors",
           "mira_marks_errors",
           "micro_details", "motion", "camera", "camera_move_delivered", "lighting", "defects", "overall", "usable",
           "lip_sync", "voice_fit", "pronunciation", "words_all_present",
           "plan_fidelity", "plan_cinematic", "plan_producible", "notes"]
CHARS = ["aren", "mira"]
DEFAULT_WEIGHTS = {"likeness": 0.20, "realism": 0.15, "appeal": 0.05, "memorable": 0.05, "micro": 0.05,
                   "wardrobe": 0.10, "motion": 0.10, "camera": 0.05, "lighting": 0.05, "artifacts": 0.10, "audio": 0.10}
DEFECT_PENALTY = {"m": 0.5, "M": 1.5, "R": 4.0}
DEFECT_RE = re.compile(r"^(D\d{2}):([mMR])$")


def fnum(x):
    try:
        return float(x)
    except (TypeError, ValueError):
        return None


def yes(x):
    return str(x).strip().lower() in ("yes", "y", "1", "true", "да")


def mean(xs):
    xs = [x for x in xs if x is not None]
    return sum(xs) / len(xs) if xs else None


def se(xs):
    xs = [x for x in xs if x is not None]
    if len(xs) < 2:
        return None
    m = sum(xs) / len(xs)
    return math.sqrt(sum((x - m) ** 2 for x in xs) / (len(xs) - 1)) / math.sqrt(len(xs))


def majority(flags):
    flags = [f for f in flags if f is not None]
    return bool(flags) and sum(1 for f in flags if f) * 2 > len(flags)


def parse_defects(cell):
    out = []
    for part in re.split(r"[;\s]+", (cell or "").strip()):
        if not part:
            continue
        m = DEFECT_RE.match(part)
        if not m:
            raise ValueError(f"bad defect code {part!r}: use D01..D13 with :m, :M or :R, e.g. D05:M")
        out.append((m.group(1), m.group(2)))
    return out


def read_scores(path):
    with open(path, encoding="utf-8-sig", newline="") as f:
        r = csv.DictReader(f)
        missing = [c for c in COLUMNS if c not in (r.fieldnames or [])]
        if missing:
            raise ValueError("score sheet is missing columns: " + ", ".join(missing))
        return [row for row in r if (row.get("blind_id") or "").strip()]


def journal_costs(path, prefix):
    """Sum costUsd and seconds of attempt events per benchmark task id."""
    cost, secs = defaultdict(float), defaultdict(float)
    if not path or not os.path.exists(path):
        return cost, secs, False
    with open(path, encoding="utf-8") as f:
        for line in f:
            try:
                ev = json.loads(line)
            except ValueError:
                continue
            kind = ev.get("event") or ev.get("type")
            task = ev.get("task") or ev.get("taskId") or ""
            if kind == "attempt" and task.startswith(prefix):
                cost[task] += float(ev.get("costUsd") or 0)
                secs[task] += float(ev.get("seconds") or 0)
    return cost, secs, True


def take_record(rows, chars, scene):
    """Average the judges' rows of one take (all rounds) into components and usable flags."""
    rec = {"judges": sorted({r["judge"] for r in rows})}
    comp = defaultdict(list)
    same = {c: [] for c in chars}
    usable, reject_votes, words = [], defaultdict(int), []
    for r in rows:
        if r["round"] == "picture":
            for c in chars:
                sp = r.get(f"{c}_same_person", "")
                same[c].append(yes(sp) if sp.strip() else None)
                for k, name in (("likeness", "likeness"), ("realism", "realism"), ("appeal", "appeal"),
                                ("memorable", "memorable")):
                    comp[name].append(fnum(r.get(f"{c}_{k}")))
                errs = [fnum(r.get(f"{c}_wardrobe_errors")), fnum(r.get(f"{c}_marks_errors"))]
                if any(e is not None for e in errs):
                    comp["wardrobe"].append(max(1.0, 5.0 - 2.0 * sum(e or 0 for e in errs)))
            for k, name in (("micro_details", "micro"), ("motion", "motion"), ("camera", "camera"),
                            ("lighting", "lighting")):
                comp[name].append(fnum(r.get(k)))
            ds = parse_defects(r.get("defects"))
            comp["artifacts"].append(max(1.0, 5.0 - sum(DEFECT_PENALTY[s] for _, s in ds)))
            for code, s in ds:
                if s == "R":
                    reject_votes[code] += 1
            usable.append(yes(r.get("usable")))
            comp["overall"].append(fnum(r.get("overall")))
        elif r["round"] == "audio":
            a = [fnum(r.get(k)) for k in ("lip_sync", "voice_fit", "pronunciation")]
            if any(x is not None for x in a):
                comp["audio"].append(mean(a))
            w = r.get("words_all_present", "")
            words.append(yes(w) if w.strip() else None)
    n_pic = sum(1 for r in rows if r["round"] == "picture")
    rec["components"] = {k: mean(v) for k, v in comp.items() if mean(v) is not None}
    rec["sameMajority"] = {c: majority(v) for c, v in same.items()}
    rec["usableMajority"] = majority(usable)
    rec["rejectDefects"] = sorted(c for c, n in reject_votes.items() if n * 2 > n_pic)
    rec["wordsMajority"] = majority(words) if any(w is not None for w in words) else None
    return rec


def quality_index(components, weights):
    used = {k: w for k, w in weights.items() if components.get(k) is not None}
    if not used:
        return None
    tot = sum(used.values())
    v = sum(components[k] * w for k, w in used.items()) / tot
    return round((v - 1.0) / 4.0 * 100.0, 1)


def plan_table(rows, key):
    """Plan round: mean of the three plan scores per planner (and per scene); failed or missing plans counted."""
    per = defaultdict(lambda: {"scores": defaultdict(list), "scenes": set(), "failed": 0})
    for v in key.values():
        if v.get("round") == "plan" and v.get("status") == "failed":
            per[v["pipeline"]]["failed"] += 1
    for r in rows:
        k = key.get(r["blind_id"].strip()) or {}
        if k.get("round") != "plan":
            continue
        d = per[k["pipeline"]]
        d["scenes"].add(k["scene"])
        for c in ("plan_fidelity", "plan_cinematic", "plan_producible"):
            if fnum(r.get(c)) is not None:
                d["scores"][c].append(fnum(r.get(c)))
    out = []
    for planner, d in sorted(per.items()):
        m = {c: mean(v) for c, v in d["scores"].items()}
        allv = [x for v in d["scores"].values() for x in v]
        out.append({"planner": planner, "scenesScored": len(d["scenes"]), "failed": d["failed"],
                    "fidelity": m.get("plan_fidelity"), "cinematic": m.get("plan_cinematic"),
                    "producible": m.get("plan_producible"), "mean": mean(allv), "se": se(allv)})
    return out


def aggregate(rows, key, metrics_loader=None, journal=None, weights=None, scene_chars=None):
    weights = weights or DEFAULT_WEIGHTS
    scene_chars = scene_chars or {"dialogue": ["mira"], "action": ["aren"], "wide": ["aren", "mira"]}
    by_take = defaultdict(list)
    for r in rows:
        k = key.get(r["blind_id"].strip())
        if not k:
            raise ValueError("blind id not in the key: " + r["blind_id"])
        if k.get("calibration") or k.get("round") == "plan":
            continue
        by_take[(k["pipeline"], k["scene"], int(k["take"]))].append(r)
    failed = [(v["pipeline"], v["scene"], int(v["take"])) for v in key.values()
              if v.get("status") == "failed" and v.get("round") != "plan"]
    plans = plan_table(rows, key)
    cost, secs, have_journal = journal or (defaultdict(float), defaultdict(float), False)
    takes = {}
    for (p, s, t), rws in by_take.items():
        rec = take_record(rws, scene_chars[s], s)
        m = metrics_loader(p, s, t) if metrics_loader else None
        sync_ok, word_ok = True, True
        if s == "dialogue":
            clip = next((c for c in (m or {}).get("clips", []) if c.get("variant") == p), None)
            sync = (clip or {}).get("sync")
            sync_ok = bool(sync and sync.get("keep"))
            if clip and clip.get("stt") is not None:
                word_ok = clip["stt"].get("wordRecall") == 1.0 or bool(rec["wordsMajority"])
        rec["syncKeep"] = sync_ok if s == "dialogue" else None
        rec["usable"] = (rec["usableMajority"] and not rec["rejectDefects"] and all(rec["sameMajority"].values())
                         and sync_ok and word_ok)
        rec["qualityIndex"] = quality_index(rec["components"], weights)
        rec["auto"] = m and {"keyframe": m.get("keyframe"),
                             "clip": next((c for c in m.get("clips", []) if c.get("variant") == p), None)}
        takes[(p, s, t)] = rec
    for f in failed:
        takes.setdefault(f, {"usable": False, "qualityIndex": None, "failed": True})

    def spend(p, s):
        base = p.split("+")[0]
        tot_c, tot_s = 0.0, 0.0
        for task, c in cost.items():
            parts = task.split("/")
            name = parts[-1] if parts else ""
            if name.startswith(f"{base}-{s}-") or (base in ("B", "C", "D", "C-prime", "D-prime") and name.startswith(f"BCD-{s}-")) \
                    or (p.endswith("+LS") and name.startswith(f"{base}-LS-{s}-")):
                tot_c += c
                tot_s += secs.get(task, 0.0)
        return tot_c, tot_s

    cells = {}
    for (p, s, t), rec in takes.items():
        cells.setdefault((p, s), []).append(rec)
    out_cells = []
    for (p, s), recs in sorted(cells.items()):
        qis = [r.get("qualityIndex") for r in recs]
        usable = sum(1 for r in recs if r.get("usable"))
        c, sec = spend(p, s)
        comps = defaultdict(list)
        for r in recs:
            for k, v in (r.get("components") or {}).items():
                comps[k].append(v)
        out_cells.append({"pipeline": p, "scene": s, "takes": len(recs), "usable": usable,
                          "failed": sum(1 for r in recs if r.get("failed")),
                          "qualityMean": mean(qis), "qualitySE": se(qis),
                          "qualityBest": max([q for q in qis if q is not None], default=None),
                          "components": {k: round(mean(v), 2) for k, v in comps.items()},
                          "costUsd": round(c, 4) if have_journal else None,
                          "costPerUsableClip": (round(c / usable, 4) if usable and have_journal else None),
                          "secondsPerUsableClip": (round(sec / usable, 1) if usable and have_journal else None)})
    per_pipe = defaultdict(list)
    for (p, s, t), rec in takes.items():
        per_pipe[p].append(rec)
    pipes = []
    for p, recs in sorted(per_pipe.items()):
        qis = [r.get("qualityIndex") for r in recs]
        usable = sum(1 for r in recs if r.get("usable"))
        c = sum(cell["costUsd"] or 0 for cell in out_cells if cell["pipeline"] == p)
        pipes.append({"pipeline": p, "takes": len(recs), "usable": usable, "qualityMean": mean(qis), "qualitySE": se(qis),
                      "costUsd": round(c, 4) if have_journal else None,
                      "costPerUsableClip": round(c / usable, 4) if usable and have_journal else None,
                      "everySceneUsable": all(any(r.get("usable") for (pp, s, t), r in takes.items() if pp == p and s == sc)
                                              for sc in scene_chars)})
    ties = []
    for i, a in enumerate(pipes):
        for b in pipes[i + 1:]:
            if None in (a["qualityMean"], b["qualityMean"], a["qualitySE"], b["qualitySE"]):
                continue
            margin = 2 * math.sqrt(a["qualitySE"] ** 2 + b["qualitySE"] ** 2)
            if abs(a["qualityMean"] - b["qualityMean"]) < margin:
                ties.append([a["pipeline"], b["pipeline"], round(margin, 1)])
    cand = [x for x in pipes if x["qualityMean"] is not None and x["costPerUsableClip"] is not None]
    pareto = [x["pipeline"] for x in cand
              if not any(y["qualityMean"] >= x["qualityMean"] and y["costPerUsableClip"] <= x["costPerUsableClip"]
                         and (y["qualityMean"] > x["qualityMean"] or y["costPerUsableClip"] < x["costPerUsableClip"])
                         for y in cand)]
    spread = defaultdict(list)
    by_clip = defaultdict(list)
    for r in rows:
        by_clip[r["blind_id"]].append(r)
    for bid, rws in by_clip.items():
        for col in ("overall", "motion", "lighting", "micro_details", "aren_realism", "mira_realism", "lip_sync"):
            v = [fnum(r.get(col)) for r in rws if fnum(r.get(col)) is not None]
            if len(v) >= 2:
                m = sum(v) / len(v)
                spread[col].append(sum(abs(x - m) for x in v) / len(v))
    return {"weights": weights, "cells": out_cells, "pipelines": pipes, "ties": ties, "pareto": pareto, "plans": plans,
            "judgeSpread": {k: round(mean(v), 2) for k, v in spread.items()},
            "journalRead": have_journal,
            "takes": {f"{p}/{s}/t{t}": r for (p, s, t), r in sorted(takes.items())}}


def report_md(res):
    L = ["# 2026-12 film benchmark: results", "",
         "Generated by tools/aggregate.py. Quality index 0-100 from blind 1-5 scores (weights in rubric.md). "
         "Cost per usable clip = all spend / usable takes.", "",
         "| Pipeline | Takes | Usable | Quality mean (SE) | Cost USD | Cost per usable clip | Usable in every scene |",
         "|---|---|---|---|---|---|---|"]
    for p in res["pipelines"]:
        q = "n/a" if p["qualityMean"] is None else f"{p['qualityMean']:.1f} ({(p['qualitySE'] or 0):.1f})"
        L.append(f"| {p['pipeline']} | {p['takes']} | {p['usable']} | {q} | {p['costUsd']} | {p['costPerUsableClip']} | "
                 f"{'yes' if p['everySceneUsable'] else 'no'} |")
    L += ["", "| Pipeline | Scene | Takes | Usable | Quality mean | Best take | Cost per usable clip |", "|---|---|---|---|---|---|---|"]
    for c in res["cells"]:
        qm = "n/a" if c["qualityMean"] is None else f"{c['qualityMean']:.1f}"
        L.append(f"| {c['pipeline']} | {c['scene']} | {c['takes']} | {c['usable']} | {qm} | {c['qualityBest']} | "
                 f"{c['costPerUsableClip']} |")
    if res.get("plans"):
        L += ["", "| Planner | Scenes scored | Failed plans | Fidelity | Cinematic | Producible | Mean (SE) |",
              "|---|---|---|---|---|---|---|"]
        f = lambda x: "n/a" if x is None else f"{x:.2f}"  # noqa: E731
        for p in res["plans"]:
            L.append(f"| {p['planner']} | {p['scenesScored']} | {p['failed']} | {f(p['fidelity'])} | {f(p['cinematic'])} | "
                     f"{f(p['producible'])} | {f(p['mean'])} ({f(p['se'])}) |")
    L += ["", f"Ties (difference under 2 x combined SE): {res['ties'] or 'none'}",
          f"Pareto set (quality up, cost per usable clip down): {res['pareto'] or 'not computable'}",
          f"Judge spread (mean absolute deviation per clip): {res['judgeSpread']}",
          f"Journal read: {res['journalRead']}", ""]
    return "\n".join(L)


def main(argv):
    def arg(name, default=None):
        return argv[argv.index(name) + 1] if name in argv else default
    rows = read_scores(arg("--scores"))
    key = load_json(arg("--key"))["key"]
    jpath = arg("--journal")
    if jpath and jpath.startswith("STATE/"):
        from bench_common import STATE
        jpath = STATE + "/" + jpath[len("STATE/"):]
    journal = journal_costs(jpath, arg("--prefix", "rang-pepel/bench-2026-12-film/"))

    def loader(p, s, t):
        for v in key.values():
            if v.get("pipeline") == p and v.get("scene") == s and str(v.get("take")) == str(t) and v.get("metrics"):
                return load_json(v["metrics"]) if os.path.exists(v["metrics"]) else None
        return None
    res = aggregate(rows, key, loader, journal)
    out = arg("--out", bench_path("results"))
    os.makedirs(out, exist_ok=True)
    dump_json(os.path.join(out, "results.json"), res)
    with open(os.path.join(out, "REPORT.md"), "w", encoding="utf-8", newline="\n") as f:
        f.write(report_md(res))
    print("wrote", out, "pipelines:", [p["pipeline"] for p in res["pipelines"]], "pareto:", res["pareto"])
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
