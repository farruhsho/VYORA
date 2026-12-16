# Quality bar for screens and motion

For web and Flutter engineers and their reviewers. Limits and prices come from the business rules. [BRAND.md](BRAND.md) and [COMPONENTS.md](COMPONENTS.md) win over this page, **except in these five points**. This page wins over the skills in `.claude/skills/`.

| Replaced here | Old rule | New rule |
|---|---|---|
| Locked sheet: BRAND 11, COMPONENTS 5.3 | lock disc, centred title, three equal buttons | left-aligned episode title; small lock, "Episode 11 is locked", balance; one Lumen and two secondary buttons, price and conditions inside |
| Layer over the cover: BRAND 5.5 (5), 11, COMPONENTS 5.3, 6.1 | 82% | black 48%; text on the picture keeps its own 72% scrim |
| Leaving: BRAND 9.2, 9.3, COMPONENTS 5.1 | `exit` curve | `standard` curve, same 200 ms |
| Price on locked tiles: COMPONENTS 4.1 | always | only if prices differ (section 4) |
| Episode list: SCREENS V08 | number tiles | stills up to 30 episodes, above that number tiles with ranges |

**T** = tested on 2026-12-17 in desktop Chromium, WebKit or Flutter's test runner. Nothing was tried on a real phone yet.

## 1. Motion

| What moves, besides the patterns of BRAND 9.3 | Rule: at most two elements change place or size at once |
|---|---|
| Press | scale .98 in `instant` (75 ms), back in `base` (200), curve `enter`, plus a colour change **T**. Rows in a list: colour only |
| Tab, toggle | `fade` (160) or `base` (200), `standard` |
| Sheet | in: `moderate` (280), `enter`. Out: `base` (200), `standard`. A picture behind it moves with the same duration and curve **T** |
| Page entry | `slow` (400), `cinematic`: picture 1.05 → 1 and title up 8 px **T**. Flutter: shared poster |
| Unlock | shackle opens in `slow`, balance counts down in `base`, the sheet leaves, full picture with player controls **T**. App: light haptic |
| Reduced motion | a 100 ms fade, no movement; press stays as a colour change; no trailer plays by itself. Web: drop the transform, because 1 ms makes things jump **T**. Flutter: only `fade` survives `AppMotion.adaptive` |

- **Leaving starts at once.** After 100 of 200 ms `exit` has done 15% of the way, `standard` 88%. Flutter's `showModalBottomSheet` has the same fault (16%) and ignores the curve you pass. Use our `AppSheetRoute` (last line of this page): 88%, no jump when closed or caught halfway **T**.
- Flutter reads `reverseCurve` from 1 down to 0: write `AppEasings.standard.flipped`, not `standard`. What a person can interrupt is a transition or a spring, never keyframes. Change state on the tap. Animate only `transform` and `opacity`.
- In the first frame with content the main button has full opacity and accepts a tap. Before that: a skeleton in the final layout.
- Frame limit (starting value, not measured yet): 95% of frames within 16.7 ms, none over 50 ms, on a Samsung Galaxy A15 until the mobile lead names the reference phone (PRD 6.1). Tools: Chrome's Performance panel over USB; `flutter run --profile` with DevTools.

## 2. Touch and focus

- Targets: 44 px, on Android and in the player 48, and 8 between them unless both are larger than 48. A sheet follows the finger 1:1 and closes past 40% (Flutter: 50%), on a flick, a tap outside, Escape and Back **T**. On web: Base UI Drawer.
- While it is open, the page behind is `inert`. After closing, the sheet is `inert` and focus returns to the control that opened it **T**.
- Web: `touch-action: manipulation`; hover only inside `@media (hover: hover) and (pointer: fine)`; `100dvh`; safe areas; inputs at least 16 px; never disable zoom.

## 3. Type, space, depth

- One serif title per screen, from 24 px, at most two lines. The rest is the UI font of that script (BRAND 6.3), and mono for timecodes and IDs in Studio and Admin.
- Web: sizes in `rem`, width queries in `em`, so layouts step down with large text **T**. Price, duration and conditions: at least 13 px, inside their control. Number and unit stay together (non-breaking space); changing numbers are tabular; in right-to-left text "16+" needs `dir="ltr"`.
- 4 px grid: 4 to 8 inside a group, 20 to 32 between groups. Depth comes from `surface-1` to `surface-3`; the 1 px border stays only on cards, secondary buttons, chips and inputs; shadow only under floating things.

## 4. Film first

- One Lumen button per view. A secondary button that leads to a next step has a chevron.
- **Each key picture carries focal data:** top of the head, brows, lower lip and chin as fractions of its height. The crop is computed from them, never from a fixed offset. No data: the title stands under the picture.
- Series page: the title starts below the lowest chin **T**. At 390x844 the first episode row shows, starting with the viewer's current episode.
- Locked episode: the face stands between top bar and sheet, at least brows to lower lip; under 600 px of height, crop to the eyes on purpose **T**. The 9:16 still fills the whole screen. After "Not now": the full picture and a button with a verb, "Open episode 11". After paying: the player and a short confirmation.
- Same price for all locked episodes: say it once for the group. Different prices: on every locked tile, not in the heading. The spoken name of a locked tile always has the price. Each still shows a face or a clear object. Watched: `opacity.muted` and a check mark. No still: the number tile.

## 5. Forbidden: what a template looks like

- The same card for everything, a card inside a card, an icon in a circle above a centred title.
- Every block fading in turn; small capitals above headings; gradient text; glass; glow; a coloured bar on the side of a card; more than one middle dot in a line ("Episode 1 · Free" is fine).
- Flat illustration or an empty grey box where a still belongs. Countdowns, "only today", a hidden "Not now".

## 6. Reviewer's checklist

**360x640, 390x664 (Safari with its bars), 390x844, 430x932**, 320x568 for overflow, and once on a phone. One "no" sends it back.

- [ ] At each size the eyes and mouth of the main face are visible, with no text on them (320x568: eyes).
- [ ] One Lumen button, one serif title, at most two things moving, all listed in section 1 or BRAND 9.3.
- [ ] The main button is in the first frame with content. A press shows within 100 ms (screen recording).
- [ ] Sheet closed halfway, dragged, flicked, tapped outside: no jump, no dead tap, no black edge.
- [ ] Focus stays in the open sheet, returns to the opener, reaches nothing hidden (Tab key, TalkBack).
- [ ] No sideways scrolling. At 200% text (browser or system setting) everything can be read and reached.
- [ ] Longest title, count of 1, zero, no still, mixed prices, right-to-left, loading, error, offline, disabled: all hold.
- [ ] Contrast 4.5:1 for text, 3:1 for icons, at the brightest pixel behind them, also after the sheet has gone.
- [ ] Reduced motion fades and does not jump. Nothing from section 5.
- [ ] Price, duration and remaining ads are readable before the tap. "Not now" is one tap away.

**Reference (lab computer, not in git):** `C:/project/vyora-lab/toolkit/design-test/`: pages `b-fixed/`, Flutter `flutter-sheet/lib/app_sheet_route.dart`. Sources: Emil Kowalski's skills (MIT), frontend-design and Impeccable (Apache-2.0), in our words.
