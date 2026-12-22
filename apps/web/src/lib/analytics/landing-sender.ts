import type { RecordMarketingLandingRequest } from '@platform/contracts';
import { marketingRoutes } from '@platform/contracts/dist/routes/marketing.routes';
import { apiFor } from '@/lib/api/client';

const api = apiFor({ marketing: marketingRoutes });

/** Lost statistics are no reason to disturb anybody. */
export const sendLanding = (body: RecordMarketingLandingRequest): Promise<void> =>
  api.marketing.recordLanding({ body }, { init: { keepalive: true } }).then(
    () => undefined,
    () => undefined,
  );
