"""Anthropic Messages API over raw HTTP (standard library only; no SDK may be installed here).

Key: ANTHROPIC_API_KEY (environment or .env.production.local). Base URL (host only,
the adapter appends /v1/messages): DASTOVIA_ANTHROPIC_BASE_URL, else
https://api.anthropic.com. The registry's runtime.endpoint is documentation and is
never used as a base URL.
API version header: ANTHROPIC_VERSION, default 2026-10-21. A response with
stop_reason "refusal" is a content_refusal (no fallback).
"""
from __future__ import annotations

from pathlib import Path

from ..errors import AUTH, REFUSAL, UNAVAILABLE, ProviderError
from ..secrets import get_secret, get_setting
from .base import Provider, data_url
from .http import request_json

DEFAULT_BASE = "https://api.anthropic.com"
DEFAULT_VERSION = "2026-10-21"


class AnthropicApiProvider(Provider):
    name = "anthropic_api"

    def __init__(self, timeout: float = 600):
        self.timeout = timeout

    def base(self, entry):
        b = (get_setting("DASTOVIA_ANTHROPIC_BASE_URL") or DEFAULT_BASE).rstrip("/")
        if b.endswith("/v1/messages"):
            b = b[: -len("/v1/messages")]
        return b

    def configured(self, entry):
        if not get_secret("ANTHROPIC_API_KEY"):
            return False, AUTH, "awaiting configuration: ANTHROPIC_API_KEY is not set"
        if "{" in self.base(entry) or "}" in self.base(entry):
            return False, AUTH, "awaiting configuration: DASTOVIA_ANTHROPIC_BASE_URL contains a {placeholder}"
        return True, None, None

    def call(self, entry, request):
        key = get_secret("ANTHROPIC_API_KEY")
        if not key:
            raise ProviderError(AUTH, "awaiting configuration: ANTHROPIC_API_KEY is not set", provider=self.name)
        params = request.get("params") or {}
        images = params.get("images") or []
        if images:
            content = []
            for img in images:
                if str(img).startswith(("http://", "https://")):
                    content.append({"type": "image", "source": {"type": "url", "url": img}})
                else:
                    du = data_url(Path(img))
                    mime, b64 = du[5:].split(";base64,", 1)
                    content.append({"type": "image", "source": {"type": "base64", "media_type": mime, "data": b64}})
            content.append({"type": "text", "text": request.get("prompt") or ""})
        else:
            content = request.get("prompt") or ""
        body = {"model": entry["providerModelId"],
                "max_tokens": int(request.get("maxTokens") or params.get("maxTokens") or 4096),
                "messages": [{"role": "user", "content": content}]}
        if request.get("system"):
            body["system"] = request["system"]
        if params.get("effort"):
            body["output_config"] = {"effort": params["effort"]}
        headers = {"x-api-key": key, "anthropic-version": get_setting("ANTHROPIC_VERSION", DEFAULT_VERSION),
                   "content-type": "application/json"}
        _, data, _ = request_json("POST", self.base(entry) + "/v1/messages", headers=headers, body=body,
                                  timeout=self.timeout, provider=self.name)
        if not isinstance(data, dict) or data.get("type") == "error":
            raise ProviderError(UNAVAILABLE, f"unexpected response: {data}", provider=self.name)
        usage = data.get("usage") or {}
        tin = sum(int(usage.get(k) or 0) for k in
                  ("input_tokens", "cache_creation_input_tokens", "cache_read_input_tokens"))
        if data.get("stop_reason") == "refusal":
            cat = (data.get("stop_details") or {}).get("category")
            raise ProviderError(REFUSAL, f"model declined (stop_reason refusal, category {cat})", provider=self.name)
        text = "".join(b.get("text", "") for b in (data.get("content") or []) if isinstance(b, dict) and b.get("type") == "text")
        return {"text": text, "files": [], "tokensIn": tin, "tokensOut": usage.get("output_tokens"), "units": {},
                "servedModel": data.get("model"), "stopReason": data.get("stop_reason")}
