import { connection } from 'next/server';
import { appleAppSiteAssociation } from '@/lib/stores/well-known';

/** iOS universal links and web credentials. 404 until APPLE_TEAM_ID is set. Served as JSON without an extension. */
export async function GET(): Promise<Response> {
  await connection();
  const body = appleAppSiteAssociation();
  if (!body) return new Response('Not configured', { status: 404 });
  return Response.json(body, { headers: { 'Cache-Control': 'public, max-age=3600' } });
}
