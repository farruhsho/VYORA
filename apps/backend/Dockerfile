# syntax=docker/dockerfile:1.7
#
# DASTOVIA API image. One image for every process role (api, scheduler, worker-media, worker-ai): PROCESS_ROLE picks it.
# Build from the repository root, because the API needs the workspace packages:
#
#   docker build -f apps/backend/Dockerfile -t dastovia/backend:staging .
#
# Nothing secret is built in: every key comes from the environment at run time (docs/DEPLOYMENT.md).

ARG NODE_VERSION=22

# ---- build: install the workspace, build contracts, design tokens and the API --------------------------------------
FROM node:${NODE_VERSION}-bookworm AS build
WORKDIR /app
ENV CI=true \
    NPM_CONFIG_UPDATE_NOTIFIER=false \
    NEXT_TELEMETRY_DISABLED=1

# Manifests first, so a code change does not reinstall the dependencies. npm ci needs every workspace manifest.
COPY package.json package-lock.json ./
COPY apps/backend/package.json apps/backend/
COPY apps/web/package.json apps/web/
COPY packages/contracts/package.json packages/contracts/
COPY packages/design-tokens/package.json packages/design-tokens/
RUN npm ci --no-audit --no-fund

COPY packages ./packages
COPY apps/backend ./apps/backend
# Same order as CI (.github/workflows/ci.yml): packages, Prisma client, then the API.
RUN npm run build:packages \
 && cd apps/backend \
 && npx prisma generate \
 && npm run build

# ---- runtime -------------------------------------------------------------------------------------------------------
FROM node:${NODE_VERSION}-bookworm-slim AS runtime

# ffmpeg/ffprobe: HLS packaging and media QC (FFMPEG_PATH, FFPROBE_PATH). openssl: the Prisma engine. tini: signals.
RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg openssl ca-certificates tini \
 && rm -rf /var/lib/apt/lists/*

# Fail closed: without an explicit NODE_ENV the strict production checks of src/config/env.ts apply.
ENV NODE_ENV=production \
    PORT=4000 \
    STORAGE_LOCAL_DIR=/data/storage \
    FFMPEG_PATH=ffmpeg \
    FFPROBE_PATH=ffprobe \
    NPM_CONFIG_UPDATE_NOTIFIER=false

WORKDIR /app
# The whole workspace with its development dependencies: the deploy steps `npm run db:seed`, `jobs:ensure`,
# `grant-owner` and `bootstrap-owner` run through ts-node, and `prisma migrate deploy` needs the Prisma CLI.
COPY --from=build --chown=node:node /app/package.json /app/package-lock.json ./
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/packages ./packages
COPY --from=build --chown=node:node /app/apps/backend ./apps/backend

# Local storage (STORAGE_DRIVER=local). A named volume mounted here takes this owner.
RUN mkdir -p /data/storage && chown -R node:node /data

USER node
WORKDIR /app/apps/backend
EXPOSE 4000

# Every role answers the health routes, workers only those.
HEALTHCHECK --interval=15s --timeout=5s --start-period=60s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||4000)+'/api/v1/health/live').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"

ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "dist/main"]
