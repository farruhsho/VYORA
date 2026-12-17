"""The dp.py commands end to end, against the fixture registry and a fake claude CLI (is_test)."""
from __future__ import annotations

import io
import json
from contextlib import redirect_stdout

from dastovia_production.cli import main

from .stubs import PROFILES, REGISTRY, ProductionTestCase


class CliTests(ProductionTestCase):
    def dp(self, *args) -> tuple[int, str]:
        out = io.StringIO()
        with redirect_stdout(out):
            code = main(["--registry", str(REGISTRY), "--profiles", str(PROFILES), "--state", str(self.state),
                         "--authorizations", str(self.auth_path), *args])
        return code, out.getvalue()

    def test_validate_models_and_dry_run(self):
        code, out = self.dp("validate", "--tasks-root", str(self.dir))
        self.assertEqual(code, 0, out)
        code, out = self.dp("models", "list", "--task", "video.i2v")
        self.assertIn("alibaba.wan@test-3.0", out)
        self.assertNotIn("qwen4", out)
        code, out = self.dp("route-test", "--dry-run", "--profile", "test-text")
        self.assertEqual(code, 0)
        self.assertIn("nothing was sent", out)
        self.assertIn("awaiting configuration", out)
        code, _ = self.dp("route-test", "--dry-run", "--model", "alibaba.qwen4@test-max-2")
        self.assertEqual(code, 1)  # an unknown version is refused, never substituted

    def test_route_test_uses_the_pinned_model_and_costs(self):
        cli = self.dir / "fake_claude.py"
        cli.write_text("import json,sys\nsys.stdin.read()\nprint(json.dumps({'type':'result','subtype':'success',"
                       "'is_error':False,'result':'OK','usage':{'input_tokens':3,'output_tokens':1}}))\n",
                       encoding="utf-8")
        with self.env(CLAUDE_CLI=str(cli)):
            code, out = self.dp("route-test", "--model", "anthropic.claude-cli@test")
        self.assertEqual(code, 0, out)
        self.assertIn("answered by anthropic.claude-cli@test", out)
        code, out = self.dp("costs", "--json")
        self.assertEqual(json.loads(out)["anthropic.claude-cli@test"]["calls"], 1)

    def test_hardware_json_and_download_refusal(self):
        target = self.dir / "hw.json"
        code, out = self.dp("hardware", "--json", str(target), "--check-download", "100000")
        self.assertEqual(code, 1)
        self.assertIn("REFUSED", out)
        self.assertIn("downloadCheck", json.loads(target.read_text(encoding="utf-8")))

    def test_run_status_approve_cycle(self):
        tasks = self.dir / "t.json"
        tasks.write_text(json.dumps({"schemaVersion": 1, "project": "rang-pepel", "tasks": [
            {"id": "rang-pepel/e01/prep/a", "project": "rang-pepel", "kind": "prep", "skill": None,
             "needs": {"task": "prep", "profile": "test-local", "model": None},
             "inputs": {"files": {}, "params": {"command": ["python", "-c",
                        "import sys;open(sys.argv[1],'w').write('x')", "{out[0]}"]}},
             "outputs": ["e01/a.txt"], "accept": [{"check": "exists"}, {"check": "human", "what": "check the text"}],
             "budgetUsd": 0, "gpu": False, "dependsOn": []}]}), encoding="utf-8")
        code, out = self.dp("run", str(tasks))
        self.assertEqual(code, 3, out)  # waiting for a person
        code, out = self.dp("approve", str(tasks), "rang-pepel/e01/prep/a", "--by", "founder")
        self.assertEqual(code, 0, out)
        code, out = self.dp("status", str(tasks))
        self.assertEqual(code, 0, out)
        self.assertIn("done 1", out)
