"""Qwen Cloud / Alibaba Cloud Model Studio (DashScope).

One key (DASHSCOPE_API_KEY) and one regional host cover:
- chat (Qwen4-Max and other Qwen text models): OpenAI-compatible
  POST {compat}/chat/completions;
- video (Wan 3.0, HappyWan, HappyHorse): async
  POST {base}/api/v1/services/aigc/video-generation/video-synthesis with
  header X-DashScope-Async: enable, then poll GET {base}/api/v1/tasks/{id}
  (about every 15 s; the result API allows 20 QPS), then download
  output.video_url (valid 24 h);
- image (Qwen-Image-3.0 and -Pro): sync
  POST {base}/api/v1/services/aigc/multimodal-generation/generation, image URL at
  output.choices[0].message.content[i].image (valid 24 h).

Endpoints as read on 2026-12-17 from
https://www.alibabacloud.com/help/en/model-studio/wan3-video-generation-api-reference ,
https://www.alibabacloud.com/help/en/model-studio/qwen-image-generation-and-editing-api-reference ,
https://www.alibabacloud.com/help/en/model-studio/error-code .
The key, the model and the endpoint must be in the same region.

Configuration (environment or .env.production.local):
  DASHSCOPE_API_KEY            required
  DASHSCOPE_BASE_URL           e.g. https://{WorkspaceId}.ap-southeast-1.maas.aliyuncs.com
     or DASHSCOPE_WORKSPACE_ID + DASHSCOPE_REGION (ap-southeast-1, us-east-1, eu-central-1,
        ap-northeast-1, cn-hongkong, cn-beijing)
  DASHSCOPE_COMPAT_BASE_URL    optional; default {base}/compatible-mode/v1
  DASHSCOPE_POLL_SECONDS       default 15
  DASHSCOPE_MAX_WAIT_SECONDS   default 1800
The registry's runtime.endpoint is documentation (a full URL with a {WorkspaceId}
placeholder) and is never used as a base URL.

Once a video task id exists, a poll timeout, a network error while polling and a
failed download raise remote_pending carrying the task id: the router stops, keeps
the spend reservation open, and a resume polls (or downloads) the same task.
"""
from __future__ import annotations

import time
from pathlib import Path

from ..errors import (AUTH, BAD_REQUEST, PENDING, REFUSAL, UNAVAILABLE, ProviderError,
                      classify_dashscope_code)
from ..normalize import chat_body_extras, image_parameters, video_media, video_parameters
from ..secrets import get_secret, get_setting
from .base import Provider, data_url, output_path
from .http import download, request_json
from .openai_compat import chat_completion

VIDEO_PATH = "/api/v1/services/aigc/video-generation/video-synthesis"
IMAGE_PATH = "/api/v1/services/aigc/multimodal-generation/generation"
TASK_PATH = "/api/v1/tasks/"
MEDIA_TYPES = ("first_frame", "last_frame", "reference_image", "reference_video", "reference_audio", "file", "link")


def _tier_from_resolution(res) -> str | None:
    if not res:
        return None
    return str(res).lower()


class QwenCloudProvider(Provider):
    name = "qwen_cloud"

    def __init__(self, timeout: float = 300):
        self.timeout = timeout

    # -- configuration -------------------------------------------------------------------------
    def base(self, entry) -> str | None:
        b = get_setting("DASHSCOPE_BASE_URL")
        if not b:
            ws, region = get_setting("DASHSCOPE_WORKSPACE_ID"), get_setting("DASHSCOPE_REGION")
            if ws and region:
                b = f"https://{ws}.{region}.maas.aliyuncs.com"
        if not b or "{" in b or "}" in b:
            return None
        return b.rstrip("/")

    def compat_base(self, entry) -> str | None:
        c = get_setting("DASHSCOPE_COMPAT_BASE_URL")
        if c and "{" not in c and "}" not in c:
            return c.rstrip("/")
        b = self.base(entry)
        return (b + "/compatible-mode/v1") if b else None

    def configured(self, entry):
        if not get_secret("DASHSCOPE_API_KEY"):
            return False, AUTH, "awaiting configuration: DASHSCOPE_API_KEY is not set"
        task_kinds = set(entry.get("tasks") or [])
        needs_base = any(t.startswith(("video.", "image.")) for t in task_kinds)
        if needs_base and not self.base(entry):
            return False, AUTH, ("awaiting configuration: set DASHSCOPE_BASE_URL (or DASHSCOPE_WORKSPACE_ID and "
                                 "DASHSCOPE_REGION) for the region of the key; a URL with a {placeholder} is refused")
        if not needs_base and not self.compat_base(entry):
            return False, AUTH, ("awaiting configuration: set DASHSCOPE_BASE_URL (or DASHSCOPE_WORKSPACE_ID and "
                                 "DASHSCOPE_REGION, or DASHSCOPE_COMPAT_BASE_URL); a URL with a {placeholder} is refused")
        return True, None, None

    def _headers(self, async_task=False) -> dict:
        key = get_secret("DASHSCOPE_API_KEY")
        if not key:
            raise ProviderError(AUTH, "awaiting configuration: DASHSCOPE_API_KEY is not set", provider=self.name)
        h = {"Authorization": f"Bearer {key}", "Content-Type": "application/json"}
        if async_task:
            h["X-DashScope-Async"] = "enable"
        return h

    # -- dispatch ------------------------------------------------------------------------------
    def call(self, entry, request):
        task = request.get("task") or ""
        if task.startswith("text.") or task == "vision.review":
            return self.chat(entry, request)
        if task.startswith("video."):
            return self.video(entry, request)
        if task.startswith("image."):
            return self.image(entry, request)
        raise ProviderError(BAD_REQUEST, f"qwen_cloud adapter has no route for task {task}", provider=self.name)

    # -- chat ----------------------------------------------------------------------------------
    def chat(self, entry, request):
        url = self.compat_base(entry)
        if not url:
            raise ProviderError(AUTH, "awaiting configuration: no DashScope base URL", provider=self.name)
        return chat_completion(url + "/chat/completions", self._headers(), entry["providerModelId"], request,
                               self.timeout, self.name, extra=chat_body_extras(request.get("params") or {}))

    # -- video ---------------------------------------------------------------------------------
    def _media(self, params) -> list[dict]:
        media = []
        raw = params.get("media") or []
        if isinstance(raw, dict):
            raw = video_media(params)
        for m in raw:
            if not isinstance(m, dict) or m.get("type") not in MEDIA_TYPES or not m.get("url"):
                raise ProviderError(BAD_REQUEST, f"media item needs type in {MEDIA_TYPES} and url: {m}",
                                    provider=self.name)
            if not str(m["url"]).startswith(("http://", "https://", "oss://")):
                raise ProviderError(BAD_REQUEST, "DashScope video media must be a public http(s) or oss:// URL; "
                                    "uploading local files is not implemented in this adapter", provider=self.name)
            media.append({"type": m["type"], "url": m["url"]})
        return media

    def video(self, entry, request):
        base = self.base(entry)
        if not base:
            raise ProviderError(AUTH, "awaiting configuration: no DashScope base URL", provider=self.name)
        params = request.get("params") or {}
        parameters = video_parameters(params)  # the same normalisation the budget estimate prices
        task_id = request.get("resumeRemoteTaskId")
        if task_id:
            try:
                status = self._poll_once(base, task_id)
            except ProviderError as e:
                raise ProviderError(PENDING, f"cannot poll remote task {task_id} yet: {e.message}",
                                    provider=self.name, remote_task_id=task_id)
            if (status.get("output") or {}).get("task_status") in ("UNKNOWN", None):
                # expired or never existed: it is lost; stop (a new submission needs a new reservation)
                raise ProviderError(PENDING, f"remote task {task_id} is unknown or expired (24 h); the next resume "
                                    "submits a new task", provider=self.name, remote_task_id=None)
        if not task_id:
            inp = {}
            if request.get("prompt"):
                inp["prompt"] = request["prompt"]
            media = self._media(params)
            if media:
                inp["media"] = media
            if not inp:
                raise ProviderError(BAD_REQUEST, "video task needs a prompt or media", provider=self.name)
            body = {"model": entry["providerModelId"], "input": inp, "parameters": parameters}
            _, data, _ = request_json("POST", base + VIDEO_PATH, headers=self._headers(async_task=True), body=body,
                                      timeout=self.timeout, provider=self.name)
            out = (data or {}).get("output") or {}
            task_id = out.get("task_id")
            if not task_id:
                raise ProviderError(classify_dashscope_code(data.get("code"), data.get("message")),
                                    f"no task_id in the answer: {data}", provider=self.name)
            cb = request.get("onRemoteTask")
            if cb:
                cb(task_id)
        result = self._wait(base, task_id)
        out = result.get("output") or {}
        url = out.get("video_url")
        if not url:
            raise ProviderError(UNAVAILABLE, "task SUCCEEDED without video_url", provider=self.name,
                                remote_task_id=task_id)
        dest = output_path(request, 0, f"{task_id}.mp4")
        try:
            f = download(url, dest, provider=self.name)
        except ProviderError as e:
            raise ProviderError(PENDING, f"task {task_id} succeeded but the download failed ({e.message}); "
                                "resume downloads it again (the URL lives 24 h)", provider=self.name,
                                remote_task_id=task_id)
        usage = result.get("usage") or {}
        secs = usage.get("output_video_duration") or usage.get("duration")
        return {"text": None, "files": [f], "tokensIn": None, "tokensOut": None,
                "units": {"second": float(secs) if secs is not None else None,
                          "inputVideoSeconds": usage.get("input_video_duration")},
                "tier": _tier_from_resolution(parameters.get("resolution")),
                "servedModel": usage.get("served_model"), "remoteTaskId": task_id}

    def _poll_once(self, base, task_id) -> dict:
        _, data, _ = request_json("GET", base + TASK_PATH + task_id,
                                  headers={k: v for k, v in self._headers().items() if k != "Content-Type"},
                                  timeout=60, provider=self.name)
        return data or {}

    def _wait(self, base, task_id) -> dict:
        poll = float(get_setting("DASHSCOPE_POLL_SECONDS", "15"))
        max_wait = float(get_setting("DASHSCOPE_MAX_WAIT_SECONDS", "1800"))
        t0 = time.monotonic()
        while True:
            try:
                data = self._poll_once(base, task_id)
            except ProviderError as e:
                raise ProviderError(PENDING, f"polling task {task_id} failed ({e.message}); resume polls it again",
                                    provider=self.name, remote_task_id=task_id)
            out = data.get("output") or {}
            st = out.get("task_status")
            if st == "SUCCEEDED":
                return data
            if st in ("FAILED", "CANCELED"):
                cls = classify_dashscope_code(out.get("code"), out.get("message"))
                raise ProviderError(cls, f"task {task_id} {st}: {out.get('code')} {out.get('message')}",
                                    provider=self.name, remote_task_id=task_id)
            if st == "UNKNOWN":
                raise ProviderError(PENDING, f"task {task_id} is UNKNOWN (expired after 24 h or never existed); "
                                    "the next resume submits a new task", provider=self.name, remote_task_id=None)
            if time.monotonic() - t0 > max_wait:
                raise ProviderError(PENDING, f"task {task_id} still {st} after {max_wait:.0f} s; "
                                    "resume polls the same task id", provider=self.name, remote_task_id=task_id)
            time.sleep(poll)

    # -- image ---------------------------------------------------------------------------------
    def image(self, entry, request):
        base = self.base(entry)
        if not base:
            raise ProviderError(AUTH, "awaiting configuration: no DashScope base URL", provider=self.name)
        params = request.get("params") or {}
        content = []
        for img in params.get("images") or []:
            url = img if str(img).startswith(("http://", "https://", "data:")) else data_url(Path(img))
            content.append({"image": url})
        content.append({"text": request.get("prompt") or ""})
        parameters = image_parameters(params)  # the same normalisation the budget estimate prices
        body = {"model": entry["providerModelId"],
                "input": {"messages": [{"role": "user", "content": content}]}, "parameters": parameters}
        _, data, _ = request_json("POST", base + IMAGE_PATH, headers=self._headers(), body=body,
                                  timeout=self.timeout, provider=self.name)
        if not isinstance(data, dict):
            raise ProviderError(UNAVAILABLE, f"unexpected answer: {data}", provider=self.name)
        out = data.get("output") or {}
        if not isinstance(out, dict):
            raise ProviderError(UNAVAILABLE, f"unexpected output: {out}", provider=self.name)
        if out.get("code") or data.get("code"):
            code = out.get("code") or data.get("code")
            msg = out.get("message") or data.get("message")
            raise ProviderError(classify_dashscope_code(code, msg), f"{code}: {msg}", provider=self.name)
        urls = []
        for ch in out.get("choices") or []:
            if not isinstance(ch, dict):
                continue
            for part in ((ch.get("message") or {}).get("content") or []):
                if isinstance(part, dict) and part.get("image"):
                    urls.append(part["image"])
        if not urls:
            raise ProviderError(REFUSAL if "inspection" in str(data).lower() else UNAVAILABLE,
                                f"no image in the answer: {data}", provider=self.name)
        files = []
        for i, u in enumerate(urls):
            dest = output_path(request, i, f"image_{i}.png")
            if u.startswith("data:"):
                import base64
                import hashlib
                raw = base64.b64decode(u.split(",", 1)[1])
                Path(dest).parent.mkdir(parents=True, exist_ok=True)
                Path(dest).write_bytes(raw)
                files.append({"path": str(dest), "sha256": hashlib.sha256(raw).hexdigest(), "bytes": len(raw)})
            else:
                files.append(download(u, dest, provider=self.name))
        usage = data.get("usage") or {}
        return {"text": None, "files": files, "tokensIn": None, "tokensOut": None,
                "units": {"image": usage.get("output_image_count") or len(urls)},
                "tier": usage.get("output_image_type") or parameters.get("size"),
                "servedModel": usage.get("served_model")}
