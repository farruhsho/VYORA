"""Command line: python production/dp.py <command> [options]

  hardware   [--json PATH] [--check-download GB --path C:/ --keep-free 12]
  models     list [--task T] [--status S] [--provider P] | show KEY
  validate   [--tasks-root production/]       registry, profiles, authorizations, every tasks file
  route-test [--profile P] [--task T] [--model KEY] [--dry-run] [--prompt TEXT] [--allow-candidates] [--free-only]
  run        TASKS.json [--profile P] [--only ID ...] [--max-tasks N] [--retry-failed] [--gpu-wait SEC]
                        [--allow-candidates] [--free-only]
  resume     TASKS.json [same options]        continue exactly where it stopped
  status     TASKS.json
  approve    TASKS.json TASK_ID --by NAME
  reject     TASKS.json TASK_ID --by NAME --reason TEXT
  costs      [--by model|provider|task] [--since YYYY-MM-DD]
  gpu-unlock --stale                          remove a GPU lock left by a crashed dastovia run (never another owner's)

--allow-candidates  profile chains may use registry keys that are not "pinned" (also env DASTOVIA_ALLOW_CANDIDATES=1);
                    a key pinned in the task or with --model is always allowed.
--free-only         refuse every priced key, including keys pinned in a task.

Global: --registry PATH --profiles PATH --state DIR --authorizations PATH
Exit codes: 0 ok, 1 errors or failed tasks, 2 usage, 3 waiting for a person, a grant, a decision or the GPU,
4 stopped (quota/outage/remote job pending/unknown error).
"""
from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

from . import hardware, paths
from .adapters.gpu_lock import remove_stale
from .budget import BudgetGate, load_authorizations
from .contracts import ContractError, is_tasks_doc, validate_tasks_doc
from .journal import Journal
from .registry import TASKS, Profiles, Registry, RegistryError
from .router import RouteError, Router
from .runner import RunLocked, Runner


def _out(obj) -> None:
    print(json.dumps(obj, indent=2, ensure_ascii=False))


def _load(args, strict=True):
    reg, rp = Registry.load(args.registry, strict=strict)
    prof, pp = Profiles.load(reg, args.profiles, strict=strict)
    return reg, rp, prof, pp


def _journal(args) -> Journal:
    return Journal(args.state)


def cmd_hardware(args) -> int:
    rep = hardware.report()
    if args.check_download is not None:
        rep["downloadCheck"] = hardware.can_download(args.check_download, args.path, args.keep_free)
    if args.json:
        Path(args.json).parent.mkdir(parents=True, exist_ok=True)
        Path(args.json).write_text(json.dumps(rep, indent=2), encoding="utf-8")
    g = rep["gpu"]
    print(f"measured   {rep['measuredAt']}  {rep['os']}  Python {rep['python']}")
    print(f"cpu        {rep['cpu']['name']} ({rep['cpu']['logicalCores']} logical cores)")
    print(f"ram        total {rep['ram'].get('totalGb')} GB, available {rep['ram'].get('availableGb')} GB")
    if g["available"]:
        for x in g["gpus"]:
            print(f"gpu        {x['name']}: VRAM {x['vramTotalGb']} GB total, {x['vramFreeGb']} GB free, "
                  f"util {x['utilizationPct']}%")
    else:
        print(f"gpu        none ({g['note']})")
    for d in rep["disks"]:
        print(f"disk       {d['drive']} free {d['freeGb']} GB of {d['totalGb']} GB")
    print("tools      " + ", ".join(f"{k}={'yes' if v else 'no'}" for k, v in rep["tools"].items()))
    if "downloadCheck" in rep:
        dc = rep["downloadCheck"]
        print(f"download   {args.check_download} GB to {args.path}: {'OK' if dc['ok'] else 'REFUSED'} ({dc['reason']})")
    if args.json:
        print(f"written    {args.json}")
    return 0 if rep.get("downloadCheck", {}).get("ok", True) else 1


def cmd_models(args) -> int:
    reg, _, _, _ = _load(args, strict=False)
    if args.action == "show":
        if not args.key:
            print("models show needs a KEY", file=sys.stderr)
            return 2
        try:
            _out(reg.get(args.key))
        except RegistryError as e:
            print(str(e), file=sys.stderr)
            return 1
        return 0
    rows = reg.find(task=args.task, status=args.status, provider=args.provider)
    if args.json:
        _out(rows)
        return 0
    print(f"{'key':48} {'status':10} {'avail':10} {'runtime':7} {'weights':12} tasks")
    for m in sorted(rows, key=lambda x: x["key"]):
        print(f"{m['key']:48} {m.get('status',''):10} {m.get('availability',''):10} "
              f"{(m.get('runtime') or {}).get('kind',''):7} {m.get('weights',''):12} {','.join(m.get('tasks') or [])}")
    print(f"{len(rows)} model(s) from {reg.path}")
    return 0


def find_tasks_files(root: Path) -> list[Path]:
    out = []
    for p in sorted(root.rglob("*.json")):
        if "contracts" in p.parts and p.parent.name == "contracts":
            continue
        try:
            doc = json.loads(p.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError, UnicodeDecodeError):
            continue
        if is_tasks_doc(doc):
            out.append(p)
    return out


def cmd_validate(args) -> int:
    report = {"registry": None, "profiles": None, "authorizations": None, "tasksFiles": {}}
    bad = False
    reg = prof = None
    try:
        reg, rp = Registry.load(args.registry, strict=False)
        report["registry"] = {"path": str(reg.path), "models": len(reg.models), "errors": rp.errors,
                              "warnings": rp.warnings}
        bad |= bool(rp.errors)
    except RegistryError as e:
        report["registry"] = {"errors": [str(e)]}
        bad = True
    if reg is not None:
        try:
            prof, pp = Profiles.load(reg, args.profiles, strict=False)
            report["profiles"] = {"path": str(prof.path), "profiles": sorted(prof.profiles), "default": prof.default,
                                  "errors": pp.errors, "warnings": pp.warnings}
            bad |= bool(pp.errors)
        except RegistryError as e:
            report["profiles"] = {"errors": [str(e)]}
            bad = True
    _, aerr = load_authorizations(args.authorizations)
    report["authorizations"] = {"path": str(args.authorizations or paths.authorizations_path()), "errors": aerr}
    bad |= any("not found" not in e for e in aerr)
    root = Path(args.tasks_root or paths.PRODUCTION_DIR)
    for f in find_tasks_files(root):
        try:
            doc = json.loads(f.read_text(encoding="utf-8"))
            errs, warns = validate_tasks_doc(doc, reg, prof)
        except Exception as e:  # noqa: BLE001 - report any broken file, keep validating the rest
            errs, warns = [f"{type(e).__name__}: {e}"], []
        report["tasksFiles"][str(f)] = {"errors": errs, "warnings": warns}
        bad |= bool(errs)
    if args.json:
        _out(report)
    else:
        for name in ("registry", "profiles", "authorizations"):
            r = report[name] or {}
            errs, warns = r.get("errors") or [], r.get("warnings") or []
            extra = f" ({r.get('models')} models)" if name == "registry" and r.get("models") is not None else ""
            print(f"{name:15} {'OK' if not errs else 'ERRORS'}{extra}  {r.get('path', '')}")
            for e in errs[:40]:
                print(f"   error   {e}")
            for w in warns[:40]:
                print(f"   warning {w}")
        if not report["tasksFiles"]:
            print(f"tasks files     none found under {root}")
        for f, r in report["tasksFiles"].items():
            print(f"tasks file      {'OK' if not r['errors'] else 'ERRORS'}  {f}")
            for e in r["errors"][:40]:
                print(f"   error   {e}")
            for w in r["warnings"][:20]:
                print(f"   warning {w}")
    return 1 if bad else 0


def cmd_route_test(args) -> int:
    reg, _, prof, _ = _load(args)
    j = _journal(args)
    gate = BudgetGate(j, args.authorizations, free_only=args.free_only)
    router = Router(reg, prof, j, gate, log=print, allow_candidates=True if args.allow_candidates else None)
    task = args.task
    try:
        desc = router.describe_chain(task, args.profile, args.model)
    except RegistryError as e:
        print(f"refused: {e}", file=sys.stderr)
        return 1
    print(f"task {task}, profile {args.model and '(pinned)' or (args.profile or prof.default)}: chain of {len(desc)}")
    for i, d in enumerate(desc, 1):
        print(f"  {i}. {d['key']:44} adapter={d['adapter']} configured={'yes' if d['configured'] else 'no'}"
              f" budget={d['budget']} status={d['status']}/{d['availability']}")
        if d["reason"]:
            print(f"       {d['reason']}")
        if d["budget"] != "allowed":
            print(f"       {d['budgetReason']}")
        if d.get("pinGate"):
            print(f"       skipped by the router: {d['pinGate']}")
    if args.dry_run:
        print("dry run: nothing was sent")
        return 0
    try:
        r = router.route("route-test/live/ping/" + task.replace(".", "-"), task,
                         {"prompt": args.prompt, "maxTokens": 32, "params": {}}, profile=args.profile, model=args.model)
    except RouteError as e:
        print(f"route failed: {e}")
        return 4 if e.transient else 1
    print(f"answered by {r.key} in {r.seconds} s, tokens in/out {r.result.get('tokensIn')}/{r.result.get('tokensOut')}, "
          f"cost {r.cost_usd} USD (registry price)")
    print("reply: " + (r.result.get("text") or "").strip()[:200])
    return 0


def _runner(args) -> Runner:
    reg, _, prof, _ = _load(args)
    j = _journal(args)
    return Runner(args.tasks, reg, prof, j,
                  BudgetGate(j, args.authorizations, free_only=getattr(args, "free_only", False)),
                  profile=args.profile, gpu_wait_sec=getattr(args, "gpu_wait", 0) or 0,
                  allow_candidates=True if getattr(args, "allow_candidates", False) else None)


def _print_summary(s: dict) -> int:
    print(f"{s['project']}: " + ", ".join(f"{k} {v}" for k, v in sorted(s["counts"].items()))
          + f"; cost {s['costUsdTotal']} USD")
    for r in s["tasks"]:
        if r["status"] != "done":
            print(f"  {r['status']:13} {r['id']}" + (f"  ({r['reason'][:140]})" if r.get("reason") else ""))
    md, _ = Path(s["journal"]).parent / "handoff", None
    print(f"handoff: {md / (s['project'] + '--' + Path(s['tasksFile']).stem + '.md')}")
    c = s["counts"]
    if s.get("stoppedAt"):
        return 4
    if c.get("failed") or c.get("changed"):
        return 1
    if (c.get("waiting_human") or c.get("waiting_gpu") or c.get("waiting_authorization")
            or c.get("needs_allow_candidates")):
        return 3
    return 0


def cmd_run(args) -> int:
    try:
        r = _runner(args)
    except (ContractError, RegistryError) as e:
        print(f"refused: {e}", file=sys.stderr)
        return 1
    for w in r.warnings:
        print(f"warning: {w}")
    try:
        s = r.run(retry_failed=args.retry_failed, only=set(args.only) if args.only else None,
                  max_tasks=args.max_tasks)
    except RunLocked as e:
        print(f"refused: {e}", file=sys.stderr)
        return 1
    return _print_summary(s)


def cmd_status(args) -> int:
    try:
        r = _runner(args)
    except (ContractError, RegistryError) as e:
        print(f"refused: {e}", file=sys.stderr)
        return 1
    return _print_summary(r.status())


def cmd_approve(args) -> int:
    r = _runner(args)
    try:
        r.approve(args.task_id, args.by)
    except ValueError as e:
        print(str(e), file=sys.stderr)
        return 1
    print(f"approved {args.task_id} by {args.by}")
    return 0


def cmd_reject(args) -> int:
    r = _runner(args)
    try:
        rec = r.reject(args.task_id, args.by, args.reason)
    except ValueError as e:
        print(str(e), file=sys.stderr)
        return 1
    print(f"rejected {args.task_id}; outputs kept as {rec.get('keptAs')}; it runs again on the next resume")
    return 0


def cmd_costs(args) -> int:
    j = _journal(args)
    groups: dict[str, dict] = {}
    field = {"model": "model", "provider": "provider", "task": "task"}[args.by]
    for e in j.events():
        if e.get("event") != "attempt":
            continue
        if args.since and (e.get("ts") or "")[:10] < args.since:
            continue
        g = groups.setdefault(str(e.get(field)), {"calls": 0, "failed": 0, "usd": 0.0, "unknownCost": 0,
                                                  "tokensIn": 0, "tokensOut": 0, "seconds": 0.0})
        g["calls"] += 1
        if e.get("errorClass"):
            g["failed"] += 1
        c = e.get("costUsd")
        if isinstance(c, (int, float)):
            g["usd"] += c
        elif not e.get("errorClass"):
            g["unknownCost"] += 1
        g["tokensIn"] += e.get("tokensIn") or 0
        g["tokensOut"] += e.get("tokensOut") or 0
        g["seconds"] += e.get("seconds") or 0
    if args.json:
        _out(groups)
        return 0
    print(f"{args.by:48} {'calls':>6} {'failed':>6} {'usd':>10} {'tok in':>9} {'tok out':>9} {'sec':>8}")
    tot = 0.0
    for k, g in sorted(groups.items()):
        tot += g["usd"]
        print(f"{k:48} {g['calls']:6} {g['failed']:6} {g['usd']:10.4f} {g['tokensIn']:9} {g['tokensOut']:9} "
              f"{g['seconds']:8.1f}" + (f"  ({g['unknownCost']} calls with unknown price)" if g["unknownCost"] else ""))
    print(f"total {tot:.4f} USD (computed from registry prices) in {j.path}")
    return 0


def cmd_gpu_unlock(args) -> int:
    if not args.stale:
        print("gpu-unlock only removes a stale lock of a crashed dastovia run: pass --stale", file=sys.stderr)
        return 2
    ok, msg = remove_stale()
    print(msg)
    return 0 if ok else 1


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(prog="dp.py", description="DASTOVIA provider-independent production runner")
    p.add_argument("--registry", default=None)
    p.add_argument("--profiles", default=None)
    p.add_argument("--state", default=None, help="state directory (default env DASTOVIA_PRODUCTION_STATE or lab/state)")
    p.add_argument("--authorizations", default=None)
    sub = p.add_subparsers(dest="cmd", required=True)

    h = sub.add_parser("hardware", help="measure GPU, VRAM, RAM, disks")
    h.add_argument("--json", default=None, help="also write the measurement to this JSON file")
    h.add_argument("--check-download", type=float, default=None, metavar="GB")
    h.add_argument("--path", default="C:/")
    h.add_argument("--keep-free", type=float, default=hardware.DEFAULT_KEEP_FREE_GB)
    h.set_defaults(fn=cmd_hardware)

    m = sub.add_parser("models", help="list or show registry models")
    m.add_argument("action", nargs="?", choices=["list", "show"], default="list")
    m.add_argument("key", nargs="?")
    m.add_argument("--task", choices=TASKS)
    m.add_argument("--status")
    m.add_argument("--provider")
    m.add_argument("--json", action="store_true")
    m.set_defaults(fn=cmd_models)

    v = sub.add_parser("validate", help="validate registry, profiles, authorizations and tasks files")
    v.add_argument("--tasks-root", default=None)
    v.add_argument("--json", action="store_true")
    v.set_defaults(fn=cmd_validate)

    r = sub.add_parser("route-test", help="send one tiny prompt through a chain (or --dry-run)")
    r.add_argument("--profile")
    r.add_argument("--model")
    r.add_argument("--task", default="text.reasoning", choices=TASKS)
    r.add_argument("--prompt", default="Reply with OK")
    r.add_argument("--dry-run", action="store_true")
    r.add_argument("--allow-candidates", action="store_true")
    r.add_argument("--free-only", action="store_true")
    r.set_defaults(fn=cmd_route_test)

    for name, fn in (("run", cmd_run), ("resume", cmd_run), ("status", cmd_status)):
        x = sub.add_parser(name)
        x.add_argument("tasks")
        x.add_argument("--profile")
        if name != "status":
            x.add_argument("--only", nargs="*")
            x.add_argument("--max-tasks", type=int)
            x.add_argument("--retry-failed", action="store_true")
            x.add_argument("--gpu-wait", type=float, default=0, help="seconds to wait for the GPU lock")
            x.add_argument("--allow-candidates", action="store_true",
                           help="profile chains may use non-pinned registry keys")
            x.add_argument("--free-only", action="store_true", help="refuse every priced key, pins included")
        x.set_defaults(fn=fn)

    a = sub.add_parser("approve")
    a.add_argument("tasks")
    a.add_argument("task_id")
    a.add_argument("--by", required=True)
    a.add_argument("--profile")
    a.set_defaults(fn=cmd_approve)
    rj = sub.add_parser("reject")
    rj.add_argument("tasks")
    rj.add_argument("task_id")
    rj.add_argument("--by", required=True)
    rj.add_argument("--reason", required=True)
    rj.add_argument("--profile")
    rj.set_defaults(fn=cmd_reject)

    c = sub.add_parser("costs")
    c.add_argument("--by", choices=["model", "provider", "task"], default="model")
    c.add_argument("--since")
    c.add_argument("--json", action="store_true")
    c.set_defaults(fn=cmd_costs)

    g = sub.add_parser("gpu-unlock", help="remove a GPU lock left by a crashed dastovia run")
    g.add_argument("--stale", action="store_true")
    g.set_defaults(fn=cmd_gpu_unlock)
    return p


def main(argv: list[str] | None = None) -> int:
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8", errors="replace")
        except (AttributeError, ValueError):
            pass
    args = build_parser().parse_args(argv)
    try:
        return args.fn(args)
    except RegistryError as e:
        print(f"refused: {e}", file=sys.stderr)
        return 1
    except KeyboardInterrupt:
        print("interrupted; the journal keeps every finished step; run resume to continue", file=sys.stderr)
        return 130
