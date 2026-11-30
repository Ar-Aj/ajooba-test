import { env } from '../config/env.js';
import type { RenderedEmail } from './email-templates.js';

export function isEmailJsConfigured(): boolean {
  return Boolean(
    env.EMAILJS_SERVICE_ID &&
    env.EMAILJS_TEMPLATE_ID &&
    env.EMAILJS_PUBLIC_KEY &&
    env.EMAILJS_PRIVATE_KEY,
  );
}

export class EmailJsError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
  ) {
    super(message);
  }
}

export async function sendEmailJs(to: string, message: RenderedEmail): Promise<void> {
  let response: Response;
  try {
    response = await fetch('https://api.emailjs.com/api/v1.0/email/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        service_id: env.EMAILJS_SERVICE_ID,
        template_id: env.EMAILJS_TEMPLATE_ID,
        user_id: env.EMAILJS_PUBLIC_KEY,
        accessToken: env.EMAILJS_PRIVATE_KEY,
        template_params: { to_email: to, subject: message.subject, message: message.text },
      }),
      signal: AbortSignal.timeout(12_000),
    });
  } catch {
    throw new EmailJsError(
      'EmailJS submission outcome unknown. Check provider history before resending.',
      false,
    );
  }
  if (!response.ok) {
    throw new EmailJsError(
      'EmailJS returned HTTP ' + response.status + '.',
      response.status === 429,
    );
  }
}
