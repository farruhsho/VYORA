"""decision_gate.py: write the question of one open founder decision so the runner can stop on it.

Usage: python -I production/jobs/rang-pepel/decision_gate.py <decision-number> <out.json>

The task that runs this has a human check. Approving it means the founder chose the option that lets the
dependent job run; rejecting it keeps the dependent job blocked for good (the runner never runs a task whose
dependency was rejected). Standard library only; writes only <out.json>.
"""
import json
import os
import sys

QUESTIONS = {
    "1": {
        "title": "Mira's brooch: four leaves or one?",
        "bible": "docs/series/rang-pepel/CHARACTER_BIBLE.md, section 7, open decision 1",
        "approveMeans": "the founder chose ONE silver leaf matching the hand mark: the job mira-brooch may make candidates",
        "rejectMeans": "four leaves stay (as in the locked front.png and cast.json): crop the brooch from front.png for "
                       "props/brooch.png by hand; mira-brooch never runs",
    },
}


def main(argv):
    if len(argv) != 2 or argv[0] not in QUESTIONS:
        print(__doc__.strip())
        return 2
    out = argv[1]
    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    tmp = out + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(dict(QUESTIONS[argv[0]], decision=argv[0]), f, ensure_ascii=False, indent=2)
        f.write("\n")
    os.replace(tmp, out)
    print("decision", argv[0], "question written to", out)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
