import { Suspense } from 'react';
import type { Metadata } from 'next';
import { LoginForm } from '@/features/auth/components/login-form';

/**
 * Minimalist Ajooba Footwear Admin sign-in.
 */

export const metadata: Metadata = {
  title: 'Sign in',
};

const HIGHLIGHTS = [
  {
    title: 'Orders & Dispatch',
    detail: 'Live customer checkout, Razorpay settlement, and Shiprocket dispatch stages.',
  },
  {
    title: 'Catalogue & Stock',
    detail: 'Designs, colourways, SKU pricing, and movement-audited warehouse inventory.',
  },
  {
    title: 'Full Audit Trail',
    detail: 'Every operational change is recorded with attribution and timestamps.',
  },
] as const;

export default function AdminLoginPage() {
  return (
    <main className="min-h-dvh bg-background p-4 md:p-8 lg:flex lg:items-center lg:justify-center">
      <div className="mx-auto grid w-full max-w-5xl overflow-hidden rounded-[24px] bg-white shadow-[var(--shadow-window)] lg:grid-cols-[1.05fr_1fr]">
        {/* ---- Left editorial brand surface ---------------------------- */}
        <section className="flex flex-col justify-between bg-cream-50 px-7 py-9 md:px-10 md:py-12">
          <div>
            <p className="flex items-baseline gap-2.5">
              <span className="font-serif text-[1.75rem] tracking-[0.02em] text-ink-900">
                Ajooba
              </span>
              <span className="rounded-full bg-rose-100 px-2.5 py-0.5 text-[0.75rem] font-medium text-rose-700">
                Admin
              </span>
            </p>

            <h1 className="step-xl mt-10 max-w-[14ch] text-ink-900">
              Operations, <em className="italic text-rose-700">clarified</em>.
            </h1>
            <p className="mt-4 max-w-sm text-[0.9375rem] leading-relaxed text-ink-500">
              Orders, catalogue, inventory, and dispatch for Ajooba Footwear.
            </p>
          </div>

          <ul className="mt-10 divide-y divide-border border-t border-border">
            {HIGHLIGHTS.map((item) => (
              <li key={item.title} className="py-4 first:pt-4 last:pb-0">
                <p className="text-[0.9375rem] font-medium text-ink-900">{item.title}</p>
                <p className="mt-0.5 text-[0.8125rem] leading-relaxed text-ink-500">
                  {item.detail}
                </p>
              </li>
            ))}
          </ul>
        </section>

        {/* ---- Right clean sign-in form -------------------------------- */}
        <section className="flex flex-col justify-center bg-white px-7 py-10 md:px-12 md:py-14">
          <div className="mx-auto w-full max-w-sm">
            <Suspense fallback={<LoginSkeleton />}>
              <LoginForm />
            </Suspense>

            <p className="mt-8 border-t border-border pt-5 text-[0.8125rem] leading-relaxed text-ink-400">
              Restricted to authorised Ajooba administrators. Sessions stay active for up to 30
              days on trusted devices.
            </p>
          </div>
        </section>
      </div>
    </main>
  );
}

function LoginSkeleton() {
  return (
    <div aria-hidden="true">
      <div className="h-8 w-36 rounded-[10px] bg-cream-50" />
      <div className="mt-3 h-4 w-52 rounded-[8px] bg-cream-50" />
      <div className="mt-8 space-y-5">
        <div className="h-14 rounded-[12px] bg-cream-50" />
        <div className="h-14 rounded-[12px] bg-cream-50" />
        <div className="h-12 rounded-[12px] bg-ink-100" />
      </div>
    </div>
  );
}
