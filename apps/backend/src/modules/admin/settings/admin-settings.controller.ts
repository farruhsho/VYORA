import { routes } from '@platform/contracts';
import { Controller } from '@nestjs/common';
import { Input, Route, type RouteInput } from '../../../kernel/http/route.decorator';
import { AdminSettingsService } from './admin-settings.service';

const { admin } = routes;

@Controller()
export class AdminSettingsController {
  constructor(private readonly settings: AdminSettingsService) {}

  @Route(admin.listSettings)
  listSettings(@Input() { query }: RouteInput<typeof admin.listSettings>) {
    return this.settings.list(query.prefix);
  }

  @Route(admin.updateSettings)
  updateSettings(@Input() { body }: RouteInput<typeof admin.updateSettings>) {
    return this.settings.update(body);
  }

  @Route(admin.listSettingVersions)
  listSettingVersions(@Input() { params, query }: RouteInput<typeof admin.listSettingVersions>) {
    return this.settings.versions(params.settingKey, query);
  }
}
