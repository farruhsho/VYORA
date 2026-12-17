import { routes } from '@platform/contracts';
import { Controller } from '@nestjs/common';
import type { UserActor } from '../../kernel/context/actor';
import { CurrentUser } from '../../kernel/context/request-context';
import { Input, Route, type RouteInput } from '../../kernel/http/route.decorator';
import { DataRequestsService } from './data-requests.service';
import { LegalService } from './legal.service';
import { TestersService } from './testers.service';

const api = routes.admin;

/** Staff routes for the tables of this module: privacy requests, legal documents and testers. */
@Controller()
export class UsersAdminController {
  constructor(
    private readonly requests: DataRequestsService,
    private readonly legal: LegalService,
    private readonly testers: TestersService,
  ) {}

  @Route(api.listDataRequests)
  listDataRequests(@Input() { query }: RouteInput<typeof api.listDataRequests>) {
    return this.requests.list(query);
  }

  @Route(api.resolveDataRequest)
  resolveDataRequest(
    @CurrentUser() actor: UserActor,
    @Input() { params, body }: RouteInput<typeof api.resolveDataRequest>,
  ) {
    return this.requests.resolve(actor, params.requestId, body);
  }

  @Route(api.listLegalDocuments)
  listLegalDocuments(@Input() { query }: RouteInput<typeof api.listLegalDocuments>) {
    return this.legal.list(query);
  }

  @Route(api.createLegalDocument)
  createLegalDocument(
    @CurrentUser() actor: UserActor,
    @Input() { body }: RouteInput<typeof api.createLegalDocument>,
  ) {
    return this.legal.create(actor.userId, body);
  }

  /** Before the routes with an id, because `publish` would match them. */
  @Route(api.publishLegalVersion)
  publishLegalVersion(@Input() { body }: RouteInput<typeof api.publishLegalVersion>) {
    return this.legal.publish(body);
  }

  @Route(api.getLegalDocument)
  getLegalDocument(@Input() { params }: RouteInput<typeof api.getLegalDocument>) {
    return this.legal.details(params.documentId);
  }

  @Route(api.updateLegalDocument)
  updateLegalDocument(@Input() { params, body }: RouteInput<typeof api.updateLegalDocument>) {
    return this.legal.update(params.documentId, body);
  }

  @Route(api.deleteLegalDocument)
  async deleteLegalDocument(@Input() { params }: RouteInput<typeof api.deleteLegalDocument>): Promise<void> {
    await this.legal.remove(params.documentId);
  }

  @Route(api.listTesters)
  listTesters(@Input() { query }: RouteInput<typeof api.listTesters>) {
    return this.testers.list(query);
  }

  @Route(api.addTester)
  addTester(@CurrentUser() actor: UserActor, @Input() { body }: RouteInput<typeof api.addTester>) {
    return this.testers.add(actor, body);
  }

  @Route(api.removeTester)
  async removeTester(@Input() { params }: RouteInput<typeof api.removeTester>): Promise<void> {
    await this.testers.remove(params.testerId);
  }
}
