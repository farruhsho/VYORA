'use client';

import { LanguageMenu } from '@/components/shell/LanguageMenu';
import { Banner } from '@/components/ui/Banner';
import { SITE } from '@/config/site';
import { Content } from './Content';
import { Controls } from './Controls';
import { PlayerDemo } from './PlayerDemo';
import { Overlays } from './Overlays';
import { Shells, Staff } from './Staff';
import { Section } from './Section';
import { VideoStudio } from './VideoStudio';
import type { KitText } from './strings';

const COLOURS = [
  ['surface.base', 'bg-base'],
  ['surface.1', 'bg-surface-1'],
  ['surface.2', 'bg-surface-2'],
  ['surface.3', 'bg-surface-3'],
  ['accent', 'bg-accent'],
  ['coin', 'bg-coin'],
  ['premium', 'bg-premium'],
  ['like', 'bg-like'],
  ['ai', 'bg-ai'],
  ['success', 'bg-success'],
  ['warning', 'bg-warning'],
  ['danger', 'bg-danger'],
  ['info', 'bg-info'],
] as const;
const ROLES = [
  ['display-xl', 'type-display-xl'],
  ['display-lg', 'type-display-lg'],
  ['headline-lg', 'type-headline-lg'],
  ['headline-md', 'type-headline-md'],
  ['title-lg', 'type-title-lg'],
  ['body-lg', 'type-body-lg'],
  ['body-md', 'type-body-md'],
  ['label-lg', 'type-label-lg'],
  ['caption', 'type-caption'],
] as const;
/** One line per script, to see the fallbacks of every family. */
const SCRIPTS = [
  ['ru', 'Тайна старого письма'],
  ['ky', 'Өткөндүн сыры жана үмүт'],
  ['ar', 'سرّ الرسالة القديمة'],
  ['hi', 'पुराने पत्र का रहस्य'],
  ['zh-Hans', '旧信的秘密'],
  ['ja', '古い手紙の秘密'],
  ['ko', '오래된 편지의 비밀'],
] as const;

export function Kit({ text, hasMedia }: { text: KitText; hasMedia: boolean }) {
  return (
    <>
      <header className="flex items-start justify-between gap-4 px-4 py-8 md:px-8">
        <div>
          <p className="text-label-lg text-fg-muted">{SITE.name}</p>
          <h1 className="mt-1 type-display-lg">{text.title}</h1>
          <p className="mt-2 text-body-md text-fg-muted">{text.lead}</p>
        </div>
        <LanguageMenu />
      </header>
      {!hasMedia && (
        <div className="px-4 pb-8 md:px-8">
          <Banner variant="warning" body={text.mediaMissing} />
        </div>
      )}
      <main id="main" tabIndex={-1}>
        <Content text={text} />
        <PlayerDemo text={text} />
        <Section id="type" title={text.type}>
          <div className="grid gap-4 px-4 md:px-8">
            {ROLES.map(([name, className]) => (
              <div key={name} className="grid gap-1 md:grid-cols-[9rem_1fr] md:items-baseline">
                <span className="type-mono-md text-fg-subtle">{name}</span>
                <span className={className}>{text.series[0]}</span>
              </div>
            ))}
            <ul className="mt-4 grid gap-x-8 gap-y-4 sm:grid-cols-2 lg:grid-cols-4">
              {SCRIPTS.map(([lang, sample]) => (
                <li key={lang} lang={lang} dir="auto">
                  <p className="type-headline-md">{sample}</p>
                  <p className="text-body-md text-fg-muted">{sample}</p>
                </li>
              ))}
            </ul>
          </div>
        </Section>
        <Section id="colour" title={text.colour}>
          <ul className="grid grid-cols-3 gap-3 px-4 sm:grid-cols-5 md:px-8 lg:grid-cols-7">
            {COLOURS.map(([name, className]) => (
              <li key={name}>
                <span className={`block h-16 rounded-card border border-line-subtle ${className}`} />
                <span className="mt-1 block type-mono-md text-fg-subtle">{name}</span>
              </li>
            ))}
          </ul>
        </Section>
        <Controls text={text} />
        <Overlays text={text} />
        <Staff text={text} />
        <Shells text={text} />
        <VideoStudio />
      </main>
    </>
  );
}
