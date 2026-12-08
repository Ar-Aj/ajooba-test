import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';
import { logger } from '../config/logger.js';
import { OrderModel } from '../models/order.model.js';
import { ShipmentModel } from '../models/shipment.model.js';
import { isEmailJsConfigured } from './emailjs.service.js';
import { dispatchPending } from './notification.service.js';
import { isShiprocketAutoFulfillEnabled, isShiprocketConfigured } from './shiprocket.service.js';
import { autoFulfillOrderWithShiprocket, refreshShipmentTracking } from './shipping.service.js';

interface Lease {
  _id: string;
  owner: string;
  expiresAt: Date;
}

/** One active worker across Node replicas per job, including during deploy overlap. */
async function withLease(key: string, duration: number, action: () => Promise<void>) {
  const leases = mongoose.connection.db?.collection<Lease>('fulfillment_leases');
  if (!leases) return;
  const owner = randomUUID();
  try {
    const now = new Date();
    await leases.insertOne({ _id: key, owner, expiresAt: new Date(now.getTime() + duration) });
  } catch (error) {
    if (!(error && typeof error === 'object' && 'code' in error && error.code === 11000))
      throw error;
    const now = new Date();
    const claim = await leases.updateOne(
      { _id: key, expiresAt: { $lte: now } },
      { $set: { owner, expiresAt: new Date(now.getTime() + duration) } },
    );
    if (!claim.modifiedCount) return;
  }

  try {
    await action();
  } finally {
    // Keep a small cooldown for EmailJS's account-wide 1 request/sec limit.
    await leases.updateOne(
      { _id: key, owner },
      { $set: { expiresAt: new Date(Date.now() + 1_100) } },
    );
  }
}

export function startFulfillmentWorker(): () => void {
  let running = false;
  let nextTrackingAt = 0;
  let nextAutoShipAt = 0;
  const timer = setInterval(() => {
    if (running) return;
    running = true;
    const jobs: Promise<void>[] = [];
    if (isEmailJsConfigured()) {
      jobs.push(
        withLease('emailjs-dispatch', 45_000, async () => {
          await dispatchPending(1, 'emailjs');
        }),
      );
    }
    if (isShiprocketAutoFulfillEnabled() && Date.now() >= nextAutoShipAt) {
      nextAutoShipAt = Date.now() + 10_000;
      jobs.push(
        withLease('shiprocket-auto-fulfill', 45_000, async () => {
          const now = Date.now();
          const eligibleBefore = new Date(now - 15_000);
          const windowStart = new Date(now - 24 * 60 * 60 * 1000);
          const pendingOrder = await OrderModel.findOne({
            status: 'placed',
            $or: [{ paymentMethod: 'cod' }, { paymentStatus: 'paid' }],
            autoFulfillmentAttemptedAt: null,
            createdAt: { $gte: windowStart, $lte: eligibleBefore },
          })
            .sort({ createdAt: 1 })
            .select('_id')
            .lean<{ _id: mongoose.Types.ObjectId } | null>();
          if (pendingOrder) {
            await autoFulfillOrderWithShiprocket(String(pendingOrder._id));
          }
        }),
      );
    }
    if (isShiprocketConfigured() && Date.now() >= nextTrackingAt) {
      nextTrackingAt = Date.now() + 60_000;
      jobs.push(
        withLease('shiprocket-tracking', 60_000, async () => {
          const stale = new Date(Date.now() - 20 * 60_000);
          const shipment = await ShipmentModel.findOneAndUpdate(
            {
              provider: 'shiprocket',
              awbCode: { $exists: true, $nin: ['', null] },
              status: { $in: ['awb_assigned', 'manifested', 'shipped', 'out_for_delivery'] },
              $or: [{ trackingCheckedAt: null }, { trackingCheckedAt: { $lte: stale } }],
            },
            { $set: { trackingCheckedAt: new Date() } },
            { sort: { trackingCheckedAt: 1 }, timestamps: false },
          )
            .select('_id')
            .lean();
          if (shipment) await refreshShipmentTracking(String(shipment._id));
        }),
      );
    }
    void Promise.allSettled(jobs).then((results) => {
      running = false;
      for (const result of results) {
        if (result.status === 'rejected')
          logger.warn({ err: result.reason }, 'Fulfillment worker job failed');
      }
    });
  }, 2_000);
  timer.unref();
  return () => clearInterval(timer);
}
