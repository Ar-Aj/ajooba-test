'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Ban, Check } from 'lucide-react';
import type { OrderStatus } from '@ajooba/contracts';
import {
  TRANSITION_COPY,
  buildOrderPipelineState,
  type OrderPipelineStageView,
} from '@/lib/order-lifecycle';
import { cn } from '@/lib/format';
import { adminPath } from '@/lib/public-path';

function stageCardStyle(stage: OrderPipelineStageView): string {
  switch (stage.visualState) {
    case 'current':
      return 'rounded-[14px] border-rose-400 bg-rose-50/70';
    case 'done':
      return 'rounded-[14px] border-border bg-white';
    case 'next':
      return 'rounded-[14px] border-rose-200 bg-cream-50/80';
    case 'halted':
      return 'rounded-[14px] border-border bg-cream-50/60 opacity-75';
    default:
      return 'rounded-[14px] border-border bg-cream-50/40';
  }
}

function stageBadgeStyle(stage: OrderPipelineStageView): string {
  switch (stage.visualState) {
    case 'current':
      return 'bg-rose-600 text-white';
    case 'done':
      return 'bg-ink-900 text-white';
    case 'next':
      return 'border border-rose-500 bg-white text-rose-700';
    default:
      return 'border border-border-strong bg-white text-ink-400';
  }
}

/**
 * The order status stage-line pipeline.
 *
 * Shows all forward lifecycle stages (`Placed → Processing → Shipped → Delivered`)
 * with where the order currently sits, the final step marker, and `Cancel order`
 * separated at the end — while letting the API remain the final authority.
 */
export function OrderStatusControl({
  orderId,
  current,
  orderNumber,
  canConfirm,
  carrierManaged,
}: {
  orderId: string;
  current: OrderStatus;
  orderNumber: string;
  canConfirm: boolean;
  carrierManaged: boolean;
}) {
  const router = useRouter();
  const [pending, setPending] = useState<OrderStatus | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pipeline = buildOrderPipelineState(current, { canConfirm, carrierManaged });

  async function submit() {
    if (!pending) return;
    setBusy(true);
    setError(null);

    try {
      const response = await fetch(
        adminPath('/api/admin/orders/' + encodeURIComponent(orderId) + '/status'),
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: pending, ...(note.trim() ? { note: note.trim() } : {}) }),
        },
      );

      const body = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: { message?: string };
      };

      if (!response.ok || !body.ok) {
        setError(body.error?.message ?? 'The status change was refused.');
        return;
      }

      setPending(null);
      setNote('');
      router.refresh();
    } catch {
      setError('Could not reach the admin API. The order has not been changed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      {pipeline.isCancelled ? (
        <div
          role="status"
          className="flex items-center gap-2 border border-claret-600/30 bg-claret-50 px-3 py-2 text-sm text-claret-800"
        >
          <Ban className="h-4 w-4 shrink-0" strokeWidth={1.75} />
          <span>This order is cancelled and its stock has been returned to the catalogue.</span>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
        {pipeline.stages.map((stage, index) => {
          const isLastForward = index === pipeline.stages.length - 1;
          return (
            <div key={stage.status} className="relative flex flex-col">
              <div
                className={cn(
                  'flex flex-1 flex-col justify-between border p-3 transition-colors',
                  stageCardStyle(stage),
                )}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={cn(
                        'inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold tabular-nums',
                        stageBadgeStyle(stage),
                      )}
                    >
                      {stage.visualState === 'done' ||
                      (stage.visualState === 'current' && stage.isFinal) ? (
                        <Check className="h-3.5 w-3.5" strokeWidth={2.25} />
                      ) : (
                        stage.stepNumber
                      )}
                    </span>

                    <div className="flex flex-wrap justify-end gap-1">
                      {stage.visualState === 'current' ? (
                        <span className="border border-rose-500/40 bg-white px-1.5 py-0.5 text-[0.6875rem] font-semibold uppercase tracking-wide text-rose-800">
                          Current
                        </span>
                      ) : null}
                      {stage.isFinal ? (
                        <span className="border border-ink-300 bg-white px-1.5 py-0.5 text-[0.6875rem] font-medium uppercase tracking-wide text-ink-600">
                          Final step
                        </span>
                      ) : null}
                    </div>
                  </div>

                  <p className="mt-2.5 text-sm font-semibold text-ink-900">{stage.title}</p>
                  <p className="mt-0.5 text-xs leading-snug text-ink-500">{stage.description}</p>
                </div>

                <div className="mt-3">
                  {stage.actionStatus && stage.actionLabel ? (
                    <button
                      type="button"
                      onClick={() => {
                        setPending(stage.actionStatus);
                        setError(null);
                      }}
                      className={cn(
                        'btn btn-sm w-full',
                        stage.actionStatus === 'processing' ? 'btn-primary' : 'btn-secondary',
                      )}
                    >
                      {stage.actionLabel}
                    </button>
                  ) : stage.blockedReason ? (
                    <p className="text-xs font-medium text-ink-600">{stage.blockedReason}</p>
                  ) : stage.visualState === 'done' ? (
                    <p className="text-xs font-medium text-ink-500">Completed</p>
                  ) : stage.visualState === 'current' && !stage.isFinal ? (
                    <p className="text-xs font-medium text-rose-800">Here right now</p>
                  ) : stage.visualState === 'current' && stage.isFinal ? (
                    <p className="text-xs font-medium text-rose-800">Order complete</p>
                  ) : (
                    <p className="text-xs text-ink-400">Waiting</p>
                  )}
                </div>
              </div>

              {!isLastForward ? (
                <div
                  aria-hidden="true"
                  className="pointer-events-none hidden xl:block xl:absolute xl:-right-3 xl:top-1/2 xl:h-px xl:w-3 xl:-translate-y-1/2 xl:bg-border-strong"
                />
              ) : null}
            </div>
          );
        })}

        {/* Terminal cancellation option separated at the end of the line */}
        <div
          className={cn(
            'flex flex-col justify-between rounded-[14px] border p-3.5',
            pipeline.isCancelled
              ? 'border-claret-600/40 bg-claret-50'
              : 'border-dashed border-border-strong bg-cream-50/50',
          )}
        >
          <div>
            <div className="flex items-center justify-between gap-2">
              <span
                className={cn(
                  'inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold',
                  pipeline.isCancelled
                    ? 'bg-claret-600 text-white'
                    : 'border border-claret-600/40 bg-white text-claret-700',
                )}
              >
                <Ban className="h-3.5 w-3.5" strokeWidth={2} />
              </span>
              <span className="text-[0.6875rem] font-medium uppercase tracking-wide text-ink-500">
                End option
              </span>
            </div>
            <p className="mt-2.5 text-sm font-semibold text-ink-900">Cancel order</p>
            <p className="mt-0.5 text-xs leading-snug text-ink-500">
              Stops fulfilment &amp; returns stock
            </p>
          </div>

          <div className="mt-3">
            {pipeline.isCancelled ? (
              <p className="text-xs font-semibold text-claret-700">Cancelled</p>
            ) : pipeline.isCompleted ? (
              <p className="text-xs text-ink-400">Delivered — locked</p>
            ) : pipeline.cancel.visible ? (
              <div>
                <button
                  type="button"
                  disabled={!pipeline.cancel.enabled}
                  onClick={() => {
                    setPending('cancelled');
                    setError(null);
                  }}
                  className="btn btn-sm btn-danger w-full"
                >
                  Cancel order
                </button>
                {pipeline.cancel.blockedReason ? (
                  <p className="mt-1.5 text-[0.6875rem] leading-tight text-ink-600">
                    {pipeline.cancel.blockedReason}
                  </p>
                ) : null}
              </div>
            ) : (
              <p className="text-xs text-ink-400">Unavailable</p>
            )}
          </div>
        </div>
      </div>

      {pending ? (
        <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
          <div
            className="absolute inset-0 bg-ink-950/45 backdrop-blur-[2px]"
            onClick={() => (busy ? undefined : setPending(null))}
            aria-hidden="true"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="transition-title"
            className="relative max-h-[90dvh] w-full max-w-md overflow-y-auto overscroll-contain rounded-t-[20px] bg-white p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))] shadow-[var(--shadow-elevated)] sm:rounded-[20px] sm:pb-5"
          >
            <h2 id="transition-title" className="step-md font-semibold text-ink-900">
              {TRANSITION_COPY[pending].label}
            </h2>
            <p className="step-sm mt-1.5 text-ink-600">{TRANSITION_COPY[pending].intent}</p>

            <dl className="mt-4 border border-border bg-panel-50 p-3">
              <div className="flex items-baseline justify-between gap-3">
                <dt className="label-cap text-ink-400">Order</dt>
                <dd className="font-mono text-[0.75rem] text-ink-900">{orderNumber}</dd>
              </div>
              <div className="mt-1.5 flex items-baseline justify-between gap-3">
                <dt className="label-cap text-ink-400">From → to</dt>
                <dd className="step-sm text-ink-900">
                  {current} → <span className="font-medium">{pending}</span>
                </dd>
              </div>
            </dl>

            <label htmlFor="transition-note" className="label-cap mt-4 block text-ink-500">
              Note (optional, stored in the audit log)
            </label>
            <textarea
              id="transition-note"
              value={note}
              onChange={(event) => setNote(event.target.value)}
              rows={2}
              maxLength={500}
              className="field mt-1"
              placeholder="e.g. customer asked to hold delivery until Monday"
            />

            {error ? (
              <p
                role="alert"
                className="step-sm mt-3 border border-red-200 bg-red-50 p-2 text-red-800"
              >
                {error}
              </p>
            ) : null}

            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPending(null)}
                disabled={busy}
                className="btn btn-secondary"
              >
                Keep as is
              </button>
              <button
                type="button"
                onClick={submit}
                disabled={busy}
                className={cn(
                  'btn',
                  TRANSITION_COPY[pending].destructive ? 'btn-danger' : 'btn-primary',
                )}
              >
                {busy ? 'Saving…' : TRANSITION_COPY[pending].label}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
