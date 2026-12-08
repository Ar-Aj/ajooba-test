import { env, readProviderSetting } from '../config/env.js';
import type { RenderedEmail } from './email-templates.js';

function emailJsConfig() {
  return {
    serviceId: readProviderSetting('EMAILJS_SERVICE_ID') ?? env.EMAILJS_SERVICE_ID,
    templateId: readProviderSetting('EMAILJS_TEMPLATE_ID') ?? env.EMAILJS_TEMPLATE_ID,
    publicKey: readProviderSetting('EMAILJS_PUBLIC_KEY') ?? env.EMAILJS_PUBLIC_KEY,
    privateKey: readProviderSetting('EMAILJS_PRIVATE_KEY') ?? env.EMAILJS_PRIVATE_KEY,
  };
}

export function isEmailJsConfigured(): boolean {
  const config = emailJsConfig();
  return Boolean(config.serviceId && config.templateId && config.publicKey && config.privateKey);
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
  const config = emailJsConfig();
  let response: Response;
  try {
    response = await fetch('https://api.emailjs.com/api/v1.0/email/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        service_id: config.serviceId,
        template_id: config.templateId,
        user_id: config.publicKey,
        accessToken: config.privateKey,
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
    const detailText = (await response.text().catch(() => '')).trim().slice(0, 200);
    throw new EmailJsError(
      'EmailJS returned HTTP ' + response.status + (detailText ? ': ' + detailText : '.'),
      response.status === 429,
    );
  }
}
