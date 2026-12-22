import type { Metadata } from 'next';
import { routes } from '@/config/routes';
import { pageLocale } from '@/features/auth/page';
import { deletionText, developerName, supportEmail } from '@/features/legal/accountDeletion';
import { localizePath, LOCALES } from '@/i18n/locales';
import { pageMetadata } from '@/lib/seo/metadata';

/** Typed by hand: the generated route types follow the next build. */
type Props = { params: Promise<{ locale: string }> };

const PATH = '/account-deletion';
const DELETE_SETTINGS = '/settings/delete-account';
/** The page exists in these languages; the others show the English text and stay out of the index. */
const WRITTEN = LOCALES.filter(({ code }) => code === 'ru' || code === 'en-US');

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = await pageLocale(params);
  const text = deletionText(locale.code);
  return pageMetadata({
    locale,
    path: PATH,
    title: text.title,
    description: text.intro,
    index: WRITTEN.includes(locale),
    locales: WRITTEN,
  });
}

/**
 * Public account-deletion page for the store listings (Google Play Data safety "Delete account URL", Apple 5.1.1(v)).
 * Rendered on the server, no sign-in and no script needed.
 */
export default async function AccountDeletionPage({ params }: Props) {
  const locale = await pageLocale(params);
  const text = deletionText(locale.code);
  const login = localizePath(routes.login(localizePath(DELETE_SETTINGS, locale)), locale);
  const link = 'inline-flex min-h-11 items-center rounded-control px-4 text-label-lg';
  return (
    <article className="grid gap-8">
      <header className="grid gap-3">
        <h1 className="type-display-md">{text.title}</h1>
        <p className="text-body-lg text-fg-muted">{text.intro}</p>
        <p className="text-body-sm text-fg-subtle">{text.developer(developerName())}</p>
      </header>

      <section className="grid gap-3" aria-labelledby="deletion-web">
        <h2 id="deletion-web" className="type-title-lg">
          {text.stepsTitle}
        </h2>
        <ol className="list-decimal grid gap-2 ps-6 text-body-md">
          {text.steps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
        <p>
          <a href={login} className={`${link} bg-(--vy-button-primary-bg) text-(--vy-button-primary-fg) hover:bg-(--vy-button-primary-bg-hover)`} data-testid="deletion-start">
            {text.openSettings}
          </a>
        </p>
      </section>

      <section className="grid gap-3" aria-labelledby="deletion-app">
        <h2 id="deletion-app" className="type-title-lg">
          {text.appTitle}
        </h2>
        <ol className="list-decimal grid gap-2 ps-6 text-body-md">
          {text.appSteps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      </section>

      <section className="grid gap-3" aria-labelledby="deletion-grace">
        <h2 id="deletion-grace" className="type-title-lg">
          {text.graceTitle}
        </h2>
        <p className="text-body-md">{text.grace}</p>
      </section>

      <section className="grid gap-3" aria-labelledby="deletion-deleted">
        <h2 id="deletion-deleted" className="type-title-lg">
          {text.deletedTitle}
        </h2>
        <ul className="list-disc grid gap-1 ps-6 text-body-md">
          {text.deleted.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </section>

      <section className="grid gap-3" aria-labelledby="deletion-kept">
        <h2 id="deletion-kept" className="type-title-lg">
          {text.keptTitle}
        </h2>
        <ul className="list-disc grid gap-1 ps-6 text-body-md">
          {text.kept.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </section>

      <section className="grid gap-3 rounded-card bg-info-subtle p-4" aria-labelledby="deletion-stores">
        <h2 id="deletion-stores" className="type-title-md">
          {text.storesTitle}
        </h2>
        <p className="text-body-md">{text.stores}</p>
      </section>

      <section className="grid gap-3" aria-labelledby="deletion-access">
        <h2 id="deletion-access" className="type-title-md">
          {text.noAccessTitle}
        </h2>
        <p className="text-body-md">{text.noAccess(supportEmail())}</p>
      </section>
    </article>
  );
}
