# @vyora/design-tokens

One source (`tokens.json`) for every VYORA client. A dependency-free Node script generates the platform outputs. Brand rules and rationale are in [`docs/design/BRAND.md`](../../docs/design/BRAND.md).

| Output | For | Notes |
|---|---|---|
| `dist/tokens.css` | Any web code | CSS custom properties (`--vy-*`) on `:root`, `[data-theme="light"]`, per-script `[lang]` overrides, desktop type scale at 840px, reduced-motion overrides, `.vy-type-*` helper classes |
| `dist/theme.css` | Next.js and Tailwind v4 | Self-contained (includes `tokens.css`) plus `@theme` / `@theme inline` blocks and `@utility type-*` |
| `dist/tokens.ts` | TS/JS (charts, canvas, inline styles) | Resolved values per theme, `cssVar` references, types |
| `dist/vyora_tokens.dart` | Flutter | `VyoraColors`, `VyoraTypeMobile/Desktop`, `VyoraSpacing`, `VyoraRadii`, `VyoraDurations`, `VyoraEasings`, `VyoraComponentSizes`, plus the `VyoraTokens` `ThemeExtension` (dark and light) |
| `dist/contrast-report.md` | Design QA | Every declared WCAG pair with its computed ratio. The build fails if any pair falls below its minimum |

## Build

```bash
npm run build -w @vyora/design-tokens      # from the repo root
node packages/design-tokens/scripts/build.mjs   # equivalent
```

The `-w` form needs `packages/design-tokens` (or `packages/*`) in the root `package.json` `workspaces`. The orchestrator owns that file. `dist/` is committed on purpose: Flutter and the docs read it without a Node step. A local `.gitignore` re-includes `dist/` because the root `.gitignore` excludes it. Never edit `dist/` by hand.

## Web (Next.js and Tailwind v4)

```css
/* apps/web/src/app/globals.css */
@import "tailwindcss";
@import "@vyora/design-tokens/theme.css";
```

- Semantic utilities: `bg-base`, `bg-surface-1..3`, `bg-surface-raised`, `text-fg`, `text-fg-muted`, `text-fg-subtle`, `border-line`, `border-line-input`, `bg-accent`, `text-fg-on-accent`, `text-accent-fg`, `text-coin`, `bg-premium-subtle`, `text-danger`, `bg-danger-solid`, `bg-scrim`, `bg-media-bottom`, and so on. The full map is `TW_COLOR_MAP` in `scripts/build.mjs`.
- Type: `text-body-md` sets size, line-height, tracking and weight. `type-display-xl` also sets the family and the condensed width; it works with variants, for example `md:type-display-lg`.
- Radius: `rounded-card`, `rounded-control`, `rounded-frame`, `rounded-sheet`, `rounded-chip`. Shadows: `shadow-e1..e4`. Easing: `ease-standard`, `ease-cinematic`. Aspect: `aspect-poster` (2/3), `aspect-cover` (9/16).
- Breakpoints are replaced: `sm` 600, `md` 840, `lg` 1200, `xl` 1600, `2xl` 1920 (px). They match Flutter.
- Durations and z-index have no Tailwind namespace. Use `duration-(--vy-duration-base)` and `z-(--vy-z-modal)`.
- Light theme (admin only): set `data-theme="light"` on `<html>` or on a subtree. Wrap the player and the locked-episode overlay in `data-theme="dark"`.
- Scripts: set `lang` correctly (`<html lang="ar" dir="rtl">`). Script fonts, line-height multipliers and zero tracking apply automatically.
- Reduced motion follows `prefers-reduced-motion`. Set `data-motion="reduce"` on `<html>` for the in-app setting.
- TS import: `import { themes, typography, cssVar } from '@vyora/design-tokens'`. The entry point is a `.ts` source file, so add `transpilePackages: ['@vyora/design-tokens']` to `next.config.ts`.

Fonts are not bundled here. Load Inter, Noto Serif Display (`wdth` axis) and JetBrains Mono, all under SIL OFL 1.1, from Google Fonts or self-host them. Variable names are in BRAND.md §6.

## Flutter

Copy `dist/vyora_tokens.dart` into `apps/mobile/lib/theme/` (or reference it through a script step), then:

```dart
MaterialApp(
  theme: ThemeData(
    brightness: Brightness.dark,
    scaffoldBackgroundColor: VyoraTokens.dark.bgBase,
    textTheme: VyoraTypography.textTheme(),             // desktop: textTheme(desktop: true)
    extensions: const <ThemeExtension<dynamic>>[VyoraTokens.dark],
  ),
);

final t = VyoraTokens.of(context);                        // t.buttonPrimaryBg, t.textSecondary, t.shadowE2 ...
AnimatedOpacity(duration: VyoraMotion.adaptive(context, VyoraDurations.fade), curve: VyoraEasings.standard, ...);
Text(title, style: VyoraTypography.forLanguage(VyoraTypeMobile.displayLg, locale.languageCode));
```

Bundle `Inter`, `Noto Serif Display` and `JetBrains Mono` as font assets using the family names in `VyoraFonts`. Use variable TTFs: `fontVariations` drives `wght` and `wdth`. For Arabic, Devanagari and CJK, rely on the OS fonts or bundle the Noto families per locale.

The generated file was checked with `dart analyze` (Flutter 3.38.7, Dart 3.10.7, `flutter_lints`): no issues.

## Editing tokens

1. Change `tokens.json`. Never use primitives (`color.*`) in components: point at `{semantic.*}` roles.
2. Add any new text or background pair to `$extensions.com.vyora.contrastChecks`.
3. Run the build. It fails on unresolved aliases, Dart name collisions or contrast failures.
4. Commit `tokens.json` and `dist/` together.

Format notes: the structure is DTCG-like (Design Tokens Format Module 2025.10). Dimensions and durations are `{value, unit}`, easings are `cubicBezier` arrays and aliases are `{path}`. There are three deliberate deviations: colors are hex strings, `{semantic.*}` is a theme-relative alias, and `aspectRatio` is a custom type.
