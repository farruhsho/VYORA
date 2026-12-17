import type { ReactNode } from 'react';

/** One column, one task. */
export default function FormLayout({ children }: { children: ReactNode }) {
  return (
    <main
      id="main"
      tabIndex={-1}
      className="mx-auto grid w-full max-w-110 flex-1 content-start px-4 pt-6 pb-24 md:content-center md:pt-10"
    >
      {children}
    </main>
  );
}
