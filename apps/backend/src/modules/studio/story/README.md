# Studio story subset (W4-2, WP-3)

`StudioStoryModule` binds these `studio.*` routes: `listProjects`, `createProject`, `getProject`, `listEpisodes`,
`createEpisodes`, `getPipeline`, `getScript`, `saveScriptDraft`, `createScriptVersion`, `listScenes`, `createScene`,
`getScene`, `updateScene`, `deleteScene`, `keepStaleScene` and `decideGate`.

Every route finds its project through `ProjectsService.requireProject` in studio-core. A project of other people answers
404. A person with the `any` scope (the owner role) sees every project.

## Sandbox convention (for WP-6, `/studio/generate`)

The contract has no project kind, no slug and no sandbox filter. The sandbox is therefore an ordinary project with a
reserved title:

- **Title:** `sandbox-<userId>`, with the caller's own user id in lower case (`sandboxTitle(userId)` in `sandbox.ts`).
- **Find or create it** with `studio.createProject`, body `{ title: 'sandbox-<userId>', originalLanguageCode: 'ru',
  publishable: false }`. If the sandbox already exists, the call answers with that project. There is one sandbox per
  person, even when two tabs open the generator at the same time. Use a new `Idempotency-Key` on each call.
- **Find it without creating it:** `studio.listProjects?q=sandbox-<userId>&ownerId=<userId>`.
- **The board never lists sandboxes.** `listProjects` leaves out every project whose title starts with `sandbox-`
  (any letter case) and that is not publishable, unless `q` itself starts with `sandbox-`. This holds for the owner
  role too, who otherwise sees every project.
- **Letter case does not matter.** A sandbox is stored under the lower-case title `sandboxTitle(userId)`, and the
  lookup ignores case, so `Sandbox-<UPPER-CASE id>` finds the same project.
- **The server enforces these rules:**
  - Any title that starts with `sandbox-` and does not name the caller is refused with `VALIDATION_FAILED`.
  - `publishable: true` on a sandbox is refused.
  - A sandbox is always `publishable = false`.
  - A sandbox has no story: `createEpisodes`, `saveScriptDraft`, `createScriptVersion`, `createScene` and `decideGate`
    answer `INVALID_STATE` with `currentState: 'SANDBOX'`. Nothing in a sandbox can reach a publication gate.
- **Display:** show «Песочница — {displayName}» to people. Never show the reserved title.

## Script draft and versions

There is no table for drafts. The draft is the `script_versions` row numbered `scripts.current_version_no + 1`, with
status `DRAFT`. It is the only version row that can change.

- `revision` is the millisecond of the last save, or 0 before the first save. A save that sends an older revision gets
  `VERSION_CONFLICT` with `currentVersion` set to the current revision.
- `createScriptVersion` freezes the draft:
  - the row becomes immutable;
  - its status becomes `IN_REVIEW`;
  - `current_version_no` rises.

  Only a frozen version can go to G1.
- The free checks are:
  - a speaker who is not a character of the project;
  - a location that is not in the project;
  - a runtime outside 50 to 120 % of the project target.

  All checks are `WARNING`. `overrideScriptCheck` is not bound, so none of them blocks G1.
- `brief` holds only the target runtime of the project, because `setScriptBrief` is not bound.

## Messages are codes

`generationBlockers`, `staleReasons` and the `missing` lists of gate chips hold stable codes, never English sentences
(`story-messages.ts`). A message is `CODE` or `CODE:argument`; everything after the first colon is the argument. The web
renders it with the i18n key `studioScreens.storyMessages.<CODE>` and passes the argument as `{value}`. The keys (WP-7
owns the web messages; ru text suggested):

| Code | Where | ru |
|---|---|---|
| `SCRIPT_NOT_FROZEN` (optional argument: episode number) | G1 chip `missing` | «Напишите сценарий и зафиксируйте версию» / «Эпизод {value}: …» |
| `SCRIPT_NOT_APPROVED` | `generationBlockers` | «Сначала утвердите версию сценария этой сцены (G1)» |
| `IDENTITY_NOT_LOCKED:<name>` | `generationBlockers` | «Сначала закрепите внешность: {value} (G2)» |
| `SCENE_STALE` | `generationBlockers`, `staleReasons`, G4 `missing` | «Сцена изменилась после съёмки: оставьте дубли или переснимите» |
| `SCRIPT_VERSION_SUPERSEDED:<n>` | `staleReasons` | «Снято по сценарию v{value}; утверждена другая версия» |
| `NO_SHOTS` | G4 `missing` | «В сцене нет шотов» |
| `NO_SELECTED_TAKE:<shotNumber>` | G4 `missing` | «Шот {value}: выберите дубль» |
| `TEST_TAKE:<shotNumber>` | G4 `missing` | «Шот {value}: выбран тестовый дубль — он не проходит гейт» |

An episode created without a title gets «Эпизод N» (or the word of its language, `defaultEpisodeTitle`), and a film
gets the project title.

## Gates

`decideGate` handles two gates through `GatesService.decide`. It records the decision, voids the older one, writes the
audit row `studio.gate.decide` and refuses self-approval while `studio.allow_self_approval` is off.

- **G1 (`SCRIPT_VERSION`):**
  - `artifactId` is a frozen script version and `artifactVersion` is its number.
  - Its makers are everyone who saved it or froze it: each person who saves a draft gets one audit row
    `studio.script.save` (not one per autosave), and freezing writes `studio.script.freeze`. None of them may approve
    it. `createdBy` stays the last person who saved the draft; freezing does not change it.
  - On approval, the version becomes `APPROVED` and `scripts.approved_version_no` is set.
  - An older approved version becomes `SUPERSEDED`, and `GatesService.artifactChanged` voids its G1.
  - `StoryCarryOver` then brings the board to the new version, in the same transaction. A shot whose words and length are
    the same goes over as the row it is, with its takes, its chosen take, its prompt with the actors and its references. A
    scene that keeps a shot stays the same scene, so its G4 holds while its output is the same. Scenes and shots that a
    person added go along, behind those of the script. A shot whose words changed stays with the old version when somebody
    worked on it, and is deleted when it is nothing but the old words. The board of the web adds what the new version still
    lacks. Audit: `studio.script.carry_over`.
- **G4 (`SCENE`):**
  - `artifactId` is a scene and `artifactVersion` is `scene.version`.
  - The hash covers the scene version and the selected take of every shot (`sceneOutputHash` in `story-artifacts.ts`).
  - Approval covers the whole scene or nothing. It needs at least one shot, and every shot needs a selected take
    (`INVALID_STATE` `NO_SELECTED_TAKE`). A selected test take (its job or asset is `is_test`, for example from
    `dev-mock`) is refused with `INVALID_STATE` `TEST_TAKE` (spec rule 2). Approval is refused while the scene is
    `STALE`. Rejecting or requesting changes stays possible in every case.
  - The chip reads `READY` only when nothing is missing (`sceneGateSubject` in `story-artifacts.ts`, the same rule as
    the gate service). Its `missing` list names each shot without a take and each test take.
- **Other gates:** G3 answers `GATE_NOT_PASSED` with `{ gate: 'G3_STORYBOARD' }`. The contract fixes the message, so
  the gate in `details` is the explanation.
- **Artifact sources:** this module registers `SCRIPT_VERSION` and `SCENE` with `ArtifactSources`. No other module may
  register them.
- **For the shots module (WP-4):** before `selectTake` changes the selection, call
  `GatesService.artifactChanged(tx, (await sceneOutputRef(tx, sceneId))!)`, importing it from
  `../story/story-artifacts`. This voids the G4 approval of the old selection. Do not register an `ArtifactDependant`
  for `SCENE` that marks shots stale; selecting a take must not make them stale.
- **G1 check in the shots module:** call `GatesService.isApproved(tx, 'G1_SCRIPT', scriptVersionRef(...))` on
  `scene.scriptVersionId`.

## Scene edits

`updateScene` compares the hash of the scene fields, cast and references. If the update changes nothing, nothing
happens. If it changes something:

- the scene version rises;
- shots in `GENERATED` or `SELECTED` become `STALE`, and so does the scene;
- `GatesService.artifactChanged` voids the G4 approval of the old output.

Nothing regenerates.

`keepStaleScene` needs a reason of at least 10 characters and is audited as `studio.scene.keep_stale`. It puts the
shots back to `SELECTED` or `GENERATED`. G4 must then be decided again.

The contract fields `lighting` and `audioRequirements` have no column. Sending a non-null value is refused with
`VALIDATION_FAILED`, and they always read as `null`.

`updateScene` with a real change, and `deleteScene`, are refused with `INVALID_STATE` `GENERATING` while a job of the
scene or its shots is unfinished. A take that is still being made was asked for with the old scene, so it could not
arrive later as a fresh take of the new version. Saving the same values again is still allowed. The takes of a
deleted scene stay in the media library.

## Pipeline counts

`getPipeline` returns stage runs, the G1 chip and one G4 chip per scene. The service also counts, from the database rows:

- `scenes`;
- `staleScenes`;
- `shots`;
- `shotsWithKey` (a `FIRST_FRAME` reference);
- `shotsWithTakes` (a VIDEO result);
- `shotsSelected`.

`StudioPipelineSchema` has no field for these counts, so the response filter drops them. They reach the client once
the contract adds:

```ts
counts: z.object({
  scenes: z.int(), staleScenes: z.int(), shots: z.int(),
  shotsWithKey: z.int(), shotsWithTakes: z.int(), shotsSelected: z.int(),
}),
```

to `StudioPipelineSchema` in `packages/contracts/src/studio.ts`. This is an orchestrator change. After it, drop the
`PipelineView` type in `story-episodes.service.ts` (return `StudioPipeline`), and let the int spec read the counts from
`getPipeline` over HTTP instead of the `pipelineCounts` helper.
