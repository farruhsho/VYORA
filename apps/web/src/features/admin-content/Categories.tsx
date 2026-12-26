'use client';

import type { AdminCollection, AdminGenre, AdminHomeRail, AdminHomeRails } from '@platform/contracts';
import { useQuery } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Pencil, Plus } from 'lucide-react';
import { useState } from 'react';
import { PageHeader } from '@/components/shell/StaffShell';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Switch } from '@/components/ui/Choice';
import { Dialog } from '@/components/ui/Dialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { FormField } from '@/components/ui/FormField';
import { IconButton } from '@/components/ui/IconButton';
import { Input } from '@/components/ui/Input';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { Tabs } from '@/components/ui/Tabs';
import { Failure, Section, useOwnerChange } from '@/features/economy/parts';
import { useI18n } from '@/i18n/provider';
import { useUrlFilters } from '@/lib/utils/useUrlFilters';
import { api, keys, useLabel } from './parts';

const TABS = ['genres', 'collections', 'rails'] as const;
type Tab = (typeof TABS)[number];

/** The name in the language of the screen, else English, else the first one. */
function useLocalName() {
  const { locale } = useI18n();
  const base = locale.code.split('-')[0];
  return <T extends { languageCode: string }>(list: readonly T[]): T | undefined =>
    list.find((item) => item.languageCode === base) ??
    list.find((item) => item.languageCode.startsWith('en')) ??
    list[0];
}

/** A07: genres, collections and the rails of the home screen, the Top 10 among them. */
export function Categories() {
  const { t } = useI18n();
  const { values, set } = useUrlFilters(['tab']);
  const tab: Tab = (TABS as readonly string[]).includes(values.tab) ? (values.tab as Tab) : 'genres';
  return (
    <>
      <PageHeader title={t('content.categoriesTitle')} body={t('content.categoriesBody')} />
      <div className="mb-6 overflow-x-auto">
        <Tabs
          label={t('content.categoriesTitle')}
          variant="pill"
          value={tab}
          onChange={(next) => set({ tab: next === 'genres' ? '' : next })}
          items={TABS.map((id) => ({ id, label: t(`content.tab_${id}`) }))}
        />
      </div>
      {tab === 'genres' && <Genres />}
      {tab === 'collections' && <Collections />}
      {tab === 'rails' && <HomeRails />}
    </>
  );
}

function Loading() {
  return (
    <LoadingRegion className="grid gap-2">
      <Skeleton shape="row" />
      <Skeleton shape="row" />
      <Skeleton shape="row" />
    </LoadingRegion>
  );
}

function Genres() {
  const { t } = useI18n();
  const name = useLocalName();
  const query = useQuery({
    queryKey: keys.genres,
    queryFn: ({ signal }) => api.admin.listGenres(undefined, { signal }),
  });
  const [editing, setEditing] = useState<AdminGenre | 'new' | null>(null);
  const toggle = useOwnerChange({
    run: (genre: AdminGenre) =>
      api.admin.updateGenre({ params: { genreId: genre.id }, body: { isActive: !genre.isActive } }),
    invalidate: keys.genres,
    done: () => t('content.saved'),
  });
  const reorder = useOwnerChange({
    run: (ids: string[]) => api.admin.reorderGenres({ body: { ids } }),
    invalidate: keys.genres,
  });
  const items = query.data?.items;
  const move = (index: number, by: -1 | 1) => {
    if (!items) return;
    const ids = items.map((genre) => genre.id);
    [ids[index], ids[index + by]] = [ids[index + by]!, ids[index]!];
    reorder.mutation.mutate(ids);
  };
  return (
    <Section
      id="genres"
      title={t('content.tab_genres')}
      body={t('content.genresBody')}
      action={<Button iconStart={Plus} label={t('content.addGenre')} onClick={() => setEditing('new')} />}
    >
      {query.isError && !items ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : !items ? (
        <Loading />
      ) : items.length === 0 ? (
        <EmptyState compact title={t('content.genresEmptyTitle')} body={t('content.genresEmptyBody')} />
      ) : (
        <ul className="divide-y divide-line-subtle border-y border-line-subtle" data-testid="app-genres">
          {items.map((genre, index) => (
            <li key={genre.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2">
              <div className="flex">
                <IconButton
                  icon={ArrowUp}
                  size="sm"
                  label={t('content.moveUp', { name: name(genre.names)?.name ?? genre.slug })}
                  disabled={index === 0 || reorder.mutation.isPending}
                  onClick={() => move(index, -1)}
                />
                <IconButton
                  icon={ArrowDown}
                  size="sm"
                  label={t('content.moveDown', { name: name(genre.names)?.name ?? genre.slug })}
                  disabled={index === items.length - 1 || reorder.mutation.isPending}
                  onClick={() => move(index, 1)}
                />
              </div>
              <div className="min-w-0 flex-[1_1_12rem]">
                <p className="text-body-md">{name(genre.names)?.name ?? genre.slug}</p>
                <p className="text-caption text-fg-muted">
                  {genre.names.map((n) => `${n.languageCode.toUpperCase()}: ${n.name}`).join(' · ')}
                </p>
              </div>
              <span className="text-caption text-fg-muted">
                {t('content.seriesCount', { n: genre.seriesCount })}
              </span>
              <Switch
                label={t('content.shownToViewers')}
                checked={genre.isActive}
                disabled={toggle.mutation.isPending}
                onChange={() => toggle.mutation.mutate(genre)}
              />
              <Button
                size="sm"
                variant="secondary"
                iconStart={Pencil}
                label={t('content.rename')}
                ariaLabel={t('content.renameNamed', { name: name(genre.names)?.name ?? genre.slug })}
                onClick={() => setEditing(genre)}
              />
            </li>
          ))}
        </ul>
      )}
      <Failure error={toggle.failure ?? reorder.failure} />
      {editing && <GenreDialog genre={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      {toggle.dialog}
      {reorder.dialog}
    </Section>
  );
}

/** Russian letters in Latin, so a genre named only in Russian still gets a readable address. */
const CYRILLIC: Readonly<Record<string, string>> = {
  а: 'a',
  б: 'b',
  в: 'v',
  г: 'g',
  д: 'd',
  е: 'e',
  ё: 'e',
  ж: 'zh',
  з: 'z',
  и: 'i',
  й: 'y',
  к: 'k',
  л: 'l',
  м: 'm',
  н: 'n',
  о: 'o',
  п: 'p',
  р: 'r',
  с: 's',
  т: 't',
  у: 'u',
  ф: 'f',
  х: 'kh',
  ц: 'ts',
  ч: 'ch',
  ш: 'sh',
  щ: 'shch',
  ъ: '',
  ы: 'y',
  ь: '',
  э: 'e',
  ю: 'yu',
  я: 'ya',
};

/** The final form of an address: run on blur and on save, never per keystroke, so hyphens can be typed. */
export const slugOf = (text: string) =>
  [...text.toLowerCase()]
    .map((letter) => CYRILLIC[letter] ?? letter)
    .join('')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);

/** The code of English in the list of languages: a bare «en» is not in it, and the API refuses it. */
const ENGLISH = 'en-US';

function GenreDialog({ genre, onClose }: { genre: AdminGenre | null; onClose: () => void }) {
  const { t } = useI18n();
  const nameIn = (code: string) => genre?.names.find((n) => n.languageCode === code)?.name ?? '';
  const [ru, setRu] = useState(nameIn('ru'));
  const [en, setEn] = useState(nameIn(ENGLISH));
  // Null until the field is typed in: the address then follows the names.
  const [slug, setSlug] = useState<string | null>(null);
  const save = useOwnerChange({
    run: () => {
      // The other languages of the genre stay as they are.
      const others = (genre?.names ?? []).filter(
        (n) => n.languageCode !== 'ru' && n.languageCode !== ENGLISH,
      );
      const names = [
        ...(ru.trim() ? [{ languageCode: 'ru', name: ru.trim() }] : []),
        ...(en.trim() ? [{ languageCode: ENGLISH, name: en.trim() }] : []),
        ...others.map((n) => ({ languageCode: n.languageCode, name: n.name })),
      ];
      return genre
        ? api.admin.updateGenre({ params: { genreId: genre.id }, body: { names } })
        : api.admin.createGenre({ body: { slug: finalSlug, names, isActive: true } });
    },
    invalidate: keys.genres,
    done: () => t('content.saved'),
  });
  // Typed as it is; without one, the address comes from the English name, else from the Russian one.
  const finalSlug = slugOf(slug ?? '') || slugOf(en) || slugOf(ru);
  const ready = (ru.trim() || en.trim()) && (genre || finalSlug);
  return (
    <Dialog
      open
      onClose={onClose}
      dismissible={!save.mutation.isPending}
      title={genre ? t('content.renameGenre') : t('content.addGenre')}
      secondaryAction={{ label: t('common.cancel'), onClick: onClose }}
      primaryAction={{
        label: t('content.save'),
        disabled: !ready,
        loading: save.mutation.isPending,
        onClick: () => save.mutation.mutate(undefined, { onSuccess: onClose }),
      }}
    >
      <div className="grid gap-5">
        <FormField label={t('content.nameRu')}>
          <Input value={ru} onChange={setRu} maxLength={80} />
        </FormField>
        <FormField label={t('content.nameEn')}>
          <Input value={en} onChange={setEn} maxLength={80} />
        </FormField>
        {!genre && (
          <FormField label={t('content.slug')} helper={t('content.slugHelp')}>
            <Input
              value={slug ?? (slugOf(en) || slugOf(ru))}
              onChange={setSlug}
              onBlur={() => setSlug(slug === null ? null : slugOf(slug) || null)}
              maxLength={64}
            />
          </FormField>
        )}
        <Failure error={save.failure} explain={{ UNIQUE_CONSTRAINT: t('content.slugTaken') }} />
      </div>
      {save.dialog}
    </Dialog>
  );
}

function Collections() {
  const { t, format } = useI18n();
  const label = useLabel();
  const local = useLocalName();
  const query = useQuery({
    queryKey: keys.collections,
    queryFn: ({ signal }) => api.admin.listCollections({ query: { limit: 100 } }, { signal }),
  });
  const toggle = useOwnerChange({
    run: (collection: AdminCollection) =>
      api.admin.updateCollection({
        params: { collectionId: collection.id },
        body: { isActive: !collection.isActive },
      }),
    invalidate: keys.collections,
    done: () => t('content.saved'),
  });
  const items = query.data?.items;
  return (
    <Section id="collections" title={t('content.tab_collections')} body={t('content.collectionsBody')}>
      {query.isError && !items ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : !items ? (
        <Loading />
      ) : items.length === 0 ? (
        <EmptyState
          compact
          title={t('content.collectionsEmptyTitle')}
          body={t('content.collectionsEmptyBody')}
        />
      ) : (
        <ul className="divide-y divide-line-subtle border-y border-line-subtle">
          {items.map((collection) => {
            const text = local(collection.translations);
            return (
              <li key={collection.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
                <div className="min-w-0 flex-[1_1_14rem]">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-body-md">{text?.title ?? collection.slug}</p>
                    <Badge variant="neutral" label={label('collectionKind', collection.kind)} />
                  </div>
                  <p className="text-caption text-fg-muted">
                    {[
                      t('content.seriesCount', { n: collection.seriesCount }),
                      collection.countryCodes.length > 0
                        ? collection.countryCodes.join(', ')
                        : t('content.allCountries'),
                      (collection.startsAt || collection.endsAt) &&
                        t('content.window', {
                          from: collection.startsAt ? format.date(collection.startsAt, 'date') : '…',
                          to: collection.endsAt ? format.date(collection.endsAt, 'date') : '…',
                        }),
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                </div>
                <Switch
                  label={t('content.shownToViewers')}
                  checked={collection.isActive}
                  disabled={toggle.mutation.isPending}
                  onChange={() => toggle.mutation.mutate(collection)}
                />
              </li>
            );
          })}
        </ul>
      )}
      <Failure error={toggle.failure} />
      {toggle.dialog}
    </Section>
  );
}

const railKey = (rail: AdminHomeRail) =>
  rail.source === 'SYSTEM'
    ? rail.key
    : rail.source === 'GENRE'
      ? `g-${rail.genreId}`
      : `c-${rail.collectionId}`;

function HomeRails() {
  const query = useQuery({
    queryKey: keys.rails,
    queryFn: ({ signal }) => api.admin.getHomeRails(undefined, { signal }),
  });
  if (query.isError && !query.data)
    return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  if (!query.data) return <Loading />;
  // Remounted per saved version, so the draft starts from what the server holds.
  return <RailsEditor key={query.data.version} saved={query.data} />;
}

function RailsEditor({ saved }: { saved: AdminHomeRails }) {
  const { t } = useI18n();
  const label = useLabel();
  const local = useLocalName();
  const [rails, setRails] = useState<AdminHomeRail[]>(saved.rails);
  const genres = useQuery({
    queryKey: keys.genres,
    queryFn: ({ signal }) => api.admin.listGenres(undefined, { signal }),
  });
  const collections = useQuery({
    queryKey: keys.collections,
    queryFn: ({ signal }) => api.admin.listCollections({ query: { limit: 100 } }, { signal }),
  });
  const save = useOwnerChange({
    run: () => api.admin.setHomeRails({ body: { expectedVersion: saved.version, rails } }),
    invalidate: keys.rails,
    done: () => t('content.saved'),
  });
  const changed = JSON.stringify(rails) !== JSON.stringify(saved.rails);
  const railName = (rail: AdminHomeRail) => {
    if (rail.source === 'SYSTEM') return label('rail', rail.key);
    if (rail.source === 'GENRE') {
      const genre = genres.data?.items.find((g) => g.id === rail.genreId);
      return t('content.railGenre', { name: genre ? (local(genre.names)?.name ?? genre.slug) : '…' });
    }
    const collection = collections.data?.items.find((c) => c.id === rail.collectionId);
    return t('content.railCollection', {
      name: collection ? (local(collection.translations)?.title ?? collection.slug) : '…',
    });
  };
  const move = (index: number, by: -1 | 1) => {
    const next = [...rails];
    [next[index], next[index + by]] = [next[index + by]!, next[index]!];
    setRails(next);
  };
  return (
    <Section
      id="rails"
      title={t('content.tab_rails')}
      body={t('content.railsBody')}
      action={
        <div className="flex gap-2">
          {changed && (
            <Button variant="ghost" label={t('content.discard')} onClick={() => setRails(saved.rails)} />
          )}
          <Button
            label={t('content.save')}
            disabled={!changed}
            loading={save.mutation.isPending}
            onClick={() => save.mutation.mutate(undefined)}
          />
        </div>
      }
    >
      {rails.length === 0 ? (
        <EmptyState compact title={t('content.railsEmptyTitle')} body={t('content.railsEmptyBody')} />
      ) : (
        <ul className="divide-y divide-line-subtle border-y border-line-subtle" data-testid="app-home-rails">
          {rails.map((rail, index) => (
            <li key={railKey(rail)} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2">
              <div className="flex">
                <IconButton
                  icon={ArrowUp}
                  size="sm"
                  label={t('content.moveUp', { name: railName(rail) })}
                  disabled={index === 0}
                  onClick={() => move(index, -1)}
                />
                <IconButton
                  icon={ArrowDown}
                  size="sm"
                  label={t('content.moveDown', { name: railName(rail) })}
                  disabled={index === rails.length - 1}
                  onClick={() => move(index, 1)}
                />
              </div>
              <div className="min-w-0 flex-[1_1_14rem]">
                <p className="text-body-md">{railName(rail)}</p>
                <p className="text-caption text-fg-muted">
                  {[
                    label('audience', rail.audience),
                    rail.countryCodes.length > 0 ? rail.countryCodes.join(', ') : t('content.allCountries'),
                  ].join(' · ')}
                </p>
              </div>
              <Switch
                label={t('content.shownToViewers')}
                checked={rail.isEnabled}
                onChange={(on) => setRails(rails.map((r, i) => (i === index ? { ...r, isEnabled: on } : r)))}
              />
            </li>
          ))}
        </ul>
      )}
      <Failure error={save.failure} explain={{ VERSION_CONFLICT: t('content.versionConflict') }} />
      {save.dialog}
    </Section>
  );
}
