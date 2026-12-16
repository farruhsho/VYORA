# DASTOVIA video-tools lab helpers

The lab itself lives **outside** the repo, at `C:/project/vyora-lab/` (clones, venvs, model weights and renders are too large for git). These helpers recreate it:

```powershell
python -m pip install --user uv
mkdir C:\project\vyora-lab\tools
copy tools\video-lab\*.py C:\project\vyora-lab\tools\
cd C:\project\vyora-lab\tools
python -m uv venv .venv
python -m uv pip install --python .venv\Scripts\python.exe psutil
python -I make_testkit.py C:\project\vyora-lab\testkit
```

- `make_testkit.py`: builds the standard synthetic test kit: 5 photos, 3 clips (vertical / landscape / 25 fps silent), script, music, a SAPI voice-over and subtitles. There are no third-party rights.
- `measure.py <metrics.json> -- <cmd...>`: wall time, peak RAM (process tree) and peak VRAM (nvidia-smi).
- `probe.py <video.mp4> [report.json]`: streams, resolution, fps, duration, black segments, silence, loudness, and 3 extracted frames.

The workflow that verifies the founder-named repos and their alternatives is `.claude/workflows/vyora-video-lab.js`. Its results go to `docs/video/`.
