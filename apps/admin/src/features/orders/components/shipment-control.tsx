'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import type { Order, Shipment, ShippingConfiguration } from '@ajooba/contracts';
import { adminPath } from '@/lib/public-path';

const measurements = [
  { name: 'weight', label: 'Weight (kg)', minimum: 0.01, maximum: 100, step: 0.01 },
  { name: 'length', label: 'Length (cm)', minimum: 0.6, maximum: 200, step: 0.1 },
  { name: 'breadth', label: 'Width (cm)', minimum: 0.6, maximum: 200, step: 0.1 },
  { name: 'height', label: 'Height (cm)', minimum: 0.6, maximum: 200, step: 0.1 },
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
  const active = shipment && shipment.status !== 'cancelled' && shipment.status !== 'failed';
  const label = httpsLink(shipment?.labelUrl);
  const manifest = httpsLink(shipment?.manifestUrl);
  const tracking = httpsLink(shipment?.trackingUrl);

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
      setNotice(action === 'refresh' ? 'Tracking refreshed.' : 'Shipment updated.');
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
    <div className="space-y-3">
      {shipment && (
        <div className="space-y-1 text-sm">
          <p className="font-medium">
            {shipment.courierName ??
              (shipment.provider === 'manual' ? 'Manual courier' : 'Shiprocket')}{' '}
            · {(shipment.trackingStatus ?? shipment.status).replaceAll('_', ' ')}
          </p>
          {shipment.awbCode && <p>AWB {shipment.awbCode}</p>}
          {shipment.estimatedDelivery && <p>Estimated delivery {shipment.estimatedDelivery}</p>}
          {shipment.pickupRequestedAt && <p>Pickup requested</p>}
          {shipment.failureReason && <p role="status">{shipment.failureReason}</p>}
          <div className="flex flex-wrap gap-3">
            {label && (
              <a className="underline" href={label} target="_blank" rel="noreferrer">
                Download label
              </a>
            )}
            {manifest && (
              <a className="underline" href={manifest} target="_blank" rel="noreferrer">
                Download manifest
              </a>
            )}
            {tracking && (
              <a className="underline" href={tracking} target="_blank" rel="noreferrer">
                Track shipment
              </a>
            )}
          </div>
        </div>
      )}
      {canWrite && !active && order.status === 'processing' && (
        <form onSubmit={book} className="space-y-3">
          <label className="block text-sm font-medium">
            Shipping method
            <select
              value={method}
              onChange={(event) => setMethod(event.target.value)}
              className="mt-1 block w-full rounded border border-current/20 px-2 py-1"
            >
              <option value="shiprocket" disabled={configuration.missing.length > 0}>
                Shiprocket
              </option>
              <option value="manual">Manual courier</option>
            </select>
          </label>
          {configuration.missing.length > 0 && (
            <p className="text-sm">Shiprocket setup needed: {configuration.missing.join(', ')}</p>
          )}
          {method === 'shiprocket' ? (
            <div className="grid grid-cols-2 gap-2">
              {measurements.map(({ name, label: fieldLabel, minimum, maximum, step }) => (
                <label key={name} className="text-sm">
                  {fieldLabel}
                  <input
                    name={name}
                    type="number"
                    required
                    min={minimum}
                    max={maximum}
                    step={step}
                    className="mt-1 w-full rounded border border-current/20 px-2 py-1"
                  />
                </label>
              ))}
            </div>
          ) : (
            <div className="grid gap-2">
              <label className="text-sm">
                Courier{' '}
                <input
                  name="courier"
                  required
                  maxLength={100}
                  className="block w-full rounded border border-current/20 px-2 py-1"
                />
              </label>
              <label className="text-sm">
                Tracking number{' '}
                <input
                  name="awb"
                  required
                  maxLength={100}
                  className="block w-full rounded border border-current/20 px-2 py-1"
                />
              </label>
              <label className="text-sm">
                Tracking link (optional){' '}
                <input
                  name="trackingUrl"
                  type="url"
                  maxLength={500}
                  className="block w-full rounded border border-current/20 px-2 py-1"
                />
              </label>
            </div>
          )}
          <button className="btn btn-primary" disabled={Boolean(busy)}>
            {busy === 'create'
              ? 'Saving…'
              : method === 'manual'
                ? 'Save manual shipment'
                : 'Book with Shiprocket'}
          </button>
        </form>
      )}
      {!shipment && order.status === 'placed' && (
        <p className="text-sm">Confirm the order to book a shipment.</p>
      )}
      {canWrite && active && (
        <div className="flex flex-wrap gap-2">
          {shipment.provider === 'shiprocket' && shipment.status === 'pending' && (
            <button
              className="btn btn-secondary"
              type="button"
              disabled={Boolean(busy)}
              onClick={() => void act('refresh')}
            >
              Check booking in Shiprocket
            </button>
          )}
          {shipment.provider === 'shiprocket' && shipment.providerShipmentId && (
            <>
              {(shipment.status === 'created' ||
                (shipment.status === 'awb_assigned' && !label)) && (
                <button
                  className="btn btn-secondary"
                  type="button"
                  disabled={Boolean(busy)}
                  onClick={() => void act('awb')}
                >
                  Generate label
                </button>
              )}
              {label && !shipment.pickupRequestedAt && shipment.status === 'awb_assigned' && (
                <button
                  className="btn btn-secondary"
                  type="button"
                  disabled={Boolean(busy)}
                  onClick={() => void act('pickup')}
                >
                  Request pickup
                </button>
              )}
              <button
                className="btn btn-secondary"
                type="button"
                disabled={Boolean(busy)}
                onClick={() => void act('refresh')}
              >
                Refresh tracking
              </button>
            </>
          )}
          {shipment.provider === 'shiprocket' &&
            shipment.pickupRequestedAt &&
            !manifest &&
            ['awb_assigned', 'manifested'].includes(shipment.status) && (
              <button
                className="btn btn-secondary"
                type="button"
                disabled={Boolean(busy)}
                onClick={() => void act('manifest')}
              >
                Generate manifest
              </button>
            )}
          {['created', 'awb_assigned', 'manifested'].includes(shipment.status) && (
            <form
              className="flex flex-wrap items-end gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                void act('cancel', { reason: new FormData(event.currentTarget).get('reason') });
              }}
            >
              <label className="text-sm">
                Cancellation reason{' '}
                <input
                  name="reason"
                  required
                  maxLength={200}
                  className="block rounded border border-current/20 px-2 py-1"
                />
              </label>
              <button className="btn btn-secondary" disabled={Boolean(busy)}>
                Cancel shipment
              </button>
            </form>
          )}
        </div>
      )}
      {(notice || busy) && (
        <p className="text-sm" role="status">
          {busy ? 'Updating shipment…' : notice}
        </p>
      )}
      {error && (
        <p className="text-sm text-red-700" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
