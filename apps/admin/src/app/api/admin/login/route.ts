import { NextResponse } from 'next/server';
import { setAdminSessionCookies } from '@/lib/admin-auth';
import { apiUrl } from '@/lib/env';

/**
 * Administrator sign-in proxy.
 *
 * The API's access token is stored in an httpOnly, SameSite=strict cookie so
 * it is never readable from client JavaScript. The browser only ever posts
 * credentials to this route; the token stays on the server.
 */
export async function POST(request: Request) {
  let payload: { email?: string; password?: string };
  try {
    payload = (await request.json()) as typeof payload;
  } catch {
    return NextResponse.json(
      { ok: false, error: { code: 'BAD_REQUEST', message: 'Invalid request body.' } },
      { status: 400 },
    );
  }

  if (!payload.email || !payload.password) {
    return NextResponse.json(
      { ok: false, error: { code: 'BAD_REQUEST', message: 'Email and password are required.' } },
      { status: 400 },
    );
  }

  const response = await fetch(apiUrl('/v1/admin/auth/login'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: payload.email, password: payload.password }),
    cache: 'no-store',
  });

  const body = (await response.json().catch(() => ({}))) as {
    ok: boolean;
    data?: {
      admin?: unknown;
      tokens?: { accessToken?: string; refreshToken?: string; expiresIn?: number };
    };
    error?: { code: string; message: string };
  };

  const accessToken = body.data?.tokens?.accessToken;
  const refreshToken = body.data?.tokens?.refreshToken;
  const expiresIn = body.data?.tokens?.expiresIn ?? 900;

  if (!response.ok || !body.ok || !accessToken || !refreshToken) {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: body.error?.code ?? 'UNAUTHORIZED',
          message: body.error?.message ?? 'Sign-in failed.',
        },
      },
      { status: response.status || 401 },
    );
  }

  const result = NextResponse.json({ ok: true, data: { authenticated: true } });
  setAdminSessionCookies(result.cookies, { accessToken, refreshToken, expiresIn });
  return result;
}
