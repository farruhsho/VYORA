'use client';

import { useState } from 'react';
import { CoinBalance } from '@/components/media/CoinBalance';
import { ContinueWatchingCard } from '@/components/media/ContinueWatchingCard';
import { EpisodeTile } from '@/components/media/EpisodeTile';
import { CoinPrice, MoneyPrice } from '@/components/media/PriceTag';
import { Rail } from '@/components/media/Rail';
import { SeriesPoster } from '@/components/media/SeriesPoster';
import { HomeHeroes } from '@/features/discover/HomeHeroes';
import { useI18n } from '@/i18n/provider';
import { episodes, seriesCards } from './fixtures';
import { Row, Section } from './Section';
import type { KitText } from './strings';

const WALLET = {
  status: 'ACTIVE',
  balance: 120,
  purchased: 100,
  bonus: 20,
  debt: 0,
  nextExpiry: { coins: 20, expiresAt: '2027-01-10T00:00:00.000Z' },
} as const;

export function Content({ text }: { text: KitText }) {
  const { format } = useI18n();
  const cards = seriesCards(text);
  const list = episodes(text, 12);
  const [current, setCurrent] = useState(4);
  const [removed, setRemoved] = useState(false);
  return (
    <Section id="content" title={text.content}>
      <HomeHeroes
        heroes={[cards[3], cards[1]].map((series) => ({ series, tagline: null, trailer: null }))}
      />
      <Rail title={text.railNew} seeAllHref="#content">
        {[...cards, ...cards.map((card) => ({ ...card, id: `${card.id}-b` }))].map((card) => (
          <SeriesPoster key={card.id} series={card} href="#content" />
        ))}
      </Rail>
      <Rail title={text.railTop}>
        {cards.map((card, index) => (
          <SeriesPoster key={card.id} series={card} rank={index + 1} href="#content" />
        ))}
      </Rail>
      <Rail title={text.continueWatching}>
        {!removed && (
          <ContinueWatchingCard
            href="#player"
            onRemove={() => setRemoved(true)}
            item={{
              series: cards[0],
              episode: list[3],
              resume: {
                episodeId: list[3].id,
                number: 4,
                positionMs: 41_000,
                durationMs: 97_000,
                reason: 'CONTINUE',
              },
              access: list[3].access,
            }}
          />
        )}
        <ContinueWatchingCard
          href="#player"
          item={{
            series: cards[1],
            episode: list[6],
            resume: {
              episodeId: list[6].id,
              number: 7,
              positionMs: 0,
              durationMs: 97_000,
              reason: 'NEXT_EPISODE',
            },
            access: list[6].access,
          }}
        />
      </Rail>
      <div className="grid max-w-190 grid-cols-4 gap-0.5 px-4 md:grid-cols-6 md:px-8">
        {list.slice(2, 8).map((episode) => (
          <EpisodeTile
            key={episode.id}
            episode={episode}
            isCurrent={episode.number === current}
            onSelect={() => setCurrent(episode.number)}
          />
        ))}
      </div>
      <div className="grid max-w-190 px-4 md:px-8">
        {list.slice(3, 8).map((episode) => (
          <EpisodeTile
            key={episode.id}
            episode={episode}
            variant="list"
            isCurrent={episode.number === current}
            onSelect={() => setCurrent(episode.number)}
          />
        ))}
      </div>
      <div className="grid max-w-190 px-4 md:px-8">
        {cards.slice(0, 2).map((card) => (
          <SeriesPoster key={card.id} series={card} variant="row" href="#content" />
        ))}
      </div>
      <Row>
        <CoinBalance wallet={WALLET} href="#content" />
        <CoinBalance wallet={undefined} />
        <CoinBalance wallet={undefined} error onRetry={() => {}} />
        <CoinPrice amount={30} />
        <MoneyPrice display={format.money({ amountMinor: 49_900, currency: 'KGS' })} />
      </Row>
      <div className="px-4 md:px-8">
        <CoinBalance wallet={WALLET} variant="header" />
      </div>
    </Section>
  );
}
