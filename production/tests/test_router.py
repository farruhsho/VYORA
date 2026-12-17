"""Router: fallback only on quota/billing, outage and auth; never on refusal or bad request;
never outside the profile chain; every attempt journaled with model, tokens, seconds, cost."""
from __future__ import annotations

import socket

from dastovia_production.registry import RegistryError, UnknownModelKey
from dastovia_production.router import RouteError

from .stubs import ProductionTestCase, StubServer, anthropic_error, anthropic_ok, openai_ok

GRANTS = [{"provider": "anthropic", "maxUsd": 1.0, "expires": "2099-12-31", "grantedBy": "test", "note": "is_test"},
          {"provider": "alibaba", "maxUsd": 1.0, "expires": "2099-12-31", "grantedBy": "test", "note": "is_test"}]


class RouterFallbackTests(ProductionTestCase):
    def setUp(self):
        super().setUp()
        self.write_auth(GRANTS)

    def _route_with_claude_error(self, status, etype, message, profile="test-text"):
        claude = StubServer({("POST", "/v1/messages"): [anthropic_error(status, etype, message)]})
        qwen = StubServer({("POST", "/compatible-mode/v1/chat/completions"): [openai_ok("OK from qwen", 100, 20)]})
        with claude, qwen, self.env(ANTHROPIC_API_KEY="sk-ant-test-key-000000", DASTOVIA_ANTHROPIC_BASE_URL=claude.url,
                                    DASHSCOPE_API_KEY="sk-test-dashscope-0000000", DASHSCOPE_BASE_URL=qwen.url):
            router, j = self.router()
            res = router.route("rang-pepel/e01/plan/t1", "text.reasoning", {"prompt": "Reply with OK", "maxTokens": 16},
                               profile=profile)
        return res, j, claude, qwen

    def _assert_fell_back(self, res, j, claude, qwen, cls):
        self.assertEqual(res.key, "alibaba.qwen4@test-max")
        self.assertEqual(res.result["text"], "OK from qwen")
        self.assertEqual(claude.count("POST"), 1)
        self.assertEqual(qwen.count("POST"), 1)
        attempts = self.events(j, "attempt")
        self.assertEqual([a["model"] for a in attempts], ["anthropic.claude@test-api", "alibaba.qwen4@test-max"])
        self.assertEqual(attempts[0]["errorClass"], cls)
        self.assertIsNone(attempts[1]["errorClass"])
        self.assertEqual((attempts[1]["tokensIn"], attempts[1]["tokensOut"]), (100, 20))
        # cost from the fixture registry price: 100 * 0.5/1M + 20 * 1.5/1M
        self.assertAlmostEqual(attempts[1]["costUsd"], 100 * 0.5e-6 + 20 * 1.5e-6, places=9)
        self.assertIsInstance(attempts[1]["seconds"], float)
        fb = self.events(j, "fallback")
        self.assertEqual(len(fb), 1)
        self.assertEqual((fb[0]["from"], fb[0]["to"]), ("anthropic.claude@test-api", "alibaba.qwen4@test-max"))
        self.assertTrue(fb[0]["reason"].startswith(cls))

    def test_fallback_on_429(self):
        r = self._route_with_claude_error(429, "rate_limit_error", "Number of request tokens has exceeded your rate limit")
        self._assert_fell_back(*r, "quota_or_billing")

    def test_fallback_on_402(self):
        r = self._route_with_claude_error(402, "billing_error", "Your credit balance is too low")
        self._assert_fell_back(*r, "quota_or_billing")

    def test_fallback_on_403_oauth_org_not_allowed(self):
        r = self._route_with_claude_error(403, "permission_error", "oauth_org_not_allowed: this organization is not allowed")
        self._assert_fell_back(*r, "quota_or_billing")

    def test_fallback_on_403_payment_past_due(self):
        r = self._route_with_claude_error(403, "permission_error", "Your payment is past due")
        self._assert_fell_back(*r, "quota_or_billing")

    def test_fallback_on_5xx_and_auth(self):
        self._assert_fell_back(*self._route_with_claude_error(529, "overloaded_error", "Overloaded"), "unavailable")

    def test_fallback_on_401(self):
        self._assert_fell_back(*self._route_with_claude_error(401, "authentication_error", "invalid x-api-key"), "auth")

    def test_fallback_on_connection_refused(self):
        s = socket.socket()
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
        s.close()  # nothing listens there now
        qwen = StubServer({("POST", "/compatible-mode/v1/chat/completions"): [openai_ok()]})
        with qwen, self.env(ANTHROPIC_API_KEY="sk-ant-test-key-000000", DASTOVIA_ANTHROPIC_BASE_URL=f"http://127.0.0.1:{port}",
                            DASHSCOPE_API_KEY="sk-test-dashscope-0000000", DASHSCOPE_BASE_URL=qwen.url):
            router, j = self.router()
            res = router.route("p/e/s/t", "text.reasoning", {"prompt": "hi", "maxTokens": 8}, profile="test-two")
        self.assertEqual(res.key, "alibaba.qwen4@test-max")
        self.assertEqual(self.events(j, "attempt")[0]["errorClass"], "unavailable")

    def test_awaiting_configuration_falls_back_without_sending(self):
        qwen = StubServer({("POST", "/compatible-mode/v1/chat/completions"): [openai_ok()]})
        with qwen, self.env(DASHSCOPE_API_KEY="sk-test-dashscope-0000000", DASHSCOPE_BASE_URL=qwen.url):
            router, j = self.router()
            res = router.route("p/e/s/t", "text.reasoning", {"prompt": "hi", "maxTokens": 8}, profile="test-two")
        self.assertEqual(res.key, "alibaba.qwen4@test-max")
        a = self.events(j, "attempt")[0]
        self.assertEqual(a["errorClass"], "auth")
        self.assertIn("awaiting configuration", a["message"])

    def test_no_fallback_on_content_refusal(self):
        refusal = (200, {"id": "msg", "type": "message", "role": "assistant", "model": "claude-test-model", "content": [],
                         "stop_reason": "refusal", "stop_details": {"type": "refusal", "category": None},
                         "usage": {"input_tokens": 5, "output_tokens": 0}})
        claude = StubServer({("POST", "/v1/messages"): [refusal]})
        qwen = StubServer({("POST", "/compatible-mode/v1/chat/completions"): [openai_ok()]})
        with claude, qwen, self.env(ANTHROPIC_API_KEY="sk-ant-test-key-000000", DASTOVIA_ANTHROPIC_BASE_URL=claude.url,
                                    DASHSCOPE_API_KEY="sk-test-dashscope-0000000", DASHSCOPE_BASE_URL=qwen.url):
            router, j = self.router()
            with self.assertRaises(RouteError) as cm:
                router.route("p/e/s/t", "text.reasoning", {"prompt": "x", "maxTokens": 8}, profile="test-text")
        self.assertEqual(cm.exception.error_class, "content_refusal")
        self.assertFalse(cm.exception.transient)
        self.assertEqual(qwen.count(), 0)
        self.assertEqual(self.events(j, "fallback"), [])

    def test_no_fallback_on_dashscope_data_inspection(self):
        qwen = StubServer({("POST", "/compatible-mode/v1/chat/completions"): [
            (400, {"code": "DataInspectionFailed", "message": "Input or output data may contain inappropriate content."})]})
        local = StubServer({("POST", "/v1/chat/completions"): [openai_ok()]})
        with qwen, local, self.env(DASHSCOPE_API_KEY="sk-test-dashscope-0000000", DASHSCOPE_BASE_URL=qwen.url,
                                   LOCAL_LLM_BASE_URL=local.url + "/v1"):
            router, j = self.router()
            with self.assertRaises(RouteError) as cm:
                router.route("p/e/s/t", "text.reasoning", {"prompt": "x", "maxTokens": 8}, profile="test-text")
        self.assertEqual(cm.exception.error_class, "content_refusal")
        self.assertEqual(local.count(), 0)

    def test_no_fallback_on_bad_request(self):
        claude = StubServer({("POST", "/v1/messages"): [anthropic_error(400, "invalid_request_error", "max_tokens: bad")]})
        qwen = StubServer({("POST", "/compatible-mode/v1/chat/completions"): [openai_ok()]})
        with claude, qwen, self.env(ANTHROPIC_API_KEY="sk-ant-test-key-000000", DASTOVIA_ANTHROPIC_BASE_URL=claude.url,
                                    DASHSCOPE_API_KEY="sk-test-dashscope-0000000", DASHSCOPE_BASE_URL=qwen.url):
            router, j = self.router()
            with self.assertRaises(RouteError) as cm:
                router.route("p/e/s/t", "text.reasoning", {"prompt": "x", "maxTokens": 8}, profile="test-text")
        self.assertEqual(cm.exception.error_class, "bad_request")
        self.assertEqual(qwen.count(), 0)

    def test_never_falls_back_outside_the_profile(self):
        # test-two = [claude api, qwen max]; the registry also has qwen "test-outside" and a local model
        # for text.reasoning. Both chain members hit quotas: the router must stop, not try the others.
        claude = StubServer({("POST", "/v1/messages"): [anthropic_error(429, "rate_limit_error", "rate limit")]})
        qwen = StubServer({("POST", "/compatible-mode/v1/chat/completions"): [
            (429, {"error": {"message": "You exceeded your current quota", "type": "insufficient_quota",
                             "code": "insufficient_quota"}})]})
        local = StubServer({("POST", "/v1/chat/completions"): [openai_ok()]})
        with claude, qwen, local, self.env(ANTHROPIC_API_KEY="sk-ant-test-key-000000", DASTOVIA_ANTHROPIC_BASE_URL=claude.url,
                                           DASHSCOPE_API_KEY="sk-test-dashscope-0000000", DASHSCOPE_BASE_URL=qwen.url,
                                           LOCAL_LLM_BASE_URL=local.url + "/v1"):
            router, j = self.router()
            with self.assertRaises(RouteError) as cm:
                router.route("p/e/s/t", "text.reasoning", {"prompt": "x", "maxTokens": 8}, profile="test-two")
        self.assertTrue(cm.exception.transient)
        self.assertEqual(cm.exception.error_class, "quota_or_billing")
        self.assertEqual(local.count(), 0)
        models = {a["model"] for a in self.events(j, "attempt")}
        self.assertEqual(models, {"anthropic.claude@test-api", "alibaba.qwen4@test-max"})
        self.assertEqual(qwen.count(), 1)  # only the chain key, never qwen4@test-outside

    def test_pinned_key_is_exact_and_unknown_keys_are_refused(self):
        router, _ = self.router()
        self.assertEqual(router.chain("text.reasoning", model="alibaba.qwen4@test-max"), ["alibaba.qwen4@test-max"])
        with self.assertRaises(UnknownModelKey):
            router.chain("text.reasoning", model="alibaba.qwen4@test-max-2")  # a different version: refused
        with self.assertRaises(UnknownModelKey):
            router.chain("text.reasoning", model="alibaba.qwen4")  # no version: refused
        with self.assertRaises(RegistryError):
            router.chain("video.i2v", model="alibaba.qwen4@test-max")  # does not declare the task

    def test_chain_is_exactly_the_profile(self):
        router, _ = self.router()
        self.assertEqual(router.chain("text.reasoning", profile="test-text"),
                         ["anthropic.claude@test-api", "alibaba.qwen4@test-max", "local-oss.qwen4@test-35b-a3b"])
        with self.assertRaises(RegistryError):
            router.chain("video.t2v", profile="test-text")  # profile has no chain for it: no guessing


class ClaudeCliRouteTests(ProductionTestCase):
    def _fake_cli(self, body: str) -> str:
        p = self.dir / "fake_claude.py"
        p.write_text(body, encoding="utf-8")
        return str(p)

    def test_cli_success_is_parsed(self):
        cli = self._fake_cli(
            "import json,sys\nsys.stdin.read()\n"
            "print(json.dumps({'type':'result','subtype':'success','is_error':False,'result':'OK',"
            "'usage':{'input_tokens':7,'output_tokens':1},'total_cost_usd':0.0012}))\n")
        with self.env(CLAUDE_CLI=cli):
            router, j = self.router()
            res = router.route("p/e/s/t", "text.reasoning", {"prompt": "Reply with OK"}, profile="test-cli")
        self.assertEqual(res.key, "anthropic.claude-cli@test")
        self.assertEqual(res.result["text"], "OK")
        a = self.events(j, "attempt")[0]
        self.assertEqual((a["tokensIn"], a["tokensOut"], a["costUsd"], a["reportedCostUsd"]), (7, 1, 0.0, 0.0012))

    def test_cli_usage_limit_falls_back_to_local(self):
        cli = self._fake_cli(
            "import json,sys\nsys.stdin.read()\n"
            "print(json.dumps({'type':'result','subtype':'success','is_error':True,"
            "'result':'Claude AI usage limit reached|1766000000'}))\nsys.exit(1)\n")
        local = StubServer({("POST", "/v1/chat/completions"): [openai_ok("OK local", model="qwen-test-local")]})
        with local, self.env(CLAUDE_CLI=cli, LOCAL_LLM_BASE_URL=local.url + "/v1"):
            router, j = self.router()
            res = router.route("p/e/s/t", "text.reasoning", {"prompt": "Reply with OK"}, profile="test-cli")
        self.assertEqual(res.key, "local-oss.qwen4@test-35b-a3b")
        self.assertEqual(self.events(j, "attempt")[0]["errorClass"], "quota_or_billing")
        self.assertEqual(local.requests[0]["json"]["model"], "qwen-test-local")

    def test_cli_not_installed_is_reported_cleanly(self):
        from unittest import mock
        from dastovia_production.providers import claude_cli
        with mock.patch.object(claude_cli.shutil, "which", return_value=None):
            ok, cls, reason = claude_cli.ClaudeCliProvider().configured({})
        self.assertFalse(ok)
        self.assertEqual(cls, "unavailable")
        self.assertIn("not installed", reason)
