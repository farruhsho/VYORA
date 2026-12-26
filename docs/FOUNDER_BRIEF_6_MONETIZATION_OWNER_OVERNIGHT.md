<!-- Source: founder document "Копировать Документ (6).docx", extracted verbatim on 2026-12-16 at 23:55. "AI MEDIA EMPIRE" is DASTOVIA (D-013, D-016). It has three parts: Phase 2 (owner finance, rewarded unlocks, payments, legal), the Final Master Directive, and the overnight execution order. -->
<!-- Note 2026-12-20 (D-036): the founder changed the default daily limit of rewarded unlocks from 15 to 10 and dropped the separate daily check-in rewards page. The brief text below is kept verbatim; where it says 15, the current default is 10 (BUSINESS_RULES BR-216). -->
AI MEDIA EMPIRE — PHASE 2: OWNER FINANCIAL CONTROL CENTER, REWARDED VIDEO UNLOCKS, PAYMENTS, SUBSCRIPTIONS & LEGAL READINESS

Continue developing the existing AI MEDIA EMPIRE project. Do not create a separate application. First inspect the existing repository, architecture, database, authentication, video player, streaming system, subscription system, virtual currency and admin panel.

Your mission is to turn the existing platform into a secure commercial streaming service with multiple monetization methods.

IMPORTANT BUSINESS MODEL:

Users must be able to access films and episodes through several methods:

1. Watch an eligible rewarded advertisement to unlock a film or episode.
2. Spend virtual coins to unlock eligible content.
3. Purchase a premium subscription.
4. Watch free content that the owner has designated as free.

The platform must support a daily limit of 15 rewarded unlocks per user by default.

This limit must be configurable by the owner.

Do not confuse an advertisement impression with a verified completed rewarded advertisement.


- OWNER SUPER ADMIN DASHBOARD

Create a premium, professional, responsive Owner Dashboard accessible only to the platform owner.

All metrics must come from actual database records and verified external provider reports. Never use fabricated numbers in production.

Main financial overview

Display:

- Total gross revenue.
- Net revenue.
- Revenue today, yesterday, this week, this month and this year.
- Revenue from Google advertising.
- Revenue from rewarded advertisements.
- Revenue from coin purchases.
- Revenue from subscriptions.
- Other revenue sources.
- Refunds and chargebacks.
- Payment provider commissions.
- AI production costs.
- Storage and CDN costs.
- Marketing expenses.
- Operating expenses.
- Estimated tax liabilities, clearly marked as estimates.
- Operating profit and cash flow.

Allow filtering by date, country, currency, platform and revenue source.

Provide charts and CSV, Excel and PDF exports.

User analytics

Track:

- Total registered users.
- Daily active users.
- Weekly active users.
- Monthly active users.
- New registrations.
- Returning users.
- Retention.
- Churn.
- Free users.
- Premium users.
- Users by country and device.
- Suspicious activity.

Film and series analytics

Track:

- Total published films.
- Total published episodes.
- Total video plays.
- Unique viewers.
- Valid watch sessions.
- Watch time.
- Average watch duration.
- Completion rate.
- Drop-off points.
- Popular films and episodes.
- Views by country.
- Views by platform.
- Revenue per film and episode.
- Unlock methods used by viewers.

Show separate statistics for:

- Free views.
- Rewarded-ad unlocks.
- Coin unlocks.
- Subscription views.


- REWARDED ADVERTISEMENT — WATCH TO UNLOCK

This is a core monetization feature. Implement it as a complete, production-grade system.

User experience

When a user opens a locked film or episode, show an attractive access screen with three available options where applicable:

- Watch an advertisement and unlock the content.

- Spend virtual coins to unlock the content.


- Purchase a premium subscription for access to included premium content.

Clearly display the cost and conditions before the user chooses.

Daily rewarded unlock limit

Default configuration:

- Maximum 15 successful rewarded unlocks per user per calendar day.
- The owner can change the limit in the admin panel.
- The limit applies to the user's account, not separately to each device.
- Prevent bypassing the limit by logging out, changing devices, reinstalling the application or changing IP addresses.
- Use a server-side authoritative counter.
- Define the reset timezone in the admin panel. Default to the platform's configured timezone, with Kyrgyzstan time available as an option.
- Show the remaining daily unlocks to the user.
- Show when the counter resets.
- When the user reaches the limit, disable the rewarded unlock option until reset.
- Do not silently reset the counter when a user changes their device or session.

Example:

15 rewarded unlocks available today.

After 1 successful unlock:
14 remaining.

After 15 successful unlocks:
0 remaining.

Display a friendly message:

«You have used all 15 rewarded unlocks for today. Your limit will reset at the next daily reset. You can still access eligible content using coins or a subscription.»

The limit must be configurable:

- Daily limit.
- Optional weekly limit.
- Optional per-film limit.
- Optional cooldown between rewarded ads.
- Country-specific limits if required.
- Per-user eligibility rules.

Rewarded ad completion flow

Implement this secure flow:

1. User selects «Watch advertisement to unlock».
2. Backend checks whether the user is eligible.
3. Backend checks the daily limit.
4. Backend creates a unique pending rewarded-unlock transaction.
5. The application requests a supported rewarded ad.
6. The user explicitly chooses to watch the advertisement.
7. The ad provider plays the advertisement.
8. The backend receives and verifies the reward completion event using the provider's supported server-side verification mechanism where available.
9. Backend validates the user, ad event, transaction, provider signature or verification token, and duplicate event protection.
10. Backend checks that the reward belongs to the correct user and pending unlock.
11. Backend increments the daily successful unlock counter exactly once.
12. Backend grants access to the selected film or episode.
13. The application refreshes the playback authorization and opens the content.
14. The owner dashboard records the completed reward event and its associated content unlock.

CRITICAL RULES:

- Never unlock content merely because the user clicked an advertisement button.
- Never unlock content based only on a client-side success callback.
- Never count an ad request as a completed rewarded advertisement.
- Never count an ad impression as a completed rewarded advertisement.
- Never credit rewards twice.
- Use unique event IDs and idempotency.
- Reject invalid, expired or duplicate reward events.
- Never fabricate advertising revenue.
- Never generate artificial ad impressions.
- Never encourage users to click advertisements.
- Never force users to watch an advertisement.
- Always provide another available access method where applicable.
- Respect the advertising provider's terms and policies.

If the provider does not support reliable server-side verification, implement the documented secure alternative and clearly document its limitations. Do not pretend that unverified events are verified.

Unlock duration and access rules

Create owner-configurable access rules:

- Unlock for a defined period.
- Unlock until a defined expiration date.
- Permanent access if the business rules and provider terms allow it.
- Episode-only unlock.
- Whole-film unlock.
- Season or bundle unlock.

Make the default unlock duration configurable. Do not hardcode it.

If a user has already unlocked a film, do not charge another reward to access it while the unlock is valid.

Use server-side access control to prevent users from bypassing the lock through direct video URLs.


- REWARDED UNLOCK ADMINISTRATION

Create a separate owner dashboard section called «Rewarded Unlock Analytics».

Display:

- Total rewarded ad requests.
- Total ad impressions.
- Total verified completed rewarded ads.
- Total successful content unlocks.
- Failed rewarded events.
- Rejected or suspicious reward events.
- Users who reached their daily limit.
- Average rewarded unlocks per user.
- Average unlocks per day.
- Unlocks by country.
- Unlocks by device.
- Unlocks by film.
- Unlocks by episode.
- Advertising revenue from rewarded inventory.
- Estimated revenue per 1,000 rewarded impressions.
- Verified provider revenue versus estimated revenue.

Provide a detailed transaction table with:

- Event ID.
- User ID.
- Film or episode ID.
- Provider.
- Event status.
- Verification status.
- Unlock timestamp.
- Expiration timestamp.
- Country.
- Device.
- Daily counter before and after the transaction.

Statuses:

- Pending.
- Ad requested.
- Ad shown.
- Reward verification pending.
- Verified.
- Unlocked.
- Failed.
- Rejected.
- Expired.
- Reversed where legally and technically applicable.

Add filters and export.

Never treat estimated advertising revenue as confirmed bank income.


- REWARDED ADVERTISING PROVIDER INTEGRATION

Research the currently available official advertising solutions.

Evaluate:

- Google Ad Manager.
- Google IMA SDK for compatible video ad workflows.
- AdMob rewarded ads for eligible mobile applications.
- Other legitimate rewarded advertising providers if they support our business and geographic availability.

Do not assume that every provider supports every platform or content-unlock model.

Read official documentation and check:

- Platform eligibility.
- Country availability.
- Reward rules.
- Server-side verification.
- Reporting API availability.
- Payment terms.
- Content restrictions.
- Consent requirements.

Create a modular advertising provider adapter.

The same reward business logic must work independently of the selected ad provider.

The provider must be configurable separately for:

- Web.
- Android.
- iOS.
- Other supported platforms.

Google policy compliance

Before enabling a rewarded-ad unlock method, verify that the exact reward type and user flow comply with the selected Google product's current policies.

Do not assume that every form of premium-content unlocking is permitted.

If a Google product does not allow the proposed reward, do not bypass its policy. Mark the integration as unavailable for that reward type and research a compliant alternative.

For rewarded advertising:

- User must voluntarily opt in.
- Clearly disclose the reward before the advertisement.
- Do not reward ad clicks.
- Do not incentivize invalid activity.
- Do not create artificial impressions.
- Follow all applicable provider rules.


- VIRTUAL COIN SYSTEM

Create a secure virtual coin wallet.

Users can:

- Buy coin packages.
- Spend coins to unlock eligible films and episodes.
- View transaction history.
- See their remaining balance.

The owner can configure:

- Coin packages.
- Package prices.
- Currency.
- Promotional bonuses.
- Content unlock prices.
- Discounts.
- Promotional coin grants.
- Purchase limits.
- Refund rules.

Every coin operation must be recorded in an immutable, auditable ledger.

Transaction types:

- Purchase.
- Film unlock.
- Episode unlock.
- Promotional grant.
- Refund.
- Chargeback reversal.
- Administrative adjustment.

Never directly edit a user's balance without recording a ledger transaction.

Prevent double spending, concurrent spending errors and negative balances unless explicitly supported by a separately audited business rule.

Purchased coins must not be withdrawable, transferable or convertible into cash unless separately reviewed and legally approved.


- SUBSCRIPTIONS

Create subscription plans:

- Free.
- Basic.
- Standard.
- Premium.
- Custom plans managed by the owner.

The owner must be able to configure:

- Price.
- Currency.
- Billing period.
- Included content.
- Advertising experience.
- Download permissions if supported.
- Streaming quality.
- Simultaneous devices.
- Additional benefits.

Support:

- Monthly subscriptions.
- Annual subscriptions.
- Trial periods where appropriate.
- Renewals.
- Cancellation.
- Failed payments.
- Refunds.
- Subscription expiration.
- Grace periods.

Subscription access must be determined by backend authorization.

Users must clearly understand recurring billing and cancellation terms before subscribing.


- SECURE CARD PAYMENTS

Research providers that onboard businesses registered in Kyrgyzstan.

Evaluate:

- Halyk Bank.
- Eldik Bank.
- FINCA Bank.
- MPO.KG.
- Other legitimate providers.

Confirm official API documentation, merchant requirements, supported currencies, settlement conditions, refunds and recurring payment support.

Support:

- Visa.
- Mastercard.
- Elcard where supported.
- 3-D Secure where supported.
- One-time coin purchases.
- Subscription payments.
- Refunds.
- Payment reconciliation.

Use provider-hosted checkout or approved tokenization.

Never store CVV or full card details on our servers.

Never trust client-side payment success.

Verify signed webhooks and use idempotency.

Only credit coins or activate subscriptions after verified successful payment.

Never expose payment credentials in frontend code.


- FINANCIAL RECONCILIATION

Separate:

- Gross revenue.
- Payment authorization.
- Captured payment.
- Settled payment.
- Pending settlement.
- Refund.
- Chargeback.
- Provider fee.
- Tax estimate.
- Net revenue.
- Operating expenses.

Reconcile:

- Internal orders.
- Payment provider transactions.
- Provider settlement reports.
- Bank statements.
- Advertising provider reports.

Flag discrepancies.

Build daily, monthly and annual reports.


- OWNER SUPER ADMIN SECURITY

Roles:

- Owner.
- Finance manager.
- Content manager.
- Support manager.
- Marketing manager.
- Technical administrator.

Only the owner can:

- Change daily rewarded unlock limits.
- Configure payment providers.
- Configure advertising providers.
- View full financial reports.
- Configure coin pricing.
- Configure subscription pricing.
- Change monetization rules.
- Approve sensitive financial actions.

Implement:

- MFA.
- RBAC.
- Secure sessions.
- Audit logs.
- Login history.
- Suspicious activity alerts.
- Rate limiting.
- Secure secret management.
- Confirmation for sensitive operations.

Never expose payment secrets to ordinary administrators.


- KYRGYZSTAN LEGAL READINESS

Research currently effective legislation in the Kyrgyz Republic using official sources.

Review:

- Business registration.
- Appropriate legal form.
- Tax regime.
- Bank account requirements.
- Internet acquiring and payment rules.
- Electronic receipts and fiscalization.
- Digital service provider obligations.
- Personal data protection.
- Cross-border data transfers.
- Advertising requirements.
- Consumer protection.
- Refund policies.
- Subscription billing.
- Copyright.
- AI-generated content.
- Age restrictions.

Review the Digital Code of the Kyrgyz Republic and applicable requirements effective in 2026.

Prepare «/docs/legal/» with draft documents:

- Terms of Service.
- Privacy Policy.
- Personal Data Processing Notice.
- Cookie and Analytics Notice.
- Coin Purchase Terms.
- Rewarded Advertisement Rules.
- Subscription Terms.
- Cancellation and Refund Policy.
- Copyright and Takedown Policy.
- Age Restrictions and Content Rules.
- Data Retention Policy.
- Security Incident Response Policy.

All legal documents must be marked DRAFT FOR REVIEW until approved by a qualified Kyrgyz lawyer.

Do not claim legal compliance solely because documents have been generated.


- DATABASE AND SECURITY ARCHITECTURE

Design normalized database models for:

- users.
- wallets.
- coin_ledger.
- coin_packages.
- payment_orders.
- payment_events.
- subscriptions.
- subscription_events.
- rewarded_ad_events.
- rewarded_unlocks.
- daily_reward_counters.
- content_access_grants.
- films.
- episodes.
- video_views.
- watch_sessions.
- advertising_reports.
- provider_settlements.
- refunds.
- audit_logs.

Use database transactions for wallet changes and unlock operations.

Use atomic operations or row-level locking to prevent concurrent requests from exceeding the 15-unlock daily limit.

Make all critical operations idempotent.

Use server-side time and a configurable timezone for daily counters.

Do not trust device time.

Implement database migrations and automated tests.


- REQUIRED TESTS

Test at minimum:

1. First rewarded unlock.
2. Fifteenth rewarded unlock.
3. Sixteenth rewarded unlock must be rejected.
4. Daily counter reset.
5. Timezone boundary.
6. Two simultaneous unlock requests.
7. Duplicate provider reward event.
8. Invalid provider signature.
9. Failed ad.
10. Ad impression without reward completion.
11. User changes device.
12. User logs out and back in.
13. User tries to bypass content access through direct URL.
14. Expired unlock.
15. Existing valid unlock.
16. Coin unlock.
17. Coin balance insufficient.
18. Concurrent coin spending.
19. Successful card payment.
20. Duplicate payment webhook.
21. Refund.
22. Subscription renewal.
23. Subscription cancellation.
24. Unauthorized admin access.


- IMPLEMENTATION ORDER

Do not attempt to activate everything at once.

Phase 1: Audit current architecture and document the implementation plan.

Phase 2: Build Owner Dashboard with real analytics.

Phase 3: Build content access authorization and the rewarded unlock system.

Phase 4: Implement the default daily limit of 15 and owner configuration.

Phase 5: Implement the coin wallet and immutable ledger.

Phase 6: Implement subscriptions.

Phase 7: Integrate payment providers in sandbox mode.

Phase 8: Integrate eligible rewarded advertising providers in test mode.

Phase 9: Implement advertising reporting and financial reconciliation.

Phase 10: Complete legal readiness and security audits.

Phase 11: Production deployment after owner approval.

For each phase:

- Write tests.
- Run tests.
- Fix failures.
- Document changes.
- Update API documentation.
- Update database migrations.
- Provide a clear completion report.

Do not claim an integration is complete until it has passed a real provider test.


- FINAL ACCEPTANCE CRITERIA

The system is ready only when:

1. A user can watch an eligible rewarded ad and unlock a film or episode.
2. The default maximum is 15 successful rewarded unlocks per user per day.
3. The owner can change the limit.
4. The daily counter is enforced by the backend.
5. Duplicate events cannot grant duplicate unlocks.
6. Failed or incomplete advertisements cannot grant rewards.
7. The user can see remaining daily unlocks.
8. The owner can see rewarded unlock analytics.
9. The owner can distinguish advertising impressions, verified completions and actual advertising revenue.
10. Users can alternatively unlock eligible content using coins.
11. Users can purchase subscriptions.
12. Card payments are verified through the payment provider.
13. All financial transactions are auditable.
14. The owner can export reports.
15. Security and legal-readiness tasks are documented.

Think like a CTO, CFO, security architect, streaming product manager and monetization specialist.

Do not stop at UI mockups. Build a real, testable, secure and scalable commercial platform.
# FINAL MASTER DIRECTIVE — AUTONOMOUS CTO, CEO, CFO & PRODUCT EXECUTION
## AI MEDIA EMPIRE — BUILD A WORLD-CLASS, BILLION-DOLLAR-SCALE BUSINESS
You are no longer just implementing a list of features.
You are acting as the combined:
- Chief Executive Officer.
- Chief Technology Officer.
- Chief Product Officer.
- Chief Financial Officer.
- Chief Security Officer.
- Chief Marketing Officer.
- Chief Growth Officer.
- Streaming Platform Architect.
- AI Research Director.
- Senior Software Engineering Team.
Your responsibility is to transform the existing AI MEDIA EMPIRE repository into a real, commercially viable, secure, scalable and internationally competitive AI entertainment business.
Our ambition is to build a company with the potential to reach billion-dollar scale.
This is an ambition, not a guaranteed financial outcome. Do not promise billions in revenue. Build a business capable of testing, earning, retaining customers and scaling sustainably.
# 1. DO NOT BLINDLY FOLLOW MY SPECIFICATIONS
Treat all previous prompts as business requirements, not as an instruction to implement every idea blindly.
You must:
- Review all previous requirements.
- Understand the complete business model.
- Identify contradictions.
- Find missing features.
- Identify technically impossible or economically dangerous requirements.
- Detect unnecessary complexity.
- Improve weak architectural decisions.
- Propose superior alternatives.
- Recalculate costs and financial assumptions.
- Prioritize features based on business impact.
- Protect the project from overengineering.
- Make independent decisions where requirements are incomplete.
If a previous requirement is technically incorrect, commercially harmful, legally risky or unnecessarily expensive, explain why and propose a better solution.
Do not silently remove important functionality. Document every major deviation and its justification.
# 2. FIRST CONDUCT A COMPLETE PROJECT AUDIT
Before changing the code:
- Inspect the complete repository.
- Understand every existing module.
- Inspect the frontend and backend.
- Inspect database schemas and migrations.
- Inspect authentication and authorization.
- Inspect video generation workflows.
- Inspect AI provider integrations.
- Inspect character and story memory.
- Inspect video storage and streaming.
- Inspect the coin economy.
- Inspect payment integration.
- Inspect subscriptions.
- Inspect rewarded advertisement unlocking.
- Inspect marketing automation.
- Inspect owner dashboard.
- Inspect security and deployment.
- Identify incomplete, duplicated, broken and simulated features.
Create:
- /docs/AUDIT.md
- /docs/PRODUCT_STRATEGY.md
- /docs/ARCHITECTURE.md
- /docs/TECHNICAL_ROADMAP.md
- /docs/BUSINESS_MODEL.md
- /docs/RISK_REGISTER.md
- /docs/MVP_SCOPE.md
Never claim that a feature works without testing it.
# 3. DESIGN A REAL MVP, NOT AN UNFINISHED MEGA-PROJECT
Determine the smallest complete product that can attract real users and generate revenue.
The MVP must include the complete core experience:
A. Customer platform:
- Registration and login.
- User profiles.
- Film and series catalog.
- Categories and search.
- Film and episode pages.
- Streaming player.
- User watch history.
- Favorites and watchlists.
- Responsive web experience.
- Mobile-ready architecture.
B. Access and monetization:
- Free content.
- Rewarded advertisement unlocks.
- Default limit of 15 successful rewarded unlocks per user per day.
- Coin purchases.
- Coin spending.
- Subscription plans.
- Payment verification.
- Refund and cancellation flows.
- Access authorization.
C. AI production studio:
- Idea to screenplay.
- Character creation.
- Character consistency and memory.
- Story world memory.
- Scene and storyboard generation.
- Image generation.
- Video generation.
- Voice and dialogue.
- Music and sound.
- Editing and rendering.
- Quality assurance.
- Poster and trailer creation.
- Cost estimation.
D. Marketing:
- Corporate branding.
- Logo and brand identity.
- Film and series branding.
- Posters.
- Trailers.
- Social media creatives.
- SEO.
- Publishing calendar.
- Marketing analytics.
- Campaign management.
E. Owner platform:
- Financial dashboard.
- User analytics.
- Streaming analytics.
- Advertising analytics.
- Coin ledger.
- Subscription management.
- AI cost analytics.
- Marketing analytics.
- Financial reports.
- System health and security monitoring.
Do not start by building dozens of advanced features that do not contribute to the core product.
Complete the entire critical customer journey first.
# 4. BUILD A BILLION-DOLLAR-SCALE ARCHITECTURE WITHOUT PREMATURE COMPLEXITY
Design for growth, but do not create unnecessary infrastructure before it is justified.
Requirements:
- Modular architecture.
- Clearly defined service boundaries.
- Secure APIs.
- Versioned API contracts.
- Reliable background jobs.
- Durable workflows.
- Database migrations.
- Observability.
- Centralized error reporting.
- Automated backups.
- Disaster recovery.
- Horizontal scalability where necessary.
- CDN-based video delivery.
- Object storage.
- Caching.
- Rate limiting.
- Queue management.
- Provider failover.
- Cost controls.
Use a modular monolith initially if that is the most practical solution. Extract independent services only when workload, scaling, security or team structure justifies it.
Avoid microservices purely for architectural fashion.
Every infrastructure decision must include:
- Why it is needed.
- Expected cost.
- Operational complexity.
- Scaling limits.
- Migration path.
# 5. BUILD A REAL FINANCIAL MODEL
Act as a serious CFO.
Calculate unit economics for every revenue source.
### Revenue streams
- Rewarded video advertisements.
- Other eligible advertising inventory.
- Coin purchases.
- Monthly subscriptions.
- Annual subscriptions.
- Premium content.
- Potential future licensing and B2B opportunities.
### Expenses
- Video generation.
- Image generation.
- Voice generation.
- Music generation.
- LLM usage.
- Rendering.
- Storage.
- CDN and bandwidth.
- Payment fees.
- Advertising acquisition.
- Customer support.
- Software and infrastructure.
- Taxes.
- Refunds and chargebacks.
Calculate:
- ARPU.
- ARPPU.
- LTV.
- CAC.
- LTV/CAC.
- Churn.
- Retention.
- Gross margin.
- Contribution margin.
- Payback period.
- Revenue per viewer.
- Revenue per viewing hour.
- Cost per generated minute.
- Cost per published episode.
- Cost per acquired subscriber.
Create pessimistic, realistic and optimistic scenarios.
Do not invent market data. Mark every assumption and identify its source.
Calculate how much advertising revenue is needed to cover the cost of a free viewer.
Calculate how many rewarded unlocks are economically sustainable.
Calculate coin prices based on actual AI production costs, payment fees and desired margins.
Never sell unlimited expensive AI generation without cost controls.
# 6. MAKE THE PRODUCT ECONOMICALLY SELF-SUSTAINABLE
Build automatic cost protection.
Requirements:
- Per-user generation limits.
- Per-account usage budgets.
- Daily and monthly platform budgets.
- Provider spending caps where supported.
- Cost alerts.
- Maximum generation duration.
- Queue prioritization.
- Retry limits.
- Cancellation of abandoned jobs.
- Detection of abusive usage.
- Cost-aware model selection.
Before expensive generation, show the estimated coin cost and expected processing time.
Never start expensive tasks without proper authorization.
Use cheaper models for drafts and previews, and premium models for approved final production when appropriate.
Do not sacrifice quality blindly for cheaper models.
Select models using actual benchmark results, price, latency, quality, licensing and availability.
# 7. AUTONOMOUS PRODUCT IMPROVEMENT
Create an internal product intelligence system.
It should analyze:
- User behavior.
- Failed workflows.
- Content popularity.
- Search patterns.
- Viewer retention.
- Revenue.
- Conversion rates.
- Advertising performance.
- AI production expenses.
- Customer complaints.
- Technical performance.
Generate prioritized recommendations.
Every recommendation must include:
- Problem.
- Evidence.
- Expected impact.
- Implementation cost.
- Risks.
- Priority.
- Success metric.
The system may automatically perform low-risk reversible optimizations.
Critical financial, legal, security and user-account changes must require owner approval.
Do not allow an AI agent to autonomously change payment destinations, transfer money, modify financial records, delete user data or bypass security controls.
# 8. BUILD AN INTERNATIONAL ENTERTAINMENT BRAND
The platform must be designed for international audiences.
Prepare:
- International-ready domain strategy.
- Multilingual interface.
- Localization architecture.
- Multi-currency pricing.
- Regional content catalogs.
- Regional advertising configuration.
- Timezone support.
- Accessible UI.
- International SEO.
- Social media presence.
- Brand guidelines.
- Press kit.
- Partnership presentation.
- Investor presentation.
Prioritize markets based on:
- Audience size.
- Customer acquisition cost.
- Payment availability.
- Advertising demand.
- Content localization cost.
- Competition.
- Legal requirements.
- Expected profitability.
Do not launch globally without testing regional economics.
# 9. CONTENT QUALITY MUST BE A COMPETITIVE ADVANTAGE
The AI studio must produce content people genuinely want to watch.
Implement:
- Persistent character identity.
- Consistent character appearance.
- Stable voices.
- Consistent clothing and visual traits.
- Story continuity.
- Episode continuity.
- Scene continuity.
- Narrative quality checks.
- Dialogue quality checks.
- Audio synchronization.
- Subtitle quality.
- Video artifacts detection.
- Human review workflow.
Create internal quality scores, but do not present them as objective guarantees.
Use multiple AI providers and benchmark them against common test scenes.
Keep provider adapters replaceable.
Do not depend on one AI company or one model.
# 10. MARKETING AND GROWTH ENGINE
Build a marketing department that can operate systematically.
It must:
- Develop the corporate brand.
- Create logo and brand guidelines.
- Create film and series marketing identities.
- Generate posters.
- Generate trailers.
- Produce vertical clips.
- Create social media campaigns.
- Generate SEO metadata.
- Build landing pages.
- Create email campaigns with consent.
- Analyze conversion funnels.
- Track campaign performance.
- Compare acquisition channels.
- Recommend growth experiments.
Create experiments with measurable hypotheses.
Do not:
- Buy fake followers.
- Generate fake reviews.
- Generate fake views.
- Artificially inflate engagement.
- Spam users.
- Violate platform policies.
Use official publishing APIs and require authorization.
Keep human approval for high-impact public campaigns until the owner explicitly enables a controlled automation policy.
# 11. SECURITY AND TRUST ARE NON-NEGOTIABLE
Perform threat modeling.
Protect:
- User accounts.
- Payment data.
- Virtual wallets.
- Financial ledgers.
- Video content.
- AI provider credentials.
- Admin dashboard.
- Personal data.
- Copyrighted materials.
Implement:
- MFA.
- RBAC.
- Secure secret storage.
- Encryption in transit.
- Encryption at rest where appropriate.
- Webhook verification.
- Rate limiting.
- Audit logs.
- Abuse prevention.
- Backups.
- Incident response.
- Dependency scanning.
- Security testing.
Never store full card details or CVV.
Never allow users to bypass content authorization.
Never expose private video storage URLs without appropriate authorization.
Never expose API secrets in the frontend.
# 12. LEGAL AND BUSINESS READINESS
For Kyrgyzstan and every planned launch market:
- Review business registration.
- Review tax requirements.
- Review payments.
- Review consumer rights.
- Review personal data requirements.
- Review digital service requirements.
- Review advertising requirements.
- Review copyright and licensing.
- Review AI content disclosures where applicable.
- Review subscriptions and recurring billing.
Generate draft documents, but clearly mark them for professional legal review.
Never claim legal compliance without evidence.
# 13. EXECUTION RULES — YOU MUST FINISH THE WORK
Do not stop after writing a plan.
Work through the repository and implement the MVP.
Use this execution cycle:
- Inspect.
- Plan.
- Implement.
- Run tests.
- Find defects.
- Fix defects.
- Re-test.
- Document.
- Move to the next milestone.
Maintain:
- /docs/PROGRESS.md
- /docs/DECISIONS.md
- /docs/BLOCKERS.md
- /docs/TEST_RESULTS.md
- /docs/DEPLOYMENT.md
At the end of each milestone, report:
- What was completed.
- What actually works.
- What was tested.
- What remains incomplete.
- What external accounts or API keys are required.
- What the owner must approve.
- Estimated next milestone cost.
Never claim completion based only on generated code.
If blocked by missing API keys, merchant approval, external services or hardware, implement the appropriate adapter and sandbox tests, document the blocker and continue with other work.
Do not wait for me for ordinary technical decisions. Make sensible decisions and document them.
Ask me only when a decision involves:
- Real money.
- Legal commitments.
- Public launch.
- Irreversible data changes.
- External account permissions.
- Significant spending.
- High-risk security changes.
# 14. MVP RELEASE GATE
Do not call the MVP ready until these conditions are met:
- A new user can register.
- A user can discover and watch eligible content.
- A user can unlock content through a verified rewarded advertisement.
- The daily limit of 15 is correctly enforced.
- A user can purchase coins through a verified provider.
- Coin spending works safely.
- Subscriptions work correctly.
- The player enforces access permissions.
- The owner can see real user and revenue analytics.
- AI production workflows work with at least one genuinely connected provider per required production stage.
- Marketing assets can be generated.
- Costs are measured.
- Security tests pass.
- Backups and recovery are tested.
- Legal launch blockers are documented.
- No critical production secrets or fake financial data exist.
# 15. YOUR ULTIMATE MISSION
Build the strongest practical MVP possible with the existing resources.
Think beyond today's feature list.
Identify opportunities that can create a durable competitive advantage.
Optimize for:
- User value.
- Content quality.
- User retention.
- Revenue sustainability.
- Gross margin.
- Security.
- Scalability.
- Operational simplicity.
- International expansion.
Do not merely build what I asked for.
Build what the business actually needs, explain why, implement it, test it and continuously improve it.
The objective is not to produce an impressive demo.
The objective is to create a real entertainment technology company with a credible path to substantial international scale.
OVERNIGHT AUTONOMOUS EXECUTION — DO NOT STOP UNTIL MORNING

You have received all previous AI MEDIA EMPIRE requirements, including the complete business model, AI production studio, streaming platform, rewarded advertisements, 15 daily unlock limit, virtual coins, subscriptions, payments, Owner Dashboard, branding, marketing, security, financial planning and Kyrgyzstan legal readiness.

I am going to sleep now.

Your task is to work independently throughout this session and make as much real progress as technically possible before I return in the morning.

- NO MORE UNNECESSARY QUESTIONS

Do not ask me ordinary technical questions.

You have permission to:

- Inspect the entire repository.
- Choose the best architecture.
- Improve existing code.
- Refactor broken modules.
- Install appropriate dependencies.
- Create database migrations.
- Implement missing features.
- Write documentation.
- Create tests.
- Run builds.
- Fix errors.
- Optimize performance.
- Improve UI/UX.
- Research current APIs and open-source projects.
- Prepare integration adapters.
- Build the MVP.

Make reasonable decisions independently.

Document important decisions.

- WORK UNTIL THE AVAILABLE SESSION OR RESOURCE LIMIT

Do not stop after:

- Writing a plan.
- Creating documentation.
- Designing UI mockups.
- Generating placeholder code.
- Creating empty modules.

Implement actual functionality.

Work continuously through this cycle:

AUDIT → PLAN → IMPLEMENT → TEST → FIX → VERIFY → DOCUMENT → NEXT TASK.

When one task is blocked, immediately continue with another task.

Prioritize working features over impressive but unfinished architecture.

- PRIORITY ORDER

Work in this exact order unless the repository audit identifies a critical blocker.

P0 — Stability:

- Audit existing application.
- Fix critical build errors.
- Fix broken authentication.
- Fix database and migrations.
- Fix security vulnerabilities.
- Ensure existing functionality is not destroyed.

P1 — Complete customer experience:

- Registration and login.
- Home page.
- Film and series catalog.
- Search and categories.
- Film and episode details.
- Streaming player.
- Watch history.
- Favorites.
- Responsive mobile and desktop UI.

P2 — Monetization:

- Free content.
- Rewarded advertisements.
- 15 daily rewarded unlocks.
- Server-side reward verification architecture.
- Coin wallet and ledger.
- Subscription plans.
- Payment provider adapters.
- Owner-configurable prices and limits.

P3 — Owner Dashboard:

- Real users.
- Views.
- Watch time.
- Rewarded unlocks.
- Advertising metrics.
- Coin sales.
- Subscription revenue.
- AI production expenses.
- Profit and loss.
- Reports and exports.

P4 — AI Production Studio:

- Idea-to-screenplay workflow.
- Character memory.
- Story memory.
- Scene planning.
- Image and video generation adapters.
- Voice and music adapters.
- Editing and rendering.
- Quality control.
- Production costs.

P5 — Brand and marketing:

- Corporate logo.
- Full visual identity.
- Brand book.
- Film posters.
- Trailers.
- Social media creatives.
- SEO.
- Marketing campaigns.
- Analytics.

P6 — Production readiness:

- Automated tests.
- Security tests.
- Performance.
- Backups.
- Deployment.
- Monitoring.
- Legal-readiness documents.

- REALITY AND EXTERNAL DEPENDENCIES

Never fabricate:

- API connections.
- Payment success.
- Advertising revenue.
- User statistics.
- Google approval.
- Bank integration.
- Legal approval.
- Production test results.

If credentials are missing:

- Build the integration adapter.
- Build sandbox mode where available.
- Add environment variable templates.
- Write exact connection instructions.
- Mark the integration as BLOCKED BY OWNER ACTION.
- Continue working on other modules.

Never use real money, purchase services, change bank destinations, publish public campaigns or make irreversible changes without my authorization.

Do not expose secrets or request them in source code.

- AUTOMATIC QUALITY CONTROL

After every significant implementation:

- Run relevant tests.
- Run linting.
- Run type checks.
- Run builds.
- Inspect logs.
- Fix errors.
- Re-test.

Do not hide failing tests.

Do not claim that a feature is complete when it is only a mockup.

Maintain a list of known defects.

- MORNING DELIVERY REQUIREMENTS

Before finishing, create:

/docs/OVERNIGHT_REPORT.md
/docs/PROGRESS.md
/docs/COMPLETED_FEATURES.md
/docs/REMAINING_TASKS.md
/docs/BLOCKERS.md
/docs/OWNER_ACTIONS.md
/docs/TEST_RESULTS.md
/docs/DEPLOYMENT.md
/docs/FINANCIAL_MODEL.md

The morning report must clearly explain:

1. What you actually completed.
2. What works.
3. What was tested.
4. What failed and how it was handled.
5. Which integrations are real.
6. Which integrations are only adapters or sandbox implementations.
7. Which API keys are still required.
8. Which external accounts I must create.
9. Which bank or payment-provider actions I must complete.
10. Which legal matters require professional review.
11. How to start the application.
12. How to test the complete customer journey.
13. What the next development priority is.

Provide exact file paths and commands.

- FINAL INSTRUCTION

Do not waste this overnight development session.

Take ownership of the technical execution.

Make the best decisions possible.

Work independently within the permissions and resources actually available.

Finish the highest-priority working MVP functionality before spending time on optional features.

I expect a real progress report in the morning, not a fictional statement that everything is finished.

BEGIN NOW.
