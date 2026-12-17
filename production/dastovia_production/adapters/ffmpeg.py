"""ffmpeg / ffprobe helpers: probe, concat, loudness measure and normalization (CPU only)."""
from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import tempfile
from fractions import Fraction
from pathlib import Path


class FFmpegError(Exception):
    pass


def ffmpeg_bin() -> str:
    exe = os.environ.get("DASTOVIA_FFMPEG") or shutil.which("ffmpeg")
    if not exe:
        raise FFmpegError("ffmpeg not found on PATH (set DASTOVIA_FFMPEG)")
    return exe


def ffprobe_bin() -> str:
    exe = os.environ.get("DASTOVIA_FFPROBE") or shutil.which("ffprobe")
    if not exe:
        raise FFmpegError("ffprobe not found on PATH (set DASTOVIA_FFPROBE)")
    return exe


def _run(cmd: list[str], timeout: float = 3600) -> subprocess.CompletedProcess:
    try:
        p = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=timeout)
    except subprocess.TimeoutExpired:
        raise FFmpegError(f"{Path(cmd[0]).name} timed out after {timeout} s")
    if p.returncode != 0:
        raise FFmpegError(f"{Path(cmd[0]).name} exit {p.returncode}: {p.stderr.strip()[-400:]}")
    return p


def probe(path: str | os.PathLike) -> dict:
    p = _run([ffprobe_bin(), "-v", "error", "-print_format", "json", "-show_format", "-show_streams", str(path)], 120)
    data = json.loads(p.stdout or "{}")
    fmt = data.get("format") or {}
    v = next((s for s in data.get("streams", []) if s.get("codec_type") == "video"), None)
    a = next((s for s in data.get("streams", []) if s.get("codec_type") == "audio"), None)
    fps = None
    if v and v.get("avg_frame_rate") not in (None, "0/0"):
        try:
            fps = round(float(Fraction(v["avg_frame_rate"])), 3)
        except (ValueError, ZeroDivisionError):
            fps = None
    dur = fmt.get("duration") or (v or {}).get("duration")
    return {"path": str(path), "durationSec": round(float(dur), 3) if dur else None,
            "width": int(v["width"]) if v and v.get("width") else None,
            "height": int(v["height"]) if v and v.get("height") else None,
            "fps": fps, "videoCodec": (v or {}).get("codec_name"), "hasAudio": a is not None,
            "audioCodec": (a or {}).get("codec_name"), "sizeBytes": int(fmt["size"]) if fmt.get("size") else None}


def concat(inputs: list[str | os.PathLike], out: str | os.PathLike, reencode: bool = False) -> dict:
    if not inputs:
        raise FFmpegError("concat needs at least one input")
    Path(out).parent.mkdir(parents=True, exist_ok=True)
    fd, lst = tempfile.mkstemp(suffix=".txt", prefix="dp_concat_")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            for i in inputs:
                f.write("file '" + str(Path(i).resolve()).replace("\\", "/").replace("'", "'\\''") + "'\n")
        cmd = [ffmpeg_bin(), "-hide_banner", "-y", "-f", "concat", "-safe", "0", "-i", lst]
        cmd += (["-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac"] if reencode else ["-c", "copy"])
        _run(cmd + [str(out)])
    finally:
        os.unlink(lst)
    return probe(out)


def loudness(path: str | os.PathLike) -> dict:
    p = _run([ffmpeg_bin(), "-hide_banner", "-nostats", "-i", str(path), "-af", "loudnorm=print_format=json",
              "-f", "null", "-"], 1800)
    m = re.findall(r"\{[^{}]*\"input_i\"[^{}]*\}", p.stderr, re.S)
    if not m:
        raise FFmpegError("loudnorm printed no measurement (does the file have audio?)")
    d = json.loads(m[-1])
    return {"integratedLufs": float(d["input_i"]), "truePeakDb": float(d["input_tp"]),
            "lraLu": float(d["input_lra"]), "thresholdLufs": float(d["input_thresh"]),
            "targetOffset": float(d["target_offset"])}


def normalize_loudness(path: str | os.PathLike, out: str | os.PathLike, target_lufs: float = -14.0,
                       true_peak: float = -1.0, lra: float = 11.0) -> dict:
    m = loudness(path)
    af = (f"loudnorm=I={target_lufs}:TP={true_peak}:LRA={lra}:measured_I={m['integratedLufs']}:"
          f"measured_TP={m['truePeakDb']}:measured_LRA={m['lraLu']}:measured_thresh={m['thresholdLufs']}:"
          f"offset={m['targetOffset']}:linear=true")
    Path(out).parent.mkdir(parents=True, exist_ok=True)
    has_video = probe(path).get("width") is not None
    cmd = [ffmpeg_bin(), "-hide_banner", "-y", "-i", str(path), "-af", af, "-ar", "48000"]
    cmd += (["-c:v", "copy", "-c:a", "aac", "-b:a", "192k"] if has_video else [])
    _run(cmd + [str(out)])
    return {"before": m, "after": loudness(out)}


def run_op(op: str, params: dict, outputs: list[str]) -> dict:
    """Entry used by the runner for kind edit/mix/render/qc tasks with params.adapter == "ffmpeg"."""
    from .. import paths
    res = lambda p: str(paths.resolve_lab_path(p))  # noqa: E731
    if op == "concat":
        return concat([res(i) for i in params["inputs"]], outputs[0], bool(params.get("reencode")))
    if op == "loudnorm":
        return normalize_loudness(res(params["input"]), outputs[0], float(params.get("targetLufs", -14)),
                                  float(params.get("truePeak", -1)), float(params.get("lra", 11)))
    if op in ("probe", "loudness"):
        r = probe(res(params["input"])) if op == "probe" else loudness(res(params["input"]))
        Path(outputs[0]).parent.mkdir(parents=True, exist_ok=True)
        Path(outputs[0]).write_text(json.dumps(r, indent=2), encoding="utf-8")
        return r
    raise FFmpegError(f"unknown ffmpeg op {op!r} (concat, loudnorm, probe, loudness)")
