'use client';

import type { SeriesDetails } from '@platform/contracts';
import type { ReactNode } from 'react';
import { MediaImage } from '@/components/media/MediaImage';
import { Badge } from '@/components/ui/Badge';
import { useI18n } from '@/i18n/provider';

/** "About": what the series tells, who is in it, its languages, and what was made with AI (BR-1336). */
export function SeriesDetailsPanel({ series }: { series: SeriesDetails }) {
  const { t, format } = useI18n();
  const { audio, subtitles } = series.languages;
  const ai = series.aiDisclosure;
  const made = [
    ai?.video && t('viewer.aiVideo'),
    ai?.audio && t('viewer.aiAudio'),
    ai?.translation && t('viewer.aiTranslation'),
  ].filter((line) => typeof line === 'string');

  return (
    <div className="grid gap-9 px-4 pt-6 md:px-8 lg:grid-cols-2 lg:gap-x-16">
      {series.synopsis && (
        <Part title={t('viewer.story')}>
          {series.tagline && (
            <p className="type-title-lg" lang={series.textLanguage} dir="auto">
              {series.tagline}
            </p>
          )}
          <p
            className="mt-2 max-w-reading text-body-lg whitespace-pre-line text-fg-muted"
            lang={series.textLanguage}
            dir="auto"
          >
            {series.synopsis}
          </p>
          {series.isTextMachineTranslated && (
            <p className="mt-2 text-body-sm text-fg-subtle">{t('viewer.textTranslated')}</p>
          )}
        </Part>
      )}

      <section id="languages" className="grid content-start gap-6 scroll-mt-20 sm:grid-cols-2">
        {audio.length > 0 && (
          <div>
            <h2 className="type-title-md">{t('player.audio')}</h2>
            <ul className="mt-3 grid gap-2.5 text-body-lg">
              {audio.map((language) => (
                <li key={language.code} className="flex flex-wrap items-center gap-2">
                  <bdi lang={language.code}>{language.nativeName}</bdi>
                  {language.isOriginal && <Badge label={t('common.original')} />}
                  {language.isAiVoice && <Badge variant="ai" label={t('common.aiVoice')} />}
                </li>
              ))}
            </ul>
          </div>
        )}
        {subtitles.length > 0 && (
          <div>
            <h2 className="type-title-md">{t('player.captions')}</h2>
            <ul className="mt-3 grid gap-2.5 text-body-lg">
              {subtitles.map((language) => (
                <li key={language.code} className="flex flex-wrap items-center gap-2">
                  <bdi lang={language.code}>{language.nativeName}</bdi>
                  {language.isMachineTranslated && <Badge variant="ai" label={t('common.autoTranslated')} />}
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {series.characters.length > 0 && (
        <Part title={t('viewer.characters')} wide>
          <ul className="no-scrollbar -mx-4 flex snap-x gap-3 overflow-x-auto px-4 md:-mx-8 md:gap-5 md:px-8">
            {series.characters.map((character) => (
              <li key={character.id} className="w-32 shrink-0 snap-start md:w-44">
                <span className="relative block aspect-poster overflow-hidden rounded-frame bg-surface-2">
                  <MediaImage
                    image={character.image}
                    alt=""
                    sizes="(min-width: 840px) 176px, 128px"
                    fallback={<span className="type-title-sm">{character.name}</span>}
                  />
                </span>
                <p className="mt-2 type-title-sm" dir="auto">
                  {character.name}
                </p>
                {character.description && (
                  <p className="mt-0.5 line-clamp-3 text-body-sm text-fg-muted" dir="auto">
                    {character.description}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </Part>
      )}

      {(made.length > 0 || series.isAiGenerated) && (
        <Part title={t('viewer.howMade')}>
          <ul className="grid gap-1.5 text-body-md text-fg-muted">
            {(made.length > 0 ? made : [t('common.aiGenerated')]).map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </Part>
      )}
      <Part title={t('viewer.release')}>
        <dl className="grid gap-1.5 text-body-md text-fg-muted">
          <div className="flex gap-2">
            <dt>{t('viewer.releasedOn')}</dt>
            <dd className="text-fg">{format.date(series.publishedAt)}</dd>
          </div>
          {series.nextEpisodeAt && (
            <div className="flex gap-2">
              <dt>{t('viewer.nextEpisodeOn')}</dt>
              <dd className="text-fg">{format.date(series.nextEpisodeAt, 'dayLong')}</dd>
            </div>
          )}
        </dl>
      </Part>
    </div>
  );
}

function Part({ title, wide, children }: { title: string; wide?: boolean; children: ReactNode }) {
  return (
    <section className={wide ? 'min-w-0 lg:col-span-2' : 'min-w-0'}>
      <h2 className="mb-3 type-title-md">{title}</h2>
      {children}
    </section>
  );
}
