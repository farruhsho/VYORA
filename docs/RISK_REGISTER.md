# DASTOVIA: risk register

_2026-12-17. A short index for decisions. Details and status: [RISKS.md](RISKS.md). Defects: [KNOWN_ISSUES.md](KNOWN_ISSUES.md)._

Order: what can end the project comes first. "New" means not in RISKS.md yet; the orchestrator gives it a number there.

| # | Risk | Likely | Damage | Early sign | What we do | Who | Detail |
|---|---|---|---|---|---|---|---|
| 1 | People do not finish the stories | Medium | Fatal | Fewer than half of the viewers of episode 1 reach episode 5 | Pilots of five episodes; no season before that test | Founder, studio | New; PRODUCT_STRATEGY.md |
| 2 | A Kyrgyz company cannot sell inside the Android app; Stripe is closed too | Certain; Apple unknown | Very high | Store registration form | Ads in the app, Freedom Pay on the site; a lawyer compares a second company in Kazakhstan | **Founder** | New; payments research section 6 |
| 3 | Bought viewers never pay back | High | High | LTV/CAC under 1.5 after 60 days | No paid installs; clips and search first | Founder | New; FINANCIAL_MODEL.md section 7 |
| 4 | The name: DASTORIA is one letter away and active; no trademark search | Medium | High | Letter from a lawyer, confused viewers | Clear it before domains, stores and ads; code is ready to change it | **Founder, lawyer** | R-007, D-019 |
| 5 | Streaming needs a state distribution certificate for each film in Kyrgyzstan | Unknown | Very high | Answer of the Cinema Department | Ask in writing before the first public showing | **Founder, lawyer** | New; KG_LEGAL_READINESS.md section 13 |
| 6 | Our bank or payment provider is sanctioned or loses its licence, and payouts stop | Medium | High | EU and US lists, National Bank notices | Check on the day of opening; second acquirer ready; small balance kept there | **Founder** | New; payments research section 2 |
| 7 | Product rules conflict with Kyrgyz law: refunds, age 14, som prices, receipts, Kyrgyz language | Certain until fixed | High | Conflicts B-01 to B-17 | Fix or clear each one before payments open | Architect, lawyer | New; KG_LEGAL_READINESS.md section 16 |
| 8 | Faces, hands and motion look artificial | High | High | Shots need more than three takes | Locked characters, automatic check, human approval | Studio | R-003 |
| 9 | A season costs more than it earns | Medium | High | Cost per finished minute above $33 | Budget per project, stop at the limit, cheaper model for drafts | Owner | R-004 |
| 10 | Published video uses a model, voice or track without commercial rights | Medium | High | A model without a recorded licence in the job log | Registry refuses it; check before publishing | Studio | R-005 for voices; the rest new |
| 11 | Ad income in Central Asia is a guess; ads may not be filled | High | Medium | Network report after the first 10,000 ads | Ads are planned as retention, at 5% to 15% of income | Owner | New; FINANCIAL_MODEL.md section 4, ads research section 4 |
| 12 | Rewards claimed by bots | Medium | Medium | Rewards without matching impressions | Signed server check, limit of 15, no coins for ads | Backend | R-009 |
| 13 | Cloudflare objects to our video delivery | Low | High | Their answer in writing | Ask before launch; second driver ready. On Stream an ad in Asia earns less than the delivery costs | **Founder** asks | New; infrastructure.md section 2 |
| 14 | Error or theft in coins and payments | Low | Very high | Daily comparison of ledger and provider reports | Server only, one transaction, ledger that cannot be edited, tests of parallel use | Backend | New |
| 15 | Store rejects the app: digital goods, AI content, age rating | Medium | High | Review notes | No sales and no mention of web payment in the app until the current store rules are read; policy check before submission | Mobile | R-002 |
| 16 | Kyrgyz, Uzbek and Kazakh voices sound wrong | High | Medium | Native listeners | A native speaker approves each dub. In Kyrgyzstan a Kyrgyz track seems to be a legal duty, so subtitles alone may not be enough | Studio | R-006 |
| 17 | Scope: 838 routes and six briefs | High | High | Wave 1 not usable while wave 4 is under way | MVP_SCOPE.md decides; unfinished parts stay hidden | Orchestrator | New |
| 18 | iPhone version cannot be tested here | Certain | Medium | - | Android and web first; CI builds iOS | Founder: a Mac | R-001 |
| 19 | One person holds every account and decision | High | High | - | Second administrator, recovery codes stored offline | **Founder** | New |
| 20 | Personal data leaves the country: Kyrgyzstan recognises no foreign country as safe yet; other countries not checked | High | High | Lawyer's answer | Contracts with each processor, consent where needed; ask before each new country | Lawyer | New; KG_LEGAL_READINESS.md section 7 |

Review on the first day of each month and at every gate in FINANCIAL_MODEL.md section 8. A risk leaves the list only with evidence.
