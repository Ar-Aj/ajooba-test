import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { accountStore } from '@/lib/account-store';
import {
  customerSession,
  ensureCustomerSession,
  refreshCustomerAccessToken,
} from '@/lib/customer-session';

function installBrowserGlobals() {
  const storage = new Map<string, string>();
  const mockLocalStorage = {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => {
      storage.set(key, value);
    },
    removeItem: (key: string) => {
      storage.delete(key);
    },
    clear: () => {
      storage.clear();
    },
  };
  vi.stubGlobal('window', { localStorage: mockLocalStorage });
  return storage;
}

const SAMPLE_USER = {
  id: '6b0137afb11ed744a1929363',
  email: 'buyer@example.test',
  firstName: 'Test',
  lastName: 'Buyer',
  phone: '+919876543210',
};

describe('customer session persistence', () => {
  beforeEach(() => {
    installBrowserGlobals();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('keeps accountStore synced with customerSession save and clear', () => {
    customerSession.save({
      accessToken: 'access-1',
      refreshToken: 'refresh-1',
      expiresIn: 900,
      user: SAMPLE_USER,
    });
    expect(accountStore.read()?.email).toBe(SAMPLE_USER.email);
    expect(accountStore.read()?.fullName).toBe('Test Buyer');

    customerSession.clear();
    expect(customerSession.read()).toBeNull();
    expect(accountStore.read()).toBeNull();
  });

  it('preserves the saved session on transient 503 outage during refresh', async () => {
    customerSession.save({
      accessToken: 'expired-access',
      refreshToken: 'valid-refresh',
      expiresIn: -60,
      user: SAMPLE_USER,
    });

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ ok: false, error: { code: 'SERVICE_UNAVAILABLE', message: 'Restarting' } }), {
          status: 503,
        }),
      ),
    );

    const token = await ensureCustomerSession();
    expect(token).toBeNull();
    expect(customerSession.read()?.refreshToken).toBe('valid-refresh');
    expect(accountStore.read()?.email).toBe(SAMPLE_USER.email);
  });

  it('clears the saved session only when refresh returns 401/403', async () => {
    customerSession.save({
      accessToken: 'expired-access',
      refreshToken: 'revoked-refresh',
      expiresIn: -60,
      user: SAMPLE_USER,
    });

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ ok: false, error: { code: 'UNAUTHORIZED', message: 'Expired' } }), {
          status: 401,
        }),
      ),
    );

    await expect(refreshCustomerAccessToken()).resolves.toBeNull();
    expect(customerSession.read()).toBeNull();
    expect(accountStore.read()).toBeNull();
  });

  it('rotates tokens and keeps account signed in after access token expiry', async () => {
    customerSession.save({
      accessToken: 'expired-access',
      refreshToken: 'refresh-old',
      expiresIn: -60,
      user: SAMPLE_USER,
    });

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            ok: true,
            data: {
              kind: 'customer',
              tokens: {
                accessToken: 'fresh-access',
                refreshToken: 'refresh-new',
                expiresIn: 900,
              },
            },
          }),
          { status: 200 },
        ),
      ),
    );

    await expect(ensureCustomerSession()).resolves.toBe('fresh-access');
    expect(customerSession.read()?.refreshToken).toBe('refresh-new');
    expect(customerSession.accessToken()).toBe('fresh-access');
    expect(accountStore.read()?.email).toBe(SAMPLE_USER.email);
  });
});
