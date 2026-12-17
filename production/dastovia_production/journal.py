"""Append-only journal (format 4): one JSON event per line, fsync after each line.

Events: task_started, attempt, fallback, task_done, task_failed (the shared
format), plus budget_refused, not_pinned, remote_task, remote_task_closed,
human_wait, human_approved, human_rejected, task_invalidated, task_adopted,
run_started, run_stopped, served_model_mismatch, step_log.
Status is computed by replaying the journal; nothing is ever rewritten.

Framing: every line is pure ASCII JSON (non-ASCII text is escaped), written with one
os.write under an inter-process lock file; if a crash left a line without its
newline, the next append starts a new line first. Reading decodes line by line and
counts (and skips) any broken line, so a torn write never stops status or resume.
"""
from __future__ import annotations

import datetime as _dt
import json
import os
import threading
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Iterable

from . import paths
from .filelock import FileLock
from .secrets import redact


def now_iso() -> str:
    return _dt.datetime.now(_dt.timezone.utc).isoformat(timespec="milliseconds")


class Journal:
    def __init__(self, state_dir: str | os.PathLike | None = None, name: str = "journal.jsonl"):
        self.dir = Path(state_dir) if state_dir else paths.state_dir()
        self.dir.mkdir(parents=True, exist_ok=True)
        self.path = self.dir / name
        self.bad_lines = 0
        self._lock = threading.Lock()

    def append(self, event: str, **fields: Any) -> dict:
        rec = {"ts": now_iso(), "event": event}
        rec.update(fields)
        rec = redact(rec)
        data = (json.dumps(rec, ensure_ascii=True, default=str) + "\n").encode("ascii")
        flags = os.O_WRONLY | os.O_CREAT | os.O_APPEND | getattr(os, "O_BINARY", 0)
        with self._lock, FileLock(self.path.with_name(self.path.name + ".lock"), "journal append").acquire(timeout=60):
            fd = os.open(self.path, flags)
            try:
                if os.fstat(fd).st_size > 0:
                    with open(self.path, "rb") as f:
                        f.seek(-1, os.SEEK_END)
                        if f.read(1) != b"\n":
                            data = b"\n" + data  # a torn line from a crash: never glue onto it
                view = memoryview(data)
                while view:
                    n = os.write(fd, view)
                    view = view[n:]
                os.fsync(fd)
            finally:
                os.close(fd)
        return rec

    def events(self) -> list[dict]:
        out: list[dict] = []
        self.bad_lines = 0
        try:
            with open(self.path, "rb") as f:
                raw = f.read()
        except FileNotFoundError:
            return out
        for bline in raw.split(b"\n"):
            line = bline.decode("utf-8", errors="replace").strip()
            if not line:
                continue
            try:
                v = json.loads(line)
            except json.JSONDecodeError:
                self.bad_lines += 1  # a line cut by a crash: ignored, never repaired in place
                continue
            if isinstance(v, dict):
                out.append(v)
            else:
                self.bad_lines += 1
        return out

    def spent_usd(self, provider: str | None = None, since: str | None = None, until: str | None = None) -> float:
        total = 0.0
        for e in self.events():
            if e.get("event") != "attempt":
                continue
            if provider and e.get("provider") != provider:
                continue
            day = (e.get("ts") or "")[:10]
            if since and day < since:
                continue
            if until and day > until:
                continue
            c = e.get("costUsd")
            if isinstance(c, (int, float)):
                total += c
        return round(total, 6)


@dataclass
class TaskState:
    id: str
    status: str = "pending"  # pending|running|done|failed|waiting_human|rejected
    outputs: list[dict] = field(default_factory=list)
    reason: str | None = None
    error_class: str | None = None
    transient: bool = False
    attempts: int = 0
    cost_usd: float = 0.0
    cost_unknown: bool = False
    models: list[str] = field(default_factory=list)
    human: list[str] = field(default_factory=list)
    remote_tasks: list[dict] = field(default_factory=list)
    last_ts: str | None = None
    started_ts: str | None = None
    def_hash: str | None = None
    inputs_hash: str | None = None


def replay(events: Iterable[dict], task_ids: Iterable[str] | None = None) -> dict[str, TaskState]:
    wanted = set(task_ids) if task_ids is not None else None
    states: dict[str, TaskState] = {}
    for e in events:
        tid = e.get("task")
        if not tid or (wanted is not None and tid not in wanted):
            continue
        st = states.setdefault(tid, TaskState(tid))
        ev = e.get("event")
        st.last_ts = e.get("ts")
        if ev == "task_started":
            st.status, st.reason, st.error_class, st.transient = "running", None, None, False
            st.started_ts = e.get("ts")
        elif ev == "attempt":
            st.attempts += 1
            c = e.get("costUsd")
            if isinstance(c, (int, float)):
                st.cost_usd += c
            elif e.get("errorClass") is None:
                st.cost_unknown = True
            if e.get("model") and e.get("errorClass") is None:
                st.models.append(e["model"])
        elif ev == "remote_task":
            st.remote_tasks.append({"model": e.get("model"), "remoteTaskId": e.get("remoteTaskId"), "ts": e.get("ts")})
        elif ev == "task_done":
            st.status, st.outputs, st.reason = "done", e.get("outputs") or [], None
            st.human = []
            st.def_hash, st.inputs_hash = e.get("defHash"), e.get("inputsHash")
        elif ev == "task_failed":
            st.status, st.reason = "failed", e.get("reason")
            st.error_class, st.transient = e.get("errorClass"), bool(e.get("transient"))
        elif ev == "human_wait":
            st.status, st.outputs, st.human = "waiting_human", e.get("outputs") or [], e.get("checks") or []
            st.def_hash, st.inputs_hash = e.get("defHash"), e.get("inputsHash")
        elif ev == "human_rejected":
            st.status, st.reason = "rejected", e.get("reason")
        elif ev == "task_invalidated":
            st.status, st.reason = "pending", e.get("reason")
    for st in states.values():
        if st.status == "running":
            st.status, st.reason = "pending", "interrupted (crash or stop) before it finished; will run again"
    return states
