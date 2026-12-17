"""The model router: try a profile chain in order, fall back only where allowed.

- The chain is exactly the profile's list (or one pinned key). Nothing else is tried.
- A profile chain may only use registry keys with status "pinned"; a candidate key in
  a chain is skipped (journaled as not_pinned) unless the run says --allow-candidates
  (or env DASTOVIA_ALLOW_CANDIDATES=1). A key pinned in the task contract or on the
  command line is an explicit human choice and is always allowed.
- Falls back ONLY on quota_or_billing, unavailable and auth (and on a budget refusal or
  a not_pinned skip, which send nothing); never on content_refusal or bad_request.
  remote_pending and unknown stop the run (no fallback); resume continues there.
- Every attempt and fallback is journaled with model key, tokens, seconds and cost.
  A cost the provider does not report is journaled as the estimate (costSource
  "estimate") and counted against the grant.
- Every priced call reserves its estimate in the lab-wide spend ledger before it is
  sent (budget.py) and settles it afterwards.
- An async remote task id (DashScope, ComfyUI) is journaled as soon as it exists. If
  polling or the download fails, the reservation stays open and the run stops; a
  resume polls (or downloads) the same task instead of paying for a second one.
- The served model is compared with the registry's providerModelId for every hosted
  modality; a mismatch is a failed attempt (no silent version change).
"""
from __future__ import annotations

import datetime as _dt
import os
import time
from dataclasses import dataclass, field

from .budget import BudgetGate, cost_from_result, estimate_cost
from .errors import (AUTH, BAD_REQUEST, FALLBACK_CLASSES, PENDING, REFUSAL, STOP_CLASSES, ProviderError)
from .journal import Journal
from .providers import NotRoutable, adapter_name, default_providers
from .registry import Profiles, Registry, resolve_chain
from .secrets import redact_text

BUDGET_REFUSED = "budget_refused"
NOT_PINNED = "not_pinned"
REMOTE_TASK_TTL_HOURS = 23
LOCAL_ADAPTERS = ("local_openai", "comfyui")


def allow_candidates_from_env() -> bool:
    return os.environ.get("DASTOVIA_ALLOW_CANDIDATES", "").strip().lower() in ("1", "true", "yes")


class RouteError(Exception):
    def __init__(self, error_class: str, message: str, attempts: list[dict], transient: bool,
                 remote_task_id: str | None = None, keep_gpu_lock: bool = False):
        self.error_class = error_class
        self.attempts = attempts
        self.transient = transient
        self.remote_task_id = remote_task_id
        self.keep_gpu_lock = keep_gpu_lock
        super().__init__(f"{error_class}: {message}")


@dataclass
class RouteResult:
    key: str
    entry: dict
    result: dict
    cost_usd: float | None
    seconds: float
    attempts: list[dict] = field(default_factory=list)


def served_matches(entry: dict, served: str | None) -> bool:
    want = str(entry.get("providerModelId") or "")
    if not served or not want or want in ("default", "claude-cli-default"):
        return True
    for x in str(served).split(","):
        x = x.strip()
        base = x.split("[", 1)[0]  # e.g. claude-opus-5-5[1m]
        if base == want or base.startswith(want + "-") or base.startswith(want + "@"):
            return True
    return False


class Router:
    def __init__(self, registry: Registry, profiles: Profiles | None, journal: Journal, budget: BudgetGate,
                 providers: dict | None = None, log=None, allow_candidates: bool | None = None):
        self.registry = registry
        self.profiles = profiles
        self.journal = journal
        self.budget = budget
        self.providers = dict(default_providers())
        self.providers.update(providers or {})
        self.log = log or (lambda *_: None)
        self.allow_candidates = allow_candidates_from_env() if allow_candidates is None else allow_candidates

    def chain(self, task: str, profile: str | None = None, model: str | None = None) -> list[str]:
        return resolve_chain(self.registry, self.profiles, task, profile=profile, model=model)

    def _gate_pinned(self, entry: dict, explicit: bool) -> str | None:
        if explicit or self.allow_candidates or entry.get("status") == "pinned":
            return None
        return (f"{entry.get('key')} is {entry.get('status')}, not pinned: a profile chain uses it only with "
                "--allow-candidates (or pin it in the task)")

    def describe_chain(self, task: str, profile: str | None = None, model: str | None = None) -> list[dict]:
        out = []
        for key in self.chain(task, profile, model):
            e = self.registry.get(key)
            try:
                name = adapter_name(e)
                ok, cls, reason = self.providers[name].configured(e)
            except NotRoutable as ex:
                name, ok, cls, reason = None, False, "unavailable", str(ex)
            probe = {"prompt": "Reply with OK", "maxTokens": 16, "params": {}, "task": task}
            if task.startswith("video."):
                probe["params"] = {"durationSec": 5, "resolution": "720P"}  # a 5 s 720p probe clip
            est, _ = estimate_cost(e, probe)
            allowed, why = self.budget.check(e, est)
            out.append({"key": key, "adapter": name, "configured": ok, "reason": reason, "status": e.get("status"),
                        "availability": e.get("availability"), "estimateUsdProbe": est,
                        "budget": "allowed" if allowed else "refused", "budgetReason": why,
                        "pinGate": self._gate_pinned(e, bool(model))})
        return out

    def _pending_remote_task(self, task_id: str, key: str) -> dict | None:
        last = None
        cutoff = (_dt.datetime.now(_dt.timezone.utc) - _dt.timedelta(hours=REMOTE_TASK_TTL_HOURS)).isoformat()
        for e in self.journal.events():
            if e.get("task") != task_id:
                continue
            ev = e.get("event")
            if ev == "remote_task" and e.get("model") == key:
                last = e if (e.get("ts") or "") >= cutoff else None
            elif ev == "remote_task_closed" and last and e.get("remoteTaskId") == last.get("remoteTaskId"):
                last = None
            elif ev in ("task_done", "human_wait"):
                last = None
        return last

    def route(self, task_id: str, task: str, request: dict, profile: str | None = None, model: str | None = None,
              task_budget_usd: float | None = None) -> RouteResult:
        keys = self.chain(task, profile, model)
        attempts: list[dict] = []
        last_cls, last_msg = None, "empty chain"
        for i, key in enumerate(keys):
            entry = self.registry.get(key)  # exact; raises on an unknown key
            nxt = keys[i + 1] if i + 1 < len(keys) else None
            req = dict(request)
            req["task"] = task
            req["taskId"] = task_id

            def fallback(reason: str):
                if nxt:
                    self.journal.append("fallback", task=task_id, **{"from": key, "to": nxt}, reason=reason,
                                        fromStatus=entry.get("status"),
                                        toStatus=self.registry.get(nxt).get("status"))
                    self.log(f"  fallback {key} -> {nxt}: {reason}")

            gate = self._gate_pinned(entry, bool(model))
            if gate:
                rec = self.journal.append(NOT_PINNED, task=task_id, provider=entry.get("provider"), model=key,
                                          status=entry.get("status"), reason=gate)
                attempts.append(rec)
                last_cls, last_msg = NOT_PINNED, gate
                fallback(f"{NOT_PINNED}: {gate}")
                continue
            try:
                name = adapter_name(entry)
                prov = self.providers[name]
            except (NotRoutable, KeyError) as e:
                cls = getattr(e, "error_class", "unavailable")
                rec = self.journal.append("attempt", task=task_id, provider=entry.get("provider"), adapter=None,
                                          model=key, tokensIn=None, tokensOut=None, seconds=0, costUsd=0,
                                          errorClass=cls, message=str(e))
                attempts.append(rec)
                last_cls, last_msg = cls, str(e)
                if cls not in FALLBACK_CLASSES:
                    raise RouteError(cls, str(e), attempts, transient=False)
                fallback(f"{cls}: {e}")
                continue
            ok, cls, reason = prov.configured(entry)
            if not ok:
                rec = self.journal.append("attempt", task=task_id, provider=entry.get("provider"), adapter=name,
                                          model=key, tokensIn=None, tokensOut=None, seconds=0, costUsd=0,
                                          errorClass=cls, message=reason)
                attempts.append(rec)
                last_cls, last_msg = cls, reason
                fallback(f"{cls}: {reason}")
                continue
            est, _ = estimate_cost(entry, req)
            pending = self._pending_remote_task(task_id, key)
            if pending:
                # A paid job of this task already exists: poll it; its reservation is still open.
                req["resumeRemoteTaskId"] = pending.get("remoteTaskId")
                res_id = pending.get("reservation")
                self.log(f"  {key}: resuming remote task {pending.get('remoteTaskId')} (no new submission)")
            else:
                allowed, why, res_id = self.budget.reserve(entry, est, task_budget_usd, task_id)
                if not allowed:
                    rec = self.journal.append(BUDGET_REFUSED, task=task_id, provider=entry.get("provider"), model=key,
                                              estimateUsd=est, reason=why)
                    attempts.append(rec)
                    last_cls, last_msg = BUDGET_REFUSED, why
                    fallback(f"{BUDGET_REFUSED}: {why}")
                    continue
            seen_remote: list[str] = []

            def on_remote(rid, _k=key, _p=entry.get("provider"), _res=res_id, _est=est):
                seen_remote.append(rid)
                self.journal.append("remote_task", task=task_id, provider=_p, model=_k, remoteTaskId=rid,
                                    reservation=_res, committedUsd=_est)
            req["onRemoteTask"] = on_remote
            t0 = time.monotonic()
            try:
                res = prov.call(entry, req)
            except ProviderError as e:
                secs = round(time.monotonic() - t0, 3)
                remote = e.remote_task_id or (seen_remote[-1] if seen_remote else None) or req.get("resumeRemoteTaskId")
                if e.error_class == PENDING and e.remote_task_id:
                    cost, source = 0.0, "pending (reservation stays open until the job is collected)"
                else:
                    if remote:
                        self.journal.append("remote_task_closed", task=task_id, model=key, remoteTaskId=remote,
                                            reason=e.error_class)
                    if res_id is None:
                        cost, source = 0.0, "free or nothing reserved"
                    elif remote or e.error_class == REFUSAL or (e.http_status is None and
                                                                e.error_class not in (AUTH, BAD_REQUEST)):
                        cost, source = est, "estimate (the provider may have billed it)"
                    else:
                        cost, source = 0.0, "none (the provider refused the request)"
                    self.budget.settle(res_id, cost, source)
                rec = self.journal.append("attempt", task=task_id, provider=entry.get("provider"), adapter=name,
                                          model=key, tokensIn=None, tokensOut=None, seconds=secs, costUsd=cost,
                                          costSource=source, errorClass=e.error_class, httpStatus=e.http_status,
                                          remoteTaskId=remote, message=e.message[:300])
                attempts.append(rec)
                last_cls, last_msg = e.error_class, e.message
                self.log(f"  {key}: {e.error_class}: {e.message[:160]}")
                if e.error_class in STOP_CLASSES:
                    raise RouteError(e.error_class, e.message, attempts, transient=True,
                                     remote_task_id=e.remote_task_id, keep_gpu_lock=e.keep_gpu_lock)
                if e.error_class in FALLBACK_CLASSES:
                    fallback(f"{e.error_class}: {e.message[:200]}")
                    continue
                raise RouteError(e.error_class, e.message, attempts, transient=False)
            except Exception as e:  # noqa: BLE001 - a broken answer after a paid call must still be journaled
                secs = round(time.monotonic() - t0, 3)
                msg = redact_text(f"{type(e).__name__}: {e}")[:300]
                cost = est if res_id else 0.0
                self.budget.settle(res_id, cost, "estimate (the call failed after it was sent)")
                rec = self.journal.append("attempt", task=task_id, provider=entry.get("provider"), adapter=name,
                                          model=key, tokensIn=None, tokensOut=None, seconds=secs, costUsd=cost,
                                          costSource="estimate", errorClass=BAD_REQUEST, message=msg)
                attempts.append(rec)
                raise RouteError(BAD_REQUEST, msg, attempts, transient=False)
            secs = round(time.monotonic() - t0, 3)
            cost, cdetail = cost_from_result(entry, req, res)
            source = "actual (registry price x reported usage)"
            if cost is None and res_id is not None:
                cost, source = est, "estimate (usage not reported)"
            self.budget.settle(res_id, cost, source)
            remote = res.get("remoteTaskId") or (seen_remote[-1] if seen_remote else None)
            if remote:
                self.journal.append("remote_task_closed", task=task_id, model=key, remoteTaskId=remote, reason="done")
            rec = self.journal.append(
                "attempt", task=task_id, provider=entry.get("provider"), adapter=name, model=key,
                tokensIn=res.get("tokensIn"), tokensOut=res.get("tokensOut"), seconds=secs, costUsd=cost,
                costSource=source, errorClass=None, units=res.get("units") or {}, costDetail=cdetail, estimateUsd=est,
                servedModel=res.get("servedModel"), reportedCostUsd=res.get("reportedCostUsd"),
                modelStatus=entry.get("status"))
            attempts.append(rec)
            served = res.get("servedModel")
            if name not in LOCAL_ADAPTERS and not served_matches(entry, served):
                self.journal.append("served_model_mismatch", task=task_id, model=key,
                                    requested=entry.get("providerModelId"), served=served)
                raise RouteError(BAD_REQUEST, f"{key}: the provider served {served!r}, not "
                                 f"{entry.get('providerModelId')!r}; output discarded (no silent version change)",
                                 attempts, transient=False)
            return RouteResult(key=key, entry=entry, result=res, cost_usd=cost, seconds=secs, attempts=attempts)
        transient = last_cls in FALLBACK_CLASSES or last_cls in (BUDGET_REFUSED, NOT_PINNED)
        raise RouteError(last_cls or "unavailable", f"chain {keys} exhausted; last: {last_msg}", attempts,
                         transient=transient)
