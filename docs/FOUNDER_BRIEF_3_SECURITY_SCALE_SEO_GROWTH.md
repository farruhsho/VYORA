<!-- Source: founder document "Копировать Документ (3) (2).docx", part 2 (security, scale, SEO, growth), extracted verbatim on 2026-12-16. -->
VYORA — ENTERPRISE SECURITY, MILLION-USER SCALABILITY, SEO & GLOBAL GROWTH ENGINE

This is an additional mandatory engineering and business requirement for the existing VYORA project.

You must incorporate these requirements into the existing architecture, implementation, testing and deployment plans.

Do not create a separate disconnected system. Integrate everything into the existing VYORA platform.

Your objective is to build a secure, highly scalable, search-engine-optimized international entertainment platform with a professional growth and marketing system.

1. CYBERSECURITY — SECURITY FIRST

Act as a senior application security engineer and security architect.

Conduct a complete security assessment of the existing project.

Follow current OWASP guidance, including:

- OWASP Top 10.
- OWASP API Security Top 10.
- OWASP ASVS where appropriate.
- OWASP MASVS for mobile applications.
- Secure software development lifecycle principles.

Implement and test:

Authentication and authorization

- Secure registration and login.
- Secure password hashing.
- Multi-factor authentication support.
- Secure session management.
- Refresh-token rotation and revocation.
- Device and session management.
- Role-based and permission-based access control.
- Protection against privilege escalation.
- Secure guest sessions.
- Account recovery and verification.

API and backend security

- Input validation on every endpoint.
- SQL injection protection.
- XSS protection.
- CSRF protection where applicable.
- SSRF protection.
- Rate limiting.
- Brute-force protection.
- Bot and abuse detection.
- Secure CORS configuration.
- Request size limits.
- File upload validation.
- Malware scanning where appropriate.
- API versioning and access controls.

Financial security

- Server-authoritative wallet.
- Immutable transaction ledger.
- Idempotent payment operations.
- Secure webhook verification.
- Replay attack prevention.
- Double-spending protection.
- Payment reconciliation.
- Fraud detection.
- Refund integrity.
- Subscription entitlement validation.

Never trust coin balances, payment status or subscription status supplied by the frontend.

AI security

- Never expose provider API keys to frontend applications.
- Encrypt stored credentials.
- Secure provider configuration.
- Protect against prompt injection.
- Validate uploaded files and generated content.
- Isolate untrusted AI workflows.
- Apply generation quotas and spending limits.
- Prevent unauthorized access to private assets.
- Restrict dangerous tool execution.

Infrastructure security

- Secure Docker configuration.
- Non-root containers.
- Least-privilege service accounts.
- Network segmentation where appropriate.
- Firewall configuration.
- TLS everywhere.
- Secure secrets management.
- Dependency vulnerability scanning.
- Container image scanning.
- Database access restrictions.
- Encrypted backups.
- Disaster recovery procedures.
- Security monitoring and alerts.
- Audit logs for sensitive operations.

Security testing

Implement:

- Unit security tests.
- API authorization tests.
- Dependency scanning.
- Static analysis.
- Dynamic application testing where available.
- Authentication and session tests.
- Payment and wallet attack simulations.
- File upload security tests.
- Rate-limit tests.
- Backup restoration tests.

Never perform unauthorized attacks against third-party systems.

Create:
SECURITY_ARCHITECTURE.md
SECURITY_AUDIT.md
THREAT_MODEL.md
INCIDENT_RESPONSE.md
SECURITY_TEST_RESULTS.md

2. MILLION-USER SCALABILITY AND PERFORMANCE

Design VYORA to support growth from its first users to millions of registered users.

Important: Do not simply claim that the platform supports millions. Prove scalability through architecture, benchmarks and load tests.

Do not overload one server with all operations.

Architecture

Use a modular architecture with clearly separated responsibilities:

- Web applications.
- Mobile applications.
- API gateway.
- Authentication.
- Content catalog.
- Video delivery.
- Playback and watch progress.
- Wallet and subscriptions.
- AI orchestration.
- Video generation workers.
- Audio processing workers.
- Notifications.
- Analytics.
- Search.
- Background job processing.

Start with a modular monolith where appropriate, but design clear service boundaries so that high-load components can be separated when justified.

Do not introduce unnecessary microservices.

Video infrastructure

Video streaming must not consume the main application server's bandwidth unnecessarily.

Implement:

- Object storage.
- CDN delivery.
- HLS or another appropriate adaptive streaming format.
- Multiple resolutions.
- Adaptive bitrate.
- Thumbnail generation.
- Video transcoding queues.
- Signed URLs where appropriate.
- Protected video access.
- Caching.
- Geographic delivery optimization.
- Preloading and buffering optimization.

Evaluate Cloudflare Stream, Cloudflare R2, S3-compatible storage and other suitable providers.

Compare their actual pricing, limits, delivery costs and regional availability.

Backend performance

Implement:

- Redis caching.
- Database connection pooling.
- Database indexing.
- Query optimization.
- Pagination.
- Background jobs.
- Queue prioritization.
- Horizontal scaling.
- Stateless API instances where appropriate.
- Load balancing.
- Database read replicas when justified.
- Efficient API responses.
- WebSocket capacity management.
- Graceful degradation.

Do not perform expensive video processing, AI generation or analytics calculations inside ordinary user-facing API requests.

Use separate workers for resource-intensive operations.

Database optimization

Design the database for growth.

Evaluate:

- PostgreSQL indexing.
- Query plans.
- Partitioning for large tables where justified.
- Efficient watch-history storage.
- Analytics aggregation.
- Event processing.
- Archival policies.
- Database backup and restoration.
- Connection limits.
- Transaction integrity.

Do not partition everything prematurely.

AI workload isolation

AI generation must never bring down the viewer platform.

Implement:

- Independent generation workers.
- Separate CPU and GPU workloads.
- Queue limits.
- Job priorities.
- Provider failover.
- Timeouts.
- Retry policies.
- Dead-letter queues.
- Cancellation.
- Per-user quotas.
- Global spending limits.
- GPU utilization monitoring.
- Automatic overload protection.

If AI generation is overloaded, users must still be able to browse and watch existing episodes.

Scalability testing

Test progressive traffic scenarios:

- 100 concurrent users.
- 1,000 concurrent users.
- 10,000 concurrent users.
- 100,000 concurrent users.
- Larger simulated loads where infrastructure and test budgets permit.

Model millions of registered users separately from millions of simultaneous active users. These are very different capacity requirements.

Measure:

- Requests per second.
- Concurrent sessions.
- API latency.
- p95 and p99 response times.
- Database load.
- Cache hit ratio.
- CPU and RAM consumption.
- Network traffic.
- Video delivery throughput.
- Error rate.
- Queue depth.
- Recovery under overload.

Use k6, Locust or another appropriate load-testing tool.

Never generate artificial production traffic against live payment or third-party services.

Create a capacity report showing:

1. Current tested capacity.
2. Bottlenecks.
3. Infrastructure required for 10,000 concurrent viewers.
4. Infrastructure required for 100,000 concurrent viewers.
5. Estimated infrastructure for one million concurrent viewers.
6. Estimated monthly costs for each scenario.

Do not claim a capacity level that has not been demonstrated.

3. PROFESSIONAL SEO — GLOBAL SEARCH VISIBILITY

VYORA must be discoverable through Google and other search engines.

Build an SEO system into the actual product.

Technical SEO

Implement:

- Server-side rendering or static rendering for public pages.
- SEO-friendly URLs.
- Unique page titles.
- Meta descriptions.
- Canonical URLs.
- XML sitemaps.
- robots.txt.
- Open Graph metadata.
- Social sharing previews.
- Structured data using appropriate Schema.org types.
- Breadcrumbs.
- Proper heading hierarchy.
- Internal linking.
- Image optimization.
- Lazy loading.
- Fast page rendering.
- Mobile-friendly pages.
- Correct language and regional metadata.
- hreflang for localized pages.

Use valid structured data for TV series, episodes, videos and other content only where supported by current search-engine guidelines.

SEO content pages

Create indexable public pages for:

- Series.
- Episodes where appropriate.
- Genres.
- Categories.
- Trending stories.
- Languages.
- Public creator profiles where appropriate.
- Editorial collections.
- Public landing pages.

Do not index:

- Private user profiles.
- Wallet pages.
- Payment pages.
- Admin panels.
- Private watch history.
- Internal search results where inappropriate.
- Duplicate or thin pages.

International SEO

Support:

- English.
- Russian.
- Uzbek.
- Hindi.
- Mandarin Chinese.
- Italian.
- German.
- Spanish.
- French.
- Arabic.
- Turkish.
- Kazakh.
- Kyrgyz.
- Japanese.
- Korean.

Create a scalable localization SEO strategy.

Use correct localized URLs, hreflang relationships, language metadata and translated metadata.

Do not automatically index poor-quality machine-translated pages.

SEO analytics

Integrate:

- Google Search Console.
- Google Analytics 4.
- Bing Webmaster Tools.
- SEO performance dashboard.

Track:

- Indexed pages.
- Search impressions.
- Clicks.
- CTR.
- Search positions.
- Organic traffic.
- Organic registrations.
- Organic viewing hours.
- Conversion by landing page.
- Search performance by country and language.

Create SEO_DASHBOARD and SEO_STRATEGY documentation.

4. GLOBAL MARKETING AND GROWTH ENGINE

We will work together with Claude Code to grow VYORA internationally.

Do not treat marketing as an afterthought.

Build a marketing system and content-production workflow.

Social media channels

Prepare a strategy for:

- Instagram.
- TikTok.
- YouTube Shorts.
- Facebook.
- X.
- Telegram.
- Other relevant platforms.

We plan to operate multiple brand and regional accounts.

For example:

- VYORA Global.
- VYORA English.
- VYORA Russian.
- VYORA Central Asia.
- Other regional accounts based on real audience demand.

First research platform rules, account requirements, localization and monetization policies.

Do not create accounts without explicit founder authorization.

Multi-account management

Build an internal marketing dashboard that can manage authorized accounts.

Features:

- Account directory.
- Account ownership and access.
- Content calendar.
- Campaign management.
- Drafts.
- Approved media library.
- Captions.
- Hashtags.
- Language versions.
- Publishing schedules.
- Post performance.
- Link tracking.
- Campaign attribution.
- Reports.

Use official APIs and approved integrations wherever possible.

Do not bypass platform restrictions, automate spam, purchase fake followers, create fake engagement or evade account limits.

Respect rate limits and platform policies.

Publishing must require approval unless the founder explicitly enables an authorized automation workflow.

AI marketing content production

Integrate the VYORA Video Studio into marketing.

Claude should be able to help prepare:

- Short trailers.
- Episode teasers.
- Character introductions.
- Emotional scenes.
- Cliffhanger clips.
- Promotional advertisements.
- Behind-the-scenes content.
- Series announcements.
- New episode announcements.
- Vertical videos.
- Posters.
- Thumbnails.
- Captions.
- Localized versions.

For each campaign, prepare multiple creative variations and compare their performance.

Use only footage, music, voices and assets we have permission to use.

Marketing strategy

Develop:

- Brand positioning.
- Brand voice.
- Audience segmentation.
- Country-specific strategies.
- Content pillars.
- Weekly content calendar.
- Monthly campaigns.
- Influencer collaboration strategy.
- Referral campaigns.
- Launch strategy.
- Community management.
- Retention campaigns.
- Paid advertising strategy.

Do not spend advertising money without explicit approval.

Growth analytics

Track:

- Reach.
- Impressions.
- Video views.
- Average watch duration.
- Completion rate.
- Shares.
- Saves.
- Comments.
- Profile visits.
- Click-through rate.
- Website registrations.
- First episode views.
- Episode completion.
- Paid conversions.
- Customer acquisition cost.
- Lifetime value.
- Revenue per acquisition channel.

Create a marketing attribution system using UTM parameters and appropriate analytics events.

Do not claim a campaign succeeded based only on views. Connect marketing performance to real registrations, retention and revenue.

5. PRODUCT GROWTH AND RETENTION

Build mechanisms that encourage users to return naturally:

- Continue watching.
- Personalized recommendations.
- New episode notifications.
- Favorite series.
- Watch history.
- Daily rewards.
- Referral rewards.
- Personalized collections.
- New-series discovery.
- Relevant push notifications.
- Email notifications with user consent.

Respect notification preferences, privacy and applicable marketing laws.

Avoid deceptive dark patterns and manipulative subscription cancellation flows.

6. BUSINESS INTELLIGENCE

Create a unified executive dashboard.

Show:

- Total users.
- Daily active users.
- Monthly active users.
- Concurrent viewers.
- Guest viewers.
- Countries.
- Languages.
- Watch time.
- Retention.
- Conversion.
- Subscription revenue.
- Coin revenue.
- Advertising revenue.
- Refunds.
- AI generation costs.
- CDN and storage expenses.
- Marketing expenditure.
- Customer acquisition cost.
- Estimated profit.

Separate actual measured data from estimates and projections.

7. REQUIRED DELIVERABLES

Create and maintain:

- SECURITY_ARCHITECTURE.md
- THREAT_MODEL.md
- SECURITY_AUDIT.md
- SCALABILITY_ARCHITECTURE.md
- PERFORMANCE_BENCHMARKS.md
- CAPACITY_PLANNING.md
- INFRASTRUCTURE_COST_MODEL.md
- SEO_STRATEGY.md
- SEO_IMPLEMENTATION.md
- INTERNATIONAL_SEO.md
- MARKETING_STRATEGY.md
- SOCIAL_MEDIA_PLAYBOOK.md
- CONTENT_CALENDAR.md
- GROWTH_ANALYTICS.md
- BUSINESS_DASHBOARD.md

8. IMPLEMENTATION PRIORITY

P0:

- Authentication security.
- Wallet and payment security.
- Database integrity.
- Video delivery through CDN.
- Protection against abusive traffic.
- Basic monitoring and backups.

P1:

- Caching and database optimization.
- Background processing.
- SEO foundation.
- Analytics.
- Marketing dashboard.
- Social content production workflow.

P2:

- Horizontal scaling.
- Advanced recommendations.
- International SEO.
- Multi-account social media management.
- Advanced growth automation.

P3:

- Large-scale distributed infrastructure.
- Advanced personalization.
- International marketing automation.
- Predictive business analytics.

FINAL INSTRUCTION

Build VYORA as a secure international platform with an architecture that can grow to millions of registered users and, with appropriately provisioned infrastructure, scale toward very high concurrent traffic.

Do not overbuild infrastructure before it is needed. Establish measurable capacity targets, test bottlenecks, and scale based on real demand.

Make cybersecurity, performance, SEO and growth fundamental parts of the product.

We will work together on marketing. Claude should act as our technical growth partner: research, prepare content, analyze performance, recommend campaigns and execute only authorized actions.

Do not merely write documentation. Implement the features, test them, fix defects and maintain truthful progress reports.