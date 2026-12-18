import { routes } from '@platform/contracts';
import { Controller } from '@nestjs/common';
import { Input, Route, type RouteInput } from '../../../kernel/http/route.decorator';
import { FlagsService } from './flags.service';

const { admin } = routes;

@Controller()
export class FlagsController {
  constructor(private readonly flags: FlagsService) {}

  @Route(admin.listFlags)
  listFlags() {
    return this.flags.list();
  }

  @Route(admin.updateFlag)
  updateFlag(@Input() { params, body }: RouteInput<typeof admin.updateFlag>) {
    return this.flags.update(params.flagKey, body);
  }
}
