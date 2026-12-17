"""Keys come only from environment variables or the gitignored .env.production.local.

Nothing in this package prints, logs or journals a key: every journal line and
every captured log passes through :func:`redact`.
"""
from __future__ import annotations

import os
import re
import threading
from typing import Any

from . import paths

SECRET_NAME_RE = re.compile(r"(KEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL)", re.I)
REDACTED = "[REDACTED]"

_PATTERNS = [
    re.compile(r"sk-ant-[A-Za-z0-9_\-]{6,}"),
    re.compile(r"\bsk-[A-Za-z0-9_\-]{12,}"),
    re.compile(r"(?i)(bearer\s+)[A-Za-z0-9._\-~+/=]{8,}"),
    re.compile(r"(?i)(x-api-key[\"']?\s*[:=]\s*[\"']?)[^\s\"',}]{6,}"),
    re.compile(r"(?i)(api[_-]?key[\"']?\s*[:=]\s*[\"']?)[^\s\"',}]{8,}"),
]

_lock = threading.Lock()
_cache: dict[str, Any] = {"path": None, "mtime": None, "values": {}}


def _read_env_file() -> dict[str, str]:
    p = paths.env_file_path()
    try:
        st = p.stat()
    except OSError:
        return {}
    with _lock:
        if _cache["path"] == str(p) and _cache["mtime"] == st.st_mtime:
            return dict(_cache["values"])
        values: dict[str, str] = {}
        try:
            text = p.read_text(encoding="utf-8", errors="replace")
        except OSError:
            return {}
        for line in text.splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            if line.startswith("export "):
                line = line[7:].strip()
            k, v = line.split("=", 1)
            k, v = k.strip(), v.strip()
            if len(v) >= 2 and v[0] == v[-1] and v[0] in "\"'":
                v = v[1:-1]
            if k:
                values[k] = v
        _cache.update(path=str(p), mtime=st.st_mtime, values=values)
        return dict(values)


def get_secret(name: str) -> str | None:
    """Environment first, then the gitignored env file. Empty means missing."""
    v = os.environ.get(name)
    if v:
        return v
    v = _read_env_file().get(name)
    return v or None


def get_setting(name: str, default: str | None = None) -> str | None:
    """Non-secret settings (base URLs, regions) from the same two places."""
    v = os.environ.get(name)
    if v:
        return v
    return _read_env_file().get(name) or default


def known_secret_values() -> list[str]:
    vals = set()
    for source in (os.environ, _read_env_file()):
        for k, v in source.items():
            if v and len(v) >= 6 and SECRET_NAME_RE.search(k):
                vals.add(v)
    return sorted(vals, key=len, reverse=True)


_MIN_FRAGMENT = 4


def _redact_fragments(text: str, secrets_: list[str]) -> str:
    """A text cut somewhere may end with the start of a key or begin with its end."""
    for v in secrets_:
        for k in range(min(len(v) - 1, len(text)), _MIN_FRAGMENT - 1, -1):
            if text.endswith(v[:k]):
                text = text[:-k] + REDACTED
                break
        for k in range(min(len(v) - 1, len(text)), _MIN_FRAGMENT - 1, -1):
            if text.startswith(v[-k:]):
                text = REDACTED + text[k:]
                break
    return text


def redact_text(text: str, extra: list[str] | None = None) -> str:
    if not text:
        return text
    secrets_ = [v for v in (extra or []) + known_secret_values() if v]
    for v in secrets_:
        if v in text:
            text = text.replace(v, REDACTED)
    text = _redact_fragments(text, secrets_)
    for pat in _PATTERNS:
        if pat.groups:
            text = pat.sub(lambda m: m.group(1) + REDACTED, text)
        else:
            text = pat.sub(REDACTED, text)
    return text


def redact(obj: Any, extra: list[str] | None = None) -> Any:
    if isinstance(obj, str):
        return redact_text(obj, extra)
    if isinstance(obj, dict):
        return {k: redact(v, extra) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [redact(v, extra) for v in obj]
    return obj
