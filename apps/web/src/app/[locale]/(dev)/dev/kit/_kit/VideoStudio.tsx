'use client';

import type { AiJobSummary, AiResult, GenerationJobStatus } from '@platform/contracts';
import { PROMPT_SUFFIX, lintPrompt } from '@platform/contracts/dist/video-studio';
import { useState } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Dropzone } from '@/components/ui/Dropzone';
import { modelView, type AiModelOption } from '@/features/video-studio/logic';
import { useStudioI18n } from '@/features/video-studio/messages';
import { ModelBadges } from '@/features/video-studio/ModelCatalog';
import { TakeCard } from '@/features/video-studio/TakeCard';
import { Row, Section } from './Section';

/**
 * The shared video-studio kit without the network: take cards in every job state, model badges, lint chips and the
 * dropzone. The Composer, Stage, Queue and Catalogue read the API and are shown on the studio pages.
 */

const AT = '2026-12-20T09:00:00.000Z';
const STATES: GenerationJobStatus[] = [
  'QUEUED',
  'SUBMITTING',
  'RUNNING',
  'SUCCEEDED',
  'FAILED_NEEDS_REVIEW',
  'UNKNOWN_NEEDS_RECONCILE',
  'BLOCKED_BUDGET',
  'REJECTED_SAFETY',
  'CANCELLED',
];

function demoJob(status: GenerationJobStatus, index: number): AiJobSummary {
  return {
    id: `kit-job-${index}`,
    taskType: 'VIDEO_GENERATION',
    status,
    priority: 5,
    label: 'Shot 1.2',
    projectId: 'kit',
    episodeId: null,
    sceneId: null,
    shotId: null,
    characterId: null,
    campaignId: null,
    localizationJobId: null,
    selectedModelId: null,
    modelKey: 'wan22.ti2v5b',
    qualityStage: 'DRAFT',
    attemptCount: 1,
    maxAttempts: 3,
    progressPct: null,
    estimateMicrosUsd: 0,
    reservedMicrosUsd: 0,
    actualCostMicrosUsd: 0,
    safetyStatus: 'PENDING',
    errorClass: status === 'FAILED_NEEDS_REVIEW' ? 'PROVIDER_CAPACITY' : null,
    errorCode: null,
    errorMessage: status === 'REJECTED_SAFETY' ? 'policy' : null,
    requestedBy: null,
    isTest: index === 3,
    queuedAt: AT,
    startedAt: status === 'RUNNING' ? new Date(Date.now() - 72_000).toISOString() : null,
    nextAttemptAt: null,
    finishedAt: null,
    cancelRequestedAt: null,
  };
}

const RESULT = {
  id: 'kit-result',
  jobId: 'kit-job-3',
  kind: 'VIDEO',
  asset: null,
  text: null,
  json: null,
  durationMs: 3040,
  width: 704,
  height: 1280,
  seed: '2',
  safetyStatus: 'PASSED',
  isSelected: true,
  qualityRating: null,
  createdAt: AT,
} as unknown as AiResult;

const LOCAL: AiModelOption = {
  modelId: 'kit-wan',
  key: 'wan22.ti2v5b',
  providerName: 'Local OSS (ComfyUI)',
  modelFamily: 'Wan 2.2 TI2V-5B',
  version: '2.2-5b',
  eligible: true,
  exclusionReasons: [],
  isRecommended: true,
  routingScore: null,
  estimateMicrosUsd: 0,
  qualityRatingAvg: null,
  qualityRatingCount: 0,
  p50LatencyMs: null,
  errorRate24h: null,
  circuit: 'CLOSED',
  capabilities: {
    selfHosted: true,
    supports9x16: true,
    durationSec: { min: 1, max: 5 },
    license: 'Apache-2.0',
  },
};
const MODELS: AiModelOption[] = [
  LOCAL,
  {
    ...LOCAL,
    modelId: 'kit-a14b',
    modelFamily: 'Wan 2.2 A14B',
    eligible: false,
    isRecommended: false,
    exclusionReasons: ['MODEL_DISABLED'],
  },
  {
    ...LOCAL,
    modelId: 'kit-seedance',
    providerName: 'ByteDance',
    modelFamily: 'Seedance 1.0 Pro',
    eligible: false,
    isRecommended: false,
    estimateMicrosUsd: null,
    exclusionReasons: ['PROVIDER_NOT_CONFIGURED', 'BUDGET_NOT_RESERVABLE'],
    capabilities: { supports9x16: true },
  },
];

const LINT_SAMPLE = `Tears roll down her cheeks, no smile. ${PROMPT_SUFFIX}`;

export function VideoStudio() {
  const { s, sKey } = useStudioI18n();
  const [picked, setPicked] = useState<string | null>(null);
  const lint = lintPrompt({ prompt: LINT_SAMPLE, mode: 'VIDEO', hasFirstFrame: false });

  return (
    <Section id="video-studio" title={s('kit.title')}>
      <p className="px-4 text-body-md text-fg-muted md:px-8">{s('kit.network')}</p>

      <h3 className="px-4 type-title-lg md:px-8">{s('kit.takes')}</h3>
      <div className="grid grid-cols-2 gap-3 px-4 sm:grid-cols-3 md:px-8 lg:grid-cols-5">
        {STATES.map((status, index) => (
          <TakeCard
            key={status}
            job={demoJob(status, index)}
            result={status === 'SUCCEEDED' ? RESULT : null}
            takeNo={index + 1}
            position={status === 'QUEUED' ? 2 : null}
            etaSec={100}
            onCancel={() => undefined}
            onRetry={() => undefined}
          />
        ))}
      </div>

      <h3 className="px-4 type-title-lg md:px-8">{s('kit.models')}</h3>
      <div className="grid gap-3 px-4 md:px-8">
        {MODELS.map((option) => {
          const view = modelView(option);
          return (
            <div key={option.modelId} className="grid gap-1 rounded-card border border-line p-3">
              <span className="text-label-lg">{view.name}</span>
              <ModelBadges view={view} />
              {view.reasons.map((reason) => (
                <span key={reason} className="text-caption text-fg-muted">
                  {s(reason)}
                </span>
              ))}
            </div>
          );
        })}
      </div>

      <h3 className="px-4 type-title-lg md:px-8">{s('kit.composer')}</h3>
      <Row>
        <code className="text-caption text-fg-muted">{LINT_SAMPLE}</code>
      </Row>
      <Row>
        {lint.map((finding) => (
          <Badge
            key={finding.ruleId}
            variant={finding.severity === 'error' ? 'danger' : 'warning'}
            label={sKey(finding.messageKey)}
          />
        ))}
      </Row>

      <h3 className="px-4 type-title-lg md:px-8">{s('kit.dropzone')}</h3>
      <div className="grid max-w-md gap-2 px-4 md:px-8">
        <Dropzone
          label={s('kit.dropzoneLabel')}
          hint={s('frames.uploadHint', { mb: 20 })}
          accept={['image/png', 'image/jpeg', 'image/webp']}
          maxBytes={20 * 1024 * 1024}
          onFiles={(files) => setPicked(files[0]?.name ?? null)}
        />
        {picked && <span className="text-caption text-fg-muted">{picked}</span>}
      </div>
    </Section>
  );
}
