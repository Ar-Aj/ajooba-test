'use client';

import { useEffect, useState } from 'react';
import type { OAuthProvider, OAuthProvidersResponse } from '@ajooba/contracts';
import { fetchOAuthProviders, oauthStartUrl } from '@/lib/customer-session';

export function SocialSignIn({ next, screen }: { next: string; screen: 'login' | 'register' }) {
  const [config, setConfig] = useState<OAuthProvidersResponse | null>(null);

  useEffect(() => {
    let active = true;
    void fetchOAuthProviders().then((result) => {
      if (active) setConfig(result);
    });
    return () => {
      active = false;
    };
  }, []);

  if (!config?.providers.length) return null;

  return (
    <div className="space-y-4">
      <div className="space-y-2.5">
        {config.providers.map((provider) => (
          <a
            key={provider.id}
            href={oauthStartUrl(provider.id, screen, next, config.startBaseUrl)}
            className="btn-press flex min-h-11 w-full items-center justify-center gap-3 rounded-lg border border-ink-300 bg-white px-4 py-2.5 text-sm font-medium text-ink-900 hover:bg-cream-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-900"
          >
            <ProviderMark provider={provider.id} />
            Continue with {provider.label}
          </a>
        ))}
      </div>
      <div className="flex items-center gap-3 text-xs text-ink-500">
        <span className="h-px flex-1 bg-border" aria-hidden="true" />
        or use email
        <span className="h-px flex-1 bg-border" aria-hidden="true" />
      </div>
    </div>
  );
}

function ProviderMark({ provider }: { provider: OAuthProvider }) {
  if (provider === 'google') {
    return (
      <svg width="20" height="20" className="shrink-0" viewBox="0 0 48 48" aria-hidden="true">
        <path
          fill="#4285F4"
          d="M45.1 24.5c0-1.6-.14-3.1-.4-4.5H24v8.5h11.8c-.5 2.7-2 5-4.4 6.6v5.5h7.1c4.2-3.9 6.6-9.6 6.6-16.1Z"
        />
        <path
          fill="#34A853"
          d="M24 46c6 0 11-2 14.6-5.4l-7.1-5.5c-2 1.3-4.5 2.1-7.5 2.1-5.8 0-10.7-3.9-12.5-9.1H4.2v5.7C7.8 40.9 15.3 46 24 46Z"
        />
        <path
          fill="#FBBC05"
          d="M11.5 28.1c-.4-1.3-.7-2.7-.7-4.1s.3-2.8.7-4.1v-5.7H4.2A22 22 0 0 0 2 24c0 3.6.9 7 2.2 9.9l7.3-5.8Z"
        />
        <path
          fill="#EA4335"
          d="M24 10.7c3.3 0 6.2 1.1 8.5 3.3l6.3-6.3C35 4.1 30 2 24 2 15.3 2 7.8 7.1 4.2 14.2l7.3 5.7c1.8-5.2 6.7-9.2 12.5-9.2Z"
        />
      </svg>
    );
  }

  if (provider === 'facebook') {
    return (
      <svg width="20" height="20" className="shrink-0" viewBox="0 0 24 24" aria-hidden="true">
        <path
          fill="#1877F2"
          d="M24 12a12 12 0 1 0-13.9 11.9v-8.4H7v-3.5h3.1V9.4c0-3.1 1.8-4.8 4.6-4.8 1.3 0 2.7.23 2.7.23v3h-1.6c-1.5 0-2 .95-2 1.9v2.3h3.5l-.55 3.5h-2.9v8.4A12 12 0 0 0 24 12Z"
        />
      </svg>
    );
  }

  return null;
}
