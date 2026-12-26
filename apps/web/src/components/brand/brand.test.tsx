import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Spinner } from '@/components/ui/Spinner';
import { BrandLoader, BrandSplash } from './BrandLoader';

describe('BrandLoader', () => {
  it('announces itself with a visually hidden label', () => {
    render(<BrandLoader size="lg" label="Загрузка" />);
    const status = screen.getByRole('status');
    expect(status).toHaveTextContent('Загрузка');
    expect(status.querySelector('.sr-only')).toHaveTextContent('Загрузка');
    // The lg size shows the wordmark under the symbol: eight letters.
    expect(status.querySelectorAll('svg')).toHaveLength(2);
    expect(status.querySelectorAll('svg')[1]?.querySelectorAll(':scope > path')).toHaveLength(8);
  });

  it('is decoration without a label', () => {
    render(<BrandLoader size="sm" />);
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.getByTestId('brand-loader')).toHaveAttribute('aria-hidden', 'true');
  });

  it('draws the ember and the light only when motion is allowed', () => {
    const { container, rerender } = render(<BrandLoader label="Loading" />);
    expect(container.querySelectorAll('path[pathLength="100"]')).toHaveLength(2);
    expect(container.querySelector('circle')).not.toBeNull();

    rerender(<BrandLoader label="Loading" motion="reduce" />);
    const root = screen.getByTestId('brand-loader');
    expect(root).toHaveAttribute('data-motion', 'reduce');
    expect(container.querySelectorAll('path[pathLength="100"]')).toHaveLength(0);
    expect(container.querySelector('circle')).toBeNull();
    // The calm mark is still there.
    expect(container.querySelectorAll('svg path').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByRole('status')).toHaveTextContent('Loading');
  });

  it('gives each loader its own clip, so two on a page do not share one', () => {
    const { container } = render(
      <>
        <BrandLoader />
        <BrandLoader />
      </>,
    );
    const ids = [...container.querySelectorAll('clipPath')].map((clip) => clip.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('BrandSplash', () => {
  it('waits before it shows, and covers the screen when asked', () => {
    render(<BrandSplash label="Loading" cover="screen" delayMs={200} />);
    const splash = screen.getByTestId('brand-splash');
    expect(splash.style.getPropertyValue('--splash-delay')).toBe('200ms');
    expect(screen.getByRole('status')).toHaveTextContent('Loading');
  });
});

describe('Spinner', () => {
  it('keeps the plain circle inside controls and shows the brand mark for a page', () => {
    const { rerender } = render(<Spinner size={18} label="Saving" />);
    expect(screen.queryByTestId('brand-loader')).toBeNull();
    rerender(<Spinner size={32} label="Loading" />);
    expect(screen.getByTestId('brand-loader')).toHaveAttribute('role', 'status');
  });
});
