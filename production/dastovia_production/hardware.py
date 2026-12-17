"""Measure the machine before anything large is downloaded or loaded.

GPU and VRAM come from nvidia-smi, RAM from the OS, free disk per fixed drive
from shutil.disk_usage. Nothing here is guessed: a value that cannot be measured
is None with a note.
"""
from __future__ import annotations

import datetime as _dt
import os
import platform
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Callable

GB = 1024 ** 3
DEFAULT_KEEP_FREE_GB = 12.0


def gpu() -> dict:
    exe = shutil.which("nvidia-smi")
    if not exe:
        return {"available": False, "note": "nvidia-smi not found on PATH", "gpus": []}
    try:
        out = subprocess.run(
            [exe, "--query-gpu=name,memory.total,memory.used,memory.free,driver_version,utilization.gpu",
             "--format=csv,noheader,nounits"],
            capture_output=True, text=True, timeout=15)
    except (OSError, subprocess.TimeoutExpired) as e:
        return {"available": False, "note": f"nvidia-smi failed: {e}", "gpus": []}
    if out.returncode != 0:
        return {"available": False, "note": f"nvidia-smi exit {out.returncode}: {out.stderr.strip()[:200]}", "gpus": []}
    gpus = []
    for line in out.stdout.strip().splitlines():
        parts = [x.strip() for x in line.split(",")]
        if len(parts) < 5:
            continue

        def num(x):
            try:
                return round(float(x) / 1024, 2)
            except ValueError:
                return None
        gpus.append({
            "name": parts[0], "vramTotalGb": num(parts[1]), "vramUsedGb": num(parts[2]),
            "vramFreeGb": num(parts[3]), "driver": parts[4],
            "utilizationPct": int(parts[5]) if len(parts) > 5 and parts[5].isdigit() else None,
        })
    return {"available": bool(gpus), "gpus": gpus, "note": "nvidia-smi"}


def ram() -> dict:
    if sys.platform == "win32":
        import ctypes
        from ctypes import wintypes

        class MEMORYSTATUSEX(ctypes.Structure):
            _fields_ = [("dwLength", wintypes.DWORD), ("dwMemoryLoad", wintypes.DWORD),
                        ("ullTotalPhys", ctypes.c_ulonglong), ("ullAvailPhys", ctypes.c_ulonglong),
                        ("ullTotalPageFile", ctypes.c_ulonglong), ("ullAvailPageFile", ctypes.c_ulonglong),
                        ("ullTotalVirtual", ctypes.c_ulonglong), ("ullAvailVirtual", ctypes.c_ulonglong),
                        ("ullAvailExtendedVirtual", ctypes.c_ulonglong)]
        st = MEMORYSTATUSEX()
        st.dwLength = ctypes.sizeof(MEMORYSTATUSEX)
        if ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(st)):
            return {"totalGb": round(st.ullTotalPhys / GB, 2), "availableGb": round(st.ullAvailPhys / GB, 2),
                    "commitTotalGb": round(st.ullTotalPageFile / GB, 2),
                    "commitAvailableGb": round(st.ullAvailPageFile / GB, 2), "note": "GlobalMemoryStatusEx"}
        return {"totalGb": None, "availableGb": None, "note": "GlobalMemoryStatusEx failed"}
    try:
        info = {}
        with open("/proc/meminfo") as f:
            for line in f:
                k, v = line.split(":", 1)
                info[k] = int(v.strip().split()[0]) * 1024
        return {"totalGb": round(info["MemTotal"] / GB, 2),
                "availableGb": round(info.get("MemAvailable", info.get("MemFree", 0)) / GB, 2), "note": "/proc/meminfo"}
    except (OSError, KeyError, ValueError):
        return {"totalGb": None, "availableGb": None, "note": "RAM not measurable on this OS"}


def disks(usage: Callable = shutil.disk_usage) -> list[dict]:
    roots: list[str] = []
    if sys.platform == "win32":
        import ctypes
        k32 = ctypes.windll.kernel32
        mask = k32.GetLogicalDrives()
        for i in range(26):
            if mask & (1 << i):
                root = f"{chr(65 + i)}:\\"
                if k32.GetDriveTypeW(ctypes.c_wchar_p(root)) == 3:  # DRIVE_FIXED
                    roots.append(root)
    else:
        roots = ["/"]
    out = []
    for r in roots:
        try:
            u = usage(r)
            out.append({"drive": r, "totalGb": round(u.total / GB, 2), "freeGb": round(u.free / GB, 2)})
        except OSError as e:
            out.append({"drive": r, "totalGb": None, "freeGb": None, "note": str(e)})
    return out


def cpu() -> dict:
    name = None
    if sys.platform == "win32":
        try:
            import winreg
            with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, r"HARDWARE\DESCRIPTION\System\CentralProcessor\0") as k:
                name = winreg.QueryValueEx(k, "ProcessorNameString")[0].strip()
        except OSError:
            name = None
    return {"name": name or platform.processor() or None, "logicalCores": os.cpu_count()}


def free_gb(path: str | os.PathLike, usage: Callable = shutil.disk_usage) -> float:
    p = Path(path)
    while not p.exists() and p.parent != p:
        p = p.parent
    return usage(str(p)).free / GB


def can_download(size_gb: float, path: str | os.PathLike = "C:/", keep_free_gb: float = DEFAULT_KEEP_FREE_GB,
                 free: float | None = None, usage: Callable = shutil.disk_usage) -> dict:
    """Say no when the download would leave less than ``keep_free_gb`` on that drive."""
    if size_gb is None or size_gb < 0:
        return {"ok": False, "reason": "download size unknown; measure it first (HEAD request or model card)",
                "sizeGb": size_gb, "keepFreeGb": keep_free_gb}
    f = free if free is not None else free_gb(path, usage)
    after = f - size_gb
    ok = after >= keep_free_gb
    return {"ok": ok, "path": str(path), "freeGb": round(f, 2), "sizeGb": size_gb, "afterGb": round(after, 2),
            "keepFreeGb": keep_free_gb,
            "reason": ("fits" if ok else
                       f"would leave {after:.1f} GB on {path}, under the {keep_free_gb:g} GB that must stay free")}


def report() -> dict:
    return {
        "measuredAt": _dt.datetime.now(_dt.timezone.utc).isoformat(timespec="seconds"),
        "host": platform.node(), "os": platform.platform(), "python": sys.version.split()[0],
        "cpu": cpu(), "ram": ram(), "gpu": gpu(), "disks": disks(),
        "tools": {t: bool(shutil.which(t)) for t in ("ffmpeg", "ffprobe", "claude", "ollama", "llama-server", "nvidia-smi")},
    }
