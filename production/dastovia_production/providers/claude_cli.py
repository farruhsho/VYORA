"""The local ``claude`` command in headless mode: ``claude -p --output-format json``.

The prompt goes through stdin; the system text goes through a temporary file
(``--append-system-prompt-file``), never the command line (Windows caps it at
32,767 characters). Tools are off by default for text tasks (``--tools ""``) so a
prompt cannot start file edits. The JSON result carries ``result``, ``is_error``,
``usage`` and ``total_cost_usd``.

Classification: a refusal (Usage Policy, safeguards) is content_refusal and never
falls back; plan limits, usage credits and extra usage are quota_or_billing (fall
back); "not logged in" is auth (fall back); anything unrecognised is ``unknown``,
which stops the run for a person instead of sending the prompt to the next model.

Money: the registry treats this route as free (plan quota), so the child process
must not be able to bill anything else. It gets an environment without
ANTHROPIC_API_KEY, ANTHROPIC_AUTH_TOKEN, ANTHROPIC_BASE_URL, the Bedrock, Vertex
and Foundry switches, cloud credentials and every other *KEY/TOKEN/SECRET*
variable; only CLAUDE_CODE_OAUTH_TOKEN (a subscription login) is passed through.
"""
from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import sys
import tempfile

from .. import paths
from ..errors import (AUTH, BAD_REQUEST, QUOTA, REFUSAL, UNAVAILABLE, UNKNOWN, ProviderError,
                      classify_text)
from ..secrets import SECRET_NAME_RE
from .base import Provider

# Environment variables that make a child think it runs inside another Claude Code session.
_NESTING_VARS = ("CLAUDECODE", "CLAUDE_CODE_ENTRYPOINT", "CLAUDE_CODE_SSE_PORT")
# Variables that would make the CLI bill an API account or a cloud instead of the plan login.
_BILLING_VARS = re.compile(
    r"^(ANTHROPIC_.*|CLAUDE_CODE_USE_(BEDROCK|VERTEX|FOUNDRY)|CLAUDE_CODE_SKIP_.*_AUTH|AWS_.*|"
    r"GOOGLE_APPLICATION_CREDENTIALS|GOOGLE_CLOUD_PROJECT|CLOUD_ML_REGION|VERTEX_REGION_.*|AZURE_.*)$", re.I)
_PASS_SECRETS = ("CLAUDE_CODE_OAUTH_TOKEN",)
# Short successful answers that are really a limit or a refusal printed as the result.
_SUSPECT_PREFIXES = ("claude code is unable to respond", "you've hit your", "you\u2019ve hit your",
                     "you've reached your", "you\u2019ve reached your", "this model's safeguards",
                     "api error", "credit balance is too low")


def child_env() -> dict[str, str]:
    env = {}
    for k, v in os.environ.items():
        if k in _NESTING_VARS or _BILLING_VARS.match(k):
            continue
        if SECRET_NAME_RE.search(k) and k not in _PASS_SECRETS:
            continue
        env[k] = v
    # The child must not read the repository key file either.
    env["DASTOVIA_ENV_FILE"] = os.devnull
    return env


def find_claude() -> str | None:
    return os.environ.get("CLAUDE_CLI") or shutil.which("claude")


def _parse_json_output(out: str) -> dict | None:
    out = (out or "").strip()
    if not out:
        return None
    try:
        v = json.loads(out)
        if isinstance(v, list):  # some versions print a list of events; take the result event
            for item in reversed(v):
                if isinstance(item, dict) and item.get("type") == "result":
                    return item
            return None
        return v if isinstance(v, dict) else None
    except json.JSONDecodeError:
        for line in reversed(out.splitlines()):
            try:
                v = json.loads(line)
                if isinstance(v, dict):
                    return v
            except json.JSONDecodeError:
                continue
    return None


class ClaudeCliProvider(Provider):
    name = "claude_cli"

    def __init__(self, timeout: float = 900):
        self.timeout = timeout

    def configured(self, entry):
        exe = find_claude()
        if not exe:
            return False, UNAVAILABLE, "claude command is not installed (not on PATH; or set CLAUDE_CLI)"
        return True, None, None

    def command(self, entry: dict, request: dict) -> list[str]:
        exe = find_claude()
        if not exe:
            raise ProviderError(UNAVAILABLE, "claude command is not installed", provider=self.name)
        if exe.lower().endswith(".py"):
            cmd = [sys.executable, exe]
        elif exe.lower().endswith((".cmd", ".bat", ".ps1")):
            # cmd.exe re-parses the line (8191-character cap, & | % quoting): unsafe for prompts.
            raise ProviderError(BAD_REQUEST, f"refusing a shell shim for claude ({os.path.basename(exe)}); "
                                "install the native claude executable or set CLAUDE_CLI to it", provider=self.name)
        else:
            cmd = [exe]
        params = request.get("params") or {}
        cmd += ["-p", "--output-format", "json", "--no-session-persistence"]
        model = entry.get("providerModelId")
        if model and model not in ("default", "claude-cli-default"):
            cmd += ["--model", model]
        cmd += ["--tools", params.get("tools", "")]
        if params.get("maxBudgetUsd") is not None:
            cmd += ["--max-budget-usd", str(params["maxBudgetUsd"])]
        return cmd

    def call(self, entry, request):
        cmd = self.command(entry, request)
        env = child_env()
        cwd = request.get("cwd") or str(paths.state_dir())
        os.makedirs(cwd, exist_ok=True)
        sys_file = None
        if request.get("system"):
            fd, sys_file = tempfile.mkstemp(prefix="dp_system_", suffix=".md")
            with os.fdopen(fd, "w", encoding="utf-8") as f:
                f.write(request["system"])
            cmd += ["--append-system-prompt-file", sys_file]
        try:
            proc = subprocess.run(cmd, input=request.get("prompt") or "", capture_output=True, text=True,
                                  encoding="utf-8", errors="replace", timeout=self.timeout, env=env, cwd=cwd)
        except FileNotFoundError:
            raise ProviderError(UNAVAILABLE, "claude command not found", provider=self.name)
        except subprocess.TimeoutExpired:
            raise ProviderError(UNAVAILABLE, f"claude did not answer within {self.timeout:.0f} s", provider=self.name)
        except OSError as e:  # e.g. WinError 206: command line too long - the request, not the install
            raise ProviderError(BAD_REQUEST, f"cannot start claude: {e}", provider=self.name)
        finally:
            if sys_file:
                try:
                    os.unlink(sys_file)
                except OSError:
                    pass
        parsed = _parse_json_output(proc.stdout)
        if parsed is None:
            text = (proc.stderr or "") + "\n" + (proc.stdout or "")
            cls = classify_text(text) or UNKNOWN
            raise ProviderError(cls, f"claude exit {proc.returncode}, unparsable output: {text.strip()}",
                                provider=self.name)
        subtype = parsed.get("subtype") or "success"
        result_text = parsed.get("result")
        if parsed.get("is_error") or subtype != "success" or proc.returncode != 0:
            text = " ".join(str(x) for x in (subtype if subtype != "success" else "", result_text or "",
                                             parsed.get("error") or "", proc.stderr or "") if x).strip()
            cls = classify_text(text)
            if cls is None:
                # Fall back only on a positively recognised quota, auth or outage text.
                cls = BAD_REQUEST if subtype.startswith("error_max") else UNKNOWN
            raise ProviderError(cls, f"claude reported an error (exit {proc.returncode}): {text}",
                                provider=self.name)
        rt = (result_text or "").strip()
        if len(rt) < 600 and rt.lower().startswith(_SUSPECT_PREFIXES):
            cls = classify_text(rt) or UNKNOWN
            raise ProviderError(cls, f"claude answered with a limit or refusal text instead of a result: {rt}",
                                provider=self.name)
        usage = parsed.get("usage") or {}
        tin = sum(int(usage.get(k) or 0) for k in
                  ("input_tokens", "cache_creation_input_tokens", "cache_read_input_tokens")) if usage else None
        tout = usage.get("output_tokens") if usage else None
        served = None
        mu = parsed.get("modelUsage")
        if isinstance(mu, dict) and mu:
            served = ",".join(sorted(mu.keys()))
        return {"text": result_text or "", "files": [], "tokensIn": tin, "tokensOut": tout, "units": {},
                "servedModel": served, "reportedCostUsd": parsed.get("total_cost_usd"),
                "sessionId": parsed.get("session_id")}


__all__ = ["ClaudeCliProvider", "find_claude", "child_env", "QUOTA", "AUTH", "REFUSAL"]
