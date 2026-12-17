import { routes, type LegalDocType } from '@platform/contracts';
import { Controller, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import type { Actor, UserActor } from '../../kernel/context/actor';
import { ContextService, CurrentActor, CurrentUser } from '../../kernel/context/request-context';
import { CookieService } from '../../kernel/http/cookies';
import { Input, Route, type RouteInput } from '../../kernel/http/route.decorator';
import { iso } from '../../kernel/util/time';
import { ConsentsService } from './consents.service';
import { DataRequestsService } from './data-requests.service';
import { GuestMergeService } from './guest-merge.service';
import { LegalService } from './legal.service';
import { ProfilesService } from './profiles.service';
import { UsersService } from './users.service';

const api = routes.users;
const DOCUMENTS = {
  terms: 'TERMS',
  privacy: 'PRIVACY',
  guidelines: 'COMMUNITY_GUIDELINES',
  licenses: 'OPEN_SOURCE_LICENSES',
  'creator-terms': 'CREATOR_TERMS',
  'coin-refunds': 'COIN_REFUND_POLICY',
} as const satisfies Record<string, LegalDocType>;

@Controller()
export class UsersController {
  constructor(
    private readonly context: ContextService,
    private readonly cookies: CookieService,
    private readonly profiles: ProfilesService,
    private readonly users: UsersService,
    private readonly merges: GuestMergeService,
    private readonly consents: ConsentsService,
    private readonly legal: LegalService,
    private readonly requests: DataRequestsService,
  ) {}

  // ---- profile and preferences ----

  @Route(api.getMe)
  getMe(@CurrentUser() actor: UserActor) {
    return this.profiles.me(actor);
  }

  @Route(api.updateMe)
  updateMe(@CurrentUser() actor: UserActor, @Input() { body }: RouteInput<typeof api.updateMe>) {
    return this.profiles.updateMe(actor, body);
  }

  @Route(api.getPreferences)
  getPreferences(@CurrentActor() actor: Actor) {
    return this.profiles.preferences(actor);
  }

  @Route(api.updatePreferences)
  updatePreferences(
    @CurrentActor() actor: Actor,
    @Input() { body }: RouteInput<typeof api.updatePreferences>,
  ) {
    return this.profiles.updatePreferences(actor, body);
  }

  @Route(api.changeRewardTimeZone)
  async changeRewardTimeZone(
    @CurrentUser() actor: UserActor,
    @Input() { body }: RouteInput<typeof api.changeRewardTimeZone>,
  ) {
    const { startsAt, nextChangeAt } = await this.users.changeRewardTimeZone(actor.userId, body.timeZone);
    return { timeZone: body.timeZone, startsAt: iso(startsAt), nextChangeAt: iso(nextChangeAt) };
  }

  // ---- guest merge ----

  @Route(api.previewGuestMerge)
  previewGuestMerge(@Req() req: Request) {
    return this.merges.preview(req);
  }

  @Route(api.mergeGuest)
  async mergeGuest(
    @CurrentUser() actor: UserActor,
    @Input() { body }: RouteInput<typeof api.mergeGuest>,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.merges.decide(actor, req, body);
    // A merged guest session is closed. A declined one stays for a second question.
    if (result.status === 'MERGED') this.cookies.clearGuest(res);
    return result;
  }

  // ---- consents and legal documents ----

  @Route(api.getConsents)
  getConsents(@CurrentActor() actor: Actor) {
    return this.consents.state(actor, this.context.get().countryCode);
  }

  @Route(api.recordConsents)
  async recordConsents(
    @CurrentActor() actor: Actor,
    @Input() { body }: RouteInput<typeof api.recordConsents>,
  ) {
    await this.consents.record(actor, body);
    return this.getConsents(actor);
  }

  @Route(api.getLegalDocument)
  getLegalDocument(@Input() { params, query }: RouteInput<typeof api.getLegalDocument>) {
    return this.legal.current(DOCUMENTS[params.document], query.locale ?? this.context.get().locale);
  }

  @Route(api.acceptLegalDocuments)
  async acceptLegalDocuments(
    @CurrentUser() actor: UserActor,
    @Input() { body }: RouteInput<typeof api.acceptLegalDocuments>,
  ): Promise<void> {
    await this.legal.accept(actor.userId, body);
  }

  // ---- data export and deletion ----

  @Route(api.listExports)
  listExports(@CurrentUser() actor: UserActor) {
    return this.requests.listExports(actor.userId);
  }

  @Route(api.requestExport)
  requestExport(@CurrentUser() actor: UserActor) {
    return this.requests.requestExport(actor);
  }

  @Route(api.getExportDownload)
  getExportDownload(
    @CurrentUser() actor: UserActor,
    @Input() { params }: RouteInput<typeof api.getExportDownload>,
  ) {
    return this.requests.downloadLink(actor, params.exportId);
  }

  @Route(api.requestDeletion)
  async requestDeletion(@CurrentUser() actor: UserActor) {
    return { deletionScheduledFor: iso(await this.requests.requestDeletion(actor)) };
  }

  @Route(api.restoreAccount)
  async restoreAccount(@CurrentUser() actor: UserActor): Promise<void> {
    await this.requests.restore(actor);
  }
}
