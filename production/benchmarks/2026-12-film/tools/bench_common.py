"""Shared paths and helpers for the 2026-12 film benchmark. Python standard library only."""
import hashlib
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
BENCH = os.path.dirname(HERE)  # production/benchmarks/2026-12-film
REPO = os.path.abspath(os.path.join(BENCH, "..", "..", ".."))
LAB = os.environ.get("DASTOVIA_LAB", "C:/project/vyora-lab").replace("\\", "/")
STATE = os.environ.get("DASTOVIA_PRODUCTION_STATE", LAB + "/state").replace("\\", "/")
SERIES_LAB = LAB + "/episodes/rang-pepel"
OUT_ROOT = LAB + "/bench/2026-12-film"  # every generated file of the benchmark goes here
BENCH_ID = "bench-2026-12-film"
PROJECT = "rang-pepel"
REGISTRY = os.path.join(REPO, "production", "models", "registry.json")
PROFILES = os.path.join(REPO, "production", "models", "profiles.json")


def bench_path(*parts):
    return os.path.join(BENCH, *parts)


def lab_abs(rel):
    """Lab-relative path ("episodes/rang-pepel/...") to an absolute forward-slash path."""
    return rel if (len(rel) > 1 and rel[1] == ":") else LAB + "/" + rel.lstrip("/")


def load_json(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def dump_json(path, data):
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8", newline="\n") as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
        f.write("\n")
    os.replace(tmp, path)


def sha256_file(path, chunk=1 << 20):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        while True:
            b = f.read(chunk)
            if not b:
                return h.hexdigest()
            h.update(b)
