# Planner brief: one scene of «РАНГ: ПЕПЕЛ» (planner track of the 2026-12 film benchmark)

Every planner (P1 Qwen4-Max hosted, P2 Qwen4-35B-A3B hosted, P3 Qwen4-35B-A3B local GGUF when it fits) gets
exactly the text below the line, with `{scene}` replaced by `dialogue`, `action` or `wide`, followed by these fields
of that scene from `scenes.json`: `screenplay`, `characters` (look, wardrobe, identity marks, age), `location`,
`targetSec` and `common.style`. tools/make_planner_briefs.py writes that text to `planner_briefs/<scene>.md`; the
runner sends it as the user message. Planners do **not** see `prompts` or `shotList`: those are what they have to
write. The existing plan P0 (the control) is in `plans_P0/<scene>.json`. Temperature: the provider default. Output:
at most 8000 tokens, thinking included. One call per scene, no retries for a better answer (a failed call, or an
answer that is not valid JSON for plan.schema.json, is recorded as failed).
---

You are the director of photography of a vertical (9:16) live-action dark fantasy series. The look is cinematic and
photoreal, never flat or illustrative. All characters are fictional adults; describe nobody as resembling a real person.

Plan scene **{scene}** as 1 to 3 shots that together last about `targetSec` seconds. For each shot write:
- `seconds`, `framing`, `camera` (one move, plain words), `action` (what the viewer sees, in order);
- `speaker` and `lineRu` if someone speaks on camera (the Russian line exactly as given, or null);
- `keyframePrompt`: an English prompt for an image model that draws the first frame **in the middle of the action**,
  with the characters' look and wardrobe copied word for word from the fields below, the location, and the style
  sentence word for word at the end;
- `motionPrompt`: an English prompt for an image-to-video model: the action first, the reaction of others second,
  the camera last. Say what you want; do not list what you do not want.

For a speaking close-up: the first frame has the lips closed, the face near-frontal and 280-320 px wide in a 704-px
wide frame (upper half of the picture).

Answer with one JSON object only, matching `production/benchmarks/2026-12-film/plan.schema.json`:
`{"scene": "...", "planner": "...", "model": "...", "shots": [...], "notes": "..."}`.
