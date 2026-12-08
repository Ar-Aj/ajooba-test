'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { Ban, Check, ExternalLink, RefreshCw } from 'lucide-react';
import type { Order, Shipment, ShippingConfiguration } from '@ajooba/contracts';
import { buildShiprocketPipelineState, type ShiprocketStageView } from '@/lib/order-lifecycle';
import { cn } from '@/lib/format';
import { adminPath } from '@/lib/public-path';

const measurements = [
  { name: 'weight', label: 'Weight (kg)', minimum: 0.01, maximum: 100, step: 0.01, defaultValue: 0.8 },
  { name: 'length', label: 'Length (cm)', minimum: 0.6, maximum: 200, step: 0.1, defaultValue: 30 },
  { name: 'breadth', label: 'Width (cm)', minimum: 0.6, maximum: 200, step: 0.1, defaultValue: 20 },
  { name: 'height', label: 'Height (cm)', minimum: 0.6, maximum: 200, step: 0.1, defaultValue: 12 },
] as const;

type Action = 'create' | 'awb' | 'pickup' | 'manifest' | 'refresh' | 'cancel';

function httpsLink(value?: string | null): string | undefined {
  if (!value) return;
  try {
    const url = new URL(value);
    if (url.protocol === 'https:') return url.href;
  } catch {
    return;
  }
}

function shiprocketCardClass(stage: ShiprocketStageView): string {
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

function shiprocketBadgeClass(stage: ShiprocketStageView): string {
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

export function ShipmentControl({
  order,
  shipment,
  configuration,
  canWrite,
}: {
  order: Order;
  shipment: Shipment | null;
  configuration: ShippingConfiguration;
  canWrite: boolean;
}) {
  const router = useRouter();
  const [method, setMethod] = useState(configuration.missing.length ? 'manual' : 'shiprocket');
  const [busy, setBusy] = useState<Action | null>(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const active = Boolean(shipment && shipment.status !== 'cancelled' && shipment.status !== 'failed');
  const label = httpsLink(shipment?.labelUrl);
  const manifest = httpsLink(shipment?.manifestUrl);
  const tracking = httpsLink(shipment?.trackingUrl);
  const showShiprocketPipeline = shipment?.provider === 'shiprocket';
  const shiprocketStages = buildShiprocketPipelineState(showShiprocketPipeline ? shipment : null);

  async function act(action: Action, payload?: unknown) {
    if (busy) return;
    setBusy(action);
    setNotice('');
    setError('');
    try {
      const response = await fetch(adminPath('/api/admin/shipments'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          id: action === 'create' ? order.id : shipment?.id,
          payload,
        }),
      });
      const result = await response.json();
      if (!response.ok || !result.ok) {
        throw new Error(result.error?.message ?? 'Could not complete the shipment action.');
      }
      setNotice(action === 'refresh' ? 'Shiprocket tracking refreshed.' : 'Shipment updated.');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Shipment action failed.');
    } finally {
      router.refresh();
      setBusy(null);
    }
  }

  function book(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    if (method === 'manual') {
      const trackingUrl = String(fields.get('trackingUrl') ?? '').trim();
      void act('create', {
        manual: {
          courierName: fields.get('courier'),
          awbCode: fields.get('awb'),
          ...(trackingUrl ? { trackingUrl } : {}),
        },
      });
      return;
    }
    void act('create', {
      parcel: Object.fromEntries(measurements.map(({ name }) => [name, Number(fields.get(name))])),
    });
  }

  return (
    <div className="space-y-4">
      {shipment && (
        <div className="rounded-[14px] border border-border bg-cream-50/60 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-sm font-semibold text-ink-900">
                {shipment.courierName ??
                  (shipment.provider === 'manual' ? 'Manual courier' : 'Shiprocket')}{' '}
                · {(shipment.trackingStatus ?? shipment.status).replaceAll('_', ' ')}
              </p>
              <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-600">
                {shipment.providerOrderId && (
                  <span className="font-mono">SR Order #{shipment.providerOrderId}</span>
                )}
                {shipment.awbCode && <span className="font-mono">AWB {shipment.awbCode}</span>}
                {shipment.estimatedDelivery && <span>ETA {shipment.estimatedDelivery}</span>}
                {shipment.pickupRequestedAt && <span>Pickup requested</span>}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {label && (
                <a className="btn btn-secondary btn-sm" href={label} target="_blank" rel="noreferrer">
                  Label <ExternalLink className="ml-1.5 h-3.5 w-3.5" strokeWidth={1.75} />
                </a>
              )}
              {manifest && (
                <a
                  className="btn btn-secondary btn-sm"
                  href={manifest}
                  target="_blank"
                  rel="noreferrer"
                >
                  Manifest <ExternalLink className="ml-1.5 h-3.5 w-3.5" strokeWidth={1.75} />
                </a>
              )}
              {tracking && (
                <a
                  className="btn btn-secondary btn-sm"
                  href={tracking}
                  target="_blank"
                  rel="noreferrer"
                >
                  Track <ExternalLink className="ml-1.5 h-3.5 w-3.5" strokeWidth={1.75} />
                </a>
              )}
              {canWrite && active && shipment.provider === 'shiprocket' && shipment.providerShipmentId && (
                <button
                  className="btn btn-secondary btn-sm"
                  type="button"
                  disabled={Boolean(busy)}
                  onClick={() => void act('refresh')}
                >
                  <RefreshCw className={cn('mr-1.5 h-3.5 w-3.5', busy === 'refresh' && 'animate-spin')} />
                  Refresh tracking
                </button>
              )}
            </div>
          </div>

          {shipment.failureReason && (
            <p
              role="status"
              className="mt-2.5 border border-claret-600/30 bg-claret-50 px-2.5 py-1.5 text-xs text-claret-800"
            >
              {shipment.failureReason}
            </p>
          )}
        </div>
      )}

      {showShiprocketPipeline && (
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          {shiprocketStages.map((stage) => (
            <div
              key={stage.id}
              className={cn('flex flex-col justify-between border p-3', shiprocketCardClass(stage))}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={cn(
                      'inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[0.6875rem] font-semibold tabular-nums',
                      shiprocketBadgeClass(stage),
                    )}
                  >
                    {stage.visualState === 'done' ||
                    (stage.visualState === 'current' && stage.isFinal) ? (
                      <Check className="h-3 w-3" strokeWidth={2.25} />
                    ) : (
                      stage.stepNumber
                    )}
                  </span>

                  <div className="flex flex-wrap justify-end gap-1">
                    {stage.visualState === 'current' && (
                      <span className="border border-rose-500/40 bg-white px-1.5 py-0.5 text-[0.625rem] font-semibold uppercase tracking-wide text-rose-800">
                        Current
                      </span>
                    )}
                    {stage.isFinal && (
                      <span className="border border-ink-300 bg-white px-1.5 py-0.5 text-[0.625rem] font-medium uppercase tracking-wide text-ink-600">
                        Final step
                      </span>
                    )}
                  </div>
                </div>

                <p className="mt-2 text-sm font-semibold text-ink-900">{stage.title}</p>
                {stage.note && <p className="mt-0.5 text-xs text-ink-600">{stage.note}</p>}
              </div>

              <div className="mt-2.5">
                {canWrite && active && stage.id === 'booked' && shipment.status === 'pending' && (
                  <button
                    className="btn btn-primary btn-sm w-full"
                    type="button"
                    disabled={Boolean(busy)}
                    onClick={() => void act('refresh')}
                  >
                    Check booking
                  </button>
                )}

                {canWrite &&
                  active &&
                  stage.id === 'awb' &&
                  shipment.providerShipmentId &&
                  (shipment.status === 'created' ||
                    (shipment.status === 'awb_assigned' && !label)) && (
                    <button
                      className="btn btn-primary btn-sm w-full"
                      type="button"
                      disabled={Boolean(busy)}
                      onClick={() => void act('awb')}
                    >
                      Generate label
                    </button>
                  )}

                {canWrite &&
                  active &&
                  stage.id === 'pickup' &&
                  shipment.providerShipmentId &&
                  label &&
                  !shipment.pickupRequestedAt &&
                  shipment.status === 'awb_assigned' && (
                    <button
                      className="btn btn-primary btn-sm w-full"
                      type="button"
                      disabled={Boolean(busy)}
                      onClick={() => void act('pickup')}
                    >
                      Request pickup
                    </button>
                  )}

                {canWrite &&
                  active &&
                  stage.id === 'manifest' &&
                  shipment.providerShipmentId &&
                  shipment.pickupRequestedAt &&
                  !manifest &&
                  ['awb_assigned', 'manifested'].includes(shipment.status) && (
                    <button
                      className="btn btn-secondary btn-sm w-full"
                      type="button"
                      disabled={Boolean(busy)}
                      onClick={() => void act('manifest')}
                    >
                      Generate manifest
                    </button>
                  )}

                {canWrite &&
                  active &&
                  stage.id === 'shipped' &&
                  shipment.providerShipmentId &&
                  ['awb_assigned', 'manifested', 'shipped', 'out_for_delivery'].includes(
                    shipment.status,
                  ) && (
                    <button
                      className="btn btn-secondary btn-sm w-full"
                      type="button"
                      disabled={Boolean(busy)}
                      onClick={() => void act('refresh')}
                    >
                      Sync Shiprocket
                    </button>
                  )}
              </div>
            </div>
          ))}

          {/* End option: Cancel Shiprocket shipment before collection */}
          <div
            className={cn(
              'flex flex-col justify-between rounded-[14px] border p-3',
              shipment.status === 'cancelled'
                ? 'border-claret-600/40 bg-claret-50'
                : 'border-dashed border-border-strong bg-cream-50/50',
            )}
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <span
                  className={cn(
                    'inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs font-semibold',
                    shipment.status === 'cancelled'
                      ? 'bg-claret-600 text-white'
                      : 'border border-claret-600/40 bg-white text-claret-700',
                  )}
                >
                  <Ban className="h-3 w-3" strokeWidth={2} />
                </span>
                <span className="text-[0.625rem] font-medium uppercase tracking-wide text-ink-500">
                  End option
                </span>
              </div>
              <p className="mt-2 text-sm font-semibold text-ink-900">Cancel shipment</p>
            </div>

            <div className="mt-2.5">
              {shipment.status === 'cancelled' ? (
                <p className="text-xs font-semibold text-claret-700">Shipment cancelled</p>
              ) : shipment.status === 'delivered' ? (
                <p className="text-xs text-ink-400">Delivered — locked</p>
              ) : canWrite && ['created', 'awb_assigned', 'manifested'].includes(shipment.status) ? (
                <form
                  className="space-y-2"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void act('cancel', { reason: new FormData(event.currentTarget).get('reason') });
                  }}
                >
                  <input
                    name="reason"
                    aria-label="Cancellation reason"
                    placeholder="Reason for cancellation"
                    required
                    maxLength={200}
                    className="field text-xs"
                  />
                  <button className="btn btn-danger btn-sm w-full" disabled={Boolean(busy)}>
                    Cancel shipment
                  </button>
                </form>
              ) : (
                <p className="text-xs text-ink-500">
                  {shipment.status === 'pending'
                    ? 'Check booking before cancelling'
                    : 'Collected — use return flow'}
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {!shipment && order.status === 'placed' && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
            {shiprocketStages.map((stage) => (
              <div key={stage.id} className="border border-border bg-panel-50/60 p-2.5">
                <span className="inline-flex h-5 w-5 items-center justify-center rounded-full border border-border-strong bg-white text-[0.6875rem] font-semibold text-ink-500">
                  {stage.stepNumber}
                </span>
                <p className="mt-1.5 text-xs font-semibold text-ink-800">{stage.title}</p>
                {stage.isFinal && (
                  <p className="text-[0.625rem] uppercase tracking-wide text-ink-500">Final step</p>
                )}
              </div>
            ))}
          </div>
          <p className="text-sm text-ink-600">
            Awaiting payment settlement or manual confirmation above before Shiprocket booking.
          </p>
        </div>
      )}

      {canWrite && !active && order.status === 'processing' && (
        <form onSubmit={book} className="space-y-3 border border-border bg-panel-50 p-3.5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-5 sm:items-end">
            <label className="block text-sm font-medium text-ink-800 sm:col-span-2">
              Shipping method
              <select
                value={method}
                onChange={(event) => setMethod(event.target.value)}
                className="field mt-1"
              >
                <option value="shiprocket" disabled={configuration.missing.length > 0}>
                  Shiprocket
                </option>
                <option value="manual">Manual courier</option>
              </select>
            </label>

            {method === 'shiprocket' ? (
              <>
                {measurements.map(({ name, label: fieldLabel, minimum, maximum, step, defaultValue }) => (
                  <label key={name} className="block text-sm text-ink-700">
                    {fieldLabel}
                    <input
                      name={name}
                      type="number"
                      required
                      defaultValue={defaultValue}
                      min={minimum}
                      max={maximum}
                      step={step}
                      className="field mt-1"
                    />
                  </label>
                ))}
              </>
            ) : (
              <div className="grid gap-2 sm:col-span-3 sm:grid-cols-3">
                <label className="text-sm text-ink-700">
                  Courier
                  <input name="courier" required maxLength={100} className="field mt-1" />
                </label>
                <label className="text-sm text-ink-700">
                  Tracking number
                  <input name="awb" required maxLength={100} className="field mt-1" />
                </label>
                <label className="text-sm text-ink-700">
                  Tracking link (optional)
                  <input name="trackingUrl" type="url" maxLength={500} className="field mt-1" />
                </label>
              </div>
            )}
          </div>

          {configuration.missing.length > 0 && (
            <p className="text-sm text-claret-700">
              Shiprocket setup needed: {configuration.missing.join(', ')}
            </p>
          )}

          <div className="flex justify-end">
            <button className="btn btn-primary btn-sm" disabled={Boolean(busy)}>
              {busy === 'create'
                ? 'Saving…'
                : method === 'manual'
                  ? 'Save manual shipment'
                  : 'Book with Shiprocket'}
            </button>
          </div>
        </form>
      )}

      {shipment?.provider === 'manual' && (
        <p className="text-xs text-ink-600">
          Manual courier shipment — update dispatch and delivery using the Order Status stages above.
        </p>
      )}

      {(notice || busy) && (
        <p className="text-sm font-medium text-ink-700" role="status">
          {busy ? 'Updating shipment…' : notice}
        </p>
      )}
      {error && (
        <p className="border border-claret-600/30 bg-claret-50 px-3 py-2 text-sm text-claret-800" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
