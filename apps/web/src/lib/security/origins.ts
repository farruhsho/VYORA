/**
 * Origins that serve media (posters, HLS). They are the only hosts besides our own that the page may load from.
 * `MEDIA_ORIGINS` is a comma-separated list such as `https://media.example.com`. Local development uses the API host.
 */
export function mediaOrigins(env: Record<string, string | undefined> = process.env): string[] {
  const raw = env.MEDIA_ORIGINS ?? (env.NODE_ENV === 'production' ? '' : 'http://localhost:4000');
  return raw
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean)
    .map((value) => {
      const url = new URL(value);
      if (url.protocol !== 'https:' && url.protocol !== 'http:') {
        throw new Error(`MEDIA_ORIGINS: "${value}" is not an http(s) origin`);
      }
      return url.origin;
    });
}
