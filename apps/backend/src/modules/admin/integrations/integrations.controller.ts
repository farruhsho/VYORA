import { routes } from '@platform/contracts';
import { Controller } from '@nestjs/common';
import { Input, Route, type RouteInput } from '../../../kernel/http/route.decorator';
import { IntegrationsService } from './integrations.service';

const { admin } = routes;

@Controller()
export class IntegrationsController {
  constructor(private readonly integrations: IntegrationsService) {}

  @Route(admin.listIntegrations)
  listIntegrations() {
    return this.integrations.list();
  }

  @Route(admin.configureIntegration)
  configureIntegration(@Input() { params, body }: RouteInput<typeof admin.configureIntegration>) {
    return this.integrations.configure(params.integrationKey, body);
  }

  @Route(admin.testIntegration)
  testIntegration(@Input() { params }: RouteInput<typeof admin.testIntegration>) {
    return this.integrations.test(params.integrationKey);
  }

  @Route(admin.disconnectIntegration)
  disconnectIntegration(@Input() { params, body }: RouteInput<typeof admin.disconnectIntegration>) {
    return this.integrations.disconnect(params.integrationKey, body);
  }
}
