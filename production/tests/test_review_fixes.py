"""Regression tests for the 2026-12-17 review findings (critical and major first).

Every server here is an is_test stub on 127.0.0.1; fixture prices are invented test numbers.
"""
from __future__ import annotations

import json
import os
import sys
import time
from pathlib import Path

from dastovia_production.budget import BudgetGate, SpendLedger, estimate_cost
from dastovia_production.errors import ProviderError, classify_text
from dastovia_production.journal import Journal
from dastovia_production.registry import Profiles, Registry
from dastovia_production.router import RouteError, Router
from dastovia_production.runner import RunLocked, Runner

from .stubs import ProductionTestCase, StubServer, openai_ok

REAL_REGISTRY = Path(__file__).resolve().parents[1] / "models" / "registry.json"
ALIBABA = [{"provider": "alibaba", "maxUsd": 5.0, "expires": "2099-01-01", "grantedBy": "test", "note": "is_test"}]
ANTHROPIC = [{"provider": "anthropic", "maxUsd": 5.0, "expires": "2099-01-01", "grantedBy": "test", "note": "is_test"}]

CLI_AUP = ("Claude Code is unable to respond to this request, which appears to violate our Usage Policy "
           "(https://www.anthropic.com/legal/aup). Please double press esc to edit your last message or start a "
           "new session for Claude Code to assist with a different task.")
CLI_CYBER = "This model's safeguards flagged this message for a cybersecurity topic."


def fake_cli(dirpath: Path, body: str) -> str:
    p = dirpath / "fake_claude.py"
    p.write_text(body, encoding="utf-8")
    return str(p)


def cli_result(result: str, is_error: bool, code: int = 0) -> str:
    return ("import json,sys\nsys.stdin.read()\n"
            f"print(json.dumps({{'type':'result','subtype':'success','is_error':{is_error!r},'result':{result!r}}}))\n"
            f"sys.exit({code})\n")


class ClaudeCliClassificationTests(ProductionTestCase):
    """Critical finding 1: a CLI refusal must never fall back to another model."""

    def _route(self, body):
        local = StubServer({("POST", "/v1/chat/completions"): [openai_ok("complied", model="qwen-test-local")]})
        with local, self.env(CLAUDE_CLI=fake_cli(self.dir, body), LOCAL_LLM_BASE_URL=local.url + "/v1"):
            router, j = self.router()
            try:
                res = router.route("p/e/s/t", "text.reasoning", {"prompt": "scene"}, profile="test-cli")
            except RouteError as e:
                res = e
        return res, j, local

    def test_exact_cli_refusal_strings_are_refusals(self):
        self.assertEqual(classify_text(CLI_AUP), "content_refusal")
        self.assertEqual(classify_text(CLI_CYBER), "content_refusal")

    def test_cli_refusal_with_is_error_does_not_fall_back(self):
        res, j, local = self._route(cli_result(CLI_AUP, True, 1))
        self.assertIsInstance(res, RouteError)
        self.assertEqual(res.error_class, "content_refusal")
        self.assertEqual(local.count(), 0)
        self.assertEqual(self.events(j, "fallback"), [])

    def test_cli_refusal_printed_as_a_success_is_caught(self):
        res, _, local = self._route(cli_result(CLI_CYBER, False, 0))
        self.assertIsInstance(res, RouteError)
        self.assertEqual(res.error_class, "content_refusal")
        self.assertEqual(local.count(), 0)

    def test_unrecognised_cli_error_stops_instead_of_falling_back(self):
        res, _, local = self._route(cli_result("Something odd happened", True, 1))
        self.assertIsInstance(res, RouteError)
        self.assertEqual(res.error_class, "unknown")
        self.assertTrue(res.transient)
        self.assertEqual(local.count(), 0)

    def test_cli_plan_limit_texts_fall_back(self):
        for text in ("You've hit your limit · resets 5pm", "You're now using usage credits",
                     "Claude AI usage limit reached|1766000000"):
            self.assertEqual(classify_text(text), "quota_or_billing", text)
        self.assertEqual(classify_text("Context limit reached · /compact or /clear to continue"), "bad_request")
        self.assertEqual(classify_text("Prompt is too long"), "bad_request")
        self.assertEqual(classify_text("Subagent nesting limit reached"), "bad_request")

    def test_cli_child_never_sees_api_keys(self):
        """Major finding: an API key in the environment would make the 'free' CLI bill per token."""
        body = ("import json,os,sys\nsys.stdin.read()\n"
                "leak=[k for k in ('ANTHROPIC_API_KEY','ANTHROPIC_AUTH_TOKEN','ANTHROPIC_BASE_URL',"
                "'CLAUDE_CODE_USE_BEDROCK','DASHSCOPE_API_KEY') if k in os.environ]\n"
                "print(json.dumps({'type':'result','subtype':'success','is_error':False,'result':'seen '+','.join(leak)}))\n")
        with self.env(CLAUDE_CLI=fake_cli(self.dir, body), ANTHROPIC_API_KEY="sk-ant-test-key-000000",
                      ANTHROPIC_AUTH_TOKEN="tok-test-000000", ANTHROPIC_BASE_URL="http://127.0.0.1:1",
                      CLAUDE_CODE_USE_BEDROCK="1", DASHSCOPE_API_KEY="sk-test-dashscope-0000000"):
            router, _ = self.router()
            res = router.route("p/e/s/t", "text.reasoning", {"prompt": "x"}, model="anthropic.claude-cli@test")
        self.assertEqual(res.result["text"].strip(), "seen")

    def test_long_system_prompt_goes_through_a_file(self):
        body = ("import json,sys\nsys.stdin.read()\nargs=sys.argv[1:]\n"
                "i=args.index('--append-system-prompt-file')\n"
                "n=len(open(args[i+1],encoding='utf-8').read())\n"
                "print(json.dumps({'type':'result','subtype':'success','is_error':False,'result':str(n)}))\n")
        with self.env(CLAUDE_CLI=fake_cli(self.dir, body)):
            router, _ = self.router()
            res = router.route("p/e/s/t", "text.reasoning", {"prompt": "x", "system": "Б" * 40000},
                               model="anthropic.claude-cli@test")
        self.assertEqual(res.result["text"], "40000")


class RemotePendingTests(ProductionTestCase):
    """Critical finding 2: a poll timeout must not re-submit (and re-pay) on resume."""

    def test_poll_timeout_then_resume_submits_exactly_once(self):
        self.write_auth(ALIBABA)
        state = {"done": False}

        def poll(req):
            if state["done"]:
                return 200, {"output": {"task_id": "T1", "task_status": "SUCCEEDED",
                                        "video_url": srv.url + "/files/T1.mp4"},
                             "usage": {"output_video_duration": 5}}
            return 200, {"output": {"task_id": "T1", "task_status": "RUNNING"}}
        srv = StubServer({
            ("POST", "/api/v1/services/aigc/video-generation/video-synthesis"):
                [(200, {"output": {"task_id": "T1", "task_status": "PENDING"}})],
            ("GET", "/api/v1/tasks/T1"): poll,
            ("GET", "/files/T1.mp4"): [(200, b"fake-mp4")]})
        out = self.lab / "v" / "raw.mp4"
        req = {"prompt": "push-in", "outputs": [str(out)],
               "params": {"durationSec": 5, "resolution": "720P", "media": {"first_frame": "https://example.invalid/k.png"}}}
        with srv, self.env(DASHSCOPE_API_KEY="sk-test-dashscope-0000000", DASHSCOPE_BASE_URL=srv.url,
                           DASHSCOPE_MAX_WAIT_SECONDS="0.05"):
            router, j = self.router()
            with self.assertRaises(RouteError) as cm:
                router.route("rp/e01/video/s01", "video.i2v", dict(req), profile="test-video")
            self.assertEqual(cm.exception.error_class, "remote_pending")
            self.assertTrue(cm.exception.transient)
            self.assertEqual(self.events(j, "fallback"), [])
            # the open reservation is counted against the grant before the job is collected
            self.assertAlmostEqual(SpendLedger().spent(provider="alibaba"), 0.5)
            state["done"] = True
            router2, _ = self.router()
            res = router2.route("rp/e01/video/s01", "video.i2v", dict(req), profile="test-video")
        self.assertEqual(srv.count("POST", "/api/v1/services/aigc/video-generation"), 1)
        self.assertTrue(out.exists())
        self.assertAlmostEqual(res.cost_usd, 0.5)
        self.assertAlmostEqual(SpendLedger().spent(provider="alibaba"), 0.5)  # counted once

    def test_unknown_actual_cost_is_counted_as_the_estimate(self):
        self.write_auth(ALIBABA)
        srv = StubServer({
            ("POST", "/api/v1/services/aigc/video-generation/video-synthesis"):
                [(200, {"output": {"task_id": "T2", "task_status": "PENDING"}})],
            ("GET", "/api/v1/tasks/T2"): [(200, {"output": {"task_id": "T2", "task_status": "SUCCEEDED",
                                                            "video_url": "http://127.0.0.1:1/x"}})]})
        with srv:
            srv.routes[("GET", "/api/v1/tasks/T2")] = [(200, {"output": {
                "task_id": "T2", "task_status": "SUCCEEDED", "video_url": srv.url + "/files/T2.mp4"}})]
            srv.routes[("GET", "/files/T2.mp4")] = [(200, b"fake")]
            with self.env(DASHSCOPE_API_KEY="sk-test-dashscope-0000000", DASHSCOPE_BASE_URL=srv.url):
                router, j = self.router()
                res = router.route("rp/e01/video/s02", "video.i2v",
                                   {"prompt": "x", "outputs": [str(self.lab / "b.mp4")],
                                    "params": {"durationSec": 5, "resolution": "1080P"}}, profile="test-video")
        self.assertAlmostEqual(res.cost_usd, 1.0)  # no usage block: the estimate is journaled and counted
        self.assertEqual(self.events(j, "attempt")[-1]["costSource"], "estimate (usage not reported)")
        self.assertAlmostEqual(SpendLedger().spent(provider="alibaba"), 1.0)


class EstimateTests(ProductionTestCase):
    """Major finding 3: estimate exactly what is sent."""

    def test_both_levels_price_what_is_sent(self):
        reg, *_ = self.objects()
        e = reg.get("alibaba.wan@test-3.0")
        est, _ = estimate_cost(e, {"task": "video.i2v", "params": {"resolution": "480P", "duration": 5,
                                                                   "parameters": {"resolution": "1080P", "duration": 15}}})
        self.assertAlmostEqual(est, 3.0)  # 15 s x 0.20 (what the adapter sends), not 5 s x the lower tier

    def test_reference_video_without_input_seconds_is_unknown(self):
        reg, *_ = self.objects()
        e = reg.get("alibaba.wan@test-3.0")
        est, d = estimate_cost(e, {"task": "video.extend", "params": {"durationSec": 5, "resolution": "720P",
                                   "media": [{"type": "reference_video", "url": "https://example.invalid/a.mp4"}]}})
        self.assertIsNone(est)
        est, _ = estimate_cost(e, {"task": "video.extend", "params": {"durationSec": 5, "resolution": "720P",
                               "inputVideoSeconds": 5, "media": [{"type": "reference_video",
                                                                  "url": "https://example.invalid/a.mp4"}]}})
        self.assertAlmostEqual(est, 1.0)

    def test_cyrillic_n_and_thinking_are_counted(self):
        reg, *_ = self.objects()
        e = reg.get("alibaba.qwen4@test-max")
        base, _ = estimate_cost(e, {"task": "text.reasoning", "prompt": "a" * 3000, "maxTokens": 1,
                                    "params": {"enableThinking": False}})
        cyr, _ = estimate_cost(e, {"task": "text.reasoning", "prompt": "б" * 3000, "maxTokens": 1,
                                   "params": {"enableThinking": False}})
        self.assertGreater(cyr, base * 2.5)
        n3, _ = estimate_cost(e, {"task": "text.reasoning", "prompt": "a", "maxTokens": 100,
                                  "params": {"enableThinking": False, "extraBody": {"n": 3}}})
        n1, _ = estimate_cost(e, {"task": "text.reasoning", "prompt": "a", "maxTokens": 100,
                                  "params": {"enableThinking": False}})
        self.assertGreater(n3, n1 * 2.5)
        tb, _ = estimate_cost(e, {"task": "text.reasoning", "prompt": "a", "maxTokens": 100,
                                  "params": {"thinkingBudget": 6000}})
        self.assertGreater(tb, n1 * 50)


class BudgetLedgerTests(ProductionTestCase):
    """Major findings 11 and 12: one ledger for every state dir; per-task budget is cumulative."""

    def test_spend_is_shared_across_state_dirs(self):
        self.write_auth([{"provider": "anthropic", "maxUsd": 0.01, "expires": "2099-01-01", "grantedBy": "f"}])
        reg, prof, _, _ = self.objects()
        e = reg.get("anthropic.claude@test-api")
        g1 = BudgetGate(Journal(self.dir / "state-a"), self.auth_path)
        ok, _, rid = g1.reserve(e, 0.008, None, "t/a")
        self.assertTrue(ok)
        g2 = BudgetGate(Journal(self.dir / "state-b"), self.auth_path)  # another --state: same ledger
        ok, why, _ = g2.reserve(e, 0.008, None, "t/b")
        self.assertFalse(ok)
        self.assertIn("spent", why)

    def test_task_budget_counts_earlier_attempts(self):
        self.write_auth(ANTHROPIC)
        reg, *_ = self.objects()
        e = reg.get("anthropic.claude@test-api")
        gate = BudgetGate(Journal(self.state), self.auth_path)
        ok, _, r1 = gate.reserve(e, 0.6, 1.0, "t/x")
        self.assertTrue(ok)
        gate.settle(r1, 0.6, "actual")
        ok, why, _ = gate.reserve(e, 0.6, 1.0, "t/x")  # a fallback or resume of the same task
        self.assertFalse(ok)
        self.assertIn("already spent", why)

    def test_free_only_refuses_a_pinned_priced_model(self):
        self.write_auth(ANTHROPIC)
        reg, prof, j, _ = self.objects()
        router = Router(reg, prof, j, BudgetGate(j, self.auth_path, free_only=True))
        with self.env(ANTHROPIC_API_KEY="sk-ant-test-key-000000", DASTOVIA_ANTHROPIC_BASE_URL="http://127.0.0.1:9"):
            with self.assertRaises(RouteError) as cm:
                router.route("p/e/s/t", "text.reasoning", {"prompt": "x", "maxTokens": 8},
                             model="anthropic.claude@test-api")
        self.assertEqual(cm.exception.error_class, "budget_refused")


class JournalFramingTests(ProductionTestCase):
    """Major finding 5: torn lines never glue events together or crash replay."""

    def test_torn_line_and_cut_cyrillic(self):
        j = Journal(self.state)
        j.append("task_started", task="a")
        with open(j.path, "ab") as f:
            f.write('{"event": "task_failed", "reason": "Кристалл'.encode("utf-8")[:-1])  # cut mid-character
        j.append("attempt", task="a", provider="alibaba", costUsd=0.5, errorClass=None)
        ev = j.events()
        self.assertEqual([e["event"] for e in ev], ["task_started", "attempt"])
        self.assertEqual(j.bad_lines, 1)
        self.assertAlmostEqual(j.spent_usd(provider="alibaba"), 0.5)
        self.assertTrue(all(b < 128 for b in j.path.read_bytes().split(b"\n")[0]))


class EndpointTests(ProductionTestCase):
    """Major finding 9: the registry endpoint (a full URL with {WorkspaceId}) is never a base URL."""

    def test_real_registry_entries_build_correct_urls(self):
        from dastovia_production.providers.anthropic_api import AnthropicApiProvider
        from dastovia_production.providers.qwen_cloud import QwenCloudProvider
        reg, _ = Registry.load(REAL_REGISTRY)
        opus = reg.get("anthropic.claude@opus-5-5")
        self.assertEqual(AnthropicApiProvider().base(opus) + "/v1/messages", "https://api.anthropic.com/v1/messages")
        q = QwenCloudProvider()
        with self.env(DASHSCOPE_API_KEY="sk-test-dashscope-0000000"):
            for key in ("alibaba.qwen4@max-2026-11-16", "alibaba.happywan@2026-12-07"):
                ok, cls, why = q.configured(reg.get(key))
                self.assertFalse(ok, key)
                self.assertIn("awaiting configuration", why)
        with self.env(DASHSCOPE_API_KEY="sk-test-dashscope-0000000", DASHSCOPE_WORKSPACE_ID="ws1",
                      DASHSCOPE_REGION="ap-southeast-1"):
            self.assertEqual(q.compat_base(reg.get("alibaba.qwen4@max-2026-11-16")) + "/chat/completions",
                             "https://ws1.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1/chat/completions")
        with self.env(DASHSCOPE_API_KEY="sk-test-dashscope-0000000",
                      DASHSCOPE_BASE_URL="https://{WorkspaceId}.ap-southeast-1.maas.aliyuncs.com"):
            self.assertFalse(q.configured(reg.get("alibaba.happywan@2026-12-07"))[0])


class PinGateTests(ProductionTestCase):
    """Major finding 10: a profile chain never leaves the pinned set without a human decision."""

    def test_candidates_are_skipped_without_the_flag(self):
        local = StubServer({("POST", "/v1/chat/completions"): [openai_ok("x", model="qwen-test-local")]})
        with local, self.env(LOCAL_LLM_BASE_URL=local.url + "/v1"):
            os.environ.pop("DASTOVIA_ALLOW_CANDIDATES", None)
            reg, prof, j, gate = self.objects()
            router = Router(reg, prof, j, gate)
            with self.assertRaises(RouteError) as cm:
                router.route("p/e/s/t", "text.reasoning", {"prompt": "x"}, profile="test-local")
            self.assertEqual(cm.exception.error_class, "not_pinned")
            self.assertEqual(local.count(), 0)
            res = router.route("p/e/s/t", "text.reasoning", {"prompt": "x"}, model="local-oss.qwen4@test-35b-a3b")
            self.assertEqual(res.key, "local-oss.qwen4@test-35b-a3b")  # an explicit pin is a human choice


class SecretFragmentTests(ProductionTestCase):
    """Minor finding: a key cut by truncation must not survive in the journal."""

    def test_key_straddling_the_cut_is_redacted(self):
        key = "sk-0123456789abcdefSECRET"
        with self.env(DASHSCOPE_API_KEY=key):
            body = "x" * 395 + key
            e = ProviderError("bad_request", f"HTTP 400: {body}"[:410])  # a caller that cut first
            self.assertNotIn("sk-01", e.message)
            e2 = ProviderError("bad_request", f"HTTP 400: {body}")
            self.assertNotIn(key, e2.message)

    def test_dashscope_200_error_is_classified(self):
        from dastovia_production.providers.openai_compat import chat_completion
        srv = StubServer({("POST", "/v1/chat/completions"): [(200, {"error": {"code": "data_inspection_failed",
                                                                             "message": "inappropriate"}})]})
        with srv:
            with self.assertRaises(ProviderError) as cm:
                chat_completion(srv.url + "/v1/chat/completions", {}, "m", {"prompt": "x"}, 10, "t")
        self.assertEqual(cm.exception.error_class, "content_refusal")


class RunnerReviewTests(ProductionTestCase):
    def write_tasks(self, tasks, name="tasks.json"):
        p = self.dir / name
        p.write_text(json.dumps({"schemaVersion": 1, "project": "rang-pepel", "tasks": tasks}), encoding="utf-8")
        return p

    def runner(self, path, **kw):
        reg, prof, j, gate = self.objects()
        return Runner(path, reg, prof, j, gate, log=lambda *a: None, **kw)

    @staticmethod
    def step(tid, out, code, deps=(), gpu=False, accept=None):
        return {"id": tid, "project": "rang-pepel", "kind": "prep", "skill": None,
                "needs": {"task": "prep", "profile": "test-local", "model": None},
                "inputs": {"files": {}, "params": {"command": ["python", "-c", code, "{out[0]}"]}},
                "outputs": [out], "accept": accept or [{"check": "exists"}], "budgetUsd": 0, "gpu": gpu,
                "dependsOn": list(deps)}

    def test_gpu_child_gets_the_exact_lock_owner(self):
        """Major finding 7: lab tools refuse unless DASTOVIA_GPU_LOCK_OWNER names the lock's owner."""
        code = ("import os,sys\nlock=open(os.environ['DASTOVIA_GPU_LOCK'],encoding='utf-8').read()\n"
                "owner=os.environ.get('DASTOVIA_GPU_LOCK_OWNER','')\n"
                "sys.exit(3) if not owner or owner not in lock else open(sys.argv[1],'w').write('ok')")
        path = self.write_tasks([self.step("rang-pepel/e01/gpu/a", "e01/g.txt", code, gpu=True)])
        s = self.runner(path).run()
        self.assertEqual(s["counts"], {"done": 1}, s["tasks"])
        self.assertFalse((self.lab / "GPU_LOCK.txt").exists())
        self.assertNotIn("DASTOVIA_GPU_LOCK_OWNER", os.environ)

    def test_hand_edit_is_kept_and_upstream_redo_cascades(self):
        """Major finding 13."""
        code_a = "import sys,time;open(sys.argv[1],'w').write(str(time.time_ns()))"
        code_b = "import sys;open(sys.argv[1],'w').write('b')"
        tasks = [self.step("rang-pepel/e01/s/a", "e01/a.txt", code_a),
                 self.step("rang-pepel/e01/s/b", "e01/b.txt", code_b, deps=["rang-pepel/e01/s/a"])]
        path = self.write_tasks(tasks)
        self.assertEqual(self.runner(path).run()["counts"], {"done": 2})
        (self.lab / "e01" / "a.txt").write_text("fixed by hand", encoding="utf-8")
        st = self.runner(path).status()
        self.assertEqual(st["counts"], {"changed": 1, "stale": 1})
        self.assertEqual(self.runner(path).run()["counts"], {"done": 2})
        kept = list((self.lab / "e01").glob("a.changed-*.txt"))
        self.assertEqual(len(kept), 1)
        self.assertEqual(kept[0].read_text(encoding="utf-8"), "fixed by hand")
        inval = [e for e in Journal(self.state).events() if e["event"] == "task_invalidated"]
        self.assertEqual({e["task"] for e in inval}, {"rang-pepel/e01/s/a", "rang-pepel/e01/s/b"})  # b was redone too

    def test_changed_definition_runs_again(self):
        path = self.write_tasks([self.step("rang-pepel/e01/s/a", "e01/a.txt", "import sys;open(sys.argv[1],'w').write('1')")])
        self.runner(path).run()
        path = self.write_tasks([self.step("rang-pepel/e01/s/a", "e01/a.txt", "import sys;open(sys.argv[1],'w').write('2')")])
        self.assertEqual(self.runner(path).status()["counts"], {"stale": 1})
        self.runner(path).run()
        self.assertEqual((self.lab / "e01" / "a.txt").read_text(encoding="utf-8"), "2")

    def test_interrupted_task_with_good_outputs_is_adopted(self):
        path = self.write_tasks([self.step("rang-pepel/e01/s/a", "e01/a.txt", "raise SystemExit(4)")])
        j = Journal(self.state)
        j.append("task_started", task="rang-pepel/e01/s/a", kind="prep")
        time.sleep(0.05)
        (self.lab / "e01").mkdir(parents=True, exist_ok=True)
        (self.lab / "e01" / "a.txt").write_text("made before the crash", encoding="utf-8")
        s = self.runner(path).run()
        self.assertEqual(s["counts"], {"done": 1})
        self.assertTrue(any(e["event"] == "task_adopted" for e in Journal(self.state).events()))

    def test_budget_refusal_parks_only_that_task(self):
        priced = {"id": "rang-pepel/e01/plan/p", "project": "rang-pepel", "kind": "text.reasoning", "skill": None,
                  "needs": {"task": "text.reasoning", "profile": "test-two", "model": "alibaba.qwen4@test-max"},
                  "inputs": {"files": {}, "params": {"prompt": "x", "maxTokens": 8}}, "outputs": ["e01/p.txt"],
                  "accept": [{"check": "exists"}], "budgetUsd": 1, "gpu": False, "dependsOn": []}
        free = self.step("rang-pepel/e01/s/free", "e01/f.txt", "import sys;open(sys.argv[1],'w').write('f')")
        path = self.write_tasks([priced, free])
        with self.env(DASHSCOPE_API_KEY="sk-test-dashscope-0000000", DASHSCOPE_BASE_URL="http://127.0.0.1:9"):
            s = self.runner(path).run()
        self.assertEqual(s["counts"], {"waiting_authorization": 1, "done": 1})
        self.assertIsNone(s["stoppedAt"])

    def test_second_runner_on_the_same_file_is_refused(self):
        path = self.write_tasks([self.step("rang-pepel/e01/s/a", "e01/a.txt", "import sys;open(sys.argv[1],'w').write('1')")])
        r = self.runner(path)
        from dastovia_production.filelock import FileLock
        held = FileLock(r.run_lock_path(), "test").acquire()
        try:
            with self.assertRaises(RunLocked):
                self.runner(path).run()
        finally:
            held.release()

    def test_unexpected_exception_is_a_failed_task_not_a_crash(self):
        t = {"id": "rang-pepel/e01/plan/x", "project": "rang-pepel", "kind": "text.reasoning", "skill": None,
             "needs": {"task": "text.reasoning", "profile": "test-local", "model": None},
             "inputs": {"files": {}, "params": {"prompt": "x"}}, "outputs": ["e01/x.txt"],
             "accept": [{"check": "exists"}], "budgetUsd": 0, "gpu": False, "dependsOn": []}
        path = self.write_tasks([t])

        class Broken:
            def configured(self, entry):
                return True, None, None

            def call(self, entry, request):
                raise AttributeError("'list' object has no attribute 'get'")
        reg, prof, j, gate = self.objects()
        r = Runner(path, reg, prof, j, gate, providers={"local_openai": Broken()}, log=lambda *a: None)
        s = r.run()
        self.assertEqual(s["counts"], {"failed": 1})
        att = [e for e in j.events() if e["event"] == "attempt"]
        self.assertEqual(att[-1]["errorClass"], "bad_request")

    def test_json_handoff_is_redacted(self):
        key = "sk-0123456789abcdefSECRETX"
        t = self.step("rang-pepel/e01/s/a", "e01/a.txt", "x")
        t["inputs"]["params"]["command"] = [str(self.dir / "nope" / f"{key}.exe")]  # the reason names the key
        path = self.write_tasks([t])
        with self.env(DASHSCOPE_API_KEY=key):
            self.runner(path).run()
            for f in (self.state / "handoff").iterdir():
                self.assertNotIn(key, f.read_text(encoding="utf-8"))

    def test_gpu_script_with_gpu_false_is_a_validation_error(self):
        from dastovia_production.contracts import validate_tasks_doc
        reg, prof, *_ = self.objects()
        t = self.step("rang-pepel/e01/s/a", "e01/a.txt", "x")
        t["inputs"]["params"] = {"command": ["python", "wan14b_batch.py"]}
        errs, _ = validate_tasks_doc({"schemaVersion": 1, "project": "rang-pepel", "tasks": [t]}, reg, prof)
        self.assertTrue(any("wan14b_batch.py" in e for e in errs), errs)

    def test_script_that_takes_the_gpu_lock_itself_needs_gpu_false(self):
        from dastovia_production.contracts import validate_tasks_doc
        reg, prof, *_ = self.objects()

        def errors(gpu, command):
            t = self.step("rang-pepel/e01/s/a", "e01/a.txt", "x")
            t["gpu"] = gpu
            t["inputs"]["params"] = {"command": command}
            errs, _ = validate_tasks_doc({"schemaVersion": 1, "project": "rang-pepel", "tasks": [t]}, reg, prof)
            return [e for e in errs if "GPU" in e]

        shoot = ["python", "C:/lab/tools-series/shoot14b.py", "clips.json", "out"]
        self.assertTrue(any("its own runner" in e for e in errors(True, shoot)))
        self.assertEqual(errors(False, shoot), [])
        # locked.py holds the lock for the script behind it
        self.assertEqual(errors(False, ["python", "C:/lab/locked.py", "x", "bash", "lips.sh"]), [])
        self.assertTrue(any("lips.sh" in e for e in errors(False, ["bash", "lips.sh", "ru"])))


class ComfyCancelTests(ProductionTestCase):
    """Major finding 8: never release the GPU lock while our prompt may still run."""

    def _workflow(self):
        wf = self.dir / "wf.json"
        wf.write_text(json.dumps({"1": {"class_type": "X", "inputs": {}}}), encoding="utf-8")
        return str(wf)

    def test_timeout_cancels_then_releases(self):
        from dastovia_production.adapters.comfyui import ComfyUIProvider
        state = {"running": True}

        def queue(req):
            return 200, {"queue_running": [[0, "P1", {}, {}, []]] if state["running"] else [], "queue_pending": []}

        def interrupt(req):
            state["running"] = False
            return 200, {}
        srv = StubServer({("POST", "/prompt"): [(200, {"prompt_id": "P1", "number": 0, "node_errors": {}})],
                          ("GET", "/history/P1"): [(200, {})], ("GET", "/queue"): queue,
                          ("POST", "/interrupt"): interrupt})
        lock = self.lab / "GPU_LOCK.txt"
        with srv:
            with self.assertRaises(ProviderError) as cm:
                ComfyUIProvider().call({}, {"params": {"workflow": self._workflow(), "comfyUrl": srv.url,
                                                       "maxWaitSec": 0.05, "pollSec": 0.01, "cancelWaitSec": 2}})
        self.assertEqual(cm.exception.error_class, "remote_pending")
        self.assertEqual(srv.count("POST", "/interrupt"), 1)
        self.assertFalse(lock.exists())  # released only after ComfyUI confirmed the prompt is gone

    def test_unconfirmed_cancel_keeps_the_lock(self):
        from dastovia_production.adapters.comfyui import ComfyUIProvider
        srv = StubServer({("POST", "/prompt"): [(200, {"prompt_id": "P2", "number": 0, "node_errors": {}})],
                          ("GET", "/history/P2"): [(200, {})],
                          ("GET", "/queue"): [(200, {"queue_running": [[0, "P2", {}, {}, []]], "queue_pending": []})],
                          ("POST", "/interrupt"): [(200, {})]})
        lock = self.lab / "GPU_LOCK.txt"
        with srv:
            with self.assertRaises(ProviderError) as cm:
                ComfyUIProvider().call({}, {"params": {"workflow": self._workflow(), "comfyUrl": srv.url,
                                                       "maxWaitSec": 0.05, "pollSec": 0.01, "cancelWaitSec": 0.1}})
        self.assertTrue(cm.exception.keep_gpu_lock)
        self.assertTrue(lock.exists())
        lock.unlink()

    def test_resume_collects_the_finished_prompt_without_queueing(self):
        from dastovia_production.adapters.comfyui import ComfyUIProvider
        srv = StubServer({("GET", "/history/P3"): [(200, {"P3": {"status": {"status_str": "success", "completed": True},
                                                                  "outputs": {"9": {"images": [
                                                                      {"filename": "a.png", "subfolder": "",
                                                                       "type": "output"}]}}}})],
                          ("GET", "/view"): [(200, b"png-bytes")],
                          ("POST", "/prompt"): [(200, {"prompt_id": "NEW", "node_errors": {}})]})
        out = self.lab / "o" / "a.png"
        with srv:
            res = ComfyUIProvider().call({}, {"resumeRemoteTaskId": "P3", "outputs": [str(out)],
                                              "outputDir": str(self.lab / "o"),
                                              "params": {"workflow": self._workflow(), "comfyUrl": srv.url}})
        self.assertEqual(srv.count("POST", "/prompt"), 0)
        self.assertEqual(res["remoteTaskId"], "P3")
        self.assertTrue(out.exists())


class ComfyFilesTests(ProductionTestCase):
    def test_pinned_model_without_its_files_is_awaiting_files(self):
        from dastovia_production.adapters.comfyui import ComfyUIProvider
        models = self.dir / "models"
        (models / "vae").mkdir(parents=True)
        (models / "vae" / "present.safetensors").write_bytes(b"x")
        entry = {"runtime": {"kind": "local", "local": {"tool": "comfyui", "files": [
            {"name": "vae/present.safetensors"}, {"name": "diffusion_models/absent.safetensors (repack)"}]}}}
        with self.env(COMFYUI_MODELS_DIR=str(models)):
            ok, cls, why = ComfyUIProvider().configured(entry)
            self.assertFalse(ok)
            self.assertEqual(cls, "unavailable")
            self.assertIn("diffusion_models/absent.safetensors", why)
            self.assertNotIn("present.safetensors,", why)
            entry["runtime"]["local"]["files"] = entry["runtime"]["local"]["files"][:1]
            self.assertTrue(ComfyUIProvider().configured(entry)[0])
