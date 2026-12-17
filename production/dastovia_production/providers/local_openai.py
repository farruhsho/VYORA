"""Any local OpenAI-compatible server: llama.cpp llama-server, Ollama, LM Studio, vLLM.

LOCAL_LLM_BASE_URL, for example http://127.0.0.1:8080/v1 (llama-server),
http://127.0.0.1:11434/v1 (Ollama) or http://127.0.0.1:1234/v1 (LM Studio).
LOCAL_LLM_API_KEY is optional. The model name sent is the registry's
providerModelId, never another one.
"""
from __future__ import annotations

from ..errors import BAD_REQUEST, UNAVAILABLE, ProviderError
from ..secrets import get_secret, get_setting
from .base import Provider
from .openai_compat import chat_completion


class LocalOpenAIProvider(Provider):
    name = "local_openai"

    def __init__(self, timeout: float = 900):
        self.timeout = timeout

    def base(self, entry):
        b = get_setting("LOCAL_LLM_BASE_URL") or (entry.get("runtime") or {}).get("endpoint")
        if not b or "{" in b or "}" in b:
            return None
        return b.rstrip("/")

    def configured(self, entry):
        if not self.base(entry):
            return False, UNAVAILABLE, ("awaiting configuration: LOCAL_LLM_BASE_URL is not set "
                                        "(start llama-server, Ollama or LM Studio first)")
        return True, None, None

    def call(self, entry, request):
        base = self.base(entry)
        if not base:
            raise ProviderError(UNAVAILABLE, "awaiting configuration: LOCAL_LLM_BASE_URL is not set", provider=self.name)
        headers = {}
        key = get_secret("LOCAL_LLM_API_KEY")
        if key:
            headers["Authorization"] = f"Bearer {key}"
        if not (request.get("task") or "").startswith(("text.", "vision.")):
            raise ProviderError(BAD_REQUEST, f"local_openai serves text tasks only, not {request.get('task')}",
                                provider=self.name)
        return chat_completion(base + "/chat/completions", headers, entry["providerModelId"], request,
                               self.timeout, self.name)
