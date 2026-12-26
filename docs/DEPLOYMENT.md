# Deployment: staging

How to run DASTOVIA on one Linux server with Docker for staging. Production is a separate step with stricter checks
(see the end of this guide).

First build and start on 2026-12-20 (cloud container, Docker 29): both images build, `migrate` ends with exit code 0,
every service turns healthy, `bootstrap-owner` creates the owner, and sign-in, two-step setup and the admin API work
behind Caddy. That run found and fixed K-020 (every sign-in failed). Idle, the whole stack used about 750 MB of RAM.
Not covered by that run: the `apt-get` step of the runtime images (the container could not reach the Debian mirrors, so
it was skipped there), Let's Encrypt (the test used `localhost`) and the pages in a real browser.

## What runs

| Service | Image | What it does |
|---|---|---|
| `postgres` | `postgres:17-bookworm` | The database. UTF-8 with the `C.UTF-8` locale (builtin provider), so `lower()` and search work on Cyrillic (K-017). Not published outside the Docker network. |
| `migrate` | backend | One-shot step before everything else: `prisma migrate deploy` (with the SQL of `prisma/sql`), `npm run jobs:ensure` (pg-boss queues), `npm run db:seed` (permissions, roles, settings, catalog and commerce reference data). Safe to repeat on every deploy. |
| `api` | backend | `PROCESS_ROLE=api`: the REST API under `/api/v1`, the media gate under `/media`. |
| `scheduler` | backend | `PROCESS_ROLE=scheduler`: cron, outbox, mail queue, pg-boss maintenance. |
| `worker-media` | backend | `PROCESS_ROLE=worker-media`: FFmpeg (HLS, pictures, subtitles, media QC). FFmpeg and ffprobe are in the image. |
| `worker-ai` | backend | `PROCESS_ROLE=worker-ai`: AI jobs. Without provider keys they wait as "awaiting configuration". |
| `web` | web | Next.js (`next start`): viewer at `/`, Creator Studio at `/studio`, Super Admin at `/admin`. |
| `caddy` | `caddy:2` | HTTPS with a Let's Encrypt certificate. Sends `/api/*` and `/media/*` to the API and everything else to the web app, all on one domain. |

`PROCESS_ROLE=all` (everything in one process) is allowed on staging but refused in production, so staging already uses
the production layout. The backend image runs every role; only the variable differs.

Files:

- `apps/backend/Dockerfile`, `apps/web/Dockerfile`: multi-stage builds from the repository root (Node 22, non-root user
  `node`, `tini` as PID 1). The web image uses `next start`, because `next.config.ts` does not enable standalone output.
- `docker-compose.staging.yml`: the services above.
- `deploy/staging.env.example`: every variable, with comments. The real file is `deploy/.env.staging` (ignored by git).
- `.dockerignore`: keeps `.git`, env files, `node_modules`, local data, docs and the mobile app out of the images.

## What you need

- A Linux server with Docker Engine and the Compose plugin (v2.23 or newer: the Caddyfile is inline in the compose
  file), about 4 GB of RAM and 20 GB of disk for a start, more for video.
- A domain name for staging (for example `staging.example.com`) whose DNS A/AAAA record points to the server, and ports
  80 and 443 open. Caddy gets the certificate by itself. If the server already has a reverse proxy, remove the `caddy`
  service and route like its Caddyfile: `/api/*` and `/media/*` to `127.0.0.1:4000`, the rest to `127.0.0.1:3000`.
- Internet access during the build: npm packages, and `next build` downloads the fonts of `apps/web/src/app/fonts.ts`
  from Google Fonts (visitors never talk to Google).

## Configure

```sh
git clone https://github.com/farruhsho/VYORA.git && cd VYORA
cp deploy/staging.env.example deploy/.env.staging
chmod 600 deploy/.env.staging
```

Fill in `deploy/.env.staging`. Generate every key on the server, never reuse one from a document or a chat:

```sh
openssl rand -hex 32      # POSTGRES_PASSWORD (letters and digits only, it goes into a URL)
openssl rand -hex 48      # JWT_ACCESS_SECRET, PLAYBACK_TOKEN_SECRET, IP_HASH_SECRET, WEB_SERVER_TOKEN: four different values
openssl rand -base64 32   # CREDENTIALS_MASTER_KEY (exactly 32 bytes)
```

### Required

| Variable | What |
|---|---|
| `STAGING_DOMAIN` | The public host name. Builds `PUBLIC_API_URL`, `PUBLIC_WEB_URL`, `PUBLIC_MEDIA_URL`, `CORS_ORIGINS` and the web's `MEDIA_ORIGINS`. |
| `ACME_EMAIL` | Contact address for the Let's Encrypt account. |
| `POSTGRES_USER`, `POSTGRES_DB`, `POSTGRES_PASSWORD` | The database. The compose file builds `DATABASE_URL` from them. |
| `JWT_ACCESS_SECRET`, `PLAYBACK_TOKEN_SECRET`, `IP_HASH_SECRET`, `WEB_SERVER_TOKEN` | At least 32 characters each, all different (the API refuses to start otherwise). |
| `CREDENTIALS_MASTER_KEY` | 32 bytes in base64. Seals provider credentials and the two-step sign-in seeds. Keep a copy apart from the database backups: without it, the stored credentials and every enrolled second factor are lost. |
| `SEED_PLACEHOLDER_LEGAL_TEXTS` | `true` on a first staging start, see below. |

The compose file sets the rest for staging: `NODE_ENV=staging`, `COOKIE_SECURE=true`, `STORAGE_DRIVER=local` on the
`storage` volume, `CACHE_DRIVER=memory`, `API_INTERNAL_URL=http://api:4000` for the web server.

### Legal texts

Registration opens only when the terms and the privacy policy are published (BR-1410). `npm run db:seed` publishes
"[DEVELOPMENT PLACEHOLDER]" versions of them only on request: with `SEED_PLACEHOLDER_LEGAL_TEXTS=true` the `migrate`
step runs the seed with `NODE_ENV=development`. Without published texts nobody can register, the first owner neither.
After the owner has published the real documents in the admin panel, set it back to `false`. Never use it in production.

### Optional: what happens when a value is missing

An empty optional value means "not set". The API starts, and the integration shows its status in the admin panel
(Integrations) as **awaiting configuration** instead of pretending to work. Nothing is faked.

| Area | Variables | When empty |
|---|---|---|
| Mail | `EMAIL_DRIVER=smtp`, `SMTP_URL`, `EMAIL_FROM` | Default `dev-outbox`: nothing is sent, mails stay in the table `dev_mailbox`. People who register on staging cannot confirm their address, so make the first owner with `bootstrap-owner`. |
| Storage and video | `STORAGE_DRIVER=r2`, `R2_*`, `STREAM_DRIVER`, `CLOUDFLARE_*` | Files and HLS live on the `storage` volume, served by the API under `/media`. |
| Malware scan | `MALWARE_SCANNER=clamd`, `CLAMD_HOST`, `CLAMD_PORT` | `none`: uploads are not scanned (allowed outside production only). |
| Sign-in with Google / Apple | `GOOGLE_OAUTH_CLIENT_IDS`, `APPLE_SIGN_IN_CLIENT_IDS` | Those buttons answer "awaiting configuration"; e-mail and password sign-in works. |
| Payments | `STRIPE_*`, `GOOGLE_PLAY_*`, `APPLE_*` (also storable in the admin panel, sealed) | Purchases and subscriptions answer "awaiting configuration". Outside `NODE_ENV=production` providers run in sandbox mode and live Stripe keys are refused. |
| Ads | ad units in the admin panel, `ADS_SSV_ENABLED` | No rewarded ad is served or credited without a verified server-side callback. |
| AI | `ANTHROPIC_API_KEY`, `COMFYUI_URL`, `CHARACTER_ENGINE_URL` | AI jobs wait as "awaiting configuration". Nothing is generated or paid without them and the founder's authorization. |
| Region rules | `TRUSTED_COUNTRY_HEADER` | No country is known. Set it only behind an edge that overwrites the header (for example `cf-ipcountry`). `DEV_COUNTRY_CODE` fakes one country for tests. |
| Telemetry | `SENTRY_DSN`, `OTEL_EXPORTER_OTLP_ENDPOINT` | Logs go to the container output only. |
| Development mocks | `ENABLE_DEV_MOCK_PROVIDERS` | `false` by default. `true` enables test providers flagged `is_test`, for a demo the founder asked for. |

The full list, with the checks the API applies at start, is `apps/backend/src/config/env.ts`.

## Build and first start

```sh
docker compose --env-file deploy/.env.staging -f docker-compose.staging.yml up -d --build
docker compose --env-file deploy/.env.staging -f docker-compose.staging.yml ps
docker compose --env-file deploy/.env.staging -f docker-compose.staging.yml logs -f migrate api
```

Order: `postgres` becomes healthy, `migrate` runs once and must end with exit code 0, then `api`, `scheduler` and the
workers start, then `web` (after the API is healthy), then `caddy`. If `migrate` fails, nothing else starts: read its
log.

Checks:

```sh
curl -fsS https://<STAGING_DOMAIN>/api/v1/health/ready     # the API and its database
curl -fsS -o /dev/null -w '%{http_code}\n' https://<STAGING_DOMAIN>/en
```

The compose shortcut used below: `alias dc='docker compose --env-file deploy/.env.staging -f docker-compose.staging.yml'`.

## Behind a Cloudflare Tunnel (server without a public IP)

For a server at home or in an office: no public IP, no open ports, no router setup. `deploy/docker-compose.tunnel.yml`
takes the ports off Caddy, makes it speak plain HTTP inside the Docker network, and adds `cloudflared`. Cloudflare ends
HTTPS. Caddy copies the visitor's address from `Cf-Connecting-Ip` into `X-Forwarded-For`, so the API's per-address limits
see each visitor and not the tunnel (checked on 2026-12-22: two addresses gave two `ip_hash` values).

```sh
alias dc='docker compose --env-file deploy/.env.staging -f docker-compose.staging.yml -f deploy/docker-compose.tunnel.yml'
```

**Quick tunnel** (tests only, no account, no domain): the address is random and changes when the tunnel restarts; at most
200 requests at once; no server-sent events, so the live progress of Studio renders and AI jobs does not update.

```sh
# 1. STAGING_DOMAIN=pending.invalid in deploy/.env.staging for now (compose needs a value), then:
dc --profile tunnel-quick up -d tunnel-quick
dc logs tunnel-quick | grep -o 'https://[a-z0-9-]*\.trycloudflare\.com'
# 2. STAGING_DOMAIN=<that host, without https://>, then build and start everything:
dc --profile tunnel-quick up -d --build
```

After a restart of `tunnel-quick` the address is new: set `STAGING_DOMAIN` again and run `dc --profile tunnel-quick up -d
--build` (the web image takes `MEDIA_ORIGINS` at build time).

**Named tunnel** (stable address): a domain on Cloudflare; in Zero Trust > Networks > Tunnels create a tunnel, give its
public hostname (`STAGING_DOMAIN`) the service `http://caddy:80`, and put its token into `CLOUDFLARE_TUNNEL_TOKEN`. Then
`dc --profile tunnel up -d --build`. Behind Cloudflare `TRUSTED_COUNTRY_HEADER=cf-ipcountry` can replace
`DEV_COUNTRY_CODE`, when the zone sends that header.

## Create the first owner (super admin)

A fresh deployment has no staff. Two ways, both refuse when an owner exists already; later owners are appointed by an
owner in the admin panel, through an approval.

### `bootstrap-owner`: when mail does not work yet (staging default)

`apps/backend/src/cli/bootstrap-owner.ts` registers the account through the registration itself (password policy,
Argon2id hash, acceptance of the published legal documents, consents, age check), confirms its address, closes the
session the registration opened, and gives it the owner role with the lock and count of `grant-owner` (audit entries
`users.email.confirm_by_operator` and `roles.assign`). It reads its input only from the environment and never prints
the password. Run it once, from the server's shell, so the password lands neither in a file nor in the shell history:

```sh
read -r -p 'Owner e-mail: ' OWNER_EMAIL
read -r -s -p 'Owner password (10+ characters, not a common one, not containing the e-mail): ' OWNER_PASSWORD; echo
read -r -p 'Owner year and month of birth (YYYY-MM): ' OWNER_BIRTH_MONTH
export OWNER_EMAIL OWNER_PASSWORD OWNER_BIRTH_MONTH
dc run --rm --no-deps -e OWNER_EMAIL -e OWNER_PASSWORD -e OWNER_BIRTH_MONTH api npm run bootstrap-owner
unset OWNER_PASSWORD
```

`OWNER_DISPLAY_NAME` is optional. `-e NAME` without a value copies it from the shell, so the password is not on the
command line. The command compiles the API with ts-node and takes a minute; `node dist/cli/bootstrap-owner.js` instead
of `npm run bootstrap-owner` is faster and does the same.

It exits with code 1 and one line saying why when: a value is missing, the password breaks the registration's rules,
the platform has an owner, an account with that address exists (use `grant-owner` then), or registration is closed
(no published legal texts: see "Legal texts").

### `grant-owner`: when mail works

The person registers at `https://<STAGING_DOMAIN>/en/register` and confirms the address from the mail, then:

```sh
dc run --rm --no-deps api npm run grant-owner -- person@example.com
```

## First admin sign-in: two-step sign-in is required

Staff accounts must use two-step sign-in (TOTP); they cannot turn it off. Until the owner has set it up, every staff
route of the API answers `MFA_ENROLLMENT_REQUIRED`, and `/admin` shows "Two-step sign-in is needed". Only a session
that proved both factors is a staff session (`bootstrap-owner.spec.ts` checks this whole path).

1. Sign in at `https://<STAGING_DOMAIN>/en/login` with the owner's e-mail and password.
2. Open `https://<STAGING_DOMAIN>/en/settings/security`, turn on two-step sign-in, scan the QR code with an authenticator
   app and enter the code. Store the recovery codes somewhere safe (offline). Turning it on makes this session a staff
   session.
3. Open the Super Admin at **`https://<STAGING_DOMAIN>/admin`** (Creator Studio: `/studio`). Every later sign-in asks
   for the password and then the 6-digit code.

Then: publish the real legal documents, check Integrations for what is still "awaiting configuration", and appoint other
staff with their roles (each of them sets up two-step sign-in the same way).

## Updates

```sh
git pull
dc up -d --build          # migrate runs again first; the services restart after it succeeded
```

Migrations only move forward. Take a backup before an update that contains migrations.

## Backups

What has to be kept, apart from each other:

1. The database: `dc exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > dastovia-$(date +%F).dump`
2. The files of the `storage` volume (local storage):
   `docker run --rm -v dastovia-staging_storage:/data:ro -v "$PWD":/backup debian:bookworm-slim tar czf /backup/storage-$(date +%F).tgz -C /data .`
3. `deploy/.env.staging`, above all `CREDENTIALS_MASTER_KEY`, in a password manager or a vault, never next to the dumps.

Copy the dumps off the server (a different machine or object storage), daily, and test a restore now and then:

```sh
dc stop api scheduler worker-media worker-ai web
dc exec -T postgres sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists' < dastovia-YYYY-MM-DD.dump
dc up -d
```

## Not ready on this staging

- **Payments**: only the Freedom Pay adapter exists, and it has no merchant ID or secret key: "awaiting
  configuration", test mode only outside production. Finik, KICB, Stripe, Google Play and Apple have database rows
  but no code (U-01); the admin page marks them "Not built in this version". No real money moves.
- **Ads**: no AdMob units and no verified callbacks configured, so no rewarded unlocks are credited.
- **Cloudflare R2 / Stream**: not configured; media is on the local `storage` volume of one server.
- **Mail provider**: no SMTP; `dev-outbox` keeps mails in the database. Registration of testers cannot confirm e-mail
  until `EMAIL_DRIVER=smtp` and `SMTP_URL` are set.
- **Malware scanning**: `MALWARE_SCANNER=none`. Production needs a ClamAV daemon.
- **Cache**: `CACHE_DRIVER=memory` (Redis is not implemented, D-004). Each process has its own cache, so a change made
  by one process can be seen by another only after the entry expires.
- **Legal texts**: placeholders until the owner publishes real ones.
- **AI providers**: no keys, no generation.
- **Image size**: the images keep the development dependencies (the deploy commands run through ts-node), so they are
  larger than necessary.

## Production differs

`NODE_ENV=production` makes the API refuse to start with: `PROCESS_ROLE=all`, `STORAGE_DRIVER=local`,
`EMAIL_DRIVER=dev-outbox`, `MALWARE_SCANNER=none`, `COOKIE_SECURE=false`, a missing `TRUSTED_COUNTRY_HEADER`, mock
providers, test payment keys, non-https public URLs, development-looking secrets or a development database URL. The seed
never publishes placeholder legal texts there, so production needs the real terms and privacy policy published before
the first account can register.
