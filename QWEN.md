# QWEN.md: Qwen Code in the DASTOVIA repository

Read [AGENTS.md](AGENTS.md) first. It holds the project, the resume protocol, the keep-the-record-current rule, the engineering rules and the repository map. [CLAUDE.md](CLAUDE.md) is the full text behind it.

**Code work** (backend, web, mobile, packages, docs): follow AGENTS.md. Write only inside the paths your task owns. Never edit the shared wiring files (`apps/backend/src/app.module.ts`, `main.ts`, root `package.json`) unless you are the orchestrator.

**Film production** (continuing the series when Claude's quota is used up):
1. `production/README.md`: the runner. Key commands: `python production/dp.py status <tasks.json>`, then `python production/dp.py resume <tasks.json>`, and `python production/dp.py costs`.
2. `production/CONTEXT.md`: the quality bar, the safety rules, the models of record, and where state, journal and outputs live.
3. `production/skills/README.md`: the order of a production and one skill per step. Follow the skill named in each task's `"skill"` field.

Rules that are easy to break:
- **No paid call without a grant** in `production/authorizations.json`. No account creation, ever.
- **Keys** only from environment variables or the gitignored `.env.production.local`. Never print or write them.
- **Never switch the model of an episode in progress.** Tasks pin `needs.model`; a pinned task never falls back (it is a chain of one), and the router never substitutes a key outside the chain. Do not pass `--allow-candidates` to an episode run: it lets unpinned candidate models into the profile chains.
- **Free only for now** (decision D-032): run with `--free-only`, and never write a grant into `production/authorizations.json` yourself.
- **One GPU job at a time.** Check `C:/project/vyora-lab/GPU_LOCK.txt`, and never stop a process you did not start. Never delete the lock by hand: `python production/dp.py gpu-unlock --stale` removes it only when its owner process is dead.
- **Characters are fictional adults** (18+, anyone shown sensually 25+). No real likeness, and licensed or self-made voices only.
- **Never invent a number, price or licence.** Unknown is `null` with a note.
