import type { ReactNode } from 'react';

export function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className="scroll-mt-16 border-t border-line-subtle py-12"
    >
      <h2 id={`${id}-title`} className="mb-6 px-4 type-headline-lg md:px-8">
        {title}
      </h2>
      <div className="grid grid-cols-1 gap-8">{children}</div>
    </section>
  );
}

export function Row({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-4 px-4 md:px-8">{children}</div>;
}
