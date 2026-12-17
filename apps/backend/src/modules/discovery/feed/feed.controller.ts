import { routes } from '@platform/contracts';
import { Controller } from '@nestjs/common';
import { CurrentActor } from '../../../kernel/context/request-context';
import type { Actor } from '../../../kernel/context/actor';
import { Input, Route, type RouteInput } from '../../../kernel/http/route.decorator';
import { requireFan } from '../../engagement/engagement.service';
import { Viewers } from '../viewers.service';
import { FeedFeedbackService } from './feed-feedback.service';
import { FeedService } from './feed.service';

const api = routes.catalog;

@Controller()
export class FeedController {
  constructor(
    private readonly feed: FeedService,
    private readonly feedback: FeedFeedbackService,
    private readonly viewers: Viewers,
  ) {}

  @Route(api.getFeed)
  page(@Input() { query }: RouteInput<typeof api.getFeed>) {
    return this.feed.page(query);
  }

  @Route(api.sendFeedFeedback)
  send(@CurrentActor() actor: Actor, @Input() { body }: RouteInput<typeof api.sendFeedFeedback>) {
    return this.feedback.send(requireFan(actor), body);
  }

  @Route(api.deleteFeedFeedback)
  takeBack(
    @CurrentActor() actor: Actor,
    @Input() { params, query }: RouteInput<typeof api.deleteFeedFeedback>,
  ) {
    return this.feedback.takeBack(requireFan(actor), params.seriesId, query.kind);
  }

  @Route(api.listHiddenSeries)
  async hidden(@CurrentActor() actor: Actor, @Input() { query }: RouteInput<typeof api.listHiddenSeries>) {
    const { locale } = await this.viewers.current(query.locale);
    return this.feedback.listHidden(requireFan(actor), query, locale);
  }
}
