"""Task contracts (format 3): schema validation, semantic checks and the "accept" rules."""
from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any

from . import paths
from .registry import TASKS, Profiles, Registry, RegistryError, resolve_chain
from .schema import Validator

TASK_SCHEMA = paths.CONTRACTS_DIR / "task.schema.json"
TASKS_SCHEMA = paths.CONTRACTS_DIR / "tasks.schema.json"
STEP_KINDS = ("prep", "edit", "mix", "render", "qc")
ADAPTERS = ("lab_script", "ffmpeg", "none")


class ContractError(Exception):
    def __init__(self, problems: list[str]):
        self.problems = problems
        super().__init__("; ".join(problems[:8]))


def load_tasks_file(path: str | os.PathLike) -> dict:
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def is_tasks_doc(doc: Any) -> bool:
    return isinstance(doc, dict) and isinstance(doc.get("tasks"), list) and "project" in doc


def find_cycle(tasks: list[dict]) -> list[str] | None:
    deps = {t.get("id"): list(t.get("dependsOn") or []) for t in tasks}
    state: dict[str, int] = {}
    stack: list[str] = []

    def visit(n):
        state[n] = 1
        stack.append(n)
        for d in deps.get(n, []):
            if d not in deps:
                continue
            if state.get(d) == 1:
                return stack[stack.index(d):] + [d]
            if state.get(d) is None:
                c = visit(d)
                if c:
                    return c
        stack.pop()
        state[n] = 2
        return None

    for n in deps:
        if state.get(n) is None:
            c = visit(n)
            if c:
                return c
    return None


def validate_tasks_doc(doc: Any, registry: Registry | None = None, profiles: Profiles | None = None,
                       base_dir: Path | None = None) -> tuple[list[str], list[str]]:
    """(errors, warnings) for a tasks file."""
    errors = Validator.from_file(TASKS_SCHEMA).validate(doc)
    warnings: list[str] = []
    if not isinstance(doc, dict) or not isinstance(doc.get("tasks"), list):
        return errors or ["not a tasks file"], warnings
    project = doc.get("project")
    ids: dict[str, int] = {}
    for i, t in enumerate(doc["tasks"]):
        if not isinstance(t, dict):
            continue
        tid = t.get("id") or f"tasks[{i}]"
        w = f"task {tid}"
        if tid in ids:
            errors.append(f"{w}: duplicate id")
        ids[tid] = i
        if t.get("project") != project:
            errors.append(f"{w}: project {t.get('project')!r} differs from the file's {project!r}")
        if isinstance(tid, str) and not tid.startswith(f"{project}/"):
            errors.append(f"{w}: id must start with '{project}/'")
        kind, needs = t.get("kind"), t.get("needs")
        params = (t.get("inputs") or {}).get("params") or {}
        if kind in TASKS:
            if not isinstance(needs, dict):
                errors.append(f"{w}: kind {kind} is a model task and needs 'needs'")
            elif needs.get("task") != kind:
                errors.append(f"{w}: needs.task {needs.get('task')!r} must equal kind {kind!r}")
        elif kind in STEP_KINDS and isinstance(needs, dict) and needs.get("task") in STEP_KINDS \
                and needs.get("task") != kind:
            errors.append(f"{w}: needs.task {needs.get('task')!r} must equal kind {kind!r} (or be a model task)")
        rec = recipe(params)
        ad = params.get("adapter")
        if ad is not None and ad not in ADAPTERS:
            errors.append(f"{w}: inputs.params.adapter must be one of {ADAPTERS}")
        if ad == "lab_script" and not params.get("script"):
            errors.append(f"{w}: adapter lab_script needs inputs.params.script")
        elif ad == "lab_script":
            from .adapters.lab_scripts import LabScriptError, resolve_script
            try:
                resolve_script(params["script"])
            except LabScriptError as e:
                warnings.append(f"{w}: {e}")
        if ad == "ffmpeg" and not params.get("op"):
            errors.append(f"{w}: adapter ffmpeg needs inputs.params.op")
        if "command" in params and (not isinstance(params["command"], list) or not params["command"]
                                    or not all(isinstance(x, (str, int, float)) for x in params["command"])):
            errors.append(f"{w}: inputs.params.command must be a non-empty list of strings")
        ls = params.get("labScript")
        if ls is not None and (not isinstance(ls, dict) or not ls.get("script")):
            errors.append(f"{w}: inputs.params.labScript must be an object with script (and python, args)")
        if rec is None and kind in STEP_KINDS and not (isinstance(needs, dict) and needs.get("task") in TASKS):
            warnings.append(f"{w}: no command, labScript or adapter: a manual step (outputs are made by hand, "
                            "then the checks run)")
        from .adapters.lab_scripts import GPU_SCRIPTS, SELF_LOCKING_SCRIPTS
        cmd = params.get("command")
        words = {Path(str(x)).name for x in [*(cmd if isinstance(cmd, list) else []), params.get("script") or "",
                                             (ls.get("script") or "") if isinstance(ls, dict) else ""]}
        own_lock = sorted(words & SELF_LOCKING_SCRIPTS)
        if t.get("gpu") and own_lock:
            errors.append(f"{w}: runs {', '.join(own_lock)}, which takes the GPU lock itself, with \"gpu\": true: it "
                          "would wait for its own runner; set \"gpu\": false")
        if not t.get("gpu") and not own_lock:
            hits = sorted(words & GPU_SCRIPTS)
            if hits:
                errors.append(f"{w}: runs {', '.join(hits)} (GPU) with \"gpu\": false; set \"gpu\": true so the "
                              "runner takes the GPU lock")
        for c in t.get("accept") or []:
            if not isinstance(c, dict):
                continue
            if c.get("check") == "human" and not c.get("what"):
                errors.append(f"{w}: a human check needs 'what'")
            if c.get("check") == "json_schema" and not c.get("schema"):
                errors.append(f"{w}: a json_schema check needs 'schema'")
            if c.get("check") in ("exists", "ffprobe", "json_schema", "min_bytes", "text_nonempty") and not t.get("outputs") and not c.get("path"):
                errors.append(f"{w}: check {c.get('check')} has no outputs to check")
        if t.get("skill") and not (paths.REPO_ROOT / t["skill"]).exists():
            warnings.append(f"{w}: skill file {t['skill']} does not exist yet")
        if registry is not None and isinstance(needs, dict) and needs.get("task") in TASKS:
            try:
                resolve_chain(registry, profiles, needs["task"], profile=needs.get("profile"), model=needs.get("model"))
            except RegistryError as e:
                errors.append(f"{w}: {e}")
    for i, t in enumerate(doc["tasks"]):
        if isinstance(t, dict):
            for d in t.get("dependsOn") or []:
                if d not in ids:
                    errors.append(f"task {t.get('id')}: dependsOn {d!r} is not in this file")
    cyc = find_cycle([t for t in doc["tasks"] if isinstance(t, dict)])
    if cyc:
        errors.append("dependency cycle: " + " -> ".join(cyc))
    return errors, warnings


def recipe(params: dict) -> str | None:
    """How a task runs without the model router: command, labScript, adapter, or None."""
    if params.get("adapter"):
        return params["adapter"]
    if params.get("command"):
        return "command"
    if isinstance(params.get("labScript"), dict):
        return "labScript"
    return None


def topo_order(tasks: list[dict]) -> list[dict]:
    """Kahn's algorithm, stable in file order."""
    by_id = {t["id"]: t for t in tasks}
    indeg = {t["id"]: sum(1 for d in t.get("dependsOn") or [] if d in by_id) for t in tasks}
    order, done = [], set()
    while len(order) < len(tasks):
        progressed = False
        for t in tasks:
            if t["id"] in done or indeg[t["id"]] > 0:
                continue
            order.append(t)
            done.add(t["id"])
            progressed = True
            for u in tasks:
                if t["id"] in (u.get("dependsOn") or []):
                    indeg[u["id"]] -= 1
        if not progressed:
            raise ContractError(["dependency cycle"])
    return order


def resolve_outputs(task: dict) -> list[Path]:
    return [paths.resolve_lab_path(o) for o in task.get("outputs") or []]


def run_checks(task: dict, outputs: list[Path]) -> tuple[list[str], list[str]]:
    """Machine checks -> (failures, human checks still to do)."""
    from .adapters import ffmpeg as ff
    failures, human = [], []
    for c in task.get("accept") or []:
        kind = c.get("check")
        targets = [paths.resolve_lab_path(c["path"])] if c.get("path") else outputs
        if kind == "human":
            human.append(c.get("what") or "look at the outputs")
            continue
        for p in targets:
            if kind == "exists":
                if not p.exists() or (p.is_file() and p.stat().st_size == 0):
                    failures.append(f"exists: {p} is missing or empty")
            elif kind == "min_bytes":
                if not p.exists() or p.stat().st_size < int(c.get("bytes") or 1):
                    failures.append(f"min_bytes: {p} smaller than {c.get('bytes')} bytes")
            elif kind == "text_nonempty":
                if not p.exists() or not p.read_text(encoding="utf-8", errors="replace").strip():
                    failures.append(f"text_nonempty: {p} is empty")
            elif kind == "ffprobe":
                if not p.exists():
                    failures.append(f"ffprobe: {p} is missing")
                    continue
                try:
                    info = ff.probe(p)
                except ff.FFmpegError as e:
                    failures.append(f"ffprobe: {p}: {e}")
                    continue
                d = info.get("durationSec") or 0
                if c.get("minDurationSec") is not None and d < c["minDurationSec"]:
                    failures.append(f"ffprobe: {p.name} lasts {d} s < {c['minDurationSec']}")
                if c.get("maxDurationSec") is not None and d > c["maxDurationSec"]:
                    failures.append(f"ffprobe: {p.name} lasts {d} s > {c['maxDurationSec']}")
                for dim in ("width", "height"):
                    if c.get(dim) is not None and info.get(dim) != c[dim]:
                        failures.append(f"ffprobe: {p.name} {dim} {info.get(dim)} != {c[dim]}")
                if c.get("hasAudio") is not None and info.get("hasAudio") != c["hasAudio"]:
                    failures.append(f"ffprobe: {p.name} hasAudio {info.get('hasAudio')} != {c['hasAudio']}")
            elif kind == "json_schema":
                schema = paths.resolve_lab_path(c["schema"], base=paths.REPO_ROOT)
                try:
                    data = json.loads(p.read_text(encoding="utf-8"))
                    errs = Validator.from_file(schema).validate(data)
                except (OSError, json.JSONDecodeError) as e:
                    errs = [str(e)]
                failures += [f"json_schema: {p.name}: {e}" for e in errs[:5]]
    return failures, human
