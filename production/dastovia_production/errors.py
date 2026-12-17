"""Error classes shared by every provider, and the rules that classify them.

The router falls back ONLY on quota_or_billing, unavailable and auth; never on
content_refusal or bad_request. Two more classes stop the run without a fallback:
remote_pending (a paid remote job exists and is not finished: resume polls the same
job) and unknown (a failure nobody recognised: a person looks before anything else
is tried).
"""
from __future__ import annotations

from .secrets import redact_text

QUOTA = "quota_or_billing"
AUTH = "auth"
UNAVAILABLE = "unavailable"
REFUSAL = "content_refusal"
BAD_REQUEST = "bad_request"
PENDING = "remote_pending"
UNKNOWN = "unknown"

ERROR_CLASSES = (QUOTA, AUTH, UNAVAILABLE, REFUSAL, BAD_REQUEST, PENDING, UNKNOWN)
FALLBACK_CLASSES = frozenset({QUOTA, UNAVAILABLE, AUTH})
STOP_CLASSES = frozenset({PENDING, UNKNOWN})  # no fallback; the run stops and resume tries again

QUOTA_MARKERS = (
    "oauth_org_not_allowed", "payment is past due", "past due", "insufficient_quota",
    "usage limit", "usage_limit", "rate limit", "rate_limit", "ratelimit", "quota",
    "billing", "arrearage", "credit balance", "out_of_service", "overdue",
    "throttling", "spend limit", "spend_limit", "enforced_spend_limit", "limit reached",
    "out of extra usage", "exceeded your current", "insufficient balance",
    "account is not in good standing", "good standing",
    # the Claude CLI's own plan-limit and extra-usage texts (claude.exe, 2026-12-17)
    "you've hit your", "you\u2019ve hit your", "you've reached your", "you\u2019ve reached your",
    "usage credits", "extra usage", "spend_cap", "org_level_disabled",
)
REFUSAL_MARKERS = (
    "data_inspection_failed", "datainspectionfailed", "inappropriate content",
    "content_policy", "content policy", "content_filter", "content filter",
    "moderation", "safety system", "\"refusal\"", "stop_reason: refusal",
    # Claude CLI refusals (claude.exe, 2026-12-17)
    "usage policy", "unable to respond to this request", "legal/aup", "safeguards flagged",
)
# Too-long prompts and similar: never a quota, never a fallback (the next model gets the same prompt).
BAD_REQUEST_MARKERS = (
    "context limit reached", "prompt is too long", "maximum context length", "context window",
    "context_length_exceeded", "nesting limit reached", "too many tokens",
)
AUTH_MARKERS = (
    "invalid api key", "invalid_api_key", "invalidapikey", "incorrect api key",
    "authentication_error", "authentication failed", "unauthorized", "not logged in",
    "please run /login", "oauth token has expired", "invalid x-api-key",
    "permission_error", "accessdenied", "access denied", "awaiting configuration",
)
UNAVAILABLE_MARKERS = (
    "overloaded", "connection refused", "econnrefused", "timed out", "timeout",
    "service unavailable", "internal server error", "bad gateway",
    "temporarily unavailable", "connection error", "network error", "connection reset",
)


class ProviderError(Exception):
    """A classified failure of one provider call. The message is always redacted."""

    def __init__(self, error_class: str, message: str, http_status: int | None = None,
                 retry_after: str | None = None, provider: str | None = None,
                 remote_task_id: str | None = None):
        assert error_class in ERROR_CLASSES, error_class
        self.error_class = error_class
        # Redact the whole text first, cut afterwards: a cut key would escape the redaction.
        self.message = redact_text(str(message)[:100000])[:600]
        self.remote_task_id = remote_task_id
        self.keep_gpu_lock = False  # set by the ComfyUI adapter when its prompt may still be running
        self.http_status = http_status
        self.retry_after = retry_after
        self.provider = provider
        super().__init__(f"{error_class}: {self.message}")


def _has(text: str, markers) -> bool:
    return any(m in text for m in markers)


def classify_text(text: str) -> str | None:
    """Classify a free-text failure (CLI output, task error message)."""
    t = (text or "").lower()
    if _has(t, REFUSAL_MARKERS):
        return REFUSAL
    if _has(t, BAD_REQUEST_MARKERS):
        return BAD_REQUEST
    if _has(t, QUOTA_MARKERS):
        return QUOTA
    if _has(t, AUTH_MARKERS):
        return AUTH
    if _has(t, UNAVAILABLE_MARKERS):
        return UNAVAILABLE
    return None


def classify_http(status: int, body_text: str) -> str:
    t = (body_text or "").lower()
    if status in (429, 402):
        return QUOTA
    if status == 403:
        if _has(t, QUOTA_MARKERS):
            return QUOTA
        if _has(t, REFUSAL_MARKERS):
            return REFUSAL
        return AUTH
    if status == 401:
        return QUOTA if _has(t, ("oauth_org_not_allowed", "arrearage", "payment is past due")) else AUTH
    if status == 408 or status >= 500:
        return UNAVAILABLE
    if 400 <= status < 500:
        if _has(t, REFUSAL_MARKERS):
            return REFUSAL
        if _has(t, BAD_REQUEST_MARKERS):
            return BAD_REQUEST
        if _has(t, QUOTA_MARKERS):
            return QUOTA
        if _has(t, ("invalid api key", "invalid_api_key", "invalidapikey", "incorrect api key")):
            return AUTH
        return BAD_REQUEST
    return UNAVAILABLE


def classify_dashscope_code(code: str | None, message: str | None) -> str:
    """Model Studio task error codes (async task FAILED results)."""
    c = (code or "").lower()
    if "datainspection" in c or "data_inspection" in c:
        return REFUSAL
    if c.startswith("arrearage") or c.startswith("throttling") or "quota" in c or "out_of_service" in c:
        return QUOTA
    if "invalidapikey" in c or "invalid_api_key" in c or c.startswith("accessdenied") or c.startswith("model.accessdenied"):
        return AUTH
    if c.startswith("internalerror") or c.startswith("systemerror") or "timeout" in c or "serviceunavailable" in c:
        return UNAVAILABLE
    if c.startswith("invalidparameter") or c.startswith("invalid"):
        return BAD_REQUEST
    return classify_text(f"{code} {message}") or BAD_REQUEST
