"""The lab's GPU lock: C:/project/vyora-lab/GPU_LOCK.txt.

The file is free text whose first line reads "GPU in use by: <owner>, started ...".
While it exists, the GPU and ComfyUI belong to that owner. This module never
steals the lock: if another owner holds it, it waits (up to a limit) or refuses.
It creates the file atomically (O_EXCL) and deletes it only if it wrote it.

Every acquisition has a unique owner string:
    "<name> pid=<pid> host=<host> lock=<uuid>"
so two runner processes never mistake each other's lock for their own. While the
runner holds the lock it puts that exact string in env DASTOVIA_GPU_LOCK_OWNER;
child commands (the lab tools read that variable) and nested GpuLock users (the
ComfyUI adapter) treat a lock with exactly that owner as theirs (inherited, never
released by them). A lock that carries our name but whose process is gone is
reported as stale and never reused silently; ``dp.py gpu-unlock --stale`` removes it.
"""
from __future__ import annotations

import datetime as _dt
import os
import re
import time
import uuid
from pathlib import Path

from .. import paths
from ..filelock import HOST, pid_alive

DEFAULT_OWNER = "dastovia-production-runner"
OWNER_ENV = "DASTOVIA_GPU_LOCK_OWNER"
_OWNER_RE = re.compile(r"GPU in use by:\s*(.+?)(?:,\s*started\b|\.?\s*$)", re.I | re.M)
_PID_RE = re.compile(r"\bpid=(\d+)\b")
_HOST_RE = re.compile(r"\bhost=(\S+)")


class GpuBusy(Exception):
    def __init__(self, owner: str, path: Path, stale: bool = False):
        self.owner = owner
        self.path = path
        self.stale = stale
        msg = f"GPU lock {path} is held by {owner!r}; not stealing it"
        if stale:
            msg += ("; its process is gone (a crashed run): check ComfyUI is idle, then remove it with "
                    "`python production/dp.py gpu-unlock --stale`")
        super().__init__(msg)


def my_name() -> str:
    return os.environ.get("DASTOVIA_GPU_OWNER") or DEFAULT_OWNER


def my_owner() -> str:  # kept for callers that only want the name
    return my_name()


def read_owner(path: Path) -> str | None:
    try:
        text = path.read_text(encoding="utf-8", errors="replace")
    except FileNotFoundError:
        return None
    m = _OWNER_RE.search(text)
    if m:
        return m.group(1).strip()
    first = text.strip().splitlines()[0] if text.strip() else ""
    return first.strip() or "unknown owner"


def is_stale_owner(owner: str | None, name: str | None = None) -> bool:
    """Our kind of owner string (name pid=.. host=..) whose process is gone on this host."""
    if not owner:
        return False
    if name and not owner.startswith(name + " "):
        return False
    pm, hm = _PID_RE.search(owner), _HOST_RE.search(owner)
    if not pm or not hm or hm.group(1) != HOST:
        return False
    return not pid_alive(int(pm.group(1)))


class GpuLock:
    def __init__(self, path: str | os.PathLike | None = None, owner: str | None = None):
        self.path = Path(path) if path else paths.gpu_lock_path()
        self.name = owner or my_name()
        self.owner = f"{self.name} pid={os.getpid()} host={HOST} lock={uuid.uuid4().hex[:12]}"
        self.created = False
        self.inherited = False

    def held_by(self) -> str | None:
        return read_owner(self.path)

    def is_mine(self) -> bool:
        return self.held_by() == self.owner

    def _try_create(self) -> bool:
        try:
            fd = os.open(self.path, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
        except FileExistsError:
            return False
        started = _dt.datetime.now().strftime("%Y-%m-%d %H:%M")
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(f"GPU in use by: {self.owner}, started {started}.\n"
                    "ComfyUI on 127.0.0.1:8188 is mine while this file exists. "
                    "Written by dastovia_production; queue behind me or ask; do not stop ComfyUI.\n")
        self.created = True
        return True

    def acquire(self, wait_sec: float = 0, poll_sec: float = 15) -> "GpuLock":
        deadline = time.monotonic() + max(0.0, wait_sec)
        while True:
            owner = self.held_by()
            if owner is None:
                if self._try_create():
                    return self
                continue  # someone else created it between the check and the create
            if owner == self.owner:
                return self  # re-entrant within this object
            inherited = os.environ.get(OWNER_ENV)
            if inherited and owner == inherited:
                self.inherited = True  # held by the runner that started us: use it, never release it
                return self
            stale = is_stale_owner(owner, self.name)
            if stale or time.monotonic() >= deadline:
                raise GpuBusy(owner, self.path, stale=stale)
            time.sleep(min(poll_sec, max(0.05, deadline - time.monotonic())))

    def release(self) -> None:
        if self.created and self.is_mine():
            try:
                self.path.unlink()
            except FileNotFoundError:
                pass
        self.created = False
        self.inherited = False

    def __enter__(self):
        return self.acquire()

    def __exit__(self, *exc):
        self.release()
        return False


def remove_stale(path: str | os.PathLike | None = None, name: str | None = None) -> tuple[bool, str]:
    """Remove a lock left by a crashed dastovia run (our name, our host, dead PID). Never anything else."""
    p = Path(path) if path else paths.gpu_lock_path()
    owner = read_owner(p)
    if owner is None:
        return False, f"{p} does not exist; the GPU is free"
    if not is_stale_owner(owner, name or my_name()):
        return False, f"{p} is held by {owner!r}, which is not a stale lock of ours; left untouched"
    p.unlink()
    return True, f"removed stale lock of {owner!r}"
