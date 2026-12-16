import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { routes } from '@/config/routes';
import { LoginForm } from '@/features/auth/LoginForm';
import { localeFromSegment, localizePath } from '@/i18n/locales';
import { getI18n } from '@/i18n/server';
import { pageMetadata } from '@/lib/seo/metadata';
import { safeNext } from '@/lib/session/next-path';

type Props = PageProps<'/[locale]/login'>;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = localeFromSegment((await params).locale);
  if (!locale) notFound();
  return pageMetadata({ locale, path: '/login', title: getI18n(locale).t('auth.signIn'), index: false });
}

/** V25. `next` brings the person back to the page that asked for the account. */
export default async function LoginPage({ params, searchParams }: Props) {
  const locale = localeFromSegment((await params).locale);
  if (!locale) notFound();
  const { next } = await searchParams;
  return <LoginForm next={safeNext(next, localizePath(routes.discover, locale))} />;
}
