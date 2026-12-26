import { connection } from 'next/server';
import { appAdsTxt } from '@/lib/stores/well-known';

/** app-ads.txt for AdMob. 404 until ADMOB_PUBLISHER_ID is set. */
export async function GET(): Promise<Response> {
  await connection();
  const body = appAdsTxt();
  if (!body) return new Response('Not configured', { status: 404 });
  return new Response(body, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' },
  });
}
