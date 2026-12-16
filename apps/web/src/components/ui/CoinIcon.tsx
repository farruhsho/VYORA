/** Our coin: the cut of the logo in a struck disc. Drawn on the 24 grid with the 1.75 stroke of the icon set. */
export function CoinIcon({ size = 20, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      className={className}
      aria-hidden
    >
      <circle cx="12" cy="12" r="9.1" />
      <path d="M13.9 7.2 10.2 16.8" strokeLinecap="round" />
      <path d="M9.2 7.4h2.6c2.8 0 4.6 1.9 4.6 4.6s-1.8 4.6-4.6 4.6" strokeLinecap="round" />
    </svg>
  );
}
