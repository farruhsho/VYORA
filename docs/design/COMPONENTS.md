# DASTOVIA component library specification (web + Flutter)

**Status:** v0.1 draft, 2026-12-16. Owner: UX architect. Source of visual values: `packages/design-tokens/tokens.json` (built to `dist/tokens.css` `--vy-*`, `dist/theme.css` Tailwind v4, `dist/app_tokens.dart` `AppTokens`). Rules and rationale: `docs/design/BRAND.md` (section numbers cited as BRAND n).
**Used by:** `SCREENS.md` (component names below are referenced verbatim), `NAVIGATION.md`.

---

## 0. Conventions

| Topic | Rule |
|---|---|
| Names | One spec, two implementations. Web: React component `Name` (proposed location `apps/web/src/components/ui/Name.tsx`). Flutter: widget `AppName` (`apps/mobile/lib/ui/app_name.dart`). Props keep the same names (camelCase both sides); enums use the same members |
| Token reference | Write semantic paths (`surface.2`, `accent.default`, `component.button.primary.bg`). Web reads `var(--vy-surface-2)` / Tailwind `bg-surface-2`; Flutter reads `AppTokens.of(context).surface2`. Never use primitives (`color.lumen.500`) in components (tokens.json `color.$description`) |
| Standard states | `default`, `hover` (web pointer only), `focus-visible`, `pressed`, `disabled`, `loading`, `selected`, `error`. Every component lists which apply |
| Focus | 2px `border.focus` ring at 2px offset (`component.button.focus-ring.*`) on every interactive element, web and Flutter (Flutter: custom `FocusableActionDetector` decoration, keyboard/switch access on Android/iPad) |
| Hit area | ≥ `size.touch-target` 44px; `size.touch-target-floor` 24px only in dense admin tables (BRAND 12, WCAG 2.2 SC 2.5.8) |
| Text | All visible strings arrive as already-localized props (ICU MessageFormat, NFR-I18N-02). No component concatenates strings. Long locales: labels wrap, never truncate prices or actions (BRAND 3) |
| RTL | Use logical properties (`padding-inline-start`, `inset-inline-end`) on web and `EdgeInsetsDirectional` / `AlignmentDirectional` in Flutter. Mirror directional icons; never mirror media icons or progress bars (BRAND 7, NFR-I18N-03) |
| Motion | Durations/easings only from `motion.duration.*` / `motion.easing.*`; reduced motion swaps to `motion.duration-reduced.*` (BRAND 9.4). Flutter: `AppMotion.adaptive(context, ...)` |
| Numbers | Coins, prices, timers and timecodes use tabular figures (`numeric-*` types, `font-variant-numeric: tabular-nums`; Flutter `FontFeature.tabularFigures()`) |
| Test hooks | Web `data-testid="app-{component}-{purpose}"`; Flutter `Key('app-{component}-{purpose}')`. Same IDs used by Playwright and Flutter integration tests |
| Analytics | Components never emit analytics themselves; screens pass `onX` handlers that emit events (SCREENS.md section 2) |

---

## 1. Actions

### 1.1 Button
| | |
|---|---|
| Variants | `primary` (Lumen, max one per view: BRAND 5.5), `secondary`, `ghost`, `danger`, `premium` (= secondary with `crown` icon and `feature.premium` icon colour; used for "Get Premium"), `link` (text only, `text.link`) |
| Sizes | `sm` 36 (dense admin only; 44 on a phone), `md` 44 (default), `lg` 52 (locked sheet, paywall, wizard footer) → `component.button.height.*`, `padding-x.*`, `icon-size.*` |
| Props | `variant`, `size`, `label: string`, `iconStart?: IconName`, `iconEnd?: IconName`, `loading?: boolean`, `disabled?: boolean`, `fullWidth?: boolean`, `type?: 'button'\|'submit'`, `href?` (renders a link with button styling), `onPress`, `confirm?: ConfirmSpec` (opens ConfirmDialog first), `price?: PriceTagProps` (renders PriceTag inline after the label, e.g. "Unlock · 60 coins") |
| States | default, hover, focus-visible, pressed (`bg-pressed`, scale 0.98 over `instant`), disabled (`component.button.disabled.*`), loading (spinner replaces `iconStart`, label stays, width locked, `aria-busy=true`, not clickable) |
| Tokens | `component.button.{variant}.{bg,bg-hover,bg-pressed,fg,border}`, `radius`, `gap`, `focus-ring.*`, type `label-lg` |
| A11y | Native `<button>`/`<a>`; Flutter `Semantics(button: true)`. Disabled buttons that block a task get an adjacent reason text (e.g. "Come back in 12 min") referenced by `aria-describedby`. Double-submit guard: `onPress` ignored while `loading` |

### 1.2 IconButton
| | |
|---|---|
| Variants | `standard` (transparent), `tonal` (`surface.3`), `media` (over video: `media.icon`, optional 32% black backing disc for legibility), `rail` (player action rail: icon 28 + count caption below) |
| Props | `icon: IconName`, `label: string` (required accessible name, shown as tooltip on web after `motion.delay.tooltip`), `selected?: boolean` (filled icon per BRAND 7), `count?: number` (rail only; compact format "12.4K", locale-aware), `badge?: 'dot'\|number`, `size: 'sm'\|'md'\|'lg'` (20/24/28 icon), `onPress`, `disabled?`, `loading?` |
| States | default, hover, focus-visible, pressed, selected (`aria-pressed=true` for toggles), disabled, loading |
| Tokens | `size.icon-*`, `component.player.icon-size` 28 and `hit-target` 48 (rail), `feature.like` (selected heart), `overlay.hover/pressed` |
| A11y | Hit area ≥ 44 (48 on player). Toggle label stays constant ("Like"), state via `aria-pressed`; count read as "Like, 12,400 likes" |

---

## 2. Inputs and forms

### 2.1 Input
| | |
|---|---|
| Variants | `text`, `email`, `password` (show/hide toggle IconButton `eye`/`eye-off`), `search` (see SearchBar), `number`, `textarea` (auto-grow, max rows), `code` (6-digit TOTP: one field with `autocomplete="one-time-code"`, not 6 boxes), `masked-secret` (API key entry: write-only, never echoes back, see 2.7) |
| Props | `name`, `value`, `onChange`, `placeholder?`, `type`, `autoComplete?` (always set for auth fields: `email`, `current-password`, `new-password`), `inputMode?`, `maxLength?`, `prefix?`/`suffix?` (icon or text, e.g. "coins", "USD"), `readOnly?`, `disabled?`, `dir?: 'auto'` for user content |
| States | default, hover, focus (2px `component.input.color.border-focus`), filled, disabled (`bg-disabled`), read-only, error (`border-error` + icon + message, never colour alone), loading (suffix spinner) |
| Tokens | `component.input.height` 48, `padding-x` 16, `radius`, `border-width`/`border-width-focus`, `component.input.color.*`, type `body-md` |
| A11y | Always wrapped in FormField (visible label, not placeholder-only). Paste and password managers allowed on every field (WCAG 2.2 SC 3.3.8, NFR-A11Y-07). Password field never blocks paste |

### 2.2 FormField (validation wrapper)
| | |
|---|---|
| Props | `label: string`, `required?: boolean` (shows "Required" text, not only `*`), `helper?: string`, `error?: string`, `counter?: {current, max}`, `children` (Input/Select/Switch/…), `validate?: (v) => string \| null`, `validateOn: 'blur'\|'change'\|'submit'` (default blur; re-validate on change once an error is shown), `serverError?: string` |
| Behaviour | Client validation mirrors the shared zod schema from `packages/contracts` (same messages keyed by error code). Server errors map by field path (`422 {errors:[{path,code}]}`) to the matching FormField; unmapped server errors go to a form-level Banner. On submit with errors: focus the first invalid field and announce "2 fields need attention" (live region) |
| States | idle, validating (async, e.g. username availability), valid (no green tick by default; only for passwords meeting rules), error, disabled |
| Tokens | `component.input.color.label/helper/error`, type `title-sm` label, `body-sm` helper/error, gap `spacing.2` |
| A11y | `aria-describedby` = helper + error IDs; `aria-invalid`; error text starts with the field name ("Email: enter an address like name@example.com"). Prefill known data (WCAG 2.2 SC 3.3.7 Redundant Entry) |

### 2.3 Select
| | |
|---|---|
| Variants | `native` (mobile web, Flutter → bottom sheet list), `listbox` (desktop, searchable when > 10 options), `multi` (chips inside field, admin filters), `segmented` (2-4 options inline: use Tabs `segmented` instead) |
| Props | `options: {value, label, description?, icon?, disabled?}[]`, `value`, `onChange`, `placeholder`, `searchable?`, `clearable?`, `groupBy?`, `loading?`, `emptyText?`, `renderOption?` |
| States | closed, open (`surface.2` menu, `shadow.e3`, `z.dropdown`), option hover/active/selected (check icon), disabled, error, loading |
| A11y | ARIA combobox/listbox pattern; type-ahead; Escape closes and returns focus |

### 2.4 Switch, Checkbox, Radio
| | |
|---|---|
| Props | `checked`, `onChange`, `label`, `description?`, `disabled?`, `indeterminate?` (checkbox) |
| Rules | Switch = immediate setting (autoplay, data saver, auto-unlock). Checkbox = consent and multi-select; **consent checkboxes are never pre-ticked** (J-04 step 3, BR-410). Radio = single choice in forms (plan choice uses PlanCard radio group) |
| Tokens | track off `surface.raised`, on `accent.default`, thumb `text.primary` / `text.on-accent`; checkbox border `border.input` |

### 2.5 SearchBar
| | |
|---|---|
| Variants | `header` (pill in Discover/desktop top bar, opens search page), `page` (V06, autofocus), `admin` (command palette trigger with `Ctrl K` hint), `inline-filter` (table filter) |
| Props | `value`, `onChange` (debounced 250 ms), `onSubmit`, `placeholder`, `suggestions?: {type:'recent'\|'trending'\|'series'\|'genre', label, href}[]`, `onClearRecent?`, `loading?`, `voice?: false` (not in v1) |
| States | idle, focused (suggestions panel), typing (spinner after 300 ms), has-value (clear button), no-suggestions |
| A11y | `role=search` landmark, combobox with listbox suggestions, result count announced politely ("24 results") |

### 2.6 LanguagePicker
| | |
|---|---|
| Variants | `ui` (app UI language, 16 locales, V23), `content-order` (ordered list of content languages, drag handle + "Move up/Move down" buttons as single-pointer alternative to dragging, WCAG 2.2 SC 2.5.7), `track` (player sheet: Audio / Subtitles sections), `admin-multi` (Studio/Admin target languages with status) |
| Props | `mode`, `options: {code, endonym, exonym?, badges?: ('ai-voice'\|'auto-translated'\|'ai-assisted'\|'original')[] , available: boolean}[]`, `value \| values`, `onChange`, `showExonym?` (shows "Deutsch · German" when UI language differs) |
| Rules | Languages are labelled by **endonym** ("Deutsch", "العربية", "Oʻzbekcha", "Қазақша"), never flags (BRAND 2). Track mode lists only PUBLISHED tracks (BR-1101) and shows BR-1107 labels as Badges (`ai`). Each row sets `lang` attribute for correct font and pronunciation |
| States | selected (check + `text.primary`), unavailable (hidden in track mode; disabled with reason in admin mode), switching (row spinner while the player swaps the track, ≤ 1 s NFR-PERF-12) |

### 2.7 MaskedKey (admin)
Write-only secret display: shows `•••• •••• 7Q2F` (last 4 only, `mono-md`), "Rotate", "Revoke", "Copy last 4" (never the secret). Entry uses Input `masked-secret`: value is sent once and cleared from memory on submit; no reveal toggle after save (AIE-010, ADM-007).

---

## 3. Navigation and structure

### 3.1 Tabs
| | |
|---|---|
| Variants | `underline` (page sections: My List, series details), `segmented` (2-4 equal options: feed Following/For You/Trending over video uses `media` styling), `pill` (Discover sub-nav), `vertical` (admin settings) |
| Props | `items: {id, label, badge?, disabled?, href?}[]`, `value`, `onChange`, `scrollable?` (auto when overflow), `variant` |
| States | default, hover, focus-visible, selected (`text.primary` + 2px indicator `accent.default` for underline; inverse chip for pill), disabled |
| Tokens | type `label-md`; indicator moves over `motion.duration.base`/`standard` |
| A11y | ARIA tabs when content swaps in place; links (`aria-current`) when tabs change the URL (My List). Arrow-key navigation; RTL order reversed |

### 3.2 AppShell, BottomTabBar, NavRail, TopAppBar
- **BottomTabBar**: 5 items (NAVIGATION 3), height `size.tabbar-height` + safe area, `surface.1` with top `border.subtle`; active = filled icon + `text.primary` label; inactive `text.tertiary`; badge dot `accent.default`. Hidden on series-mode player and Series details.
- **NavRail**: collapsed 72 (`size.sidebar-collapsed`) icon + 12px caption label; expanded 264 (`size.sidebar-width`) icon + `label-lg`; footer slot (Premium card, Help, language). Studio and Admin use the expanded grouped variant with section headers (`label-sm`, `text.tertiary`).
- **TopAppBar**: height 56; variants `default` (title `title-lg`), `large` (collapsing to default on scroll; Discover), `transparent-media` (feed, over `overlay.media-top`), `admin` (breadcrumbs + environment banner above). Slots: leading (back/menu), title, actions (≤ 3 IconButtons + CoinBalance + Avatar).
- **Breadcrumbs** (Studio/Admin): truncates middle items into a menu, keeps first and last.

### 3.3 Pagination
| | |
|---|---|
| Variants | `cursor` (viewer lists, ledger: "Load more" button + infinite scroll with sentinel; button stays for keyboard users), `pages` (admin tables: First/Prev/1 2 3/Next/Last + page size 25/50/100 + "Showing 51-100 of 12,480") |
| Props | `mode`, `cursor?`, `hasMore`, `onLoadMore`, `page?`, `pageSize?`, `total?` (may be `≈` for estimated counts), `onPageChange`, `loading?` |
| A11y | `nav aria-label="Pagination"`; new items announced ("20 more transactions loaded"); focus stays on the trigger |

### 3.4 Stepper / Wizard
| | |
|---|---|
| Variants | `wizard` (S02 New series: numbered steps, Back/Next footer), `pipeline` (Studio episode stepper: stage chips with status + gate chip), `progress` (horizontal dots, onboarding) |
| Props | `steps: {id, label, status: 'pending'\|'current'\|'running'\|'succeeded'\|'failed'\|'stale'\|'skipped', gate?: {code:'G1'..'G8', state:'none'\|'pending'\|'approved'\|'changes_requested'}, href?, optional?}[]`, `current`, `onStepSelect?` (only completed/visited steps are clickable in wizard), `orientation` |
| States | each step: pending (outline), current (Lumen ring), running (spinner), succeeded (check, `status.success.fg`), failed (alert, `status.danger.fg`), stale (`status.warning.fg` + "Stale"), skipped (dash). Icon + text always (never colour only) |
| Wizard rules | Draft autosaved per step; leaving shows "Your draft is saved"; Next disabled until the step validates (reason shown); last step = summary + cost estimate + primary action |

### 3.5 KanbanColumn (Studio overview, Admin moderation/publishing)
| | |
|---|---|
| Props | `title`, `count`, `items: CardProps[]`, `wipLimit?`, `onDrop?(itemId, toColumn)`, `allowedTargets?`, `collapsed?`, `emptyText` |
| Rules | Drag-and-drop is optional sugar: every card has a "Move to…" menu (WCAG 2.2 SC 2.5.7 Dragging Movements). A move that crosses an approval gate opens the gate dialog; it never silently approves |
| States | default, drag-over (dashed `border.focus`), over-limit (`status.warning.subtle` header), collapsed, loading (skeleton cards) |

### 3.6 Timeline (Studio)
| | |
|---|---|
| Variants | `edit` (S19: multi-track video V1..Vn, dialogue A1, music A2, SFX A3, subtitles S1, markers), `review` (S21/S16: read-only with issue markers), `mini` (scene strip in S09) |
| Props | `tracks: {id, kind:'video'\|'audio'\|'subtitle'\|'marker', label, locked?, muted?, clips: {id, start, end, srcIn, label, status?, thumbnail?, waveform?}[]}[]`, `duration`, `playhead`, `zoom` (px per second), `selection`, `snap: boolean`, `onClipChange(op)` (trim/move/split/delete/ripple), `onPlayheadChange`, `markers: {t, severity, label}[]`, `readOnly?` |
| Interactions | Drag to move/trim **plus** keyboard and numeric alternatives: select clip, `[`/`]` trim to playhead, Alt+←/→ nudge 1 frame, Shift+←/→ 1 s, "Set in/out" fields in the inspector (SC 2.5.7). Single-character shortcuts only when the timeline has focus and can be turned off (WCAG 2.2 SC 2.1.4) |
| Tokens | track bg `surface.1`, clip `surface.3` / selected `border.focus` 2px, playhead `accent.default`, issue markers status colours + icon, timecodes `mono-md` |
| States | loading (waveform skeleton), stale clip (warning hatch + "Stale" label), failed clip (danger outline + retry), locked track, empty track ("Drop a scene here or use Add") |

---

## 4. Display

### 4.1 Card family

**Card (base)**: `surface.1`, 1px `border.subtle`, radius `component.card.radius` 12, padding 16, hover `surface.2` (web). Props: `as?: 'article'\|'link'\|'button'`, `href?`, `media?`, `title`, `meta?`, `actions?`, `selected?`, `disabled?`.

**SeriesPoster**
| | |
|---|---|
| Variants | `rail` (width `component.poster.width-mobile` 112 / `width-desktop` 176), `grid` (fluid, 2:3), `ranked` (Trending: large rank numeral in `display-md` beside poster), `hero` (16:9 landscape, landing and Home top), `compact-row` (search result: 56×84 poster + text) |
| Props | `series: {id, slug, title, posterUrl, dominantColor, genres[], episodeCount, rating, isAiGenerated, languages: {audio[], subs[]}}`, `badges?: BadgeVariant[]` (max 2 on the poster: new, hot, free, premium, ai), `progress?: number` (0-1, continue-state bar), `rank?`, `onPress`, `showMeta?` |
| Layout | Badges inset 8 top-start (BRAND 8 safe zone); title `title-sm` 2 lines max with ellipsis (titles may truncate, prices never); meta `caption` `text.secondary` ("62 episodes · Romance") |
| States | loading (dominant-colour solid, then image fade `motion.duration.fade`), image-error (`surface.2` + series title in `title-sm` centred), pressed, focus-visible (ring around poster), unavailable (geo/rating: not rendered at all, SER-005) |
| A11y | Whole card one link; accessible name "Title, 62 episodes, Romance, New". Alt text = title + premise (BRAND 8) only on hero |

**EpisodeTile**
| | |
|---|---|
| Variants | `grid` (V09: 9:16 thumbnail or number tile), `list` (row: thumbnail 56×100, "Ep 12", title, duration, state), `number` (compact numbered square 56×56 for long series, 6 per row on phones) |
| Props | `episode: {id, number, title?, durationS, thumbnailUrl?}`, `access: 'free'\|'unlocked'\|'premium'\|'locked'\|'early'` (from resolver/episode list, never computed client-side), `price?: number` (locked), `earlyUntil?: string`, `progress?: number`, `isCurrent?`, `watched?`, `onPress` |
| State marks | free: Badge `free` ("Free"); unlocked: `lock-open` icon `text.secondary`; premium: Badge `premium` (crown); locked: `lock` icon + PriceTag compact ("60"); early: Badge `premium` + "From 20 Dec" ; current: 2px `accent.default` border + "Playing"; watched: check + dimmed `opacity.muted` |
| A11y | Name "Episode 12, locked, 60 coins" / "Episode 3, free, watched" |

**ContinueWatchingCard**
| | |
|---|---|
| Props | `series`, `episode: {number, positionS, durationS}`, `nextEpisode?: {number, access}`, `updatedAt`, `onResume`, `onRemove` |
| Layout | 16:9 or 9:16 frame grab (rail width 148 compact / 220 desktop), progress bar 3px (`media.played` on `media.track`), label "Ep 4 · 1:12 left" or "Next: Ep 5"; overflow menu: "Remove from Continue watching", "Go to series" |
| States | resume, next-episode-locked (shows lock + price chip; tap opens player with unlock sheet), finished-series (not shown) |

### 4.2 Badge
Height 20, radius 4, `label-sm` (11/12px, uppercase allowed only for Latin/Cyrillic, never via CSS transform for Turkish: BRAND 6.2). Variants and tokens: `neutral`, `premium`, `coin`, `new`, `free`, `hot`, `ai` → `component.badge.{variant}.{bg,fg}`. Props: `variant`, `label`, `icon?`. Always text (icon optional). `ai` variant text options per BR-1107/BR-1336: "AI-generated", "AI voice", "Auto-translated", "AI-assisted translation".

### 4.3 Chip
Height 32, pill, `component.chip.*`. Variants: `filter` (toggle; selected = inverse `selected-bg/fg`, not Lumen), `input` (removable, with `x` IconButton label "Remove Romance"), `suggestion` (search), `status` (read-only, admin). Props: `label`, `selected?`, `icon?`, `count?`, `onPress`, `onRemove?`. A11y: filter chips are toggle buttons with `aria-pressed`.

### 4.4 Avatar
Sizes `size.avatar-sm/md/lg/xl` (24/32/48/72). Props: `src?`, `name` (initials fallback on `surface.raised`; initials from first grapheme of up to 2 words, script-aware), `presetId?` (P0 preset avatars, PROF-001), `badge?: 'premium'\|'staff'`, `onPress?`. Decorative when next to the name (empty alt).

### 4.5 CoinBalance
| | |
|---|---|
| Variants | `chip` (top bars: custom coin icon + number, `feature.coin` on `accent.subtle`, height 32), `header` (Wallet/Rewards: `numeric-lg` + "coins" + split line "Purchased 420 · Bonus 80 (40 expire 20 Dec)"), `inline` (locked sheet: "You have 40 coins") |
| Props | `balance: number \| null` (null = loading; value always from server, WAL-003), `bonusExpiring?: {amount, at}`, `debt?: number` (shows "Coin debt 30" + info link, BR-710), `frozen?: boolean` (BR-358: "Wallet under review"), `animateFrom?: number` (count up/down over `motion.duration.base` after unlock/reward), `onPress?` (→ /wallet) |
| States | loading (skeleton number width 3ch), value, updating (count animation; respects reduced motion: instant), stale/offline (value + `text.tertiary` "Updated 5 min ago"), error (dash + retry), frozen, guest (not rendered) |
| A11y | Live region polite on change: "Balance 140 coins". Tabular figures |

### 4.6 PriceTag
| | |
|---|---|
| Variants | `coins` ("60 coins", coin icon, `feature.coin`), `coins-compact` ("60" + icon, EpisodeTile), `money` (store-localized string as given, e.g. "4,99 €"; never formatted client-side: BR-411), `money-period` ("$4.99/month"), `strikethrough-compare` (only for real, configured offers: first-purchase pack BR-405; never fake anchors), `free` ("Free", `status.success.fg`) |
| Props | `kind`, `amount?: number`, `display?: string` (store string), `period?: 'week'\|'month'\|'year'`, `euEquivalent?: string` ("≈ €0.59", BR-412; hidden if absent, never guessed), `size: 'sm'\|'md'\|'lg'` (`numeric-md` at lg) |
| A11y | Read as words: "60 coins", "4 euros 99 per month"; `euEquivalent` read as "approximately …" |

### 4.7 StatCard (Admin, Studio, Wallet summary)
Props: `label`, `value` (formatted, tabular), `unit?`, `delta?: {value, direction:'up'\|'down'\|'flat', goodWhen:'up'\|'down', period: 'vs previous 7 days'}`, `sparkline?: number[]`, `href?` (drill-down: every number links to its source list, BI-006), `status?: 'ok'\|'warning'\|'critical'` (icon + text), `loading?`, `testData?: boolean` (warning stripe "Includes test data"). Delta colour is semantic by `goodWhen` (cost up = warning), always with arrow icon and signed text.

### 4.8 Chart (wrapper)
| | |
|---|---|
| Variants | `line` (time series), `bar` (stacked for revenue by source), `area` (cumulative spend vs budget with budget line), `funnel` (unlock conversion), `dropoff` (per-episode retention curve, 10% buckets: BI-003), `donut` (language share; max 6 slices + Other) |
| Props | `data`, `series: {key, label, unit, format}[]`, `x: {key, type:'time'\|'category'}`, `period`, `compareTo?`, `annotations?: {t, label}[]` (deploys, price changes), `loading?`, `empty?`, `error?`, `testData?`, `onPointSelect?` (drill-down), `ariaSummary: string` |
| Rules | Library choice belongs to the web lead; this spec fixes behaviour. Palette: categorical series use a validated categorical palette derived for dark and light themes (to be generated with the dataviz method and added to tokens as `chart.*`; not in tokens.json yet: **gap**). Status colours only for status meaning. No 3D, no dual y-axes unless units differ and both axes are labelled |
| A11y | Every chart has a "View as table" toggle rendering the same data in DataTable, plus `ariaSummary` ("Revenue rose 12% to $4,210 over 7 days"). Keyboard: arrow keys move between points with tooltip |
| States | loading (axes + skeleton bars), empty ("No data for this period" + change-period link), error (retry), partial (last bucket incomplete: hatched + "Today so far") |

### 4.9 DataTable (Admin, Studio lists)
| | |
|---|---|
| Props | `columns: {id, header, cell, sortable?, align?, width?, sticky?, format?: 'money'\|'coins'\|'date'\|'id'\|'status'}[]`, `rows`, `rowKey`, `selection?: 'none'\|'single'\|'multi'`, `bulkActions?: {id, label, danger?, requiresReason?, fourEyes?}[]`, `rowActions?`, `filters?: FilterSpec[]` (renders FilterBar), `savedViews?`, `sort`, `pagination` (Pagination `pages`), `density: 'comfortable'\|'compact'` (row 52 / 36), `onRowOpen` (detail drawer), `exportCsv?: () => Promise<JobRef>` (async export, BR-805), `loading`, `error`, `emptyState` |
| Behaviour | Sticky header and first column; column chooser; URL-encoded filters/sort; bulk bar appears on selection with "3 selected · Select all 12,480 matching"; bulk action shows preview count before execute (ADM-002); IDs in `mono-md` with copy button; money right-aligned tabular |
| States | loading (5 skeleton rows after 300 ms), empty (EmptyState with clear-filters action), no-permission column (masked "Restricted"), error row (inline banner), stale (refresh chip "New rows available") |
| A11y | Real `<table>` with `scope`, sortable headers are buttons with `aria-sort`, row selection checkboxes labelled by row name; compact density keeps ≥ 24px targets (SC 2.5.8) |

### 4.10 JobStatus pill
Variants map to AI job / render / pipeline states (AIE-006, BR-1006, BR-1225/1226): `queued` (neutral, `clock`), `waiting_budget` (warning, `wallet`: "Needs budget approval"), `running` (info, spinner + % if known), `succeeded` (success, check), `failed` (danger, alert: "Failed: content rejected"), `failed_needs_review` (danger, `circle-help`), `unknown_needs_reconcile` (warning, `refresh-cw`), `cancelled` (neutral, x), `stale` (warning). Props: `state`, `label?` (override text), `progress?`, `attempt?: {n, max}` ("Attempt 2 of 2"), `onPress?` (opens job drawer). Height 24, `label-md`, icon + text always.

### 4.11 GateChip and BudgetMeter (Studio)
- **GateChip**: `G1`…`G8` + state text ("Script approval · Pending"); `approved` success, `pending` info, `changes_requested` warning, `blocked` danger with tooltip reason (`409 GATE_NOT_PASSED`).
- **BudgetMeter**: horizontal bar: spent (solid), reserved (hatched), remaining; thresholds at 50/80/100% (BR-1205) with labels; text "USD 182.40 of 400.00 · 12.60 reserved". States: `not_set` (danger: "Budget not set, paid generation blocked", BR-1201), `ok`, `warning` (≥ 80%), `exhausted` (100%).

### 4.12 Skeleton
Shapes: `text` (lines), `poster`, `cover` (9:16), `row`, `stat`, `chart`. Appears only after `motion.delay.skeleton` 300 ms, pulse 1.4 s (BRAND 9.2), static under reduced motion. `surface.2` on `surface.1`. `aria-busy="true"` on the container, one polite "Loading" announcement, not per skeleton.

### 4.13 EmptyState
Props: `icon` (Lucide, 32), `title` (`title-md`), `body` (one helpful next step: BRAND 3), `action?: ButtonProps` (one primary or secondary), `secondaryAction?`, `illustration?: false` (no illustrations in v1). Variants: `first-use`, `no-results` (shows query + suggestions), `cleared` ("History cleared"), `permission` (lock icon, "You don't have access to Refunds. Ask an owner."), `offline` (`wifi-off`, "You're offline. Downloaded… / Try again"), `error` (`triangle-alert`, cause + fix + Retry + Help link + error reference ID in `mono-md`).

### 4.14 Banner (inline, persistent)
Variants: `info`, `success`, `warning`, `danger`, `premium`. Props: `title?`, `body`, `action?`, `dismissible?`, `icon`. Used for: offline, grace/on-hold premium ("Payment failed. Update your payment method to keep Premium." + store link, J-13), legal minor update notice, test-data, environment, wallet frozen. `role="status"` (or `alert` for danger that blocks a task).

### 4.15 Toast
Variants `neutral`, `success`, `error`, `reward` (coin icon, "+10 coins", rise 8px + fade per BRAND 9.3). Props: `message`, `action?: {label, onPress}` (e.g. "Undo" for remove-from-history), `duration` (4 s default, 8 s with action; never auto-dismiss errors that need action → use Banner/Dialog instead). Position: bottom above tab bar (compact), bottom-start (desktop, mirrored in RTL); `z.toast`. Max 1 visible, queue others. A11y: `role=status` polite; does not steal focus; pause timer on hover/focus (WCAG 2.2 SC 2.2.1).

### 4.16 Tooltip
Web only (hover/focus), delay `motion.delay.tooltip` 500 ms, `surface.inverse`/`text.inverse`, dismissible with Escape and hoverable (WCAG 2.2 SC 1.4.13). Never holds essential information on touch devices.

---

## 5. Overlays

### 5.1 Modal / Dialog
| | |
|---|---|
| Variants | `dialog` (centred, max 560, `radius.dialog` 16, `surface.2`, `shadow.e4`), `confirm` (title + body + Cancel / Confirm; destructive uses `danger`), `reason` (Admin: requires `reason_code` Select + `reason_text` ≥ 10 chars before Confirm enables, BR-852), `type-to-confirm` (type the entity name), `fullscreen` (compact breakpoints for long forms), `reauth` (G-REAUTH password/OAuth prompt) |
| Props | `open`, `onClose`, `title`, `description?`, `children`, `primaryAction`, `secondaryAction?`, `dismissible?` (false for blocking legal acceptance), `size: 'sm'\|'md'\|'lg'`, `initialFocus?` |
| Behaviour | Scrim `overlay.scrim`, enter `moderate/enter`, exit `base/exit`; focus trapped; Escape/back closes if dismissible; focus returns to the trigger; body scroll locked; URL-backed when it is a route (intercepted routes, NAVIGATION 5.2) |

### 5.2 Sheet (bottom sheet / side drawer)
| | |
|---|---|
| Variants | `bottom` (compact: top corners `radius.sheet` 24, drag handle, snap points `auto`/`half`/`full`), `side` (md+: 400-480 wide drawer from inline-end), `media` (over video: always dark theme, used by player sheets: episodes, language, speed, share, report) |
| Props | `open`, `onClose`, `title`, `snapPoints?`, `children`, `footer?`, `dismissOnScrim` (default true), `pauseVideo?: boolean` (player sheets keep the video playing by default; the report sheet and LockedEpisodeSheet set `true`) |
| A11y | Dialog semantics; a visible Close button in addition to drag-down (SC 2.5.7); Android back / `?sheet` pop closes |

### 5.3 LockedEpisodeSheet
Renders resolver output for one episode. Never decides access itself (BR-200). Spec values: `component.locked-episode.*` (BRAND 11).

| | |
|---|---|
| Props | `episode: {id, number, seriesTitle}`, `resolver: { status: 'LOCKED'\|'LOCKED_PREMIUM', requiresAccount: boolean, offers: ({type:'COINS', price, euEquivalent?} \| {type:'REWARDED_AD', adsRequired: K, adsDone: n, windowEndsAt?} \| {type:'PREMIUM'})[], earlyUntil?: string, reason?: 'NOT_PUBLISHED'\|'GEO_BLOCKED'\|'RATING_RESTRICTED'\|'ACCOUNT_RESTRICTED' }`, `balance: number\|null`, `adEligibility?: {eligible, retryAfterS?, reason?: 'AD_CAP_HOURLY'\|'AD_CAP_DAILY'\|'AD_COOLDOWN'\|'EARN_CAP_REACHED'\|'NO_FILL'}`, `autoUnlockEnabled?`, `onUnlockCoins(expectedPrice)`, `onGetCoins(shortfall)`, `onWatchAd()`, `onGetPremium()`, `onSignUp()`, `onDismiss()`, `onToggleAutoUnlock?` |
| Layout | Background: the episode cover under solid `overlay.locked` (82%, no blur). Panel `surface.2`, radius 24, padding 24. Lock badge 64 (`surface.raised`) with Lumen lock 28. Title `title-lg` "Episode 12 is locked". Then CTAs, 52 high, gap 12, in this order: **primary** per BR-204 ("Unlock for 60 coins" if balance ≥ price, else "Get coins"), **secondary** "Watch one ad to unlock" with "14 of 15 left today" below it, or the "+N" variant, **premium** "Get Premium: every episode, no ads". Under the CTAs: CoinBalance `inline` ("You have 40 coins. This episode needs 60."), EU equivalent if provided, and a quiet link "Not now" |
| Variants by resolver | `guest` (requiresAccount: primary "Create a free account", secondary "Sign in", premium info text; coin price shown as information, BR-203); `coins+ad+premium`; `premium-only` (LOCKED_PREMIUM: only the Premium CTA, with "This series is for Premium members" for PREMIUM_ONLY series (BR-111), or "Premium early access. Unlock with coins or ads from 20 Dec." during an early-release window (BR-110)); `unavailable` (reason codes: "Not available in your region" BR-262, rating, account restricted) with no purchase CTAs |
| States | loading offers (skeleton CTAs, buttons disabled), unlocking (primary `loading`, others disabled, idempotency key reused on retry: J-07 F4), success (shackle opens `slow/cinematic`, overlay fades, balance counts down, playback starts; reduced motion: crossfade), insufficient (402 → primary becomes "Get coins", opens coin store with shortfall), price-changed (409 → inline Banner "The price changed to 70 coins." + updated CTA, no debit), already-entitled (200 ALREADY_ENTITLED → just play), ad-in-progress ("We are confirming your ad", spinner), ad-unavailable (secondary disabled with reason text "Come back in 12 min"), offline (CTAs disabled, "You're offline"), error (Retry + Help) |
| A11y | Opens as dialog with focus on the title; the price is inside each CTA's accessible name; "Not now" is always reachable; no countdowns or urgency (BRAND 2) |

### 5.4 Merge prompt (post-auth)
Dialog `dismissible=false` until a choice: title "Keep your progress from this device?", summary from `GET /me/guest-merge/preview` ("12 episodes of progress · 3 favorites · 5 likes"), primary "Keep my progress" (default focus, J-04 step 6), secondary "Start fresh". Result toast "Merged 12 episodes of progress". Conflict (BR-753) → info toast "This device's progress was already saved to another account".

---

## 6. Player

### 6.1 VerticalVideoPlayer
| | |
|---|---|
| Purpose | 9:16 HLS playback surface for feed items and series mode. One instance plays at a time; ≤ 3 instances alive ([-1, +1] window) (FEED-002, NFR-PERF-10) |
| Props | `item: {episodeId, seriesId, posterUrl, coverDominantColor}`, `playback: {manifestUrl, tokenExpiresAt} \| null` (null = locked/not yet authorized; the component never fetches a URL without a token, PLAY-001), `active: boolean` (≥ 50% visible: FEED-002), `muted`, `startAtS?`, `audioTrack?`, `subtitleTrack?`, `rate?` (P2), `qualityCap?` (from tier, PLAY-008), `dataSaver?`, `onProgress(positionS, durationS)` (every 10 s + on pause/background/swipe/close: BR-761), `onEnded`, `onError(code: 'NETWORK'\|'TOKEN'\|'DECODE'\|'NOT_FOUND')`, `onTokenRefreshNeeded`, `children` (overlay slots) |
| Layout | Compact: full-bleed, `bg.canvas` behind letterboxing. md+: centred column, height = viewport − 32px, width = height × 9/16, radius `radius.lg` 16; ActionRail outside the frame at inline-end (BRAND 11) |
| States | `poster` (instant cover from dominant colour then thumbnail, FEED-005), `buffering` (spinner after 500 ms; no spinner for short stalls), `playing`, `paused` (centre play icon 64 in a 48% black disc), `ended` (next-episode card), `locked` (cover under `overlay.locked` + LockedEpisodeSheet), `error` (EmptyState `error` inside the frame with Retry; token errors auto-refresh once silently: J-02 F1), `offline`, `stream-limit` (BR-1421: "You're watching on 2 other devices" + "Stop other streams"), `geo-blocked` |
| Gestures and keys | Tap = toggle chrome (not pause) on compact; double-tap = like (with the same visible like button); tap centre play/pause button. Long-press = 2× speed while held (P2, only when `rate` enabled). Web keys when the player has focus: Space/K play-pause, M mute, C captions, ←/→ seek 5 s, ↑/↓ previous/next item, L like; all can be disabled in Settings > Playback (WCAG 2.2 SC 2.1.4) |
| Accessibility | Every gesture has a visible button (SC 2.5.1). Chrome autohides after `motion.delay.controls-autohide` 3 s, never while paused or a control has focus (SC 2.4.11). Muted autoplay on web (Chrome: "Muted autoplay is always allowed"; sound needs prior user interaction: [Chrome autoplay](https://developer.chrome.com/blog/autoplay)), with a visible "Tap for sound" pill on first item |

### 6.2 Player overlay controls (slots of VerticalVideoPlayer)
| Control | Component | Spec | Action (capability, SCREENS 1) |
|---|---|---|---|
| Top bar | TopAppBar `transparent-media` | back (series mode) or feed tabs; search; overflow `ellipsis-vertical` | navigation |
| Like | IconButton `rail` `heart` | filled `feature.like` when selected; count; double-tap equivalent; scale 1→1.15→1 (240 ms cinematic), light haptic | C-LIKE (idempotent toggle, optimistic, SOC-001) |
| Favorite | IconButton `rail` `bookmark` | "Save" label; adds series to My List | C-FAV |
| Share | IconButton `rail` `share-2` | native share sheet (Web Share API where available, else copy link sheet); link = canonical episode URL + `ref` | event only (`share_initiated`, `share_completed`) |
| Follow | Button `secondary` sm in caption block "+ Follow" → "Following" | account only; guest → auth sheet `reason=follow`; first follow triggers push-permission explanation then OS prompt (NOTIF-002) | C-FOLLOW |
| Episodes | IconButton `rail` `list-video` | opens EpisodesSheet (`?sheet=episodes`) | C-EPISODES |
| Report | overflow item `flag` "Report" | opens report sheet; pauses video | C-REPORT |
| Not interested / Hide series | overflow items | feed only (FEED-009) | C-FEED-FEEDBACK |
| Why this video | overflow item | sheet with top 2 signals (BR-911) | C-WHY |
| Subtitles | IconButton `media` `captions` (bottom controls) | opens language sheet on Subtitles tab; long-press toggles last track on/off | C-PREFS (persist), track switch local |
| Audio language | IconButton `media` `languages` | opens LanguagePicker `track` (Audio first); 2 taps from playing video (BRAND 12) | C-PREFS |
| Speed (P2) | overflow item `gauge` | 0.75 / 1 / 1.25 / 1.5 / 2 | local + C-PREFS |
| Sound | IconButton `media` `volume-2`/`volume-x` | global mute state across items | local |
| Progress / scrub | Slider (track 3px, 6px active, thumb 14, `media.played/buffered/track`) | thumbnail preview on scrub (P1); keyboard ±5 s; scrub is a drag with tap-to-seek alternative (SC 2.5.7) | C-PROGRESS on release |
| Next episode | Button `secondary` "Next episode" with chevron (inline-end) | always visible near caption; on `ended`: 3 s countdown card with Cancel (PLAY-004; no countdown under reduced motion); if next is locked → LockedEpisodeSheet for next | C-ACCESS(next) |
| Caption block | text on `overlay.media-bottom` scrim | series title `title-md` (link to Series details), "Ep 3 · Free" meta, premise 2 lines expandable, Badge `ai` "AI-generated" when flagged (BR-1336) | navigation |

### 6.3 EpisodesSheet
Sheet `media`: header (series title, "62 episodes", Badge `ai` if applicable), range Tabs for long series ("1-30", "31-60"), grid of EpisodeTile `number` (compact) / `list` (md+). Tapping a locked tile shows LockedEpisodeSheet for that episode in place. Current episode scrolled into view.

---

## 7. Viewer-specific composites

| Component | Purpose | Key props / rules |
|---|---|---|
| Rail | Horizontal list of SeriesPoster / ContinueWatchingCard | `title`, `seeAllHref?`, `items`, `variant`; scroll buttons on md+ (keyboard reachable); snap; lazy images; `aria-roledescription="carousel"` not used (it's a list) |
| CheckInStrip | 7-day daily bonus (RWD-001, BR-451) | `days: {index, amount, state:'claimed'\|'today'\|'locked'\|'missed'}[]`, `claimOpensAt?` (BR-454), `onClaim`; today's cell is the only Lumen element; "missed" = neutral text, no shaming |
| TaskRow | One task (BR-461) | `title`, `progress: {current, target}`, `reward`, `state: 'in_progress'\|'claimable'\|'claimed'\|'expired'`, `resetsAt`, `onClaim`, `onGo` (deep link to where the task happens) |
| AdRewardButton | Voluntary rewarded-ad CTA (BR-500) | `purpose: 'coins'\|'unlock'`, `reward` ("+10 coins" / "Opens Episode 12 for 72 hours"), `eligibility` (disabled reason: "Come back in 12 min", "Daily limit reached. Back tomorrow"), `onPress`; never auto-starts |
| CoinPackCard | Store product (BR-405) | `coins`, `priceDisplay` (store string), `bonusLabel?` (only real offers), `firstPurchase?`, `highlight?: 'covers-shortfall'` (J-07 F1), `onBuy`, `loading` |
| PlanCard | Premium plan (PREM-001/006) | `period`, `priceDisplay`, `perWeekEquivalent?` (store-derived only), `trial?: {days, then}`, `benefits[]`, `selected`, `badge?` ("Best value" only if computed from real prices); renewal terms text always visible under price (Apple 3.1.2(c), PRD S1) |
| LedgerRow | Wallet transaction (WAL-002) | `type` → icon + localized label, `amount` (signed, `+` in `status.success.fg`, `−` in `text.primary`), `balanceAfter`, `createdAt`, `source` description, `expiresAt?` (bonus lots), `reference` (mono, copyable) |
| NotificationRow | Inbox item | `category` icon, `title`, `body`, `createdAt` (relative), `unread` (dot + bold title), `path` |
| ConsentCheckbox | Legal/marketing consent | Checkbox never pre-ticked; label contains links (Terms, Privacy) that open in a sheet without losing form state; stores `doc_type`, `version` |
| AgeGate | DOB entry (J-04 step 2) | Month list + typed year (neutral wording, no example year, no "you must be 13"), below-min → neutral refusal page (BR-1401) |
| PremiumStatusCard | Profile/Premium | `state` (active, grace, on_hold, paused, expired, pending), `platform`, `renewsAt`/`accessUntil`, `autoRenew`, actions: Manage (store deep link or web portal), Restore |

## 8. Studio and Admin composites

| Component | Purpose | Key props / rules |
|---|---|---|
| FilterBar | Above DataTable | `filters: {id, type:'select'\|'multi'\|'date-range'\|'search'\|'number-range'\|'boolean', label}[]`, chips for active filters, "Clear all", saved views |
| DetailDrawer | Admin row detail (NAVIGATION 10.2) | 480 wide, tabs, sticky action footer, URL `?drawer=` |
| ApprovalCard | Four-eyes request (BR-853) and gate approvals | `requestType`, `initiator`, `payload diff (before/after)`, `reason`, `expiresAt` (72 h), `onApprove`, `onReject(reason)`; disabled for the initiator with "You started this request" (BR-854) |
| DiffView | Script versions, config versions, audit before/after | side-by-side (lg) / inline (md); word-level for text, key-level for JSON; colour + `+`/`−` markers |
| ReferenceGallery | Character references (S07) | grid of reference images with role tags (front, 3/4, profile, expression, outfit), `canonical` lock badge, select for compare, similarity score chip where measured (label "Similarity 0.82 (model X)"; never "identical": brief 12.4) |
| CompareView | Character variations, scene versions, model outputs | 2-4 up, synchronized playback for video, per-item actions Approve / Reject / Use as reference |
| WaveformTrack | Audio studio, dubbing | waveform + level meter, mute/solo, gain fader with numeric input (keyboard), loudness readout "-16.2 LUFS · -1.4 dBTP" (`mono-md`) vs target (BR-1014) |
| SubtitleCueList | Subtitle editor | rows: index, start, end (mono, editable with ±frame buttons), speaker, text (with `dir="auto"`), CPS meter (warning > 20, > 10 for zh/ja/ko: BR-1106), issues |
| PromptEditor | Prompt text with variables | monospace editor, `{{character.name}}` variable chips with autocomplete from Bible, token/char count, safety pre-check result (AIE-012), template version selector, history |
| CostEstimate | Before any paid job (BR-1202/1203) | `estimate` or `null` ("Price unknown: needs manual approval with a cap"), breakdown (units × unit price, `price_version`), reserve (×1.2), budget impact on each scope, approval requirement (BR-1204) |
| ModelPicker | Model choice for a task | lists eligible models only (BR-1241 hard filters shown as reasons for excluded ones: "No 9:16 support"), router default marked "Recommended (Quality preset)", per-model price/latency/quality/availability |
| EnvironmentBanner, TestDataBar | Admin chrome | NAVIGATION 10.2 |
| AuditTrail | Entity history | list of audit records (actor, action, reason, time, before/after link) |

## 9. Gaps and follow-ups

| Gap | Owner |
|---|---|
| Categorical chart palette tokens (`chart.*`, dark + light, contrast-checked) are not in `tokens.json` | Brand/tokens owner |
| Custom icons (coin, coin-unlock, episode-locked) are specified in BRAND 7 but not drawn yet | Brand |
| Slider (progress/scrub, gain) is specified inside Player/WaveformTrack; a standalone Slider spec is needed if used elsewhere | UX |
| Flutter player engine choice (HLS, multiple audio renditions, WebVTT) is not decided here | Mobile lead |
| Chart library on web is not decided here | Web lead |

## 10. Sources

- WCAG 2.2 (SC 1.4.13, 2.1.4, 2.2.1, 2.4.11, 2.5.1, 2.5.7, 2.5.8, 3.3.7, 3.3.8): https://www.w3.org/TR/WCAG22/
- Chrome autoplay policy: https://developer.chrome.com/blog/autoplay
- Apple App Review Guidelines 3.1.2(c) (via PRD source S1): https://developer.apple.com/app-store/review/guidelines/
- Token and brand values: `packages/design-tokens/tokens.json`, `docs/design/BRAND.md` (internal)
