'use client';

import type { PlaybackGrant, ReportCategory } from '@platform/contracts';
import { engagementRoutes } from '@platform/contracts/dist/routes/engagement.routes';
import { useMutation } from '@tanstack/react-query';
import {
  ArrowLeft,
  Captions,
  Check,
  ChevronRight,
  Download,
  Gauge,
  Languages,
  ListVideo,
  MessageSquareWarning,
  PictureInPicture2,
  Send,
  Sparkles,
  type LucideIcon,
} from 'lucide-react';
import { clsx } from 'clsx';
import { useEffect, useEffectEvent, useId, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { Sheet } from '@/components/ui/Sheet';
import { useToast } from '@/components/ui/Toast';
import { routes } from '@/config/routes';
import { givesAccess, planOf } from '@/features/premium/plans';
import { useEntitlements, usePlans } from '@/features/store/queries';
import { localeFromCode } from '@/i18n/locales';
import { useI18n } from '@/i18n/provider';
import { apiFor } from '@/lib/api/client';
import { useSession } from '@/lib/session/provider';
import { SPEEDS } from './usePlayerSettings';

const api = apiFor({ engagement: engagementRoutes });

type View =
  'main' | 'speed' | 'audio' | 'subtitles' | 'quality' | 'feedback' | 'link' | 'vipDownload' | 'vipQuality';

export type MenuGrant = Pick<PlaybackGrant, 'audioTracks' | 'subtitleTracks' | 'qualities' | 'maxHeight'>;

export interface PlayerMenuProps {
  open: boolean;
  onClose: () => void;
  /** Null while the episode has no grant: only what needs no video is offered. */
  grant: MenuGrant | null;
  episodeId: string;
  /** Title and address for sharing. */
  shareTitle: string;
  shareUrl: string;
  rate: number;
  /** 2x is held by the gesture at the edge of the picture: the speed row says so. */
  rateLocked?: boolean;
  /** Also ends a 2x locked by the gesture. */
  onRateChange: (rate: number) => void;
  audioTrackId: string | null;
  onAudioChange: (id: string) => void;
  subtitleTrackId: string | null;
  onSubtitleChange: (id: string | null) => void;
  maxHeight: number | null;
  onMaxHeightChange: (height: number | null) => void;
  /** The next episode starts by itself after a 3-second countdown. */
  autoplay: boolean;
  onAutoplayChange: (on: boolean) => void;
  /** Undefined: the browser has no small window, and the row is not shown. */
  onPictureInPicture?: () => void;
  /**
   * EpisodeStage wires it to playback.createEpisodeDownload (features/downloads), which saves the MP4. Without it a
   * person with downloads in the plan is told that they are coming; no file is ever pretended.
   */
  onDownload?: (episodeId: string) => void;
  /** Rows the screen adds at the end, for example "Not interested" in the feed. */
  extra?: ReactNode;
}

/**
 * The "more" sheet of the player, as in a feed of short videos: speed, dub, subtitles, quality, download, share, the
 * small window and feedback. Each row says its current value; a row opens its own list in the same sheet.
 */
export function PlayerMenu(props: PlayerMenuProps) {
  const { open, onClose, grant } = props;
  const { t, format, path } = useI18n();
  const toast = useToast();
  const [view, setView] = useState<View>('main');
  const [vipHeight, setVipHeight] = useState(0);
  const [askedDownload, setAskedDownload] = useState(false);
  // Every opening starts at the list of settings.
  const [wasOpen, setWasOpen] = useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (open) setView('main');
  }

  const language = (code: string, label: string) => localeFromCode(code)?.endonym ?? label;
  const audio = grant?.audioTracks ?? [];
  const subtitles = grant?.subtitleTracks ?? [];
  const qualities = [...(grant?.qualities ?? [])].sort((a, b) => b.height - a.height);
  const currentAudio = audio.find((track) => track.id === props.audioTrackId);
  const currentSubtitles = subtitles.find((track) => track.id === props.subtitleTrackId);
  const speed = (rate: number) => t('player.speedValue', { rate: format.number(rate) });
  const height = (value: number) => t('player.qualityValue', { height: value });
  const close = () => {
    setView('main');
    onClose();
  };

  const decideDownload = (allowed: boolean) => {
    setAskedDownload(false);
    if (!allowed) return setView('vipDownload');
    close();
    if (props.onDownload) props.onDownload(props.episodeId);
    else toast.show({ message: t('player.downloadSoon') });
  };

  const share = async () => {
    const url = new URL(props.shareUrl, window.location.origin).href;
    // The share sheet of the system and the clipboard need a secure address; on plain http only the link is shown.
    if (typeof navigator.share === 'function' && window.isSecureContext) {
      try {
        await navigator.share({ title: props.shareTitle, url });
        return close();
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return;
      }
    }
    if (navigator.clipboard && window.isSecureContext) {
      try {
        await navigator.clipboard.writeText(url);
        toast.show({ variant: 'success', message: t('player.linkCopied') });
        return close();
      } catch {
        // The link is shown below.
      }
    }
    setView('link');
  };

  const back = (title: string) => (
    <button
      type="button"
      onClick={() => setView('main')}
      className="-mx-2 mb-1 flex min-h-11 items-center gap-2 rounded-control px-2 text-label-lg text-fg-muted hover:bg-hover"
      data-testid="app-menu-back"
    >
      <ArrowLeft size={18} strokeWidth={1.75} className="flip-rtl" aria-hidden />
      {title}
    </button>
  );

  let body: ReactNode;
  let title = t('player.settings');
  let footer: ReactNode;
  switch (view) {
    case 'speed':
      body = (
        <>
          {back(t('player.speed'))}
          <Choices
            label={t('player.speed')}
            value={props.rateLocked ? null : String(props.rate)}
            options={SPEEDS.map((rate) => ({ value: String(rate), label: speed(rate) }))}
            onChange={(value) => {
              props.onRateChange(Number(value));
              setView('main');
            }}
          />
        </>
      );
      break;
    case 'audio':
      body = (
        <>
          {back(t('player.dub'))}
          <Choices
            label={t('player.dub')}
            value={props.audioTrackId}
            options={audio.map((track) => ({
              value: track.id,
              label: language(track.languageCode, track.label),
              lang: track.languageCode,
              note: track.isAiVoice ? t('common.aiVoice') : undefined,
            }))}
            onChange={(value) => {
              props.onAudioChange(value);
              setView('main');
            }}
          />
        </>
      );
      break;
    case 'subtitles':
      body = (
        <>
          {back(t('player.captions'))}
          <Choices
            label={t('player.captions')}
            value={props.subtitleTrackId ?? 'off'}
            options={[
              { value: 'off', label: t('player.captionsOffShort') },
              ...subtitles.map((track) => ({
                value: track.id,
                label: language(track.languageCode, track.label),
                lang: track.languageCode,
                note: track.isMachineTranslated ? t('common.autoTranslated') : undefined,
              })),
            ]}
            onChange={(value) => {
              props.onSubtitleChange(value === 'off' ? null : value);
              setView('main');
            }}
          />
        </>
      );
      break;
    case 'quality':
      body = (
        <>
          {back(t('player.quality'))}
          <Choices
            label={t('player.quality')}
            value={props.maxHeight === null ? 'auto' : String(props.maxHeight)}
            options={[
              { value: 'auto', label: t('player.qualityAuto') },
              ...qualities.map((quality) => ({
                value: String(quality.height),
                label: height(quality.height),
                vip: quality.requiresPremium,
              })),
            ]}
            onChange={(value) => {
              const chosen = qualities.find((quality) => String(quality.height) === value);
              // A rendition above the plan is not in the manifest: it is offered with VIP, never switched to.
              if (chosen?.requiresPremium) {
                setVipHeight(chosen.height);
                return setView('vipQuality');
              }
              props.onMaxHeightChange(chosen ? chosen.height : null);
              setView('main');
            }}
          />
        </>
      );
      break;
    case 'vipDownload':
    case 'vipQuality':
      title =
        view === 'vipDownload'
          ? t('player.downloadVipTitle')
          : t('player.qualityVipTitle', { height: vipHeight });
      body = (
        <>
          {back(t('common.back'))}
          <p className="text-body-md text-fg-muted" data-testid="app-menu-vip">
            {view === 'vipDownload'
              ? t('player.downloadVipBody')
              : t('player.qualityVipBody', { height: vipHeight, max: grant?.maxHeight ?? 0 })}
          </p>
        </>
      );
      footer = (
        <Button
          variant="premium"
          size="lg"
          fullWidth
          label={t('player.vipAction')}
          href={path(routes.premium)}
        />
      );
      break;
    case 'link':
      title = t('player.shareLinkTitle');
      body = (
        <>
          {back(t('common.back'))}
          <LinkField url={new URL(props.shareUrl, window.location.origin).href} />
        </>
      );
      break;
    case 'feedback':
      title = t('player.feedbackTitle');
      body = (
        <>
          {back(t('common.back'))}
          <Feedback episodeId={props.episodeId} onSent={close} />
        </>
      );
      break;
    default:
      body = (
        <div className="-mx-2 grid" data-testid="app-player-menu-rows">
          <Row
            icon={Gauge}
            label={t('player.speed')}
            value={props.rateLocked ? t('player.speedLocked') : speed(props.rate)}
            onClick={() => setView('speed')}
            testId="app-menu-speed"
          />
          {audio.length > 1 && (
            <Row
              icon={Languages}
              label={t('player.dub')}
              value={currentAudio ? language(currentAudio.languageCode, currentAudio.label) : undefined}
              onClick={() => setView('audio')}
              testId="app-menu-audio"
            />
          )}
          {subtitles.length > 0 && (
            <Row
              icon={Captions}
              label={t('player.captions')}
              value={
                currentSubtitles
                  ? language(currentSubtitles.languageCode, currentSubtitles.label)
                  : t('player.captionsOffShort')
              }
              onClick={() => setView('subtitles')}
              testId="app-menu-subtitles"
            />
          )}
          {qualities.length > 0 && (
            <Row
              icon={Sparkles}
              label={t('player.quality')}
              value={props.maxHeight === null ? t('player.qualityAuto') : height(props.maxHeight)}
              onClick={() => setView('quality')}
              testId="app-menu-quality"
            />
          )}
          <button
            type="button"
            role="switch"
            aria-checked={props.autoplay}
            onClick={() => props.onAutoplayChange(!props.autoplay)}
            className="flex min-h-12 items-center gap-3 rounded-control px-2 text-start text-body-md hover:bg-hover"
            data-testid="app-menu-autoplay"
          >
            <ListVideo size={20} strokeWidth={1.75} className="shrink-0 text-fg-muted" aria-hidden />
            <span className="min-w-0 flex-1 truncate">{t('player.autoAdvance')}</span>
            <span
              aria-hidden
              className={clsx(
                'relative h-6 w-10 shrink-0 rounded-full transition-colors duration-(--vy-duration-fast)',
                props.autoplay ? 'bg-accent' : 'bg-surface-3',
              )}
            >
              <span
                className={clsx(
                  'absolute top-0.5 size-5 rounded-full bg-white shadow-e1 transition-[inset-inline-start] duration-(--vy-duration-fast)',
                  props.autoplay ? 'start-[1.125rem]' : 'start-0.5',
                )}
              />
            </span>
          </button>
          <Row
            icon={Download}
            label={t('player.download')}
            vip
            busy={askedDownload}
            onClick={() => setAskedDownload(true)}
            testId="app-menu-download"
          />
          <Row icon={Send} label={t('player.share')} onClick={() => void share()} testId="app-menu-share" />
          {props.onPictureInPicture && (
            <Row
              icon={PictureInPicture2}
              label={t('player.pictureInPicture')}
              onClick={() => {
                close();
                props.onPictureInPicture?.();
              }}
              testId="app-menu-pip"
            />
          )}
          <Row
            icon={MessageSquareWarning}
            label={t('player.feedback')}
            onClick={() => setView('feedback')}
            testId="app-menu-feedback"
          />
          {props.extra}
        </div>
      );
  }

  return (
    <Sheet open={open} onClose={close} title={title} media testId="app-player-menu" footer={footer}>
      <div className="media-compact">{body}</div>
      {askedDownload && <ResolveDownloads onAnswer={decideDownload} />}
    </Sheet>
  );
}

/** One row of the menu: icon, name, current value. */
export function Row({
  icon: Icon,
  label,
  value,
  vip,
  busy,
  onClick,
  testId,
}: {
  icon: LucideIcon;
  label: string;
  value?: string;
  vip?: boolean;
  busy?: boolean;
  onClick: () => void;
  testId?: string;
}) {
  const { t } = useI18n();
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy}
      aria-busy={busy || undefined}
      className="flex min-h-12 items-center gap-3 rounded-control px-2 text-start text-body-md hover:bg-hover disabled:opacity-60"
      data-testid={testId}
    >
      <Icon size={20} strokeWidth={1.75} className="shrink-0 text-fg-muted" aria-hidden />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {vip && <VipMark label={t('player.vip')} />}
      {value && <span className="shrink-0 text-body-sm text-fg-muted">{value}</span>}
      {value !== undefined && (
        <ChevronRight size={16} strokeWidth={2} className="flip-rtl shrink-0 text-fg-subtle" aria-hidden />
      )}
    </button>
  );
}

function VipMark({ label }: { label: string }) {
  return (
    <span className="shrink-0 rounded-badge bg-premium/16 px-1.5 text-label-md font-semibold text-premium">
      {label}
    </span>
  );
}

/** A list of choices: one radio group, the chosen one with a tick. */
function Choices({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string | null;
  options: { value: string; label: string; lang?: string; note?: string; vip?: boolean }[];
  onChange: (value: string) => void;
}) {
  const { t } = useI18n();
  return (
    <div role="radiogroup" aria-label={label} className="-mx-2 grid">
      {options.map((option) => {
        const on = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(option.value)}
            className={clsx(
              'flex min-h-12 items-center gap-3 rounded-control px-2 text-start text-body-md hover:bg-hover',
              on && 'font-semibold',
            )}
            data-testid={`app-menu-option-${option.value}`}
          >
            <span className="grid w-5 shrink-0 place-items-center" aria-hidden>
              {on && <Check size={18} strokeWidth={2.25} />}
            </span>
            <span className="min-w-0 flex-1 truncate" lang={option.lang}>
              {option.label}
            </span>
            {option.note && <span className="shrink-0 text-body-sm text-fg-muted">{option.note}</span>}
            {option.vip && <VipMark label={t('player.vip')} />}
          </button>
        );
      })}
    </div>
  );
}

/** The link in a field that selects itself: where neither the share sheet nor the clipboard is allowed (plain http). */
function LinkField({ url }: { url: string }) {
  const { t } = useI18n();
  const id = useId();
  return (
    <div className="grid gap-2">
      <label htmlFor={id} className="text-body-md text-fg-muted">
        {t('player.shareLinkBody')}
      </label>
      <input
        id={id}
        readOnly
        value={url}
        onFocus={(event) => event.currentTarget.select()}
        className="min-h-11 w-full rounded-control border border-line bg-surface-1 px-3 text-body-md"
        data-testid="app-menu-link"
        dir="ltr"
      />
    </div>
  );
}

const REASONS: {
  category: ReportCategory;
  label: `player.${'reasonQuality' | 'reasonSubtitles' | 'reasonInappropriate' | 'reasonCopyright' | 'reasonOther'}`;
}[] = [
  { category: 'QUALITY', label: 'player.reasonQuality' },
  { category: 'OTHER', label: 'player.reasonSubtitles' },
  { category: 'SEXUAL_BEYOND_RATING', label: 'player.reasonInappropriate' },
  { category: 'COPYRIGHT', label: 'player.reasonCopyright' },
  { category: 'OTHER', label: 'player.reasonOther' },
];

/** A report about the episode: reason chips and an optional text, sent to `POST /reports` (SOC-004). */
function Feedback({ episodeId, onSent }: { episodeId: string; onSent: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const id = useId();
  const [reason, setReason] = useState<number | null>(null);
  const [text, setText] = useState('');
  const send = useMutation({
    mutationFn: () => {
      const chosen = REASONS[reason ?? 0]!;
      // "Subtitles or dub" has no category of its own: its words go first in the text.
      const words = [chosen.label === 'player.reasonSubtitles' ? t(chosen.label) : '', text.trim()]
        .filter(Boolean)
        .join('. ');
      return api.engagement.createReport({
        body: {
          targetType: 'EPISODE',
          targetId: episodeId,
          category: chosen.category,
          ...(words ? { description: words.slice(0, 2000) } : {}),
        },
      });
    },
    onSuccess: () => {
      toast.show({ variant: 'success', message: t('player.feedbackSent') });
      onSent();
    },
    onError: () => toast.show({ variant: 'error', message: t('player.feedbackFailed') }),
  });
  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (reason !== null) send.mutate();
      }}
      data-testid="app-menu-feedback-form"
    >
      <div role="group" aria-label={t('player.feedbackTitle')} className="flex flex-wrap gap-2">
        {REASONS.map((item, index) => (
          <Chip
            key={item.label}
            label={t(item.label)}
            selected={reason === index}
            onClick={() => setReason(index)}
          />
        ))}
      </div>
      <div className="grid gap-1.5">
        <label htmlFor={id} className="text-body-sm text-fg-muted">
          {t('player.feedbackText')}
        </label>
        <textarea
          id={id}
          value={text}
          maxLength={2000}
          rows={3}
          onChange={(event) => setText(event.target.value)}
          className="w-full rounded-control border border-line bg-surface-1 px-3 py-2 text-body-md"
        />
      </div>
      <Button
        type="submit"
        variant="primary"
        size="lg"
        fullWidth
        label={t('player.feedbackSend')}
        disabled={reason === null}
        loading={send.isPending}
      />
    </form>
  );
}

/**
 * Whether a plan of this person includes downloads (`PlanBenefits.downloadsAllowed`). Undefined while it is not known.
 * A guest has no plan.
 */
export function useDownloadsAllowed(): boolean | undefined {
  const { status } = useSession();
  const entitlements = useEntitlements();
  const plans = usePlans();
  if (status === 'guest') return false;
  if (!entitlements.data || !plans.data) return undefined;
  return entitlements.data.items
    .filter(givesAccess)
    .some((item) => planOf(item, plans.data.items)?.benefits.downloadsAllowed === true);
}

/** Asks for the plans only after the tap on "Download", not for every episode of the feed, and answers once. */
function ResolveDownloads({ onAnswer }: { onAnswer: (allowed: boolean) => void }) {
  const allowed = useDownloadsAllowed();
  const answer = useEffectEvent(onAnswer);
  useEffect(() => {
    if (allowed !== undefined) answer(allowed);
  }, [allowed]);
  return null;
}
