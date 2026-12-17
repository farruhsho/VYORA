"""metrics.py: automatic metrics of one benchmark take, from the lab's own QC scripts. Writes metrics.json.

    python -I production/benchmarks/2026-12-film/tools/metrics.py --scene dialogue --keyframe K.png --raw raw.mp4 \
        --clip A=lips_1080.mp4 [--clip C+LS=...] --out metrics.json [--dry-run] [--no-sync]

Per delivered clip, cut to the judged window (scenes.json common.judgedWindow):
- identity: tools-series/judge.py <canonical face> <clip> per character: SFace cosine mean / min / end, face% (same
  person above 0.36, RECIPE.md section 4), plus Farneback flow (% of frame height per second), camera-compensated
  flow, Laplacian sharpness. CPU (OpenCV DNN).
- keyframe identity: judge.py on the still alone.
- light: ffmpeg signalstats YAVG per frame -> first 10 %, last 10 %, drift, mean absolute frame-to-frame jump
  (a flicker proxy).
- dialogue: tools-series/syncnet_score.py (offset, confidence, distance; keep rule offset -1..+1 and confidence >= 5,
  RECIPE.md section 5) against the fixed line padded by voiceAt; for native-audio clips also against the clip's own
  audio, and tools-series/stt.py (Whisper tiny, CPU) for the words. SyncNet uses CUDA when torch sees a GPU: --no-sync
  skips it while the GPU belongs to someone else.
Lab scripts run with the lab's QC interpreter (repos/lipsync-env, which has cv2, mediapipe, torch).
"""
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from bench_common import LAB, bench_path, dump_json, lab_abs, load_json  # noqa: E402

QC_PY = os.environ.get("DASTOVIA_QC_PYTHON", LAB + "/repos/lipsync-env/.venv/Scripts/python.exe")
T = LAB + "/tools-series"
JUDGE_RE = re.compile(r"n=\s*(\d+)\s+flow=\s*([\d.na-]+)%/s\s+local=\s*([\d.na-]+)\s+face_sim mean=([-\d.na]+) "
                      r"min=([-\d.na]+) end=([-\d.na]+) face%=(\d+) sharp=([\d.na-]+)")
SYNC_RE = re.compile(r"offset\s+([+-]?\d+)\s+confidence\s+([-\d.]+)\s+distance\s+([-\d.]+)")


def num(x):
    try:
        v = float(x)
        return None if v != v else v
    except ValueError:
        return None


def run(cmd, dry, env=None):
    if dry:
        print("DRY", " ".join(cmd))
        return ""
    e = dict(os.environ, PYTHONUTF8="1", **(env or {}))
    r = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace", env=e)
    if r.returncode != 0:
        raise RuntimeError(f"{os.path.basename(cmd[1] if len(cmd) > 1 else cmd[0])} failed: {r.stderr[-400:]}")
    return r.stdout


def probe(path, dry):
    if dry:
        return {"durationSec": None, "width": None, "height": None, "hasAudio": None}
    r = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "stream=codec_type,width,height:format=duration",
                        "-of", "json", path], capture_output=True, text=True)
    j = json.loads(r.stdout or "{}")
    v = [s for s in j.get("streams", []) if s.get("codec_type") == "video"]
    return {"durationSec": num(j.get("format", {}).get("duration", "nan")),
            "width": v[0].get("width") if v else None, "height": v[0].get("height") if v else None,
            "hasAudio": any(s.get("codec_type") == "audio" for s in j.get("streams", []))}


def window(src, dst, sec, dry, keep_audio=False):
    """Cut the judged window mechanically from frame 0, 24 fps."""
    cmd = ["ffmpeg", "-v", "error", "-y", "-i", src, "-t", f"{sec:.3f}", "-vf", "fps=24", "-c:v", "libx264", "-crf", "12",
           "-preset", "veryfast", "-pix_fmt", "yuv420p"] + (["-c:a", "pcm_s16le"] if keep_audio else ["-an"]) + [dst]
    run(cmd, dry)


def judge(ref, clip, dry):
    out = run([QC_PY, T + "/judge.py", ref, clip], dry)
    m = JUDGE_RE.search(out or "")
    if not m:
        return None if dry else {"error": "judge.py output not parsed", "raw": out[-300:]}
    n, flow, local, mean, mn, end, facep, sharp = m.groups()
    return {"frames": int(n), "flowPctPerSec": num(flow), "localFlow": num(local), "faceSimMean": num(mean),
            "faceSimMin": num(mn), "faceSimEnd": num(end), "facePct": int(facep), "sharpness": num(sharp)}


def luma(clip, dry):
    if dry:
        run(["ffmpeg", "-v", "error", "-i", clip, "-vf", "signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=-",
             "-f", "null", "-"], dry)
        return None
    r = subprocess.run(["ffmpeg", "-v", "error", "-i", clip, "-vf",
                        "signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=-", "-f", "null", "-"],
                       capture_output=True, text=True)
    y = [float(x) for x in re.findall(r"YAVG=([\d.]+)", r.stdout)]
    if not y:
        return None
    k = max(1, len(y) // 10)
    first, last = sum(y[:k]) / k, sum(y[-k:]) / k
    jumps = [abs(b - a) for a, b in zip(y, y[1:])]
    return {"frames": len(y), "yFirst": round(first, 2), "yLast": round(last, 2), "yDrift": round(last - first, 2),
            "yJumpMean": round(sum(jumps) / len(jumps), 3) if jumps else None,
            "yJumpMax": round(max(jumps), 3) if jumps else None}


def syncnet(wav, clip, dry):
    out = run([QC_PY, T + "/syncnet_score.py", wav, clip], dry)
    m = SYNC_RE.search(out or "")
    if not m:
        return None
    o, c, d = m.groups()
    return {"offset": int(o), "confidence": float(c), "distance": float(d),
            "keep": abs(int(o)) <= 1 and float(c) >= 5.0}


def words(text):
    return re.findall(r"[0-9a-zа-яё]+", text.lower().replace("ё", "е"))


def word_recall(line, transcript):
    """Share of the line's words found in the transcript, in order (longest common subsequence / words of the line)."""
    a, b = words(line), words(transcript)
    if not a:
        return None
    dp = [[0] * (len(b) + 1) for _ in range(len(a) + 1)]
    for i in range(len(a)):
        for j in range(len(b)):
            dp[i + 1][j + 1] = dp[i][j] + 1 if a[i] == b[j] else max(dp[i][j + 1], dp[i + 1][j])
    return round(dp[-1][-1] / len(a), 3)


def main(argv):
    def arg(name, default=None, many=False):
        vals = [argv[i + 1] for i, x in enumerate(argv) if x == name]
        return vals if many else (vals[0] if vals else default)
    dry, no_sync = "--dry-run" in argv, "--no-sync" in argv
    scenes = load_json(bench_path("scenes.json"))
    sc = next(s for s in scenes["scenes"] if s["id"] == arg("--scene"))
    win = scenes["common"]["judgedWindow"]["durationSec"]
    out = arg("--out")
    clips = [c.split("=", 1) for c in arg("--clip", many=True)]
    tmp = tempfile.mkdtemp(prefix="bench_metrics_")
    res = {"scene": sc["id"], "pipeline": arg("--pipeline"), "take": arg("--take"), "window": win,
           "tools": {"judge": T + "/judge.py", "syncnet": T + "/syncnet_score.py", "stt": T + "/stt.py",
                     "interpreter": QC_PY}, "keyframe": {}, "clips": []}
    try:
        kdir = os.path.join(tmp, "key")
        os.makedirs(kdir)
        if arg("--keyframe") and (dry or os.path.exists(arg("--keyframe"))):
            if not dry:
                shutil.copy(arg("--keyframe"), os.path.join(kdir, "f_0000.png"))
            for c in sc["characters"]:
                j = judge(lab_abs(c["canonicalFace"]), kdir.replace("\\", "/"), dry)
                res["keyframe"][c["id"]] = j and {"faceSim": j.get("faceSimMean"), "facePct": j.get("facePct")}
        voice = None
        if sc["audio"].get("lipVisible") and sc["audio"].get("voiceWav"):
            voice = os.path.join(tmp, "voice_padded.wav").replace("\\", "/")
            run(["ffmpeg", "-v", "error", "-y", "-i", lab_abs(sc["audio"]["voiceWav"]), "-af",
                 "adelay=%d:all=1" % int(round(sc["audio"]["voiceAt"] * 1000)), voice], dry)
        for variant, path in clips:
            cut = os.path.join(tmp, f"{len(res['clips'])}.mkv").replace("\\", "/")
            info = probe(path, dry)
            window(path, cut, win, dry, keep_audio=bool(info.get("hasAudio")))
            entry = {"variant": variant, "file": path, "probe": info, "identity": {},
                     "light": luma(cut, dry), "sync": None, "nativeSync": None, "stt": None}
            for c in sc["characters"]:
                entry["identity"][c["id"]] = judge(lab_abs(c["canonicalFace"]), cut, dry)
            if voice and not no_sync:
                entry["sync"] = syncnet(voice, cut, dry)
                if info.get("hasAudio") and "+LS" not in variant and variant not in ("A", "B", "B-local"):
                    own = os.path.join(tmp, f"own{len(res['clips'])}.wav").replace("\\", "/")
                    run(["ffmpeg", "-v", "error", "-y", "-i", cut, "-vn", "-ac", "1", "-ar", "16000", own], dry)
                    entry["nativeSync"] = syncnet(own, cut, dry)
                    txt = run([QC_PY, T + "/stt.py", "ru", own], dry)
                    t = txt.split("|", 1)[1].strip() if "|" in (txt or "") else ""
                    entry["stt"] = {"transcript": t, "wordRecall": word_recall(sc["screenplay"]["lineRu"], t)}
            res["clips"].append(entry)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    if dry:
        print(json.dumps(res, ensure_ascii=False)[:400])
        return 0
    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    dump_json(out, res)
    print("wrote", out)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
