/**
 * Quality review board (S26) and technical QC (S21, gate G5). Schemas: ../quality.ts. Conventions: ../../README.md.
 * Draft takes are made in studio, character checks in characters, model benchmarks (A43) in ai.
 */
import { AiRunSchema } from '../ai';
import { idParams, pageOf } from '../common';
import {
  AcceptQualityDraftRequestSchema,
  CreateQualityMasterRequestSchema,
  CreateQualityReviewRequestSchema,
  ListQcReportsQuerySchema,
  ListQualityMastersQuerySchema,
  ListQualityQueueQuerySchema,
  ListQualityReviewsQuerySchema,
  QcChecklistSchema,
  QcReportSchema,
  QualityBoardSchema,
  QualityCardSchema,
  QualityMasterSchema,
  QualityReviewSchema,
  QualityRubricSchema,
  RunQualityReviewRequestSchema,
  SetQcChecklistRequestSchema,
  StartQcRequestSchema,
  StartQualityPremiumRequestSchema,
} from '../quality';
import { defineRoutes } from '../route';
import { RenderJobSchema } from '../studio';

const READ = { permission: 'studio.project.read' } as const;
const DECIDE = { permission: 'quality.review.decide' } as const;
const GENERATE = { permission: 'studio.generate' } as const;

/** What any route that starts paid generation can answer (../ai.ts). */
const SPEND_ERRORS = [
  'BUDGET_NOT_SET',
  'BUDGET_EXCEEDED',
  'GENERATION_LIMIT_REACHED',
  'MODEL_NOT_ELIGIBLE',
  'PROMPT_BLOCKED',
  'INTEGRATION_AWAITING_CONFIGURATION',
] as const;

export const qualityRoutes = defineRoutes('quality', {
  // ---- review board (S26) ----
  getRubric: {
    method: 'GET',
    path: '/studio/quality-rubric',
    auth: READ,
    description: 'Criteria, weights and pass marks in use',
    response: QualityRubricSchema,
  },
  listQueue: {
    method: 'GET',
    path: '/studio/quality-queue',
    auth: READ,
    description: 'Shots of all projects that wait for a decision',
    query: ListQualityQueueQuerySchema,
    response: pageOf(QualityCardSchema),
  },
  getBoard: {
    method: 'GET',
    path: '/studio/episodes/:episodeId/quality-board',
    auth: READ,
    description: 'Five stages of an episode with cost, estimate and cards',
    params: idParams('episodeId'),
    response: QualityBoardSchema,
  },
  listReviews: {
    method: 'GET',
    path: '/studio/quality-reviews',
    auth: READ,
    description: 'Review history of a shot, a scene or an episode',
    query: ListQualityReviewsQuerySchema,
    response: pageOf(QualityReviewSchema),
  },
  createReview: {
    method: 'POST',
    path: '/studio/quality-reviews',
    auth: DECIDE,
    description: 'Pass, send back or fix in post, with the scorecard of a person. Starts no paid job',
    body: CreateQualityReviewRequestSchema,
    response: QualityReviewSchema,
    status: 201,
    idempotent: true,
    audited: true,
    errors: ['APPROVAL_VOID', 'INVALID_STATE'],
  },
  getReview: {
    method: 'GET',
    path: '/studio/quality-reviews/:reviewId',
    auth: READ,
    description: 'One review with its scores',
    params: idParams('reviewId'),
    response: QualityReviewSchema,
  },
  runReview: {
    method: 'POST',
    path: '/studio/episodes/:episodeId/automatic-reviews',
    auth: GENERATE,
    description: 'Let the automated reviewer judge waiting shots. Uncertain results go to a person',
    params: idParams('episodeId'),
    body: RunQualityReviewRequestSchema,
    response: AiRunSchema,
    idempotent: true,
    rateLimit: 'generation',
    errors: [...SPEND_ERRORS, 'INVALID_STATE'],
  },
  startPremium: {
    method: 'POST',
    path: '/studio/episodes/:episodeId/premium-batch',
    auth: { permission: 'quality.premium.start' },
    description:
      'Generate premium takes of shots that passed the director review, or failed premium takes again',
    params: idParams('episodeId'),
    body: StartQualityPremiumRequestSchema,
    response: AiRunSchema,
    idempotent: true,
    rateLimit: 'generation',
    errors: [...SPEND_ERRORS, 'GATE_NOT_PASSED', 'INVALID_STATE'],
  },
  acceptDraft: {
    method: 'POST',
    path: '/studio/shots/:shotId/accept-draft',
    auth: DECIDE,
    description: 'Use a draft take in the final film, with a reason',
    params: idParams('shotId'),
    body: AcceptQualityDraftRequestSchema,
    response: QualityCardSchema,
    audited: true,
    errors: ['INVALID_STATE'],
  },

  // ---- mastering and technical QC (S21, G5) ----
  listMasters: {
    method: 'GET',
    path: '/studio/episodes/:episodeId/masters',
    auth: READ,
    description: 'Delivery files of an episode, newest first',
    params: idParams('episodeId'),
    query: ListQualityMastersQuerySchema,
    response: pageOf(QualityMasterSchema),
  },
  createMaster: {
    method: 'POST',
    path: '/studio/episodes/:episodeId/masters',
    auth: GENERATE,
    description: 'Render the delivery file and run G5 on it. Refused while a shot is open',
    params: idParams('episodeId'),
    body: CreateQualityMasterRequestSchema,
    response: QualityMasterSchema,
    status: 202,
    idempotent: true,
    rateLimit: 'generation',
    errors: ['GATE_NOT_PASSED', 'VERSION_CONFLICT', 'INVALID_STATE'],
  },
  startQc: {
    method: 'POST',
    path: '/studio/episodes/:episodeId/qc-runs',
    auth: GENERATE,
    description: 'Run the checks of BR-1010 again',
    params: idParams('episodeId'),
    body: StartQcRequestSchema,
    response: RenderJobSchema,
    status: 202,
    idempotent: true,
    rateLimit: 'generation',
    errors: ['INVALID_STATE'],
  },
  listQcReports: {
    method: 'GET',
    path: '/studio/episodes/:episodeId/qc-reports',
    auth: { permission: ['studio.project.read', 'localization.approve', 'content.publish', 'content.edit'] },
    description: 'QC reports, newest first',
    params: idParams('episodeId'),
    query: ListQcReportsQuerySchema,
    response: pageOf(QcReportSchema),
  },
  getQcReport: {
    method: 'GET',
    path: '/studio/qc-reports/:qcReportId',
    auth: { permission: ['studio.project.read', 'localization.approve', 'content.publish', 'content.edit'] },
    description: 'One QC report with values, limits and places',
    params: idParams('qcReportId'),
    response: QcReportSchema,
  },
  getQcChecklist: {
    method: 'GET',
    path: '/studio/episodes/:episodeId/qc-checklist',
    auth: READ,
    description: 'Checks that only a person can do, for the current master',
    params: idParams('episodeId'),
    response: QcChecklistSchema,
  },
  setQcChecklist: {
    method: 'PUT',
    path: '/studio/episodes/:episodeId/qc-checklist',
    auth: DECIDE,
    description: 'Tick or untick the human checks',
    params: idParams('episodeId'),
    body: SetQcChecklistRequestSchema,
    response: QcChecklistSchema,
    audited: true,
    errors: ['APPROVAL_VOID'],
  },
});
