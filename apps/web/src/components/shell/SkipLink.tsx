/** First stop of the Tab key on every page. Invisible until it has the focus. */
export function SkipLink({ label }: { label: string }) {
  return (
    <a
      href="#main"
      className="sr-only z-(--vy-z-toast) text-label-lg focus:not-sr-only focus:fixed focus:start-4 focus:top-4 focus:rounded-control focus:bg-surface-inverse focus:px-4 focus:py-3 focus:text-fg-inverse"
    >
      {label}
    </a>
  );
}
