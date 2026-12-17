"""Tests of the 2026-12 film benchmark plan. Standard library only, no GPU, no network, no paid call.

python -I production/benchmarks/2026-12-film/tools/test_bench.py -v

Synthetic score sheets, keys and journals below are test data (is_test) and never touch the lab folders.
"""
import csv
import json
import os
import random
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from bench_common import REGISTRY, REPO, bench_path, load_json  # noqa: E402
import aggregate  # noqa: E402
import blind  # noqa: E402
import make_planner_briefs  # noqa: E402
import metrics  # noqa: E402
import prices  # noqa: E402
import run_local  # noqa: E402

sys.path.insert(0, os.path.join(REPO, "production"))
from dastovia_production import budget as dp_budget  # noqa: E402
from dastovia_production import schema as dp_schema  # noqa: E402

ROUNDS = {"contracts.json": "720P", "contracts.1080P.json": "1080P", "contracts.720P.variants.json": "720P"}
IS_TEST = True  # every synthetic record in this file is test data


def registry():
    return {m["key"]: m for m in load_json(REGISTRY)["models"]}


class ScoreSheet(unittest.TestCase):
    def test_header_matches_aggregate(self):
        with open(bench_path("score_sheet.csv"), encoding="utf-8-sig", newline="") as f:
            rows = list(csv.reader(f))
        self.assertEqual(rows[0], aggregate.COLUMNS)
        self.assertEqual([r for r in rows[1:] if any(c.strip() for c in r)], [], "the template must be empty")


class Contracts(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.reg = registry()
        cls.scenes = load_json(bench_path("scenes.json"))
        cls.pipes = load_json(bench_path("pipelines.json"))
        cls.docs = {n: load_json(bench_path(n)) for n in ROUNDS}

    def test_ids_unique_and_dependencies_inside_the_file(self):
        for name, doc in self.docs.items():
            ids = [t["id"] for t in doc["tasks"]]
            self.assertEqual(len(ids), len(set(ids)), name)
            for t in doc["tasks"]:
                for d in t["dependsOn"]:
                    self.assertIn(d, ids, f"{name}: {t['id']} depends on a missing {d}")

    def test_every_model_key_exists_and_hosted_tasks_carry_budgets(self):
        for name, doc in self.docs.items():
            for t in doc["tasks"]:
                model = (t.get("needs") or {}).get("model")
                if not model:
                    self.assertEqual(t["budgetUsd"], 0, t["id"])
                    continue
                self.assertIn(model, self.reg, f"{t['id']}: {model} not in the registry")
                kind = self.reg[model]["runtime"]["kind"]
                if kind == "api":
                    self.assertFalse(t["gpu"], t["id"])
                    self.assertIsNotNone(t["budgetUsd"], t["id"])
                    self.assertGreater(t["budgetUsd"], 0, t["id"])
                    self.assertEqual(t["needs"]["profile"], "qwen-cloud", t["id"])
                    self.assertTrue(t["inputs"]["params"].get("noFallback"), t["id"])
                else:
                    self.assertEqual(t["budgetUsd"], 0, t["id"])

    def test_three_takes_per_pipeline_and_scene(self):
        takes = self.scenes["common"]["takesPerScene"]
        self.assertGreaterEqual(takes, 3)
        for name, doc in self.docs.items():
            videos = [t for t in doc["tasks"] if t["kind"].startswith("video.")]
            cells = {}
            for t in videos:
                p = t["inputs"]["params"]
                cells.setdefault((p["pipeline"], p["scene"]), set()).add(p["take"])
            expected = [n for n, p in self.pipes["pipelines"].items()
                        if (p["enabled"] or (name.endswith("variants.json") and n.endswith("-prime")))
                        and not p.get("blockedBy")]
            for n in expected:
                for sc in self.scenes["scenes"]:
                    self.assertEqual(cells.get((n, sc["id"])), set(range(1, takes + 1)), f"{name}: {n}/{sc['id']}")
            for t in videos:  # every take has its metrics task
                tag = t["id"].rsplit("/", 1)[1]
                self.assertTrue(any(x["id"].endswith("/metrics/" + tag) for x in doc["tasks"]), f"{name}: {tag}")

    def test_fair_inputs(self):
        doc = self.docs["contracts.json"]
        for sc in self.scenes["scenes"]:
            vids = [t for t in doc["tasks"] if t["kind"].startswith("video.") and t["inputs"]["params"]["scene"] == sc["id"]]
            self.assertEqual({t["inputs"]["params"]["prompt"] for t in vids}, {sc["prompts"]["motion"]})
            kfs = [t for t in doc["tasks"] if t["kind"] == "image.t2i" and t["inputs"]["params"]["scene"] == sc["id"]]
            self.assertEqual({t["inputs"]["params"]["prompt"] for t in kfs}, {sc["prompts"]["keyframe"]})
            for t in kfs:
                self.assertLessEqual(len(t["inputs"]["files"]["refs"]), 3)
            for k in range(1, 4):
                take = [t for t in vids if t["inputs"]["params"]["take"] == k]
                self.assertEqual({t["inputs"]["params"]["seed"] for t in take}, {k})
                bcd = [t for t in take if t["inputs"]["params"]["pipeline"] in ("B", "C", "D")]
                shared = f"/keyframe/BCD-{sc['id']}-t{k}"
                for t in bcd:
                    self.assertTrue(any(d.endswith(shared) for d in t["dependsOn"]), t["id"])

    def test_budgets_match_cost_md(self):
        sums = {n: round(sum(t["budgetUsd"] for t in d["tasks"]), 6) for n, d in self.docs.items()}
        self.assertAlmostEqual(sums["contracts.json"], 5.88636, places=6)
        self.assertAlmostEqual(sums["contracts.1080P.json"], 11.151, places=6)
        self.assertAlmostEqual(sums["contracts.720P.variants.json"], 13.311, places=6)
        with open(bench_path("cost.md"), encoding="utf-8") as f:
            text = f.read()
        for figure in ("$5.88636", "$11.151", "$13.311"):
            self.assertIn(figure, text)

    def test_runner_estimate_never_exceeds_task_budget(self):
        """The runner refuses a call whose estimate is above budgetUsd: check with its own estimator."""
        for name, doc in self.docs.items():
            for t in doc["tasks"]:
                model = (t.get("needs") or {}).get("model")
                if not model or self.reg[model]["runtime"]["kind"] != "api":
                    continue
                params = dict(t["inputs"]["params"])
                prompt = params.pop("prompt", None)
                if prompt is None and "prompt" in t["inputs"]["files"]:
                    with open(os.path.join(REPO, t["inputs"]["files"]["prompt"]), encoding="utf-8") as f:
                        prompt = f.read()
                req = {"prompt": prompt or "", "system": None, "maxTokens": params.get("maxTokens"), "params": params}
                est, detail = dp_budget.estimate_cost(self.reg[model], req)
                self.assertIsNotNone(est, f"{t['id']}: {detail}")
                self.assertLessEqual(est, t["budgetUsd"] + 1e-9, f"{name} {t['id']}: estimate {est} {detail}")

    def test_judging_files_do_not_wait_for_generation(self):
        for name in ROUNDS:
            j = load_json(bench_path(name.replace(".json", ".judging.json")))
            ids = {t["id"] for t in j["tasks"]}
            self.assertEqual(len(j["tasks"]), 3)
            for t in j["tasks"]:
                self.assertTrue(set(t["dependsOn"]) <= ids, t["id"])

    def test_no_secret_in_any_file(self):
        for n in list(ROUNDS) + ["pipelines.json", "scenes.json", "cost.md", "README.md"]:
            p = bench_path(n)
            if os.path.exists(p):
                with open(p, encoding="utf-8") as f:
                    text = f.read()
                self.assertNotRegex(text, r"sk-[A-Za-z0-9]{16,}", n)


class Aggregate(unittest.TestCase):
    def rows_for(self, bid, scene, chars, usable="yes", same="yes", defects="", score="4"):
        r = {c: "" for c in aggregate.COLUMNS}
        r.update(round="picture", scene=scene, blind_id=bid, watched_full="yes", micro_details=score, motion=score,
                 camera=score, lighting=score, defects=defects, overall=score, usable=usable)
        for c in chars:
            r.update({f"{c}_same_person": same, f"{c}_likeness": score, f"{c}_realism": score, f"{c}_appeal": score,
                      f"{c}_memorable": score, f"{c}_wardrobe_errors": "0", f"{c}_marks_errors": "0"})
        return [dict(r, judge=j) for j in ("J1", "J2", "J3")]

    def test_usable_cost_per_usable_and_pareto(self):
        key, rows = {}, []
        plan = {("XP", 1): dict(score="4"), ("XP", 2): dict(score="4"), ("XP", 3): dict(usable="no", score="2"),
                ("YP", 1): dict(score="5"), ("YP", 2): dict(defects="D05:R", score="5"), ("YP", 3): dict(same="no")}
        for (p, t), kw in plan.items():
            bid = f"{p}{t}"
            key[bid] = {"pipeline": p, "scene": "action", "take": t, "round": "picture", "status": "ok", "is_test": IS_TEST}
            rows += self.rows_for(bid, "action", ["aren"], **kw)
        key["PROD"] = {"pipeline": "PROD", "scene": "action", "take": 0, "round": "picture", "status": "ok",
                       "calibration": True}
        rows += self.rows_for("PROD", "action", ["aren"])
        key["failed:ZP/action/t1"] = {"pipeline": "ZP", "scene": "action", "take": 1, "status": "failed"}
        cost = {"rang-pepel/bench-test/video/XP-action-t1": 0.30, "rang-pepel/bench-test/video/XP-action-t2": 0.30,
                "rang-pepel/bench-test/video/XP-action-t3": 0.30, "rang-pepel/bench-test/video/YP-action-t1": 0.10,
                "rang-pepel/bench-test/video/YP-action-t2": 0.10, "rang-pepel/bench-test/video/YP-action-t3": 0.10}
        res = aggregate.aggregate(rows, key, None, (cost, {k: 60.0 for k in cost}, True),
                                  scene_chars={"action": ["aren"]})
        pipes = {p["pipeline"]: p for p in res["pipelines"]}
        self.assertNotIn("PROD", pipes, "the calibration clip is never counted")
        self.assertEqual(pipes["XP"]["usable"], 2)
        self.assertEqual(pipes["YP"]["usable"], 1, "an R defect by majority and a same_person=no majority reject")
        self.assertAlmostEqual(pipes["XP"]["costPerUsableClip"], 0.45)
        self.assertAlmostEqual(pipes["YP"]["costPerUsableClip"], 0.30)
        self.assertEqual(pipes["ZP"]["usable"], 0)
        self.assertIsNone(pipes["ZP"]["costPerUsableClip"], "no usable take is never reported as $0")
        self.assertIn("YP", res["pareto"])
        self.assertIsInstance(aggregate.report_md(res), str)

    def test_defect_parsing(self):
        self.assertEqual(aggregate.parse_defects("D05:M D09:m"), [("D05", "M"), ("D09", "m")])

    def test_plan_round_is_separate(self):
        key = {"P1a": {"pipeline": "P1", "scene": "wide", "take": 0, "round": "plan", "status": "ok"},
               "failed:plan:P3/wide": {"pipeline": "P3", "scene": "wide", "take": 0, "round": "plan", "status": "failed"}}
        r = {c: "" for c in aggregate.COLUMNS}
        rows = [dict(r, judge=j, round="plan", scene="wide", blind_id="P1a", plan_fidelity="4", plan_cinematic="3",
                     plan_producible="5") for j in ("J1", "J2", "J3")]
        res = aggregate.aggregate(rows, key, None, None, scene_chars={"wide": ["aren", "mira"]})
        self.assertEqual(res["pipelines"], [])
        plans = {p["planner"]: p for p in res["plans"]}
        self.assertEqual(plans["P1"]["mean"], 4.0)
        self.assertEqual(plans["P3"]["failed"], 1)


class Blind(unittest.TestCase):
    def test_pack_reveals_nothing(self):
        with tempfile.TemporaryDirectory() as d:
            entries = []
            for p in ("PIPE_ALPHA", "PIPE_BETA"):
                for t in (1, 2, 3):
                    f = os.path.join(d, f"{p}_{t}.mp4")
                    with open(f, "wb") as fh:
                        fh.write(b"is_test")
                    entries.append({"pipeline": p, "scene": "dialogue", "take": t, "file": f})
            entries.append({"pipeline": "PIPE_GAMMA", "scene": "dialogue", "take": 1, "file": os.path.join(d, "none.mp4")})
            plan_file = os.path.join(d, "plan.json")
            with open(plan_file, "w", encoding="utf-8") as fh:
                json.dump({"scene": "dialogue", "planner": "PIPE_ALPHA", "model": "PIPE_ALPHA_MODEL",
                           "shots": [], "notes": "PIPE_ALPHA"}, fh)
            manifest = {"entries": entries, "plans": [{"planner": "PIPE_ALPHA", "scene": "dialogue", "file": plan_file}]}
            pack, key = blind.make_pack(manifest, os.path.join(d, "out"), judges=3, dry=True, rng=random.Random(3))
            text = json.dumps(pack)
            self.assertNotIn("PIPE_", text)
            self.assertEqual(len(pack["clips"]), 13, "6 takes x picture + audio rounds + 1 plan")
            self.assertEqual(len(set(pack["clips"])), 13)
            self.assertEqual(sum(1 for v in key.values() if v["status"] == "failed"), 1)
            orders = [tuple(j["order"]["picture"]["dialogue"]) for j in pack["judges"]]
            self.assertEqual(len(orders), 3)
            for i, c in pack["clips"].items():
                self.assertRegex(os.path.basename(c["file"]), r"^[A-HJ-NP-Z]{2}-[2-9]{3}\.(mp4|json)$")


class Prices(unittest.TestCase):
    def test_registry_prices(self):
        self.assertEqual(prices.price("qwen-image-3.0", registry_path=REGISTRY)["usd"], 0.03)
        self.assertEqual(prices.price("qwen-image-3.0", registry_path=REGISTRY, unit="image",
                                      include=["input image"])["usd"], 0.003)
        self.assertEqual(prices.price("wan3.0-video", "720P", REGISTRY)["usd"], 0.1)
        self.assertEqual(prices.price("happywan", "1080P", REGISTRY)["usd"], 0.2)
        self.assertEqual(prices.price("qwen4-max", registry_path=REGISTRY, unit="1M_output_tokens",
                                      include=["singapore"])["usd"], 4.5)


class Helpers(unittest.TestCase):
    def test_word_recall(self):
        self.assertEqual(metrics.word_recall("Арен… ты ведь просил отойти.", "арен ты ведь просил отойти"), 1.0)
        self.assertLess(metrics.word_recall("Арен… ты ведь просил отойти.", "ты просил"), 1.0)

    def test_gpu_lock_is_respected(self):
        with tempfile.TemporaryDirectory() as d:
            lock = os.path.join(d, "GPU_LOCK.txt")
            with open(lock, "w", encoding="utf-8") as f:
                f.write("held by the e01 director of photography (is_test)")
            old_lock, old_env = run_local.LOCK, os.environ.pop("DASTOVIA_GPU_LOCK_OWNER", None)
            try:
                run_local.LOCK = lock
                self.assertFalse(run_local.gpu_free())
                os.environ["DASTOVIA_GPU_LOCK_OWNER"] = "e01 director of photography"
                self.assertTrue(run_local.gpu_free())
                run_local.LOCK = os.path.join(d, "absent.txt")
                self.assertTrue(run_local.gpu_free())
            finally:
                run_local.LOCK = old_lock
                os.environ.pop("DASTOVIA_GPU_LOCK_OWNER", None)
                if old_env is not None:
                    os.environ["DASTOVIA_GPU_LOCK_OWNER"] = old_env

    def test_planner_briefs_are_current_and_hide_the_answer(self):
        self.assertEqual(make_planner_briefs.main(["--check"]), 0)
        scenes = load_json(bench_path("scenes.json"))
        for sc in scenes["scenes"]:
            with open(bench_path("planner_briefs", sc["id"] + ".md"), encoding="utf-8") as f:
                text = f.read()
            self.assertNotIn(sc["prompts"]["keyframe"][:200], text)
            self.assertNotIn(sc["prompts"]["motion"][:120], text)
            for c in sc["characters"]:
                self.assertGreaterEqual(c["age"], 25, "the leads are adults of 25 or more")
            p0 = load_json(bench_path("plans_P0", sc["id"] + ".json"))
            self.assertEqual(dp_schema.validate(p0, bench_path("plan.schema.json")), [])


if __name__ == "__main__":
    unittest.main()
