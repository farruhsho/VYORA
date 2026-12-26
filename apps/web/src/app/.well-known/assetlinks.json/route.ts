import { connection } from 'next/server';
import { assetLinks } from '@/lib/stores/well-known';

/** Android App Links and shared sign-in. 404 until ANDROID_SHA256_CERT_FINGERPRINTS is set. */
export async function GET(): Promise<Response> {
  await connection();
  const body = assetLinks();
  if (!body) return new Response('Not configured', { status: 404 });
  return Response.json(body, { headers: { 'Cache-Control': 'public, max-age=3600' } });
}
