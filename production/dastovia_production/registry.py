"""Model registry (format 1) and production profiles (format 2).

Rules this module enforces:
- a key is "provider.family@version" and never changes its meaning;
- lookups are exact: a key that is not in the registry is refused;
- a profile chain is an ordered list of exact keys; nothing outside it is used;
- no version or family is ever substituted.
"""
from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from . import paths

TASKS = (
    "text.reasoning", "text.screenplay", "text.critic", "vision.review",
    "image.t2i", "image.edit", "video.t2v", "video.i2v", "video.r2v", "video.extend",
    "video.edit", "speech.tts", "speech.stt", "music", "lipsync", "upscale",
)
MODALITIES = ("text", "image", "video", "speech", "music", "lipsync", "multimodal")
RUNTIME_KINDS = ("api", "local", "cli")
LOCAL_TOOLS = ("comfyui", "llama.cpp", "ollama", "lmstudio", "python", "ffmpeg", "vllm", "openai-compatible")
WEIGHTS = ("open", "hosted_only", "gated", "none")
COMMERCIAL = ("yes", "no", "conditional", "unknown")
PRICE_UNITS = ("second", "image", "1M_input_tokens", "1M_output_tokens", "1K_chars", "minute")
FITS = ("yes", "no", "offload", "unknown", "n/a")
AVAILABILITY = ("callable", "preview", "announced", "not_found")
STATUS = ("pinned", "candidate", "rejected", "unverified")
UNCALLABLE = ("announced", "not_found")

KEY_RE = re.compile(r"^[a-z0-9][a-z0-9-]*\.[a-z0-9][a-z0-9._-]*@[A-Za-z0-9][A-Za-z0-9._+-]*$")
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")

ENTRY_FIELDS = (
    "key", "provider", "family", "version", "providerModelId", "modality", "tasks", "runtime",
    "weights", "license", "pricing", "limits", "capabilities", "hardware", "availability",
    "status", "benchmark", "sources", "lastVerified", "notes",
)


class RegistryError(Exception):
    pass


class UnknownModelKey(RegistryError):
    pass


@dataclass
class Problems:
    errors: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)

    def ok(self) -> bool:
        return not self.errors


def _load_json(path: Path) -> Any:
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except FileNotFoundError:
        raise RegistryError(f"file not found: {path}")
    except json.JSONDecodeError as e:
        raise RegistryError(f"{path}: invalid JSON: {e}")


def _enum(p: Problems, where: str, value: Any, allowed, required=True) -> None:
    if value is None and not required:
        return
    if value not in allowed:
        p.errors.append(f"{where}: {value!r} is not one of {list(allowed)}")


def validate_entry(m: dict, p: Problems, i: int) -> None:
    if not isinstance(m, dict):
        p.errors.append(f"models[{i}]: not an object")
        return
    key = m.get("key")
    w = f"models[{i}] {key or '?'}"
    for f in ENTRY_FIELDS:
        if f not in m:
            p.errors.append(f"{w}: missing field '{f}'")
    if not isinstance(key, str) or not KEY_RE.match(key):
        p.errors.append(f"{w}: key must look like provider.family@version")
    else:
        expect = f"{m.get('provider')}.{m.get('family')}@{m.get('version')}"
        if key != expect:
            p.errors.append(f"{w}: key must equal provider.family@version = {expect!r}")
    if not m.get("providerModelId"):
        p.errors.append(f"{w}: providerModelId is empty")
    _enum(p, f"{w}.modality", m.get("modality"), MODALITIES)
    tasks = m.get("tasks")
    if not isinstance(tasks, list) or not tasks:
        p.errors.append(f"{w}.tasks: must be a non-empty list")
    else:
        for t in tasks:
            _enum(p, f"{w}.tasks", t, TASKS)
    rt = m.get("runtime")
    if not isinstance(rt, dict):
        p.errors.append(f"{w}.runtime: must be an object")
    else:
        _enum(p, f"{w}.runtime.kind", rt.get("kind"), RUNTIME_KINDS)
        loc = rt.get("local")
        if rt.get("kind") == "local":
            if not isinstance(loc, dict):
                p.errors.append(f"{w}.runtime.local: required for a local runtime")
            else:
                _enum(p, f"{w}.runtime.local.tool", loc.get("tool"), LOCAL_TOOLS)
        if isinstance(loc, dict):
            for j, fl in enumerate(loc.get("files") or []):
                if not isinstance(fl, dict) or "name" not in fl:
                    p.errors.append(f"{w}.runtime.local.files[{j}]: needs name, url, sizeGb, sha256")
    _enum(p, f"{w}.weights", m.get("weights"), WEIGHTS)
    lic = m.get("license")
    if not isinstance(lic, dict):
        p.errors.append(f"{w}.license: must be an object")
    else:
        _enum(p, f"{w}.license.commercialUse", lic.get("commercialUse"), COMMERCIAL)
    pricing = m.get("pricing")
    if not isinstance(pricing, list):
        p.errors.append(f"{w}.pricing: must be a list (empty for local)")
    else:
        for j, pr in enumerate(pricing):
            pw = f"{w}.pricing[{j}]"
            if not isinstance(pr, dict):
                p.errors.append(f"{pw}: not an object")
                continue
            _enum(p, f"{pw}.unit", pr.get("unit"), PRICE_UNITS)
            usd = pr.get("usd")
            if usd is not None and (isinstance(usd, bool) or not isinstance(usd, (int, float)) or usd < 0):
                p.errors.append(f"{pw}.usd: must be a number >= 0 or null")
            if usd is not None and usd > 0 and not pr.get("source"):
                p.warnings.append(f"{pw}: a price without a source URL")
        if rt and isinstance(rt, dict) and rt.get("kind") == "api" and not pricing \
                and m.get("availability") not in UNCALLABLE:
            p.warnings.append(f"{w}: api model without pricing; the budget gate treats its price as unknown and refuses it")
    hw = m.get("hardware")
    if isinstance(hw, dict):
        _enum(p, f"{w}.hardware.fitsThisMachine", hw.get("fitsThisMachine"), FITS)
    elif "hardware" in m:
        p.errors.append(f"{w}.hardware: must be an object")
    _enum(p, f"{w}.availability", m.get("availability"), AVAILABILITY)
    _enum(p, f"{w}.status", m.get("status"), STATUS)
    src = m.get("sources")
    if not isinstance(src, list):
        p.errors.append(f"{w}.sources: must be a list of URLs")
    else:
        if not src:
            p.warnings.append(f"{w}: no source URLs")
        for s in src:
            if not isinstance(s, str) or not re.match(r"^(https?://|file:|lab:)", s):
                p.warnings.append(f"{w}.sources: {s!r} is not a URL")
    lv = m.get("lastVerified")
    if not isinstance(lv, str) or not DATE_RE.match(lv):
        p.errors.append(f"{w}.lastVerified: must be YYYY-MM-DD")
    for f in ("limits", "capabilities", "benchmark"):
        if f in m and not isinstance(m[f], dict):
            p.errors.append(f"{w}.{f}: must be an object")


def validate_registry_doc(doc: Any) -> Problems:
    p = Problems()
    if not isinstance(doc, dict):
        p.errors.append("registry: top level must be an object")
        return p
    if doc.get("schemaVersion") != 1:
        p.errors.append("registry: schemaVersion must be 1")
    if not isinstance(doc.get("updated"), str) or not DATE_RE.match(doc.get("updated") or ""):
        p.errors.append("registry: 'updated' must be YYYY-MM-DD")
    models = doc.get("models")
    if not isinstance(models, list):
        p.errors.append("registry: 'models' must be a list")
        return p
    seen: dict[str, int] = {}
    for i, m in enumerate(models):
        validate_entry(m, p, i)
        k = m.get("key") if isinstance(m, dict) else None
        if k in seen:
            p.errors.append(f"models[{i}]: duplicate key {k!r} (also models[{seen[k]}])")
        elif k:
            seen[k] = i
    return p


class Registry:
    def __init__(self, doc: dict, path: Path | None = None):
        self.doc = doc
        self.path = path
        self.models: dict[str, dict] = {}
        for m in doc.get("models", []):
            if isinstance(m, dict) and m.get("key"):
                self.models[m["key"]] = m

    @classmethod
    def load(cls, path: str | Path | None = None, strict: bool = True) -> tuple["Registry", Problems]:
        path = Path(path or paths.registry_path())
        doc = _load_json(path)
        probs = validate_registry_doc(doc)
        if strict and probs.errors:
            raise RegistryError(f"{path}: {len(probs.errors)} error(s): " + "; ".join(probs.errors[:10]))
        return cls(doc if isinstance(doc, dict) else {}, path), probs

    def get(self, key: str) -> dict:
        if key not in self.models:
            raise UnknownModelKey(
                f"model key {key!r} is not in the registry; the router never substitutes another version or family")
        return self.models[key]

    def __contains__(self, key: str) -> bool:
        return key in self.models

    def find(self, task: str | None = None, status: str | None = None, provider: str | None = None,
             modality: str | None = None) -> list[dict]:
        out = []
        for m in self.models.values():
            if task and task not in (m.get("tasks") or []):
                continue
            if status and m.get("status") != status:
                continue
            if provider and m.get("provider") != provider:
                continue
            if modality and m.get("modality") != modality:
                continue
            out.append(m)
        return out


def validate_profiles_doc(doc: Any, registry: Registry | None) -> Problems:
    p = Problems()
    if not isinstance(doc, dict):
        p.errors.append("profiles: top level must be an object")
        return p
    if doc.get("schemaVersion") != 1:
        p.errors.append("profiles: schemaVersion must be 1")
    profs = doc.get("profiles")
    if not isinstance(profs, dict) or not profs:
        p.errors.append("profiles: 'profiles' must be a non-empty object")
        return p
    if doc.get("default") not in profs:
        p.errors.append(f"profiles: default {doc.get('default')!r} is not a profile")
    for name, chains in profs.items():
        if not isinstance(chains, dict):
            p.errors.append(f"profiles.{name}: must map task -> [keys]")
            continue
        for task, chain in chains.items():
            w = f"profiles.{name}.{task}"
            if task not in TASKS:
                p.errors.append(f"{w}: unknown task {task!r}")
            if not isinstance(chain, list) or not chain:
                p.errors.append(f"{w}: must be a non-empty list of registry keys")
                continue
            if len(set(chain)) != len(chain):
                p.errors.append(f"{w}: a key appears twice")
            for key in chain:
                if registry is None:
                    continue
                if key not in registry:
                    p.errors.append(f"{w}: key {key!r} is not in the registry")
                    continue
                m = registry.get(key)
                if task not in (m.get("tasks") or []):
                    p.errors.append(f"{w}: {key} does not declare task {task}")
                if m.get("status") == "rejected":
                    p.errors.append(f"{w}: {key} is rejected and may not be in a chain")
                if m.get("availability") in UNCALLABLE:
                    p.errors.append(f"{w}: {key} is {m.get('availability')} and cannot be called")
                if m.get("status") == "unverified":
                    p.warnings.append(f"{w}: {key} is unverified")
        if registry is not None and isinstance(chains, dict):
            cand = sorted({k for c in chains.values() if isinstance(c, list) for k in c
                           if k in registry and registry.get(k).get("status") not in ("pinned",)})
            if cand:
                p.warnings.append(f"profiles.{name}: {len(cand)} key(s) are not pinned ({', '.join(cand)}); the router "
                                  "skips them unless the run says --allow-candidates or the task pins one")
    return p


class Profiles:
    def __init__(self, doc: dict, path: Path | None = None):
        self.doc = doc
        self.path = path
        self.default = doc.get("default")
        self.profiles: dict[str, dict] = doc.get("profiles") or {}

    @classmethod
    def load(cls, registry: Registry | None, path: str | Path | None = None,
             strict: bool = True) -> tuple["Profiles", Problems]:
        path = Path(path or paths.profiles_path())
        doc = _load_json(path)
        probs = validate_profiles_doc(doc, registry)
        if strict and probs.errors:
            raise RegistryError(f"{path}: {len(probs.errors)} error(s): " + "; ".join(probs.errors[:10]))
        return cls(doc if isinstance(doc, dict) else {}, path), probs


def resolve_chain(registry: Registry, profiles: Profiles | None, task: str, profile: str | None = None,
                  model: str | None = None) -> list[str]:
    """The exact ordered list of keys the router may use for one call.

    A pinned ``model`` is the whole chain: no fallback to anything else.
    """
    if task not in TASKS:
        raise RegistryError(f"unknown task {task!r}")
    if model:
        m = registry.get(model)
        if task not in (m.get("tasks") or []):
            raise RegistryError(f"pinned model {model} does not declare task {task}")
        if m.get("status") == "rejected" or m.get("availability") in UNCALLABLE:
            raise RegistryError(f"pinned model {model} is {m.get('status')}/{m.get('availability')}")
        return [model]
    if profiles is None:
        raise RegistryError("no profiles loaded and no model pinned")
    name = profile or profiles.default
    if name not in profiles.profiles:
        raise RegistryError(f"unknown profile {name!r}; known: {sorted(profiles.profiles)}")
    chain = profiles.profiles[name].get(task)
    if not chain:
        raise RegistryError(f"profile {name!r} has no chain for task {task!r}")
    for key in chain:
        m = registry.get(key)
        if task not in (m.get("tasks") or []):
            raise RegistryError(f"profile {name}: {key} does not declare task {task}")
    return list(chain)
