import type { ReactNode } from 'react';

/** A text to read. */
export default function TextLayout({ children }: { children: ReactNode }) {
  return (
    <main
      id="main"
      tabIndex={-1}
      className="mx-auto w-full max-w-reading flex-1 px-4 pt-6 pb-24 [overflow-wrap:anywhere] md:pt-12"
    >
      {children}
    </main>
  );
}
