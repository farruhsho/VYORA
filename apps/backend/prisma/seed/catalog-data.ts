import type { LaunchLocale } from '@platform/contracts';

export const LANGUAGE_NAMES: Record<LaunchLocale, { english: string; native: string; script: string }> = {
  'en-US': { english: 'English (US)', native: 'English (US)', script: 'Latn' },
  'en-GB': { english: 'English (UK)', native: 'English (UK)', script: 'Latn' },
  ru: { english: 'Russian', native: 'Русский', script: 'Cyrl' },
  'uz-Latn': { english: 'Uzbek', native: 'Oʻzbekcha', script: 'Latn' },
  hi: { english: 'Hindi', native: 'हिन्दी', script: 'Deva' },
  'zh-Hans': { english: 'Chinese (Simplified)', native: '简体中文', script: 'Hans' },
  it: { english: 'Italian', native: 'Italiano', script: 'Latn' },
  de: { english: 'German', native: 'Deutsch', script: 'Latn' },
  es: { english: 'Spanish', native: 'Español', script: 'Latn' },
  fr: { english: 'French', native: 'Français', script: 'Latn' },
  ar: { english: 'Arabic', native: 'العربية', script: 'Arab' },
  tr: { english: 'Turkish', native: 'Türkçe', script: 'Latn' },
  kk: { english: 'Kazakh', native: 'Қазақша', script: 'Cyrl' },
  ky: { english: 'Kyrgyz', native: 'Кыргызча', script: 'Cyrl' },
  ja: { english: 'Japanese', native: '日本語', script: 'Jpan' },
  ko: { english: 'Korean', native: '한국어', script: 'Kore' },
};

/**
 * Start set of genres. The content team edits it in the panel. Other languages are added there by a translator; until
 * then the interface shows the English name.
 */
export const GENRES: readonly { slug: string; names: { 'en-US': string; ru: string } }[] = [
  { slug: 'drama', names: { 'en-US': 'Drama', ru: 'Драма' } },
  { slug: 'romance', names: { 'en-US': 'Romance', ru: 'Романтика' } },
  { slug: 'fantasy', names: { 'en-US': 'Fantasy', ru: 'Фэнтези' } },
  { slug: 'rise-to-power', names: { 'en-US': 'Rise to power', ru: 'Путь к силе' } },
  { slug: 'action', names: { 'en-US': 'Action', ru: 'Боевик' } },
  { slug: 'revenge', names: { 'en-US': 'Revenge', ru: 'Месть' } },
  { slug: 'thriller', names: { 'en-US': 'Thriller', ru: 'Триллер' } },
  { slug: 'mystery', names: { 'en-US': 'Mystery', ru: 'Детектив' } },
  { slug: 'science-fiction', names: { 'en-US': 'Science fiction', ru: 'Фантастика' } },
  { slug: 'historical', names: { 'en-US': 'Historical', ru: 'Исторический' } },
  { slug: 'family', names: { 'en-US': 'Family', ru: 'Семейный' } },
  { slug: 'comedy', names: { 'en-US': 'Comedy', ru: 'Комедия' } },
  { slug: 'horror', names: { 'en-US': 'Horror', ru: 'Ужасы' } },
  // Founder, 2026-12-20: «категории аниме, фантазия, топ 10». Hidden on the viewer until a title has it.
  { slug: 'anime', names: { 'en-US': 'Anime', ru: 'Аниме' } },
];
