import type { Metadata } from 'next';
import { pageLocale } from '@/features/auth/page';
import { developerName, supportEmail } from '@/features/legal/accountDeletion';
import { supportText } from '@/features/legal/support';
import { localizePath, LOCALES } from '@/i18n/locales';
import { pageMetadata } from '@/lib/seo/metadata';

/** Typed by hand: the generated route types follow the next build. */
type Props = { params: Promise<{ locale: string }> };

const PATH = '/support';
/** The page exists in these languages; the others show the English text and stay out of the index. */
const WRITTEN = LOCALES.filter(({ code }) => code === 'ru' || code === 'en-US');

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = await pageLocale(params);
  const text = supportText(locale.code);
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
 * Public support page for the store listings (App Store "Support URL", Google Play contact details).
 * Rendered on the server, no sign-in and no script needed.
 */
export default async function SupportPage({ params }: Props) {
  const locale = await pageLocale(params);
  const text = supportText(locale.code);
  const link = 'underline underline-offset-4 hover:text-fg';
  return (
    <article className="grid gap-8">
      <header className="grid gap-3">
        <h1 className="type-display-md">{text.title}</h1>
        <p className="text-body-lg text-fg-muted">{text.intro}</p>
        <p className="text-body-sm text-fg-subtle">{text.developer(developerName())}</p>
      </header>

      <section className="grid gap-3 rounded-card bg-info-subtle p-4" aria-labelledby="support-contact">
        <h2 id="support-contact" className="type-title-md">
          {text.contactTitle}
        </h2>
        <p className="text-body-md" data-testid="support-contact">
          {text.contact(supportEmail())}
        </p>
      </section>

      <section className="grid gap-4" aria-labelledby="support-faq">
        <h2 id="support-faq" className="type-title-lg">
          {text.faqTitle}
        </h2>
        {text.faq.map(({ q, a }) => (
          <div key={q} className="grid gap-1">
            <h3 className="type-title-md">{q}</h3>
            <p className="text-body-md text-fg-muted">{a}</p>
          </div>
        ))}
      </section>

      <section className="grid gap-3" aria-labelledby="support-links">
        <h2 id="support-links" className="type-title-lg">
          {text.linksTitle}
        </h2>
        <ul className="grid gap-2 text-body-md">
          <li>
            <a className={link} href={localizePath('/legal/privacy', locale)}>
              {text.privacy}
            </a>
          </li>
          <li>
            <a className={link} href={localizePath('/legal/terms', locale)}>
              {text.terms}
            </a>
          </li>
          <li>
            <a className={link} href={localizePath('/account-deletion', locale)}>
              {text.deletion}
            </a>
          </li>
        </ul>
      </section>
    </article>
  );
}
