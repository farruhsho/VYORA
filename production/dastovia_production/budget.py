"""Price estimates from the registry and the owner's written authorization (format 5).

With no grant, any call whose price is above 0 (or unknown) is refused before
anything is sent. A grant is per provider, has a cap in USD and an expiry date.

Spend is counted in ONE ledger for the whole lab (env DASTOVIA_SPEND_LEDGER, default
<lab>/spend/ledger.jsonl), not in the journal of a state directory, so --state or a
second runner cannot start again at 0. Every priced call first *reserves* its
estimate under an inter-process lock (check grant + reserve is atomic across
processes), then *settles* it with the real cost, or with the estimate when the real
cost is unknown. A paid remote job that has not finished keeps its reservation open,
so the grant counts it until it is settled. A task contract's budgetUsd is a second
cap over everything that task has spent (all attempts, fallbacks and resumes).

Estimates price exactly what the adapter will send (see normalize.py): the larger of
the requested tier and the parameters sent, Cyrillic counted as one token per
character, input images counted, thinking tokens of Qwen models counted, extraBody.n
multiplying the output, and any input whose quantity is unknown makes the price
unknown (refused).
"""
from __future__ import annotations

import datetime as _dt
import json
import math
import re
import uuid
from pathlib import Path
from typing import Any

from . import paths
from .filelock import FileLock
from .journal import Journal
from .normalize import chat_body_extras, image_parameters, video_media, video_parameters
from .registry import DATE_RE

# Upper-bound allowance per input image for token-priced vision calls; not a measured
# figure. Qwen VL models use up to 16,384 tokens per image depending on its size.
IMAGE_INPUT_TOKENS_ALLOWANCE = 16384

FREE_RUNTIMES = ("local", "cli")


def load_authorizations(path: str | Path | None = None) -> tuple[dict, list[str]]:
    p = Path(path or paths.authorizations_path())
    try:
        with open(p, encoding="utf-8") as f:
            doc = json.load(f)
    except FileNotFoundError:
        return {"schemaVersion": 1, "grants": []}, [f"{p}: not found; no paid work is authorized"]
    except json.JSONDecodeError as e:
        return {"schemaVersion": 1, "grants": []}, [f"{p}: invalid JSON ({e}); no paid work is authorized"]
    return doc, validate_authorizations(doc)


def validate_authorizations(doc: Any) -> list[str]:
    errs = []
    if not isinstance(doc, dict) or doc.get("schemaVersion") != 1:
        return ["authorizations: schemaVersion must be 1"]
    grants = doc.get("grants")
    if not isinstance(grants, list):
        return ["authorizations: 'grants' must be a list"]
    for i, g in enumerate(grants):
        w = f"grants[{i}]"
        if not isinstance(g, dict):
            errs.append(f"{w}: not an object")
            continue
        if not g.get("provider"):
            errs.append(f"{w}: provider is required")
        m = g.get("maxUsd")
        if isinstance(m, bool) or not isinstance(m, (int, float)) or m < 0:
            errs.append(f"{w}: maxUsd must be a number >= 0")
        if not isinstance(g.get("expires"), str) or not DATE_RE.match(g.get("expires") or ""):
            errs.append(f"{w}: expires must be YYYY-MM-DD")
        if not g.get("grantedBy"):
            errs.append(f"{w}: grantedBy is required (who authorized it in writing)")
        if g.get("since") is not None and not DATE_RE.match(str(g.get("since"))):
            errs.append(f"{w}: since must be YYYY-MM-DD")
    return errs


def is_free(entry: dict) -> bool:
    items = entry.get("pricing") or []
    if not items:
        return (entry.get("runtime") or {}).get("kind") in FREE_RUNTIMES
    return all(i.get("usd") == 0 for i in items)


def _num(v) -> float | None:
    return float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) else None


def _is_input_tier(item: dict) -> bool:
    t = str(item.get("tier") or "").lower()
    return "input image" in t or t.startswith("input ")


def _price(entry: dict, unit: str, tier: str | None) -> tuple[float | None, bool]:
    """(usd per unit, exact tier match). None means unknown.

    unit "inputImage" prices input images: the registry lists them under unit "image"
    with a tier that says "input image"; unit "image" then means output images only."""
    items = [i for i in (entry.get("pricing") or []) if i.get("unit") == ("image" if unit == "inputImage" else unit)]
    if unit == "inputImage":
        items = [i for i in items if _is_input_tier(i)]
    elif unit == "image":
        items = [i for i in items if not _is_input_tier(i)]
    if not items:
        return 0.0, True
    if tier:
        exact = [i for i in items if str(i.get("tier") or "").lower() == tier]
        if exact:
            u = exact[0].get("usd")
            return (float(u) if u is not None else None), True
        # registry tiers are often descriptive ("720P, Singapore international"): match the first
        # word of the tier against the requested resolution; several regions -> the dearest of them
        same = [i for i in items if (re.split(r"[^a-z0-9*]+", str(i.get("tier") or "").lower()) or [""])[0] == tier]
        if same:
            if any(i.get("usd") is None for i in same):
                return None, False
            return max(float(i["usd"]) for i in same), len(same) == 1
    if any(i.get("usd") is None for i in items):
        return None, False
    untiered = [i for i in items if not i.get("tier")]
    if len(untiered) == 1 and len(items) == 1:
        return float(untiered[0]["usd"]), True
    return max(float(i["usd"]) for i in items), False  # conservative when the tier is ambiguous


PER = {"1M_input_tokens": 1e6, "1M_output_tokens": 1e6, "1K_chars": 1e3}


def _units_cost(entry: dict, units: dict, tier: str | None) -> tuple[float | None, dict]:
    total, detail, exact_all = 0.0, {}, True
    priced_units = {i.get("unit") for i in (entry.get("pricing") or [])}
    if "image" in priced_units:
        priced_units.add("inputImage")
    for unit in sorted(u for u in priced_units if u):
        price, exact = _price(entry, unit, tier)
        if price is None:
            return None, {"reason": f"price for {unit} is unknown (null) in the registry"}
        if price == 0:
            continue
        q = units.get(unit)
        if q is None:
            return None, {"reason": f"quantity of {unit} unknown, cannot price the call"}
        c = price * q / PER.get(unit, 1)
        detail[unit] = {"quantity": q, "usdPerUnit": price, "usd": round(c, 6), "tierExact": exact}
        exact_all = exact_all and exact
        total += c
    detail["tier"] = tier
    detail["tierExact"] = exact_all
    return round(total, 6), detail


def _max_over_tiers(entry: dict, units: dict, tiers: list) -> tuple[float | None, dict]:
    """Price under every tier the request names and keep the most expensive one."""
    cands = sorted({str(t).lower() for t in tiers if t}) or [None]
    best: tuple[float | None, dict] | None = None
    for t in cands:
        c, d = _units_cost(entry, units, t)
        if c is None:
            return c, d
        if best is None or c > best[0]:
            best = (c, d)
    return best  # type: ignore[return-value]


def _kind(entry: dict, request: dict) -> str:
    task = request.get("task") or ""
    if task.startswith("video.") or (not task and entry.get("modality") == "video"):
        return "video"
    if task.startswith("image.") or (not task and entry.get("modality") == "image"):
        return "image"
    return "text"


def _text_tokens(text: str) -> int:
    ascii_n = sum(1 for ch in text if ord(ch) < 128)
    return math.ceil(ascii_n / 3) + (len(text) - ascii_n)  # Cyrillic and other scripts: 1 token per char


def request_units(entry: dict, request: dict) -> tuple[dict | None, list, str | None]:
    """(units, tiers, reason-if-unknown) for exactly what the adapter will send."""
    params = request.get("params") or {}
    kind = _kind(entry, request)
    if kind == "video":
        p = video_parameters(params)
        dur = _num(p.get("duration"))
        if dur is not None and dur < 0:  # smart duration: the owner must give an upper bound
            dur = _num(params.get("maxDurationSec"))
        if dur is None:
            return {"second": None, "minute": None}, [p.get("resolution"), params.get("tier")], None
        secs = dur
        if any(m.get("type") == "reference_video" for m in video_media(params)):
            iv = _num(params.get("inputVideoSeconds"))
            if iv is None:
                return None, [], ("the task sends a reference video, which is billed per input second; "
                                  "give params.inputVideoSeconds so the price is known")
            secs += iv
        return {"second": secs, "minute": secs / 60.0}, [p.get("resolution"), params.get("tier")], None
    if kind == "image":
        p = image_parameters(params)
        n = int(p.get("n") or 1)
        return {"image": n, "inputImage": len(params.get("images") or [])}, [p.get("size"), params.get("tier")], None
    text = (request.get("prompt") or "") + (request.get("system") or "")
    extra = chat_body_extras(params)
    n = int(extra.get("n") or 1)
    max_tokens = int(request.get("maxTokens") or params.get("maxTokens") or 4096)
    thinking = 0
    task = request.get("task") or ""
    if entry.get("provider") == "alibaba" and (task.startswith("text.") or task == "vision.review" or not task):
        if extra.get("enable_thinking") is False:
            thinking = 0
        elif extra.get("thinking_budget") is not None:
            thinking = int(extra["thinking_budget"])
        else:  # thinking may be on by default and is billed as output: count the whole allowance
            thinking = int(((entry.get("limits") or {}).get("maxOutputTokens")) or 0)
    tin = (_text_tokens(text) + len(params.get("images") or []) * IMAGE_INPUT_TOKENS_ALLOWANCE
           + int(params.get("extraInputTokens") or 0))
    chars = len(request.get("prompt") or "") + sum(len(str(params.get(k) or "")) for k in ("text", "input"))
    dur = _num(params.get("duration")) or _num(params.get("durationSec")) or _num(params.get("inputSeconds"))
    units = {"1M_input_tokens": tin, "1M_output_tokens": (max_tokens + thinking) * n, "1K_chars": chars,
             "image": int(params.get("n") or 1), "inputImage": len(params.get("images") or []),
             "second": dur, "minute": (dur / 60.0) if dur is not None else None}
    return units, [params.get("tier")], None


def estimate_cost(entry: dict, request: dict) -> tuple[float | None, dict]:
    if is_free(entry):
        return 0.0, {"reason": "free (local, CLI subscription or zero price)"}
    if not entry.get("pricing"):
        return None, {"reason": "api model without pricing in the registry"}
    units, tiers, why = request_units(entry, request)
    if units is None:
        return None, {"reason": why}
    return _max_over_tiers(entry, units, tiers)


def cost_from_result(entry: dict, request: dict, result: dict) -> tuple[float | None, dict]:
    if is_free(entry):
        return 0.0, {"reason": "free"}
    if not entry.get("pricing"):
        return None, {"reason": "api model without pricing in the registry"}
    u = dict(result.get("units") or {})
    if result.get("tokensIn") is not None:
        u["1M_input_tokens"] = result["tokensIn"]
    if result.get("tokensOut") is not None:
        u["1M_output_tokens"] = result["tokensOut"]
    if u.get("second") is not None and u.get("inputVideoSeconds"):
        u["second"] = float(u["second"]) + float(u["inputVideoSeconds"])
    if "second" in u and "minute" not in u and u["second"] is not None:
        u["minute"] = u["second"] / 60.0
    if "image" in u and "inputImage" not in u:
        u["inputImage"] = len((request.get("params") or {}).get("images") or [])
    if result.get("tier"):
        return _units_cost(entry, u, str(result["tier"]).lower())
    _, tiers, _ = request_units(entry, request)
    return _max_over_tiers(entry, u, tiers or [])


class SpendLedger:
    """The lab-wide record of priced calls: reserve (the estimate) then settle (the cost)."""

    def __init__(self, path: str | Path | None = None):
        self.path = Path(path or paths.spend_ledger_path())
        self.journal = Journal(self.path.parent, name=self.path.name)
        self.gate_lock_path = self.path.with_name(self.path.name + ".gate.lock")

    def reservations(self) -> dict[str, dict]:
        out: dict[str, dict] = {}
        for e in self.journal.events():
            rid = e.get("id")
            if e.get("event") == "reserve" and rid:
                out[rid] = dict(e, settled=None)
            elif e.get("event") == "settle" and rid in out:
                out[rid]["settled"] = e.get("usd")
                out[rid]["costSource"] = e.get("costSource")
        return out

    def spent(self, provider: str | None = None, since: str | None = None, task: str | None = None) -> float:
        total = 0.0
        for r in self.reservations().values():
            if provider and r.get("provider") != provider:
                continue
            if task and r.get("task") != task:
                continue
            if since and (r.get("ts") or "")[:10] < since:
                continue
            v = r["settled"] if r.get("settled") is not None else r.get("usd")
            if isinstance(v, (int, float)):
                total += v
        return round(total, 6)

    def open_for(self, task: str, model: str) -> dict | None:
        """The newest unsettled reservation of this task and model (a paid job still running)."""
        found = None
        for r in self.reservations().values():
            if r.get("task") == task and r.get("model") == model and r.get("settled") is None:
                found = r
        return found


class BudgetGate:
    def __init__(self, journal, path: str | Path | None = None, today: str | None = None,
                 ledger: SpendLedger | None = None, free_only: bool = False):
        self.journal = journal
        self.path = Path(path or paths.authorizations_path())
        self.today = today
        self.doc, self.problems = load_authorizations(self.path)
        self.ledger = ledger or SpendLedger()
        self.free_only = free_only

    def _today(self) -> str:
        return self.today or _dt.date.today().isoformat()

    def check(self, entry: dict, estimate_usd: float | None, task_budget_usd: float | None = None,
              task_id: str | None = None) -> tuple[bool, str]:
        if is_free(entry) and (estimate_usd or 0) == 0:
            return True, "free"
        if self.free_only:
            return False, f"free-only mode: {entry.get('key')} is priced, refused (even when pinned)"
        if estimate_usd is None:
            return False, f"price of {entry.get('key')} is unknown; a priced call needs a known price and a grant"
        if estimate_usd == 0:
            return True, "estimated cost 0"
        if self.problems and any("grants[" in p or "schemaVersion" in p for p in self.problems):
            return False, "authorizations file is invalid; no paid work is authorized: " + "; ".join(self.problems[:3])
        today = self._today()
        grants = [g for g in (self.doc.get("grants") or [])
                  if isinstance(g, dict) and g.get("provider") == entry.get("provider")
                  and isinstance(g.get("maxUsd"), (int, float)) and g.get("maxUsd") > 0
                  and str(g.get("expires") or "") >= today]
        if not grants:
            return False, (f"no written authorization for provider {entry.get('provider')!r} in {self.path.name}; "
                           f"estimated {estimate_usd:.6f} USD refused")
        g = max(grants, key=lambda x: x["maxUsd"])
        spent = self.ledger.spent(provider=entry.get("provider"), since=g.get("since"))
        if spent + estimate_usd > g["maxUsd"] + 1e-9:
            return False, (f"grant for {entry.get('provider')} allows {g['maxUsd']} USD; spent {spent:.4f} "
                           f"(lab ledger {self.ledger.path}), this call needs about {estimate_usd:.6f}")
        if task_budget_usd is not None:
            prior = self.ledger.spent(task=task_id) if task_id else 0.0
            if prior + estimate_usd > task_budget_usd + 1e-9:
                return False, (f"task budgetUsd {task_budget_usd}: this task already spent {prior:.4f} USD and "
                               f"this call needs about {estimate_usd:.4f}")
        return True, f"authorized by {g.get('grantedBy')} until {g.get('expires')} (spent {spent:.4f} of {g['maxUsd']})"

    def reserve(self, entry: dict, estimate_usd: float | None, task_budget_usd: float | None = None,
                task_id: str | None = None) -> tuple[bool, str, str | None]:
        """Atomically (across processes) check the grant and reserve the estimate in the ledger."""
        if is_free(entry) and (estimate_usd or 0) == 0:
            return True, "free", None
        with FileLock(self.ledger.gate_lock_path, "budget gate").acquire(timeout=120):
            ok, why = self.check(entry, estimate_usd, task_budget_usd, task_id)
            if not ok or not estimate_usd:
                return ok, why, None
            rid = uuid.uuid4().hex
            self.ledger.journal.append("reserve", id=rid, provider=entry.get("provider"), model=entry.get("key"),
                                       task=task_id, usd=estimate_usd)
            return True, why, rid

    def settle(self, rid: str | None, usd: float | None, source: str) -> None:
        if rid:
            self.ledger.journal.append("settle", id=rid, usd=usd, costSource=source)
