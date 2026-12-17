"""The provider interface.

``configured(entry)`` -> (ok, error_class, reason) never calls the network for
money; ``call(entry, request)`` performs one call and returns a result dict:

    {"text": str|None, "files": [{"path","sha256","bytes"}], "tokensIn": int|None,
     "tokensOut": int|None, "units": {"second": float, "image": int, ...},
     "tier": str|None, "servedModel": str|None, "reportedCostUsd": float|None}

The request dict carries: task, taskId, prompt, system, maxTokens, params,
outputs (absolute paths), outputDir, onRemoteTask (callable), resumeRemoteTaskId.
Failures raise errors.ProviderError with one of the five error classes.
"""
from __future__ import annotations

import base64
import mimetypes
from pathlib import Path


class Provider:
    name = "base"

    def configured(self, entry: dict) -> tuple[bool, str | None, str | None]:
        return True, None, None

    def call(self, entry: dict, request: dict) -> dict:  # pragma: no cover - interface
        raise NotImplementedError


def output_path(request: dict, index: int, default_name: str) -> Path:
    outs = request.get("outputs") or []
    if index < len(outs):
        return Path(outs[index])
    base = Path(request.get("outputDir") or ".")
    return base / default_name


def data_url(path: str | Path) -> str:
    p = Path(path)
    mime = mimetypes.guess_type(p.name)[0] or "application/octet-stream"
    return f"data:{mime};base64," + base64.b64encode(p.read_bytes()).decode("ascii")
