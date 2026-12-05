'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Field, Input } from '@/components/ui/form';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/toast';
import {
  CustomerAuthError,
  completePasswordReset,
  customerSession,
  passwordPolicyError,
  verifyPasswordResetToken,
} from '@/lib/customer-session';

type VerifyState =
  | { status: 'verifying' }
  | { status: 'ready'; grantToken: string }
  | { status: 'invalid'; message: string }
  | { status: 'done' };

/**
 * Redeem a single-use password reset token from the emailed recovery link and
 * let the customer save a new password.
 */
export function ResetPasswordForm() {
  const router = useRouter();
  const params = useSearchParams();
  const { toast } = useToast();
  const token = params.get('token')?.trim() ?? '';

  const [state, setState] = useState<VerifyState>(() =>
    token
      ? { status: 'verifying' }
      : {
          status: 'invalid',
          message: 'This password reset link is incomplete. Please request a new one.',
        },
  );
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const verifiedTokenRef = useRef<string | null>(null);

  useEffect(() => {
    if (!token || verifiedTokenRef.current === token) return;
    verifiedTokenRef.current = token;

    window.history.replaceState(window.history.state, '', '/reset-password');

    let active = true;
    void verifyPasswordResetToken(token)
      .then((result) => {
        if (!active) return;
        setState({ status: 'ready', grantToken: result.grantToken });
      })
      .catch((error) => {
        if (!active) return;
        const message =
          error instanceof CustomerAuthError
            ? error.message
            : 'This password reset link is no longer valid. Please request a new one.';
        setState({ status: 'invalid', message });
      });

    return () => {
      active = false;
    };
  }, [token]);

  const validate = () => {
    const out: Record<string, string> = {};
    const policy = passwordPolicyError(newPassword);
    if (policy) {
      out.newPassword = policy;
    }
    if (confirmPassword !== newPassword) {
      out.confirmPassword = 'Passwords do not match.';
    }
    setErrors(out);
    return Object.keys(out).length === 0;
  };

  const onSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (state.status !== 'ready' || busy || !validate()) return;

    setBusy(true);
    try {
      await completePasswordReset({ grantToken: state.grantToken, newPassword });
      customerSession.clear();
      setState({ status: 'done' });
      toast({
        title: 'Password updated',
        description: 'Sign in with your new password.',
        tone: 'success',
      });
      window.setTimeout(() => {
        router.replace('/login');
      }, 1200);
    } catch (error) {
      const message =
        error instanceof CustomerAuthError
          ? error.message
          : 'Could not update your password. Please request a new reset link.';
      toast({ title: 'Could not reset password', description: message, tone: 'warning' });
      if (error instanceof CustomerAuthError && error.code !== 'CONFLICT') {
        setState({ status: 'invalid', message });
      }
    } finally {
      setBusy(false);
    }
  };

  if (state.status === 'verifying') {
    return (
      <p role="status" className="py-4 text-center text-sm text-ink-600">
        Verifying your reset link…
      </p>
    );
  }

  if (state.status === 'invalid') {
    return (
      <div className="space-y-4 text-center">
        <p role="alert" className="text-sm text-claret-700">
          {state.message}
        </p>
        <Link href="/forgot-password" className="inline-block">
          <Button type="button">Request a new reset link</Button>
        </Link>
      </div>
    );
  }

  if (state.status === 'done') {
    return (
      <div className="space-y-4 text-center">
        <p role="status" className="text-sm text-ink-700">
          Your password has been updated. Redirecting to sign in…
        </p>
        <Link href="/login" className="inline-block">
          <Button type="button">Sign in now</Button>
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      <Field
        label="New password"
        htmlFor="reset-new-password"
        error={errors.newPassword}
        hint="At least 10 characters with letters and a number."
      >
        <Input
          id="reset-new-password"
          type="password"
          autoComplete="new-password"
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
          aria-invalid={Boolean(errors.newPassword)}
          required
        />
      </Field>
      <Field label="Confirm new password" htmlFor="reset-confirm-password" error={errors.confirmPassword}>
        <Input
          id="reset-confirm-password"
          type="password"
          autoComplete="new-password"
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          aria-invalid={Boolean(errors.confirmPassword)}
          required
        />
      </Field>
      <Button type="submit" disabled={busy} className="w-full" size="lg">
        {busy ? 'Saving password…' : 'Save new password'}
      </Button>
    </form>
  );
}
