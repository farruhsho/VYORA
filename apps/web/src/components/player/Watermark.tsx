import { WORDMARK } from '@/components/brand/Logo';

/**
 * Our faint wordmark at the bottom centre of every episode (founder, 2026-12-20): about a quarter white with a soft dark
 * edge, so it reads on a bright frame too. 22 % of the frame wide, 64 to 120 px. It belongs to the picture, not to the
 * controls: it stays while everything else leaves, it takes no tap and a screen reader does not read it. Downloads carry
 * the same mark burned in (apps/backend, playback/downloads.service.ts).
 */
export function Watermark() {
  return (
    <svg
      aria-hidden
      focusable="false"
      viewBox="0 -3 994 166"
      fill="currentColor"
      data-testid="app-player-watermark"
      className="pointer-events-none block h-auto w-[clamp(64px,22cqw,120px)] text-white opacity-24 drop-shadow-[0_0_2px_rgb(0_0_0/0.35)]"
    >
      {WORDMARK.map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}
