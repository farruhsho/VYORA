"""Budget gate (authorizations.json) and key hygiene (no key in journal or logs)."""
from __future__ import annotations

import io
import json
from contextlib import redirect_stderr, redirect_stdout

from dastovia_production.budget import BudgetGate, estimate_cost, validate_authorizations
from dastovia_production.journal import Journal
from dastovia_production.router import RouteError
from dastovia_production.secrets import redact

from .stubs import ProductionTestCase, StubServer, anthropic_error, anthropic_ok


class BudgetGateTests(ProductionTestCase):
    def _call(self, grants, profile="test-two", prompt="Reply with OK", max_tokens=16, task_budget=None):
        self.write_auth(grants)
        claude = StubServer({("POST", "/v1/messages"): [anthropic_ok("OK", 10, 2)]})
        with claude, self.env(ANTHROPIC_API_KEY="sk-ant-test-key-000000", DASTOVIA_ANTHROPIC_BASE_URL=claude.url):
            router, j = self.router()
            try:
                res = router.route("p/e/s/t", "text.reasoning", {"prompt": prompt, "maxTokens": max_tokens},
                                   model="anthropic.claude@test-api", task_budget_usd=task_budget)
            except RouteError as e:
                res = e
        return res, j, claude

    def test_priced_call_without_grant_is_blocked_before_sending(self):
        res, j, claude = self._call([])
        self.assertIsInstance(res, RouteError)
        self.assertEqual(res.error_class, "budget_refused")
        self.assertEqual(claude.count(), 0)
        ev = self.events(j, "budget_refused")
        self.assertEqual(len(ev), 1)
        self.assertIn("no written authorization", ev[0]["reason"])

    def test_priced_call_within_grant_is_allowed(self):
        res, j, claude = self._call([{"provider": "anthropic", "maxUsd": 0.5, "expires": "2099-01-01",
                                      "grantedBy": "founder", "note": "is_test"}])
        self.assertNotIsInstance(res, RouteError)
        self.assertEqual(claude.count(), 1)
        self.assertAlmostEqual(self.events(j, "attempt")[0]["costUsd"], 10 * 1e-6 + 2 * 2e-6, places=9)

    def test_expired_grant_or_other_provider_blocks(self):
        res, _, claude = self._call([{"provider": "anthropic", "maxUsd": 5, "expires": "2020-01-01", "grantedBy": "f"},
                                     {"provider": "alibaba", "maxUsd": 5, "expires": "2099-01-01", "grantedBy": "f"}])
        self.assertIsInstance(res, RouteError)
        self.assertEqual(claude.count(), 0)

    def test_grant_cap_counts_previous_spend(self):
        from dastovia_production.budget import SpendLedger
        led = SpendLedger()
        led.journal.append("reserve", id="r1", provider="anthropic", model="anthropic.claude@test-api", task="x",
                           usd=0.02)
        led.journal.append("settle", id="r1", usd=0.0099, costSource="actual")
        res, _, claude = self._call([{"provider": "anthropic", "maxUsd": 0.01, "expires": "2099-01-01",
                                      "grantedBy": "founder"}], max_tokens=4096)  # estimate 4096*2e-6 = 0.008
        self.assertIsInstance(res, RouteError)
        self.assertEqual(claude.count(), 0)

    def test_task_budget_is_a_second_cap(self):
        res, _, claude = self._call([{"provider": "anthropic", "maxUsd": 1, "expires": "2099-01-01",
                                      "grantedBy": "founder"}], task_budget=0)
        self.assertIsInstance(res, RouteError)
        self.assertEqual(claude.count(), 0)

    def test_unknown_price_is_refused_even_with_grant(self):
        reg, _, j, _ = self.objects()
        e = dict(reg.get("anthropic.claude@test-api"))
        e["pricing"] = [{"unit": "1M_input_tokens", "usd": None, "tier": "", "source": ""}]
        self.write_auth([{"provider": "anthropic", "maxUsd": 9, "expires": "2099-01-01", "grantedBy": "f"}])
        gate = BudgetGate(j, self.auth_path)
        est, _ = estimate_cost(e, {"prompt": "x", "maxTokens": 4})
        self.assertIsNone(est)
        ok, why = gate.check(e, est)
        self.assertFalse(ok)
        self.assertIn("unknown", why)

    def test_video_estimate_uses_seconds_and_tier(self):
        reg, *_ = self.objects()
        e = reg.get("alibaba.wan@test-3.0")
        est, d = estimate_cost(e, {"params": {"durationSec": 5, "resolution": "1080P"}})
        self.assertAlmostEqual(est, 1.0)
        est, _ = estimate_cost(e, {"params": {"parameters": {"duration": 5, "resolution": "720P"}}})
        self.assertAlmostEqual(est, 0.5)
        est, _ = estimate_cost(e, {"params": {"resolution": "720P"}})
        self.assertIsNone(est)  # duration unknown: cannot price, refuse

    def test_authorizations_validation(self):
        self.assertEqual(validate_authorizations({"schemaVersion": 1, "grants": []}), [])
        errs = validate_authorizations({"schemaVersion": 1, "grants": [{"provider": "alibaba", "maxUsd": -1}]})
        self.assertTrue(any("maxUsd" in e for e in errs))
        self.assertTrue(any("expires" in e for e in errs))
        self.assertTrue(any("grantedBy" in e for e in errs))


class SecretHygieneTests(ProductionTestCase):
    KEY_A = "sk-ant-api03-SECRETSECRETSECRET-abcdef"
    KEY_D = "sk-dashscope-SECRET-0123456789abcdef"

    def test_no_key_in_journal_logs_or_output(self):
        self.write_auth([{"provider": "anthropic", "maxUsd": 1, "expires": "2099-01-01", "grantedBy": "f"},
                         {"provider": "alibaba", "maxUsd": 1, "expires": "2099-01-01", "grantedBy": "f"}])

        def echo_key(req):  # a hostile upstream that echoes the credential back in its error text
            return anthropic_error(401, "authentication_error", f"invalid x-api-key: {req['headers'].get('x-api-key')}")

        def echo_bearer(req):
            return 429, {"error": {"message": f"quota exceeded for {req['headers'].get('authorization')}",
                                   "code": "insufficient_quota"}}
        claude = StubServer({("POST", "/v1/messages"): echo_key})
        qwen = StubServer({("POST", "/compatible-mode/v1/chat/completions"): echo_bearer})
        out, err = io.StringIO(), io.StringIO()
        with claude, qwen, self.env(ANTHROPIC_API_KEY=self.KEY_A, DASTOVIA_ANTHROPIC_BASE_URL=claude.url,
                                    DASHSCOPE_API_KEY=self.KEY_D, DASHSCOPE_BASE_URL=qwen.url), \
                redirect_stdout(out), redirect_stderr(err):
            from dastovia_production.router import Router
            reg, prof, j, gate = self.objects()
            router = Router(reg, prof, j, gate, log=print)
            with self.assertRaises(RouteError):
                router.route("p/e/s/t", "text.reasoning", {"prompt": "x", "maxTokens": 8}, profile="test-two")
            self.assertEqual(claude.requests[0]["headers"]["x-api-key"], self.KEY_A)  # the key was really sent
            from dastovia_production.adapters.lab_scripts import run_command
            import sys
            log = self.state / "logs" / "echo.log"
            run_command([sys.executable, "-c", f"print('leak {self.KEY_A} and {self.KEY_D}')"], log)
        blobs = [j.path.read_text(encoding="utf-8"), log.read_text(encoding="utf-8"), out.getvalue(), err.getvalue()]
        for b in blobs:
            self.assertNotIn(self.KEY_A, b)
            self.assertNotIn(self.KEY_D, b)
        self.assertIn("[REDACTED]", blobs[0])

    def test_commands_do_not_receive_keys(self):
        import sys
        from dastovia_production.adapters.lab_scripts import run_command
        log = self.state / "logs" / "env.log"
        with self.env(DASHSCOPE_API_KEY=self.KEY_D):
            run_command([sys.executable, "-c", "import os;print('has key', 'DASHSCOPE_API_KEY' in os.environ)"], log)
        self.assertIn("has key False", log.read_text(encoding="utf-8"))

    def test_redact_patterns(self):
        s = redact({"h": "Authorization: Bearer abcdefghijklmnop", "k": "x-api-key: sk-ant-xyz123456789"})
        self.assertNotIn("abcdefghijklmnop", json.dumps(s))
        self.assertNotIn("sk-ant-xyz123456789", json.dumps(s))
