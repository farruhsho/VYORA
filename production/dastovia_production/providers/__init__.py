"""Providers and how a registry entry maps to one.

runtime.kind "cli" + provider "anthropic"        -> claude_cli
runtime.kind "api" + provider "anthropic"        -> anthropic_api
runtime.kind "api" + provider "alibaba"          -> qwen_cloud
runtime.kind "local" + tool llama.cpp|ollama|lmstudio|vllm|openai-compatible -> local_openai
runtime.kind "local" + tool comfyui              -> comfyui
Anything else has no adapter yet and is reported as unavailable (never swapped).
"""
from __future__ import annotations

from .anthropic_api import AnthropicApiProvider
from .base import Provider
from .claude_cli import ClaudeCliProvider
from .local_openai import LocalOpenAIProvider
from .qwen_cloud import QwenCloudProvider

OPENAI_LOCAL_TOOLS = ("llama.cpp", "ollama", "lmstudio", "vllm", "openai-compatible")
API_PROVIDERS = {"anthropic": "anthropic_api", "alibaba": "qwen_cloud"}


class NotRoutable(Exception):
    """The model router cannot call this entry. error_class tells the router what to do:
    "unavailable" (no adapter for that API yet: try the next key) or "bad_request" (a local
    tool that runs as a task step: the contract must give params.command or params.labScript)."""

    def __init__(self, message: str, error_class: str = "unavailable"):
        self.error_class = error_class
        super().__init__(message)


def adapter_name(entry: dict) -> str:
    rt = entry.get("runtime") or {}
    kind = rt.get("kind")
    tool = (rt.get("local") or {}).get("tool")
    prov = entry.get("provider")
    if kind == "cli":
        if prov == "anthropic":
            return "claude_cli"
        raise NotRoutable(f"no CLI adapter for provider {prov!r}; run it as a task step "
                          "(params.command or params.labScript)", "bad_request")
    if kind == "api":
        if prov in API_PROVIDERS:
            return API_PROVIDERS[prov]
        raise NotRoutable(f"no API adapter for provider {prov!r} yet (registry entry {entry.get('key')})")
    if kind == "local":
        if tool in OPENAI_LOCAL_TOOLS:
            return "local_openai"
        if tool == "comfyui":
            return "comfyui"
        raise NotRoutable(f"{entry.get('key')} runs locally with {tool!r}: give the task params.command or "
                          "params.labScript (or adapter lab_script/ffmpeg); the model router cannot call it", "bad_request")
    raise NotRoutable(f"unknown runtime kind {kind!r}")


def default_providers() -> dict[str, Provider]:
    from ..adapters.comfyui import ComfyUIProvider
    return {"claude_cli": ClaudeCliProvider(), "anthropic_api": AnthropicApiProvider(),
            "qwen_cloud": QwenCloudProvider(), "local_openai": LocalOpenAIProvider(), "comfyui": ComfyUIProvider()}


__all__ = ["Provider", "NotRoutable", "adapter_name", "default_providers", "AnthropicApiProvider",
           "ClaudeCliProvider", "LocalOpenAIProvider", "QwenCloudProvider"]
