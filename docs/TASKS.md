# VYORA — Milestones and tasks

Status: `[x]` done · `[~]` in progress · `[ ]` not started · `[!]` blocked (reason)

## M0: Inspection
- [x] Inventory repo and toolchain
- [x] git init, monorepo layout, founder brief saved

## M1: Discovery and architecture
- [~] Research: competitors, OSS repos (11 + extras), video/image AI APIs, audio/LLM/lip-sync APIs, monetization/stores/ads, infrastructure
- [~] `docs/RESEARCH_REPORT.md`
- [~] `docs/PRODUCT_REQUIREMENTS.md` and `docs/BUSINESS_RULES.md`
- [~] Brand, naming check, logo/app icon, design tokens package
- [~] Navigation, screen specs, components and user flows
- [~] Prisma schema, integrity SQL, contracts package, ARCHITECTURE.md, DATABASE.md, IMPLEMENTATION_PLAN.md
- [~] Adversarial architecture review and fixes

## M2: Foundation (P0)
- [ ] Root workspace, lint/format config, dev Postgres script
- [ ] Backend skeleton (config, Prisma, health, errors, request id, Swagger, throttling)
- [ ] Web skeleton (Next.js, Tailwind 4 + tokens, API client)
- [ ] Mobile skeleton (Riverpod, go_router, theme from tokens, API client)
- [ ] Initial migration and reference-data seed

## M3: Core platform (P0)
- [ ] Auth: register/login/refresh/logout, email verification, password reset, guest sessions, guest merge, RBAC
- [ ] Catalog: series, episodes, categories, languages, search
- [ ] Media: upload, FFmpeg HLS packaging, storage adapter, signed playback tokens
- [ ] Viewer: feed, player, series page, history/progress, favorites/likes
- [ ] Entitlement engine and episode unlocks
- [ ] Wallet and immutable ledger, coin packs, daily bonus, tasks, rewarded-ad verification
- [ ] Premium subscriptions and payment webhooks (Stripe / Google Play / Apple), refunds

## M4: Business and admin (P1)
- [ ] Super Admin: content, users, roles, economy, ads, subscriptions, payments, refunds, moderation, copyright, audit logs, settings
- [ ] Analytics events and reports (viewer, content, financial, production) with CSV export

## M5: AI (P1)
- [ ] AI gateway: provider/model registry, encrypted credentials, routing, fallback, cost tracking
- [ ] Provider adapters: Anthropic, video providers, image, ElevenLabs, Sync, ComfyUI
- [ ] Studio: projects, story bible, screenplay, characters, scenes/shots, generation, approvals, render, publish
- [ ] Localization: transcription, translation, voice, subtitles, lip sync, QC, approval

## M6: Mobile apps
- [ ] Flutter viewer app at parity for the acceptance criteria (brief section 23)
- [ ] Google Play Billing / StoreKit integration, google_mobile_ads rewarded with SSV

## M7: Quality
- [ ] Unit, integration, API and E2E tests (brief section 19 journeys); security tests; load-test script
- [ ] Adversarial review workflow and fixes
- [ ] UI verification in the browser

## M8: Delivery
- [ ] Docs from the brief section 21 list, `.env.example`, Docker files, CI, deployment guide, store release checklists
