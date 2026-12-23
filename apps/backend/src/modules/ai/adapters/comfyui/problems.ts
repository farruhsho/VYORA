/**
 * What is wrong with a job before it reaches ComfyUI (spec 9.6): the shared prompt lint of
 * `@platform/contracts/dist/video-studio` (warnings, never blocking) plus the hard errors the server rejects with
 * INVALID_INPUT (sizes, frames, refs, an unsupported model or input).
 */
import {
  lintPrompt,
  recipeErrors,
  type LintFinding as ContractLintFinding,
} from '@platform/contracts/dist/video-studio';
import type { AdapterJobInput, LintFinding } from '../adapter.types';

export {
  lintPrompt,
  recipeErrors,
  PROMPT_SUFFIX,
  RECIPE,
  stripPresetMarkers,
} from '@platform/contracts/dist/video-studio';

/** The graphs this adapter can build. */
export type ComfyGraphKind = 'klein' | 'wan5b';

/** Which graph serves a registry model key (production/models/registry.json), or null when none does. */
export function graphKindFor(modelKey: string): ComfyGraphKind | null {
  const key = modelKey.toLowerCase();
  if (/(^|\.)flux2@klein-4b/.test(key)) return 'klein';
  if (/(^|\.)wan@2\.2-ti2v-5b/.test(key)) return 'wan5b';
  return null;
}

export interface Problems {
  warnings: LintFinding[];
  errors: LintFinding[];
}

const error = (ruleId: string): LintFinding => ({
  ruleId,
  severity: 'error',
  messageKey: `studio.lint.${ruleId}`,
});

const plain = (f: ContractLintFinding): LintFinding => ({
  ruleId: f.ruleId,
  severity: f.severity,
  messageKey: f.messageKey,
  ...(f.fixPresetId ? { fixPresetId: f.fixPresetId } : {}),
});

export function problems(input: AdapterJobInput): Problems {
  const kind = graphKindFor(input.modelKey);
  const video = input.taskType === 'VIDEO_GENERATION';
  const errors: LintFinding[] = [];

  if (!kind) errors.push(error('model-unsupported'));
  else if (kind === 'wan5b' && !video) errors.push(error('task-unsupported'));
  else if (kind === 'klein' && input.taskType !== 'IMAGE_GENERATION') errors.push(error('task-unsupported'));

  if (kind === 'wan5b') {
    if (input.frames == null) errors.push(error('frames-missing'));
    // Wan 5B takes one start image and no references.
    if (input.refs.length > 0) errors.push(error('refs-unsupported'));
  }
  if (kind === 'klein' && input.startImage) errors.push(error('first-frame-unsupported'));

  errors.push(
    ...recipeErrors({
      width: input.width,
      height: input.height,
      frames: video ? input.frames : null,
      refCount: input.refs.length,
    }).map(plain),
  );
  if (!Number.isInteger(input.seed) || input.seed < 0) errors.push(error('seed-invalid'));
  if (!input.prompt.trim()) errors.push(error('prompt-empty'));

  const warnings = lintPrompt({
    prompt: input.prompt,
    negativePrompt: input.negativePrompt,
    mode: video ? 'VIDEO' : 'IMAGE',
    hasFirstFrame: !!input.startImage,
    cfg: typeof input.recipe.cfg === 'number' ? input.recipe.cfg : 1,
    frames: video ? input.frames : null,
  }).map(plain);

  return { warnings, errors };
}
