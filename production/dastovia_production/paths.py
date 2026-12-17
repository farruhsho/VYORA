"""Where things live. Every location can be overridden by an environment variable."""
from __future__ import annotations

import os
from pathlib import Path

PKG_DIR = Path(__file__).resolve().parent
PRODUCTION_DIR = PKG_DIR.parent
REPO_ROOT = PRODUCTION_DIR.parent
CONTRACTS_DIR = PRODUCTION_DIR / "contracts"

DEFAULT_LAB = "C:/project/vyora-lab"


def lab_root() -> Path:
    return Path(os.environ.get("DASTOVIA_LAB") or DEFAULT_LAB)


def state_dir() -> Path:
    return Path(os.environ.get("DASTOVIA_PRODUCTION_STATE") or (lab_root() / "state"))


def registry_path() -> Path:
    return Path(os.environ.get("DASTOVIA_REGISTRY") or (PRODUCTION_DIR / "models" / "registry.json"))


def profiles_path() -> Path:
    return Path(os.environ.get("DASTOVIA_PROFILES") or (PRODUCTION_DIR / "models" / "profiles.json"))


def authorizations_path() -> Path:
    return Path(os.environ.get("DASTOVIA_AUTHORIZATIONS") or (PRODUCTION_DIR / "authorizations.json"))


def spend_ledger_path() -> Path:
    """One spend ledger for the whole lab; --state does not move it."""
    return Path(os.environ.get("DASTOVIA_SPEND_LEDGER") or (lab_root() / "spend" / "ledger.jsonl"))


def env_file_path() -> Path:
    """The gitignored key file. Keys are read from the environment first."""
    return Path(os.environ.get("DASTOVIA_ENV_FILE") or (REPO_ROOT / ".env.production.local"))


def gpu_lock_path() -> Path:
    return Path(os.environ.get("DASTOVIA_GPU_LOCK") or (lab_root() / "GPU_LOCK.txt"))


REPO_PREFIXES = ("production/", "docs/", "apps/", "packages/", "brand/", "scripts/", "tools/")


def resolve_lab_path(p: str | os.PathLike, base: Path | None = None) -> Path:
    """Absolute paths stay. Relative paths are lab-relative (format 3), except paths
    that start with a repository folder (production/, docs/, ...), which are repo-relative."""
    q = Path(p)
    if q.is_absolute():
        return q
    if base is not None:
        return base / q
    s = str(p).replace("\\", "/")
    if s.startswith(REPO_PREFIXES):
        return REPO_ROOT / q
    return lab_root() / q
