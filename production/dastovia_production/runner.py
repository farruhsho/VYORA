"""Run a tasks file (format 3) in dependency order, resumably.

- A task already done is skipped only while it is still valid: every output still
  matches its sha256, the task definition is unchanged (defHash), its inputs and the
  outputs of the tasks it depends on are unchanged (inputsHash), and every task it
  depends on is still done. Otherwise it runs again, and so do its dependents. An
  output that was edited by hand is first kept as <name>.changed-<time><ext>.
- "accept" rules are checked after each task; "human" checks stop the task in
  waiting_human until ``dp.py approve`` (or ``reject``) is run.
- A quota, outage, remote_pending or unknown failure stops the run; ``dp.py resume``
  continues exactly there. A budget refusal (no grant) or a not-pinned refusal only
  parks that task (waiting_authorization / needs_allow_candidates); independent work
  goes on.
- A crash mid-task leaves a task_started without an end. On resume, if every output
  exists, was written after that start and passes the machine checks, the task is
  adopted as done (journal task_adopted); otherwise it runs again.
- GPU tasks take the lab GPU lock first; if someone else holds it, they wait
  (status waiting_gpu) while independent CPU and cloud tasks go on. While a task
  holds the lock, env DASTOVIA_GPU_LOCK_OWNER names the exact owner for the child
  tools. Only one runner at a time may run a given tasks file (a run lock).
- After every run or status a handoff summary is written (redacted) for a person or a model.
"""
from __future__ import annotations

import datetime as _dt
import hashlib
import json
import os
import re
import shutil
import string
from pathlib import Path
from typing import Callable

from . import paths
from .adapters import ffmpeg as ff
from .adapters.gpu_lock import OWNER_ENV, GpuBusy, GpuLock
from .filelock import FileLock, LockBusy
from .adapters.lab_scripts import LabScriptError, run_script
from .budget import BudgetGate
from .budget import is_free
from .contracts import (ContractError, load_tasks_file, recipe, resolve_outputs, run_checks, topo_order,
                        validate_tasks_doc)
from .adapters.lab_scripts import normalize_command, run_command, run_lab_script_spec
from .errors import ProviderError
from .journal import Journal, TaskState, replay
from .providers.http import sha256_file
from .registry import TASKS, Profiles, Registry
from .router import BUDGET_REFUSED, NOT_PINNED, RouteError, Router
from .secrets import redact, redact_text

PARKED = {BUDGET_REFUSED: "waiting_authorization", NOT_PINNED: "needs_allow_candidates"}


class RunLocked(Exception):
    pass


class _Fmt(string.Formatter):
    def get_value(self, key, args, kwargs):
        if isinstance(key, str) and key not in kwargs:
            raise ValueError(f"unknown placeholder {{{key}}}; use out, files, lab, repo, state")
        return super().get_value(key, args, kwargs)


def _safe_name(task_id: str) -> str:
    return re.sub(r"[^A-Za-z0-9._-]+", "__", task_id)


def _strip_fences(text: str) -> str:
    m = re.match(r"^\s*```(?:json)?\s*\n(.*)\n```\s*$", text, re.S)
    return m.group(1) if m else text


def file_record(p: Path) -> dict:
    return {"path": str(p), "sha256": sha256_file(p), "bytes": p.stat().st_size}


def task_def_hash(t: dict) -> str:
    return hashlib.sha256(json.dumps(t, sort_keys=True, ensure_ascii=True, default=str).encode("ascii")).hexdigest()


def _parse_ts(ts: str | None) -> float | None:
    if not ts:
        return None
    try:
        return _dt.datetime.fromisoformat(ts.replace("Z", "+00:00")).timestamp()
    except ValueError:
        return None


class Runner:
    def __init__(self, tasks_path: str | os.PathLike, registry: Registry, profiles: Profiles | None,
                 journal: Journal, budget: BudgetGate, providers: dict | None = None,
                 profile: str | None = None, log: Callable = print, gpu_wait_sec: float = 0,
                 allow_candidates: bool | None = None):
        self.tasks_path = Path(tasks_path).resolve()
        self.doc = load_tasks_file(self.tasks_path)
        errors, self.warnings = validate_tasks_doc(self.doc, registry, profiles)
        if errors:
            raise ContractError(errors)
        self.project = self.doc["project"]
        self.tasks = topo_order(self.doc["tasks"])
        self.by_id = {t["id"]: t for t in self.tasks}
        self.journal = journal
        self.registry = registry
        self.router = Router(registry, profiles, journal, budget, providers, log=log,
                             allow_candidates=allow_candidates)
        self.profile = profile
        self.log = log
        self.gpu_wait_sec = gpu_wait_sec
        self._command_model: str | None = None
        self._keep_gpu_lock = False
        self._sha_cache: dict[tuple, str] = {}

    # -- state ---------------------------------------------------------------------------------
    def states(self) -> dict[str, TaskState]:
        st = replay(self.journal.events(), self.by_id.keys())
        for tid in self.by_id:
            st.setdefault(tid, TaskState(tid))
        return st

    def _file_sha(self, p: Path) -> str:
        try:
            st = p.stat()
        except OSError:
            return "missing"
        if p.is_dir():
            return "dir"
        key = (str(p), st.st_size, st.st_mtime_ns)
        if key not in self._sha_cache:
            self._sha_cache[key] = sha256_file(p)
        return self._sha_cache[key]

    def inputs_hash(self, t: dict, st: dict[str, TaskState]) -> str:
        """Hash of the dependency outputs (as recorded when they were accepted) and the input files."""
        h = hashlib.sha256()
        for d in sorted(t.get("dependsOn") or []):
            ds = st.get(d)
            for o in (ds.outputs if ds else []):
                h.update(f"dep {d} {o.get('path')} {o.get('sha256')}\n".encode("utf-8"))
        for k, v in sorted(((t.get("inputs") or {}).get("files") or {}).items()):
            for x in (v if isinstance(v, list) else [v]):
                q = paths.resolve_lab_path(x)
                h.update(f"file {k} {q} {self._file_sha(q)}\n".encode("utf-8"))
        return h.hexdigest()

    def _still_valid(self, t: dict, s: TaskState, st: dict[str, TaskState], status: dict[str, str]
                     ) -> tuple[str | None, str]:
        """(None, "") if a done task is still valid, else (kind, reason); kind is changed|missing|stale."""
        for d in t.get("dependsOn") or []:
            if status.get(d) != "done":
                return "stale", f"depends on {d}, which is {status.get(d) or 'not done'} now"
        for r in s.outputs:
            pth = Path(r.get("path", ""))
            if not pth.exists():
                return "missing", f"output {pth} is missing"
            if r.get("sha256") and self._file_sha(pth) != r["sha256"]:
                return "changed", f"output {pth} changed since it was accepted (sha256 differs)"
        if s.def_hash and s.def_hash != task_def_hash(t):
            return "stale", "the task definition changed since it was accepted"
        if s.inputs_hash and s.inputs_hash != self.inputs_hash(t, st):
            return "stale", "its inputs or the outputs it depends on changed since it was accepted"
        return None, ""

    @staticmethod
    def _set_aside(records: list[dict]) -> list[str]:
        """Keep a hand-edited output before the task runs again (never lose a person's fix)."""
        kept = []
        stamp = _dt.datetime.now().strftime("%Y%m%d-%H%M%S")
        for r in records:
            p = Path(r.get("path", ""))
            if p.exists() and r.get("sha256") and sha256_file(p) != r["sha256"]:
                dest = p.with_name(f"{p.stem}.changed-{stamp}{p.suffix}")
                p.rename(dest)
                kept.append(str(dest))
        return kept

    def _try_adopt(self, t: dict, s: TaskState, st: dict[str, TaskState]) -> str | None:
        """A task interrupted after it wrote its outputs: adopt them if they pass the machine checks."""
        outs = resolve_outputs(t)
        started = _parse_ts(s.started_ts)
        if not outs or started is None:
            return None
        for o in outs:
            if not o.is_file() or o.stat().st_mtime < started - 1:
                return None
        failures, human = run_checks(t, outs)
        if failures:
            return None
        recs = [file_record(o) for o in outs]
        hashes = {"defHash": task_def_hash(t), "inputsHash": self.inputs_hash(t, st)}
        self.journal.append("task_adopted", task=t["id"], reason="interrupted after writing its outputs; they exist, "
                            "are newer than the start and pass the machine checks", outputs=recs)
        if human:
            self.journal.append("human_wait", task=t["id"], outputs=recs, checks=human, **hashes)
            self.log(f"[adopt] {t['id']}: outputs kept; waiting for a person")
            return "waiting_human"
        self.journal.append("task_done", task=t["id"], outputs=recs, adopted=True, **hashes)
        self.log(f"[adopt] {t['id']}: outputs kept as done")
        return "done"

    def run_lock_path(self) -> Path:
        h = hashlib.sha256(str(self.tasks_path).lower().encode("utf-8")).hexdigest()[:16]
        return self.journal.dir / "locks" / f"run-{h}.lock"

    @staticmethod
    def verify_outputs(records: list[dict]) -> tuple[bool, str]:
        if not records:
            return True, "no outputs"
        for r in records:
            p = Path(r.get("path", ""))
            if not p.exists():
                return False, f"output {p} is missing"
            if r.get("sha256") and sha256_file(p) != r["sha256"]:
                return False, f"output {p} changed since it was accepted (sha256 differs)"
        return True, "outputs match"

    # -- run -----------------------------------------------------------------------------------
    def run(self, retry_failed: bool = False, only: set[str] | None = None, max_tasks: int | None = None,
            execute: bool = True) -> dict:
        if not execute:
            return self._run(retry_failed, only, max_tasks, execute)
        lock = FileLock(self.run_lock_path(), f"dp.py run {self.tasks_path}")
        try:
            lock.acquire(timeout=0)
        except LockBusy as e:
            raise RunLocked(f"another runner is working on {self.tasks_path}: {e}") from e
        try:
            return self._run(retry_failed, only, max_tasks, execute)
        finally:
            lock.release()

    def _label(self, s: TaskState) -> str:
        if s.status == "failed" and s.transient and s.error_class in PARKED:
            return PARKED[s.error_class]
        return s.status

    def _run(self, retry_failed: bool, only: set[str] | None, max_tasks: int | None, execute: bool) -> dict:
        if execute:
            self.journal.append("run_started", tasksFile=str(self.tasks_path), project=self.project,
                                profile=self.profile)
        st = self.states()
        status: dict[str, str] = {}
        reasons: dict[str, str] = {}
        gpu_wait: dict[str, str] = {}
        stopped_at, executed = None, 0
        for t in self.tasks:
            tid = t["id"]
            s = st[tid]
            if s.status == "done":
                kind, why = self._still_valid(t, s, st, status)
                if kind is None:
                    status[tid] = "done"
                    continue
                if execute and (not only or tid in only):
                    kept = self._set_aside(s.outputs) if kind == "changed" else []
                    self.journal.append("task_invalidated", task=tid, reason=why, keptAs=kept)
                    if kept:
                        self.log(f"[kept] {tid}: hand-edited output kept as {', '.join(kept)}")
                    s.status = "pending"
                else:
                    status[tid], reasons[tid] = ("changed" if kind == "changed" else "stale"), why
                    continue
            if s.status == "waiting_human":
                status[tid] = "waiting_human"
                continue
            if s.status == "failed" and not (s.transient or retry_failed):
                status[tid], reasons[tid] = "failed", s.reason or ""
                continue
            blockers = [d for d in t.get("dependsOn") or [] if status.get(d) != "done"]
            if blockers:
                status[tid], reasons[tid] = "blocked", "waits for " + ", ".join(blockers)
                continue
            if not execute or stopped_at or (only and tid not in only) or (max_tasks and executed >= max_tasks):
                lab = self._label(s)
                status[tid] = lab if lab in ("failed", "rejected", *PARKED.values()) else "pending"
                reasons[tid] = s.reason or ("stopped earlier in this run" if stopped_at else "")
                continue
            if s.status == "pending" and s.started_ts and (s.reason or "").startswith("interrupted"):
                adopted = self._try_adopt(t, s, st)
                if adopted:
                    st = self.states()
                    status[tid], reasons[tid] = adopted, ""
                    continue
            lock = None
            prev_owner = os.environ.get(OWNER_ENV)
            if t.get("gpu"):
                lock = GpuLock()
                try:
                    lock.acquire(wait_sec=self.gpu_wait_sec)
                except GpuBusy as e:
                    status[tid], reasons[tid] = "waiting_gpu", str(e) if e.stale else f"GPU lock held by {e.owner}"
                    gpu_wait[tid] = e.owner
                    self.log(f"[gpu busy] {tid}: lock held by {e.owner}; not stealing it")
                    continue
                os.environ[OWNER_ENV] = os.environ.get(OWNER_ENV) if lock.inherited else lock.owner
            self._keep_gpu_lock = False
            try:
                outcome, why = self.execute(t)
            finally:
                if lock:
                    if prev_owner is None:
                        os.environ.pop(OWNER_ENV, None)
                    else:
                        os.environ[OWNER_ENV] = prev_owner
                    if self._keep_gpu_lock:
                        self.log(f"[gpu] {tid}: keeping the GPU lock: a ComfyUI prompt may still be running")
                    else:
                        lock.release()
            executed += 1
            st = self.states()
            status[tid], reasons[tid] = outcome, why
            if outcome == "stopped":
                stopped_at = tid
        if execute and stopped_at:
            self.journal.append("run_stopped", task=stopped_at, tasksFile=str(self.tasks_path),
                                reason=reasons.get(stopped_at))
        summary = self.summarize(status, reasons, gpu_wait, stopped_at)
        self.write_handoff(summary)
        return summary

    def status(self) -> dict:
        return self.run(execute=False)

    # -- one task ------------------------------------------------------------------------------
    def execute(self, t: dict) -> tuple[str, str]:
        tid = t["id"]
        outs = resolve_outputs(t)
        for o in outs:
            o.parent.mkdir(parents=True, exist_ok=True)
        self.log(f"[run] {tid} ({t['kind']})")
        self.journal.append("task_started", task=tid, kind=t["kind"], skill=t.get("skill"),
                            tasksFile=str(self.tasks_path))
        try:
            params = (t.get("inputs") or {}).get("params") or {}
            model_task = isinstance(t.get("needs"), dict) and t["needs"].get("task") in TASKS
            if model_task and recipe(params) is None:
                self._run_model(t, outs)
            else:
                if model_task:
                    self._guard_command_model(t)
                self._run_step(t, outs)
        except RouteError as e:
            msg = redact_text(str(e))
            self.journal.append("task_failed", task=tid, reason=msg[:500], errorClass=e.error_class,
                                transient=e.transient, remoteTaskId=e.remote_task_id)
            self._keep_gpu_lock = bool(e.keep_gpu_lock)
            if e.error_class in PARKED:
                self.log(f"[{PARKED[e.error_class]}] {tid}: {msg[:200]}")
                return PARKED[e.error_class], msg[:300]
            self.log(f"[{'stop' if e.transient else 'fail'}] {tid}: {msg[:200]}")
            return ("stopped" if e.transient else "failed"), msg[:300]
        except Exception as e:  # noqa: BLE001 - one broken task must not crash the run or stay "running"
            msg = redact_text(f"{type(e).__name__}: {e}")
            tail = getattr(e, "tail", "")
            self.journal.append("task_failed", task=tid, reason=msg[:500], errorClass="step_error",
                                transient=False, logTail=redact_text(tail)[-800:] if tail else None)
            self.log(f"[fail] {tid}: {msg[:200]}")
            return "failed", msg[:300]
        failures, human = run_checks(t, outs)
        if failures:
            self.journal.append("task_failed", task=tid, reason="accept: " + "; ".join(failures)[:600],
                                errorClass="accept_failed", transient=False)
            self.log(f"[fail] {tid}: " + "; ".join(failures)[:200])
            return "failed", "; ".join(failures)[:300]
        recs = [file_record(o) for o in outs if o.exists() and o.is_file()]
        hashes = {"defHash": task_def_hash(t), "inputsHash": self.inputs_hash(t, self.states())}
        if human:
            self.journal.append("human_wait", task=tid, outputs=recs, checks=human, **hashes)
            self.log(f"[human] {tid}: " + " | ".join(human))
            return "waiting_human", " | ".join(human)
        self.journal.append("task_done", task=tid, outputs=recs, **hashes)
        self.log(f"[done] {tid}")
        return "done", ""

    def _ctx(self, t: dict, outs: list[Path]) -> dict:
        files = {}
        for k, v in ((t.get("inputs") or {}).get("files") or {}).items():
            files[k] = [str(paths.resolve_lab_path(x)) for x in v] if isinstance(v, list) else str(paths.resolve_lab_path(v))
        return {"out": [str(o) for o in outs], "files": files, "lab": str(paths.lab_root()),
                "repo": str(paths.REPO_ROOT), "state": str(self.journal.dir)}

    def _fmt(self, value, ctx):
        if isinstance(value, str):
            return _Fmt().vformat(value, (), ctx) if re.search(r"\{(out|files|lab|repo|state)\b", value) else value
        if isinstance(value, list):
            return [self._fmt(v, ctx) for v in value]
        if isinstance(value, dict):
            return {k: self._fmt(v, ctx) for k, v in value.items()}
        return value

    TEXT_SUFFIXES = (".md", ".txt", ".json", ".csv", ".yaml", ".yml", ".srt")

    def _run_model(self, t: dict, outs: list[Path]) -> None:
        needs = t["needs"]
        ctx = self._ctx(t, outs)
        params = dict((t.get("inputs") or {}).get("params") or {})
        files = ctx["files"]
        prompt = params.pop("prompt", None)
        if prompt is None and isinstance(files.get("prompt"), str):
            prompt = Path(files["prompt"]).read_text(encoding="utf-8")
        system = params.pop("system", None)
        if system is None and isinstance(files.get("system"), str):
            system = Path(files["system"]).read_text(encoding="utf-8")
        if needs["task"].startswith("text."):
            # Restore the project context: every text input file goes in, labelled, in file order.
            parts = []
            for k, v in files.items():
                if k in ("prompt", "system"):
                    continue
                for p in (v if isinstance(v, list) else [v]):
                    if Path(p).suffix.lower() in self.TEXT_SUFFIXES and Path(p).is_file():
                        parts.append(f"--- {k}: {Path(p).name} ---\n" +
                                     Path(p).read_text(encoding="utf-8", errors="replace"))
            if parts:
                prompt = "\n\n".join(parts) + ("\n\n--- task ---\n" + prompt if prompt else "")
        if "images" not in params:
            imgs = files.get("refs") or files.get("images")
            if isinstance(imgs, list):
                params["images"] = imgs
        params["images"] = [str(paths.resolve_lab_path(i)) if not str(i).startswith(("http", "data:")) else i
                            for i in params.get("images") or []] or params.pop("images", None)
        if params.get("images") is None:
            params.pop("images", None)
        params = self._fmt(params, ctx)
        max_tokens = params.get("maxTokens") or params.get("maxOutputTokens")
        req = {"prompt": prompt or "", "system": system, "maxTokens": max_tokens, "params": params,
               "outputs": ctx["out"], "outputDir": str(outs[0].parent) if outs else str(self.journal.dir / "outputs")}
        profile = self.profile or needs.get("profile")
        res = self.router.route(t["id"], needs["task"], req, profile=profile, model=needs.get("model"),
                                task_budget_usd=t.get("budgetUsd"))
        r = res.result
        produced = [Path(f["path"]) for f in (r.get("files") or [])]
        if r.get("text") is not None and outs and not produced:
            text = r["text"]
            if outs[0].suffix.lower() == ".json":
                text = _strip_fences(text)
            outs[0].write_text(text, encoding="utf-8")
        for i, p in enumerate(produced):
            if i < len(outs) and p.resolve() != outs[i].resolve() and p.exists():
                shutil.move(str(p), str(outs[i]))

    def _guard_command_model(self, t: dict) -> None:
        """A model task that runs its own command must be a free (local) model: a command
        cannot be allowed to spend money around the budget gate."""
        needs = t["needs"]
        if needs.get("model"):
            keys = [needs["model"]]
        else:
            keys = self.router.chain(needs["task"], self.profile or needs.get("profile"))
        entry = self.registry.get(keys[0])
        if not is_free(entry):
            raise ValueError(f"{keys[0]} is priced; a priced model task must go through the router, "
                             "not a command (remove params.command/labScript)")
        self._command_model = keys[0]

    def _run_step(self, t: dict, outs: list[Path]) -> None:
        ctx = self._ctx(t, outs)
        params = self._fmt(dict((t.get("inputs") or {}).get("params") or {}), ctx)
        how = recipe(params)
        log = self.journal.dir / "logs" / (_safe_name(t["id"]) + ".log")
        timeout = params.get("timeoutSec")
        model_key = getattr(self, "_command_model", None)
        self._command_model = None
        t0 = _dt.datetime.now()
        if how == "lab_script":
            r = run_script(params["script"], params.get("args") or [], log, timeout=timeout, env_extra=params.get("env"))
        elif how == "command":
            r = run_command(normalize_command(params["command"]), log, timeout=timeout,
                            cwd=params.get("cwd") or paths.REPO_ROOT, env_extra=params.get("env"))
        elif how == "labScript":
            r = run_lab_script_spec(params["labScript"], log, timeout=timeout, env_extra=params.get("env"))
        elif how == "ffmpeg":
            ff.run_op(params["op"], params, ctx["out"])
            r = {"seconds": round((_dt.datetime.now() - t0).total_seconds(), 2), "log": None}
        elif how in ("none", None):
            missing = [str(o) for o in outs if not o.exists()]
            if missing:
                raise ValueError("manual step: these outputs must be made by hand first: " + ", ".join(missing))
            return
        else:
            raise ValueError(f"no adapter {how!r}")
        self.journal.append("step_log", task=t["id"], how=how, log=r.get("log"), seconds=r.get("seconds"))
        if model_key:
            e = self.registry.get(model_key)
            self.journal.append("attempt", task=t["id"], provider=e.get("provider"), adapter=how, model=model_key,
                                tokensIn=None, tokensOut=None, seconds=r.get("seconds"), costUsd=0.0, errorClass=None)

    # -- human decisions -----------------------------------------------------------------------
    def approve(self, task_id: str, by: str) -> dict:
        s = self.states().get(task_id)
        if not s or s.status != "waiting_human":
            raise ValueError(f"{task_id} is not waiting for a person (status {s.status if s else 'unknown'})")
        ok, why = self.verify_outputs(s.outputs)
        if not ok:
            raise ValueError(f"cannot approve: {why}; run the task again")
        self.journal.append("human_approved", task=task_id, by=by)
        return self.journal.append("task_done", task=task_id, outputs=s.outputs, approvedBy=by,
                                   defHash=s.def_hash, inputsHash=s.inputs_hash)

    def reject(self, task_id: str, by: str, reason: str, keep: bool = True) -> dict:
        s = self.states().get(task_id)
        if not s or s.status not in ("waiting_human", "done"):
            raise ValueError(f"{task_id} has nothing to reject (status {s.status if s else 'unknown'})")
        moved = []
        if keep:
            stamp = _dt.datetime.now().strftime("%Y%m%d-%H%M%S")
            for r in s.outputs:
                p = Path(r["path"])
                if p.exists():
                    dest = p.with_name(f"{p.stem}.rejected-{stamp}{p.suffix}")
                    p.rename(dest)
                    moved.append(str(dest))
        return self.journal.append("human_rejected", task=task_id, by=by, reason=reason, keptAs=moved)

    # -- reporting -----------------------------------------------------------------------------
    def summarize(self, status: dict, reasons: dict, gpu_wait: dict, stopped_at: str | None) -> dict:
        st = self.states()
        rows = []
        total, unknown = 0.0, False
        for t in self.tasks:
            tid = t["id"]
            s = st[tid]
            total += s.cost_usd
            unknown = unknown or s.cost_unknown
            used = sorted(set(s.models))
            off_pin = [m for m in used if m in self.registry and self.registry.get(m).get("status") != "pinned"]
            rows.append({"id": tid, "kind": t["kind"], "status": status.get(tid, self._label(s)),
                         "reason": reasons.get(tid) or s.reason, "skill": t.get("skill"),
                         "outputs": [o.get("path") for o in s.outputs] or t.get("outputs"),
                         "human": s.human, "costUsd": round(s.cost_usd, 6), "models": used,
                         "nonPinnedModels": off_pin,
                         "dependsOn": t.get("dependsOn") or [], "gpu": t.get("gpu", False)})
        counts: dict[str, int] = {}
        for r in rows:
            counts[r["status"]] = counts.get(r["status"], 0) + 1
        return {"generatedAt": _dt.datetime.now(_dt.timezone.utc).isoformat(timespec="seconds"),
                "tasksFile": str(self.tasks_path), "project": self.project, "profile": self.profile,
                "journal": str(self.journal.path), "counts": counts, "stoppedAt": stopped_at,
                "gpuWaiting": gpu_wait, "costUsdTotal": round(total, 6), "costIncludesUnknown": unknown,
                "warnings": self.warnings, "tasks": rows}

    def handoff_paths(self) -> tuple[Path, Path]:
        d = self.journal.dir / "handoff"
        d.mkdir(parents=True, exist_ok=True)
        stem = f"{self.project}--{self.tasks_path.stem}"
        return d / f"{stem}.md", d / f"{stem}.json"

    def write_handoff(self, summary: dict) -> None:
        md_path, json_path = self.handoff_paths()
        json_path.write_text(json.dumps(redact(summary), indent=2, ensure_ascii=False), encoding="utf-8")
        md_path.write_text(redact_text(render_handoff(summary)), encoding="utf-8")


def render_handoff(s: dict) -> str:
    tf = s["tasksFile"]
    by = {}
    for r in s["tasks"]:
        by.setdefault(r["status"], []).append(r)
    L = [f"# Production handoff: {s['project']}", "",
         f"Generated {s['generatedAt']} from `{tf}`.", f"Journal: `{s['journal']}`.",
         "Anyone (a person, Qwen Code, Claude or another agent) can continue with the commands at the end.", "",
         "Counts: " + ", ".join(f"{k} {v}" for k, v in sorted(s["counts"].items())),
         f"Cost so far (registry prices): {s['costUsdTotal']} USD"
         + (" plus calls whose price is unknown" if s.get("costIncludesUnknown") else ""), ""]
    if s.get("stoppedAt"):
        r = next(x for x in s["tasks"] if x["id"] == s["stoppedAt"])
        L += ["## Stopped", f"The run stopped at `{s['stoppedAt']}`: {r.get('reason')}",
              "Every provider in its chain hit a quota, an outage, missing keys or the budget gate. "
              "Fix that (wait, add a key, grant a budget, or pick another profile), then resume.", ""]
    sections = [("waiting_human", "Waiting for a person"), ("failed", "Failed (will not rerun without --retry-failed)"),
                ("waiting_authorization", "Waiting for the owner's written budget grant (production/authorizations.json)"),
                ("needs_allow_candidates", "Waiting for a decision: the chain only has non-pinned models "
                 "(rerun with --allow-candidates, or pin a model in the task)"),
                ("changed", "Outputs changed after acceptance (the edited file is kept aside on the next run)"),
                ("stale", "Inputs or definition changed after acceptance (runs again)"),
                ("waiting_gpu", "Waiting for the GPU"),
                ("pending", "Not started yet"), ("rejected", "Rejected by a person (will run again)"),
                ("blocked", "Blocked by earlier tasks"), ("done", "Done")]
    for key, title in sections:
        rows = by.get(key) or []
        if not rows:
            continue
        L.append(f"## {title} ({len(rows)})")
        for r in rows:
            line = f"- `{r['id']}` ({r['kind']})"
            if r.get("models"):
                line += f" by {', '.join(r['models'])}"
            if r.get("nonPinnedModels"):
                line += f" (LEFT THE PINNED SET: {', '.join(r['nonPinnedModels'])} not pinned)"
            if r.get("reason"):
                line += f": {r['reason']}"
            L.append(line)
            if key == "waiting_human":
                for h in r.get("human") or []:
                    L.append(f"  - check: {h}")
                for o in r.get("outputs") or []:
                    L.append(f"  - look at: `{o}`")
                L.append(f"  - then: `python production/dp.py approve \"{tf}\" {r['id']} --by <name>` "
                         f"or `reject ... --reason \"...\"`")
            elif key in ("pending", "failed", "waiting_gpu", "rejected") and r.get("skill"):
                L.append(f"  - know-how: `{r['skill']}`")
        L.append("")
    L += ["## How to continue", "```",
          f"python production/dp.py status \"{tf}\"",
          f"python production/dp.py resume \"{tf}\"                 # continue where it stopped",
          f"python production/dp.py resume \"{tf}\" --profile local-free --free-only   # refuses every priced key, pins included",
          f"python production/dp.py resume \"{tf}\" --allow-candidates   # let profile chains use non-pinned models",
          f"python production/dp.py resume \"{tf}\" --retry-failed",
          "python production/dp.py route-test --dry-run --task text.reasoning",
          "python production/dp.py costs", "```", ""]
    return "\n".join(L)
