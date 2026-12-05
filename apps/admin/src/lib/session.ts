import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { ADMIN_COOKIE } from '@/lib/admin-auth';
import { adminPath } from '@/lib/public-path';

export { ADMIN_COOKIE };

/** The administrator's raw access token, or `null`. Server-side only. */
export async function readToken(): Promise<string | null> {
  return (await cookies()).get(ADMIN_COOKIE)?.value ?? null;
}

/**
 * Send the visitor to sign-in, preserving where they were headed.
 *
 * `next` is validated by the login screen before it is used as a redirect
 * target, so a crafted value cannot bounce an authenticated administrator to an
 * external origin.
 */
export function redirectToLogin(from?: string): never {
  const target = from ? adminPath('/login?next=' + encodeURIComponent(from)) : adminPath('/login');
  redirect(target);
}

/** Require a session. Redirects to sign-in when there is none. */
export async function requireSession(from?: string): Promise<string> {
  const token = await readToken();
  if (!token) redirectToLogin(from);
  return token;
}
