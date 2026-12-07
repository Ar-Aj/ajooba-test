import type { ReactNode } from 'react';
import { cn } from '@/lib/format';

/**
 * Minimalist editorial page header on white canvas.
 * Regular-weight serif title + optional meta facts + pill actions.
 */
export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
  meta,
  className,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: ReactNode;
  meta?: ReactNode;
  className?: string;
}) {
  return (
    <header className={cn('bg-white', className)}>
      <div className="container-page pb-2 pt-5 md:pb-3 md:pt-9">
        <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between md:gap-10">
          <div className="min-w-0">
            {eyebrow ? <p className="label-cap mb-1.5">{eyebrow}</p> : null}
            <h1 className="step-lg text-ink-900">{title}</h1>
            {description ? (
              <p className="mt-2 max-w-[58ch] text-[0.9375rem] leading-relaxed text-ink-500 [text-wrap:pretty]">
                {description}
              </p>
            ) : null}
            {meta ? (
              <div className="mt-4 grid grid-cols-2 gap-x-6 gap-y-3 border-t border-border pt-4 sm:flex sm:flex-wrap sm:items-center sm:gap-x-8">
                {meta}
              </div>
            ) : null}
          </div>
          {actions ? (
            <div className="flex shrink-0 flex-wrap items-center gap-2 max-md:w-full max-md:[&>*]:flex-1">
              {actions}
            </div>
          ) : null}
        </div>
      </div>
    </header>
  );
}

export function HeaderFact({
  label,
  value,
  tone = 'default',
}: {
  label: string;
  value: ReactNode;
  tone?: 'default' | 'waiting' | 'fault' | 'brand';
}) {
  return (
    <span className="flex flex-col gap-0.5">
      <span className="text-[0.75rem] text-ink-400">{label}</span>
      <span
        className={cn(
          'text-[0.9375rem] font-medium tabular-nums',
          tone === 'waiting' ? 'text-rose-700' : '',
          tone === 'fault' ? 'text-claret-600' : '',
          tone === 'brand' ? 'text-rose-600' : '',
          tone === 'default' ? 'text-ink-900' : '',
        )}
      >
        {value}
      </span>
    </span>
  );
}

/**
 * Soft white container card (`joy-card` / `.sheet`).
 * Clean typography, soft shadow, zero decorative sidebars or tinted slabs.
 */
export function Panel({
  title,
  description,
  actions,
  children,
  flush = false,
  className,
  id,
}: {
  title?: string;
  description?: string;
  actions?: ReactNode;
  children: ReactNode;
  flush?: boolean;
  className?: string;
  id?: string;
}) {
  return (
    <section className={cn('sheet', className)} id={id}>
      {title ? (
        <div className="sheet-head">
          <div className="min-w-0">
            <h2 className="font-sans text-[1rem] font-medium tracking-[-0.005em] text-ink-900">
              {title}
            </h2>
            {description ? (
              <p className="mt-0.5 max-w-[60ch] text-[0.8125rem] leading-relaxed text-ink-400">
                {description}
              </p>
            ) : null}
          </div>
          {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
        </div>
      ) : null}
      <div className={flush ? '' : 'p-5 md:p-6'}>{children}</div>
    </section>
  );
}

export function EmptyState({
  title,
  description,
  action,
  className,
}: {
  title: string;
  description: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('px-6 py-14 text-center', className)}>
      <span
        className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-cream-50"
        aria-hidden="true"
      >
        <span className="h-2 w-2 rounded-full bg-rose-500" />
      </span>
      <p className="font-serif text-[1.375rem] text-ink-900">{title}</p>
      <p className="mx-auto mt-2 max-w-[44ch] text-[0.9375rem] leading-relaxed text-ink-500">
        {description}
      </p>
      {action ? <div className="mt-6 flex flex-wrap justify-center gap-2">{action}</div> : null}
    </div>
  );
}

export function Notice({
  tone = 'info',
  title,
  children,
  action,
}: {
  tone?: 'info' | 'warning' | 'error';
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  const styles = {
    info: 'border-border bg-cream-50 text-ink-700',
    warning: 'border-rose-200 bg-rose-50 text-rose-800',
    error: 'border-red-200 bg-red-50 text-claret-800',
  } as const;

  const prefix = { info: '', warning: 'Notice — ', error: 'Error — ' } as const;

  return (
    <div
      className={cn('rounded-[14px] border p-4 md:p-5', styles[tone])}
      role={tone === 'error' ? 'alert' : 'status'}
    >
      <p className="text-[0.9375rem] font-medium">
        {prefix[tone]}
        {title}
      </p>
      {children ? (
        <div className="mt-1 text-[0.875rem] leading-relaxed opacity-85">{children}</div>
      ) : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function WindowTabs({
  windows,
  active,
  hrefFor,
}: {
  windows: readonly { days: number; label: string }[];
  active: number;
  hrefFor: (days: number) => string;
}) {
  return (
    <div className="grid w-full grid-cols-3 rounded-[12px] bg-cream-50 p-1 sm:inline-flex sm:w-auto">
      {windows.map((window) => (
        <a
          key={window.days}
          href={hrefFor(window.days)}
          aria-current={window.days === active ? 'page' : undefined}
          className={cn(
            'btn-press flex min-h-10 items-center justify-center rounded-[9px] px-3 py-1.5 text-center text-[0.875rem] sm:px-3.5',
            window.days === active
              ? 'bg-white font-medium text-ink-900 shadow-[var(--shadow-card)]'
              : 'font-normal text-ink-500 active:bg-white/60 [@media(hover:hover)_and_(pointer:fine)]:hover:text-ink-900',
          )}
        >
          {window.label}
        </a>
      ))}
    </div>
  );
}
