DRAFT FOR REVIEW - NOT LEGAL ADVICE

# Kyrgyz Republic: legal readiness

Read date for every source below: **2026-12-17**. Prepared by an AI assistant from official texts. **Nothing here says that the product complies with the law.** A qualified Kyrgyz lawyer and an accountant must confirm it before any document is published or any payment is taken.

## 1. The answer in short

1. **The product cannot take real payments in Kyrgyzstan yet.** The repository records no legal entity, bank account, acquiring contract or fiscal software. These are founder steps (section 17).
2. **The best tax route to check first is the Park of Creative Industries (ПКИ), not the High Technology Park (ПВТ).** The list of ПКИ activities names the distribution of films on online platforms, and residents pay 0% single tax until 31 July 2031. The ПВТ wants 80% export and software work, which does not fit a streaming service.
3. **The Digital Code has been in force since February 2026** and replaces the old personal data law. It sets short deadlines: 72 hours for incidents, 7 working days for data requests, 5 working days for complaints, 1 month's notice for changes to the terms.
4. **Seventeen points need a change in the product or a lawyer's approval** (section 16). The heaviest are: refunds of unused subscription time and unspent coins, minimum age, Kyrgyz language, fiscal receipts, prices in som.
5. **Two questions can stop the launch and only an authority can answer them**: whether an online platform needs a state distribution certificate for each film (section 13), and whether a ПКИ resident working on the internet may use the single tax (section 4).

## 2. How to read this document

| Mark | Meaning |
|---|---|
| **OFFICIAL** | I read the text in the state database of legal acts (cbd.minjust.gov.kg) or on a state body's own site |
| **SECONDARY** | News or a guide, not the act itself |
| **UNVERIFIED** | I found no source, or the source could not be opened. Do not rely on it |
| **B-01 ... B-17** | A conflict between a product rule and the law, listed in section 16 and repeated in the drafts |

The database labels an act "Действует" (in force). Where its card disagrees with the text, I say so. Fines are counted in calculation units (расчетный показатель). The size of 100 som per unit is **SECONDARY**: it follows from K-News, which gives 650 units as 65,000 som [N1]. The official act on the unit opens without text in the database.

### Placeholders in the drafts

The founder fills these in once. The name of the product is never typed by hand: `[PLATFORM NAME]` comes from `BRAND` in `packages/contracts/src/brand.ts`.

| Placeholder | What goes there |
|---|---|
| `[PLATFORM NAME]` | Public name from `BRAND` |
| `[LEGAL ENTITY]` | Full registered name, for example ОсОО "..." |
| `[REG NUMBER]`, `[ИНН]` | State registration number and tax number |
| `[LEGAL ADDRESS]`, `[ACTUAL ADDRESS]`, `[PHONE]` | Registered and real address, phone |
| `[SITE URL]` | Address of the site |
| `[SUPPORT EMAIL]`, `[PRIVACY EMAIL]`, `[COPYRIGHT EMAIL]`, `[SECURITY EMAIL]` | Working mailboxes that a person reads |
| `[HEAD NAME]`, `[DATA OFFICER]` | Head of the company; person responsible for personal data |
| `[PAYMENT PROVIDER]`, `[AD PROVIDER]`, `[HOSTING PROVIDER]`, `[HOSTING COUNTRY]` | Contracted partners |
| `[RESET TIMEZONE]` | Time zone of the daily reset; proposed Asia/Bishkek |
| `[REGULATOR]`, `[REGULATOR CONTACT]` | The state body that handles complaints about digital services; not identified yet |
| `[PRICE]`, `[DAILY LIMIT]` | Approved prices and the daily purchase limit, in som |
| `[PLAN CONTENT]`, `[PLAN ADS]`, `[QUALITY]`, `[STREAMS]` | Contents of each plan |
| `[MAINTENANCE HOURS]`, `[REFUND DAYS]`, `[RENEWAL REMINDER DAYS]`, `[PAYMENT RETENTION]` | Periods the founder and the lawyer choose |
| `[MAIL PROVIDER]`, `[FISCAL PROVIDER]`, `[... COUNTRY]`, `[RECIPIENT]`, `[AD COOKIES]` | Further partners, their countries and their cookies |
| `[INCIDENT LEAD]`, `[TECH LEAD]`, `[COMMUNICATIONS LEAD]`, `[LAWYER]`, `[PAYMENT CONTACT]` | People and contacts for incidents |
| `[LANGUAGE VERSION]` | The version that wins if translations differ |
| `[VERSION]`, `[EFFECTIVE DATE]` | Version and start date of the document |

## 3. Registration and legal form

| Fact | Source |
|---|---|
| A legal entity must be registered; registration is by application and goes into an open state register | OFFICIAL, Civil Code part I Art. 86 [A1] |
| The Ministry of Justice registers within **3 working days**; 5 working days for foreign and financial organisations | OFFICIAL, Regulation No. 257 of 17.04.2026, items 18-19 [A2] |
| One window: no separate registration with the tax service, statistics or the Social Fund | OFFICIAL, same, items 62-64 [A2] |
| Data on every **beneficial owner** must be given, and every change reported | OFFICIAL, same, items 55, 66-67 [A2] |
| Papers in a foreign language need a notarised translation into Kyrgyz or Russian | OFFICIAL, same, item 44 [A2] |
| Changes of 9 November 2026 (No. 746) apply from 20 November 2026: notarised signatures of founders (the article names re-registration of companies other than joint-stock ones), a fee for each review, main activity in the register | SECONDARY [N2]; the amended text itself is OFFICIAL [A2] |
| An ОсОО (limited liability company) can have one founder, who risks only the contribution | OFFICIAL, Law No. 60 of 1996, Art. 36 and the general part [A3] |
| ОсОО: up to 30 founders, no minimum capital, capital paid within one year | State guide of June 2026 [S1] |
| A sole trader (ИП) may do business after registration; rules for companies apply to him | OFFICIAL, Civil Code Art. 58 [A1] |

**Proposal:** one ОсОО with the founder as the only participant. It separates personal property from business debts and is what banks and app stores expect.

**The product must:** show the company's data on the site and in the apps (section 8). Store accounts, acquiring and ad contracts must belong to the same company.

**A lawyer must confirm:** the form; the charter with the ПКИ activities written in it (the ПКИ order asks for this, item 5 [A5]); who owns the rights to films already made by the founder personally, and how they pass to the company.

## 4. Tax regime

| Regime | What it costs | Fits the product? | Source |
|---|---|---|---|
| **General** | Profit tax 10%, VAT 12%, sales tax 2% of VAT-taxable services | Yes, always open. VAT registration comes with tax registration, without a turnover threshold | OFFICIAL, Tax Code Art. 240, 254, 255, 368 [A6] |
| **Single tax** (общий вариант) | 4% non-cash, 6% cash | **Doubtful.** Art. 419(2)(8) excludes a business working "in the field of cellular communication and on the internet" | OFFICIAL, Tax Code Art. 418-423 [A6] |
| **Park of Creative Industries (ПКИ)** | Single tax **0% from 1 Aug 2026 to 31 Jul 2031**, then 1%. Plus 1% of revenue to the ПКИ directorate each quarter. Staff income tax 5% | **Best candidate** | OFFICIAL, Tax Code Art. 423(6), 197(2)(3) [A6]; Law No. 88 of 2022, Art. 8, 14 [A4] |
| **High Technology Park (ПВТ)** | No profit tax, sales tax or VAT on supplies. 1% to the directorate. Staff income tax 5% | **No** for the streaming service. Perhaps for a separate software company | OFFICIAL, Law No. 84 of 2011, Art. 4, 6, 7 [A7]; Tax Code Art. 434 [A6] |

**Why ПКИ fits.** At least 90% of revenue must come from listed activities (Law No. 88, Art. 8 [A4]). The list in the edition of 2 July 2026 [A8] names:
- 59.11: making films, video and series, visual effects, scripts;
- 59.12: editing, dubbing, subtitles;
- **59.13: distribution of films on online platforms**, and distribution and monetisation of material on internet platforms;
- 62.01: software development, including AI.

**What ПКИ asks for** (order No. 327 of 23.06.2023 [A5]): an application with a business plan for a new company; up to 15 working days at the directorate and 15 at the supervisory board; a check after six months; a yearly **audit if revenue is above 8 million som in 12 months**.

**Why ПВТ does not fit.** 90% of income must come from software, IT export or call centres; a year after final registration 80% must be export; only non-cash settlements are allowed (Art. 6 [A7]).

**Other tax points**

| Fact | Source |
|---|---|
| Access to films over the internet, internet advertising and ad space are "electronic services" | OFFICIAL, Tax Code Art. 32 [A6] |
| A private buyer makes the service taxable in Kyrgyzstan if one of these is Kyrgyz: residence, bank or e-money operator, network address, phone code | OFFICIAL, Art. 263 [A6]; tax service page [S2] |
| A foreign seller of electronic services pays 12% VAT, registers at vat.salyk.kg, reports each quarter, pays by the 25th of the next month. The page names watching films | Tax service page [S2] |
| In August 2026 the tax service warned that unregistered foreign platforms may be blocked | SECONDARY [N3] |
| A foreign company that uses a .kg domain or a Kyrgyz IP address for electronic services has a permanent establishment | OFFICIAL, Art. 28(2) [A6] |
| Payments to foreign companies: 10% withheld from royalties and from services performed in Kyrgyzstan, unless a treaty says otherwise | OFFICIAL, Art. 248-250 [A6] |
| Records are kept for the limitation period, **6 years** | OFFICIAL, Art. 68, 98, 105 [A6] |

**The product must:** record the evidence of the buyer's country for each web sale, the tax, the fee and the exchange rate (BR-414, BR-415 already ask for this).

**An accountant or lawyer must confirm:**
1. Does Art. 419(2)(8) close the single tax to a ПКИ resident that works on the internet? Ask the directorate and the tax service **in writing**.
2. Do ad income, coin sales and subscriptions all count as activity 59.13?
3. Who pays VAT on services bought abroad (AI models, hosting, CDN)?
4. How are payouts from Apple and Google taxed?
5. Is an AI licence fee a royalty with 10% withheld?

## 5. Bank account and card acquiring

| Fact | Source |
|---|---|
| Only a licensed bank may be an acquirer | OFFICIAL, NBKR Regulation No. 76/8 of 09.12.2015, ed. 27.07.2022 [A9] |
| The acquirer signs a contract with the merchant and opens an account for settlements. The contract must cover fees, security, disputed payments, refunds and checks of the merchant | OFFICIAL, same, item 53 [A9] |
| The merchant **may not charge more for paying by card** | OFFICIAL, same, item 53 [A9] |
| The acquirer must accept the national card (Элкарт), and contracts may not create barriers to it | OFFICIAL, same, item 47 [A9] |
| A cardholder may dispute a payment through the issuing bank (chargeback) | OFFICIAL, same, items 19-20 [A9] |
| A company that takes payments **for other sellers** is a payment organisation and needs an NBKR licence | OFFICIAL, Law No. 21 of 2015, Art. 2(16), 3 [A10] |
| ОсОО "Международный платежный оператор": two NBKR licences **suspended for three months from 11 December 2026** | SECONDARY [N4] |

**Sanctions.** The [payments research](../research/payments-kyrgyzstan-2026-12.md), section 2, found several Kyrgyz banks under foreign restrictions. Check the lists on the day the account is opened.

**Important for the choice of provider.** Brief 6 lists MPO.KG. The name matches the company in [N4], but I could not confirm that it is the same one. Check the licence on the NBKR site before any talks.

**Sales in the app stores** depend on the country of the company. [Payments research](../research/payments-kyrgyzstan-2026-12.md) found that a Kyrgyz company cannot sell inside the Android app. The drafts mention store purchases because the product supports them: remove those clauses if the stores stay closed.

**The product must:** use a checkout page hosted by the provider, never store card data, and give coins only after a signed server notification (BR-401 already says so).

**A lawyer must confirm:** that selling our own coins and subscriptions needs no NBKR licence; what changes if outside creators are paid from viewers' money.

### Are coins electronic money or a virtual asset?

- **Electronic money** is value stored electronically and accepted as a means of payment; the issuer must redeem it and needs a bank licence or an extra NBKR licence (Law No. 21, Art. 2(19), 2(22), 6 [A10]). Our coins are spent only inside our own service, cannot be withdrawn and cannot be transferred (BR-301). On that reading they look like a prepaid service, but this is **my reading, not a ruling**.
- **A virtual asset** must use a distributed ledger or similar technology (Law No. 12 of 2022, Art. 2 [A11]). Our coins do not.
- **A lawyer must confirm both**, best with a written answer from the NBKR. Never advertise coins as money, savings or an investment, and never allow transfers between users.

## 6. Receipts and fiscalisation

| Fact | Source |
|---|---|
| Payments from the public, also by **card and other non-cash means**, need a registered cash register (ККМ) and a receipt on paper **or in electronic form** | OFFICIAL, Tax Code Art. 128(1) [A6]; Order No. 193 of 08.04.2022, ed. 25.11.2026, item 3 [A12] |
| A **software** cash register with a cloud fiscal module is allowed. Fiscal software connected to the tax service counts as a cash register | OFFICIAL, Order No. 193 [A12]; Tax Code Art. 128(5-2) [A6] |
| The receipt must be issued at the time of payment; a refund is its own operation that names the original receipt | OFFICIAL, Order No. 193, items 10, 19 [A12] |
| Paying in advance and later closing the advance are separate operations | OFFICIAL, same, items 6-7 [A12] |
| The duty to use fiscal software with data transfer (Resolution No. 737 of 04.11.2026) covers cafes, hotels, shops and others. **Online services are not in the list**; using it voluntarily is allowed | OFFICIAL [A13] |
| Fines: no cash register 130 units for a company; unauthorised fiscal software 2,000 units | OFFICIAL, Code of Offences Art. 319, 319-1 [A14] |

**The product must:** send the buyer a fiscal receipt for each web payment and each refund, store its number with the payment, and stop web sales when the fiscal service is down longer than allowed. **This does not exist yet (B-11).**

**An accountant must confirm:** whether a coin pack is a finished sale or an advance that closes when coins are spent (this changes the number of receipts greatly); whether a ПКИ resident needs a cash register; who issues the receipt for Apple and Google purchases; which software cash register is in the state register today.

## 7. Personal data and transfer abroad

The Digital Code (No. 178 of 31.07.2025) [A15] replaced the personal information law of 2008. The enacting law [A16] sets entry into force six months after publication on 5 August 2025. The database card shows **6 February 2026**; news say 5 February.

| Duty | Source |
|---|---|
| Tell people what is processed, why, where, by whom and for how long **before** collecting data | OFFICIAL, Art. 73 [A15] |
| Answer requests for information, access or a copy in **7 working days**; corrections also in 7 | OFFICIAL, Art. 73, 75 |
| **Consent is void** if it was asked although another ground exists, if it is mixed with other text, or if it is unclear. Withdrawing must be as easy as giving | OFFICIAL, Art. 79 |
| **Children:** the legal representative must consent. From **14** a child may consent within civil capacity | OFFICIAL, Art. 81 |
| Contact details may be used for legal notices only with prior consent | OFFICIAL, Art. 44 |
| A person may demand that automatic decisions stop and that a human reviews them | OFFICIAL, Art. 57 |
| A responsible person is needed with more than 10 employees; also a record of operations and staff training | OFFICIAL, Art. 88 |
| Contract with every processor; written permission for sub-processors; the owner answers for the processor | OFFICIAL, Art. 38, 86 |
| **Incidents:** tell the regulator within **72 hours**; the processor tells the owner within **48 hours** | OFFICIAL, Art. 63 |
| Fines for a company: 650 units, repeat 1,200; children's data 800, repeat 1,400; unlawful transfer abroad 650, repeat 1,200 | OFFICIAL, Code of Offences Art. 228-11 [A14] |

**Transfer abroad (Art. 89).** Free only to countries on the regulator's list. On the read date the list on dpa.gov.kg marked only Kyrgyzstan as adequate and all others as "unknown" [S3]. So each foreign processor (hosting, CDN, mail, ads, AI) needs another ground: consent to the transfer, a contract with the user, or a processor contract with the clauses set by the regulator.

**Protection levels (Resolution No. 384 of 02.06.2026 [A17]).** They apply to every owner of personal records. The level is harm × volume × content × duration. My estimate for the product:

| Stage | Calculation | Level |
|---|---|---|
| Up to 10,000 users, adults only, slight harm | 1 × 1 × 1 × 1 = 1 | Blue |
| 10,000 to 100,000 users | 1 × 2 × 1 × 1 = 2 | Green |
| More than 100,000 users | 1 × 3 × 1 × 1 = 3 | Yellow |
| More than 100,000 users, with children's data | 1 × 3 × 2 × 1 = 6 | Yellow, at the limit |
| The same, if the harm is rated 2 | 2 × 3 × 2 × 1 = 12 | Red |

Yellow adds an unchangeable log of every operation **including viewing**, live redundancy, automatic intrusion detection and a dedicated unit. Red adds certified protection tools and a yearly audit. The card of the annex still says "not in force", although the resolution entered into force ten days after its publication on 5 June 2026: **a lawyer must confirm**.

**The product must:** keep consents separate by purpose; keep a register of processors and countries; send ad and AI providers as little as possible; have a person who answers within the deadlines.

**A lawyer must confirm:** the ground for each purpose; the transfer clauses; whether owners must still register their data sets (the old order No. 638 is still shown as in force [A18], while the agency's new register is "being technically launched" [S3]); whether an impact assessment is needed. Art. 82 asks for one when people are systematically assessed for automatic decisions, and the reward risk score may be such a case.

The agency offers a document generator, a self-check and a model processor contract [S3].

## 8. Duties of a digital service provider

| Duty | Source (OFFICIAL, Digital Code [A15] unless noted) |
|---|---|
| **No licence** or prior approval is needed for a digital service | Art. 113(3) |
| Publish: name, legal address, contacts, registration number, applicable law, how to connect, limits of use | Art. 33(2) |
| On the main page: full name, registration and tax data, addresses, phone, payment and refund rules, full price | E-commerce law No. 154, Art. 5(1)(1) [A19] |
| A user agreement is mandatory. Keep proof of its terms and performance for its term **plus 3 years**, open to the user | Art. 114(1), (4) |
| Changes: at least **1 month's notice**. A user who refuses leaves and gets back the unused part | Art. 114(5) |
| The consumer may refuse the service **at any time** and gets back the money less the value already received | Art. 116(4) |
| On refusal: settle accounts, give a copy of the data, delete it, say what is kept | Art. 118 |
| Complaints form in the site or app. Fix within **5 working days** or explain why longer. Then the regulator, then court | Art. 119 |
| Downtime: **double the price per full hour**, unless the agreement says otherwise; agreed maintenance does not count | Art. 120(2) |
| Forbidden: forced marketing activities, priority by location, removing comments that contain nothing prohibited | Art. 117 |
| Regional limits must be stated in the agreement | Art. 113(6) |
| Show an order summary before payment, confirm by the next day, give a permanent record | E-commerce law Art. 10(2-1), 11(12)-(13) [A19] |
| Announce the end of business on the main page within 30 days of the decision | E-commerce law Art. 5(1)(17) [A19] |

**State language** (constitutional law No. 140 of 17.07.2023, ed. 09.08.2025 [A20]):
- sites of businesses registered in Kyrgyzstan are made in **Kyrgyz**; other languages may be added (Art. 24(4));
- mobile apps of such businesses must have a **Kyrgyz interface** (Art. 24(5));
- information on goods and services is given in **Kyrgyz and Russian** (Art. 28(2));
- **films made by Kyrgyz film organisations are distributed in Kyrgyz**. Other languages are allowed if the film is dubbed or voiced in Kyrgyz (Art. 19(3));
- at least **60%** of the audiovisual broadcasts of businesses that serve consumers are in Kyrgyz (Art. 28(3)). Whether this covers an on-demand catalogue is unclear.

**The product must:** launch in Kyrgyzstan with a real Kyrgyz interface. `ky` is already in the locale list (NFR-I18N-01); complete translations are not there yet. Plan a Kyrgyz voice track for the launch series (B-09).

**A lawyer must confirm:** which body is the regulator for digital services; whether the 60% share applies to us; whether an online film service is **mass media**. Law No. 188 of 06.08.2025 [A21] counts "network publications" and video programmes with a permanent name that appear regularly, and registration is at the Ministry of Justice. A catalogue of fiction series does not look like it, but the wording is wide.

## 9. Consumer rights and refunds

| Fact | Source |
|---|---|
| Seller's name, address and registration; information in Kyrgyz and Russian; **price in national currency**; where to complain | OFFICIAL, Law No. 90 of 1997, Art. 8-9 [A22] |
| No price in som: fine 150 units for a company | OFFICIAL, Code of Offences Art. 390(4) [A14] |
| The consumer may end a service contract at any time and pays only for the part received | OFFICIAL, Law No. 90, Art. 41 [A22]; Digital Code Art. 116(4) [A15] |
| Terms that harm the consumer are void; no tying; no paid extras without consent; no pre-ticked extras | OFFICIAL, Law No. 90, Art. 15 [A22]; e-commerce law Art. 5(1)(4) [A19] |
| Online sellers may not give unclear information, hide who they are, use unfair terms, or stop negative reviews and payment disputes | OFFICIAL, Law No. 90, Art. 27-1 [A22] |
| 14 days to return **goods** bought at a distance | OFFICIAL, Art. 24-1 [A22]. Written for goods; whether it covers digital content is for the lawyer |
| Unclear contract terms are read in the consumer's favour | OFFICIAL, e-commerce law Art. 9 [A19] |
| General limitation period 3 years | OFFICIAL, Civil Code Art. 212 [A1] |

**The product must:** show som prices to Kyrgyz buyers (the catalogue is in USD, BR-405, B-10) and change the refund rules (B-04, B-05).

**A lawyer must confirm:** the method for the value already received; whether the EU-style waiver for instant delivery (BR-410) has any effect in Kyrgyzstan; the coin debt rule (BR-710), which takes new paid coins to cover a past refund.

## 10. Recurring billing

| Fact | Source |
|---|---|
| The offer must name regular payments and automatic renewals **and how to refuse them** | OFFICIAL, e-commerce law Art. 9(2)(12) [A19] |
| For a subscription, the total cost for the payment period is shown | OFFICIAL, same, Art. 5(1)(1)(з) [A19] |
| Silence is not acceptance | OFFICIAL, same, Art. 10(3) [A19] |
| Direct debit needs the payer's prior consent and can be cancelled | OFFICIAL, Law No. 21 of 2015, Art. 12 [A10] |
| Special rules for repeated **card** charges | **UNVERIFIED**: a text search of the card regulation [A9] found none. The acquiring contract decides |

**The product must:** show price, period, next charge date and how to cancel beside the pay button; take a separate agreement to repeated charges; cancel in no more steps than buying; send a receipt for each charge.

**A lawyer must confirm:** reminders before renewal and trial end; whether an annual plan may be sold when refusal is possible at any time.

## 11. Advertising

Law No. 155 of 24.12.1998, edition 31.10.2025 [A23], all OFFICIAL.

| Rule | Art. | The product |
|---|---|---|
| An ad must be recognisable as an ad | 5(1)-(2) | BR-534 labels ads |
| A film may not be interrupted by ads, except between parts | 13(1) | BR-530 forbids mid-roll. Fits |
| Ads are in Kyrgyz and Russian | 5(3) | Own promotion: yes. Ads from a foreign network: ask the lawyer |
| Prices in ads are in som | 5(11) | B-16 |
| No mailing without permission | 5(9) | BR-1500, BR-1504: opt-in and unsubscribe |
| **No advertising on days of mourning** | 5(10) | No switch exists for this: B-16 |
| Discount ads name the dates and the percentage | 16-1 | Marketing templates |
| **No images of minors** in ads for anything that is not for minors | 20(2) | Posters and trailers of adult series must not use child characters |
| Keep ad materials for 1 year after the last showing | 21 | Retention policy |

Fines: 170 units for breaking ad rules, 650 for false advertising online (Code of Offences Art. 403, 404 [A14]).

**Rewarded ads.** I found no special Kyrgyz rule. The Digital Code forbids making marketing activities a condition of service (Art. 117(1)(6)), so watching must stay voluntary and another way in must exist. Brief 6 and BR-500 say the same.

## 12. Copyright and AI-made works

| Fact | Source |
|---|---|
| The author is **a person** whose creative work made the work | OFFICIAL, Law No. 6 of 14.01.1998, Art. 4, 9 [A24]; Civil Code part II Art. 1052 [A1b] |
| Authors of an audiovisual work: scriptwriter, composer, director, cameraman, production designer. A contract to make the film passes exclusive rights to the producer | OFFICIAL, Law No. 6, Art. 13 |
| Work made for an employer: exclusive rights go to the employer within the task | OFFICIAL, Art. 14 |
| Term: life plus 50 years | OFFICIAL, Art. 27 |
| Compensation: 20 to 50,000 units, set by the court | OFFICIAL, Art. 49 |
| A seller who gets a notice **blocks the links or sends proof that there is no infringement** | OFFICIAL, e-commerce law Art. 17 [A19] |
| A trading platform operator blocks for **30 calendar days**, longer if the case goes to court | OFFICIAL, e-commerce law Art. 18 [A19] |
| A person's image is published only with consent | OFFICIAL, Civil Code Art. 19 [A1] |

**AI output.** The copyright law says nothing about AI. Read literally, a picture or clip made with no human creative work **may have no author and no protection**. Protection is safer for the script, direction, editing and music made by named people.

**The product must:** keep evidence of human work for each film (script versions, prompts, choices, edits) and signed contracts with every human author; store the terms of each AI model on the day of use.

**AI rules of the Digital Code [A15]:**
- the owner **assesses the danger of every AI system before use** and publishes the result and the method on its site in plain words and as open data (Art. 193; requirements No. 770 of 02.12.2025 [A25]); the method is reviewed each year;
- consumers are told when they deal with an AI system (Art. 197(1));
- deepfakes are disclosed as artificial. Lawful creative work is excepted, but only with safeguards (Art. 197(4)-(6)).

**Systems to assess:** image, video and voice generation, translation, recommendations, moderation, the reward risk score, support assistants (B-12).

**A lawyer must confirm:** who owns AI-made parts; whether the creative exception covers our films (we label them anyway, BR-1336); registration of the series with the state body as evidence (Art. 9(4) [A24]).

## 13. Age marks and film distribution

| Fact | Source |
|---|---|
| Barred for children (under 18): calls to self-harm, making drugs, alcohol, tobacco or gambling attractive, justifying violence or unlawful conduct, denial of family values, propaganda of non-traditional sexual relations, obscene language, pornography | OFFICIAL, Law No. 185 of 21.07.2015, ed. 09.08.2023, Art. 2-1 [A26] |
| Limited by age: cruelty and fear, depiction of sexual relations, coarse words | OFFICIAL, same |
| Programmes that may harm minors need a **technical means to limit access** | OFFICIAL, same, Art. 3(1-1) |
| The **age mark stands in the corner of the frame and takes at least 5% of the screen** | OFFICIAL, same, Art. 3(1-1) |
| Fine: 250 units for a company for harmful information for children online | OFFICIAL, Code of Offences Art. 74 [A14] |
| A fixed ladder of age categories | **UNVERIFIED**: not found in this law |
| Audiovisual works meant for distribution (прокат) in Kyrgyzstan must be submitted for a **state distribution certificate** after a content check | OFFICIAL, Regulation No. 551 of 14.10.2016, items 4-6 [A27]; SECONDARY for changes in 2023 [N5] |
| Certificates also set the age category of a film | OFFICIAL, Law No. 86 of 02.10.2001 on cinema [A28] |

**The distribution certificate is the largest open risk for content.** The texts do not say whether streaming is "прокат". The Digital Code says digital services need no prior approval (Art. 113(3)) and has priority over other acts (Art. 4), which speaks against it. Ask the Cinema Department in writing **before** the launch series is shown in Kyrgyzstan. The distribution rules of 1999 exist in the database but open without text.

**The product must:** show the mark in the player (B-08) and limit access by age (BR-1402).

## 14. Minors and payments

Full capacity begins at 18. From 14 to 18 most deals need the **written consent of a parent**; small everyday deals and the child's own income are free. Under 14 the parents act (OFFICIAL, Civil Code Art. 56, 61, 63 [A1]). The product already blocks web purchases under 18 (BR-1403, BR-409). Store purchases follow the store's parental controls: a lawyer must say whether this is enough.

## 15. Documents in this folder

All twelve drafts are in Russian with an English summary. Each needs a lawyer, then a **Kyrgyz version** made by a human translator.

| File | For whom |
|---|---|
| [TERMS_OF_SERVICE.md](TERMS_OF_SERVICE.md) | Every user; the main agreement |
| [PRIVACY_POLICY.md](PRIVACY_POLICY.md) | Every user |
| [PERSONAL_DATA_NOTICE.md](PERSONAL_DATA_NOTICE.md) | Shown before data is collected; separate consent texts |
| [COOKIE_ANALYTICS_NOTICE.md](COOKIE_ANALYTICS_NOTICE.md) | Site and app users |
| [COIN_PURCHASE_TERMS.md](COIN_PURCHASE_TERMS.md) | Coin buyers |
| [REWARDED_AD_RULES.md](REWARDED_AD_RULES.md) | Users who unlock with ads |
| [SUBSCRIPTION_TERMS.md](SUBSCRIPTION_TERMS.md) | Subscribers |
| [CANCELLATION_REFUND_POLICY.md](CANCELLATION_REFUND_POLICY.md) | All buyers |
| [COPYRIGHT_TAKEDOWN_POLICY.md](COPYRIGHT_TAKEDOWN_POLICY.md) | Right holders and creators |
| [AGE_CONTENT_RULES.md](AGE_CONTENT_RULES.md) | Viewers, parents, the content team |
| [DATA_RETENTION_POLICY.md](DATA_RETENTION_POLICY.md) | Internal, with a public summary |
| [SECURITY_INCIDENT_RESPONSE.md](SECURITY_INCIDENT_RESPONSE.md) | Internal |

## 16. Conflicts between the product and the law

The drafts use the text the law seems to ask for and mark it with the number. **Do not publish a marked clause until the product does it, or a lawyer approves the present rule.**

| No. | Product today | What the law says | Proposed change |
|---|---|---|---|
| **B-01** | Minimum age 13 (BR-1400) | Own consent from 14, earlier only with a parent (Digital Code 81) | Set `account.min_age_by_country` to `KG: 14`. The setting exists. The founder may choose 16 or 18 |
| **B-02** | A major change blocks the app until accepted (BR-1411, BR-1412) | 1 month's notice, then leave with a refund (114(5)) | Publish 30 days ahead or more, old terms stay valid meanwhile, refund on refusal |
| **B-03** | Export once in 7 days, up to 30 days; requests in 30 days (BR-1432, NFR-PRIV-06) | 7 working days (73, 75) | Change both deadlines for Kyrgyz users |
| **B-04** | A cancelled subscription runs to the end of the period, no refund (BR-614) | Refund of the unused part on refusal (116(4)) | Keep "stop renewal" and add "leave now with a refund" |
| **B-05** | Refund only in 14 days and only for an untouched pack; coins lost on deletion (BR-723, BR-325) | Same (116(4), 118) | Refund unspent **purchased** web coins pro rata on leaving |
| **B-06** | Low priority reports up to 7 days; appeals 7 days (BR-1310, BR-1312) | 5 working days, or an explanation (119) | Set 5 working days; tell people about the regulator |
| **B-07** | No downtime rule | Double price per hour if the terms are silent (120(2)) | Agree the liability and maintenance windows in the terms |
| **B-08** | Rating on the series page | Mark in the corner of the frame, at least 5% of the screen (Law 185, 3(1-1)) | Add the mark to the web and mobile player |
| **B-09** | `ky` planned, not translated | Kyrgyz interface, information in both languages, Kyrgyz track for local films | Translate, and make a Kyrgyz voice track |
| **B-10** | Prices in USD | Prices in som | Som price list for the Kyrgyz web shop |
| **B-11** | No fiscal receipt | Receipt for every payment by the public | Integrate a registered software cash register |
| **B-12** | No AI assessment page | Publish method and result (193) | Assess each system and add a public page |
| **B-13** | Fraud signals are never explained (BR-545) | Explain automatic decisions, human review on request (57, 73) | Give the general reason and a review button; keep the exact signals secret |
| **B-14** | Payments kept 7 years; unlocks erased after 30 days (NFR-RET, BR-1430) | Tax limit 6 years; proof of performance for 3 years after the end (114(4)); no longer than needed (78) | Check the 7 years; keep unlock records pseudonymised for 3 years |
| **B-15** | BR-214 and `settings.ts` still say 3 ads per unlock and 5 unlocks a day; the reward day follows the user's time zone (BR-452) | Not a legal point: D-017 and brief 6 say **1 ad, 15 a day**, one platform time zone | Update the rules and the defaults before the ad rules are published |
| **B-16** | No ad switch by country and day; som not used in promotion | No ads on days of mourning; prices in som | Add an ad switch by country and date |
| **B-17** | US-style notice with a statement under penalty of perjury; restored in 10-14 business days (BR-1320, BR-1323) | A notice with proof of rights is enough; a platform operator blocks for 30 calendar days | Accept the local form; use 30 days where creators upload their own work |

**State of the product on 2026-12-17** (the lawyer has confirmed nothing yet):

- **Built as default:** B-01 (14 in Kyrgyzstan), B-03 (7 working days), the 30 days' notice of B-02, B-15 (one ad, 15 a day, one time zone), B-16 (days without ads by country), the mark of B-08 in the web player.
- **Prepared, off until the lawyer answers:** B-04 and B-05 (BR-627 and BR-727, two country lists that are empty), and with them the refund of B-02.
- **Setting exists, the part that uses it follows:** B-06 (5 working days), B-11 (table and queue for receipts, no cash register service chosen).
- **Open:** B-07, B-08 on mobile, B-09, B-10, B-12, B-13, B-14, B-17.

**Three smaller points.** Ask at sign-up for permission to send service notices (Digital Code 44). Community rules that remove lawful comments may break Art. 117(1)(8). Guests may watch up to 16+ with no known age (BR-1402): consider 13+ for guests in Kyrgyzstan.

## 17. What the founder must do, in order

1. Hire a Kyrgyz lawyer and an accountant; give them this folder.
2. Decide the legal form and register the company with the ПКИ activities in the charter.
3. Send three written questions: to the ПКИ directorate and the tax service (section 4), to the Cinema Department (section 13), to the NBKR about coins (section 5).
4. Apply for ПКИ residency.
5. Open the bank account, compare acquirers, check their licences on the NBKR site.
6. Choose a software cash register from the state register.
7. Name the person responsible for personal data; sign contracts with processors.
8. Decide the minimum age for Kyrgyzstan (B-01) and the refund rules (B-04, B-05).
9. Fill in the placeholders, have the lawyer approve the drafts, order the Kyrgyz translation.
10. Only then switch on payments and publish.

## 18. Not checked

- The cybersecurity law No. 121 of 17.07.2024: not read. It may add duties on incidents.
- Social insurance and labour law for staff: not covered.
- Trade mark registration of the name: not covered here (see R-007 in docs/RISKS.md).
- Law No. 160 of 19.11.2026 changes several fines six months after publication: the new sizes were not compared.
- Laws of other launch countries.
- No authority was contacted.

## 19. Sources

State database, pattern `https://cbd.minjust.gov.kg/{code}/edition/{edition}/ru`. All read 2026-12-17.

| Key | Act | Link |
|---|---|---|
| A1 | Civil Code, part I | https://cbd.minjust.gov.kg/3-1/edition/57538/ru |
| A1b | Civil Code, part II | https://cbd.minjust.gov.kg/3-2/edition/57490/ru |
| A2 | Regulation on registration of legal entities (No. 257 of 17.04.2026, as amended) | https://cbd.minjust.gov.kg/230044970/edition/61506/ru |
| A3 | Law on business partnerships and companies, No. 60 of 15.11.1996 | https://cbd.minjust.gov.kg/4-632/edition/57508/ru |
| A4 | Law on the Park of Creative Industries, No. 88 of 08.08.2022 | https://cbd.minjust.gov.kg/4-3206/edition/1183525/ru |
| A5 | Order on registering ПКИ residents (No. 327 of 23.06.2023) | https://cbd.minjust.gov.kg/50-450/edition/1263531/ru |
| A6 | Tax Code No. 3 of 18.01.2022, edition 06.08.2026 | https://cbd.minjust.gov.kg/3-39/edition/57656/ru |
| A7 | Law on the High Technology Park, No. 84 of 08.07.2011, edition 11.11.2024 | https://cbd.minjust.gov.kg/4-4366/edition/21385/ru |
| A8 | ПКИ activity list (No. 644 of 05.12.2023, edition 02.07.2026) | https://cbd.minjust.gov.kg/7-25145/edition/55356/ru |
| A9 | NBKR Regulation on bank payment cards (No. 76/8 of 09.12.2015, edition 27.07.2022) | https://cbd.minjust.gov.kg/46-3638/edition/1178994/ru |
| A10 | Law on the payment system, No. 21 of 21.01.2015, edition 08.07.2026 | https://cbd.minjust.gov.kg/4-5177/edition/57500/ru |
| A11 | Law on virtual assets, No. 12 of 21.01.2022, edition 19.01.2026 | https://cbd.minjust.gov.kg/4-3134/edition/45021/ru |
| A12 | Order on cash registers (No. 193 of 08.04.2022, edition 25.11.2026) | https://cbd.minjust.gov.kg/50-402/edition/62452/ru |
| A13 | Resolution No. 737 of 04.11.2026 on fiscal software, and its annex 3 | https://cbd.minjust.gov.kg/7-59073/edition/61381/ru , https://cbd.minjust.gov.kg/230053274/edition/61389/ru |
| A14 | Code of Offences No. 128 of 28.10.2021, edition 19.11.2026 | https://cbd.minjust.gov.kg/3-36/edition/62228/ru |
| A15 | Digital Code No. 178 of 31.07.2025 | https://cbd.minjust.gov.kg/3-48/edition/35412/ru |
| A16 | Law No. 179 of 31.07.2025 enacting the Digital Code | https://cbd.minjust.gov.kg/4-5604/edition/35394/ru |
| A17 | Resolution No. 384 of 02.06.2026 on protection levels, and its annex | https://cbd.minjust.gov.kg/7-55526/edition/53871/ru , https://cbd.minjust.gov.kg/230046833/edition/53878/ru |
| A18 | Order on registering holders of personal data (No. 638 of 18.11.2022) | https://cbd.minjust.gov.kg/50-434/edition/1196072/ru |
| A19 | Law on electronic commerce, No. 154 of 22.12.2021, edition 31.07.2025 | https://cbd.minjust.gov.kg/4-3122/edition/35680/ru |
| A20 | Constitutional law on the state language, No. 140 of 17.07.2023 | https://cbd.minjust.gov.kg/112618/edition/37207/ru |
| A21 | Law on mass media, No. 188 of 06.08.2025 | https://cbd.minjust.gov.kg/4-5608/edition/35496/ru |
| A22 | Law on consumer protection, No. 90 of 1997, edition 29.10.2025 | https://cbd.minjust.gov.kg/4-556/edition/44233/ru |
| A23 | Law on advertising, No. 155 of 24.12.1998, edition 31.10.2025 | https://cbd.minjust.gov.kg/4-150/edition/40301/ru |
| A24 | Law on copyright and related rights, No. 6 of 14.01.1998, edition 17.03.2023 | https://cbd.minjust.gov.kg/4-6/edition/1240396/ru |
| A25 | Requirements for the AI danger assessment method (No. 770 of 02.12.2025) | https://cbd.minjust.gov.kg/68-39/edition/42780/ru |
| A26 | Law on preventing harm to children, No. 185 of 21.07.2015, edition 09.08.2023 | https://cbd.minjust.gov.kg/4-2050/edition/1273540/ru |
| A27 | Regulation on prohibited audiovisual works (No. 551 of 14.10.2016) | https://cbd.minjust.gov.kg/46-3156/edition/757079/ru |
| A28 | Law on state support of cinema, No. 86 of 02.10.2001 | https://cbd.minjust.gov.kg/4-874/edition/865154/ru |
| S1 | National Investment Agency, guide to setting up a business (June 2026) | https://invest.gov.kg/en/invest-compass/business/setup |
| S2 | Tax service, VAT on electronic services of foreign companies | https://vat.salyk.kg/home/information |
| S3 | State Agency for Personal Data Protection | https://dpa.gov.kg |
| N1 | K-News, 09.12.2026, personal data duties for business | https://knews.kg/2026/12/09/biznesu-kyrgyzstana-razyasnili-novye-trebovaniya-po-zashhite-personalnyh-dannyh-i-otvetstvennost-za-ih-narushenie/ |
| N2 | Economist.kg, 12.11.2026, registration changes | https://economist.kg/pravo-znat/2026/11/12/v-kyrgyzstane-izmenili-pravila-registratsii-i-likvidatsii-kompanii-chto-vazhno-znat/ |
| N3 | K-News, 18.08.2026, blocking of unregistered platforms | https://knews.kg/2026/08/18/v-kyrgyzstane-grozyat-blokirovkoj-krupnym-zarubezhnym-onlajn-platformam-bez-nalogovoj-registratsii/ |
| N4 | Economist.kg, 11.12.2026, suspended payment licences | https://economist.kg/biznes/2026/12/11/natsbank-priostanovil-litsenzii-mezhdunarodnogo-platezhnogo-operatora-na-tri-mesiatsa/ |
| N5 | 24.kg, 22.05.2023, distribution certificate | https://24.kg/vlast/266038_prokatnoe_udostoverenie_yuristyi_ipravozaschitniki_dobilis_chastichnoy_otmenyi/ |
