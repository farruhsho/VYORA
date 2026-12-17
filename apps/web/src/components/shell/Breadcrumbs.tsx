import { ChevronRight } from 'lucide-react';
import Link from 'next/link';

export interface Crumb {
  label: string;
  /** Localized path. The last one is the page itself and has none. */
  href?: string;
}

/** Where a public page stands. The same list goes into the structured data of the page. */
export function Breadcrumbs({ label, items }: { label: string; items: readonly Crumb[] }) {
  return (
    <nav aria-label={label}>
      <ol className="flex flex-wrap items-center text-body-sm text-fg-muted">
        {items.map((item, index) => (
          <li key={item.label} className="flex min-w-0 items-center">
            {index > 0 && (
              <ChevronRight size={14} className="mx-1 flip-rtl shrink-0 text-fg-subtle" aria-hidden />
            )}
            {item.href ? (
              <Link
                href={item.href}
                className="inline-flex min-h-11 items-center hover:text-fg hover:underline"
                dir="auto"
              >
                {item.label}
              </Link>
            ) : (
              <span className="truncate" aria-current="page" dir="auto">
                {item.label}
              </span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}
