"""ComfyUI client: queue an API-format workflow, poll /history, download outputs.

Base URL: COMFYUI_URL (default http://127.0.0.1:8188). Respects the lab's GPU
lock (always paths.gpu_lock_path(); a contract cannot point it elsewhere): if another
owner holds it, the provider waits up to params.lockWaitSec (default 0) and then
refuses with "unavailable"; it never steals the lock.

The lock is never released while our prompt may still run in ComfyUI: on any failure
after queueing (timeout, Ctrl+C, a download or history error) the prompt is deleted
from the queue or interrupted, and the lock is released only once ComfyUI confirms it
is gone. If that cannot be confirmed, the lock is kept and the run stops
(remote_pending). A resume first looks up the earlier prompt id in /history and
/queue and collects its outputs instead of queueing a duplicate.
"""
from __future__ import annotations

import copy
import json
import os
import shutil
import time
import urllib.parse
import uuid
from pathlib import Path

from .. import paths
from ..errors import BAD_REQUEST, PENDING, UNAVAILABLE, ProviderError
from ..providers.base import Provider
from ..providers.http import download, request_json
from .gpu_lock import GpuBusy, GpuLock


class ComfyUIClient:
    def __init__(self, base: str | None = None, timeout: float = 30):
        self.base = (base or os.environ.get("COMFYUI_URL") or "http://127.0.0.1:8188").rstrip("/")
        self.timeout = timeout
        self.client_id = uuid.uuid4().hex

    def queue(self, workflow: dict) -> str:
        _, data, _ = request_json("POST", self.base + "/prompt", body={"prompt": workflow, "client_id": self.client_id},
                                  timeout=self.timeout, provider="comfyui")
        if data.get("node_errors"):
            raise ProviderError(BAD_REQUEST, f"workflow rejected: {json.dumps(data['node_errors'])[:400]}",
                                provider="comfyui")
        pid = data.get("prompt_id")
        if not pid:
            raise ProviderError(UNAVAILABLE, f"no prompt_id in the answer: {data}", provider="comfyui")
        return pid

    def queue_ids(self) -> tuple[set, set]:
        _, data, _ = request_json("GET", self.base + "/queue", timeout=self.timeout, provider="comfyui")
        data = data or {}

        def ids(items):
            return {it[1] for it in items or [] if isinstance(it, (list, tuple)) and len(it) > 1}
        return ids(data.get("queue_running")), ids(data.get("queue_pending"))

    def history_item(self, prompt_id: str) -> dict | None:
        _, data, _ = request_json("GET", f"{self.base}/history/{prompt_id}", timeout=self.timeout, provider="comfyui")
        return (data or {}).get(prompt_id)

    def cancel(self, prompt_id: str, wait_sec: float = 60, poll_sec: float = 1.0) -> bool:
        """Delete a pending prompt or interrupt a running one; True once ComfyUI no longer has it."""
        deadline = time.monotonic() + wait_sec
        sent = False
        while True:
            try:
                running, pending = self.queue_ids()
            except ProviderError:
                return False  # cannot see ComfyUI: cannot confirm
            if prompt_id not in running and prompt_id not in pending:
                return True
            if not sent:
                try:
                    if prompt_id in pending:
                        request_json("POST", self.base + "/queue", body={"delete": [prompt_id]},
                                     timeout=self.timeout, provider="comfyui")
                    if prompt_id in running:
                        request_json("POST", self.base + "/interrupt", body={"prompt_id": prompt_id},
                                     timeout=self.timeout, provider="comfyui")
                except ProviderError:
                    return False
                sent = True
            if time.monotonic() >= deadline:
                return False
            time.sleep(poll_sec)

    def wait(self, prompt_id: str, poll_sec: float = 2.0, max_wait_sec: float = 7200) -> dict:
        t0 = time.monotonic()
        while True:
            _, data, _ = request_json("GET", f"{self.base}/history/{prompt_id}", timeout=self.timeout,
                                      provider="comfyui")
            item = (data or {}).get(prompt_id)
            if item:
                status = item.get("status") or {}
                if status.get("status_str") == "error":
                    msgs = [m for m in status.get("messages") or [] if m and m[0] == "execution_error"]
                    raise ProviderError(BAD_REQUEST, f"ComfyUI execution error: {str(msgs)[:400]}", provider="comfyui")
                if status.get("completed", True) or item.get("outputs"):
                    return item.get("outputs") or {}
            if time.monotonic() - t0 > max_wait_sec:
                raise ProviderError(UNAVAILABLE, f"ComfyUI prompt {prompt_id} unfinished after {max_wait_sec:.0f} s",
                                    provider="comfyui")
            time.sleep(poll_sec)

    def download_outputs(self, outputs: dict, dest_dir: str | os.PathLike) -> list[dict]:
        files = []
        for node_id in sorted(outputs, key=lambda x: (len(str(x)), str(x))):
            out = outputs[node_id] or {}
            for kind in ("images", "gifs", "videos", "audio"):
                for f in out.get(kind) or []:
                    if not isinstance(f, dict) or f.get("type") == "temp" or not f.get("filename"):
                        continue
                    q = urllib.parse.urlencode({"filename": f["filename"], "subfolder": f.get("subfolder", ""),
                                                "type": f.get("type", "output")})
                    files.append(download(f"{self.base}/view?{q}", Path(dest_dir) / f["filename"], provider="comfyui"))
        return files


def apply_substitutions(workflow: dict, subs: dict) -> dict:
    """``{"6.inputs.text": "..."}`` sets workflow["6"]["inputs"]["text"]."""
    wf = copy.deepcopy(workflow)
    for path, value in (subs or {}).items():
        node, *rest = path.split(".")
        if node not in wf:
            raise ProviderError(BAD_REQUEST, f"workflow has no node {node!r}", provider="comfyui")
        cur = wf[node]
        for part in rest[:-1]:
            cur = cur.setdefault(part, {})
        cur[rest[-1]] = value
    return wf


def models_dir() -> Path:
    return Path(os.environ.get("COMFYUI_MODELS_DIR") or (paths.lab_root() / "comfyui" / "models"))


class ComfyUIProvider(Provider):
    name = "comfyui"

    def configured(self, entry):
        """A pinned model whose weight files are not on disk is 'awaiting files', not a queue-time crash."""
        files = (((entry or {}).get("runtime") or {}).get("local") or {}).get("files") or []
        root = models_dir()
        if files and root.is_dir():
            names = [str(f.get("name") or "").split(" (")[0].strip() for f in files if isinstance(f, dict)]
            missing = [n for n in names if n and not (root / n).exists()]
            if missing:
                return False, UNAVAILABLE, (f"awaiting files: {', '.join(missing)} not under {root}; download them "
                                            "(the registry pins their sha256) with the founder's OK, after `dp.py hardware --check-download <GB>`")
        return True, None, None

    def call(self, entry, request):
        params = request.get("params") or {}
        wf_path = params.get("workflow")
        if not wf_path:
            how = f" The contract only describes it in prose (params.how: {params['how'][:160]!r})." \
                if params.get("how") else ""
            raise ProviderError(BAD_REQUEST, "the ComfyUI adapter needs params.workflow (an API-format workflow "
                                "JSON), or the task needs params.command / params.labScript to run its script." + how,
                                provider=self.name)
        wf_file = paths.resolve_lab_path(wf_path)
        try:
            workflow = json.loads(Path(wf_file).read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError) as e:
            raise ProviderError(BAD_REQUEST, f"cannot read workflow {wf_file}: {e}", provider=self.name)
        subs = dict(params.get("set") or {})
        if params.get("promptField") and request.get("prompt"):
            subs[params["promptField"]] = request["prompt"]
        workflow = apply_substitutions(workflow, subs)
        lock = GpuLock()
        try:
            lock.acquire(wait_sec=float(params.get("lockWaitSec") or 0), poll_sec=float(params.get("lockPollSec") or 15))
        except GpuBusy as e:
            raise ProviderError(UNAVAILABLE, str(e), provider=self.name)
        client = ComfyUIClient(params.get("comfyUrl"))
        pid = None
        keep_lock = False
        try:
            outputs = None
            resume = request.get("resumeRemoteTaskId")
            if resume:
                item = client.history_item(resume)
                if item and (item.get("status") or {}).get("status_str") != "error" and item.get("outputs"):
                    pid, outputs = resume, item["outputs"]  # finished earlier: collect, do not queue again
                else:
                    running, pending = client.queue_ids()
                    if resume in running or resume in pending:
                        pid = resume  # still in ComfyUI: wait for the same prompt
            if pid is None:
                pid = client.queue(workflow)
                cb = request.get("onRemoteTask")
                if cb:
                    cb(pid)
            if outputs is None:
                outputs = client.wait(pid, poll_sec=float(params.get("pollSec") or 2),
                                      max_wait_sec=float(params.get("maxWaitSec") or 7200))
            out_dir = Path(request.get("outputDir") or paths.lab_root() / "outputs")
            try:
                files = client.download_outputs(outputs, out_dir)
            except ProviderError as e:
                raise ProviderError(PENDING, f"prompt {pid} finished but its outputs could not be downloaded "
                                    f"({e.message}); resume collects them", provider=self.name, remote_task_id=pid)
        except BaseException as e:
            if pid is None or (isinstance(e, ProviderError) and e.error_class == PENDING):
                raise
            stopped = client.cancel(pid, wait_sec=float(params.get("cancelWaitSec") or 60))
            if not stopped:
                keep_lock = True
                err = ProviderError(PENDING, f"prompt {pid} may still run in ComfyUI and could not be cancelled "
                                    f"({type(e).__name__}: {e}); the GPU lock is kept. Check ComfyUI, then "
                                    "resume (it collects the prompt) or remove the lock with "
                                    "`python production/dp.py gpu-unlock --stale`", provider=self.name,
                                    remote_task_id=pid)
                err.keep_gpu_lock = True
                raise err from e
            if isinstance(e, ProviderError) and e.error_class == UNAVAILABLE:
                raise ProviderError(PENDING, f"prompt {pid} was cancelled after: {e.message}; resume queues it "
                                    "again", provider=self.name, remote_task_id=None) from e
            raise
        finally:
            if not keep_lock:
                lock.release()
        wanted = request.get("outputs") or []
        final = []
        for i, f in enumerate(files):
            if i < len(wanted) and Path(wanted[i]) != Path(f["path"]):
                Path(wanted[i]).parent.mkdir(parents=True, exist_ok=True)
                shutil.move(f["path"], wanted[i])
                f = dict(f, path=str(wanted[i]))
            final.append(f)
        return {"text": None, "files": final, "tokensIn": None, "tokensOut": None, "units": {},
                "remoteTaskId": pid}
