"""Small urllib helpers shared by the HTTP providers. Every failure is classified."""
from __future__ import annotations

import hashlib
import http.client
import json
import os
import socket
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

from ..errors import UNAVAILABLE, BAD_REQUEST, ProviderError, classify_http

LOOPBACK = ("127.0.0.1", "localhost", "::1", "[::1]")


def _opener(url: str):
    host = (urllib.parse.urlsplit(url).hostname or "").lower()
    if host in LOOPBACK or host.endswith(".localhost"):
        return urllib.request.build_opener(urllib.request.ProxyHandler({}))
    return urllib.request.build_opener()


def request_json(method: str, url: str, headers: dict | None = None, body: Any = None,
                 timeout: float = 120, provider: str = "") -> tuple[int, Any, dict]:
    if not url.lower().startswith(("http://", "https://")):
        raise ProviderError(BAD_REQUEST, f"refusing non-http URL scheme: {url[:40]}", provider=provider)
    data = None
    hdrs = {"Accept": "application/json", "User-Agent": "dastovia-production/1.0"}
    hdrs.update(headers or {})
    if body is not None:
        data = json.dumps(body, ensure_ascii=False).encode("utf-8")
        hdrs.setdefault("Content-Type", "application/json")
    req = urllib.request.Request(url, data=data, method=method, headers=hdrs)
    try:
        with _opener(url).open(req, timeout=timeout) as r:
            raw = r.read()
            status = r.status
            rh = {k.lower(): v for k, v in r.headers.items()}
    except urllib.error.HTTPError as e:
        try:
            raw = e.read() or b""
        except Exception:  # noqa: BLE001 - a broken error body is still an error
            raw = b""
        text = raw.decode("utf-8", "replace")
        cls = classify_http(e.code, text)
        raise ProviderError(cls, f"HTTP {e.code}: {text}", http_status=e.code,
                            retry_after=(e.headers.get("retry-after") if e.headers else None), provider=provider)
    except (urllib.error.URLError, TimeoutError, socket.timeout, ConnectionError,
            http.client.HTTPException, OSError) as e:
        reason = getattr(e, "reason", e)
        raise ProviderError(UNAVAILABLE, f"{type(e).__name__}: {reason}", provider=provider)
    text = raw.decode("utf-8", "replace")
    if not text.strip():
        return status, {}, rh
    try:
        return status, json.loads(text), rh
    except json.JSONDecodeError:
        raise ProviderError(UNAVAILABLE, f"HTTP {status}: response is not JSON: {text}", provider=provider)


def download(url: str, dest: str | os.PathLike, timeout: float = 600, provider: str = "",
             headers: dict | None = None) -> dict:
    """Stream a result file to ``dest`` (via a .part file) and return its sha256."""
    if not url.lower().startswith(("http://", "https://")):
        raise ProviderError(BAD_REQUEST, f"refusing to download non-http URL: {url[:40]}", provider=provider)
    dest = Path(dest)
    dest.parent.mkdir(parents=True, exist_ok=True)
    part = dest.with_name(dest.name + ".part")
    h = hashlib.sha256()
    n = 0
    req = urllib.request.Request(url, headers={"User-Agent": "dastovia-production/1.0", **(headers or {})})
    try:
        with _opener(url).open(req, timeout=timeout) as r, open(part, "wb") as f:
            while True:
                chunk = r.read(1 << 20)
                if not chunk:
                    break
                f.write(chunk)
                h.update(chunk)
                n += len(chunk)
            f.flush()
            os.fsync(f.fileno())
    except urllib.error.HTTPError as e:
        part.unlink(missing_ok=True)
        cls = UNAVAILABLE if e.code >= 500 or e.code in (403, 404) else classify_http(e.code, "")
        raise ProviderError(cls, f"download HTTP {e.code} (result URLs expire after 24 h)", http_status=e.code,
                            provider=provider)
    except (urllib.error.URLError, TimeoutError, socket.timeout, ConnectionError, OSError) as e:
        part.unlink(missing_ok=True)
        raise ProviderError(UNAVAILABLE, f"download failed: {type(e).__name__}: {getattr(e, 'reason', e)}",
                            provider=provider)
    os.replace(part, dest)
    return {"path": str(dest), "sha256": h.hexdigest(), "bytes": n}


def sha256_file(path: str | os.PathLike) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()
