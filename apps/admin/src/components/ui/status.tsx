import type { ReactNode } from 'react';
import { cn } from '@/lib/format';

/**
 * Quiet status indicator: 6px dot + calm neutral label (`joy-dashboards` spec).
 * Semantic tone applies to the dot via `::before`, while text stays legible and quiet.
 */
export type StatusTone = 'neutral' | 'active' | 'waiting' | 'fault';

const DOT_CLASS: Record<StatusTone, string> = {
  neutral: 'text-ink-400',
  active: 'text-rose-600',
  waiting: 'text-rose-500',
  fault: 'text-claret-600',
};

export function Status({
  tone = 'neutral',
  children,
  className,
}: {
  tone?: StatusTone;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span className={cn('inline-flex items-center gap-2 text-[0.8125rem] font-medium whitespace-nowrap', className)}>
      <span
        aria-hidden="true"
        className={cn('inline-block h-1.5 w-1.5 rounded-full bg-current shrink-0', DOT_CLASS[tone])}
      />
      <span className={tone === 'fault' ? 'text-claret-700' : 'text-ink-600'}>{children}</span>
    </span>
  );
}

export function orderStatusTone(status: string): StatusTone {
  switch (status) {
    case 'placed':
      return 'waiting';
    case 'processing':
    case 'shipped':
      return 'active';
    case 'completed':
      return 'neutral';
    case 'cancelled':
      return 'fault';
    default:
      return 'neutral';
  }
}

export function paymentStatusTone(status: string): StatusTone {
  switch (status) {
    case 'paid':
      return 'active';
    case 'pending':
      return 'waiting';
    case 'failed':
      return 'fault';
    case 'refunded':
    case 'partially_refunded':
      return 'neutral';
    default:
      return 'neutral';
  }
}

export function stockLevel(stock: number): { label: string; tone: StatusTone } {
  if (stock <= 0) return { label: 'Out of stock', tone: 'fault' };
  if (stock <= 3) return { label: 'Low', tone: 'waiting' };
  return { label: 'In stock', tone: 'active' };
}
