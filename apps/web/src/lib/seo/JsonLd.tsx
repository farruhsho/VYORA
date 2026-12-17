import { SITE, siteOrigin } from '@/config/site';

type Thing = { '@type': string } & Record<string, unknown>;

/** `<` is escaped, so a title such as `</script>` cannot leave the block. */
export const serializeJsonLd = (data: Thing): string =>
  JSON.stringify({ '@context': 'https://schema.org', ...data }).replace(/</g, '\\u003c');

/** Structured data. Describe only what the page really shows: no ratings or prices that are not on it. */
export function JsonLd({ data }: { data: Thing }) {
  // A data block is not executed, so the Content-Security-Policy does not apply to it.
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(data) }} />;
}

export function organization(): Thing {
  const origin = siteOrigin();
  return {
    '@type': 'Organization',
    name: SITE.name,
    url: origin,
    logo: `${origin}/icons/icon-512.png`,
    slogan: SITE.tagline,
  };
}

/** The way to a page. `items` are localized paths, from the top down; the page itself has none. */
export function breadcrumbList(items: readonly { label: string; href?: string }[]): Thing {
  const origin = siteOrigin();
  return {
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: item.label,
      item: item.href && `${origin}${item.href}`,
    })),
  };
}
