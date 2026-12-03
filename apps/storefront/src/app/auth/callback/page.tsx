'use client';

import { useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { acceptOAuthSession } from '@/lib/customer-session';

export default function OAuthCallbackPage() {
  const router = useRouter();
  const exchange = useRef<ReturnType<typeof acceptOAuthSession> | null>(null);

  useEffect(() => {
    if (!exchange.current) {
      const { hash, pathname, search } = window.location;
      window.history.replaceState(window.history.state, '', pathname + search);
      exchange.current = acceptOAuthSession(hash).catch(() => null);
    }

    let active = true;
    void exchange.current.then((result) => {
      if (active) router.replace(result?.next ?? '/login?error=oauth_failed');
    });
    return () => {
      active = false;
    };
  }, [router]);

  return (
    <div className="container-page flex min-h-[50dvh] items-center justify-center py-16">
      <p role="status" className="step-lg text-ink-900">
        Signing you in…
      </p>
    </div>
  );
}
