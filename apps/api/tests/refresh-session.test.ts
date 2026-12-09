import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { RefreshTokenModel } from '../src/models/refresh-token.model.js';
import { api, failure, success, useApi } from './helpers/api.js';
import { createCustomer } from './helpers/factories.js';

useApi();

function hashToken(raw: string): string {
  return createHash('sha256').update(raw).digest('hex');
}

interface RefreshTokensResponse {
  accessToken: string;
  refreshToken: string;
  tokenType: string;
  expiresIn: number;
}

describe('customer refresh session persistence', () => {
  it('allows an immediate retry of a just-rotated refresh token within the 60s grace window', async () => {
    const customer = await createCustomer();
    const login = await api()
      .post('/v1/auth/login')
      .send({ email: customer.email, password: customer.password });
    expect(login.status).toBe(200);

    const loginData = success<{ tokens: RefreshTokensResponse }>(login.body);
    expect(loginData.tokens.expiresIn).toBe(86_400);

    // First refresh simulates tab A rotating the token.
    const firstRefresh = await api()
      .post('/v1/auth/refresh')
      .send({ refreshToken: loginData.tokens.refreshToken });
    expect(firstRefresh.status).toBe(200);
    const firstTokens = success<RefreshTokensResponse>(firstRefresh.body);
    expect(firstTokens.tokenType).toBe('Bearer');
    expect(firstTokens.accessToken).toBeTruthy();
    expect(firstTokens.refreshToken).not.toBe(loginData.tokens.refreshToken);

    // Interrupted page reload / tab B retries the old token immediately: must succeed without revoking.
    const retryRefresh = await api()
      .post('/v1/auth/refresh')
      .send({ refreshToken: loginData.tokens.refreshToken });
    expect(retryRefresh.status).toBe(200);
    const retryTokens = success<RefreshTokensResponse>(retryRefresh.body);
    expect(retryTokens.accessToken).toBeTruthy();

    // Subsequent refresh using the rotated token must still succeed cleanly.
    const followUp = await api()
      .post('/v1/auth/refresh')
      .send({ refreshToken: firstTokens.refreshToken });
    expect(followUp.status).toBe(200);
  });

  it('revokes the token family when a stale refresh token is replayed after the 60s grace window', async () => {
    const customer = await createCustomer();
    const login = await api()
      .post('/v1/auth/login')
      .send({ email: customer.email, password: customer.password });
    const loginData = success<{ tokens: RefreshTokensResponse }>(login.body);

    const firstRefresh = await api()
      .post('/v1/auth/refresh')
      .send({ refreshToken: loginData.tokens.refreshToken });
    expect(firstRefresh.status).toBe(200);
    const firstTokens = success<RefreshTokensResponse>(firstRefresh.body);

    // Simulate >60s elapsed since first rotation.
    await RefreshTokenModel.updateOne(
      { tokenHash: hashToken(loginData.tokens.refreshToken) },
      { $set: { usedAt: new Date(Date.now() - 90_000) } },
    );

    const replay = await api()
      .post('/v1/auth/refresh')
      .send({ refreshToken: loginData.tokens.refreshToken });
    expect(replay.status).toBe(401);
    expect(failure(replay.body).code).toBe('UNAUTHORIZED');

    // Family revocation must also invalidate the rotated descendant token.
    const descendant = await api()
      .post('/v1/auth/refresh')
      .send({ refreshToken: firstTokens.refreshToken });
    expect(descendant.status).toBe(401);
  });

  it('still revokes immediately with zero grace period on explicit logout', async () => {
    const customer = await createCustomer();
    const login = await api()
      .post('/v1/auth/login')
      .send({ email: customer.email, password: customer.password });
    const loginData = success<{ tokens: RefreshTokensResponse }>(login.body);

    const logout = await api()
      .post('/v1/auth/logout')
      .send({ refreshToken: loginData.tokens.refreshToken });
    expect(logout.status).toBe(200);

    const refreshAfterLogout = await api()
      .post('/v1/auth/refresh')
      .send({ refreshToken: loginData.tokens.refreshToken });
    expect(refreshAfterLogout.status).toBe(401);
  });
});
