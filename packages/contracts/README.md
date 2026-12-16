# @platform/contracts

The API contract of DASTOVIA as data: zod schemas, inferred types, error codes, permissions, settings, analytics events and the REST route table. The backend binds its controllers to the table, the web app calls it through the typed client, and tests iterate over it. If a route is not here, it does not exist.

```
npm run build -w @platform/contracts   # regenerates enums from schema.prisma, compiles to dist/
npm test -w @platform/contracts        # build + type assertions + client, convention and monetization tests
```

| File                                                          | Content                                                                           |
| ------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `src/generated/enums.ts`                                      | Every Prisma enum as `XSchema` + type `X`. Generated and committed; never edit it |
| `src/common.ts`                                               | Ids, time, money, coins, pagination, sorting, headers, cookies, error envelope    |
| `src/errors.ts`, `permissions.ts`, `settings.ts`, `events.ts` | Catalogues. Reference them, never copy their lists                                |
| `src/route.ts`, `src/client.ts`                               | `defineRoutes`, inference types, rate limit classes; the fetch client             |
| `src/<domain>.ts`                                             | Request and response schemas of one domain                                        |
| `src/routes/<domain>.routes.ts`                               | The routes of that domain                                                         |

## Adding a domain

Edit only `src/<domain>.ts` and `src/routes/<domain>.routes.ts`. The index files already include every domain. `auth` and `users` are the reference.

```ts
// src/wallet.ts
export const UnlockEpisodeRequestSchema = z.strictObject({ expectedPrice: CoinPriceSchema });
export type UnlockEpisodeRequest = z.infer<typeof UnlockEpisodeRequestSchema>;

// src/routes/wallet.routes.ts
export const walletRoutes = defineRoutes('wallet', {
  unlockEpisode: {
    method: 'POST',
    path: '/episodes/:episodeId/unlock',
    auth: 'user',
    description: 'Unlock an episode with coins (BR-210)',
    params: idParams('episodeId'),
    body: UnlockEpisodeRequestSchema,
    response: UnlockResultSchema,
    idempotent: true,
    rateLimit: 'money',
    legalGate: true,
    errors: ['PRICE_CHANGED', 'INSUFFICIENT_COINS', 'WALLET_FROZEN'],
  },
});
```

**Names.** Schema `XSchema`, type `X`. Requests end in `Request`. All names share one namespace, so start them with the domain's prefix (listed at the top of each domain file) and do not reuse a name from `generated/enums.ts`. Route keys are verbs: `listX`, `getX`, `createX`, `updateX`, `deleteX`.

**JSON.** camelCase keys; enum values exactly as in the database. Times are UTC strings (`IsoDateTimeSchema`), money is `MoneySchema`, coins are `CoinsSchema`, AI cost is `UsdMicrosSchema`. Use `null` for "no value" in responses and `.optional()` for "may be left out" in requests.

**Bodies** are `z.strictObject` at every level: an unknown field gives `UNKNOWN_FIELD` (400), any other violation `VALIDATION_FAILED` (422). The server never trusts prices, rewards or balances from a client.

**Responses** are `z.object` without transforms or `Date`, so JSON Schema, and later OpenAPI and Dart types, can be generated. Clients ignore unknown fields. Leave out secrets, hashes, other people's data, and provider cost for viewers.

**Lists** use `query: pageQuery({ ...filters, sort: sortBy([...], '-createdAt') })` and `response: pageOf(Item)`. In queries use `queryInt`, `queryBoolean` and `queryList`, because query strings carry text.

**Paths** are relative to `/api/v1`, kebab-case, with `:camelCase` parameters. A static path must not be catchable by a `:param` path of the same method and length.

**Auth** is one of `'public'`, `'guest'` (guest or account), `'user'` (active account) or `{ permission }` (staff with MFA). For an `ownable` permission name the base key; the service limits people without `:any` to their own resources (`permissionScope`).

| Flag              | Set it when                                                                                                                                                                                                                          |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `idempotent`      | The route moves money, coins or rewards, or starts a paid job. The client must send `Idempotency-Key` (UUIDv4, the same on every retry)                                                                                              |
| `audited`         | Every staff write in admin, moderation, finance and security, and every BR-850 action                                                                                                                                                |
| `reauth`          | The action is sensitive: needs a sign-in or re-authentication less than 5 minutes old. `'report'`: 30 minutes, for reading the owner's financial reports. Every write whose permissions are all `ownerOnly` money permissions has it |
| `legalGate`       | Purchases, rewards and unlocks, which stop while a major legal version is not accepted                                                                                                                                               |
| `allowRestricted` | Suspended or pending-deletion accounts need it too                                                                                                                                                                                   |
| `rateLimit`       | Anything but ordinary reads and writes. Classes are in `route.ts`                                                                                                                                                                    |
| `errors`          | The interface reacts to a specific code                                                                                                                                                                                              |

**Special routes.** `status: 204` with `NoContentSchema`; `format: 'sse'` (the response schema describes one event's data); `format: 'redirect'` with `status: 302`; `format: 'binary'`; `rawBody: true` for uploads and signed webhooks. Overrides by staff spread `OVERRIDE_REASON_SHAPE` into the body. Actions that can need a second approver answer `executedOrPending(Result)`.

**Money of the owner** (brief 6). Prices, plans, reward limits, payment and ad providers, the full financial reports and large finance actions use permissions that are `ownerOnly` in `permissions.ts`; a test checks that their routes have `reauth` and `audited`. A report that other staff may open too hides money and says why in `meta.money`. Confirmed and estimated amounts are separate fields and never added up (BR-890).

**Rewarded ads.** The client may start an ad and report what it saw. Only the server unlocks, after the network proved the view, so no request carries a limit, a duration, a scope or a result.

**Integrations without credentials** answer `INTEGRATION_AWAITING_CONFIGURATION`. They never pretend to work.

## Using it

```ts
// Web client
const api = createClient(routes, {
  baseUrl: '',
  csrfToken: () => readCookie(COOKIES.csrfToken),
  refreshSession,
});
try {
  await api.users.revokeSession({ params: { sessionId } });
} catch (error) {
  if (error instanceof ApiError && error.is('RATE_LIMITED')) wait(error.retryAfterSeconds);
}
new EventSource(buildUrl(routes.ai.streamJob, { params: { jobId } }));
```

Controllers take their types from the route: `RouteBody<typeof routes.auth.login>`, `RouteQuery`, `RouteParams`, `RouteResponse`. In browser bundles import single domains (`@platform/contracts/dist/routes/auth.routes`) instead of the whole registry.

Error answers are `{ error: { code, message, details?, requestId } }`. Interfaces localize by `code` and show `requestId` as the support reference. Codes, event names and permission keys are permanent: add new ones, never rename.
