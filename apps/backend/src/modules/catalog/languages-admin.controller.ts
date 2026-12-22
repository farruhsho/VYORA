import { routes } from '@platform/contracts';
import { Controller } from '@nestjs/common';
import { Input, Route, type RouteInput } from '../../kernel/http/route.decorator';
import { LanguagesAdminService } from './languages-admin.service';

const api = routes.localization;

/** A08, the language half of W4-6: the languages of the platform and their switches. */
@Controller()
export class LanguagesAdminController {
  constructor(private readonly languages: LanguagesAdminService) {}

  @Route(api.listLanguages)
  listLanguages() {
    return this.languages.list();
  }

  // A repeat finds the locked row already changed and answers 409 UNCHANGED.
  @Route(api.updateLanguage, { keyStore: 'row-state' })
  updateLanguage(@Input() { params, body }: RouteInput<typeof api.updateLanguage>) {
    return this.languages.update(params.languageCode, body);
  }
}
