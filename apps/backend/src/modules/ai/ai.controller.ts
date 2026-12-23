import { routes } from '@platform/contracts';
import { Controller } from '@nestjs/common';
import type { UserActor } from '../../kernel/context/actor';
import { ContextService, CurrentUser } from '../../kernel/context/request-context';
import { Input, Route, type RouteInput } from '../../kernel/http/route.decorator';
import { AiAdminService } from './ai-admin.service';
import { AiGatewayService } from './ai-gateway.service';
import { AiQueriesService } from './ai-queries.service';
import { AiSpendLimitsService } from './ai-spend-limits.service';

const { ai } = routes;

/** The studio side of the AI gateway (spec 9.7). Every start goes through the two-step estimate. */
@Controller()
export class AiController {
  constructor(
    private readonly gateway: AiGatewayService,
    private readonly queries: AiQueriesService,
    private readonly context: ContextService,
  ) {}

  @Route(ai.listModelOptions)
  listModelOptions(
    @CurrentUser() user: UserActor,
    @Input() { query }: RouteInput<typeof ai.listModelOptions>,
  ) {
    return this.queries.modelOptions(user, query);
  }

  @Route(ai.createEstimate)
  async createEstimate(
    @CurrentUser() user: UserActor,
    @Input() { body }: RouteInput<typeof ai.createEstimate>,
  ) {
    return this.gateway.estimate(user, await this.gateway.commandOf(body.items, {}));
  }

  /** Without a token: the estimate. With the token of that estimate: the jobs, one per take. */
  @Route(ai.createJobs, { keyStore: 'generation_jobs' })
  async createJobs(@CurrentUser() user: UserActor, @Input() { body }: RouteInput<typeof ai.createJobs>) {
    const { key } = this.context.idempotency();
    const cmd = await this.gateway.commandOf(body.items, body);
    return this.gateway.run(user, cmd, key);
  }

  @Route(ai.listJobs)
  listJobs(@CurrentUser() user: UserActor, @Input() { query }: RouteInput<typeof ai.listJobs>) {
    return this.queries.listJobs(user, query);
  }

  @Route(ai.getJob)
  getJob(@CurrentUser() user: UserActor, @Input() { params }: RouteInput<typeof ai.getJob>) {
    return this.queries.getJob(user, params.jobId);
  }

  @Route(ai.cancelJob)
  async cancelJob(
    @CurrentUser() user: UserActor,
    @Input() { params, body }: RouteInput<typeof ai.cancelJob>,
  ) {
    await this.gateway.cancel(user, params.jobId, body.reason);
    return this.queries.getJob(user, params.jobId);
  }

  /** The key is stored with the retry: a repeat must not buy another take, whatever became of the first one. */
  @Route(ai.retryJob, { keyStore: 'staff_operations' })
  retryJob(@CurrentUser() user: UserActor, @Input() { params, body }: RouteInput<typeof ai.retryJob>) {
    return this.gateway.retry(user, params.jobId, body);
  }

  @Route(ai.listBudgets)
  listBudgets(@CurrentUser() user: UserActor, @Input() { query }: RouteInput<typeof ai.listBudgets>) {
    return this.queries.listBudgets(user, query);
  }
}

/** Super Admin read views of the registry and the queue, the free connection test, and the owner's spending limits. */
@Controller()
export class AiAdminController {
  constructor(
    private readonly admin: AiAdminService,
    private readonly limits: AiSpendLimitsService,
  ) {}

  /** Owner only (`ai.budget.edit`): what paid models may cost per day and per month. */
  @Route(ai.setBudget, { keyStore: 'staff_operations' })
  setBudget(@CurrentUser() user: UserActor, @Input() { body }: RouteInput<typeof ai.setBudget>) {
    return this.limits.set(user, body);
  }

  @Route(ai.listAdapters)
  listAdapters() {
    return this.admin.listAdapters();
  }

  @Route(ai.listProviders)
  listProviders(@Input() { query }: RouteInput<typeof ai.listProviders>) {
    return this.admin.listProviders(query);
  }

  @Route(ai.getProvider)
  getProvider(@Input() { params }: RouteInput<typeof ai.getProvider>) {
    return this.admin.getProvider(params.providerId);
  }

  @Route(ai.testProvider)
  testProvider(@Input() { params }: RouteInput<typeof ai.testProvider>) {
    return this.admin.testProvider(params.providerId);
  }

  @Route(ai.listModels)
  listModels(@Input() { query }: RouteInput<typeof ai.listModels>) {
    return this.admin.listModels(query);
  }

  @Route(ai.getModel)
  getModel(@Input() { params }: RouteInput<typeof ai.getModel>) {
    return this.admin.getModel(params.modelId);
  }

  @Route(ai.listModelPrices)
  listModelPrices(@Input() { params }: RouteInput<typeof ai.listModelPrices>) {
    return this.admin.listModelPrices(params.modelId);
  }

  @Route(ai.listRouting)
  listRouting(@Input() { query }: RouteInput<typeof ai.listRouting>) {
    return this.admin.listRouting(query);
  }

  @Route(ai.getQueue)
  getQueue() {
    return this.admin.queue();
  }
}
