import { afterEach, describe, expect, it, vi } from 'vitest';
import { jwtExpiringSoon, refreshAdminTokens } from '@/lib/admin-auth';
import { safeNext } from '@/lib/safe-next';

function makeJwt(expSeconds: number): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify({ sub: 'admin-1', exp: expSeconds })).toString(
    'base64url',
  );
  return `${header}.${payload}.sig`;
}

describe('admin session helpers', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('detects JWT expiry accurately against buffer', () => {
    const now = Math.floor(Date.now() / 1000);
    expect(jwtExpiringSoon(makeJwt(now + 600), 60)).toBe(false);
    expect(jwtExpiringSoon(makeJwt(now + 30), 60)).toBe(true);
    expect(jwtExpiringSoon(makeJwt(now - 10), 60)).toBe(true);
    expect(jwtExpiringSoon('not-a-jwt')).toBe(true);
  });

  it('deduplicates concurrent refreshes for the same refresh token', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          ok: true,
          data: { accessToken: 'acc-2', refreshToken: 'ref-2', expiresIn: 900 },
        }),
        { status: 200 },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const [a, b] = await Promise.all([
      refreshAdminTokens('ref-concurrent-1'),
      refreshAdminTokens('ref-concurrent-1'),
    ]);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(a).toEqual({
      status: 'ok',
      tokens: { accessToken: 'acc-2', refreshToken: 'ref-2', expiresIn: 900 },
    });
    expect(b).toEqual(a);
  });

  it('distinguishes invalid 401 refresh from transient 503 failure', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(new Response('{}', { status: 401 }))
        .mockResolvedValueOnce(new Response('{}', { status: 503 })),
    );

    await expect(refreshAdminTokens('ref-invalid-1')).resolves.toEqual({ status: 'invalid' });
    await expect(refreshAdminTokens('ref-transient-1')).resolves.toEqual({ status: 'transient' });
  });

  it('validates safeNext relative redirect targets', () => {
    expect(safeNext('/orders')).toBe('/orders');
    expect(safeNext(null)).toBe('/');
    expect(safeNext('//evil.example')).toBe('/');
    expect(safeNext('https://evil.example')).toBe('/');
  });
});
