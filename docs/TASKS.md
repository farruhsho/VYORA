# DASTOVIA — Milestones and tasks

Status: `[x]` done · `[~]` in progress · `[ ]` not started · `[!]` blocked (reason)

## M0: Inspection
- [x] Inventory repo and toolchain
- [x] git init, monorepo layout, founder brief saved

## M1: Discovery and architecture
- [x] Research: competitors, OSS repos, video/image AI APIs, audio/LLM/lip-sync APIs, monetization, infrastructure, ad and payment providers, Kyrgyz law, financial model
- [x] `docs/RESEARCH_REPORT.md`, `docs/PRODUCT_REQUIREMENTS.md`, `docs/BUSINESS_RULES.md` (2.1)
- [~] Brand: name, rules, tokens done; final logo files in progress
- [x] Navigation, screen specs, components and user flows
- [x] Prisma schema, integrity SQL, contracts package, ARCHITECTURE.md, DATABASE.md, IMPLEMENTATION_PLAN.md
- [x] Adversarial architecture review and fixes; collected requests of research, law, finance and tools (ARCHITECTURE 27 and 28)

## M2: Foundation (P0)
- [x] Root workspace, lint/format config, dev Postgres script
- [x] Backend foundation, wave 0 (config, Prisma, health, errors, settings, jobs, rate limits, audit, events, webhooks intake)
- [x] Web foundation and viewer (W1-5), walked in real Chrome against the real API (2026-12-18)
- [~] Mobile foundation and viewer (W1-6): analyze and 154 tests green; not walked on a device yet
- [x] Migrations 0001 to 0007 and the reference-data seed
- [x] Integration of wave 1: modules registered, migration 0006, change requests, all checks green (`docs/TEST_RESULTS.md`)
- [x] Integrator leftovers of wave 1: `scripts/check-routes.mjs` in CI, `analytics.rollup` per title (S-7), `rights.expire` and `rights.warn`, VERSION_CONFLICT (K-011), contract fields of K-015 (2026-12-19, branch `wave2-integration`, PR #1)

## M3: Core platform (P0)
- [x] Auth: register/login/refresh/logout, email verification, password reset, guest sessions, guest merge, RBAC
- [x] Catalog: series, episodes, categories, languages, search (W1-2, W1-4)
- [x] Media: upload, FFmpeg HLS packaging, storage adapter, signed playback tokens (W1-1; R2 and ClamAV not tested against the real services)
- [x] Viewer: feed, player, series page, history/progress, favorites/likes (W1-3 to W1-5)
- [~] Entitlement engine and episode unlocks: decision, free and locked episodes done (W1-3); unlocks by coins, ads and plans come with wave 2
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

## M9: Video tools lab (brief 2)
- [ ] Verify the 9 named repos: existence, source, activity, issues, license, install and run in isolation, real test MP4 checked with ffprobe
- [ ] Find and test stronger alternatives: AI editing, photo-to-video, local AI video generation (GPU 8 GB), TTS/STT/lip-sync, visual timeline editor, Claude Code control (CLI/MCP)
- [ ] Standard test: 5 photos + 3 clips + script + audio + subtitles, rendered as a 30–45 s 1080×1920 ad with music, voice-over, subtitles and transitions
- [ ] Write `docs/video/{VERIFIED_VIDEO_REPOSITORIES,VIDEO_TOOLS_TEST_RESULTS,VIDEO_TOOLS_LICENSE_AUDIT,VIDEO_STUDIO_INTEGRATION_PLAN,VIDEO_STUDIO_IMPLEMENTATION_STATUS}.md`
- [ ] Build the DASTOVIA Video Agent (CLI + MCP for Claude Code, a backend render worker, a web timeline editor), with free local tools first and paid providers as options

## M10: Security, scale, SEO, growth (brief 3)
- [ ] Amend the architecture: MFA, device/session management, SSRF guard, upload validation and scanning, bot/abuse detection, reconciliation, fraud signals, AI quotas and spending limits, worker isolation, dead-letter queues
- [ ] SEO: SSR public pages, slugs, sitemaps, robots.txt, canonical URLs, OG tags, JSON-LD, hreflang, noindex rules, quality gate for machine-translated pages
- [ ] Marketing module: account directory, calendar, campaigns, drafts, approvals, media library, UTM attribution, reports. Publishing only through official APIs and only with approval
- [ ] Load tests with honest measured capacity (k6/autocannon), plus a capacity and cost model for 10k, 100k and 1M concurrent viewers
- [ ] Write the docs: SECURITY_ARCHITECTURE, THREAT_MODEL, SECURITY_AUDIT, INCIDENT_RESPONSE, SECURITY_TEST_RESULTS, SCALABILITY_ARCHITECTURE, PERFORMANCE_BENCHMARKS, CAPACITY_PLANNING, INFRASTRUCTURE_COST_MODEL, SEO_STRATEGY, SEO_IMPLEMENTATION, INTERNATIONAL_SEO, SEO_DASHBOARD, MARKETING_STRATEGY, SOCIAL_MEDIA_PLAYBOOK, CONTENT_CALENDAR, GROWTH_ANALYTICS, BUSINESS_DASHBOARD

## M11: Character identity engine (brief 4)
- [ ] Research: identity-consistency techniques (reference adapters, per-character LoRA, reference-to-video), face-similarity models with commercial-safe licenses, and character design for vertical dramas
- [ ] Local cinematic stack on the RTX 4070 (8 GB): photoreal stills, reference sheets, image-to-video
- [ ] Acceptance test series: 2 adult leads + 2 adult supporting characters, several scenes varying angle, expression, clothing, lighting and location; measured similarity against the canonical references, with deviations documented
- [ ] Persistent Character Identity System and Character Bible: schema, versioning, approve/reject/lock, a continuity state per scene, QC with human review, regeneration on defects
- [ ] Character Library in Studio: gallery, compare, lock, version history, scene history, voice identity

## M12: Quality, branding and marketing department (brief 5)
- [ ] Model registry refresh: every video, image, voice and music model the brief names plus newcomers, with sources and dates
- [ ] Automated model evaluation system (identical prompts and reference assets), dated benchmark report, per-task recommendation
- [ ] Cinematic Quality Director: multi-stage quality pipeline (draft, director review, premium generation, technical QA, mastering), regeneration per shot only
- [ ] Corporate identity: five creative directions as editable vector logos, brand book, animated logo, intro/outro, SVG/PDF/PNG exports, similarity checks
- [ ] Film branding system: logo, posters, character posters, thumbnails, title cards, press kit per production, with stored asset metadata
- [ ] Marketing department: 12 agent roles, the 13-step campaign pipeline, platform packages (Instagram, YouTube, TikTok), experiments, marketing analytics
- [ ] Marketing acceptance test: the 17 deliverables for one finished film, with honest "awaiting configuration" for paid providers and unconnected accounts

## M13: Models and production without Claude (brief 7)

- [x] Verify Qwen4, Qwen-Image-3.0, Wan 2.2, Wan 3.0, HappyWan on official sources (`docs/research/models-brief7-2026-12.md`)
- [x] Pinned model registry and profiles (`production/models/`)
- [x] Router with fallback on quota, billing and outage; resumable runner, journal, spend ledger, GPU lock (`production/dastovia_production`, 91 tests)
- [x] Provider-neutral skills, `production/CONTEXT.md`, `AGENTS.md`, `QWEN.md`
- [x] Character Bible and 40 reference jobs (`docs/series/rang-pepel/CHARACTER_BIBLE.md`, `production/jobs/rang-pepel/`)
- [x] Benchmark plan, rubric, contracts, costs (`production/benchmarks/2026-12-film/`)
- [ ] Run the reference jobs and benchmark arm A after the series (GPU)
- [ ] Local free text model (llama.cpp + Qwen3.5 GGUF) once disk allows
- [ ] Comparison report and the choice of the production mix

## Video Studio MVP (2026-12-20, branch feature/video-studio)

- [x] Design: scouts, 3 designs, judge, spec (`docs/design/VIDEO_STUDIO_SPEC.md`)
- [x] WP-1 AI gateway core, WP-2 ComfyUI adapter + presets/lint, WP-3 studio story, WP-4 studio shots, WP-5 web kit, WP-6 web screens (each reviewed and fixed)
- [x] Wiring: AppModule, seed, env, contracts, nav, i18n, dev kit
- [ ] End-to-end walk against a real local ComfyUI on the GPU
- [x] Merge with the site branch `feature/player-reels-ads` (2026-12-23, branch `feature/studio-happywan`); the deleted 5B model is no longer offered
- [x] HappyWan at fal.ai and Alibaba, server part: adapters, keys, prices, limits, tests against a fake seller (D-045)
- [x] HappyWan, screens: keys of both sellers, limits page, seller rows with today's price, VAT note, confirmation of the price, link to the studio in the admin menu
- [x] HappyWan, fixes after the review: repeated retry, lost answers behind the proxy, single-use confirmations, one spare second in the limits, last look before sending, paid files on an unknown host, start without a free video model, honest failure and cancel texts
- [x] Simple by default (`docs/design/SIMPLE_UI.md`, 2026-12-24): home with two cards, a series from a Word or text file, one card to approve the script, short clip form, menu with words, «?» instead of paragraphs, finance and ads with one next step
- [x] «Актёры»: characters of a series on the server (9 routes) and their page, the row in the clip form, the path «1 Актёры → 2 Сценарий → 3 Съёмка»
- [x] The database specs of the actors (`apps/backend/test/studio-characters`) and one look at the new screens in a browser, about 1100 px and a phone
- [x] One pasted prompt becomes one clip (D-047): cards, one price, one order; walked by two testers, on the stand (2026-12-24)
- [x] Subtitles from the script under the finished film, with a file for viewers and an .srt (2026-12-24)
- [x] «Нарисовать 4 лица» and the full height for an actor, free, local model (2026-12-24)
- [ ] First faces drawn by the real model with these prompts; ComfyUI on demand on the stand (K-057, K-058)
- [ ] The first real HappyWan take of the founder: price, colours, sound, file host (K-043, K-054)
- [ ] HappyWan, first real take by the founder: key, limits, 480p, a few seconds (K-043)
- [ ] K-040 to K-042
- [ ] Founder review of the draft PR
