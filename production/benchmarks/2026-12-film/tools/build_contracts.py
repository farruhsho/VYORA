"""build_contracts.py: write contracts.json (task-contract format 3) from scenes.json and pipelines.json.

One chain of tasks per pipeline x scene x take: keyframe -> video -> (lip sync) -> finish -> metrics; then the shared
blind, human scoring and aggregation tasks, and the planner track. Hosted tasks carry budgetUsd from tools/prices.py
(registry price first) and need a grant in production/authorizations.json; local tasks have budgetUsd 0.
Model keys are resolved against production/models/registry.json by providerModelId; unresolved keys are reported.
    python -I production/benchmarks/2026-12-film/tools/build_contracts.py [--with-variants] [--tier 720P|1080P] [--check]
--check builds in memory and compares with the committed contracts.json (exit 1 if they differ).
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from bench_common import (BENCH_ID, LAB, OUT_ROOT, PROJECT, REGISTRY, bench_path, dump_json, lab_abs,  # noqa: E402
                          load_json)
from prices import price  # noqa: E402

T = LAB + "/tools-series"
QC_PY = LAB + "/repos/lipsync-env/.venv/Scripts/python.exe"
COMFY_PY = LAB + "/comfyui/.venv/Scripts/python.exe"
BENCH_TOOLS = "{repo}/production/benchmarks/2026-12-film/tools"
RUN_LOCAL = BENCH_TOOLS + "/run_local.py"
CONTRACTS = "{repo}/production/benchmarks/2026-12-film/contracts.json"  # replaced per output file in main()


def local_recipe(task_id):
    """labScript for a local model stage: tools/run_local.py runs it with the lab's measured scripts."""
    return {"python": None, "script": RUN_LOCAL, "args": [CONTRACTS, task_id]}


ROUND_ID = {"720P": BENCH_ID}
  # the 720P round (and its variants superset) keeps the plain id; others get a suffix


def _tid(stage, name, tier="720P"):
    return f"{PROJECT}/{ROUND_ID.get(tier, BENCH_ID + '-' + tier)}/{stage}/{name}"


def resolve(model, registry, report):
    """Exact registry key for a stage model: match providerModelId (case-insensitive) or the proposed key."""
    want = model["proposedKey"]
    for m in (registry or {}).get("models", []):
        pmid = str(m.get("providerModelId", "")).lower()
        if m.get("key") == want or pmid in [x.lower() for x in model["match"]]:
            report.setdefault("resolved", {})[want] = m["key"]
            return m["key"], m
    unresolved = report.setdefault("unresolved", [])
    if want not in unresolved:
        unresolved.append(want)
    return want, None


def stage_cfg(pipes, name, stage):
    s = pipes[name]["stages"].get(stage)
    if isinstance(s, str) and s.startswith("same as "):
        return stage_cfg(pipes, s[len("same as "):], stage)
    if isinstance(s, dict) and "same" in s and "model" not in s:
        base = dict(stage_cfg(pipes, s["same"], stage))
        base.update({k: v for k, v in s.items() if k != "same"})
        return base
    if s is None and name.endswith("-prime"):
        return stage_cfg(pipes, name.split("-")[0], stage)
    return s


INCLUDE_BLOCKED = "--include-blocked" in sys.argv  # B-local and P3 once the hardware fits


def build(with_variants=False, tier="720P"):
    scenes = load_json(bench_path("scenes.json"))
    pipes = load_json(bench_path("pipelines.json"))
    registry = load_json(REGISTRY) if os.path.exists(REGISTRY) else None
    report = {"registry": REGISTRY if registry else None}
    # 720P is the main round. The 1080P round is a separate, complete round in its own folder (own keyframes, own
    # blind pack); the variants file is a superset of the 720P round, shares its takes and has its own blind pack.
    def tid(stage, name):  # noqa: F811  (ids of this round)
        return _tid(stage, name, tier)
    rnd = tier + ("-variants" if with_variants else "")
    GEN = OUT_ROOT if tier == "720P" else f"{OUT_ROOT}/{tier}"
    EVAL = GEN + ("/variants" if with_variants else "")
    common = scenes["common"]
    hosted = dict(common["generate"]["hosted"], resolution=tier)
    loc = common["generate"]["local"]
    kf = common["keyframe"]
    tasks = []
    freeze = tid("prep", "freeze-inputs")
    tasks.append({
        "id": freeze, "project": PROJECT, "kind": "prep", "skill": "production/skills/model-benchmark.md",
        "needs": {"task": "prep", "profile": "local-free", "model": None},
        "inputs": {"files": {"lock": "production/benchmarks/2026-12-film/inputs.lock.json"},
                   "params": {"command": ["python", "-I", BENCH_TOOLS + "/freeze_inputs.py", "--verify", "--out",
                                          GEN + "/inputs.verified.json"]}},
        "outputs": [GEN + "/inputs.verified.json"], "accept": [{"check": "exists"}],
        "budgetUsd": 0, "gpu": False, "dependsOn": []})

    names = [n for n, p in pipes["pipelines"].items() if p["enabled"] or (with_variants and n.endswith("-prime"))]
    report["skipped"] = [n for n in names if pipes["pipelines"][n].get("blockedBy") and not INCLUDE_BLOCKED]
    names = [n for n in names if n not in report["skipped"]]
    shared_keyframes = {}  # B, C, D start from the same Qwen-Image-3.0 keyframe of each take
    metric_ids, blind_entries = [], []
    for name in names:
        p = pipes["pipelines"][name]
        for sc in scenes["scenes"]:
            cell_kf = {}
            for k, seed in enumerate(common["seeds"][:common["takesPerScene"]], start=1):
                tag = f"{name}-{sc['id']}-t{k}"
                d = f"{GEN}/{name}/{sc['id']}/t{k}"
                meta = {"benchmark": "2026-12-film", "pipeline": name, "scene": sc["id"], "take": k, "seed": seed,
                        "noFallback": True}
                kcfg = stage_cfg(pipes["pipelines"], name, "keyframe")
                kkey, _ = resolve(kcfg["model"], registry, report)
                kpmid = kcfg["model"]["match"][0]
                share = kpmid == "qwen-image-3.0"
                kid = tid("keyframe", (f"BCD-{sc['id']}-t{k}" if share else tag))
                kout = (f"{GEN}/BCD/{sc['id']}/t{k}/keyframe.png" if share else d + "/keyframe.png")
                if kid not in shared_keyframes:
                    if kcfg["tool"] == "api":
                        pr = price(kpmid, "any", REGISTRY)
                        pin = price(kpmid, registry_path=REGISTRY, unit="image", include=["input image"])
                        usd = (round(pr["usd"] + len(sc["refs"]) * (pin["usd"] if pin else 0), 6) if pr else None)
                    else:
                        pr, pin, usd = {"usd": 0}, None, 0
                    t = {"id": kid, "project": PROJECT, "kind": "image.t2i", "skill": kcfg["skill"],
                         "needs": {"task": "image.t2i", "profile": kcfg["profile"], "model": kkey},
                         "inputs": {"files": {"refs": [lab_abs(r) for r in sc["refs"]]},
                                    "params": dict(meta, pipeline=("B,C,D" if share else name), prompt=sc["prompts"]["keyframe"],
                                                   w=kf["w"], h=kf["h"], negativePrompt=None, tool=kcfg["tool"],
                                                   how=kcfg["how"], priceSource=(pr or {}).get("source"),
                                                   priceNote=(("output image + %d input reference images at the listed 1K input rate; "
                                                               "the refs are 1088 px wide and no rate above 1K is listed" % len(sc["refs"]))
                                                              if kcfg["tool"] == "api" else None))},
                         "outputs": [kout], "accept": [{"check": "exists"}],
                         "budgetUsd": usd, "gpu": kcfg["gpu"], "dependsOn": [freeze]}
                    if kcfg["tool"] != "api":
                        t["inputs"]["params"]["labScript"] = local_recipe(kid)
                    else:  # qwen_cloud adapter: local images become data URLs; no prompt rewriting; one picture
                        t["inputs"]["params"].update(images=[lab_abs(r) for r in sc["refs"]], prompt_extend=False, n=1)
                    if kcfg.get("blockedBy") or p.get("blockedBy"):
                        t["inputs"]["params"]["blockedBy"] = p.get("blockedBy")
                    tasks.append(t)
                    shared_keyframes[kid] = t
                cell_kf[k] = (kid, kout)
            for k, seed in enumerate(common["seeds"][:common["takesPerScene"]], start=1):
                tag = f"{name}-{sc['id']}-t{k}"
                d = f"{GEN}/{name}/{sc['id']}/t{k}"
                meta = {"benchmark": "2026-12-film", "pipeline": name, "scene": sc["id"], "take": k, "seed": seed,
                        "noFallback": True}
                kid, kout = cell_kf[k]
                # video
                vcfg = stage_cfg(pipes["pipelines"], name, "video")
                vkey, _ = resolve(vcfg["model"], registry, report)
                vpmid = vcfg["model"]["match"][0]
                vid = tid("video", tag)
                raw = d + "/raw.mp4"
                if vcfg["tool"] == "api":
                    pr = price(vpmid, hosted["resolution"], REGISTRY)
                    usd = round(pr["usd"] * hosted["durationSec"], 6) if pr else None
                    params = dict(meta, prompt=sc["prompts"]["motion"], durationSec=hosted["durationSec"],
                                  tier=(pr or {}).get("tier"),  # exact registry tier text: the runner's estimate uses it
                                  resolution=hosted["resolution"], ratio=hosted["ratio"], audio=hosted["audio"],
                                  negativePrompt=None, promptRewrite="off", media={"first_frame": kout},
                                  mediaNote=("the keyframe is a local file; the qwen_cloud adapter accepts only "
                                             "http(s) or oss:// media today, so it must upload it first (change request)"),
                                  tool="api", priceSource=(pr or {}).get("source"))
                    accept = [{"check": "exists"}, {"check": "ffprobe", "minDurationSec": 2.9}]
                else:
                    usd = 0
                    params = dict(meta, prompt=sc["prompts"]["motion"], image=kout, w=loc["w"], h=loc["h"],
                                  n=loc["frames"], steps=loc["steps"], cfg=loc["cfg"], shift=loc["shift"],
                                  sampler=loc["sampler"], scheduler=loc["scheduler"], loras=loc["loras"],
                                  tool="comfyui", how=vcfg["how"], batchKey=f"{name}-{sc['id']}",
                                  labScript=local_recipe(vid))
                    accept = [{"check": "exists"},
                              {"check": "ffprobe", "minDurationSec": 2.9, "width": loc["w"], "height": loc["h"]}]
                tasks.append({"id": vid, "project": PROJECT, "kind": "video.i2v", "skill": vcfg["skill"],
                              "needs": {"task": "video.i2v", "profile": vcfg["profile"], "model": vkey},
                              "inputs": {"files": {"firstFrame": kout}, "params": params},
                              "outputs": [raw], "accept": accept, "budgetUsd": usd, "gpu": vcfg["gpu"],
                              # only its own take's keyframe: one refused keyframe must not take down the
                              # other takes of the scene (review finding); batchKey still groups local runs
                              "dependsOn": [kid]})
                delivered = []
                lip = sc["audio"].get("lipVisible")
                local_video = vcfg["tool"] != "api"
                # lip sync (dialogue): A, B, B-local deliver the lip-synced clip; C and D also get a +LS variant
                if lip:
                    lcfg = stage_cfg(pipes["pipelines"], name, "lipsync") or stage_cfg(pipes["pipelines"], "A", "lipsync")
                    lkey, _ = resolve(lcfg["model"], registry, report)
                    variant = name if local_video else f"{name}+LS"
                    lid = tid("lipsync", (tag if local_video else f"{name}-LS-{sc['id']}-t{k}"))
                    lout = d + ("/lips_1080.mp4" if local_video else "/ls_lips_1080.mp4")
                    tasks.append({
                        "id": lid, "project": PROJECT, "kind": "lipsync", "skill": "production/skills/voice-and-lipsync.md",
                        "needs": {"task": "lipsync", "profile": "local-free", "model": lkey},
                        "inputs": {"files": {"video": raw, "voice": lab_abs(sc["audio"]["voiceWav"])},
                                   "params": dict(meta, variant=variant, tool="python",
                                                  how=lcfg["how"], talkMode=sc["audio"].get("talkMode", "default"),
                                                  voiceAtSec=sc["audio"]["voiceAt"],
                                                  padVoice="ffmpeg -af adelay=%d:all=1 so the line starts at voiceAt"
                                                           % int(round(sc["audio"]["voiceAt"] * 1000)),
                                                  conform=(None if local_video else
                                                           "ffmpeg -vf crop=704:1280,fps=24 (720x1280 -> 704x1280) before talk.sh"),
                                                  stopComfyUiFirst=True, labScript=local_recipe(lid))},
                        "outputs": [lout],
                        "accept": [{"check": "exists"},
                                   {"check": "ffprobe", "minDurationSec": 2.9, "width": 1080, "height": 1920}],
                        "budgetUsd": 0, "gpu": True, "dependsOn": [vid]})
                    delivered.append({"variant": variant, "file": lout, "task": lid})
                # finish: everything that is not already delivered by talk.sh
                if not (lip and local_video):
                    fid = tid("finish", tag)
                    fout = d + "/final_1080.mp4"
                    conform = None if local_video else "ffmpeg -vf crop=704:1280,fps=24 (from 720x1280) before finish_1080.sh; audio kept"
                    if not local_video and hosted["resolution"] == "1080P":
                        conform = "1080P tier: ffmpeg -vf scale=1080:1920,fps=24 only, no finish_1080.sh sharpening; audio kept"
                    tasks.append({
                        "id": fid, "project": PROJECT, "kind": "render", "skill": "production/skills/edit.md",
                        "needs": {"task": "render", "profile": "local-free", "model": None},
                        "inputs": {"files": {"video": raw},
                                   "params": dict(meta, tool="ffmpeg", conform=conform,
                                                  command=["python", "-I", RUN_LOCAL, CONTRACTS, fid])},
                        "outputs": [fout],
                        "accept": [{"check": "exists"},
                                   {"check": "ffprobe", "minDurationSec": 2.9, "width": 1080, "height": 1920}],
                        "budgetUsd": 0, "gpu": False, "dependsOn": [vid]})
                    delivered.insert(0, {"variant": name, "file": fout, "task": fid,
                                         "nativeAudio": bool(not local_video and hosted["audio"])})
                # metrics per take (CPU, plus SyncNet on the dialogue scene)
                mid = tid("metrics", tag)
                mout = d + "/metrics.json"
                tasks.append({
                    "id": mid, "project": PROJECT, "kind": "qc", "skill": "production/skills/identity-qc.md",
                    "needs": {"task": "qc", "profile": "local-free", "model": None},
                    "inputs": {"files": {"keyframe": kout, "raw": raw},
                               "params": dict(meta, command=["python", "-I", BENCH_TOOLS + "/metrics.py", "--scene", sc["id"],
                                                             "--keyframe", kout, "--raw", raw, "--out", mout, "--pipeline", name, "--take", str(k)]
                                              + sum([["--clip", f"{x['variant']}={x['file']}"] for x in delivered], []),
                                              interpreterForLabScripts=QC_PY)},
                    "outputs": [mout],
                    "accept": [{"check": "exists"},
                               {"check": "json_schema", "schema": "production/benchmarks/2026-12-film/metrics.schema.json"}],
                    "budgetUsd": 0, "gpu": bool(lip), "dependsOn": [x["task"] for x in delivered]})
                metric_ids.append(mid)
                for x in delivered:
                    blind_entries.append({"pipeline": x["variant"], "scene": sc["id"], "take": k, "file": x["file"],
                                          "metrics": mout, "nativeAudio": x.get("nativeAudio", False)})

    manifest = EVAL + "/manifest.json"
    blind = tid("prep", "blind-" + rnd)
    judging = []
    judging.append({
        "id": blind, "project": PROJECT, "kind": "prep", "skill": "production/skills/model-benchmark.md",
        "needs": {"task": "prep", "profile": "local-free", "model": None},
        "inputs": {"files": {"manifest": manifest},
                   "params": {"command": ["python", "-I", BENCH_TOOLS + "/blind.py", "--manifest", manifest,
                                          "--out", EVAL + "/blind", "--judges", "3", "--contracts",
                                          "{repo}/production/benchmarks/2026-12-film/contracts.judging.json"],
                              "manifestEntries": blind_entries,
                              "calibration": [{"pipeline": "PROD", "scene": "action", "take": 0,
                                               "file": lab_abs("episodes/rang-pepel/e01/clips/s01a_k2_w2/s01a_k2_w2.mp4"),
                                               "note": "raw 704x1280 production select; blind.py conforms it like every clip"}]}},
        "outputs": [EVAL + "/blind/judge_pack.json", EVAL + "/blind/SEALED_key.json"],
        "accept": [{"check": "exists"}], "budgetUsd": 0, "gpu": False, "dependsOn": [],
        "notes": "run after the generation file has finished (done, failed or refused): it collects what exists and "
                 "lists missing takes as failed"})

    # planner track: same scene brief to each planner; blind text rating against the existing plan (P0)
    plan_ids = []
    in_ceiling, out_ceiling = 4000, 8000  # token ceilings per call, thinking included; the journal records real use
    for pname in (["P1", "P2", "P3"] if tier == "720P" and not with_variants else []):  # planners run once
        pl = pipes["planners"][pname]
        if pl.get("blockedBy") and not INCLUDE_BLOCKED:
            report["skipped"].append(pname)
            continue
        pkey, _ = resolve(pl["model"], registry, report)
        for sc in scenes["scenes"]:
            pid = tid("plan", f"{pname}-{sc['id']}")
            pr = {"usd": 0}
            if pl["hosted"]:
                pi = price(pl["model"]["match"][0], registry_path=REGISTRY, unit="1M_input_tokens", include=["singapore"])
                po = price(pl["model"]["match"][0], registry_path=REGISTRY, unit="1M_output_tokens", include=["singapore"])
                pr = ({"usd": round(in_ceiling / 1e6 * pi["usd"] + out_ceiling / 1e6 * po["usd"], 6),
                       "source": pi["source"], "in": pi["usd"], "out": po["usd"]} if pi and po else None)
            tasks.append({
                "id": pid, "project": PROJECT, "kind": "text.screenplay", "skill": "production/skills/shot-list.md",
                "needs": {"task": "text.screenplay", "profile": pl["profile"], "model": pkey},
                "inputs": {"files": {"prompt": f"production/benchmarks/2026-12-film/planner_briefs/{sc['id']}.md"},
                           "params": {"benchmark": "2026-12-film", "planner": pname, "scene": sc["id"],
                                      "noFallback": True, "maxInputTokensCeiling": in_ceiling,
                                      # thinking is on by default for qwen4-max and billed as output: cap it
                                      # explicitly so answer + chain of thought stay within out_ceiling
                                      "maxTokens": out_ceiling // 2, "thinkingBudget": out_ceiling // 2,
                                      "temperature": None, "reasoningEffort": None,
                                      "priceSource": (pr or {}).get("source"),
                                      "budgetBasis": ("ceiling: %d input tokens at $%s/1M + %d output tokens at $%s/1M "
                                                      "(Singapore international)" % (in_ceiling, pr["in"], out_ceiling, pr["out"])
                                                      if pr and pl["hosted"] else None),
                                      "blockedBy": pl.get("blockedBy") or (None if pr else
                                                   "no verified price in the registry: the runner must refuse until it has one and a grant covers it")}},
                "outputs": [f"{EVAL}/plans/{pname}/{sc['id']}.json"],
                "accept": [{"check": "exists"},
                           {"check": "json_schema", "schema": "production/benchmarks/2026-12-film/plan.schema.json"}],
                "budgetUsd": (pr["usd"] if pr else None),
                "gpu": not pl["hosted"], "dependsOn": [freeze]})
            plan_ids.append(pid)

    if plan_ids:  # the plan round goes into the same blind pack
        bt = judging[0]
        bt["inputs"]["params"]["command"] += ["--plans", EVAL + "/plans",
                                              "--plans-p0", "{repo}/production/benchmarks/2026-12-film/plans_P0",
                                              "--planners", ",".join(sorted({i.rsplit("/", 1)[1].split("-")[0]
                                                                             for i in plan_ids}))]
    human = tid("qc", "human-scores-" + rnd)
    judging.append({
        "id": human, "project": PROJECT, "kind": "qc", "skill": "production/skills/model-benchmark.md",
        "needs": {"task": "qc", "profile": "local-free", "model": None},
        "inputs": {"files": {"pack": EVAL + "/blind/judge_pack.json",
                             "rubric": "production/benchmarks/2026-12-film/rubric.md",
                             "template": "production/benchmarks/2026-12-film/score_sheet.csv"},
                   "params": {"judges": 3, "rounds": ["picture", "audio", "plan"], "adapter": "none"}},
        "outputs": [EVAL + "/scores/score_sheet.csv"],
        "accept": [{"check": "human", "what": "three judges, at least one native Russian speaker, each score every blind "
                                               "clip of judge_pack.json in their own play order with rubric.md, into "
                                               "copies of score_sheet.csv, merged into scores/score_sheet.csv; nobody "
                                               "opens SEALED_key.json before the merge"}],
        "budgetUsd": 0, "gpu": False, "dependsOn": [blind]})
    agg = tid("qc", "aggregate-" + rnd)
    judging.append({
        "id": agg, "project": PROJECT, "kind": "qc", "skill": "production/skills/model-benchmark.md",
        "needs": {"task": "qc", "profile": "local-free", "model": None},
        "inputs": {"files": {"scores": EVAL + "/scores/score_sheet.csv", "key": EVAL + "/blind/SEALED_key.json"},
                   "params": {"command": ["python", "-I", BENCH_TOOLS + "/aggregate.py", "--scores",
                                          EVAL + "/scores/score_sheet.csv", "--key", EVAL + "/blind/SEALED_key.json",
                                          "--journal", "{state}/journal.jsonl", "--out", EVAL + "/results",
                                          "--prefix", tid("x", "x").rsplit("/", 2)[0] + "/"]}},
        "outputs": [EVAL + "/results/results.json", EVAL + "/results/REPORT.md"],
        "accept": [{"check": "exists"}, {"check": "human", "what": "the founder reads REPORT.md and picks the "
                                                                    "cost-quality combination"}],
        "budgetUsd": 0, "gpu": False, "dependsOn": [human]})

    data = {"schemaVersion": 1, "project": PROJECT, "tasks": tasks}
    judge = {"schemaVersion": 1, "project": PROJECT, "tasks": judging}
    return data, judge, report


def out_names(tier, variants):
    base = "contracts" if tier == "720P" and not variants else f"contracts.{tier}{'.variants' if variants else ''}"
    return bench_path(base + ".json"), bench_path(base + ".judging.json")


def main(argv):
    tier = argv[argv.index("--tier") + 1] if "--tier" in argv else "720P"
    variants = "--with-variants" in argv
    data, judge, report = build(variants, tier)
    out, jout = out_names(tier, variants)
    if os.path.basename(out) != "contracts.json":
        fix = lambda d: json.loads(json.dumps(d, ensure_ascii=False).replace(  # noqa: E731
            "2026-12-film/contracts.json", "2026-12-film/" + os.path.basename(out)).replace(
            "2026-12-film/contracts.judging.json", "2026-12-film/" + os.path.basename(jout)))
        data, judge = fix(data), fix(judge)
    if "--check" in argv:
        bad = [p for p, d in ((out, data), (jout, judge))
               if not (os.path.exists(p) and load_json(p) == json.loads(json.dumps(d, ensure_ascii=False)))]
        print("contracts up to date" if not bad else "differs from a fresh build: " + ", ".join(bad))
        return 1 if bad else 0
    dump_json(out, data)
    dump_json(jout, judge)
    hosted = [t for t in data["tasks"] if t["budgetUsd"] not in (0, None)]
    print("wrote", out, "tasks:", len(data["tasks"]), "priced:", len(hosted),
          "sum budgetUsd:", round(sum(t["budgetUsd"] for t in hosted), 6),
          "unpriced hosted:", [t["id"] for t in data["tasks"] if t["budgetUsd"] is None])
    print("wrote", jout, "tasks:", len(judge["tasks"]))
    print("registry:", report.get("registry"), "resolved:", report.get("resolved", {}), "unresolved:",
          report.get("unresolved", []), "skipped (blocked):", report.get("skipped", []))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
