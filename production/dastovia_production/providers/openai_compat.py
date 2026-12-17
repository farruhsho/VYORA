"""OpenAI-compatible chat completions, used by Qwen Cloud and local servers."""
from __future__ import annotations

from pathlib import Path

from ..errors import BAD_REQUEST, REFUSAL, UNAVAILABLE, ProviderError, classify_dashscope_code, classify_text
from .base import data_url
from .http import request_json


def build_messages(request: dict) -> list[dict]:
    msgs = []
    if request.get("system"):
        msgs.append({"role": "system", "content": request["system"]})
    images = (request.get("params") or {}).get("images") or []
    if images:
        content = []
        for img in images:
            url = img if str(img).startswith(("http://", "https://", "data:")) else data_url(Path(img))
            content.append({"type": "image_url", "image_url": {"url": url}})
        content.append({"type": "text", "text": request.get("prompt") or ""})
        msgs.append({"role": "user", "content": content})
    else:
        msgs.append({"role": "user", "content": request.get("prompt") or ""})
    return msgs


def chat_completion(url: str, headers: dict, model: str, request: dict, timeout: float, provider: str,
                    extra: dict | None = None) -> dict:
    params = request.get("params") or {}
    body = {"model": model, "messages": build_messages(request),
            "max_tokens": int(request.get("maxTokens") or params.get("maxTokens") or 4096)}
    for k, v in (extra if extra is not None else (params.get("extraBody") or {})).items():
        body.setdefault(k, v)
    _, data, _ = request_json("POST", url, headers=headers, body=body, timeout=timeout, provider=provider)
    if isinstance(data, dict) and data.get("error"):
        err = data["error"]
        code = err.get("code") if isinstance(err, dict) else None
        msg = err.get("message") if isinstance(err, dict) else str(err)
        cls = classify_dashscope_code(str(code), msg) if code else (classify_text(str(err)) or BAD_REQUEST)
        raise ProviderError(cls, f"error in a 200 response: {err}", provider=provider)
    if not isinstance(data, dict):
        raise ProviderError(UNAVAILABLE, f"unexpected response: {data}", provider=provider)
    choices = data.get("choices") or []
    if not choices or not isinstance(choices[0], dict):
        raise ProviderError(UNAVAILABLE, "no choices in the response", provider=provider)
    ch = choices[0]
    if ch.get("finish_reason") == "content_filter":
        raise ProviderError(REFUSAL, "the provider's content filter stopped the answer", provider=provider)
    msg = ch.get("message") or {}
    content = msg.get("content")
    if isinstance(content, list):
        content = "".join(part.get("text", "") for part in content if isinstance(part, dict))
    usage = data.get("usage") or {}
    return {"text": content or "", "files": [], "tokensIn": usage.get("prompt_tokens"),
            "tokensOut": usage.get("completion_tokens"), "units": {}, "servedModel": data.get("model"),
            "finishReason": ch.get("finish_reason")}
