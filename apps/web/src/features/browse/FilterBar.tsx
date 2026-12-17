'use client';

import type { CatalogGenreRef, CatalogLanguageCount } from '@platform/contracts';
import { SlidersHorizontal } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { Select } from '@/components/ui/Select';
import { FormField } from '@/components/ui/FormField';
import { Sheet } from '@/components/ui/Sheet';
import { useI18n } from '@/i18n/provider';
import type { FilterName, SortName } from './filters';

type Values = Record<FilterName, string>;
export type FilterKind = 'sort' | 'audio' | 'subtitles' | 'status' | 'type' | 'genre';

/**
 * Filters of a list: fields in a sheet behind one button, and every active one as a chip that takes it away. The list
 * itself starts right below, also on a small phone.
 */
export function FilterBar({
  kinds,
  values,
  onChange,
  languages = [],
  genres = [],
}: {
  kinds: readonly FilterKind[];
  values: Values;
  onChange: (changes: Partial<Values>) => void;
  languages?: readonly CatalogLanguageCount[];
  genres?: readonly CatalogGenreRef[];
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  // Every change starts the list again.
  const set = (name: FilterKind, value: string) => onChange({ [name]: value, page: '' });

  const options: Record<
    FilterKind,
    { label: string; items: { value: string; label: string; lang?: string }[] }
  > = {
    sort: {
      label: t('viewer.sort'),
      items: [
        // The order without a word in the address.
        { value: '', label: t('viewer.sortPopular') },
        { value: 'new' satisfies SortName, label: t('viewer.sortNew') },
        { value: 'title' satisfies SortName, label: t('viewer.sortTitle') },
      ],
    },
    audio: {
      label: t('viewer.filterAudio'),
      items: languages
        .filter((language) => language.audioSeriesCount > 0)
        .map(({ code, nativeName }) => ({ value: code, label: nativeName, lang: code })),
    },
    subtitles: {
      label: t('viewer.filterSubtitles'),
      items: languages
        .filter((language) => language.subtitleSeriesCount > 0)
        .map(({ code, nativeName }) => ({ value: code, label: nativeName, lang: code })),
    },
    status: {
      label: t('viewer.filterStatus'),
      items: [
        { value: 'completed', label: t('viewer.completed') },
        { value: 'ongoing', label: t('viewer.ongoing') },
      ],
    },
    type: {
      label: t('viewer.filterType'),
      items: [
        { value: 'series', label: t('viewer.typeSeries') },
        { value: 'film', label: t('viewer.typeFilm') },
      ],
    },
    genre: {
      label: t('viewer.filterGenre'),
      items: genres.map(({ slug, name }) => ({ value: slug, label: name })),
    },
  };
  const active = kinds.filter((kind) => kind !== 'sort' && values[kind]);
  const labelOf = (kind: FilterKind) =>
    options[kind].items.find(({ value }) => value === values[kind])?.label ?? values[kind];

  return (
    <>
      <div className="flex flex-wrap items-center gap-2" data-testid="app-filters">
        <Button
          size="sm"
          iconStart={SlidersHorizontal}
          label={t('viewer.filters')}
          onClick={() => setOpen(true)}
          testId="app-open-filters"
        />
        {active.map((kind) => (
          <Chip key={kind} label={labelOf(kind)} onRemove={() => set(kind, '')} />
        ))}
        {values.all === '1' && (
          <Chip label={t('viewer.everyLanguage')} onRemove={() => onChange({ all: '', page: '' })} />
        )}
      </div>
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title={t('viewer.filters')}
        footer={
          <div className="grid grid-cols-2 gap-3">
            <Button
              label={t('viewer.clearFilters')}
              disabled={active.length === 0 && !values.sort}
              onClick={() => onChange({ ...Object.fromEntries(kinds.map((kind) => [kind, ''])), page: '' })}
            />
            <Button label={t('viewer.showResults')} variant="primary" onClick={() => setOpen(false)} />
          </div>
        }
      >
        <div className="grid gap-5 pb-4">
          {kinds.map((kind) => (
            <FormField key={kind} label={options[kind].label}>
              <Select
                value={values[kind]}
                onChange={(value) => set(kind, value)}
                options={
                  kind === 'sort'
                    ? options.sort.items
                    : [{ value: '', label: t('viewer.any') }, ...options[kind].items]
                }
              />
            </FormField>
          ))}
        </div>
      </Sheet>
    </>
  );
}
