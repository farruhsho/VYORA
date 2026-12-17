import { routes } from '@platform/contracts';
import { Controller, Req } from '@nestjs/common';
import type { WebhookSource } from '@prisma/client';
import type { Request } from 'express';
import { Input, Route, type RouteInput } from '../../kernel/http/route.decorator';
import { WebhooksService } from './webhooks.service';

const api = routes.webhooks;
const AD_SOURCES = { admob: 'ADMOB_SSV', 'gam-web': 'GAM_WEB_SSV', applixir: 'APPLIXIR_SSV' } as const;

@Controller()
export class WebhooksController {
  constructor(private readonly webhooks: WebhooksService) {}

  @Route(api.receiveStripe)
  receiveStripe(@Req() req: Request) {
    return this.receive('STRIPE', req);
  }

  @Route(api.receiveGooglePlay)
  receiveGooglePlay(@Req() req: Request) {
    return this.receive('GOOGLE_PLAY_RTDN', req);
  }

  @Route(api.receiveAppStore)
  receiveAppStore(@Req() req: Request) {
    return this.receive('APPLE_ASSN_V2', req);
  }

  @Route(api.receivePaymentGateway)
  receivePaymentGateway(
    @Input() { params }: RouteInput<typeof api.receivePaymentGateway>,
    @Req() req: Request,
  ) {
    return this.receive('PAYMENT_GATEWAY', req, params.providerKey);
  }

  @Route(api.receiveAdVerification)
  receiveAdVerification(
    @Input() { params }: RouteInput<typeof api.receiveAdVerification>,
    @Req() req: Request,
  ) {
    return this.receive(AD_SOURCES[params.network], req);
  }

  @Route(api.receiveCloudflareStream)
  receiveCloudflareStream(@Req() req: Request) {
    return this.receive('CLOUDFLARE_STREAM', req);
  }

  @Route(api.receiveAiProvider)
  receiveAiProvider(@Input() { params }: RouteInput<typeof api.receiveAiProvider>, @Req() req: Request) {
    return this.receive('AI_PROVIDER', req, params.providerKey);
  }

  @Route(api.receiveEmailProvider)
  receiveEmailProvider(
    @Input() { params }: RouteInput<typeof api.receiveEmailProvider>,
    @Req() req: Request,
  ) {
    return this.receive('EMAIL_PROVIDER', req, params.providerKey);
  }

  private receive(source: WebhookSource, req: Request, providerKey: string | null = null) {
    // The raw query, not the parsed one: ad networks sign the bytes they sent.
    const query = req.originalUrl.split('?').slice(1).join('?');
    const body: unknown = req.body;
    return this.webhooks.receive(source, {
      rawBody: req.method === 'GET' ? Buffer.from(query) : Buffer.isBuffer(body) ? body : Buffer.alloc(0),
      headers: req.headers,
      query: new URLSearchParams(query),
      providerKey,
    });
  }
}
