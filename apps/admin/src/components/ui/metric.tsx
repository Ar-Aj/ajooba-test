import type { ReactNode } from 'react';
import { cn } from '@/lib/format';

/**
 * Clean metric card (`joy-card`) or flat statement cell.
 */
export function Metric({
  label,
  value,
  context,
  emphasis = false,
  tone = 'default',
  accent = false,
  className,
}: {
  label: string;
  value: string;
  context: string;
  emphasis?: boolean;
  tone?: 'default' | 'waiting' | 'fault' | 'brand';
  accent?: boolean;
  className?: string;
}) {
  return (
    <div className={cn('relative bg-white px-5 py-5 md:px-6 md:py-6', className)}>
      {accent ? (
        <span className="absolute inset-x-0 top-0 h-[2px] bg-rose-500" aria-hidden="true" />
      ) : null}
      <p className="text-[0.8125rem] font-normal text-ink-400">{label}</p>
      <p
        className={cn(
          'mt-2.5',
          emphasis ? 'metric-lead' : 'metric-value',
          tone === 'waiting' ? 'text-rose-700' : '',
          tone === 'fault' ? 'text-claret-600' : '',
          tone === 'brand' ? 'text-rose-600' : '',
          tone === 'default' ? 'text-ink-900' : '',
        )}
      >
        {value}
      </p>
      <p className="mt-2.5 text-[0.8125rem] leading-snug text-ink-500">{context}</p>
    </div>
  );
}

/**
 * Compact hairline metric row.
 */
export function Figure({
  label,
  value,
  note,
  tone = 'default',
}: {
  label: string;
  value: ReactNode;
  note?: string;
  tone?: 'default' | 'waiting' | 'fault' | 'brand';
}) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-border py-3 last:border-b-0">
      <span className="text-[0.875rem] text-ink-600">{label}</span>
      <span className="flex items-baseline gap-2">
        {note ? <span className="text-[0.75rem] text-ink-400">{note}</span> : null}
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
    </div>
  );
}

export function MetricRow({
  children,
  columns = 4,
}: {
  children: ReactNode;
  columns?: 2 | 3 | 4 | 5;
}) {
  const lg =
    columns === 5
      ? 'lg:grid-cols-5'
      : columns === 3
        ? 'lg:grid-cols-3'
        : columns === 2
          ? 'lg:grid-cols-2'
          : 'lg:grid-cols-4';
  return (
    <div
      className={cn(
        'joy-card grid grid-cols-1 gap-px overflow-hidden bg-border sm:grid-cols-2',
        lg,
      )}
    >
      {children}
    </div>
  );
}
