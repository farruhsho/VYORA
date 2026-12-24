/**
 * The API of the video studio: three domains, imported per domain so the bundle does not pull the whole route table. Every
 * call goes to our own `/api` origin; ComfyUI is never called from the browser (spec 1.3, 1.4).
 */
import type { AiTaskType } from '@platform/contracts';
import { aiRoutes } from '@platform/contracts/dist/routes/ai.routes';
import { mediaRoutes } from '@platform/contracts/dist/routes/media.routes';
import { studioRoutes } from '@platform/contracts/dist/routes/studio.routes';
import { apiFor } from '@/lib/api/client';

export const api = apiFor({ ai: aiRoutes, studio: studioRoutes, media: mediaRoutes });

export type JobFilter = {
  projectId?: string;
  shotId?: string;
  status?: string;
};

/** Query keys. Everything of the studio starts with `video-studio`, so one invalidation refreshes the kit. */
export const keys = {
  all: ['video-studio'] as const,
  modelOptions: (taskType: AiTaskType, projectId?: string) =>
    ['video-studio', 'model-options', taskType, projectId ?? null] as const,
  models: (taskType?: AiTaskType) => ['video-studio', 'models', taskType ?? null] as const,
  providers: () => ['video-studio', 'providers'] as const,
  routing: () => ['video-studio', 'routing'] as const,
  estimates: () => ['video-studio', 'estimate'] as const,
  estimate: (body: unknown) => ['video-studio', 'estimate', body] as const,
  jobs: (filter: JobFilter) => ['video-studio', 'jobs', filter] as const,
  job: (jobId: string) => ['video-studio', 'job', jobId] as const,
  takes: (shotId: string) => ['video-studio', 'takes', shotId] as const,
  accessUrl: (assetId: string) => ['video-studio', 'access-url', assetId] as const,
  queue: () => ['video-studio', 'queue'] as const,
  limits: () => ['video-studio', 'limits'] as const,
  /** One shot, and the lists of the shots of an episode: the board reads them, the clip form writes them. */
  shot: (shotId: string) => ['video-studio', 'screens', 'shot', shotId] as const,
  shotLists: () => ['video-studio', 'screens', 'shots'] as const,
  /** `connection`: the provider with its address and keys. Outside of `all`, so finishing a take does not test it again. */
  providerTest: (connection: string) => ['studio-provider-test', connection] as const,
  // Two things that never change. They stand outside of `all`, so finishing a take does not load every picture again.
  asset: (assetId: string) => ['studio-asset', assetId] as const,
  jobPrompt: (jobId: string) => ['studio-job-prompt', jobId] as const,
};
