"""Run a command and record wall time, peak RAM (process tree RSS) and peak GPU VRAM (nvidia-smi).
Usage: measure.py <metrics.json> -- <command> [args...]
Exit code mirrors the command's. Output of the command streams through.
"""
import json, subprocess, sys, threading, time
import psutil

def main():
    sep = sys.argv.index("--")
    out, cmd = sys.argv[1], sys.argv[sep + 1:]
    peak = {"rss": 0, "vram": 0}
    def gpu_used():
        try:
            r = subprocess.run(["nvidia-smi", "--query-gpu=memory.used", "--format=csv,noheader,nounits"],
                               capture_output=True, text=True, timeout=5)
            return int(r.stdout.strip().splitlines()[0])
        except Exception:
            return 0
    base_vram = gpu_used()
    t0 = time.time()
    proc = subprocess.Popen(cmd, shell=False)
    stop = False
    def sample():
        while not stop:
            try:
                p = psutil.Process(proc.pid)
                rss = p.memory_info().rss + sum(c.memory_info().rss for c in p.children(recursive=True))
                peak["rss"] = max(peak["rss"], rss)
            except psutil.Error:
                pass
            peak["vram"] = max(peak["vram"], gpu_used())
            time.sleep(0.5)
    th = threading.Thread(target=sample, daemon=True); th.start()
    code = proc.wait(); stop = True; th.join(timeout=2)
    m = {"command": cmd, "exit_code": code, "wall_seconds": round(time.time() - t0, 2),
         "peak_ram_mb": round(peak["rss"] / 2**20, 1),
         "peak_vram_mb_total_gpu": peak["vram"], "vram_mb_before": base_vram,
         "peak_vram_mb_delta": max(0, peak["vram"] - base_vram)}
    with open(out, "w", encoding="utf-8") as f:
        json.dump(m, f, indent=2)
    print(json.dumps(m))
    sys.exit(code)

if __name__ == "__main__":
    main()
