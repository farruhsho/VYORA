import { clsx } from 'clsx';
import { type CSSProperties, useId } from 'react';
import styles from './BrandLoader.module.css';
import { SYMBOL, WORDMARK } from './Logo';

export type BrandLoaderSize = 'sm' | 'md' | 'lg';

/** Height of the cut D in px. `lg` also shows the wordmark under it. */
const SYMBOL_PX: Record<BrandLoaderSize, number> = { sm: 24, md: 56, lg: 88 };
const WORDMARK_PX = 176;

export interface BrandLoaderProps {
  size?: BrandLoaderSize;
  /** Overrides the height of the symbol, for call sites that size in pixels (Spinner). */
  px?: number;
  /**
   * With a label the loader announces itself (role=status, the label visually hidden). Without one it is decoration
   * next to a text that already says what happens.
   */
  label?: string;
  /** `reduce` shows the calm still mark whatever the system says. By default the system and `data-motion` decide. */
  motion?: 'auto' | 'reduce';
  className?: string;
}

/**
 * The DASTOVIA loader: the cut D of the Monument logo drawn by light (BRAND 9). Pure SVG and CSS, so it moves before
 * JavaScript arrives and on a server-rendered page. Use `sm` inline, `md` for a region, `lg` for a splash.
 */
export function BrandLoader({ size = 'md', px, label, motion = 'auto', className }: BrandLoaderProps) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const reduce = motion === 'reduce';
  const height = px ?? SYMBOL_PX[size];
  // The ember keeps about the same width in px whatever the height.
  const stroke: BrandLoaderSize = height < 44 ? 'sm' : height < 72 ? 'md' : 'lg';
  return (
    <span
      className={clsx(styles.root, styles[stroke], reduce && styles.calm, className)}
      role={label ? 'status' : undefined}
      aria-hidden={label ? undefined : true}
      data-motion={reduce ? 'reduce' : undefined}
      data-testid="brand-loader"
    >
      <svg
        className={styles.symbol}
        width={Math.round((height * 190) / 188)}
        height={height}
        viewBox="-14 -14 190 188"
        aria-hidden
        focusable="false"
      >
        <defs>
          <clipPath id={`${id}-d`}>
            <path d={SYMBOL} />
          </clipPath>
          <linearGradient id={`${id}-band`} x1="0" x2="1" y1="0" y2="0">
            <stop offset="0" stopColor="#FFE7B8" stopOpacity="0" />
            <stop offset="0.5" stopColor="#FFE7B8" stopOpacity="0.92" />
            <stop offset="1" stopColor="#FFE7B8" stopOpacity="0" />
          </linearGradient>
          <radialGradient id={`${id}-halo`}>
            <stop offset="0" stopColor="#F59E1F" stopOpacity="0.55" />
            <stop offset="1" stopColor="#F59E1F" stopOpacity="0" />
          </radialGradient>
        </defs>
        {!reduce && <circle className={styles.halo} cx="81" cy="80" r="104" fill={`url(#${id}-halo)`} />}
        <path className={styles.base} d={SYMBOL} />
        <path className={styles.fill} d={SYMBOL} />
        {!reduce && (
          <>
            <g clipPath={`url(#${id}-d)`}>
              <g className={styles.sweep}>
                {/* Leans like the cut of the D, so the light seems to pass through it. */}
                <rect x="40" y="-60" width="64" height="280" fill={`url(#${id}-band)`} transform="rotate(18 72 80)" />
              </g>
            </g>
            <path className={styles.emberGlow} d={SYMBOL} pathLength={100} />
            <path className={styles.ember} d={SYMBOL} pathLength={100} />
          </>
        )}
      </svg>
      {size === 'lg' && (
        <svg
          className={styles.wordmark}
          width={WORDMARK_PX}
          height={Math.round((WORDMARK_PX * 166) / 994)}
          viewBox="0 -3 994 166"
          aria-hidden
          focusable="false"
        >
          <defs>
            <clipPath id={`${id}-w`}>
              {WORDMARK.map((d) => (
                <path key={d} d={d} />
              ))}
            </clipPath>
          </defs>
          {WORDMARK.map((d, i) => (
            <path key={d} className={styles.letter} d={d} style={{ '--i': i } as CSSProperties} />
          ))}
          {!reduce && (
            <g clipPath={`url(#${id}-w)`}>
              <g className={styles.wordSweep}>
                <rect x="0" y="-60" width="150" height="290" fill="#FFC766" opacity="0.55" transform="rotate(18 75 80)" />
              </g>
            </g>
          )}
        </svg>
      )}
      {label && <span className="sr-only">{label}</span>}
    </span>
  );
}

export interface BrandSplashProps {
  /** Said to screen readers, e.g. t('common.loading'). */
  label: string;
  /** `screen` covers the whole viewport (first load); `area` fills the content area of the shell. */
  cover?: 'screen' | 'area';
  /** Fast loads never show it: it fades in only after this many ms. */
  delayMs?: number;
  motion?: 'auto' | 'reduce';
  className?: string;
}

/** The loading screen: the large loader on the dark base, fading in after a short delay. */
export function BrandSplash({ label, cover = 'area', delayMs = 180, motion, className }: BrandSplashProps) {
  return (
    <div
      className={clsx(styles.splash, cover === 'screen' ? styles.screen : styles.area, className)}
      style={{ '--splash-delay': `${delayMs}ms` } as CSSProperties}
      data-testid="brand-splash"
    >
      <div className={styles.splashInner}>
        <BrandLoader size="lg" label={label} motion={motion} />
      </div>
    </div>
  );
}
