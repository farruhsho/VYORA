'use client';

/**
 * The one model catalogue of the studio (spec 7), used three ways:
 * - `picker`: inside the composer's side sheet, grouped, a usable model can be chosen;
 * - `studio-read`: `/studio/models`, read only;
 * - `admin`: `/admin/ai/models`, read only plus the provider strip with «Проверить подключение».
 * Outside the picker a card has the name, the state and the price in sight, and its key, version and licence behind
 * «Подробнее».
 * There are no enable toggles and no key fields here. A paid model is shown greyed out with its price and reason, except
 * HappyWan (D-045): its rows show the seller and the price of today and can be chosen, also while the key is missing.
 */
import type { AiTaskType } from '@platform/contracts';
import { Check, ChevronDown, Search } from 'lucide-react';
import { clsx } from 'clsx';
import { useMemo, useState } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Chip } from '@/components/ui/Chip';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { Input } from '@/components/ui/Input';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { Tabs } from '@/components/ui/Tabs';
import { useSession } from '@/lib/session/provider';
import { ProviderStrip } from './GpuChip';
import { MAX_PICTURES, perSecondAt, ratesOf } from './cloud';
import { useModelViews } from './hooks';
import { groupModels, isMock, type ModelGroup, type ModelView } from './logic';
import { useStudioI18n, type StudioKey } from './messages';
import { useNow } from './TakeCard';

export type CatalogMode = 'picker' | 'studio-read' | 'admin';

const TASKS = [
  { id: 'VIDEO_GENERATION', key: 'catalog.task.video' },
  { id: 'IMAGE_GENERATION', key: 'catalog.task.image' },
  { id: 'LIP_SYNC', key: 'catalog.task.lipsync' },
  { id: 'TTS', key: 'catalog.task.voice' },
  { id: 'SCRIPT_SCREENPLAY', key: 'catalog.task.text' },
  { id: 'MUSIC', key: 'catalog.task.music' },
] as const satisfies readonly { id: AiTaskType; key: StudioKey }[];

const GROUP_KEY: Record<ModelGroup, StudioKey> = {
  recommended: 'model.group.recommended',
  local: 'model.group.local',
  cloud: 'model.group.cloud',
  notInstalled: 'model.group.notInstalled',
  paid: 'model.group.paid',
  noAdapter: 'model.group.noAdapter',
  retired: 'model.group.retired',
};

type Filter = 'available' | 'paid' | 'notInstalled';

/** The price tag of a paid model: «$0.05/с». */
export function usePriceLabel() {
  const { s, format } = useStudioI18n();
  return (price: ModelView['price']): string | null => {
    if (!price) return null;
    const amount = format.usdMicros(price.amountMicrosUsd);
    if (price.unit === 'PER_OUTPUT_SECOND' || price.unit === 'PER_GPU_SECOND')
      return s('model.priceSec', { price: amount });
    if (price.unit === 'PER_IMAGE') return s('model.priceImage', { price: amount });
    if (price.unit === 'PER_VIDEO') return s('model.priceVideo', { price: amount });
    return s('model.priceOther', { price: amount });
  };
}

/** The badges of a model in the picker card and the catalogue (spec 3.1(2), 7). */
export function ModelBadges({ view, compact = false }: { view: ModelView; compact?: boolean }) {
  const { s, format } = useStudioI18n();
  const price = usePriceLabel()(view.price);
  return (
    <span className="flex flex-wrap items-center gap-1.5" data-testid="studio-model-badges">
      {view.local && view.status.key === 'model.status.localWorking' ? (
        <Badge variant="free" label={s('model.badge.freeLocal')} />
      ) : (
        <Badge variant={view.status.variant} label={s(view.status.key)} />
      )}
      {view.seller && <Badge variant="neutral" label={s('cloud.seller', { seller: view.seller })} />}
      {price && <Badge variant="neutral" label={price} />}
      {view.version && !compact && !view.cloud && (
        <Badge variant="neutral" label={s('model.badge.pinned', { version: view.version })} />
      )}
      {view.supports9x16 && (
        <Badge
          variant="neutral"
          label={
            view.maxDurationSec
              ? s('model.badge.vertical', { sec: format.number(view.maxDurationSec) })
              : s('model.badge.verticalOnly')
          }
        />
      )}
    </span>
  );
}

/** What the seller of HappyWan asks today for one second in each quality, until when, and whether tax is inside. */
export function SellerPrices({ view }: { view: ModelView }) {
  const { s, format } = useStudioI18n();
  // The sale of a seller can end while the page is open.
  const now = useNow(true, 60_000);
  const { pricing } = view;
  const rates = ratesOf(pricing);
  if (!pricing || rates.length === 0) return null;
  const { validUntil, nextPerSecondMicrosUsd: next, resolution } = rates[0]!;
  const ends = validUntil !== null && next !== null && Date.parse(validUntil) > now;
  return (
    <span className="grid gap-0.5 text-caption" data-testid="studio-seller-prices">
      <span className="flex flex-wrap gap-x-3 text-fg tabular-nums">
        {rates.map((rate) => {
          const price = perSecondAt(rate, now);
          return price === null ? null : (
            <span key={rate.resolution}>
              {s('cloud.rate', { resolution: rate.resolution, price: format.usd(price) })}
            </span>
          );
        })}
      </span>
      {ends && (
        <span className="text-fg-muted">
          {s('cloud.until', {
            date: format.date(validUntil, 'dateTime'),
            price: format.usd(next),
            resolution,
          })}
        </span>
      )}
      <span className="text-fg-muted">
        {pricing.tax
          ? s('cloud.withTax', { percent: format.number(pricing.tax.percent) })
          : s('cloud.beforeTax')}
      </span>
    </span>
  );
}

/** Words of a version that name the build of a file and not the model: they start the part nobody needs in a name. */
const BUILD =
  /[-+](?:gguf|ggml|unet|hf|pt|openai|comfy|local|repack|resharded|lightx2v|\d+hz|(?:fp|bf|int)\d+|w\d+a\d+)(?![a-z\d]).*$/;
const PRECISION = /(?:^|[-+_])((?:i?q|fp|bf|int)\d+|w\d+a\d+)/;

/**
 * Short names for models without files, which nobody can choose: `Wan 2.2-i2v-a14b` for
 * `Wan 2.2-i2v-a14b-gguf-q5_k_m+lightx2v-4step`. Two builds of one model differ by their precision: `(q5)`, `(fp8)`.
 */
export function shortNames(names: readonly string[]): string[] {
  const short = names.map((name) => name.replace(BUILD, ''));
  return short.map((name, index) => {
    const precision = PRECISION.exec(names[index]!.slice(name.length))?.[1];
    return precision && short.indexOf(name) !== short.lastIndexOf(name) ? `${name} (${precision})` : name;
  });
}

function ModelCard({
  view,
  name,
  mode,
  selected,
  onSelect,
}: {
  view: ModelView;
  name: string;
  mode: CatalogMode;
  selected: boolean;
  onSelect?: (view: ModelView) => void;
}) {
  const { s, t, format } = useStudioI18n();
  const reasons = view.reasons.map((key) => s(key)).join(' · ');
  const isPicker = mode === 'picker';
  // A model that waits for its key or a limit can be chosen: the composer says what is missing and links to it.
  const choosable = isPicker && (view.available || view.cloud) && onSelect;
  const key = (
    <span className="block font-mono text-caption break-all text-fg-subtle">
      {view.key}
      {/* The keys of the registry already end with the version. */}
      {view.version && !view.key.endsWith(`@${view.version}`) ? `@${view.version}` : ''}
    </span>
  );
  const facts = (
    <span className="grid gap-0.5 text-caption text-fg-muted">
      {view.lastFrame !== null && (
        <span>{s(view.lastFrame ? 'catalog.lastFrameYes' : 'catalog.lastFrameNo')}</span>
      )}
      {view.imagesMax !== null && view.imagesMax > 0 && (
        // The model could take more than one job of our API can carry, and the composer stops at the same number.
        <span>
          {s('catalog.refs', { n: view.cloud ? Math.min(view.imagesMax, MAX_PICTURES) : view.imagesMax })}
        </span>
      )}
      {view.license && <span>{s('catalog.license', { license: view.license })}</span>}
      {view.commercialUse !== null && (
        <span>
          {s(view.commercialUse ? 'catalog.commercialYes' : 'catalog.commercialCheck')}
          {view.commercialCheckedAt
            ? ` · ${s('catalog.checkedAt', { date: format.date(view.commercialCheckedAt, 'date') })}`
            : ''}
        </span>
      )}
    </span>
  );
  const body = (
    <>
      <span className="flex items-start justify-between gap-2">
        <span className="min-w-0">
          <span className="block type-title-sm wrap-anywhere" dir="auto">
            {name}
          </span>
          {isPicker && !view.cloud && key}
        </span>
        {selected && <Check size={18} aria-label={s('model.selected')} className="shrink-0 text-accent" />}
      </span>
      <ModelBadges view={view} compact={!isPicker} />
      {view.cloud && <SellerPrices view={view} />}
      {reasons && (
        <span className="text-caption text-fg-muted" data-testid="studio-model-reason">
          {reasons}
        </span>
      )}
      {!isPicker && (
        <details className="group/more" data-testid="studio-model-more">
          <summary className="flex min-h-11 w-fit cursor-pointer list-none items-center gap-1.5 text-label-md text-fg-muted hover:text-fg [&::-webkit-details-marker]:hidden">
            {t('nav.more')}
            <ChevronDown size={16} aria-hidden className="shrink-0 group-open/more:rotate-180" />
          </summary>
          <div className="grid gap-1.5 pt-1">
            {key}
            {view.version && (
              <span className="text-caption text-fg-muted">
                {s('model.badge.pinned', { version: view.version })}
              </span>
            )}
            {facts}
          </div>
        </details>
      )}
    </>
  );
  const frame = clsx(
    'grid w-full grid-cols-1 gap-2 rounded-card border p-3 text-start',
    selected ? 'border-accent bg-surface-2' : 'border-line bg-surface-1',
    !view.available && !view.cloud && 'opacity-70',
  );
  if (isPicker) {
    return (
      <button
        type="button"
        className={clsx(frame, choosable && 'hover:bg-surface-2')}
        disabled={!choosable}
        aria-pressed={selected}
        // The name of a cloud model is its whole card: which seller it is and what it costs belong to the choice.
        aria-label={view.cloud ? undefined : `${name} ${view.key}${reasons ? ` · ${reasons}` : ''}`}
        onClick={() => choosable && onSelect?.(view)}
        data-testid="studio-model-option"
      >
        {body}
      </button>
    );
  }
  return (
    <article className={frame} data-testid="studio-model-card">
      {body}
    </article>
  );
}

export interface ModelCatalogProps {
  mode: CatalogMode;
  /** Picker: the task of the composer's mode. Catalogue: the first task tab. */
  taskType?: AiTaskType;
  projectId?: string;
  /** Picker only. */
  selectedId?: string | null;
  onSelect?: (view: ModelView) => void;
}

export function ModelCatalog({
  mode,
  taskType = 'VIDEO_GENERATION',
  projectId,
  selectedId,
  onSelect,
}: ModelCatalogProps) {
  const { s } = useStudioI18n();
  const { can } = useSession();
  const [task, setTask] = useState<AiTaskType>(taskType);
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState<ReadonlySet<Filter>>(new Set());
  const current = mode === 'picker' ? taskType : task;
  const { views, loading, error, refetch } = useModelViews(current, projectId);

  const shown = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return views.filter((view) => {
      if (needle && !`${view.name} ${view.key} ${view.providerName}`.toLowerCase().includes(needle))
        return false;
      if (filters.has('available') && !view.available) return false;
      if (filters.has('paid') && !view.paid) return false;
      if (filters.has('notInstalled') && view.group !== 'notInstalled') return false;
      return true;
    });
  }, [views, search, filters]);
  const groups = groupModels(shown).map(({ group, items }) => {
    const names = items.map(({ name }) => name);
    return { group, items, names: group === 'notInstalled' ? shortNames(names) : names };
  });
  const recommended = views.find((view) => view.recommended && !isMock(view));

  const toggle = (filter: Filter) =>
    setFilters((now) => {
      const next = new Set(now);
      if (next.has(filter)) next.delete(filter);
      else next.add(filter);
      return next;
    });

  const list = loading ? (
    <LoadingRegion className="grid gap-3">
      <Skeleton shape="stat" />
      <Skeleton shape="stat" />
    </LoadingRegion>
  ) : error ? (
    <ErrorState error={error} onRetry={refetch} />
  ) : groups.length === 0 ? (
    <EmptyState variant="no-results" title={s('model.empty')} body={s('model.emptyBody')} compact />
  ) : (
    <div className="grid grid-cols-1 gap-5">
      {groups.map(({ group, items, names }) => {
        const title = (
          <h3 id={`studio-group-${group}`} className="inline type-title-sm text-fg-muted">
            {s(GROUP_KEY[group])}
          </h3>
        );
        const cards = (
          <div
            className={clsx(
              'mt-2 grid grid-cols-1 gap-2',
              mode !== 'picker' && 'sm:grid-cols-2 xl:grid-cols-3',
            )}
          >
            {items.map((view, index) => (
              <ModelCard
                key={view.modelId}
                view={view}
                name={names[index]!}
                mode={mode}
                selected={view.modelId === selectedId}
                {...(onSelect ? { onSelect } : {})}
              />
            ))}
          </div>
        );
        return (
          <section
            key={group}
            aria-labelledby={`studio-group-${group}`}
            data-testid={`studio-model-group-${group}`}
          >
            {/* None of these can be chosen, so they do not make the list longer. */}
            {mode === 'picker' && group === 'notInstalled' ? (
              <details>
                <summary className="cursor-pointer py-3">{title}</summary>
                {cards}
              </details>
            ) : (
              <>
                {title}
                {cards}
              </>
            )}
          </section>
        );
      })}
    </div>
  );

  if (mode === 'picker') return <div data-testid="studio-model-catalog">{list}</div>;

  return (
    <div className="grid gap-4" data-testid="studio-model-catalog">
      {(mode === 'admin' || can('ai.registry.read')) && <ProviderStrip />}
      <Tabs
        variant="pill"
        label={s('catalog.tasks')}
        value={task}
        onChange={(id) => setTask(id as AiTaskType)}
        items={TASKS.map(({ id, key }) => ({ id, label: s(key) }))}
      />
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-56 flex-1">
          <Input
            type="search"
            icon={Search}
            value={search}
            onChange={setSearch}
            ariaLabel={s('catalog.search')}
            placeholder={s('catalog.search')}
          />
        </div>
        <Chip
          label={s('catalog.filter.available')}
          selected={filters.has('available')}
          onClick={() => toggle('available')}
        />
        <Chip
          label={s('catalog.filter.paid')}
          selected={filters.has('paid')}
          onClick={() => toggle('paid')}
        />
        <Chip
          label={s('catalog.filter.notInstalled')}
          selected={filters.has('notInstalled')}
          onClick={() => toggle('notInstalled')}
        />
      </div>
      {recommended && (
        <p className="text-body-sm text-fg-muted" data-testid="studio-model-recommended">
          {s('catalog.recommended', { model: recommended.name })}
        </p>
      )}
      {list}
    </div>
  );
}
