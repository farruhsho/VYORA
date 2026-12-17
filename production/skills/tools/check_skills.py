"""check_skills.py: prove that the production skills keep their shape and that their example task contracts are valid.

Python standard library only. Read-only.

    python -I production/skills/tools/check_skills.py            (from anywhere; paths are found from this file)

Checks:
1. every skill named in the brief exists and README.md links every skill file (and every link resolves);
2. every skill has the sections Purpose, Task contract, Inputs, Outputs, Steps, Prompt template, Acceptance checks, On failure;
3. every ```json block in a "Task contract" section that has "id" and "kind" parses, and passes the production runner's own
   validator (production/dastovia_production, task-contract format 3) against production/models/registry.json and profiles.json:
   kind = needs.task for model tasks, adapters for step kinds, ids, accept checks, pinned keys that exist and declare the task.
   "dependsOn ... is not in this file" is ignored, because each example stands alone. Without the runner, a built-in subset runs;
4. production/CONTEXT.md has at most 250 lines; AGENTS.md and QWEN.md exist at the repo root;
5. no text that looks like an API key appears in any of these files.
Exit code 0 = all passed, 1 = a problem was found.
"""
import json
import re
import sys
from pathlib import Path

SKILLS_DIR = Path(__file__).resolve().parent.parent
PRODUCTION = SKILLS_DIR.parent
REPO = PRODUCTION.parent

EXPECTED = ["write-episode.md", "shot-list.md", "casting.md", "character-references.md", "still-prompt.md", "shoot-shot.md",
            "voice-and-lipsync.md", "score-and-mix.md", "edit.md", "critic.md", "identity-qc.md", "reshoot.md", "dub.md",
            "model-benchmark.md"]
SECTIONS = ["## Purpose", "## Task contract", "## Inputs", "## Outputs", "## Steps", "## Prompt template",
            "## Acceptance checks", "## On failure"]
KEY_RX = re.compile(r"(sk-[A-Za-z0-9_-]{20,}|sk-ant-[A-Za-z0-9_-]{10,}|AKIA[0-9A-Z]{16}|hf_[A-Za-z0-9]{30,}|ghp_[A-Za-z0-9]{30,})")
MODEL_TASKS = ["text.reasoning", "text.screenplay", "text.critic", "vision.review", "image.t2i", "image.edit", "video.t2v",
               "video.i2v", "video.r2v", "video.extend", "video.edit", "speech.tts", "speech.stt", "music", "lipsync", "upscale"]
STEP_KINDS = ["prep", "edit", "mix", "render", "qc"]


def section(text, title):
    m = re.search("^" + re.escape(title) + r"\b.*$", text, re.M)
    if not m:
        return ""
    i = m.start()
    j = text.find("\n## ", i + len(title))
    return text[i: j if j > 0 else len(text)]


def contracts(text):
    out = []
    for m in re.finditer(r"```json\n(.*?)```", section(text, "## Task contract"), re.S):
        try:
            d = json.loads(m.group(1))
        except ValueError as e:
            out.append(("parse-error", str(e)))
            continue
        if isinstance(d, dict) and "id" in d and "kind" in d:
            out.append(("ok", d))
    return out


def runner_validator():
    """The runner's validate_tasks_doc with the live registry and profiles, or None if the runner is not there."""
    if not (PRODUCTION / "dastovia_production" / "contracts.py").exists():
        return None, "runner not found"
    sys.path.insert(0, str(PRODUCTION))
    try:
        from dastovia_production.contracts import validate_tasks_doc
        from dastovia_production.registry import Registry, Profiles
        reg, _ = Registry.load(strict=False)
        prof, _ = Profiles.load(reg, strict=False)
    except Exception as e:  # the runner is being written in parallel; fall back, and say so
        return None, f"runner import failed: {e!r}"
    return (lambda doc: validate_tasks_doc(doc, reg, prof)), f"runner validator, registry {len(reg.models)} models"


def builtin_validate(doc):
    errs = []
    t = doc["tasks"][0]
    need = ["id", "project", "kind", "needs", "inputs", "outputs", "accept", "budgetUsd", "gpu", "dependsOn"]
    errs += [f"missing {k}" for k in need if k not in t]
    if not re.match(r"^[a-z0-9][a-z0-9-]*/[A-Za-z0-9._-]+/[A-Za-z0-9._-]+/[A-Za-z0-9._-]+$", t.get("id", "")):
        errs.append("id is not project/episode/step/name")
    if t.get("kind") not in MODEL_TASKS + STEP_KINDS:
        errs.append(f"unknown kind {t.get('kind')}")
    n = t.get("needs")
    if t.get("kind") in MODEL_TASKS and (not isinstance(n, dict) or n.get("task") != t.get("kind")):
        errs.append("model task: needs.task must equal kind")
    for c in t.get("accept", []):
        if c.get("check") not in ("exists", "ffprobe", "json_schema", "human", "min_bytes", "text_nonempty"):
            errs.append(f"unknown check {c.get('check')}")
    return errs, []


def main():
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass
    problems, report = [], []
    readme = (SKILLS_DIR / "README.md").read_text(encoding="utf-8")
    for f in EXPECTED:
        if not (SKILLS_DIR / f).exists():
            problems.append(f"missing skill {f}")
        if f"]({f})" not in readme:
            problems.append(f"README.md does not link {f}")
    for link in re.findall(r"\]\(([^)#]+)\)", readme):
        if not link.startswith("http") and not (SKILLS_DIR / link).resolve().exists():
            problems.append(f"README.md link does not resolve: {link}")

    validate, how = runner_validator()
    report.append(f"contracts checked with: {how if validate else 'built-in subset (' + how + ')'}")
    validate = validate or builtin_validate
    n_contracts = 0
    for f in sorted(SKILLS_DIR.glob("*.md")):
        if f.name == "README.md":
            continue
        text = f.read_text(encoding="utf-8")
        miss = [s for s in SECTIONS if not re.search("^" + re.escape(s) + r"\b", text, re.M)]
        if miss:
            problems.append(f"{f.name}: missing sections {miss}")
        cs = contracts(text)
        if not cs:
            problems.append(f"{f.name}: no example task contract")
        for status, d in cs:
            if status != "ok":
                problems.append(f"{f.name}: example contract does not parse: {d}")
                continue
            n_contracts += 1
            if d.get("skill") and not (REPO / d["skill"]).exists():
                problems.append(f"{f.name}: {d['id']}: skill file {d['skill']} does not exist")
            errs, _warn = validate({"schemaVersion": 1, "project": d.get("project"), "tasks": [d]})
            errs = [e for e in errs if "is not in this file" not in e]
            problems += [f"{f.name}: {d.get('id')}: {e}" for e in errs]
    report.append(f"{n_contracts} example contracts in {len(EXPECTED)} skills")

    ctx = PRODUCTION / "CONTEXT.md"
    if not ctx.exists():
        problems.append("production/CONTEXT.md is missing")
    else:
        n = len(ctx.read_text(encoding="utf-8").splitlines())
        report.append(f"CONTEXT.md: {n} lines")
        if n > 250:
            problems.append(f"CONTEXT.md has {n} lines; at most 250")
    for f in ("AGENTS.md", "QWEN.md"):
        if not (REPO / f).exists():
            problems.append(f"{f} is missing at the repo root")

    scanned = list(SKILLS_DIR.rglob("*.md")) + list(SKILLS_DIR.rglob("*.py")) + [p for p in (ctx, REPO / "AGENTS.md", REPO / "QWEN.md") if p.exists()]
    for p in scanned:
        if KEY_RX.search(p.read_text(encoding="utf-8")):
            problems.append(f"{p.name}: text that looks like an API key")
    report.append(f"{len(scanned)} files scanned for keys")

    for line in report:
        print(line)
    for p in problems:
        print("PROBLEM", p)
    print("OK" if not problems else f"{len(problems)} problem(s)")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
