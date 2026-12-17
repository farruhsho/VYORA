"""Qwen Cloud video/image task flow, ComfyUI with the GPU lock, ffmpeg, hardware, contracts, registry, errors."""
from __future__ import annotations

import json
import shutil
import subprocess
import unittest
from collections import namedtuple
from pathlib import Path
from unittest import mock

from dastovia_production import hardware
from dastovia_production.adapters.comfyui import ComfyUIProvider
from dastovia_production.adapters.gpu_lock import GpuBusy, GpuLock, read_owner
from dastovia_production.contracts import validate_tasks_doc
from dastovia_production.errors import ProviderError, classify_http, classify_text
from dastovia_production.registry import Registry, validate_profiles_doc, validate_registry_doc
from dastovia_production.router import RouteError
from dastovia_production.schema import Validator

from .stubs import FIXTURES, ProductionTestCase, StubServer

ALIBABA = [{"provider": "alibaba", "maxUsd": 2.0, "expires": "2099-01-01", "grantedBy": "test", "note": "is_test"}]


class QwenCloudVideoTests(ProductionTestCase):
    def setUp(self):
        super().setUp()
        self.write_auth(ALIBABA)

    def test_async_video_task_submit_poll_download(self):
        polls = [(200, {"output": {"task_id": "t-1", "task_status": "RUNNING"}, "request_id": "r"})]
        srv = StubServer({
            ("POST", "/api/v1/services/aigc/video-generation/video-synthesis"):
                [(200, {"output": {"task_id": "t-1", "task_status": "PENDING"}, "request_id": "r"})],
            ("GET", "/api/v1/tasks/t-1"): polls,
            ("GET", "/files/t-1.mp4"): [(200, b"\x00\x00\x00\x18ftypmp42fake-mp4-bytes")]})
        with srv:
            polls.append((200, {"output": {"task_id": "t-1", "task_status": "SUCCEEDED",
                                           "video_url": srv.url + "/files/t-1.mp4"},
                                "usage": {"output_video_duration": 5, "served_model": "wan-test-video", "SR": 1080}}))
            out = self.lab / "v" / "raw.mp4"
            with self.env(DASHSCOPE_API_KEY="sk-test-dashscope-0000000", DASHSCOPE_BASE_URL=srv.url):
                router, j = self.router()
                res = router.route("rang-pepel/e01/video/s01", "video.i2v",
                                   {"prompt": "slow push-in", "outputs": [str(out)],
                                    "params": {"durationSec": 5, "resolution": "1080P", "ratio": "9:16",
                                               "media": {"first_frame": "https://example.invalid/k.png"},
                                               "promptRewrite": "off"}},
                                   profile="test-video")
        sub = srv.requests[0]
        self.assertEqual(sub["headers"]["x-dashscope-async"], "enable")
        self.assertTrue(sub["headers"]["authorization"].startswith("Bearer "))
        self.assertEqual(sub["json"]["input"]["media"], [{"type": "first_frame", "url": "https://example.invalid/k.png"}])
        self.assertEqual(sub["json"]["parameters"]["duration"], 5)
        self.assertFalse(sub["json"]["parameters"]["prompt_extend"])
        self.assertTrue(out.exists())
        self.assertEqual(res.result["units"]["second"], 5.0)
        self.assertAlmostEqual(res.cost_usd, 1.0)  # 5 s at the fixture 1080p price 0.20
        self.assertEqual([e["remoteTaskId"] for e in self.events(j, "remote_task")], ["t-1"])

    def test_resume_polls_the_same_remote_task_instead_of_paying_twice(self):
        srv = StubServer({
            ("POST", "/api/v1/services/aigc/video-generation/video-synthesis"):
                [(200, {"output": {"task_id": "t-9", "task_status": "PENDING"}})],
            ("GET", "/api/v1/tasks/t-9"): [(200, {"output": {"task_id": "t-9", "task_status": "SUCCEEDED",
                                                              "video_url": "PLACEHOLDER"},
                                                   "usage": {"output_video_duration": 5}})]})
        with srv:
            srv.routes[("GET", "/api/v1/tasks/t-9")][0][1]["output"]["video_url"] = srv.url + "/f.mp4"
            srv.routes[("GET", "/f.mp4")] = [(200, b"video")]
            with self.env(DASHSCOPE_API_KEY="sk-test-dashscope-0000000", DASHSCOPE_BASE_URL=srv.url):
                router, j = self.router()
                j.append("task_started", task="rang-pepel/e01/video/s02")
                j.append("remote_task", task="rang-pepel/e01/video/s02", provider="alibaba",
                         model="alibaba.wan@test-3.0", remoteTaskId="t-9")  # submitted before a crash
                router.route("rang-pepel/e01/video/s02", "video.i2v",
                             {"prompt": "x", "outputs": [str(self.lab / "s02.mp4")],
                              "params": {"durationSec": 5, "resolution": "720P"}}, profile="test-video")
        self.assertEqual(srv.count("POST"), 0)  # no second paid submission
        self.assertTrue((self.lab / "s02.mp4").exists())

    def test_failed_task_with_data_inspection_is_a_refusal(self):
        srv = StubServer({
            ("POST", "/api/v1/services/aigc/video-generation/video-synthesis"):
                [(200, {"output": {"task_id": "t-2", "task_status": "PENDING"}})],
            ("GET", "/api/v1/tasks/t-2"): [(200, {"output": {"task_id": "t-2", "task_status": "FAILED",
                                                              "code": "DataInspectionFailed",
                                                              "message": "inappropriate content"}})]})
        with srv, self.env(DASHSCOPE_API_KEY="sk-test-dashscope-0000000", DASHSCOPE_BASE_URL=srv.url):
            router, _ = self.router()
            with self.assertRaises(RouteError) as cm:
                router.route("p/e/s/t", "video.i2v", {"prompt": "x", "params": {"durationSec": 5, "resolution": "720P"}},
                             profile="test-video")
        self.assertEqual(cm.exception.error_class, "content_refusal")

    def test_local_file_media_is_refused_not_guessed(self):
        with self.env(DASHSCOPE_API_KEY="sk-test-dashscope-0000000", DASHSCOPE_BASE_URL="http://127.0.0.1:9"):
            router, _ = self.router()
            with self.assertRaises(RouteError) as cm:
                router.route("p/e/s/t", "video.i2v", {"prompt": "x", "params": {
                    "durationSec": 5, "resolution": "720P", "media": {"first_frame": "C:/lab/k.png"}}},
                    profile="test-video")
        self.assertEqual(cm.exception.error_class, "bad_request")

    def test_image_sync_call(self):
        srv = StubServer({("POST", "/api/v1/services/aigc/multimodal-generation/generation"): [
            (200, {"output": {"choices": [{"finish_reason": "stop", "message": {"role": "assistant", "content": [
                {"image": "PLACEHOLDER"}]}}]}, "usage": {"output_image_count": 1}, "request_id": "r"})],
            ("GET", "/img.png"): [(200, b"\x89PNGfake")]})
        with srv:
            srv.routes[("POST", "/api/v1/services/aigc/multimodal-generation/generation")][0][1]["output"]["choices"][0][
                "message"]["content"][0]["image"] = srv.url + "/img.png"
            ref = self.lab / "ref.png"
            ref.write_bytes(b"\x89PNGref")
            with self.env(DASHSCOPE_API_KEY="sk-test-dashscope-0000000", DASHSCOPE_BASE_URL=srv.url):
                router, _ = self.router()
                res = router.route("p/e/s/t", "image.t2i", {"prompt": "poster", "outputs": [str(self.lab / "o.png")],
                                                            "params": {"w": 960, "h": 1696, "images": [str(ref)]}},
                                   profile="test-video")
        body = srv.requests[0]["json"]
        self.assertEqual(body["parameters"]["size"], "960*1696")
        self.assertTrue(body["input"]["messages"][0]["content"][0]["image"].startswith("data:image/png;base64,"))
        self.assertAlmostEqual(res.cost_usd, 0.05)
        self.assertTrue((self.lab / "o.png").exists())


class ComfyUITests(ProductionTestCase):
    def _workflow(self):
        p = self.lab / "wf.json"
        p.write_text(json.dumps({"6": {"class_type": "CLIPTextEncode", "inputs": {"text": ""}}}), encoding="utf-8")
        return p

    def _stub(self):
        return StubServer({("POST", "/prompt"): [(200, {"prompt_id": "p1", "number": 1, "node_errors": {}})],
                           ("GET", "/history/p1"): [(200, {}), (200, {"p1": {"status": {"status_str": "success",
                                                                                         "completed": True},
                                                                              "outputs": {"9": {"images": [
                                                                                  {"filename": "x_0001.png", "subfolder": "",
                                                                                   "type": "output"}]}}}})],
                           ("GET", "/view"): [(200, b"\x89PNGcomfy")]})

    def test_other_owner_lock_refuses_without_queueing(self):
        lock = self.lab / "GPU_LOCK.txt"
        lock.write_text("GPU in use by: e01 director of photography (rang-pepel e01), started 2026-12-17 19:15.\n"
                        "ComfyUI on 127.0.0.1:8188 is mine while this file exists.\n", encoding="utf-8")
        with self._stub() as srv:
            with self.assertRaises(ProviderError) as cm:
                ComfyUIProvider().call({}, {"prompt": "a", "params": {"workflow": str(self._workflow()),
                                                                     "comfyUrl": srv.url, "promptField": "6.inputs.text"}})
        self.assertEqual(cm.exception.error_class, "unavailable")
        self.assertIn("director of photography", cm.exception.message)
        self.assertEqual(srv.count(), 0)
        self.assertIn("director of photography", lock.read_text(encoding="utf-8"))

    def test_free_lock_queue_poll_download_release(self):
        with self._stub() as srv:
            res = ComfyUIProvider().call({}, {"prompt": "a castle", "outputs": [str(self.lab / "out" / "k.png")],
                                              "outputDir": str(self.lab / "tmp"),
                                              "params": {"workflow": str(self._workflow()), "comfyUrl": srv.url,
                                                         "promptField": "6.inputs.text", "pollSec": 0.01}})
        self.assertEqual(srv.requests[0]["json"]["prompt"]["6"]["inputs"]["text"], "a castle")
        self.assertTrue((self.lab / "out" / "k.png").exists())
        self.assertEqual(res["files"][0]["path"], str(self.lab / "out" / "k.png"))
        self.assertFalse((self.lab / "GPU_LOCK.txt").exists())

    def test_lock_owner_parsing_and_reentry(self):
        p = self.lab / "GPU_LOCK.txt"
        a = GpuLock(p, owner="runner-a").acquire()
        self.assertEqual(read_owner(p), a.owner)
        self.assertTrue(a.owner.startswith("runner-a pid="))
        a.acquire()  # the same object: re-entrant
        with self.assertRaises(GpuBusy):
            GpuLock(p, owner="runner-b").acquire(wait_sec=0.1, poll_sec=0.02)
        a.release()
        self.assertFalse(p.exists())

    def test_two_runners_with_the_same_name_do_not_share_the_lock(self):
        """Review finding: a constant owner name made a second dp.py treat the first one's lock as its own."""
        p = self.lab / "GPU_LOCK.txt"
        first = GpuLock(p).acquire()
        with self.assertRaises(GpuBusy):
            GpuLock(p).acquire(wait_sec=0.1, poll_sec=0.02)  # same default name, different acquisition
        first.release()
        self.assertFalse(p.exists())

    def test_inherited_lock_is_used_but_never_released_by_the_child(self):
        p = self.lab / "GPU_LOCK.txt"
        parent = GpuLock(p).acquire()
        with self.env(DASTOVIA_GPU_LOCK_OWNER=parent.owner):
            child = GpuLock(p).acquire()
            self.assertTrue(child.inherited)
            child.release()
        self.assertTrue(p.exists())  # still the parent's
        parent.release()
        self.assertFalse(p.exists())

    def test_stale_lock_of_a_dead_run_is_reported_not_reused(self):
        from dastovia_production.adapters.gpu_lock import remove_stale
        from dastovia_production.filelock import HOST
        p = self.lab / "GPU_LOCK.txt"
        dead_pid = 2 ** 22 + 12345  # no such process
        p.write_text(f"GPU in use by: dastovia-production-runner pid={dead_pid} host={HOST} lock=abc, started x.\n",
                     encoding="utf-8")
        with self.assertRaises(GpuBusy) as cm:
            GpuLock(p).acquire()
        self.assertTrue(cm.exception.stale)
        self.assertTrue(p.exists())  # never reused or removed silently
        ok, _ = remove_stale(p)
        self.assertTrue(ok)
        self.assertFalse(p.exists())
        p.write_text("GPU in use by: e01 director of photography, started 2026-12-17 19:15.\n", encoding="utf-8")
        ok, _ = remove_stale(p)
        self.assertFalse(ok)  # another owner's lock is never touched
        self.assertTrue(p.exists())


@unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "ffmpeg not installed")
class FFmpegTests(ProductionTestCase):
    def test_probe_concat_loudness(self):
        from dastovia_production.adapters import ffmpeg as ff
        clip = self.dir / "c.mp4"
        subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i",
                        "testsrc=size=72x128:rate=24:duration=1", "-f", "lavfi", "-i", "sine=frequency=440:duration=1",
                        "-shortest", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", str(clip)], check=True)
        info = ff.probe(clip)
        self.assertEqual((info["width"], info["height"], info["hasAudio"]), (72, 128, True))
        joined = ff.concat([clip, clip], self.dir / "j.mp4")
        self.assertGreater(joined["durationSec"], 1.8)
        loud = ff.loudness(clip)
        self.assertLess(loud["integratedLufs"], 0)


class HardwareTests(unittest.TestCase):
    def test_refuses_download_leaving_under_12_gb(self):
        self.assertFalse(hardware.can_download(9, free=20)["ok"])  # leaves 11 GB
        self.assertTrue(hardware.can_download(8, free=20)["ok"])  # leaves exactly 12 GB
        self.assertFalse(hardware.can_download(None, free=100)["ok"])  # unknown size: measure first
        Usage = namedtuple("Usage", "total used free")
        fake = lambda p: Usage(100 * hardware.GB, 79 * hardware.GB, 21.6 * hardware.GB)  # noqa: E731
        r = hardware.can_download(10, "C:/", usage=fake)
        self.assertFalse(r["ok"])
        self.assertIn("12", r["reason"])

    def test_report_shape_and_missing_nvidia_smi(self):
        with mock.patch.object(hardware.shutil, "which", return_value=None):
            g = hardware.gpu()
        self.assertFalse(g["available"])
        self.assertIn("nvidia-smi", g["note"])
        rep = hardware.report()
        for k in ("cpu", "ram", "gpu", "disks", "measuredAt"):
            self.assertIn(k, rep)


class ContractAndRegistryTests(ProductionTestCase):
    def doc(self, tasks):
        return {"schemaVersion": 1, "project": "rang-pepel", "tasks": tasks}

    def good(self, tid="rang-pepel/e01/write/a", deps=()):
        return {"id": tid, "project": "rang-pepel", "kind": "text.screenplay", "skill": None,
                "needs": {"task": "text.screenplay", "profile": "test-local", "model": None},
                "inputs": {"files": {"refs": ["a.png"]}, "params": {}}, "outputs": ["e01/a.txt"],
                "accept": [{"check": "exists"}], "budgetUsd": 0, "gpu": False, "dependsOn": list(deps)}

    def test_valid_and_invalid_task_files(self):
        reg, prof, _, _ = self.objects()
        errs, _ = validate_tasks_doc(self.doc([self.good()]), reg, prof)
        self.assertEqual(errs, [])
        bad = self.good()
        bad["needs"]["model"] = "alibaba.qwen4@test-max-9"  # not in the registry
        cyc_a, cyc_b = self.good("rang-pepel/e01/w/a", ["rang-pepel/e01/w/b"]), self.good("rang-pepel/e01/w/b", ["rang-pepel/e01/w/a"])
        badid = dict(self.good(), id="other/e01/w/a")
        errs, _ = validate_tasks_doc(self.doc([bad, cyc_a, cyc_b, badid, dict(self.good(), kind="video.i2v")]), reg, prof)
        text = "\n".join(errs)
        self.assertIn("not in the registry", text)
        self.assertIn("cycle", text)
        self.assertIn("must start with 'rang-pepel/'", text)
        self.assertIn("must equal kind", text)

    def test_schema_validator_basics(self):
        v = Validator({"type": "object", "required": ["a"], "additionalProperties": False,
                       "properties": {"a": {"type": "integer", "minimum": 1}, "b": {"enum": ["x"]}}})
        self.assertEqual(v.validate({"a": 2}), [])
        self.assertEqual(len(v.validate({"a": 0, "b": "y", "c": 1})), 3)

    def test_fixture_registry_and_key_rules(self):
        doc = json.loads((FIXTURES / "registry.test.json").read_text(encoding="utf-8"))
        self.assertEqual(validate_registry_doc(doc).errors, [])
        broken = json.loads(json.dumps(doc))
        broken["models"][0]["version"] = "other"  # key no longer equals provider.family@version
        broken["models"].append(dict(doc["models"][1]))  # duplicate key
        errs = "\n".join(validate_registry_doc(broken).errors)
        self.assertIn("key must equal", errs)
        self.assertIn("duplicate key", errs)
        reg = Registry(doc)
        p = validate_profiles_doc({"schemaVersion": 1, "default": "x", "profiles": {"x": {
            "text.reasoning": ["alibaba.qwen4@nope"], "video.i2v": ["alibaba.qwen4@test-max"]}}}, reg)
        errs = "\n".join(p.errors)
        self.assertIn("not in the registry", errs)
        self.assertIn("does not declare task video.i2v", errs)

    def test_error_classification(self):
        self.assertEqual(classify_http(429, ""), "quota_or_billing")
        self.assertEqual(classify_http(402, ""), "quota_or_billing")
        self.assertEqual(classify_http(403, '{"error":"oauth_org_not_allowed"}'), "quota_or_billing")
        self.assertEqual(classify_http(403, '{"code":"Arrearage","message":"Access denied, please make sure your account is in good standing."}'), "quota_or_billing")
        self.assertEqual(classify_http(403, "forbidden"), "auth")
        self.assertEqual(classify_http(401, "invalid"), "auth")
        self.assertEqual(classify_http(400, '{"code":"DataInspectionFailed"}'), "content_refusal")
        self.assertEqual(classify_http(400, "Your credit balance is too low"), "quota_or_billing")
        self.assertEqual(classify_http(400, "max_tokens too large"), "bad_request")
        self.assertEqual(classify_http(503, ""), "unavailable")
        self.assertEqual(classify_text("Claude AI usage limit reached|1766000000"), "quota_or_billing")
        self.assertEqual(classify_text("Invalid API key · Please run /login"), "auth")
        self.assertEqual(classify_text("connect ECONNREFUSED 127.0.0.1:443"), "unavailable")
