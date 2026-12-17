"""Runner: dependency order, skip-by-sha256, accept checks, human stops, crash and quota resume, handoff."""
from __future__ import annotations

import json
import os
from pathlib import Path

from dastovia_production.errors import ProviderError
from dastovia_production.providers.local_openai import LocalOpenAIProvider
from dastovia_production.runner import Runner

from .stubs import ProductionTestCase, StubServer, anthropic_error, openai_ok


class SimulatedCrash(BaseException):
    """Stands for the process being killed mid-task (not an Exception: nothing catches it)."""


class CrashOnce(LocalOpenAIProvider):
    def __init__(self, crash_on_task: str):
        super().__init__()
        self.crash_on_task = crash_on_task
        self.calls: list[str] = []

    def call(self, entry, request):
        self.calls.append(request["taskId"])
        if request["taskId"] == self.crash_on_task and self.crash_on_task:
            self.crash_on_task = ""
            raise SimulatedCrash()
        return super().call(entry, request)


def task(tid, outputs, deps=(), prompt="write", accept=None, profile="test-local", kind="text.screenplay", budget=0):
    return {"id": tid, "project": "rang-pepel", "kind": kind, "skill": "production/skills/write-episode.md",
            "needs": {"task": kind, "profile": profile, "model": None},
            "inputs": {"files": {}, "params": {"prompt": prompt, "maxTokens": 64}},
            "outputs": outputs, "accept": accept if accept is not None else [{"check": "exists"}],
            "budgetUsd": budget, "gpu": False, "dependsOn": list(deps)}


class RunnerTests(ProductionTestCase):
    def write_tasks(self, tasks, name="tasks.json"):
        p = self.dir / name
        p.write_text(json.dumps({"schemaVersion": 1, "project": "rang-pepel", "tasks": tasks}), encoding="utf-8")
        return p

    def runner(self, path, providers=None, profile=None):
        reg, prof, j, gate = self.objects()
        return Runner(path, reg, prof, j, gate, providers=providers, profile=profile, log=lambda *a: None)

    def test_crash_resume_keeps_done_tasks_and_files(self):
        tasks = [task("rang-pepel/e01/write/a", ["e01/a.txt"]),
                 task("rang-pepel/e01/write/b", ["e01/b.txt"], deps=["rang-pepel/e01/write/a"]),
                 task("rang-pepel/e01/write/c", ["e01/c.txt"], deps=["rang-pepel/e01/write/b"])]
        path = self.write_tasks(tasks)
        local = StubServer({("POST", "/v1/chat/completions"): lambda req: openai_ok(
            "text for " + req["json"]["messages"][-1]["content"], model="qwen-test-local")})
        with local, self.env(LOCAL_LLM_BASE_URL=local.url + "/v1"):
            crashing = CrashOnce("rang-pepel/e01/write/b")
            with self.assertRaises(SimulatedCrash):
                self.runner(path, {"local_openai": crashing}).run()
            a = self.lab / "e01" / "a.txt"
            self.assertTrue(a.exists())
            a_mtime, a_text = a.stat().st_mtime_ns, a.read_text(encoding="utf-8")
            # a fresh process resumes
            again = CrashOnce("")
            s = self.runner(path, {"local_openai": again}).run()
        self.assertEqual(again.calls, ["rang-pepel/e01/write/b", "rang-pepel/e01/write/c"])  # a was not redone
        self.assertEqual(a.stat().st_mtime_ns, a_mtime)
        self.assertEqual(a.read_text(encoding="utf-8"), a_text)
        self.assertEqual(s["counts"], {"done": 3})
        self.assertEqual(local.count("POST"), 3)
        handoff = Path(self.state) / "handoff" / "rang-pepel--tasks.md"
        self.assertTrue(handoff.exists())

    def test_changed_output_is_redone(self):
        path = self.write_tasks([task("rang-pepel/e01/write/a", ["e01/a.txt"])])
        local = StubServer({("POST", "/v1/chat/completions"): [openai_ok("v1"), openai_ok("v2")]})
        with local, self.env(LOCAL_LLM_BASE_URL=local.url + "/v1"):
            self.runner(path).run()
            self.runner(path).run()
            self.assertEqual(local.count("POST"), 1)  # unchanged: skipped
            (self.lab / "e01" / "a.txt").write_text("edited by hand", encoding="utf-8")
            st = self.runner(path).status()
            self.assertEqual(st["counts"], {"changed": 1})
            self.runner(path).run()
        self.assertEqual(local.count("POST"), 2)
        self.assertEqual((self.lab / "e01" / "a.txt").read_text(encoding="utf-8"), "v2")

    def test_quota_stop_then_resume_exactly_there(self):
        self.write_auth([{"provider": "anthropic", "maxUsd": 1, "expires": "2099-01-01", "grantedBy": "f"}])
        tasks = [task("rang-pepel/e01/write/a", ["e01/a.txt"]),
                 task("rang-pepel/e01/plan/b", ["e01/b.txt"], profile="test-two", kind="text.reasoning",
                      deps=["rang-pepel/e01/write/a"], budget=0.5),
                 task("rang-pepel/e01/write/c", ["e01/c.txt"], deps=["rang-pepel/e01/plan/b"])]
        path = self.write_tasks(tasks)
        claude_responses = [anthropic_error(429, "rate_limit_error", "usage limit"),
                            anthropic_error(429, "rate_limit_error", "usage limit")]
        claude = StubServer({("POST", "/v1/messages"): claude_responses})
        local = StubServer({("POST", "/v1/chat/completions"): [openai_ok("local")]})
        with claude, local, self.env(ANTHROPIC_API_KEY="sk-ant-test-key-000000", DASTOVIA_ANTHROPIC_BASE_URL=claude.url,
                                     LOCAL_LLM_BASE_URL=local.url + "/v1"):
            s1 = self.runner(path).run()
            self.assertEqual(s1["stoppedAt"], "rang-pepel/e01/plan/b")
            self.assertEqual(s1["counts"], {"done": 1, "stopped": 1, "blocked": 1})
            md = (self.state / "handoff" / "rang-pepel--tasks.md").read_text(encoding="utf-8")
            self.assertIn("## Stopped", md)
            # the quota is back: resume continues at b, a is not run again
            from .stubs import anthropic_ok
            claude_responses[:] = [anthropic_ok("plan", 10, 5)]
            s2 = self.runner(path).run()
        self.assertEqual(s2["counts"], {"done": 3})
        self.assertEqual(local.count("POST"), 2)  # a once, c once
        self.assertGreater(s2["costUsdTotal"], 0)

    def test_human_check_waits_then_approve(self):
        t = task("rang-pepel/e01/write/a", ["e01/a.txt"],
                 accept=[{"check": "exists"}, {"check": "human", "what": "read it aloud; it must sound natural"}])
        t2 = task("rang-pepel/e01/write/b", ["e01/b.txt"], deps=["rang-pepel/e01/write/a"])
        path = self.write_tasks([t, t2])
        local = StubServer({("POST", "/v1/chat/completions"): [openai_ok("x")]})
        with local, self.env(LOCAL_LLM_BASE_URL=local.url + "/v1"):
            s = self.runner(path).run()
            self.assertEqual(s["counts"], {"waiting_human": 1, "blocked": 1})
            md = (self.state / "handoff" / "rang-pepel--tasks.md").read_text(encoding="utf-8")
            self.assertIn("read it aloud", md)
            self.runner(path).approve("rang-pepel/e01/write/a", "founder")
            s = self.runner(path).run()
        self.assertEqual(s["counts"], {"done": 2})

    def test_reject_keeps_the_old_output_and_reruns(self):
        t = task("rang-pepel/e01/write/a", ["e01/a.txt"], accept=[{"check": "human", "what": "look at it"}])
        path = self.write_tasks([t])
        local = StubServer({("POST", "/v1/chat/completions"): [openai_ok("first"), openai_ok("second")]})
        with local, self.env(LOCAL_LLM_BASE_URL=local.url + "/v1"):
            self.runner(path).run()
            rec = self.runner(path).reject("rang-pepel/e01/write/a", "founder", "eyes drift")
            self.assertEqual(len(rec["keptAs"]), 1)
            self.runner(path).run()
        self.assertEqual((self.lab / "e01" / "a.txt").read_text(encoding="utf-8"), "second")
        self.assertEqual(Path(rec["keptAs"][0]).read_text(encoding="utf-8"), "first")

    def test_failed_accept_check_is_reported(self):
        t = task("rang-pepel/e01/write/a", ["e01/a.json"],
                 accept=[{"check": "json_schema", "schema": str(self.dir / "s.json")}])
        (self.dir / "s.json").write_text(json.dumps({"type": "object", "required": ["scenes"]}), encoding="utf-8")
        path = self.write_tasks([t])
        local = StubServer({("POST", "/v1/chat/completions"): [openai_ok('```json\n{"nope": 1}\n```')]})
        with local, self.env(LOCAL_LLM_BASE_URL=local.url + "/v1"):
            s = self.runner(path).run()
        self.assertEqual(s["counts"], {"failed": 1})
        self.assertEqual(json.loads((self.lab / "e01" / "a.json").read_text(encoding="utf-8")), {"nope": 1})
        self.assertIn("scenes", s["tasks"][0]["reason"])

    def test_command_step_and_gpu_lock_respected(self):
        import sys
        lock = self.lab / "GPU_LOCK.txt"
        lock.write_text("GPU in use by: e01 director of photography, started 2026-12-17 19:15.\n", encoding="utf-8")
        step = {"id": "rang-pepel/e01/render/x", "project": "rang-pepel", "kind": "render", "skill": None,
                "needs": {"task": "render", "profile": "test-local", "model": None},
                "inputs": {"files": {}, "params": {"command": ["python", "-c",
                           "import sys;open(sys.argv[1],'w').write('ok')", "{out[0]}"]}},
                "outputs": ["e01/x.txt"], "accept": [{"check": "exists"}], "budgetUsd": 0, "gpu": False,
                "dependsOn": []}
        gpu_step = dict(step, id="rang-pepel/e01/render/y", outputs=["e01/y.txt"], gpu=True)
        path = self.write_tasks([step, gpu_step])
        s = self.runner(path).run()
        self.assertEqual(s["counts"], {"done": 1, "waiting_gpu": 1})
        self.assertIn("director of photography", lock.read_text(encoding="utf-8"))  # not stolen
        lock.unlink()
        s = self.runner(path).run()
        self.assertEqual(s["counts"], {"done": 2})
        self.assertFalse(lock.exists())  # our own lock was released
        self.assertEqual(sys.executable and (self.lab / "e01" / "y.txt").read_text(encoding="utf-8"), "ok")

    def test_command_cannot_bypass_the_budget_for_a_priced_model(self):
        t = task("rang-pepel/e01/plan/a", ["e01/a.txt"], profile="test-two", kind="text.reasoning")
        t["inputs"]["params"]["command"] = ["python", "-c", "print(1)"]
        path = self.write_tasks([t])
        s = self.runner(path).run()
        self.assertEqual(s["counts"], {"failed": 1})
        self.assertIn("priced", s["tasks"][0]["reason"])
