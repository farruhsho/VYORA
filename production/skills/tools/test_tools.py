"""Tests for lint_shots.py and check_skills.py. Standard library only.

    python -I production/skills/tools/test_tools.py
"""
import importlib.util
import io
import json
import sys
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path

HERE = Path(__file__).resolve().parent


def load(name):
    spec = importlib.util.spec_from_file_location(name, HERE / f"{name}.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


lint = load("lint_shots")
BLOCK = "Aren Tal, a 29-year-old man, lean and tall, storm-grey eyes"
GOOD_MOTION = ("He lands hard on his hands and knees, the iron bucket rolls away, a thick cloud of ash billows across the floor "
               "and drifts past the lens. He breathes heavily, lifts his head and glares up with a clenched jaw. "
               "Handheld camera, sharp jolt on the impact.")


def shot(sid, seconds=2.5, line="", lip=False, chars=("aren",), kp=None, mp=GOOD_MOTION):
    return {"id": sid, "seconds": seconds, "location": "hall", "characters": list(chars), "framing": "close", "action": "falls",
            "camera": "handheld", "speaker": "aren" if line else "", "lineRu": line, "delivery": "", "lipVisible": lip,
            "keyframePrompt": kp if kp is not None else f"Close-up. {BLOCK}. Inside the hall.", "motionPrompt": mp,
            "graphics": "", "sound": ""}


def episode(shots, ages=(29,)):
    return {"slug": "t", "titleRu": "t", "premise": "", "totalSeconds": sum(s["seconds"] for s in shots),
            "cast": [{"id": f"c{i}", "nameRu": "", "age": a, "look": "", "wardrobe": "", "voice": "", "rank": ""} for i, a in enumerate(ages)],
            "shots": shots}


def codes(report, kind):
    return {x["code"] for x in report[kind]}


class LintShots(unittest.TestCase):
    def full_episode(self):
        shots = []
        for n in range(1, 13):
            line = "Я имею право на испытание" if n <= 9 else ""
            shots += [shot(f"s{n:02d}a", 2.5, line, lip=bool(line)), shot(f"s{n:02d}b", 2.5)]
        return episode(shots)

    def test_clean_episode_has_no_errors_or_warnings(self):
        r = lint.lint(self.full_episode(), {"aren": BLOCK})
        self.assertEqual(r["errors"], [])
        self.assertEqual(r["warnings"], [])
        self.assertEqual((r["shots"], r["scenes"], r["lines"], r["lipVisibleLines"]), (24, 12, 9, 9))

    def test_changed_block_is_an_error(self):
        ep = self.full_episode()
        ep["shots"][0]["keyframePrompt"] = "Close-up. Aren Tal, a 29-year-old man, tall. Inside the hall."
        self.assertIn("B01", codes(lint.lint(ep, {"aren": BLOCK}), "errors"))

    def test_ten_word_line_is_an_error(self):
        ep = self.full_episode()
        ep["shots"][0]["lineRu"] = "раз два три четыре пять шесть семь восемь девять десять"
        self.assertIn("D01", codes(lint.lint(ep, {}), "errors"))

    def test_lip_sync_keyframe_must_start_with_closed_lips(self):
        OPEN_LIPS_RE = lint.OPEN_LIPS_RE
        self.assertTrue(OPEN_LIPS_RE.search("tears standing in her eyes, lips parting."))
        self.assertTrue(OPEN_LIPS_RE.search("his mouth open in a shout"))
        self.assertFalse(OPEN_LIPS_RE.search("lips closed and softly pressed together"))
        self.assertFalse(OPEN_LIPS_RE.search("the gates open slowly"))

    def test_dash_and_ellipsis_are_not_words(self):
        self.assertEqual(len(lint.words("А я — не забуду…")), 4)

    def test_overlong_clip_and_motion_prompt(self):
        ep = self.full_episode()
        ep["shots"][1]["seconds"] = 4.5
        ep["shots"][2]["motionPrompt"] = " ".join(["moves"] * 101)
        e = codes(lint.lint(ep, {}), "errors")
        self.assertIn("S03", e)
        self.assertIn("M01", e)

    def test_negative_and_frozen_wording_warn(self):
        ep = self.full_episode()
        ep["shots"][3]["motionPrompt"] = GOOD_MOTION + " She never opens her mouth."
        ep["shots"][4]["motionPrompt"] = GOOD_MOTION + " He stands perfectly still."
        w = codes(lint.lint(ep, {}), "warnings")
        self.assertIn("L09", w)
        self.assertIn("L10", w)

    def test_minor_is_an_error_and_under_25_warns(self):
        self.assertIn("A01", codes(lint.lint(episode([shot("s01a")], ages=(17,)), {}), "errors"))
        r = lint.lint(episode([shot("s01a")], ages=(22,)), {})
        self.assertNotIn("A01", codes(r, "errors"))
        self.assertIn("A01", codes(r, "warnings"))

    def test_tool_format_of_e01_v2(self):
        def t(sid, line="", **kw):
            return {"id": sid, "scene": 1, "frames": 60, "faceHeightPct": 42, "characters": ["mira"], "refFiles": ["f.png"],
                    "framing": "Close-up", "keyPrompt": "A woman, lips closed.", "keyFile": "k.png", "keyVariants": 3,
                    "motionPrompt": GOOD_MOTION, "renderFrames": 49, "takes": 1, "lipVisible": bool(line), "transition": "cut",
                    "speaker": "mira" if line else None, "lineRu": line or None, **kw}
        voiced = {"lineEn": "I won't.", "voiceAt": 0.2, "newVoiceFile": "v.wav"}
        r = lint.lint({"shots": [t("a07", "Я не забуду", **voiced), t("a08b")]}, {})
        self.assertEqual(r["errors"], [])
        self.assertNotIn("S01", codes(r, "warnings"))
        self.assertEqual((r["shots"], r["scenes"], r["seconds"], r["lipVisibleLines"]), (2, 1, 5.0, 1))
        r = lint.lint({"shots": [t("a07", "Я не забуду"), t("s1", **{"frames": 100})]}, {})
        self.assertEqual(codes(r, "errors"), {"F01", "F02", "S03"})

    def test_cli_exit_codes(self):
        with tempfile.TemporaryDirectory() as d:
            good = Path(d) / "good.json"
            good.write_text(json.dumps(self.full_episode(), ensure_ascii=False), encoding="utf-8")
            bad = self.full_episode()
            bad["shots"][0]["id"] = "scene1"
            badp = Path(d) / "bad.json"
            badp.write_text(json.dumps(bad, ensure_ascii=False), encoding="utf-8")
            with redirect_stdout(io.StringIO()):
                self.assertEqual(lint.main([str(good)]), 0)
                self.assertEqual(lint.main([str(badp)]), 1)
                self.assertEqual(lint.main([str(Path(d) / "missing.json")]), 2)


class CheckSkills(unittest.TestCase):
    def test_contract_extraction_reads_only_the_task_contract_section(self):
        cs = load("check_skills")
        text = ("## Task contract\n```json\n{\"id\": \"p/e/s/n\", \"kind\": \"edit\"}\n```\n"
                "## Outputs\n```json\n{\"id\": \"x/y/z/w\", \"kind\": \"qc\"}\n```\n")
        found = cs.contracts(text)
        self.assertEqual(len(found), 1)
        self.assertEqual(found[0][1]["id"], "p/e/s/n")

    def test_builtin_validator_catches_kind_mismatch(self):
        cs = load("check_skills")
        t = {"id": "p/e/s/n", "project": "p", "kind": "video.i2v", "needs": {"task": "image.t2i"}, "inputs": {}, "outputs": [],
             "accept": [], "budgetUsd": 0, "gpu": True, "dependsOn": []}
        errs, _ = cs.builtin_validate({"tasks": [t]})
        self.assertTrue(any("needs.task" in e for e in errs))

    def test_the_real_skills_pass(self):
        cs = load("check_skills")
        with redirect_stdout(io.StringIO()) as out:
            rc = cs.main()
        self.assertEqual(rc, 0, out.getvalue())


if __name__ == "__main__":
    unittest.main(verbosity=2)
