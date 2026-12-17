"""Local stub HTTP servers for tests only (is_test = True). They answer like the real APIs.

Never used outside production/tests. Each server listens on 127.0.0.1 on a free port,
records every request and replies from a scripted queue per (method, path prefix).
"""
from __future__ import annotations

import json
import os
import tempfile
import threading
import unittest
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from unittest import mock

PRODUCTION = Path(__file__).resolve().parents[1]
FIXTURES = PRODUCTION / "models" / "fixtures"
REGISTRY = FIXTURES / "registry.test.json"
PROFILES = FIXTURES / "profiles.test.json"


class _Handler(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def _serve(self):
        n = int(self.headers.get("Content-Length") or 0)
        body = self.rfile.read(n) if n else b""
        srv: StubServer = self.server.stub  # type: ignore[attr-defined]
        try:
            parsed = json.loads(body) if body else None
        except json.JSONDecodeError:
            parsed = body.decode("utf-8", "replace")
        req = {"method": self.command, "path": self.path, "headers": {k.lower(): v for k, v in self.headers.items()},
               "json": parsed}
        srv.requests.append(req)
        status, payload, headers = srv.reply(req)
        data = payload if isinstance(payload, bytes) else json.dumps(payload).encode("utf-8")
        self.send_response(status)
        ctype = "application/octet-stream" if isinstance(payload, bytes) else "application/json"
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        for k, v in (headers or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(data)

    do_GET = _serve
    do_POST = _serve


class StubServer:
    is_test = True

    def __init__(self, routes: dict | None = None):
        # routes: {(method, path_prefix): [response, ...] or callable(req) -> response}
        # response: (status, payload[, headers]); the last queued response repeats.
        self.routes = routes or {}
        self.requests: list[dict] = []
        self.httpd = ThreadingHTTPServer(("127.0.0.1", 0), _Handler)
        self.httpd.stub = self  # type: ignore[attr-defined]
        self.thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)

    @property
    def url(self) -> str:
        return f"http://127.0.0.1:{self.httpd.server_address[1]}"

    def reply(self, req):
        best = None
        for (method, prefix), resp in self.routes.items():
            if req["method"] == method and req["path"].startswith(prefix):
                if best is None or len(prefix) > len(best[0][1]):
                    best = ((method, prefix), resp)
        if best is None:
            return 404, {"error": {"type": "not_found", "message": "no stub route"}}, None
        key, resp = best
        if callable(resp):
            r = resp(req)
        elif isinstance(resp, list):
            r = resp.pop(0) if len(resp) > 1 else resp[0]
        else:
            r = resp
        return (r + (None,))[:3] if len(r) == 2 else r

    def count(self, method=None, prefix="") -> int:
        return sum(1 for r in self.requests if (method is None or r["method"] == method) and r["path"].startswith(prefix))

    def __enter__(self):
        self.thread.start()
        return self

    def __exit__(self, *exc):
        self.httpd.shutdown()
        self.httpd.server_close()
        return False


def anthropic_ok(text="OK", tin=10, tout=2):
    return 200, {"id": "msg_test", "type": "message", "role": "assistant", "model": "claude-test-model",
                 "content": [{"type": "text", "text": text}], "stop_reason": "end_turn",
                 "usage": {"input_tokens": tin, "output_tokens": tout}}


def anthropic_error(status, etype, message):
    return status, {"type": "error", "error": {"type": etype, "message": message}}


def openai_ok(text="OK", tin=12, tout=3, model="qwen-test-max"):
    return 200, {"id": "chatcmpl-test", "object": "chat.completion", "model": model,
                 "choices": [{"index": 0, "message": {"role": "assistant", "content": text}, "finish_reason": "stop"}],
                 "usage": {"prompt_tokens": tin, "completion_tokens": tout, "total_tokens": tin + tout}}


class ProductionTestCase(unittest.TestCase):
    """Isolated state dir, no real keys file, fixture registry/profiles, empty authorizations."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix="dp_test_")
        self.dir = Path(self.tmp.name)
        self.state = self.dir / "state"
        self.lab = self.dir / "lab"
        self.lab.mkdir()
        self.auth_path = self.dir / "authorizations.json"
        self.write_auth([])
        env = {k: v for k, v in os.environ.items()
               if k not in ("ANTHROPIC_API_KEY", "DASHSCOPE_API_KEY", "LOCAL_LLM_BASE_URL", "LOCAL_LLM_API_KEY",
                            "ANTHROPIC_BASE_URL", "DASTOVIA_ANTHROPIC_BASE_URL", "DASHSCOPE_BASE_URL", "DASHSCOPE_COMPAT_BASE_URL",
                            "DASHSCOPE_WORKSPACE_ID", "DASHSCOPE_REGION", "CLAUDE_CLI", "COMFYUI_URL")}
        env.update({"DASTOVIA_PRODUCTION_STATE": str(self.state), "DASTOVIA_LAB": str(self.lab),
                    "DASTOVIA_ENV_FILE": str(self.dir / "no-such.env"), "DASTOVIA_GPU_LOCK": str(self.lab / "GPU_LOCK.txt"),
                    "DASHSCOPE_POLL_SECONDS": "0.01", "DASHSCOPE_MAX_WAIT_SECONDS": "10",
                    # every fixture model is a candidate; tests of the pin gate switch this off
                    "DASTOVIA_ALLOW_CANDIDATES": "1",
                    "DASTOVIA_SPEND_LEDGER": str(self.dir / "spend" / "ledger.jsonl")})
        self.env_patch = mock.patch.dict(os.environ, env, clear=True)
        self.env_patch.start()

    def tearDown(self):
        self.env_patch.stop()
        self.tmp.cleanup()

    def write_auth(self, grants):
        self.auth_path.write_text(json.dumps({"schemaVersion": 1, "grants": grants}), encoding="utf-8")

    def objects(self):
        from dastovia_production.budget import BudgetGate
        from dastovia_production.journal import Journal
        from dastovia_production.registry import Profiles, Registry
        reg, _ = Registry.load(REGISTRY)
        prof, _ = Profiles.load(reg, PROFILES)
        j = Journal(self.state)
        return reg, prof, j, BudgetGate(j, self.auth_path)

    def router(self, providers=None):
        from dastovia_production.router import Router
        reg, prof, j, gate = self.objects()
        return Router(reg, prof, j, gate, providers=providers), j

    @contextmanager
    def env(self, **kv):
        with mock.patch.dict(os.environ, {k: str(v) for k, v in kv.items()}):
            yield

    def events(self, j, kind=None):
        return [e for e in j.events() if kind is None or e["event"] == kind]
