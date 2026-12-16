"""Validate a rendered video. Usage: probe.py <video.mp4> [report.json]
Checks: opens, video+audio streams, resolution, fps, duration, black segments, silence, integrated loudness,
and extracts 3 frames (10%, 50%, 90%) as PNGs next to the report for visual/watermark inspection.
"""
import json, re, subprocess, sys
from pathlib import Path

def run(args):
    return subprocess.run(args, capture_output=True, text=True)

def main():
    src = Path(sys.argv[1]); rep = Path(sys.argv[2]) if len(sys.argv) > 2 else src.with_suffix(".probe.json")
    r = run(["ffprobe", "-v", "error", "-show_streams", "-show_format", "-of", "json", str(src)])
    out = {"file": str(src), "opens": r.returncode == 0}
    if r.returncode != 0:
        out["error"] = r.stderr.strip()[:2000]; rep.write_text(json.dumps(out, indent=2)); print(json.dumps(out)); sys.exit(1)
    info = json.loads(r.stdout)
    v = [s for s in info["streams"] if s["codec_type"] == "video"]
    a = [s for s in info["streams"] if s["codec_type"] == "audio"]
    dur = float(info["format"].get("duration", 0))
    out.update({"size_mb": round(int(info["format"]["size"]) / 2**20, 2), "duration_s": round(dur, 2),
                "video": [{"codec": s["codec_name"], "width": s.get("width"), "height": s.get("height"),
                           "fps": s.get("avg_frame_rate"), "pix_fmt": s.get("pix_fmt"), "frames": s.get("nb_frames")} for s in v],
                "audio": [{"codec": s["codec_name"], "channels": s.get("channels"), "sample_rate": s.get("sample_rate")} for s in a]})
    bd = run(["ffmpeg", "-hide_banner", "-i", str(src), "-vf", "blackdetect=d=0.5:pix_th=0.10", "-an", "-f", "null", "-"]).stderr
    out["black_segments"] = re.findall(r"black_start:([\d.]+) black_end:([\d.]+)", bd)
    if a:
        sd = run(["ffmpeg", "-hide_banner", "-i", str(src), "-af", "silencedetect=n=-45dB:d=1.5", "-vn", "-f", "null", "-"]).stderr
        out["silence_segments"] = re.findall(r"silence_start: ([\d.]+)", sd)
        lu = run(["ffmpeg", "-hide_banner", "-i", str(src), "-af", "ebur128=peak=true", "-vn", "-f", "null", "-"]).stderr
        m = re.search(r"Integrated loudness:\s+I:\s+([-\d.]+) LUFS", lu); pk = re.search(r"True peak:\s+Peak:\s+([-\d.]+) dBFS", lu)
        out["integrated_lufs"] = float(m.group(1)) if m else None
        out["true_peak_dbfs"] = float(pk.group(1)) if pk else None
    frames = []
    for pct in (0.1, 0.5, 0.9):
        png = rep.parent / f"{src.stem}_frame_{int(pct*100)}.png"
        run(["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-ss", str(dur * pct), "-i", str(src), "-frames:v", "1", str(png)])
        if png.exists(): frames.append(str(png))
    out["frames"] = frames
    out["meets_1080x1920"] = bool(v) and v[0].get("width") == 1080 and v[0].get("height") == 1920
    out["meets_30_45s"] = 30 <= dur <= 45
    out["has_audio"] = bool(a)
    rep.write_text(json.dumps(out, indent=2)); print(json.dumps(out))

if __name__ == "__main__":
    main()
