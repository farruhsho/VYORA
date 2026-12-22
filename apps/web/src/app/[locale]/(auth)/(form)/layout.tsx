import { Suspense, type ReactNode } from 'react';
import { AuthBack } from '@/features/auth/AuthBack';

/**
 * One column, one task. A word longer than the line breaks instead of widening the page: with large text a single word
 * of a heading, "возвращением", is wider than a phone (QUALITY_BAR 6).
 */
export default function FormLayout({ children }: { children: ReactNode }) {
  return (
    <main
      id="main"
      tabIndex={-1}
      className="mx-auto grid w-full max-w-110 flex-1 content-start px-4 pt-6 pb-24 [overflow-wrap:anywhere] md:content-center md:pt-10"
    >
      <Suspense>
        <AuthBack />
      </Suspense>
      {children}
    </main>
  );
}
