import {
  Inter,
  JetBrains_Mono,
  Noto_Naskh_Arabic,
  Noto_Sans_Arabic,
  Noto_Sans_Devanagari,
  Noto_Serif_Devanagari,
  Noto_Serif_Display,
} from 'next/font/google';

/**
 * BRAND 6. `next/font` downloads the files at build time and serves them from our origin, so a visitor never talks to
 * Google. The design tokens name the families in their font stacks, so importing this file is enough: the browser
 * fetches a file only when a page shows characters of it. Cyrillic is part of Inter and Noto Serif Display.
 *
 * Chinese, Japanese and Korean use system fonts, see globals.css.
 */
const inter = Inter({ subsets: ['latin'], display: 'swap' });
const serifDisplay = Noto_Serif_Display({
  axes: ['wdth'],
  subsets: ['latin'],
  display: 'swap',
  preload: false,
});
const mono = JetBrains_Mono({ subsets: ['latin'], display: 'swap', preload: false });
const sansArabic = Noto_Sans_Arabic({ subsets: ['arabic'], display: 'swap', preload: false });
const naskhArabic = Noto_Naskh_Arabic({ subsets: ['arabic'], display: 'swap', preload: false });
const sansDevanagari = Noto_Sans_Devanagari({ subsets: ['devanagari'], display: 'swap', preload: false });
const serifDevanagari = Noto_Serif_Devanagari({ subsets: ['devanagari'], display: 'swap', preload: false });

/** The names in the stacks of the design tokens. e2e/kit.spec.ts checks in the browser that each file is used. */
export const FONT_FAMILIES = [
  inter,
  serifDisplay,
  mono,
  sansArabic,
  naskhArabic,
  sansDevanagari,
  serifDevanagari,
].map((font) => font.style.fontFamily);
