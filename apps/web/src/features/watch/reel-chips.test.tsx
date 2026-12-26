import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderApp } from '../../../test/render';
import { ReelChips } from './ReelCaption';

const FANTASY = { slug: 'fantasy', name: 'Fantasy' };

describe('the place in a Top-10 above the name (topRank of the feed item and the episode page)', () => {
  it('shows the overall place', () => {
    renderApp(<ReelChips topRank={{ position: 3, scope: 'all', scopeLabel: 'Top 10' }} genre={FANTASY} />);
    expect(screen.getByTestId('app-reel-chip-top')).toHaveTextContent('No. 3 in Top 10');
  });

  it('names the list of a genre', () => {
    renderApp(<ReelChips topRank={{ position: 2, scope: 'fantasy', scopeLabel: 'Fantasy' }} />);
    expect(screen.getByTestId('app-reel-chip-top')).toHaveTextContent('No. 2 in Fantasy');
  });

  it('shows the place in Russian', () => {
    renderApp(<ReelChips topRank={{ position: 1, scope: 'all', scopeLabel: 'Топ-10' }} />, 'ru');
    expect(screen.getByTestId('app-reel-chip-top')).toHaveTextContent('№1 в Топ-10');
  });

  it('shows no place when there is none, and the HOT badge of the server instead', () => {
    renderApp(<ReelChips topRank={null} badges={['HOT']} genre={FANTASY} />);
    expect(screen.queryByTestId('app-reel-chip-top')).not.toBeInTheDocument();
    expect(screen.getByTestId('app-reel-chip-hot')).toBeInTheDocument();
  });

  it('shows no place when the field is missing (an older server)', () => {
    renderApp(<ReelChips genre={FANTASY} />);
    expect(screen.queryByTestId('app-reel-chip-top')).not.toBeInTheDocument();
  });
});
