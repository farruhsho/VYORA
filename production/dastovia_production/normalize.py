"""One place that turns a task's params into the exact parameters a provider is sent.

The budget estimate and the adapters both call these functions, so the gate prices
exactly what goes over the wire (review finding: the two used to read the two levels
of params in opposite order, and a cheap estimate could approve an expensive call).
Rule: params.parameters.* is what DashScope receives; a top-level value is copied in
only when parameters lacks it.
"""
from __future__ import annotations

VIDEO_TOP_LEVEL = ("resolution", "ratio", "duration", "audio", "seed", "prompt_extend", "fps")
IMAGE_TOP_LEVEL = ("size", "n", "negative_prompt", "seed", "prompt_extend")


def video_parameters(params: dict) -> dict:
    params = params or {}
    parameters = dict(params.get("parameters") or {})
    for k in VIDEO_TOP_LEVEL:
        if k in params and k not in parameters:
            parameters[k] = params[k]
    if "durationSec" in params and "duration" not in parameters:
        parameters["duration"] = params["durationSec"]
    if str(params.get("promptRewrite", "")).lower() == "off":
        parameters.setdefault("prompt_extend", False)
    parameters.setdefault("watermark", False)
    return parameters


def video_media(params: dict) -> list[dict]:
    """Media items as written in the task (no validation here; the adapter validates)."""
    raw = (params or {}).get("media") or []
    if isinstance(raw, dict):  # {"first_frame": url, "reference_image": [url, ...]}
        raw = [{"type": k, "url": u} for k, v in raw.items() for u in (v if isinstance(v, list) else [v])]
    return [m for m in raw if isinstance(m, dict)]


def image_parameters(params: dict) -> dict:
    params = params or {}
    parameters = dict(params.get("parameters") or {})
    for k in IMAGE_TOP_LEVEL:
        if k in params and k not in parameters:
            parameters[k] = params[k]
    if "size" not in parameters and params.get("w") and params.get("h"):
        parameters["size"] = f"{int(params['w'])}*{int(params['h'])}"
    if params.get("negativePrompt") and "negative_prompt" not in parameters:
        parameters["negative_prompt"] = params["negativePrompt"]
    parameters.setdefault("watermark", False)
    return parameters


def chat_body_extras(params: dict) -> dict:
    """Extra body keys for OpenAI-compatible chat. thinkingBudget / enableThinking are
    sent explicitly so a thinking model cannot bill an unbounded chain of thought."""
    params = params or {}
    extra = dict(params.get("extraBody") or {})
    if params.get("thinkingBudget") is not None and "thinking_budget" not in extra:
        extra["thinking_budget"] = int(params["thinkingBudget"])
    if params.get("enableThinking") is not None and "enable_thinking" not in extra:
        extra["enable_thinking"] = bool(params["enableThinking"])
    return extra
