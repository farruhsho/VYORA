import { LoaderCircle } from 'lucide-react';

/** With `label` it announces itself. Without one it is decoration next to a text that already says what happens. */
export function Spinner({ size = 20, label }: { size?: number; label?: string }) {
  return (
    <span className="inline-flex" role={label ? 'status' : undefined}>
      <LoaderCircle size={size} strokeWidth={1.75} className="animate-spin" aria-hidden />
      {label && <span className="sr-only">{label}</span>}
    </span>
  );
}
