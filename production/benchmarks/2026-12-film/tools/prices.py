"""List prices the benchmark budget uses, each with its source and the date it was read. USD.

Prices are read from production/models/registry.json when that file carries a price for the model (the registry is the
source of truth once it exists); the table below is the fallback, copied from our research and the official pages.
None = not verified anywhere we have read; such a model cannot be budgeted and its tasks stay blocked.
"""
import json
import os

RESEARCH = "docs/research/models-video-image-2026-12.md"

# per providerModelId
PRICES = {
    "qwen-image-3.0": {
        "unit": "image", "perUnit": {"any": 0.03}, "region": "Singapore (International)",
        "source": "https://www.alibabacloud.com/help/en/model-studio/qwen-image-generation-and-editing-api-reference",
        "checked": "2026-12-16", "via": RESEARCH + " sections 4 and 9 [M10]",
        "note": "flat price per image; no size tiers listed for 3.0 (Pro has 1K/2K tiers). Not re-read on 2026-12-17."},
    "wan3.0-video": {
        "unit": "second", "perUnit": {"480P": 0.05, "720P": 0.10, "1080P": 0.20}, "region": "Singapore (International)",
        "globalPerUnit": {"480P": 0.041256, "720P": 0.082513, "1080P": 0.165025},
        "source": "https://www.alibabacloud.com/help/en/model-studio/wan3-0-video",
        "checked": "2026-12-17", "via": "official page read 2026-12-17; same Singapore figures as " + RESEARCH + " [M1]",
        "note": "billable duration = input video + output video; our tasks send no input video. Price is the same with "
                "audio on or off per the research; the page read today gives one price per resolution."},
    "wan3.0-video-prime": {
        "unit": "second", "perUnit": {"480P": 0.068, "720P": 0.14, "1080P": 0.28}, "region": "Singapore (International)",
        "source": "https://www.alibabacloud.com/help/en/model-studio/wan3-0-video-prime",
        "checked": "2026-12-16", "via": RESEARCH + " section 9 seed row [M1]",
        "note": "NOT re-read on 2026-12-17. Research warns Prime may be served and billed as standard: check served_model."},
    "happywan": {
        "unit": "second", "perUnit": {"480P": 0.05, "720P": 0.10, "1080P": 0.20}, "region": "Singapore (International)",
        "globalPerUnit": {"480P": 0.041256, "720P": 0.082513, "1080P": 0.165025},
        "source": "https://www.alibabacloud.com/help/en/model-studio/happywan",
        "checked": "2026-12-17", "via": "official page read 2026-12-17 (title 'happywan model information'); same "
                                        "Singapore figures as " + RESEARCH + " [M3]",
        "note": "same rate for video input and generation; list price for SDR video; console promotions may apply."},
    "happywan-prime": {
        "unit": "second", "perUnit": {"480P": 0.068, "720P": 0.14, "1080P": 0.28}, "region": "Singapore (International)",
        "source": "https://www.alibabacloud.com/help/en/model-studio/happywan-video-generation-api-reference",
        "checked": "2026-12-16", "via": RESEARCH + " section 9 seed row [M3][M4]",
        "note": "NOT confirmed on 2026-12-17: the API reference read today names happywan-prime ('fast version', also 4K "
                "and HDR) but prints no prices, and the happywan page lists only the standard model."},
    "qwen4-max": {
        "unit": "1M_tokens", "perUnit": None, "region": None, "source": None, "checked": None, "via": None,
        "note": "no Qwen4-Max price in any research file of this repository (2026-12-17). Unknown until the registry "
                "carries a verified price; planner tasks P1 stay blocked."},
}

LOCAL_FREE = ["Wan-AI/Wan2.2-TI2V-5B", "black-forest-labs/FLUX.2-klein-4b-fp8", "ByteDance/LatentSync-1.5",
              "Qwen/Qwen-Image-2512", "Qwen/Qwen4-35B-A3B"]


def _registry_price(registry, provider_model_id, unit, include=(), exclude=("global",)):
    """First pricing row of the registry entry with this providerModelId whose unit matches and whose tier text
    contains every word of include and none of exclude (case-insensitive). Singapore international by default."""
    for m in registry.get("models", []):
        if str(m.get("providerModelId", "")).lower() != provider_model_id.lower():
            continue
        for p in m.get("pricing") or []:
            if p.get("unit") != unit or not isinstance(p.get("usd"), (int, float)):
                continue
            t = str(p.get("tier") or "").lower()
            if all(w.lower() in t for w in include) and not any(w.lower() in t for w in exclude):
                return {"usd": float(p["usd"]), "source": p.get("source"), "tier": p.get("tier"), "key": m.get("key"),
                        "from": "registry"}
    return None


def load_registry(registry_path):
    if registry_path and os.path.exists(registry_path):
        with open(registry_path, encoding="utf-8") as f:
            return json.load(f)
    return None


def price(provider_model_id, tier="any", registry_path=None, unit=None, include=None, exclude=("global",)):
    """USD per unit for a model: registry first, then the table. tier '720P' etc. for video; include overrides the
    tier words (e.g. ["input image"]). None if unknown."""
    entry = PRICES.get(provider_model_id)
    unit = unit or (entry["unit"] if entry else None)
    reg = load_registry(registry_path)
    words = include if include is not None else ([] if tier in (None, "any") else [tier])
    if reg and unit:
        if unit == "image" and include is None:
            words = ["output"]
        r = _registry_price(reg, provider_model_id, unit, words, exclude)
        if r is None and unit == "image" and include is None:
            r = _registry_price(reg, provider_model_id, unit, [])
        if r:
            return r
    if not entry or entry["perUnit"] is None or unit != entry["unit"]:
        extra = (entry or {}).get("extra", {}).get(unit + ":" + ",".join(words)) if entry else None
        return dict(extra, **{"from": "table"}) if extra else None
    usd = entry["perUnit"].get(tier, entry["perUnit"].get("any"))
    if usd is None:
        return None
    return {"usd": usd, "source": entry["source"], "checked": entry["checked"], "from": "table"}
