import { LoaderCircle } from 'lucide-react';
import { BrandLoader } from '@/components/brand/BrandLoader';

/**
 * From this size up the spinner waits for a page, a region or the player, and shows the brand loader (the cut D drawn
 * by light). Below it the spinner sits inside a button, a field or a chip: there the D would be a busy 14-20 px blot,
 * often in the button's own colour on the amber primary, so it stays the plain turning circle.
 */
export const BRAND_SPINNER_MIN = 28;

/** With `label` it announces itself. Without one it is decoration next to a text that already says what happens. */
export function Spinner({ size = 20, label }: { size?: number; label?: string }) {
  if (size >= BRAND_SPINNER_MIN) return <BrandLoader px={size} label={label} />;
  return (
    <span className="inline-flex" role={label ? 'status' : undefined}>
      <LoaderCircle size={size} strokeWidth={1.75} className="animate-spin" aria-hidden />
      {label && <span className="sr-only">{label}</span>}
    </span>
  );
}
