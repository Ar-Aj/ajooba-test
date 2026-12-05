import { NextResponse, type NextRequest } from 'next/server';
import {
  ADMIN_COOKIE,
  ADMIN_REFRESH_COOKIE,
  clearAdminSessionCookies,
  jwtExpiringSoon,
  refreshAdminTokens,
  setAdminSessionCookies,
} from '@/lib/admin-auth';
import { adminPath } from '@/lib/public-path';
import { safeNext } from '@/lib/safe-next';

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|api/health).*)'],
};

/**
 * Transparently keeps administrator sessions alive across browser refreshes
 * and returns using the long-lived `ajooba_admin_refresh` cookie whenever the
 * 15-minute access token has expired or is close to expiry.
 */
export async function proxy(request: NextRequest) {
  const { pathname, searchParams } = request.nextUrl;
  if (pathname === '/api/admin/login' || pathname === '/api/admin/logout') {
    return NextResponse.next();
  }

  const accessToken = request.cookies.get(ADMIN_COOKIE)?.value;
  const refreshToken = request.cookies.get(ADMIN_REFRESH_COOKIE)?.value;

  if (refreshToken && (!accessToken || jwtExpiringSoon(accessToken, 60))) {
    const refreshed = await refreshAdminTokens(refreshToken);

    if (refreshed.status === 'ok') {
      request.cookies.set(ADMIN_COOKIE, refreshed.tokens.accessToken);
      request.cookies.set(ADMIN_REFRESH_COOKIE, refreshed.tokens.refreshToken);
      const requestHeaders = new Headers(request.headers);
      requestHeaders.set('cookie', request.cookies.toString());

      const response =
        pathname === '/login'
          ? NextResponse.redirect(
              new URL(adminPath(safeNext(searchParams.get('next'))), request.url),
            )
          : NextResponse.next({ request: { headers: requestHeaders } });

      setAdminSessionCookies(response.cookies, refreshed.tokens);
      return response;
    }

    if (refreshed.status === 'invalid') {
      if (pathname !== '/login' && !pathname.startsWith('/api/')) {
        const loginUrl = new URL(adminPath('/login'), request.url);
        const from = pathname + (request.nextUrl.search || '');
        if (from && from !== '/') {
          loginUrl.searchParams.set('next', from);
        }
        const redirectRes = NextResponse.redirect(loginUrl);
        clearAdminSessionCookies(redirectRes.cookies);
        return redirectRes;
      }

      const res = NextResponse.next();
      clearAdminSessionCookies(res.cookies);
      return res;
    }

    // Transient upstream failure: preserve cookies so the admin stays signed in.
    return NextResponse.next();
  }

  if (pathname === '/login' && accessToken && !jwtExpiringSoon(accessToken, 5)) {
    return NextResponse.redirect(new URL(adminPath(safeNext(searchParams.get('next'))), request.url));
  }

  return NextResponse.next();
}
