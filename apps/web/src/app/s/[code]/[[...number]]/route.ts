import type { SeriesDetails } from '@platform/contracts';
import { catalogRoutes } from '@platform/contracts/dist/routes/catalog.routes';
import type { NextRequest } from 'next/server';
import { routes } from '@/config/routes';
import {
  DEFAULT_LOCALE,
  LOCALE_COOKIE,
  localeFromCode,
  localeFromSegment,
  localizePath,
  matchAcceptLanguage,
  type Locale,
} from '@/i18n/locales';
import { cached, publicApi } from '@/lib/api/server';
import { locationOf } from '@/lib/seo/catalogPage';

type Params = RouteContext<'/s/[code]/[[...number]]'>;

/**
 * `/s/{short id}/{episode}`: one redirect to the player, in the language of the visitor, with the labels of the link
 * (lib/links/short.ts). A messenger that builds a preview names no language: it gets the original one of the title.
 */
export async function GET(request: NextRequest, { params }: Params): Promise<Response> {
  const { code, number = [] } = await params;
  const episode = /^[1-9]\d{0,5}$/.test(number[0] ?? '') ? Number(number[0]) : 1;
  const asked =
    localeFromSegment(request.cookies.get(LOCALE_COOKIE)?.value) ??
    matchAcceptLanguage(request.headers.get('accept-language'));
  let locale = asked ?? DEFAULT_LOCALE;
  let series = await find(code, locale);
  const original = !asked && series ? localeFromCode(series.originalLanguage) : undefined;
  if (original && original !== locale) {
    locale = original;
    series = await find(code, locale);
  }
  // Without an answer the player page of this address says what is wrong: no such title, or try again.
  const path = routes.episode({ slug: series?.slug ?? encodeURIComponent(code) }, episode);
  return new Response(null, {
    status: 307,
    headers: {
      Location: locationOf(localizePath(path, locale)) + request.nextUrl.search,
      'Cache-Control': 'no-store',
      Vary: 'Accept-Language, Cookie',
      'X-Robots-Tag': 'noindex',
    },
  });
}

async function find(slug: string, locale: Locale): Promise<SeriesDetails | null> {
  try {
    const api = await publicApi({ catalog: catalogRoutes });
    return await api.catalog.getSeries({ params: { slug }, query: { locale: locale.code } }, cached());
  } catch {
    return null;
  }
}
