"""Run the existing lab scripts in C:/project/vyora-lab/tools-series with arguments.

Python scripts run with the lab's ComfyUI venv (DASTOVIA_LAB_PYTHON overrides),
shell scripts with bash. stdout and stderr go to a log file, redacted line by line.
Only file names that exist in tools-series are accepted (no paths, no traversal).
GPU scripts must be run by a task with "gpu": true so the runner takes the GPU lock,
except SELF_LOCKING_SCRIPTS, which take it themselves ("gpu": false).
"""
from __future__ import annotations

import os
import shutil
import subprocess
import sys
import time
from collections import deque
from pathlib import Path

from .. import paths
from ..secrets import SECRET_NAME_RE, redact_text

GPU_SCRIPTS = {"wan14b_batch.py", "wan_batch.py", "wan_fast.py", "recipe_stills.py", "tts_ru.py", "stt.py",
               "lipsync_ls15.py", "lipsync_muse15.py", "seedvr2.py", "judge.py", "syncnet_score.py", "talk.sh",
               "lips.sh", "retime.py", "up_esr.py"}
# These take GPU_LOCK.txt themselves and do not know DASTOVIA_GPU_LOCK_OWNER: under a runner that already
# holds the lock they would wait up to 12 hours for their own runner.
SELF_LOCKING_SCRIPTS = {"shoot14b.py", "decode14b.py", "locked.py"}


class LabScriptError(Exception):
    def __init__(self, message: str, returncode: int | None = None, log: str | None = None, tail: str = ""):
        self.returncode = returncode
        self.log = log
        self.tail = tail
        super().__init__(message)


def tools_dir() -> Path:
    return Path(os.environ.get("DASTOVIA_LAB_TOOLS") or (paths.lab_root() / "tools-series"))


def lab_python() -> str:
    env = os.environ.get("DASTOVIA_LAB_PYTHON")
    if env:
        return env
    venv = paths.lab_root() / "comfyui" / ".venv" / ("Scripts/python.exe" if sys.platform == "win32" else "bin/python")
    return str(venv) if venv.exists() else sys.executable


def resolve_script(name: str) -> Path:
    if not name or name != os.path.basename(name) or name.startswith("."):
        raise LabScriptError(f"script must be a bare file name in tools-series, got {name!r}")
    p = tools_dir() / name
    if not p.is_file() or p.suffix not in (".py", ".sh"):
        raise LabScriptError(f"no such lab script: {p}")
    return p


def _bash() -> str:
    bash = os.environ.get("DASTOVIA_BASH") or shutil.which("bash")
    if not bash:
        raise LabScriptError("bash not found (set DASTOVIA_BASH)")
    return bash


def run_script(name: str, args: list[str], log_path: str | os.PathLike, timeout: float | None = None,
               cwd: str | os.PathLike | None = None, env_extra: dict | None = None) -> dict:
    script = resolve_script(name)
    cmd = [lab_python() if script.suffix == ".py" else _bash(), str(script)] + [str(a) for a in args]
    return run_command(cmd, log_path, timeout=timeout, cwd=cwd or tools_dir(), env_extra=env_extra)


def normalize_command(cmd: list) -> list[str]:
    """A tasks file may say "python" (this interpreter) or "bash" (Git Bash on Windows)."""
    out = [str(x) for x in cmd]
    if out and out[0] in ("python", "python3", "py"):
        out[0] = sys.executable
    elif out and out[0] == "bash":
        out[0] = _bash()
    return out


def run_lab_script_spec(spec: dict, log_path, timeout=None, env_extra=None) -> dict:
    """params.labScript = {"python": path (default: the lab venv), "script": path, "args": [...]}."""
    script = str(spec["script"])
    if script.endswith(".sh"):
        cmd = [_bash(), script]
    else:
        cmd = [str(spec.get("python") or lab_python()), script]
    cmd += [str(a) for a in spec.get("args") or []]
    return run_command(cmd, log_path, timeout=timeout, cwd=spec.get("cwd") or paths.REPO_ROOT, env_extra=env_extra)


def run_command(cmd: list[str], log_path: str | os.PathLike, timeout: float | None = None,
                cwd: str | os.PathLike | None = None, env_extra: dict | None = None) -> dict:
    if not cmd:
        raise LabScriptError("empty command")
    scripts = [Path(str(x)).name for x in cmd[1:] if str(x).endswith((".py", ".sh"))]
    name = scripts[0] if scripts else Path(str(cmd[0])).name
    log_path = Path(log_path)
    log_path.parent.mkdir(parents=True, exist_ok=True)
    # Commands never receive provider keys: priced calls must go through the router and its budget gate.
    # They also must not read the key file through this package (DASTOVIA_ENV_FILE points nowhere).
    # Tasks files are trusted input: a command can still read files on disk; review commands in contracts.
    env = {k: v for k, v in os.environ.items() if not SECRET_NAME_RE.search(k)}
    env.update({k: str(v) for k, v in (env_extra or {}).items() if not SECRET_NAME_RE.search(k)})
    env["DASTOVIA_ENV_FILE"] = os.devnull
    env.setdefault("PYTHONIOENCODING", "utf-8")
    tail: deque[str] = deque(maxlen=30)
    t0 = time.monotonic()
    with open(log_path, "a", encoding="utf-8") as log:
        log.write(f"$ {redact_text(' '.join(cmd))}\n")
        log.flush()
        try:
            proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
                                    encoding="utf-8", errors="replace", cwd=str(cwd or paths.REPO_ROOT), env=env)
        except OSError as e:
            raise LabScriptError(f"cannot start {name}: {e}", log=str(log_path))
        with proc:
            assert proc.stdout is not None
            for line in proc.stdout:
                line = redact_text(line.rstrip("\n"))
                log.write(line + "\n")
                log.flush()
                tail.append(line)
                if timeout and time.monotonic() - t0 > timeout:
                    proc.kill()
                    raise LabScriptError(f"{name} exceeded {timeout} s", log=str(log_path), tail="\n".join(tail))
            rc = proc.wait()
        secs = round(time.monotonic() - t0, 2)
        log.write(f"# exit {rc} after {secs} s\n")
    if rc != 0:
        raise LabScriptError(f"{name} exited with {rc}", returncode=rc, log=str(log_path), tail="\n".join(tail))
    return {"returncode": rc, "seconds": secs, "log": str(log_path), "tail": "\n".join(tail)}
