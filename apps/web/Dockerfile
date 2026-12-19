# syntax=docker/dockerfile:1.7
#
# DASTOVIA web image: viewer (/), Creator Studio (/studio) and Super Admin (/admin). Build from the repository root:
#
#   docker build -f apps/web/Dockerfile --build-arg MEDIA_ORIGINS=https://api.staging.example.com \
#     -t dastovia/web:staging .
#
# next.config.ts does not enable `output: 'standalone'`, so the image runs `next start`. The address of the API is read
# at run time (API_INTERNAL_URL), so one build serves every environment. `next build` downloads the fonts of
# src/app/fonts.ts from Google Fonts, so the build needs internet access; visitors never talk to Google.

ARG NODE_VERSION=22

# ---- build ---------------------------------------------------------------------------------------------------------
FROM node:${NODE_VERSION}-bookworm AS build
WORKDIR /app
ENV CI=true \
    NPM_CONFIG_UPDATE_NOTIFIER=false \
    NEXT_TELEMETRY_DISABLED=1

COPY package.json package-lock.json ./
COPY apps/backend/package.json apps/backend/
COPY apps/web/package.json apps/web/
COPY packages/contracts/package.json packages/contracts/
COPY packages/design-tokens/package.json packages/design-tokens/
RUN npm ci --no-audit --no-fund

COPY packages ./packages
# The contracts generate their enums from the Prisma schema (packages/contracts/scripts/gen-enums.mjs).
COPY apps/backend/prisma/schema.prisma apps/backend/prisma/schema.prisma
COPY apps/web ./apps/web

# Hosts that serve posters and video, for the image optimizer (next.config.ts) and the Content-Security-Policy.
# Give the same value again at run time.
ARG MEDIA_ORIGINS=""
ENV MEDIA_ORIGINS=${MEDIA_ORIGINS} \
    NODE_ENV=production
RUN npm run build:packages && npm run build -w @platform/web

# ---- runtime -------------------------------------------------------------------------------------------------------
FROM node:${NODE_VERSION}-bookworm-slim AS runtime
RUN apt-get update \
 && apt-get install -y --no-install-recommends tini ca-certificates \
 && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    NPM_CONFIG_UPDATE_NOTIFIER=false \
    PORT=3000

WORKDIR /app
COPY --from=build --chown=node:node /app/package.json /app/package-lock.json ./
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/packages ./packages
# The app folder with its build (.next): next.config.ts imports src/lib/security at start.
COPY --from=build --chown=node:node /app/apps/web ./apps/web

USER node
WORKDIR /app/apps/web
EXPOSE 3000

HEALTHCHECK --interval=15s --timeout=5s --start-period=40s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/robots.txt').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"

ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["sh", "-c", "exec node /app/node_modules/next/dist/bin/next start --hostname 0.0.0.0 --port \"${PORT}\""]
