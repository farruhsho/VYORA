'use client';

import { Bell, Bookmark, Download, Heart, Plus, Share2, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { Checkbox, RadioGroup, Switch } from '@/components/ui/Choice';
import { Chip } from '@/components/ui/Chip';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { FormField } from '@/components/ui/FormField';
import { IconButton } from '@/components/ui/IconButton';
import { Input } from '@/components/ui/Input';
import { LoadMore } from '@/components/ui/Pagination';
import { SearchBar } from '@/components/ui/SearchBar';
import { Select } from '@/components/ui/Select';
import { Skeleton } from '@/components/ui/Skeleton';
import { Spinner } from '@/components/ui/Spinner';
import { Tabs } from '@/components/ui/Tabs';
import { useToast } from '@/components/ui/Toast';
import { Tooltip } from '@/components/ui/Tooltip';
import { useI18n } from '@/i18n/provider';
import { ApiError } from '@/lib/api/errors';
import { Row, Section } from './Section';
import type { KitText } from './strings';

const example503 = new ApiError({
  status: 503,
  code: 'SERVICE_UNAVAILABLE',
  message: 'example',
  requestId: 'kit-9f2c41',
  routeId: 'kit',
});

export function Controls({ text }: { text: KitText }) {
  return (
    <>
      <Buttons text={text} />
      <Forms text={text} />
      <Feedback text={text} />
      <States text={text} />
      <Navigation text={text} />
    </>
  );
}

function Buttons({ text }: { text: KitText }) {
  const { t, format } = useI18n();
  const [liked, setLiked] = useState(true);
  const likes = liked ? 12_401 : 12_400;
  return (
    <Section id="buttons" title={text.buttons}>
      <Row>
        <Button label={text.watch} variant="primary" />
        <Button label={text.addToList} iconStart={Plus} />
        <Button label={t('common.cancel')} variant="ghost" />
        <Button label={text.delete} variant="danger" />
        <Button label={t('access.getPremium')} variant="premium" />
        <Button label={t('common.seeAll')} variant="link" />
      </Row>
      <Row>
        <Button label={text.watch} size="sm" />
        <Button label={text.watch} size="lg" />
        <Button label={text.watch} variant="primary" loading />
        <Button label={text.watch} variant="primary" disabled />
      </Row>
      <Row>
        <Tooltip text={t('nav.notifications')}>
          <IconButton icon={Bell} label={t('nav.notifications')} badge />
        </Tooltip>
        <IconButton icon={Bookmark} label={t('player.save')} variant="tonal" />
        <IconButton icon={Trash2} label={text.delete} disabled />
        <IconButton icon={Download} label={t('common.loading')} loading />
        <IconButton
          icon={Heart}
          label={t('player.like')}
          variant="rail"
          selected={liked}
          selectedClassName="text-like"
          count={format.compact(likes)}
          countLabel={t('player.likes', { n: likes })}
          onClick={() => setLiked(!liked)}
        />
        <IconButton icon={Share2} label={t('player.share')} variant="rail" caption={t('player.share')} />
      </Row>
    </Section>
  );
}

function Forms({ text }: { text: KitText }) {
  const { t } = useI18n();
  const [name, setName] = useState('');
  const [notes, setNotes] = useState('');
  const [password, setPassword] = useState('');
  const [genre, setGenre] = useState('0');
  const [country, setCountry] = useState('');
  const [autoplay, setAutoplay] = useState(true);
  const [tips, setTips] = useState(false);
  const [quality, setQuality] = useState('0');
  const [search, setSearch] = useState('');
  return (
    <Section id="forms" title={text.forms}>
      <div className="grid max-w-240 gap-6 px-4 md:grid-cols-2 md:px-8">
        <FormField
          label={text.name}
          helper={text.nameHelp}
          counter={{ current: name.length, max: 60 }}
          required
        >
          <Input value={name} onChange={setName} maxLength={60} />
        </FormField>
        <FormField label={text.name} error={text.nameError} required>
          <Input value="A" onChange={() => {}} />
        </FormField>
        <FormField label={t('common.showPassword')}>
          <Input type="password" value={password} onChange={setPassword} autoComplete="off" />
        </FormField>
        <FormField label={text.genre}>
          <Select
            value={genre}
            onChange={setGenre}
            options={text.genres.slice(0, 3).map((label, index) => ({ value: String(index), label }))}
          />
        </FormField>
        <FormField label={text.country}>
          <Select
            searchable
            value={country}
            onChange={setCountry}
            placeholder={text.country}
            options={text.countries.map((label) => ({ value: label, label }))}
          />
        </FormField>
        <FormField label={text.notes} helper={t('common.optional')}>
          <Input multiline value={notes} onChange={setNotes} />
        </FormField>
        <div>
          <Switch
            checked={autoplay}
            onChange={setAutoplay}
            label={text.autoplay}
            description={text.autoplayHelp}
          />
          <Checkbox checked={tips} onChange={setTips} label={text.tips} />
          <Checkbox checked={false} indeterminate onChange={() => {}} label={t('common.selectAll')} />
          <Switch checked disabled onChange={() => {}} label={text.autoplay} />
        </div>
        <RadioGroup
          label={text.quality}
          value={quality}
          onChange={setQuality}
          options={text.qualities.map((label, index) => ({ value: String(index), label }))}
        />
        <SearchBar placeholder={t('common.search')} value={search} onChange={setSearch} />
      </div>
    </Section>
  );
}

function Feedback({ text }: { text: KitText }) {
  const { t } = useI18n();
  const toast = useToast();
  const [chips, setChips] = useState<ReadonlySet<number>>(new Set([0]));
  const toggle = (index: number) => {
    const next = new Set(chips);
    if (!next.delete(index)) next.add(index);
    setChips(next);
  };
  return (
    <Section id="feedback" title={text.feedback}>
      <div className="grid max-w-240 gap-3 px-4 md:px-8">
        <Banner
          variant="warning"
          title={text.bannerTitle}
          body={text.bannerBody}
          action={{ label: t('common.continue') }}
          onDismiss={() => {}}
        />
        <Banner body={t('common.offlineBody')} />
        <Banner variant="danger" body={t('errors.PURCHASE_NOT_VERIFIED')} />
        <Banner variant="success" body={text.toastSaved} />
      </div>
      <Row>
        <Button
          variant="secondary"
          size="sm"
          label={text.toastSaved}
          testId="toast-saved"
          onClick={() =>
            toast.show({ message: text.toastSaved, action: { label: t('common.cancel'), onClick: () => {} } })
          }
        />
        <Button
          variant="secondary"
          size="sm"
          label={text.toastReward}
          onClick={() => toast.show({ message: text.toastReward, variant: 'reward' })}
        />
        <Button
          variant="secondary"
          size="sm"
          label={text.toastError}
          onClick={() => toast.show({ message: text.toastError, variant: 'error' })}
        />
      </Row>
      <Row>
        <Badge variant="new" label={t('access.new')} />
        <Badge variant="hot" label={t('access.hot')} />
        <Badge variant="free" label={t('access.free')} />
        <Badge variant="premium" label={t('access.premium')} />
        <Badge variant="ai" label={t('common.aiGenerated')} />
        <Badge variant="coin" label={t('common.coins', { n: 30 })} />
        <Badge label={t('common.original')} />
        <Badge variant="success" label={t('staff.success')} />
        <Badge variant="warning" label={t('staff.denied')} />
        <Badge variant="danger" label={t('staff.failed')} />
      </Row>
      <Row>
        {text.genres.slice(0, 3).map((label, index) => (
          <Chip
            key={label}
            label={label}
            count={index === 1 ? 12 : undefined}
            selected={chips.has(index)}
            onClick={() => toggle(index)}
          />
        ))}
        <Chip label={text.genres[4]} onRemove={() => {}} />
        <Avatar name="Nadia Orlova" />
        <Avatar name="Виктор" size="lg" />
        <Spinner label={t('common.loading')} />
      </Row>
    </Section>
  );
}

function States({ text }: { text: KitText }) {
  const { t } = useI18n();
  const frame = 'grid place-items-center rounded-card bg-surface-1';
  return (
    <Section id="states" title={text.states}>
      <div className="grid gap-4 px-4 md:grid-cols-2 md:px-8 lg:grid-cols-3">
        <div className={frame}>
          <EmptyState title={t('viewer.catalogEmptyTitle')} body={t('viewer.catalogEmptyBody')} />
        </div>
        <div className={frame}>
          <EmptyState
            variant="no-results"
            title={t('staff.auditEmptyTitle')}
            body={t('staff.auditEmptyBody')}
            action={{ label: t('staff.clearFilters'), variant: 'secondary' }}
          />
        </div>
        <div className={frame}>
          <EmptyState variant="offline" title={t('common.offlineTitle')} body={t('common.offlineBody')} />
        </div>
        <div className={frame}>
          <EmptyState
            variant="permission"
            title={t('common.forbiddenTitle')}
            body={t('common.forbiddenBody', { permission: 'finance.report.read' })}
          />
        </div>
        <div className={frame}>
          <ErrorState error={example503} onRetry={() => {}} />
        </div>
        <div className="grid content-center gap-3 rounded-card bg-surface-1 p-6">
          <Skeleton shape="title" />
          <Skeleton />
          <Skeleton className="w-3/4!" />
          <div className="grid grid-cols-3 gap-3">
            <Skeleton shape="poster" />
            <Skeleton shape="poster" />
            <Skeleton shape="poster" />
          </div>
        </div>
      </div>
    </Section>
  );
}

function Navigation({ text }: { text: KitText }) {
  const [tab, setTab] = useState('0');
  const [loaded, setLoaded] = useState(0);
  const tabs = text.genres.slice(0, 3).map((label, index) => ({ id: String(index), label }));
  return (
    <Section id="navigation" title={text.navigation}>
      <div className="grid max-w-240 gap-8 px-4 md:px-8">
        <Tabs label={text.genre} items={tabs} value={tab} onChange={setTab}>
          <p className="py-4 text-body-md text-fg-muted">{text.genres[Number(tab)]}</p>
        </Tabs>
        <Tabs label={text.quality} variant="segmented" items={tabs} value={tab} onChange={setTab} />
        <Tabs label={text.genre} variant="pill" items={tabs} value={tab} onChange={setTab} />
        <LoadMore
          auto={false}
          hasMore={loaded < 40}
          loading={false}
          loadedCount={loaded}
          onLoadMore={() => setLoaded(loaded + 20)}
        />
      </div>
    </Section>
  );
}
