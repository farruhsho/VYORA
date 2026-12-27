# DASTOVIA brand identity and design system

**Status:** v0.1 draft, 2026-12-16. Owner: Lead Product Designer.
**Name and logo are decided** (D-015, D-016, 2026-12-16): DASTOVIA, in the direction "Monument". The final files are in `brand/final/svg/` and `brand/final/app-icon/`. §4 (logo) and §10 (app icon) below describe the earlier draft for the old name and are kept as history only; do not build from them. Colors, type, tokens and motion are valid unchanged.

| Asset | Path |
|---|---|
| Tokens (source of truth) | `packages/design-tokens/tokens.json`, built to `dist/` (CSS, Tailwind v4, TS, Dart) |
| Contrast report (generated) | `packages/design-tokens/dist/contrast-report.md` (all pairs pass, the build fails otherwise) |
| Wordmark, main logo, symbol, monogram, Cyrillic wordmark | `brand/final/svg/{wordmark,main,symbol,monogram,wordmark-cyrillic}/` |
| App icons | `brand/final/app-icon/` |
| Name research | `docs/design/NAMING.md` |

Claims about third-party products carry a source URL (see §13). Anything else is marked "UNVERIFIED (model knowledge)".

---

## 1. Positioning: "Stories Without Limits"

| | |
|---|---|
| Category | Mobile-first entertainment: vertical short dramas (1–3 min episodes) plus a discovery feed, produced at scale by an AI film studio and dubbed into many languages. |
| Core audience | Commuters and evening "one more episode" viewers on phones, starting with Central Asia, CIS, South Asia, MENA and Turkey (from the brief's launch languages), then global. |
| Promise | A story you can't stop watching, in your language, on your phone, free to start. |
| What "without limits" means | **Language:** every series dubbed and subtitled (one production, many language versions). **Format:** native 9:16, made for one hand. **Access:** free with ads or coins, or Premium for everything. **Supply:** an AI studio makes new series every week. **Genre:** romance, revenge, fantasy, thriller, family saga. |
| Reasons to believe | Real dubbing and lip-sync rather than just subtitles. Fast release cadence. Transparent unlock prices. |
| Not | A social network, a UGC dump or an "AI demo". The AI is the production method, not the show. |

Brand line: **Stories Without Limits.** Supporting lines (EN, to be localized, never machine-translated without review): "Your next episode is ready." / "Every story, in your language." / "Start free. Stay for the ending."

## 2. Personality

| Trait | Is | Is not |
|---|---|---|
| Cinematic | Dark, quiet chrome that lets the picture lead. Deliberate light. | Flashy, neon, "gamer" |
| Warm | Projector-light amber, human tone, faces first | Cold tech, robotic AI talk |
| Confident | Short sentences, clear prices, one primary action | Hype, fake urgency, countdown pressure |
| Generous | Free entry, rewards that are real, honest ads | Bait, hidden costs, dark patterns |
| Worldly | Respects scripts, names and cultures; RTL-ready | Anglo-default, idioms, flag-as-language |

## 3. Voice and tone

**Principles:** say what happens next; numbers over adjectives; sentence case; second person ("you"); one idea per sentence; never blame the user; never invent urgency; name the price before the tap.

| Context | Tone | Example (EN source string) |
|---|---|---|
| Feed / discovery | Inviting, minimal | "Episode 1 · Free" / "Swipe up for the next story" |
| Series page | Evocative, 1–2 lines | "She married him for revenge. He married her to hide a secret. 62 episodes." |
| Locked episode | Clear, calm, no guilt | "Episode 12 is locked." / "Unlock for 60 coins" / "Watch an ad to unlock" / "Get Premium: every episode, no ads" |
| Insufficient coins | Factual, with a way out | "You have 40 coins. This episode needs 60." / "Get coins" / "Watch an ad (+15)" |
| Reward earned | Brief celebration | "+15 coins. Enjoy the episode." |
| Subscription | Precise | "Premium: all episodes, no ads. Renews monthly at the price shown at checkout. Cancel anytime in Settings." |
| Errors | Own it, give the fix | "We couldn't load this episode. Check your connection and try again." (never "Error 500", never "Oops!") |
| Empty states | Helpful next step | "Nothing in Favorites yet. Tap the bookmark on any series to save it here." |
| Studio (creators) | Professional, exact | "Shot 14 failed: the model rejected the prompt (content policy). Edit the prompt or choose another model." |
| Admin | Neutral, auditable | "Refund issued: 120 coins to user #48213. Logged by a.karimov." |
| Legal / consent | Plain language first | "We use your watch history to recommend series. Change this in Privacy." |

**Microcopy rules**
- Buttons are verb plus object: "Unlock episode", not "OK". The destructive action is named: "Delete series".
- Prices: number, then unit, then the "per" if any ("60 coins", "$4.99/month"). Price strings come from the payment provider; never hard-code currency.
- Counts use locale-aware plural rules (ICU MessageFormat): Russian, Arabic and others have several plural forms.
- Plan for text expansion: German, Russian and Uzbek can run roughly 30–40% longer than English. Never truncate a price or an action. Expansion figure: UNVERIFIED (model knowledge).
- No text inside images, icons or the logo. All copy is a string resource.
- Gender-neutral by default. Avoid idioms, puns and culture-bound humor in source strings; add translator notes where tone matters.
- Uzbek Latin uses U+02BB (ʻ) in oʻ/gʻ, not an ASCII apostrophe. Inter covers it (§6).
- Write the brand in copy as **DASTOVIA** (matching the founder brief) until the name is final.

## 4. Logo

**Superseded** by `brand/final/` (D-015, D-016). This section is the draft for the old name.

### 4.1 Concept: "The Vertical Cut"
- **Symbol:** a play triangle turned 90° so it points **down** (the vertical feed: the story continues below), split by a vertical **seam**. The seam reads three ways: a film cut, the 9:16 axis, and light escaping between two halves. The silhouette is also a **V**.
- **Wordmark:** custom geometric capitals, not a typed font. The **V** carries a seam at its base. The **A** is an open, bar-less **Λ** with the matching seam at its apex. V and Λ bookend the name as an opening and a closing: a story arc with no ceiling ("without limits"). O is a true circle; R and Y share the 14-unit stroke.
- **Color:** the symbol is Lumen 500 `#F59E1F` (warm projector light). The wordmark is single-color (Ink 50 on dark, Ink 950 on light). There are no gradients in the logo.

### 4.2 Construction (from the SVGs)
| Element | Geometry |
|---|---|
| Wordmark grid | Cap height 100u. Stroke 14–15u. O overshoots 1u top and bottom. Letter gaps 12–22u, optically spaced. Total 492 × 102u |
| V / Λ seam | 6u wide. Runs from the base (V) or apex (Λ) to the inner vertex. Feet 7u |
| Symbol | Equilateral triangle, 100u wide, pointing down. Notch is an equilateral triangle, 40u wide. Seam 10u. Corners rounded at r = 3.2u |
| App icon | Symbol 540px wide on a 1024 canvas, top edge at y = 362. Every vertex lies within 309px of centre (Android safe circle: 313px radius) |

### 4.3 Clear space and minimum size
- Clear space on every side = **x**, where x is the cap height × 0.5 (wordmark) or the symbol height × 0.25 (symbol). Nothing (text, edges, UI) enters it.
- Minimum size: wordmark **96px wide** on screen (cap height about 19px) or **24mm** in print. Symbol **16px** (use the favicon variant at 16px, still to do: widen the seam to 2px). In-app top bar: wordmark at 20px cap height, or symbol at 24px.

### 4.4 Versions
| Version | Use |
|---|---|
| Wordmark Ink 50 (`dastovia-wordmark.svg`) | Default: dark UI, splash, marketing on dark |
| Wordmark Ink 950 (`dastovia-wordmark-light.svg`) | Light backgrounds, documents, admin light theme |
| Symbol Lumen 500 (`dastovia-symbol.svg`) | Dark backgrounds, avatar, watermark (at 60% opacity, bottom-left, never over subtitles) |
| Symbol on light | Recolor to Lumen 700 `#AD6505` (4.53:1 on white) or Ink 950. Lumen 500 on white is only 2.14:1, so don't use it |
| One-color | All white or all Ink 950 for emboss, single-color print and partner co-branding |
| Lockups (to do) | Horizontal: symbol height = cap height × 1.2, gap = 0.6 × cap height. Stacked: symbol above, centred. Deliver as SVG once the name is final |

### 4.5 Don'ts
Don't stretch, skew, rotate, outline, bevel, add a glow or shadow, or apply a gradient or glass effect. Don't add a crossbar to the Λ or close the seams. Don't retype the wordmark in a font. Don't recolor letters individually. Don't place the logo on busy video without the media scrim. Don't use the symbol as a functional play button: UI uses Lucide `play`. Don't animate the logo except the approved sting (§9.3).

## 5. Color

### 5.1 Palette idea
Projection-room **Ink** (cool blue-black neutrals) plus a single warm light, **Lumen** (marquee amber). Status hues are functional and never decorative. **Iris** violet appears only on AI-generated markers and Studio AI actions. The palette is original. It avoids competitors' signature combinations, for example red on black and cyan-plus-red on black. (The competitor color references are UNVERIFIED (model knowledge) and were used only to steer away from them.)

### 5.2 Primitives (exact hex)
| Family | Steps |
|---|---|
| ink | 0 `#FFFFFF` · 50 `#F4F5F8` · 100 `#E4E7ED` · 200 `#C9CED8` · 300 `#A4ABB9` · 400 `#878FA1` · 500 `#5C6476` · 600 `#434A59` · 700 `#2F3542` · 800 `#1F242D` · 850 `#181C24` · 900 `#111419` · 950 `#0A0C10` · 1000 `#000000` |
| lumen (brand) | 50 `#FFF7E8` · 100 `#FFEBC6` · 200 `#FFD995` · 300 `#FFC766` · 400 `#FFB443` · **500 `#F59E1F`** · 600 `#D98309` · 700 `#AD6505` · 800 `#7E4806` · 900 `#4D2C05` · 950 `#2B1903` |
| rose (danger, like) | 100 `#FFE3E8` · 300 `#FF8FA0` · 400 `#FF6B81` · 500 `#F2445F` · 600 `#D12A47` · 700 `#A51C37` · 900 `#3D0F1A` |
| mint (success, free) | 100 `#D9F7E9` · 300 `#7EE8B5` · 400 `#4DDA97` · 500 `#22C17A` · 600 `#169B61` · 700 `#0F744A` · 900 `#0B2E20` |
| sky (info, new) | 100 `#DCEBFF` · 300 `#8CC5FF` · 400 `#5EAAFF` · 500 `#3A8DF0` · 600 `#2370CC` · 700 `#1B559C` · 900 `#0E2440` |
| iris (AI only) | 100 `#E9E5FF` · 300 `#B9AEFF` · 400 `#9C8CFF` · 500 `#7F6CF2` · 600 `#6551D6` · 700 `#4D3BAE` · 900 `#221A4D` |
| flame (warning) | 100 `#FFE6D6` · 300 `#FFB48A` · 400 `#FF9A5E` · 500 `#F27A33` · 600 `#CC5E1C` · 700 `#9E4513` · 900 `#3D1E0A` |
| alpha | white 6/10/16/28/48% · black 4/8/48/60/72% · ink-950 82% |

### 5.3 Semantic roles (dark = product default; light = optional, admin only)
| Role | Dark | Light |
|---|---|---|
| `bg.canvas` (behind video) | `#000000` | `#000000` |
| `bg.base` | ink.950 `#0A0C10` | ink.50 `#F4F5F8` |
| `surface.1 / 2 / 3` | `#111419` / `#181C24` / `#1F242D` | `#FFFFFF` / `#F4F5F8` / `#E4E7ED` |
| `surface.raised` / `surface.inverse` | `#2F3542` / `#F4F5F8` | `#FFFFFF` (with shadow) / `#111419` |
| `text.primary / secondary / tertiary` | `#F4F5F8` / `#A4ABB9` / `#878FA1` | `#0A0C10` / `#434A59` / `#5C6476` |
| `text.disabled` (exempt) | `#5C6476` | `#878FA1` |
| `text.on-accent` / `text.link` | `#0A0C10` / lumen.300 `#FFC766` | `#0A0C10` / lumen.800 `#7E4806` |
| `border.subtle / default / strong` (decorative) | `#1F242D` / `#2F3542` / `#434A59` | `#E4E7ED` / `#C9CED8` / `#A4ABB9` |
| `border.input` (identifies controls) | `#5C6476` | `#5C6476` |
| `border.focus` | lumen.300 `#FFC766` | lumen.800 `#7E4806` |
| `accent.default / hover / pressed` | `#F59E1F` / `#FFB443` / `#D98309` | same |
| `accent.text` / `accent.subtle` | `#FFB443` / `#2B1903` | `#7E4806` / `#FFF7E8` |
| `status.danger` fg / solid / subtle | `#FF6B81` / `#D12A47` (white label) / `#3D0F1A` | `#A51C37` / `#D12A47` / `#FFE3E8` |
| `status.success` fg / solid / subtle | `#4DDA97` / `#22C17A` (ink label) / `#0B2E20` | `#0F744A` / `#169B61` / `#D9F7E9` |
| `status.warning` fg / solid / subtle | `#FF9A5E` / `#F27A33` (ink label) / `#3D1E0A` | `#9E4513` / `#F27A33` / `#FFE6D6` |
| `status.info` fg / solid / subtle | `#5EAAFF` / `#3A8DF0` (ink label) / `#0E2440` | `#1B559C` / `#2370CC` (white label) / `#DCEBFF` |
| `feature.coin` / `premium` / `premium-subtle` | `#FFB443` / `#FFD995` / `#4D2C05` | `#7E4806` / `#7E4806` / `#FFEBC6` |
| `feature.like` / `ai` / `ai-subtle` | `#F2445F` / `#9C8CFF` / `#221A4D` | `#F2445F` / `#4D3BAE` / `#E9E5FF` |
| `overlay.scrim` / `locked` | black 60% / ink-950 82% | black 48% / ink-950 82% |
| `overlay.media-top` / `media-bottom` | black 48% / black 72% (gradient stops) | same: media is always dark |
| `media.text` / `text-secondary` / `played` / `track` / `buffered` / `subtitle-bg` | `#FFFFFF` / `#E4E7ED` / `#FFB443` / white 28% / white 48% / black 60% | same |

### 5.4 Computed contrast (WCAG 2.x relative luminance; full list in `dist/contrast-report.md`)
| Pair | Dark | Light | Need |
|---|---:|---:|---:|
| text.primary on bg.base | 17.95 | 17.95 | 4.5 |
| text.secondary on surface.3 (worst surface) | 6.75 | 7.18 | 4.5 |
| text.tertiary on surface.3 (worst surface) | 4.80 | 4.79 | 4.5 |
| text.on-accent on accent default / hover / pressed | 9.13 / 11.05 / 6.71 | same | 4.5 |
| accent.text on bg.base | 11.05 | 6.84 | 4.5 |
| White on danger solid `#D12A47` | 5.08 | 5.08 | 4.5 |
| Ink on success solid | 8.37 | 5.49 | 4.5 |
| Ink / white on info solid | 5.82 | 4.93 | 4.5 |
| Badge fg on subtle bg (danger, success, warning, info, premium, AI, coin) | 5.99 / 8.27 / 7.23 / 6.45 / 9.30 / 5.75 / 9.54 | 6.17 / 5.10 / 5.29 / 6.15 / 6.37 / 6.71 / 7.00 | 4.5 |
| border.input vs surface.1 (non-text, SC 1.4.11) | 3.11 | 5.93 | 3.0 |
| Focus ring vs bg.base | 12.69 | 6.84 | 3.0 |
| White caption over the 72% bottom scrim on a **pure white** frame | 9.29 | | 4.5 |
| Played progress (Lumen 400) over the 72% scrim, white frame | 5.25 | | 3.0 |
| Subtitle (white on its 60% black box), white frame | 5.74 | | 4.5 |
| Locked-overlay secondary text (ink.300) over a white frame | 5.10 | | 4.5 |

Method: sRGB linearization with the 0.04045 threshold (the WCAG errata value), L = 0.2126R + 0.7152G + 0.0722B, ratio (L1 + 0.05)/(L2 + 0.05). Translucent layers are alpha-composited before measuring. Thresholds come from WCAG 2.2 SC 1.4.3 and 1.4.11.

### 5.5 Usage rules
1. **Proportion:** about 85% Ink, 10% text neutrals, 5% or less Lumen per screen. Lumen marks only the **primary action, coins, Premium, progress and focus**. Use one Lumen button per view.
2. Never put text directly on video or posters. Use the media scrim: black 72% directly behind text, fading to 0. At a 55% scrim, white text over a white frame still reaches 4.74:1, so 55% is the hard floor.
3. Status colors are always paired with an icon or a word. Never use color alone (color-blind users).
4. Iris is reserved for "AI-generated" labelling (a disclosure badge, iris on iris-subtle) and Studio AI actions. It is never used for marketing.
5. Gradients appear in two places only: functional media scrims, and the single radial glow in the app icon. No glassmorphism and no background blur on overlays (the locked overlay uses a solid 82% scrim).
6. In the light theme, the primary button stays Lumen 500 with an ink label (9.13:1). The focus ring and links switch to Lumen 800.

## 6. Typography

### 6.1 Families (all SIL Open Font License 1.1, on Google Fonts)
| Role | Family | Axes (variable) | Scripts in the Google Fonts build | Source |
|---|---|---|---|---|
| Display: series titles, hero, splash, ≥24px only | **Noto Serif Display** | wght 100–900, **wdth 62.5–100** (we use wdth 80, a condensed "film title" cut) | Latin, Latin-ext, Cyrillic, Cyrillic-ext, Greek, Vietnamese | [METADATA](https://raw.githubusercontent.com/google/fonts/main/ofl/notoserifdisplay/METADATA.pb) |
| UI and reading | **Inter** | wght 100–900, opsz 14–32 | Latin, Latin-ext, Cyrillic, Cyrillic-ext, Greek, Vietnamese | [METADATA](https://raw.githubusercontent.com/google/fonts/main/ofl/inter/METADATA.pb) |
| Data: timecodes, IDs, masked keys (Studio, Admin) | **JetBrains Mono** | wght 100–800 | Latin, Cyrillic, Cyrillic-ext, Greek, Vietnamese | [METADATA](https://raw.githubusercontent.com/google/fonts/main/ofl/jetbrainsmono/METADATA.pb) |

Why this pairing: a high-contrast condensed serif gives the prestige drama tone without a costly licence. Inter is a screen-first workhorse with tabular figures for coins, prices and timers. All three cover **Cyrillic-ext**, which Kazakh and Kyrgyz need: Ә Ғ Қ Ң Ө Ү Һ fall in U+0460–052F, the range Google Fonts serves as `cyrillic-ext`, while І and Ұ are in the base `cyrillic` subset. Inter's `latin` subset includes U+02BB–02BC, which covers the Uzbek oʻ/gʻ ([CSS API](https://fonts.googleapis.com/css2?family=Inter:opsz,wght@14..32,100..900&family=Noto+Serif+Display:wdth,wght@62.5..100,100..900&display=swap)). Considered and rejected: Fraunces and Instrument Serif have no Cyrillic in their Google Fonts builds ([Fraunces](https://raw.githubusercontent.com/google/fonts/main/ofl/fraunces/METADATA.pb), [Instrument Serif](https://raw.githubusercontent.com/google/fonts/main/ofl/instrumentserif/METADATA.pb)).

### 6.2 Type scale (px; size/line-height; desktop applies from 840px)
| Role | Family | Weight | Mobile | Desktop | Tracking |
|---|---|---:|---|---|---|
| display-xl | Serif Display, wdth 80 | 600 | 40/44 | 64/68 | -0.01em (desktop -0.015em) |
| display-lg | Serif Display, wdth 80 | 600 | 32/36 | 48/52 | -0.01em |
| display-md | Serif Display, wdth 80 | 600 | 28/32 | 36/40 | -0.005em (desktop -0.01em) |
| headline-lg | Inter | 700 | 24/30 | 30/36 | -0.015em |
| headline-md | Inter | 600 | 20/26 | 24/30 | -0.01em |
| title-lg | Inter | 600 | 18/24 | 20/26 | -0.005em |
| title-md | Inter | 600 | 16/22 | 17/24 | 0 |
| title-sm | Inter | 600 | 14/20 | 15/20 | 0 |
| body-lg | Inter | 400 | 17/26 | 18/28 | 0 |
| body-md | Inter | 400 | 15/22 | 16/24 | 0 |
| body-sm | Inter | 400 | 13/18 | 14/20 | 0.005em |
| label-lg (buttons) | Inter | 600 | 15/20 | 15/20 | 0 |
| label-md (chips, tabs) | Inter | 600 | 13/16 | 13/16 | 0.01em |
| label-sm (badges only) | Inter | 600 | 11/14 | 12/16 | 0.03em |
| caption | Inter | 500 | 12/16 | 12/16 | 0.01em |
| numeric-lg (wallet balance) | Inter, tabular | 700 | 32/36 | 40/44 | -0.02em |
| numeric-md (prices, timers) | Inter, tabular | 700 | 20/24 | 24/28 | -0.01em |
| mono-md | JetBrains Mono | 500 | 13/18 | 13/20 | 0 |
| subtitle (player captions; the web player sets 14 on a phone and 16 to 22 by the height of the frame) | Inter | 600 | 17/24 | 22/30 | 0 |

Rules: the display serif is used only at 24px and above, never for UI controls. Text is never below 12px except `label-sm` badges at 11px. Body lines run 45–75 characters (`size.reading-max` 680px). Use sentence case. No ALL CAPS except badge labels in Latin or Cyrillic, and never by CSS `text-transform` for Turkish (dotted/dotless i) or for scripts without case. No faux bold or italic. Coins, prices and timecodes always use tabular figures. Users can scale text to 200%: web sizes are in `rem` and Flutter honours `textScaler`.

### 6.3 Script coverage and fallback strategy
| Script / languages | UI (sans) | Display | Adjustments (automatic via `[lang]` on web, `AppTypography.forLanguage` on Flutter) |
|---|---|---|---|
| Latin (en-GB, en-US, uz-Latn, tr, it, de, es, fr), Cyrillic (ru, kk, ky, uz-Cyrl) | Inter | Noto Serif Display wdth 80 | None |
| Arabic (ar), RTL | Noto Sans Arabic → Inter | Noto Naskh Arabic | Line-height ×1.12, tracking 0 (spacing breaks joining), no condensed width, mirrored layout |
| Devanagari (hi) | Noto Sans Devanagari → Inter | Noto Serif Devanagari | Line-height ×1.15 (matras), tracking 0 |
| Simplified Chinese (zh) | Inter → Noto Sans SC → PingFang SC / Microsoft YaHei | Noto Serif SC | Line-height ×1.10, tracking 0, no italics |
| Japanese (ja) | Inter → Noto Sans JP → Hiragino Sans / Yu Gothic UI | Noto Serif JP | ×1.10, tracking 0 |
| Korean (ko) | Inter → Noto Sans KR → Apple SD Gothic Neo / Malgun Gothic | Noto Serif KR | ×1.08, tracking 0 |

All Noto families listed are OFL on Google Fonts: [Sans Arabic](https://raw.githubusercontent.com/google/fonts/main/ofl/notosansarabic/METADATA.pb), [Naskh Arabic](https://raw.githubusercontent.com/google/fonts/main/ofl/notonaskharabic/METADATA.pb), [Sans Devanagari](https://raw.githubusercontent.com/google/fonts/main/ofl/notosansdevanagari/METADATA.pb), [Serif Devanagari](https://raw.githubusercontent.com/google/fonts/main/ofl/notoserifdevanagari/METADATA.pb), [Sans SC](https://raw.githubusercontent.com/google/fonts/main/ofl/notosanssc/METADATA.pb), [Serif SC](https://raw.githubusercontent.com/google/fonts/main/ofl/notoserifsc/METADATA.pb), [Sans JP](https://raw.githubusercontent.com/google/fonts/main/ofl/notosansjp/METADATA.pb), [Serif JP](https://raw.githubusercontent.com/google/fonts/main/ofl/notoserifjp/METADATA.pb), [Sans KR](https://raw.githubusercontent.com/google/fonts/main/ofl/notosanskr/METADATA.pb), [Serif KR](https://raw.githubusercontent.com/google/fonts/main/ofl/notoserifkr/METADATA.pb).

Loading:
- **Web:** self-host or use Google Fonts with `display=swap`. Preload only Inter (latin, cyrillic) and Noto Serif Display (latin). The CSS API slices fonts by `unicode-range`, so script fonts download only when glyphs appear (verified in the CSS API response above). Set `lang` per locale so Han glyphs pick the right regional font: zh vs ja shapes differ.
- **Flutter:** bundle Inter, Noto Serif Display and JetBrains Mono variable TTFs. For Arabic, Devanagari and CJK, rely on the platform fonts first (Android ships Noto; iOS ships system CJK and Arabic fonts: UNVERIFIED (model knowledge)). Bundle Noto per locale only if QA finds gaps, because CJK fonts weigh several MB.

## 7. Iconography

**Choice: Lucide** (ISC license ([LICENSE](https://raw.githubusercontent.com/lucide-icons/lucide/main/LICENSE))). The web app already depends on `lucide-react` (`apps/web/package.json`: `^0.540.0`). The current npm release is 1.93.0, ISC ([npm](https://registry.npmjs.org/lucide-react/latest)), so the web lead should decide on upgrading to 1.x.
- **Flutter:** `lucide_icons_flutter` 4.0.5. It is MIT, from the community publisher vqhapp.name.vn, published 2026-11-27, with 160/160 pub points ([pub API](https://pub.dev/api/packages/lucide_icons_flutter), [score](https://pub.dev/api/packages/lucide_icons_flutter/score)). Fallback: generate an icon font from `lucide-static` (ISC) ourselves.
- **Alternative considered: Phosphor** (MIT). It has official React and Flutter packages and six weights, including fill ([react license](https://api.github.com/repos/phosphor-icons/react/license), [npm 2.1.10](https://registry.npmjs.org/@phosphor-icons/react/latest)). However, `phosphor_flutter` 2.1.0 was last published 2024-05-10 ([pub API](https://pub.dev/api/packages/phosphor_flutter)), and adopting it would mean switching libraries on web.

Rules:
- Grid 24×24. Lucide's default is stroke 2 with round caps and joins ([heart.svg](https://unpkg.com/lucide-static@1.93.0/icons/heart.svg)). Use **stroke 1.75 at 24px** (`size.icon-stroke`) and 2 at 16–20px.
- Sizes: 16, 20, 24 (default), 28 (player rail), 32.
- Active or selected state: fill closed shapes (`fill="currentColor"`) for heart, bookmark, house and star. Otherwise switch to text.primary and an underline indicator.
- Every icon-only control has an accessible name and a hit area of at least 44px. Mirror directional icons in RTL (chevrons, arrows, send, list); don't mirror media icons (play, rewind).
- Custom icons (coin, coin-unlock, episode-locked, DASTOVIA symbol) are drawn on the same 24px grid, 2px padding, stroke 1.75, round joins. The coin is a circle with an inset spark, never a "$".

| Action | Lucide name (verified to exist in lucide-static 1.93.0) |
|---|---|
| Home / Explore / Search / Profile | `house` / `compass` / `search` / `user-round` |
| Like / Comment / Share / Save | `heart` / `message-circle` / `share-2` / `bookmark` |
| Episodes / Subtitles / Audio language / Speed | `list-video` / `captions` / `languages` / `gauge` |
| Play / Pause / Volume / Mute | `play` / `pause` / `volume-2` / `volume-x` |
| Locked / Unlocked / Premium / Coins | `lock` / `lock-open` / `crown` / `coins` (or the custom coin) |
| Rewarded ad / AI generated / Report / Help | `tv-minimal-play` / `sparkles` / `flag` / `circle-help` |
| Wallet / Notifications / Settings / Studio | `wallet` / `bell` / `settings` / `clapperboard` |

## 8. Imagery: posters, covers, thumbnails

| Format | Ratio | Master size | Where |
|---|---|---|---|
| Series poster | **2:3** | 1200 × 1800 px | Rails, grid, search, series header (mobile) |
| Episode / feed cover | **9:16** | 1080 × 1920 px | Feed first frame, episode list, locked screen background |
| Hero / landscape | 16:9 | 1920 × 1080 px | Web hero, Studio, sharing |
| Square | 1:1 | 1080 × 1080 px | Notifications, social |

Art direction:
- **One clear subject**, faces in the upper-middle third, with readable emotion at 112px width (the poster rail size on phones). Use strong value contrast and cinematic grading (rich shadows, natural skin tones). No neon oversaturation.
- **Textless masters.** The localized title is a separate layer, rendered per language (Display font or a hand-lettered title per series). Never bake text, prices or badges into art. This is required for 15+ languages.
- **UI-safe zones.**
  - Poster: keep the top-left 40% × 14% clear of key detail (badges sit there). The bottom 22% may sit under a title gradient on hero use.
  - 9:16 feed: keep faces and burned-in elements out of the right action rail (right 18%, 35–85% height), the bottom caption zone (bottom 28%) and the top bar (top 10%). Subtitles sit above the caption zone (`player.subtitle-bottom-offset`).
- **Honesty.** Thumbnails show scenes that exist in the episode. No bait frames, no misleading nudity or violence. Put AI-generated key art and characters behind an "AI" badge where policy or law requires disclosure.
- **Consistency.** A character's look comes from the Story Bible references (same face, wardrobe palette and grade across poster, covers and episodes).
- **Delivery.** AVIF or WebP with a JPEG fallback on web, responsive `srcset` per breakpoint. The placeholder is a dominant-color solid (no blur-up shimmer). Alt text is the series title plus a one-line premise.
- **Do not** use competitor key art, stock with visible watermarks, celebrity likenesses or imagery imitating other platforms' UI.

## 9. Motion

### 9.1 Principles
Quick and quiet in the chrome; cinematic only at moments that matter (opening a series, unlocking an episode, earning a reward). Motion explains where something came from. It never delays content.

### 9.2 Tokens
| Duration | ms | Use |
|---|---:|---|
| instant | 75 | Press feedback |
| fast | 120 | Hover, toggles, color changes |
| fade | 160 | Opacity-only changes (player chrome) |
| base | 200 | Default UI transition, toasts |
| moderate | 280 | Sheets, expanding panels, web feed snap |
| slow | 400 | Page transitions, poster-to-detail |
| slower | 560 | Unlock reveal, reward celebration |

| Easing | cubic-bezier | Use |
|---|---|---|
| standard | (0.2, 0, 0, 1) | Most movement |
| enter | (0.05, 0.7, 0.1, 1) | Arriving elements |
| exit | (0.3, 0, 0.8, 0.15) | Leaving elements (use about 70% of the enter duration) |
| cinematic | (0.16, 1, 0.3, 1) | Hero, shared-element poster, unlock |
| linear | (0, 0, 1, 1) | Progress, scrubbing only |

Delays: player chrome autohides after 3000ms of inactivity, but never while a control is focused or the video is paused (WCAG 2.2 SC 2.4.11 Focus Not Obscured). Tooltip 500ms. Skeletons appear only after 300ms, then pulse at 1.4s.

### 9.3 Patterns
| Moment | Motion |
|---|---|
| Feed swipe | Native scroll physics on mobile; CSS scroll-snap on web (moderate, standard). No parallax |
| Like | Heart fills, scales 1 → 1.15 → 1 over 240ms (cinematic), light haptic. No particle bursts |
| Unlock | Lock shackle opens (slow, cinematic), overlay fades out (fade), video starts. The coin balance counts down in tabular figures (base) |
| Reward | +N coins rises 8px and fades in (slower, enter), with one sparkle. Never loops |
| Sheet | Enter moderate/enter, exit base/exit, scrim fades |
| Page / series detail | Shared-element poster (slow, cinematic) |
| Logo sting (splash) | Seam opens 0 → 10u while the symbol fades in, 560ms total, played once |

### 9.4 Reduced motion
Triggered by OS `prefers-reduced-motion` on web, `MediaQuery.disableAnimations` on Flutter, or the in-app setting (`data-motion="reduce"`).
- All durations drop to 1ms (web) or zero (Flutter), except **fade**, which becomes 100ms. Translate, scale, parallax and shared-element moves are replaced by crossfades.
- No autoplaying hero trailers or rail previews: show the poster.
- No auto-advance countdown to the next episode: show a "Next episode" button.
- Feed videos may still autoplay because they are the content, and tap-to-pause is always available (WCAG 2.2 SC 2.2.2).
- Nothing flashes more than 3 times per second (WCAG 2.2 SC 2.3.1). AI-generated clips are QC-checked for flashes before publishing.

## 10. App icon

| Platform | Requirement (source) | DASTOVIA implementation |
|---|---|---|
| iOS / iPadOS / macOS | Square 1024 × 1024 px layout, unmasked layers; the system applies rounded-corner masking. Appearances: default, dark, clear light, clear dark, tinted light, tinted dark ([Apple HIG, app icons](https://developer.apple.com/design/human-interface-guidelines/app-icons); text read via its [JSON](https://developer.apple.com/tutorials/data/design/human-interface-guidelines/app-icons.json)) | `app-icon.svg` is full-bleed and square with no baked corners. Layers for Icon Composer: background (Ink 950 plus glow) and foreground (symbol). Dark appearance: same art. Tinted: white symbol on transparent, system tints it |
| Android adaptive | Foreground and background layers of 108 × 108 dp. Inner 66 × 66 dp is the safe zone; the logo is at least 48 dp and at most 66 dp; the outer 18 dp per side is reserved for masks and effects. Optional `monochrome` layer for themed icons on Android 13+ ([Android Developers](https://developer.android.com/develop/ui/views/launch/icon_design_adaptive)) | Background = Ink 950 plus glow; foreground = symbol scaled into the safe circle (in the master, every vertex is within 309px of centre against a 313px limit); monochrome = symbol silhouette |
| Web / PWA | Favicon and app icons | 32px: symbol on Ink 950 rounded square. 16px: widened-seam variant (to do). Maskable icon from the same art |

Rules: no wordmark or text in the icon, no seasonal variants without founder approval, and keep the single soft glow (the only gradient in the identity). It reads at 48px and 29px (checked by rendering: see §12). It works on light and dark home screens because it carries its own dark tile.

## 11. Component quick reference (token names in `tokens.json` → `component.*`)
| Component | Key specs |
|---|---|
| Button | Heights 36 (dense admin) / **44** / 52. Radius 12. Label `label-lg`. Variants: primary (Lumen on Ink label), secondary (surface.3 plus border.default), ghost, danger (rose.600, white label), disabled (surface.2, text.disabled). Focus ring 2px Lumen 300, offset 2px |
| Input | Height 48, padding 16, radius 12, border 1px `border.input` (3.11:1), focus 2px `border.focus`, error `status.danger.fg` plus icon plus message |
| Card | surface.1, 1px border.subtle, radius 12, padding 16. Hover surface.2 (web) |
| Poster | 2:3, radius 8, rail width 112 (mobile) / 176 (desktop). Badge inset 8. Title `title-sm`, meta `caption` |
| Chip | Height 32, pill, surface.2 with border.default. Selected = inverse (Ink 50 on Ink 950), not Lumen |
| Badge | Height 20, radius 4, `label-sm`. Variants: neutral, premium, coin, new, free, hot, ai |
| Player | Rail icons 28 in 48px hit targets, gap 20, inset 12 (mirrored in RTL). Scrims 120px top (48%) and 280px bottom (72%). Track 3px (6px while scrubbing), played Lumen 400, thumb 14. Subtitles `subtitle` role in the middle of the film, web: no box, a dark edge and soft shadow (`text-outline`), even lines; apps: a black 60% box, radius 4 |
| Locked episode | Solid ink-950 82% scrim (no blur). Sheet surface.2, radius 24, padding 24. Lock badge 64 with a Lumen lock icon. Coin price in `numeric-md` Lumen. CTAs 52 high, gap 12: Unlock (primary) / Watch ad (secondary) / Premium (ghost) |

Layout: 4px grid. Breakpoints are compact (<600), sm 600, md 840 (desktop type scale), lg 1200, xl 1600. On desktop the feed stays a centred 9:16 column at full viewport height, with the action rail beside it, not over it.

## 12. Accessibility checklist (WCAG 2.2 AA)
- Contrast: every declared pair is verified at build time (76/76).
- Targets: 44px by default. The 24px floor (SC 2.5.8, [Understanding](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html)) applies only in dense admin tables.
- A visible focus ring on every control. Autohiding chrome never hides the focused element.
- Captions and subtitles for every episode in every language. Audio-language and subtitle pickers are reachable in two taps.
- Reduced motion (§9.4), RTL mirroring, and text scaling to 200% without loss.
- Color is never the only signal (status, locked and premium states have icon plus text).
- Rendering QA: the wordmark, symbol and icon were rendered headless at 360/120/29–48px on dark, light and black backgrounds. The seam stays visible at 48px and the symbol reads as a V at 29px.

## 13. Sources
- Google Fonts METADATA (license, subsets, axes): linked inline in §6. CSS API unicode ranges: https://fonts.googleapis.com/css2?family=Inter:opsz,wght@14..32,100..900&family=Noto+Serif+Display:wdth,wght@62.5..100,100..900&display=swap
- Lucide license: https://raw.githubusercontent.com/lucide-icons/lucide/main/LICENSE · lucide-react on npm: https://registry.npmjs.org/lucide-react/latest · icon defaults: https://unpkg.com/lucide-static@1.93.0/icons/heart.svg · Flutter port: https://pub.dev/api/packages/lucide_icons_flutter
- Phosphor: https://api.github.com/repos/phosphor-icons/react/license · https://registry.npmjs.org/@phosphor-icons/react/latest · https://pub.dev/api/packages/phosphor_flutter
- WCAG 2.2: https://www.w3.org/TR/WCAG22/ · target size: https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html · relative luminance (0.04045 errata): https://www.w3.org/WAI/GL/wiki/Relative_luminance
- Android adaptive icons: https://developer.android.com/develop/ui/views/launch/icon_design_adaptive
- Apple HIG app icons: https://developer.apple.com/design/human-interface-guidelines/app-icons
- Tailwind v4 theme variables: https://tailwindcss.com/docs/theme
- Design Tokens Format Module (DTCG): https://www.designtokens.org/tr/drafts/format/
