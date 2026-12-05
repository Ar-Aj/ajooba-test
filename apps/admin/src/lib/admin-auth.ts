import { apiUrl } from '@/lib/env';

/** The administrator's access token cookie. httpOnly; never readable in client JS. */
export const ADMIN_COOKIE = 'ajooba_admin_token';

/** Long-lived refresh token cookie used to silently keep the admin session alive across refreshes. */
export const ADMIN_REFRESH_COOKIE = 'ajooba_admin_refresh';

/** Keep admin sessions persistent for 30 days (matching the API's refresh token TTL). */
export const ADMIN_SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;

export interface AdminTokenPair {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

export type RefreshAdminResult =
  | { status: 'ok'; tokens: AdminTokenPair }
  | { status: 'invalid' }
  | { status: 'transient' };

interface CookieSetter {
  set(
    name: string,
    value: string,
    options: {
      httpOnly: boolean;
      sameSite: 'lax';
      secure: boolean;
      path: string;
      maxAge: number;
    },
  ): void;
}

const recentRefreshes = new Map<string, { result: RefreshAdminResult; cachedAt: number }>();
const inflightRefreshes = new Map<string, Promise<RefreshAdminResult>>();
const REFRESH_DEDUP_MS = 15_000;

/** Decode a base64url JWT payload without verifying signature, strictly to inspect `exp`. */
export function jwtExpiringSoon(token: string, bufferSeconds = 60): boolean {
  const parts = token.split('.');
  if (parts.length !== 3 || !parts[1]) return true;
  try {
    const normalized = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
    const decoded = JSON.parse(Buffer.from(padded, 'base64').toString('utf8')) as {
      exp?: unknown;
    };
    if (typeof decoded.exp !== 'number' || !Number.isFinite(decoded.exp)) return true;
    const nowSeconds = Math.floor(Date.now() / 1000);
    return decoded.exp - bufferSeconds <= nowSeconds;
  } catch {
    return true;
  }
}

export function adminCookieOptions(maxAge = ADMIN_SESSION_MAX_AGE_SECONDS) {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: true,
    path: '/',
    maxAge,
  };
}

export function setAdminSessionCookies(cookies: CookieSetter, tokens: AdminTokenPair): void {
  const opts = adminCookieOptions();
  cookies.set(ADMIN_COOKIE, tokens.accessToken, opts);
  cookies.set(ADMIN_REFRESH_COOKIE, tokens.refreshToken, opts);
}

export function clearAdminSessionCookies(cookies: CookieSetter): void {
  const opts = adminCookieOptions(0);
  cookies.set(ADMIN_COOKIE, '', opts);
  cookies.set(ADMIN_REFRESH_COOKIE, '', opts);
}

/**
 * Exchange an administrator refresh token for a fresh token pair.
 *
 * Concurrent requests presenting the same cookie token are collapsed and
 * briefly cached because the API revokes single-use refresh tokens immediately
 * upon rotation.
 */
export async function refreshAdminTokens(refreshToken: string): Promise<RefreshAdminResult> {
  const cached = recentRefreshes.get(refreshToken);
  if (cached && Date.now() - cached.cachedAt < REFRESH_DEDUP_MS) {
    return cached.result;
  }

  const inflight = inflightRefreshes.get(refreshToken);
  if (inflight) {
    return inflight;
  }

  const promise = (async (): Promise<RefreshAdminResult> => {
    let response: Response;
    try {
      response = await fetch(apiUrl('/v1/admin/auth/refresh'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ refreshToken }),
        cache: 'no-store',
        signal: AbortSignal.timeout(8_000),
      });
    } catch {
      return { status: 'transient' };
    }

    if (response.status === 401 || response.status === 403) {
      return { status: 'invalid' };
    }

    const body = (await response.json().catch(() => ({}))) as {
      ok?: boolean;
      data?: Partial<AdminTokenPair>;
    };

    if (!response.ok || !body.ok || !body.data?.accessToken || !body.data?.refreshToken) {
      return { status: 'transient' };
    }

    const result: RefreshAdminResult = {
      status: 'ok',
      tokens: {
        accessToken: body.data.accessToken,
        refreshToken: body.data.refreshToken,
        expiresIn: typeof body.data.expiresIn === 'number' ? body.data.expiresIn : 900,
      },
    };
    recentRefreshes.set(refreshToken, { result, cachedAt: Date.now() });
    if (recentRefreshes.size > 50) {
      const oldestKey = recentRefreshes.keys().next().value;
      if (oldestKey) recentRefreshes.delete(oldestKey);
    }
    return result;
  })();

  inflightRefreshes.set(refreshToken, promise);
  try {
    return await promise;
  } finally {
    inflightRefreshes.delete(refreshToken);
  }
}
