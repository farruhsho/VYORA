import type { EpisodeDetails } from './catalog.types';
import { isNarrowing } from './episode-details';

const approved: EpisodeDetails = {
  kind: 'EPISODE',
  seasonNumber: 1,
  episodeNumber: 3,
  creditsStartMs: 55_000,
  title: 'The first call',
  synopsis: null,
  rating: 'AGE_13',
  countryRatings: { DE: 'AGE_16' },
  geo: { mode: 'BLOCK_LIST', countries: ['US'] },
  isAiGenerated: true,
  isSeriesAiGenerated: true,
  aiDisclosure: { video: true, audio: false, translation: false, label: 'Made with AI' },
};
const changed = (change: Partial<EpisodeDetails>): boolean =>
  isNarrowing(approved, { ...approved, ...change });

describe('a change of the details', () => {
  it('only takes viewers away with a stricter rating, fewer countries or more AI labels', () => {
    expect(changed({ rating: 'AGE_16' })).toBe(true);
    expect(changed({ countryRatings: { DE: 'AGE_18', KG: 'AGE_16' } })).toBe(true);
    expect(changed({ geo: { mode: 'BLOCK_LIST', countries: ['KZ', 'US'] } })).toBe(true);
    expect(changed({ geo: { mode: 'ALLOW_LIST', countries: ['KG'] } })).toBe(true);
    expect(
      changed({ aiDisclosure: { video: true, audio: true, translation: false, label: 'Made with AI' } }),
    ).toBe(true);
  });

  it('shows somebody something new with a milder rating, more countries or fewer labels', () => {
    expect(changed({ rating: 'ALL' })).toBe(false);
    // A rating of the series that falls below the own rating of a country.
    expect(changed({ countryRatings: {} })).toBe(false);
    expect(changed({ countryRatings: { DE: 'AGE_16', KG: 'ALL' } })).toBe(false);
    expect(changed({ geo: { mode: 'BLOCK_LIST', countries: [] } })).toBe(false);
    // Unknown countries see only worldwide titles.
    expect(changed({ geo: { mode: 'WORLDWIDE', countries: [] } })).toBe(false);
    expect(changed({ geo: { mode: 'ALLOW_LIST', countries: ['US'] } })).toBe(false);
    expect(changed({ isAiGenerated: false })).toBe(false);
    expect(changed({ aiDisclosure: null })).toBe(false);
  });

  it('needs a reviewer for every other text and number', () => {
    expect(changed({ title: 'The last call' })).toBe(false);
    expect(changed({ synopsis: 'A stranger answers.' })).toBe(false);
    expect(changed({ creditsStartMs: 50_000 })).toBe(false);
    expect(changed({ aiDisclosure: { ...approved.aiDisclosure!, label: 'AI' } })).toBe(false);
  });

  it('is no change when nothing changed', () => {
    expect(changed({})).toBe(true);
  });
});
