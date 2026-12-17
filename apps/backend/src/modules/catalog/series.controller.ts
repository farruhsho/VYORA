import { routes } from '@platform/contracts';
import { Controller } from '@nestjs/common';
import type { UserActor } from '../../kernel/context/actor';
import { CurrentUser } from '../../kernel/context/request-context';
import { Input, Route, type RouteInput } from '../../kernel/http/route.decorator';
import { SeriesService } from './series.service';

const api = routes.admin;

@Controller()
export class SeriesController {
  constructor(private readonly series: SeriesService) {}

  @Route(api.listSeries)
  listSeries(@Input() { query }: RouteInput<typeof api.listSeries>, @CurrentUser() user: UserActor) {
    return this.series.list(user, query);
  }

  @Route(api.createSeries)
  createSeries(@Input() { body }: RouteInput<typeof api.createSeries>, @CurrentUser() user: UserActor) {
    return this.series.create(user, body);
  }

  @Route(api.getSeries)
  getSeries(@Input() { params }: RouteInput<typeof api.getSeries>, @CurrentUser() user: UserActor) {
    return this.series.get(user, params.seriesId);
  }

  @Route(api.updateSeries)
  updateSeries(
    @Input() { params, body }: RouteInput<typeof api.updateSeries>,
    @CurrentUser() user: UserActor,
  ) {
    return this.series.update(user, params.seriesId, body);
  }

  @Route(api.putSeriesTranslation)
  putSeriesTranslation(
    @Input() { params, body }: RouteInput<typeof api.putSeriesTranslation>,
    @CurrentUser() user: UserActor,
  ) {
    return this.series.putTranslation(user, params.seriesId, params.languageCode, body);
  }

  @Route(api.publishSeries)
  publishSeries(@Input() { params }: RouteInput<typeof api.publishSeries>, @CurrentUser() user: UserActor) {
    return this.series.publish(user, params.seriesId);
  }

  @Route(api.unpublishSeries)
  unpublishSeries(
    @Input() { params, body }: RouteInput<typeof api.unpublishSeries>,
    @CurrentUser() user: UserActor,
  ) {
    return this.series.unpublish(user, params.seriesId, body);
  }

  @Route(api.deleteSeries)
  deleteSeries(@Input() { params }: RouteInput<typeof api.deleteSeries>, @CurrentUser() user: UserActor) {
    return this.series.delete(user, params.seriesId);
  }
}
