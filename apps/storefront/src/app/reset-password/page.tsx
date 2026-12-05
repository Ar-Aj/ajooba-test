import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { ResetPasswordForm } from '@/features/auth/components/reset-password-form';

export const metadata: Metadata = {
  title: 'Choose a new password',
  description: 'Set a new password for your Ajooba Footwear account.',
  robots: { index: false, follow: false },
};

export default function ResetPasswordPage() {
  return (
    <div className="container-page py-10 md:py-16">
      <div className="mx-auto max-w-md">
        <header className="mb-8 text-center">
          <h1 className="font-display text-3xl">Choose a new password</h1>
          <p className="mt-2 text-sm text-ink-500">
            Enter a new password below to regain access to your account.
          </p>
        </header>
        <div className="rounded-2xl border border-ink-200 bg-white p-6">
          <Suspense fallback={null}>
            <ResetPasswordForm />
          </Suspense>
        </div>
        <p className="mt-4 text-center text-sm">
          <Link href="/login" className="text-ink-700 underline-offset-4 hover:underline">
            Back to sign in
          </Link>
        </p>
      </div>
    </div>
  );
}
