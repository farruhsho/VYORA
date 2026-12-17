import type { SeriesListQuery } from '@platform/contracts';

/** Titles on one page. Here and not beside the screens: the server asks for the same number. */
export const GENRE_PAGE = 24;
export const COLLECTION_PAGE = 24;
export const EXPLORE_PAGE = 28;

/** Filters of a list as they stand in the address. Anything unknown is left out instead of answering with an error. */
export interface ListFilters {
  audio?: string;
  subtitles?: string;
  status?: SeriesListQuery['status'];
  contentType?: SeriesListQuery['contentType'];
  sort?: SeriesListQuery['sort'];
  genre?: string;
  allLanguages?: true;
  page: number;
}

/** Names in the address, in this order. */
export const FILTERS = ['sort', 'audio', 'subtitles', 'status', 'type', 'genre', 'all', 'page'] as const;
export type FilterName = (typeof FILTERS)[number];

export const SORTS = { popular: '-popularity', new: '-publishedAt', title: 'title' } as const;
export type SortName = keyof typeof SORTS;

const language = (value: string | undefined) =>
  value && /^[a-z]{2,3}(-[A-Za-z0-9]{2,8}){0,2}$/.test(value) ? value : undefined;

export function readFilters(get: (name: FilterName) => string | string[] | null | undefined): ListFilters {
  const one = (name: FilterName) => {
    const value = get(name);
    return (Array.isArray(value) ? value[0] : value) ?? undefined;
  };
  const sort = one('sort');
  const status = { completed: 'COMPLETED', ongoing: 'ONGOING' } as const;
  const type = { series: 'SERIES', film: 'FILM' } as const;
  const genre = one('genre');
  const page = Number(one('page'));
  return {
    audio: language(one('audio')),
    subtitles: language(one('subtitles')),
    status: status[one('status') as keyof typeof status],
    contentType: type[one('type') as keyof typeof type],
    sort: SORTS[sort as SortName],
    genre: genre && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(genre) ? genre : undefined,
    allLanguages: one('all') === '1' ? true : undefined,
    page: Number.isInteger(page) && page > 1 && page <= 1000 ? page : 1,
  };
}

/** A filtered or sorted version says nothing new: it stays out of search engines (V32). */
export const isPlain = ({ page: _page, ...filters }: ListFilters): boolean =>
  Object.values(filters).every((value) => value === undefined);
