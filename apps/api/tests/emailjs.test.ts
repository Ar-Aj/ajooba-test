import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as envModule from '../src/config/env.js';

vi.mock('../src/config/env.js', async (importOriginal) => {
  const actual = await importOriginal<typeof envModule>();
  return {
    ...actual,
    env: {
      ...actual.env,
      EMAILJS_SERVICE_ID: 'service_test',
      EMAILJS_TEMPLATE_ID: 'template_test',
      EMAILJS_PUBLIC_KEY: 'public_test',
      EMAILJS_PRIVATE_KEY: 'private_test',
    },
  };
});

import { isEmailJsConfigured, sendEmailJs } from '../src/services/emailjs.service.js';

const email = {
  subject: 'Order received',
  html: '<p>Paid</p>',
  text: 'Paid',
  tag: 'order-confirmation',
};

afterEach(() => vi.unstubAllGlobals());

describe('EmailJS commerce transport', () => {
  it('submits the order template and server credentials to EmailJS', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response('OK'));
    vi.stubGlobal('fetch', fetchMock);

    expect(isEmailJsConfigured()).toBe(true);
    await sendEmailJs('buyer@example.test', email);
    const [url, options] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://api.emailjs.com/api/v1.0/email/send');
    if (typeof options?.body !== 'string') throw new Error('Expected a JSON request body.');
    expect(JSON.parse(options.body)).toEqual({
      service_id: 'service_test',
      template_id: 'template_test',
      user_id: 'public_test',
      accessToken: 'private_test',
      template_params: {
        to_email: 'buyer@example.test',
        subject: 'Order received',
        message: 'Paid',
      },
    });
  });

  it('retries a definitive throttle response and flags an ambiguous failure for review', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 429 }))
      .mockRejectedValueOnce(new Error('network timeout'));
    vi.stubGlobal('fetch', fetchMock);

    await expect(sendEmailJs('buyer@example.test', email)).rejects.toMatchObject({
      retryable: true,
    });
    await expect(sendEmailJs('buyer@example.test', email)).rejects.toMatchObject({
      retryable: false,
    });
  });
});
