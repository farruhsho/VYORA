'use client';

import { ChevronRight, ExternalLink, type LucideIcon } from 'lucide-react';
import Link from 'next/link';

export interface Row {
  href: string;
  label: string;
  hint?: string;
  icon?: LucideIcon;
  /** Opens another part of the product, outside of the viewer site. */
  leaves?: boolean;
}

/** A list of places to go, one line each. */
export function Rows({ label, rows }: { label?: string; rows: readonly Row[] }) {
  return (
    <section aria-label={label}>
      {label && <h2 className="mb-1 text-title-sm text-fg-muted">{label}</h2>}
      <ul className="divide-y divide-line-subtle border-y border-line-subtle">
        {rows.map(({ href, label: text, hint, icon: Icon, leaves }) => {
          const End = leaves ? ExternalLink : ChevronRight;
          return (
            <li key={href}>
              <Link
                href={href}
                className="-mx-3 flex min-h-14 items-center gap-4 rounded-control px-3 py-3 hover:bg-hover"
              >
                {Icon && <Icon size={22} strokeWidth={1.75} className="shrink-0 text-fg-muted" aria-hidden />}
                <span className="min-w-0 flex-1">
                  <span className="block text-body-md">{text}</span>
                  {hint && <span className="block text-body-sm text-fg-muted">{hint}</span>}
                </span>
                <End size={20} strokeWidth={1.75} className="flip-rtl shrink-0 text-fg-subtle" aria-hidden />
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
