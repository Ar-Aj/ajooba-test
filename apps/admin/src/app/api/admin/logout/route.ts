import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { ADMIN_REFRESH_COOKIE, clearAdminSessionCookies } from '@/lib/admin-auth';
import { adminEnv, apiUrl } from '@/lib/env';
import { adminPath } from '@/lib/public-path';

/** Resolve the public origin cleanly even behind a reverse proxy. */
function resolvePublicOrigin(request: Request): string {
  const reqUrl = new URL(request.url);
  const rawHost = request.headers.get('x-forwarded-host') ?? request.headers.get('host');
  const host = rawHost?.split(',')[0]?.trim();
  const rawProto = request.headers.get('x-forwarded-proto');
  const proto = rawProto?.split(',')[0]?.trim() || reqUrl.protocol.replace(/:$/, '') || 'https';

  if (
    host &&
    !host.startsWith('0.0.0.0') &&
    !host.startsWith('127.0.0.1') &&
    !host.startsWith('[::]')
  ) {
    return `${proto}://${host}`;
  }
  return adminEnv.NEXT_PUBLIC_SITE_URL;
}

/**
 * Administrator sign-out.
 *
 * A `POST`, deliberately, and not a `GET`: a link that ends a session can be
 * triggered by any image tag on any page, so signing out must require a form
 * submission. The sidebar's sign-out control is a real `<form>` for this reason.
 *
 * The cookie is cleared and the browser is sent to the sign-in screen. No API
 * call is required for the panel's own session — the access token is stateless
 * and expires on its own — but the route is the single place that knows how the
 * session is stored, so if that ever changes (a refresh token, a server-side
 * session), it changes here and nowhere else.
 */
export async function POST(request: Request) {
  const refreshToken = (await cookies()).get(ADMIN_REFRESH_COOKIE)?.value;
  if (refreshToken) {
    await fetch(apiUrl('/v1/admin/auth/logout'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
      cache: 'no-store',
    }).catch(() => {});
  }

  const url = new URL(adminPath('/login'), resolvePublicOrigin(request));
  const response = NextResponse.redirect(url, { status: 303 });
  clearAdminSessionCookies(response.cookies);

  return response;
}
