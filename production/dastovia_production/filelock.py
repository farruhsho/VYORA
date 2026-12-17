"""Inter-process locks made of O_EXCL files, with stale-lock detection by PID.

Used for: journal appends, the spend ledger (check grant + reserve), and one runner
per tasks file. A lock file holds {"pid", "host", "id", "purpose", "ts"}. A lock whose
process is gone (same host, PID not alive) is stale and is broken; a lock on another
host, or whose PID is alive, is never touched.
"""
from __future__ import annotations

import datetime as _dt
import json
import os
import socket
import time
import uuid
from pathlib import Path

HOST = socket.gethostname()


def pid_alive(pid: int) -> bool:
    """True if a process with this PID exists on this machine (standard library only)."""
    try:
        pid = int(pid)
    except (TypeError, ValueError):
        return False
    if pid <= 0:
        return False
    if pid == os.getpid():
        return True
    if os.name == "nt":
        import ctypes
        from ctypes import wintypes
        k32 = ctypes.WinDLL("kernel32", use_last_error=True)
        k32.OpenProcess.restype = wintypes.HANDLE
        k32.OpenProcess.argtypes = (wintypes.DWORD, wintypes.BOOL, wintypes.DWORD)
        k32.GetExitCodeProcess.argtypes = (wintypes.HANDLE, ctypes.POINTER(wintypes.DWORD))
        k32.CloseHandle.argtypes = (wintypes.HANDLE,)
        h = k32.OpenProcess(0x1000, False, pid)  # PROCESS_QUERY_LIMITED_INFORMATION
        if not h:
            return ctypes.get_last_error() == 5  # access denied: it exists
        try:
            code = wintypes.DWORD()
            if not k32.GetExitCodeProcess(h, ctypes.byref(code)):
                return True
            return code.value == 259  # STILL_ACTIVE
        finally:
            k32.CloseHandle(h)
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        return True
    return True


class LockBusy(Exception):
    def __init__(self, path: Path, holder: dict | None):
        self.path = path
        self.holder = holder or {}
        h = self.holder
        super().__init__(f"{path} is held by pid {h.get('pid')} on {h.get('host')} "
                         f"({h.get('purpose') or 'no purpose given'}, since {h.get('ts')})")


def read_holder(path: Path) -> dict | None:
    try:
        text = Path(path).read_text(encoding="utf-8", errors="replace")
    except FileNotFoundError:
        return None
    except OSError:
        return {}
    try:
        v = json.loads(text)
        return v if isinstance(v, dict) else {}
    except json.JSONDecodeError:
        return {}


class FileLock:
    def __init__(self, path: str | os.PathLike, purpose: str = ""):
        self.path = Path(path)
        self.purpose = purpose
        self.id = uuid.uuid4().hex
        self.held = False

    def _is_stale(self, holder: dict | None) -> bool:
        if holder is None:
            return False
        if not holder:  # empty or unreadable: a crash between create and write, or a foreign file
            try:
                return time.time() - self.path.stat().st_mtime > 60
            except FileNotFoundError:
                return False
        return holder.get("host") == HOST and not pid_alive(holder.get("pid"))

    def _break_stale(self, holder: dict) -> None:
        aside = self.path.with_name(self.path.name + f".stale-{uuid.uuid4().hex[:8]}")
        try:
            os.rename(self.path, aside)
        except OSError:
            return
        moved = read_holder(aside) or {}
        if holder and moved.get("id") != holder.get("id"):
            # someone replaced the stale lock between our read and the rename: give it back
            try:
                os.rename(aside, self.path)
            except OSError:
                pass
            return
        try:
            aside.unlink()
        except OSError:
            pass

    def acquire(self, timeout: float = 30.0, poll: float = 0.02) -> "FileLock":
        if self.held:
            return self
        self.path.parent.mkdir(parents=True, exist_ok=True)
        deadline = time.monotonic() + max(0.0, timeout)
        rec = {"pid": os.getpid(), "host": HOST, "id": self.id, "purpose": self.purpose,
               "ts": _dt.datetime.now(_dt.timezone.utc).isoformat(timespec="seconds")}
        while True:
            try:
                fd = os.open(self.path, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
            except FileExistsError:
                holder = read_holder(self.path)
                if self._is_stale(holder):
                    self._break_stale(holder or {})
                    continue
                if time.monotonic() >= deadline:
                    raise LockBusy(self.path, holder)
                time.sleep(poll)
                continue
            with os.fdopen(fd, "w", encoding="utf-8") as f:
                f.write(json.dumps(rec))
            self.held = True
            return self

    def release(self) -> None:
        if not self.held:
            return
        self.held = False
        holder = read_holder(self.path)
        if holder and holder.get("id") == self.id:
            try:
                self.path.unlink()
            except FileNotFoundError:
                pass

    def __enter__(self):
        return self.acquire()

    def __exit__(self, *exc):
        self.release()
        return False
