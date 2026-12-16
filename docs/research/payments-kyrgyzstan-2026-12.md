# Taking payments as a Kyrgyz company: providers, payouts and the first application

Research date: 2026-12-17. Every page linked here was read on 2026-12-17, unless the line says otherwise.
Scope: brief 6 (Halyk, Eldik, FINCA, MPO.KG and other providers for Visa, Mastercard, Elcard with 3-D Secure) and the question of Stripe, Google Play and Apple payouts.

How to read this file:

- A statement with a link comes from that page. "Search extract" means the page was seen only in a search result.
- **UNVERIFIED** means no official source was found, or the page could not be opened.
- This is not legal, tax or sanctions advice. A Kyrgyz lawyer and an accountant must confirm the steps in section 5.
- No account was opened, no form was sent and no payment was tested.

## 1. Answer

1. **Apply to Freedom Pay Kyrgyzstan first.** Of the providers checked, it is the only one with public API documentation that covers all we need: hosted checkout, Visa, Mastercard and Elcard, a signed callback, a status request, refunds, recurring payments and a test mode.
2. **Second: Finik**, for QR payments from any Kyrgyz banking app. It is also well documented. It does not take Mastercard and cannot save a card yet.
3. **Backup acquirer: KICB**, a bank with public tariffs for Visa, Mastercard and Elcard.
4. **Halyk Bank Kyrgyzstan no longer exists under that name.** It is now O!Bank.
5. **Stripe: no.** Kyrgyzstan is not on its country list. The plan in [monetization.md](monetization.md) to use Stripe on the web cannot work for a Kyrgyz company.
6. **Google Play: half.** A Kyrgyz developer can publish apps and earn from ads, but **cannot sell** coins or plans through Google Play.
7. **Apple: unclear.** No official page read says whether a Kyrgyz bank account is accepted. The founder must check this in App Store Connect.
8. **Check sanctions before choosing a bank.** Five Kyrgyz banks are already restricted by the EU, the US or the UK, and a new EU package is due this week.

**What this means for launch:** start with web payments through Freedom Pay. The mobile apps can launch with free episodes and ad unlocks. Selling coins or plans inside the Android app needs a company in a country Google supports (section 6).

## 2. Sanctions: check before opening any account

| Bank | Restriction found |
|---|---|
| Keremet Bank | US (January 2025), UK (February 2025), EU transaction ban from 2026-05-14 |
| Capital Bank of Central Asia | UK (August 2025), Canada (November 2025), EU transaction ban from 2026-05-14 |
| Tolubay Bank | EU transaction ban from 2025-11-12 |
| Eurasian Savings Bank | EU transaction ban from 2025-11-12 |
| EcoIslamicBank | EU transaction ban from 2026-08-13 |

Sources: [24.kg overview](https://24.kg/english/383230_Sanctions_against_bank_National_Bank_says_financial_sector_remains_stable/), [Akchabar](https://www.akchabar.kg/en/news/sanktsii-es-protiv-dvukh-bankov-kirgizstana-ofitsialno-vstupili-v-silu-ttwzuhcmtdtedrld), [Times of Central Asia](https://timesca.com/kyrgyzstan-sanctions-eu-bank-restrictions/).

**A new listing is imminent.** The EU's 22nd package includes one more Kyrgyz financial organisation, whose name was not public when we looked: [economist.kg](https://economist.kg/en/eu-envoys-agree-22nd-sanctions-package-kyrgyz-entity/). Kyrgyzstan's foreign minister has warned that more banks may follow: [24.kg](https://24.kg/article/kulubaev-eshe-neskolko-bankov-kyrgyzstana-mogut-popast-pod-sankcii-es). One report expected publication on 2026-12-17: [Ulysmedia](https://ulysmedia.kz/news/86900-vsia-kripta-pod-zapretom-evropa-udarila-po-kyrgyzstanu-v-novom-pakete-sanktsii/). We did not find the act in the EU Official Journal lists for 15 to 17 December.

No restriction was found for Eldik, KICB, Demir, Optima, O!Bank, MBANK, Bakai or FINCA. This was a news search, not a formal screening, and it can change any day.

**Why it matters:** Google, Apple and card networks pay through international banks. If our bank is restricted, the money stops. Check the [EU Official Journal](https://eur-lex.europa.eu/oj/direct-access.html) on the day of opening the account.

## 3. Comparison

"Not found" means that public pages do not say. Ask the provider, do not assume "no".

| Provider | Visa | Mastercard | Elcard | Hosted page | 3-D Secure | Recurring | Refund by API | Callback / status | Public API docs | Public price |
|---|---|---|---|---|---|---|---|---|---|---|
| **Freedom Pay** | Yes | Yes | Yes | Yes | Yes | Yes, on request | Yes, full and partial | Both, MD5-signed | **Yes** | No |
| **Finik** | Yes | Not yet | Not found | Yes | Not found | Not yet | Not found | Webhook, RSA-signed | **Yes** | QR 2%, Visa 4% |
| **KICB** | Yes | Yes | Yes | Yes | Not found | Not found | No, written request | Not found | No | 3.5%, Elcard 2.5% |
| **Demir Bank** | Yes | Yes | Not found | Not found | Not found | Paid card storage | Not found | Not found | No | 3% or 4% |
| **Eldik Bank** | Yes | Yes | Yes | Yes | Yes | Not found | Not found | Not found | No | Not found |
| **Optima Bank** | Brands not named | Brands not named | Not found | Yes | Yes | Not found | Not found | Not found | No | Depends on volume |
| **FINCA Bank** | Not found | Not found | Yes | Not found | Not found | Not found | Not found | Not found | No | Not found |
| **MPO.KG** | Yes | Yes | Yes | Not found | Yes | Not found | Not found | Not found | No | No |

All the bank pages that name a currency, and Finik, settle in **soms only**.

## 4. Providers one by one

### 4.1 Freedom Pay Kyrgyzstan: first application

- **Who:** ОсОО «Фридом Пэй Кыргызстан», Bishkek. Its site names two National Bank licences, payment system operator and payment organisation: [freedompay.kg](https://freedompay.kg/). The documentation still uses PayBox field names, so it appears to be the former PayBox (our inference). The old PayBox site did not open.
- **Methods:** Visa, Mastercard, Elcard, Apple Pay, Google Pay, QR, and local wallets and banking apps including О!Деньги, MegaPay, MBANK and Optima24: [site](https://freedompay.kg/).
- **Recurring payments:** [service page](https://freedompay.kg/services/regular-payment-service). A manager must switch them on.
- **Contract:** [terms](https://freedompay.kg/en/terms). The commission is set individually and shown in the merchant cabinet. The text mentions weekly settlement, but in the part on ending the contract, so ask for the normal schedule.
- **Chargebacks:** more than 1% of turnover can freeze payouts for up to 180 days. More than 5% over a year can end processing. Documents are due within 2 business days.
- **Contacts:** info@freedompay.kg, +996 755 112 211, Bishkek, Toktogul 125/1, Avangard business centre, tower B, office 703.

**For the adapter** ([payment](https://freedompay.kg/docs-en/merchant-api/pay), [after payment](https://freedompay.kg/docs-en/merchant-api/after-pay), [saved cards](https://freedompay.kg/docs-en/merchant-api/savecard)):

| Step | How it works |
|---|---|
| Create a payment | POST to `init_payment.php`. The reply holds the address of the hosted page. Card data never touches our server |
| Signature | `pg_sig` is the MD5 of the script name, all fields in alphabetical order and the secret key, joined with `;`. A random `pg_salt` is included |
| Callback | POST to our `pg_result_url`. Without an HTTP 200 it is repeated every 30 minutes for 2 hours. It may also arrive twice |
| Status | `get_status3.php` |
| Refund | `revoke.php`, full or partial |
| Two-step payment | `pg_auto_clearing=0`, then `do_capture.php`. A manager must allow it |
| Recurring | `pg_recurring_start=1` with a lifetime of 1 to 156 months. Returns `pg_recurring_profile_id` |
| Test mode | `pg_testing_mode=1` and the published test cards |

Safety rules for our side:

1. Check the signature with a constant-time comparison. Then call `get_status3.php` and compare amount, currency and order id **before** adding coins. MD5 is weak by today's standards, so it must not be the only proof.
2. Make the order id unique, and credit coins once, inside one database transaction.
3. Retries stop after 2 hours. A background job must therefore poll every unfinished payment, or an outage on our side loses paid orders.
4. **Open question:** the documentation lists KZT, USD and EUR, not KGS, while onboarding demands prices in soms. It looks copied from Kazakhstan. Ask before writing the currency code.

### 4.2 Finik: second, for QR payments

- **Who:** Sistema Quickpay, with National Bank licences named on its site: [finik.kg](https://www.finik.kg/). It opens its own account for the merchant, so a bank account is not needed to start: [acquiring page](https://www.finik.kg/acquiring/).
- **Price:** 2% for QR, 4% standard for Visa, free connection, no monthly fee.
- **Limits:** no Mastercard and no saved cards yet, so it cannot carry subscriptions. The API accepts only soms for QR.
- **Who can join:** sole traders and companies registered in Kyrgyzstan: [onboarding](https://www.finik.kg/onboarding/?tab=legal). Adult content and gambling are excluded.
- **Fiscal receipts:** it offers a link to an online cash register, which may help with tax duties.
- **API:** [integration](https://www.finik.kg/documentation/web-sdk/integration/), [webhooks](https://www.finik.kg/documentation/web-sdk/webhooks/). Requests are signed with RSA-SHA256 using our own key pair. There is a separate test environment. Deduplicate webhooks on `transactionId`.
- **Two traps.** The webhook page says that only successful payments are reported, while the [reference page](https://www.finik.kg/documentation/web-sdk/reference/) mentions errors too. Build for the first case: unfinished orders must expire by themselves. Also, no refund call or payment-status call was found.
- **Contacts:** finik@quickpay.kg, +996 220 901 109, Bishkek, Fatyanov 170.

### 4.3 KICB: backup acquirer

- Visa, Mastercard, Elcard and the ELSOM wallet, national currency only: [internet acquiring](https://kicb.net/en/corporate/acquiring/internet-acquiring/).
- Tariff: connection free, 1,368 soms a month, 3.5% for Visa and Mastercard, 2.5% for Elcard, 200 soms per refund: [tariff PDF](https://kicb.net/upload/iblock/d05/nvb8nv2sfxb30bzbwu2cn7mr122j0b0x/tarrify_internet_acquiring_2_en.pdf).
- Rules: payout within 5 business days, refunds by a written request on the bank's form, disputes can hold money for up to 180 days. The payment page belongs to the national processing centre (МПЦ): [rules PDF](https://www.kicb.net/upload/iblock/199/bdr47bqj218gw8zq1wyddtd920be84tp/Pravila_Internet_Acquiring_rus.pdf).
- Manual refunds mean the admin panel would need a "refund requested from the bank" state.

### 4.4 Demir Bank

- Visa and Mastercard, soms only: [e-commerce](https://www.demirbank.kg/en/corporate/acquiring/e-commerce).
- Two tariffs since 2024-11-26: connection 10,000 soms, 2,000 a month and 3%; or 5,000, 1,000 a month and 4%. Payout from 3 days. Taxes are extra: [tariff PDF](https://www.demirbank.kg/uploads/pages/tariffs-for-virtual-pos26112024r-8809c606b2.pdf).
- Storing cards, which plans need, costs 20,000 soms to connect, 7,000 a month, and another 100,000 to 300,000 a month by number of cards. That is too expensive at the start.
- It asks for the longest document list, including last year's financial statements: [documents](https://www.demirbank.kg/en/corporate/useful-information-corporate/acquiring).

### 4.5 Eldik Bank (formerly RSK Bank, state-owned)

- Visa, Mastercard and Elcard with 3-D Secure, and a ready payment page. The source is an older notice from the RSK period: [24.kg](https://24.kg/biznes_info/271292_laquorsk_bankraquo_internet-ekvayring_ponbspkartam_laquoelkartraquo_Visa_inbspMastercard/). The present terms are UNVERIFIED.
- The 0% offer for new clients ended on 2026-10-01: [economist.kg](https://economist.kg/novosti-kompanii/2026/04/01/0-komissii-na-uslughu-intierniet-ekvairingh-ot-eldik-banka/).

### 4.6 FINCA Bank

Its internet acquiring page names only **Elcard**. It asks for a bank account, a site or app and an agreement: [FINCA](https://fincabank.kg/en/service/online/internet-acquiring/). Not enough on its own, because foreign viewers pay by Visa or Mastercard.

### 4.7 Halyk Bank Kyrgyzstan, now O!Bank

Halyk of Kazakhstan sold the bank in April 2024: [Halyk press release](https://halykbank.kz/en/about/press_center/pressrelease/689). It was renamed O!Bank in September 2024: [economist.kg](https://economist.kg/banki/2024/09/19/khalyk-bank-ofitsialno-pierieimienovan-v-o-bank/). No internet acquiring page was found on its site. Halyk's public payment API serves Kazakhstan: [epayment.kz](https://epayment.kz).

### 4.8 MPO.KG

A processing platform that finds an acquiring bank among its partners, not an acquirer itself: [mpo.kg](https://mpo.kg/). It names Visa, Mastercard, Elcard, and also the Russian Mir and SBP. No public API, price or licence number was found. The Russian payment methods add sanctions risk. Not recommended first.

### 4.9 Others

| Provider | Result |
|---|---|
| Optima Bank | Says it takes cards from all over the world, with 3-D Secure, free connection and no monthly fee: [page](https://optimabank.kg/ru/small-and-medium-sized-businesses/more/internet-acquiring). The National Bank has taken a controlling stake: [24.kg](https://24.kg/en/article/national-bank-acquires-controlling-stake-in-optima-bank), headline only |
| MBANK / MKassa | Aimed at shops: card terminal and cash register, per a [2026 article](https://economist.kg/novosti-kompanii/2026/04/16/mkassa-vvodit-nulevuiu-komissiiu-po-ekvairingu-s-limitom-do-3-mln-somov/). Online API UNVERIFIED. Accepted as a method through Freedom Pay |
| О!Деньги | Accepted as a method through Freedom Pay. Own merchant API not found |
| Bakai Bank | Its site did not open. UNVERIFIED |

## 5. Exact steps for the founder

**Step 1. Company and bank**

1. Have a registered company (ОсОО) or sole trader status, with a tax number and a stamp, if one is used.
2. Check the sanctions list on the day (section 2).
3. Open a soms account and a US dollar account. KICB fits well, because it can later be the backup acquirer.
4. Ask the bank in writing: can this account receive dollar wires from Google and Apple?

**Step 2. Prepare the website.** Freedom Pay checks it before approval: [requirements](https://freedompay.kg/anketa).

- Real products with prices in soms: coin packs and plans.
- A public offer or user agreement with the seller's full details.
- How and when the buyer receives the product, plus refund terms.
- Privacy policy.
- Address, phone and e-mail.
- A description of how payment works.
- Visa, Mastercard and Elcard logos.

This needs a public address on the internet. A local copy on a computer will not pass.

**Step 3. Apply to Freedom Pay**

1. Fill in the form at [freedompay.kg/anketa](https://freedompay.kg/anketa).
2. Log in to the cabinet from the e-mail, and fill in the questionnaire about the company and its management.
3. Upload the founding documents.
4. Send the questions below and wait for the answers **before signing**.
5. Sign and stamp the contract, upload the scan and bring the originals to the office.
6. Put the merchant id and secret key into the server settings yourself. Never send them in chat or by e-mail.
7. We run the test payments. Live mode starts after the signed act of connection.

Message to send (in Russian):

> Здравствуйте! Мы запускаем онлайн-платформу с видео по подписке и хотим подключить приём платежей на сайте. Просим ответить:
>
> 1. Какая комиссия для Visa, Mastercard, Элкарт и QR? Есть ли плата за подключение, абонентская плата или плата за возврат?
> 2. Поддерживает ли API валюту KGS в поле pg_currency? Можно ли принимать карты иностранных банков?
> 3. Можно ли подключить рекуррентные платежи для подписок? Для каких карт они работают?
> 4. Разрешена ли продажа внутренних монет, которые тратятся только на просмотр серий и не выводятся?
> 5. Как часто вы перечисляете деньги? Есть ли удержание или резерв?
> 6. Можно ли делать частичный возврат через API?
> 7. Как оформляются фискальные чеки при онлайн-оплате?
> 8. Как получить тестовый доступ до подписания договора?

**Step 4. Apply to Finik** for QR payments, once Freedom Pay is in progress: [finik.kg](https://www.finik.kg/). Ask about refunds by API, Elcard and the date for Mastercard.

**Step 5. Ask the accountant and the lawyer:** tax on coins and plans, fiscal receipts for online sales, and the text of the public offer. All three are UNVERIFIED here.

## 6. Can a Kyrgyz company get paid by Stripe, Google Play and Apple?

| Service | Answer | Evidence |
|---|---|---|
| **Stripe** | **No** | Kyrgyzstan is missing from the [country list](https://stripe.com/global) |
| **Google Play: free apps with ads** | **Yes** | Developer registration is supported: [country table](https://support.google.com/googleplay/android-developer/answer/9306917) |
| **Google Play: selling coins or plans** | **No** | The same table shows no merchant registration for Kyrgyzstan |
| **Apple: selling coins or plans** | **Unclear** | Payouts need a Paid Apps Agreement, tax forms and a bank account: [getting paid](https://developer.apple.com/help/app-store-connect/getting-paid/overview-of-receiving-payments). The list of bank countries appears only inside the account: [banking information](https://developer.apple.com/help/app-store-connect/manage-banking-information/enter-banking-information/) |
| **AdMob and AdSense ad income** | **Yes**, by wire | See [ads-providers-2026-12.md](ads-providers-2026-12.md) section 5 |

Apple lists Kyrgyzstan as a sales region: [regions](https://developer.apple.com/help/app-store-connect/reference/reporting/financial-report-regions-and-currencies). That means people there can buy. It says nothing about paying a Kyrgyz seller. To enrol, a company also needs a D-U-N-S number: [enrolment](https://developer.apple.com/help/account/membership/program-enrollment/).

### Ways to sell inside the Android app

| Option | For | Against |
|---|---|---|
| **A. Launch without in-app sales** (recommended now) | No new company. Ads work. Web takes payments | No coins or plans sold in the Android app |
| **B. A company in Kazakhstan, Uzbekistan, Armenia, the UAE or Estonia** | Google's table supports merchants in all five | Cost, tax, bank and ownership questions for a lawyer. Do not rent somebody else's account |
| **C. A US company through Stripe Atlas** | Also opens Stripe | US tax duties and bank checks. Needs legal advice |

Under option A, the Android app must follow Google's rules on mentioning web payments. Those rules differ by country and were not re-read in this pass: **UNVERIFIED**.

### Foreign card buyers on the web: merchant of record

A merchant of record sells in its own name, handles foreign sales tax and pays us out.

- **Dodo Payments** lists Kyrgyzstan for merchant accounts and payouts. Eligibility follows the identity documents of every director and owner: [countries](https://docs.dodopayments.com/miscellaneous/accepted-countries-and-territories). **But** its policy prohibits in-game currencies and virtual goods, and access to third-party streams, and gives AI content tools extra review: [policy](https://docs.dodopayments.com/miscellaneous/merchant-acceptance). Coins are therefore a risk. Plans for our own series may be possible. Ask first.
- **Paddle** lists Kyrgyzstan for buyers. Payout to a Kyrgyz seller is UNVERIFIED: [countries](https://developer.paddle.com/concepts/sell/supported-countries-locales).

This is not needed on day one. Freedom Pay may accept foreign cards, which is question 2 in the message above.

## 7. Changes needed elsewhere (not made here)

| Where | Problem |
|---|---|
| `docs/research/monetization.md` section 5 and its web decision | Chooses Stripe, which a Kyrgyz company cannot open |
| `packages/contracts` and Prisma `BillingStore` | Only `APPLE`, `GOOGLE`, `STRIPE`. Needs Freedom Pay and Finik, or a neutral "web acquirer" value with a provider field |
| `packages/contracts` webhook routes | Only `/webhooks/stripe`. Freedom Pay sends form fields and expects an XML reply; Finik sends JSON with an RSA signature |
| `packages/contracts` `AdminIntegrationKeySchema`, settings key `payments.stripe` | No Kyrgyz provider |
| Prisma fields named `stripe...` | Tie customers and prices to one provider |
| Prices | Need soms amounts. Freedom Pay requires them on the site |
| Wallet rules | Need a rule for a chargeback after the coins are spent |

Keep the Stripe adapter, marked "awaiting configuration", for options B and C. Do not delete it.

## 8. Still UNVERIFIED

1. Freedom Pay: commission, soms in the API, settlement days, foreign cards, and whether coins are accepted.
2. Finik: refunds, payment status request, Elcard, 3-D Secure.
3. Present internet acquiring terms of Eldik, O!Bank, MBANK and Bakai.
4. Whether Apple pays to a Kyrgyz bank account.
5. The Kyrgyz organisation in the EU's 22nd package.
6. The National Bank's own licence register. The licences above come from the providers' sites. Minimum capital rules for payment companies are being raised in stages ([24.kg](https://24.kg/ekonomika/328846_natsbank_kyirgyizstana_ustanovil_novyie_trebovaniya_kkapitalu_platejnyih_sistem/)), so ask each provider to confirm that its licence is valid.
7. Tax, fiscal receipts and currency law for online sales of digital goods.
8. Whether saved-card payments work with Elcard.
