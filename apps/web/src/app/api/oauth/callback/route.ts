import type { NextRequest } from 'next/server';

/**
 * Return address of Google and Apple sign-in on the web (features/auth/oauth.ts). It never reads or keeps the token: it
 * moves the answer into the fragment of `/oauth-callback`, where the page checks the state of its own tab.
 *
 * GET (Google, `response_type=id_token`): the answer is already in the fragment, which the browser keeps on a redirect.
 * POST (Apple, `response_mode=form_post`): the fields of the form become the fragment.
 */
const PAGE = '/oauth-callback';
const FIELDS = ['id_token', 'code', 'state', 'user', 'error'] as const;
const MAX = 8192;

const redirect = (location: string): Response =>
  new Response(null, {
    status: 303,
    headers: { Location: location, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' },
  });

export function GET(request: NextRequest): Response {
  const error = request.nextUrl.searchParams.get('error');
  // An error that came in the query, not in the fragment: pass on its name only.
  return redirect(error ? `${PAGE}#${new URLSearchParams({ error: error.slice(0, 64) })}` : PAGE);
}

export async function POST(request: NextRequest): Promise<Response> {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return redirect(`${PAGE}#error=invalid_request`);
  }
  const fragment = new URLSearchParams();
  for (const name of FIELDS) {
    const value = form.get(name);
    if (typeof value === 'string' && value.length > 0 && value.length <= MAX) fragment.set(name, value);
  }
  return redirect(`${PAGE}#${fragment}`);
}
