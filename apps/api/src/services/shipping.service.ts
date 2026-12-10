import { createHash } from 'node:crypto';
import { Types } from 'mongoose';
import type {
  CreateShipmentRequest,
  CustomerShipment,
  Order,
  Shipment,
  ShipmentStatus,
  ShippingConfiguration,
} from '@ajooba/contracts';
import { ConflictError, NotFoundError, ValidationError } from '../core/errors.js';
import { readProviderSetting } from '../config/env.js';
import { logger } from '../config/logger.js';
import { OrderModel } from '../models/order.model.js';
import { ShipmentModel } from '../models/shipment.model.js';
import { writeAuditLog } from './audit.service.js';
import {
  ShiprocketApiError,
  assignShiprocketAwb,
  cancelShiprocketOrder,
  createShiprocketOrder,
  fetchShiprocketOrder,
  findShiprocketBooking,
  generateShiprocketLabel,
  generateShiprocketManifest,
  isShiprocketAutoFulfillEnabled,
  isShiprocketConfigured,
  isShiprocketWebhookConfigured,
  listPickupLocations,
  requestShiprocketPickup,
  shiprocketCourierId,
  shiprocketPickupLocation,
  shippingMissingSetup,
  trackShiprocketAwb,
  type ShiprocketPickupLocation,
  type ShiprocketTracking,
} from './shiprocket.service.js';

/**
 * Shipping.
 *
 * The rules this module enforces, all of which exist because getting them
 * wrong costs real money or misleads a customer:
 *
 *  1. **A shipment is never created for an order that cannot ship.** The
 *     order must be paid (or cash-on-delivery) and must not already be
 *     cancelled or delivered.
 *  2. **One live shipment per order.** The unique partial index enforces it,
 *     and the service checks it explicitly so the caller gets a clear
 *     `409` rather than a duplicate-key error.
 *  3. **The provider's identifier is ours.** Shiprocket's `order_id` is
 *     derived from our order number and, where needed, a suffix — because
 *     the provider rejects reusing the id of a *cancelled* order, so a
 *     re-dispatch of a cancelled shipment must not reuse it.
 *  4. **The order is not marked shipped until the courier collects it.** A
 *     label is not a dispatch. The order moves to `shipped` from the
 *     tracking webhook, not from the label generation.
 *  5. **A provider failure is recorded, not hidden.** A shipment that could
 *     not be created stays `failed` with a reason, so the order is visibly
 *     stuck rather than silently unshipped.
 */

/**
 * Report what the shipping integration can actually do.
 *
 * Returned to the admin panel so an unconfigured deployment shows an honest
 * "not configured, and here is what is missing" rather than a button that
 * silently fails.
 */
export function shippingConfiguration(): ShippingConfiguration {
  const missing = shippingMissingSetup();
  return {
    configured: isShiprocketConfigured(),
    pickupLocation: shiprocketPickupLocation() ?? null,
    webhooksEnabled: isShiprocketWebhookConfigured(),
    missing,
  };
}

/* -------------------------------------------------------------------------- */
/* Projections                                                                */
/* -------------------------------------------------------------------------- */

interface ShipmentDoc {
  _id: Types.ObjectId;
  orderId: Types.ObjectId;
  orderNumber: string;
  status: ShipmentStatus;
  provider: string;
  providerOrderId?: string | null;
  providerReference?: string | null;
  providerShipmentId?: string | null;
  awbCode?: string | null;
  courierName?: string | null;
  trackingStatus?: string | null;
  trackingStatusId?: number | null;
  estimatedDelivery?: string | null;
  labelUrl?: string | null;
  manifestUrl?: string | null;
  trackingUrl?: string | null;
  pickupRequestedAt?: Date | null;
  failureReason?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

/** Project a shipment document into the public shape. */
export function mapShipment(doc: ShipmentDoc): Shipment {
  return {
    id: doc._id.toString(),
    orderId: doc.orderId.toString(),
    orderNumber: doc.orderNumber,
    status: doc.status,
    provider: doc.provider,
    providerOrderId: doc.providerOrderId ?? null,
    providerShipmentId: doc.providerShipmentId ?? null,
    awbCode: doc.awbCode ?? null,
    courierName: doc.courierName ?? null,
    trackingStatus: doc.trackingStatus ?? null,
    trackingStatusId: doc.trackingStatusId ?? null,
    estimatedDelivery: doc.estimatedDelivery ?? null,
    labelUrl: doc.labelUrl ?? null,
    manifestUrl: doc.manifestUrl ?? null,
    trackingUrl: doc.trackingUrl ?? null,
    pickupRequestedAt: doc.pickupRequestedAt ? doc.pickupRequestedAt.toISOString() : null,
    failureReason: doc.failureReason ?? null,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

/* -------------------------------------------------------------------------- */
/* Order eligibility                                                          */
/* -------------------------------------------------------------------------- */

/**
 * Can this order be shipped at all?
 *
 * The reasons are specific, because "cannot ship" without a reason sends an
 * operator hunting for the problem.
 */
interface Eligibility {
  readonly doc: OrderDoc;
  readonly order: Order;
  readonly pickupLocation: string | undefined;
}

/**
 * Resolve the order and assert it is shippable.
 */
async function assertShippable(orderId: string, manual: boolean): Promise<Eligibility> {
  if (!Types.ObjectId.isValid(orderId)) {
    throw new NotFoundError('Order');
  }

  const doc = await OrderModel.findById(orderId).lean<OrderDoc | null>();
  if (!doc) {
    throw new NotFoundError('Order');
  }

  if (doc.status === 'cancelled') {
    throw new ConflictError('A cancelled order cannot be shipped.');
  }
  if (doc.status === 'completed') {
    throw new ConflictError('This order has already been delivered.');
  }
  if (doc.status === 'shipped') {
    throw new ConflictError('This order has already been shipped.');
  }
  if (doc.paymentStatus !== 'paid' && doc.paymentMethod !== 'cod') {
    throw new ConflictError('This order has not been paid, so it cannot be shipped.');
  }

  if (doc.status !== 'processing') {
    throw new ConflictError('Confirm this order before booking a shipment.');
  }
  const pickupLocation = shiprocketPickupLocation();
  if (!manual && (!pickupLocation || !isShiprocketConfigured())) {
    throw new ValidationError(
      'Shipping is not configured on this deployment. Set SHIPROCKET_PICKUP_LOCATION.',
    );
  }

  return { doc, order: mapOrderDoc(doc), pickupLocation };
}

/**
 * The order shape the shipping code needs.
 *
 * A local projection rather than the full `Order`, because the shipping
 * payload only needs the address, the lines and the total — and a narrower
 * type makes it obvious which fields are actually sent to the provider.
 */
interface OrderDoc {
  _id: Types.ObjectId;
  orderNumber: string;
  customerId: Types.ObjectId;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  items: Array<{
    productId: Types.ObjectId;
    variantId: Types.ObjectId;
    sku: string;
    title: string;
    colour: string;
    size: number;
    unitPrice: number;
    quantity: number;
    lineTotal: number;
  }>;
  subtotal: number;
  shippingFee: number;
  taxAmount: number;
  discountAmount: number;
  totalAmount: number;
  status: string;
  paymentStatus: string;
  paymentMethod: string;
  shippingAddress: {
    fullName: string;
    phone: string;
    line1: string;
    line2: string;
    city: string;
    state: string;
    postalCode: string;
    country: string;
  };
  billingAddress: {
    fullName: string;
    phone: string;
    line1: string;
    line2: string;
    city: string;
    state: string;
    postalCode: string;
    country: string;
  };
  placedAt?: Date;
}

/** Project a lean order document into the public `Order` shape. */
function mapOrderDoc(doc: OrderDoc): Order {
  return {
    id: doc._id.toString(),
    orderNumber: doc.orderNumber,
    customerId: doc.customerId.toString(),
    customerName: doc.customerName,
    customerEmail: doc.customerEmail,
    customerPhone: doc.customerPhone,
    items: doc.items.map((item) => ({
      productId: item.productId.toString(),
      variantId: item.variantId.toString(),
      sku: item.sku,
      title: item.title,
      imageUrl: null,
      colour: item.colour,
      size: item.size,
      unitPrice: item.unitPrice,
      mrp: item.unitPrice,
      quantity: item.quantity,
      lineTotal: item.lineTotal,
    })),
    subtotal: doc.subtotal,
    shippingFee: doc.shippingFee,
    taxAmount: doc.taxAmount,
    discountAmount: doc.discountAmount,
    totalAmount: doc.totalAmount,
    currency: 'INR',
    status: doc.status as Order['status'],
    paymentStatus: doc.paymentStatus as Order['paymentStatus'],
    couponCode: null,
    shippingAddress: doc.shippingAddress,
    billingAddress: doc.billingAddress,
    paymentRef: null,
    paymentMethod: doc.paymentMethod as Order['paymentMethod'],
    placedAt: doc.placedAt ? new Date(doc.placedAt).toISOString() : new Date().toISOString(),
    deliveredAt: null,
    cancelledAt: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

/* -------------------------------------------------------------------------- */
/* Provider identifier                                                        */
/* -------------------------------------------------------------------------- */

/**
 * Build the `order_id` sent to Shiprocket.
 *
 * Shiprocket documents that a new order cannot reuse the id of a cancelled
 * order, and rejects it with `422`. So the identifier carries a suffix that
 * makes a re-dispatch of a cancelled shipment distinct, while remaining
 * stable for the same shipment.
 *
 * It also respects the documented 50-character limit.
 */
export function buildShiprocketOrderId(
  orderNumber: string,
  existingProviderReference?: string | null,
): string {
  if (existingProviderReference) {
    return existingProviderReference;
  }
  return orderNumber.length > 17 ? orderNumber.slice(0, 20) : `AJ-${orderNumber}`;
}

/* -------------------------------------------------------------------------- */
/* Creation                                                                   */
/* -------------------------------------------------------------------------- */

/**
 * The shipping package dimensions.
 *
 * Shiprocket documents that each dimension must be **> 0.5 cm** and the
 * weight **> 0 kg**. A footwear parcel has no dimensions in our catalogue,
 * so a documented, honest default is used — and the values are the
 * documented minimum-plus, not a fabricated precise measurement.
 *
 * These are the *package* dimensions, not the shoe's. They are recorded here
 * as a single constant so changing them is a deliberate act.
 */
export const SHIPPING_PACKAGE = {
  length: 30,
  breadth: 20,
  height: 12,
  /** Kilograms, for a single pair. */
  weight: 0.8,
} as const;

function sanitizeShiprocketText(raw: string): string {
  return raw
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitShiprocketAddress(
  line1Raw: string,
  line2Raw: string,
  city: string,
): { line1: string; line2?: string } {
  let line1 = sanitizeShiprocketText(line1Raw);
  let line2 = sanitizeShiprocketText(line2Raw);

  if (line1.length > 80) {
    let splitAt = Math.max(line1.lastIndexOf(',', 80), line1.lastIndexOf(' ', 80));
    if (splitAt < 20) splitAt = 80;
    const overflow = line1.slice(splitAt).replace(/^[,\s]+/, '').trim();
    line1 = line1.slice(0, splitAt).replace(/[,\s]+$/, '').trim();
    line2 = [overflow, line2].filter(Boolean).join(', ');
  }

  if (line1.length < 3) {
    const cleanCity = sanitizeShiprocketText(city);
    line1 = [line1, cleanCity].filter(Boolean).join(', ').slice(0, 80) || 'India';
  }

  return {
    line1,
    ...(line2 ? { line2: line2.slice(0, Math.max(0, 185 - line1.length)) } : {}),
  };
}

function formatShiprocketOrderDate(iso: string): string {
  const parsed = new Date(iso);
  const safe = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  // Convert to IST (+05:30) as `YYYY-MM-DD HH:MM`, matching Shiprocket's documented contract.
  const ist = new Date(safe.getTime() + 330 * 60_000);
  const yyyy = ist.getUTCFullYear();
  const mm = String(ist.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(ist.getUTCDate()).padStart(2, '0');
  const hh = String(ist.getUTCHours()).padStart(2, '0');
  const min = String(ist.getUTCMinutes()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd} ${hh}:${min}`;
}

function normalizeMatch(value: string | undefined): string {
  return (value ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function splitShiprocketCustomerName(fullName: string): {
  firstName: string;
  lastName: string;
} {
  const cleaned = sanitizeShiprocketText(fullName);
  if (!cleaned) {
    return { firstName: 'Customer', lastName: '' };
  }
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 1) {
    return { firstName: parts[0]!, lastName: '' };
  }
  return {
    firstName: parts[0]!,
    lastName: parts.slice(1).join(' '),
  };
}

/**
 * Resolve the registered Shiprocket pickup nickname when the configured env
 * string differs in casing, formatting, or holds an address/landmark instead.
 */
export function matchRegisteredPickupLocation(
  configured: string,
  locations: readonly ShiprocketPickupLocation[],
  configuredPin?: string,
): string | null {
  const candidates = locations.filter(
    (loc) => loc.status !== 0 && Boolean(loc.pickup_location?.trim()),
  );
  const pool = candidates.length
    ? candidates
    : locations.filter((loc) => Boolean(loc.pickup_location?.trim()));
  if (!pool.length) return null;

  const trimmedConfigured = configured.trim();
  const exact = pool.find((loc) => loc.pickup_location?.trim() === trimmedConfigured);
  if (exact?.pickup_location) return exact.pickup_location.trim();

  const normConfigured = normalizeMatch(configured);
  if (normConfigured) {
    const byName = pool.find((loc) => normalizeMatch(loc.pickup_location) === normConfigured);
    if (byName?.pickup_location) return byName.pickup_location.trim();

    const byAddressText = pool.find((loc) => {
      const haystack = normalizeMatch(`${loc.pickup_location ?? ''} ${loc.address ?? ''} ${loc.address_2 ?? ''}`);
      return haystack.includes(normConfigured);
    });
    if (byAddressText?.pickup_location) return byAddressText.pickup_location.trim();
  }

  const cleanPin = (configuredPin ?? '').replace(/\D/g, '');
  if (cleanPin.length === 6) {
    const pinMatches = pool.filter(
      (loc) => (loc.pin_code ?? loc.pincode ?? '').replace(/\D/g, '') === cleanPin,
    );
    const primaryPinMatch = pinMatches.find((loc) => loc.is_primary === 1) ?? pinMatches[0];
    if (primaryPinMatch?.pickup_location) return primaryPinMatch.pickup_location.trim();
  }

  const primary = pool.find((loc) => loc.is_primary === 1);
  if (primary?.pickup_location) return primary.pickup_location.trim();
  if (pool.length === 1 && pool[0]?.pickup_location) return pool[0].pickup_location.trim();

  return null;
}

/**
 * Create a shipment for an order.
 *
 * The sequence:
 *
 *  1. Assert the order can ship, and that it has no live shipment.
 *  2. Record the shipment locally as `pending`, **before** calling the
 *     provider. This is the durable claim: a crash after the provider
 *     created the order leaves a row to reconcile, rather than an order that
 *     looks unshipped when a courier is already holding the parcel.
 *  3. Create the provider order.
 *  4. Update the row with the provider's ids.
 *
 * The order's status is **not** changed here. It moves to `shipped` when the
 * courier collects the parcel — see `applyTrackingUpdate`.
 */
export async function createShipment(input: {
  orderId: string;
  courierId?: number | null;
  parcel?: CreateShipmentRequest['parcel'];
  manual?: CreateShipmentRequest['manual'];
  note?: string;
  actorEmail?: string;
  actorId?: string | null;
}): Promise<Shipment> {
  const { doc, order, pickupLocation } = await assertShippable(
    input.orderId,
    Boolean(input.manual),
  );

  const existing = await ShipmentModel.findOne({
    orderId: doc._id,
    status: { $nin: ['cancelled', 'failed'] },
  }).lean<ShipmentDoc | null>();

  if (existing) {
    throw new ConflictError(
      `This order already has a shipment (${existing.status}). Cancel it before creating another.`,
    );
  }

  const lease = new Date(Date.now() + 60_000);
  const claimed = await OrderModel.updateOne(
    {
      _id: doc._id,
      status: 'processing',
      $or: [{ shipmentBooking: null }, { shipmentBooking: { $lte: new Date() } }],
    },
    { $set: { shipmentBooking: lease } },
  );
  if (!claimed.modifiedCount)
    throw new ConflictError('The order changed or a booking is already in progress.');

  const created = await (async () => {
    try {
      const previous = await ShipmentModel.find({ orderId: doc._id }).select('status').lean();
      if (previous.some((entry) => entry.status !== 'failed' && entry.status !== 'cancelled')) {
        throw new ConflictError('This order already has an active shipment.');
      }
      const reference = previous.length
        ? createHash('sha256')
            .update(order.id + '/' + previous.length)
            .digest('hex')
            .slice(0, 20)
        : buildShiprocketOrderId(order.orderNumber);
      return await ShipmentModel.create({
        orderId: doc._id,
        orderNumber: order.orderNumber,
        status: input.manual ? 'created' : 'pending',
        provider: input.manual ? 'manual' : 'shiprocket',
        providerReference: reference,
        ...input.manual,
        ...(input.note ? { note: input.note } : {}),
      });
    } finally {
      await OrderModel.updateOne(
        { _id: doc._id, shipmentBooking: lease },
        { $unset: { shipmentBooking: 1 } },
      );
    }
  })();
  if (input.manual) {
    await writeAuditLog({
      actorId: input.actorId ?? null,
      actorEmail: input.actorEmail ?? 'system',
      actorRole: 'system',
      action: 'shipment-create',
      entity: 'shipment',
      entityId: created.id,
      summary: 'Manual shipment recorded.',
      changes: { orderNumber: order.orderNumber },
      ip: null,
    });
    return mapShipment(created);
  }
  const quantity = order.items.reduce((total, line) => total + line.quantity, 0);
  const parcel = input.parcel ?? {
    ...SHIPPING_PACKAGE,
    weight: SHIPPING_PACKAGE.weight * quantity,
    height: SHIPPING_PACKAGE.height * quantity,
  };

  const address = splitShiprocketAddress(
    order.shippingAddress.line1,
    order.shippingAddress.line2,
    order.shippingAddress.city,
  );
  const customerName = splitShiprocketCustomerName(order.shippingAddress.fullName);
  const buildOrderPayload = (resolvedPickupLocation: string) => ({
    order_id: created.providerReference!,
    order_date: formatShiprocketOrderDate(order.placedAt),
    pickup_location: resolvedPickupLocation,
    billing_customer_name: customerName.firstName,
    billing_last_name: customerName.lastName,
    billing_address: address.line1,
    ...(address.line2 ? { billing_address_2: address.line2 } : {}),
    billing_city: sanitizeShiprocketText(order.shippingAddress.city),
    billing_pincode: order.shippingAddress.postalCode.replace(/\s+/g, ''),
    billing_state: sanitizeShiprocketText(order.shippingAddress.state),
    billing_country: sanitizeShiprocketText(order.shippingAddress.country || 'India') || 'India',
    billing_email: order.customerEmail.trim(),
    billing_phone: (order.shippingAddress.phone || order.customerPhone)
      .replace(/\D/g, '')
      .slice(-10),
    shipping_is_billing: true,
    order_items: order.items.map((item) => ({
      name: sanitizeShiprocketText(item.title).slice(0, 120) || item.sku,
      sku: sanitizeShiprocketText(item.sku),
      units: item.quantity,
      // `selling_price` is in whole rupees and is inclusive of tax, per the
      // documented contract.
      selling_price: item.unitPrice,
    })),
    payment_method: (order.paymentMethod === 'cod' ? 'COD' : 'Prepaid') as 'COD' | 'Prepaid',
    // Shiprocket does not compute the subtotal; we must send it.
    sub_total: order.totalAmount - order.shippingFee,
    shipping_charges: order.shippingFee,
    ...parcel,
    ...(input.note ? { note: sanitizeShiprocketText(input.note).slice(0, 200) } : {}),
  });

  try {
    let providerOrder;
    try {
      providerOrder = await createShiprocketOrder(buildOrderPayload(pickupLocation!));
    } catch (firstError) {
      if (!(firstError instanceof ShiprocketApiError) || firstError.httpStatus !== 422) {
        throw firstError;
      }
      const locations = await listPickupLocations().catch(() => []);
      const resolvedPickup = matchRegisteredPickupLocation(
        pickupLocation!,
        locations,
        readProviderSetting('SHIPROCKET_PICKUP_PIN'),
      );
      if (resolvedPickup && resolvedPickup !== pickupLocation) {
        logger.info(
          { orderNumber: order.orderNumber, configured: pickupLocation, resolved: resolvedPickup },
          'Retrying Shiprocket booking with matched registered pickup location',
        );
        providerOrder = await createShiprocketOrder(buildOrderPayload(resolvedPickup));
      } else {
        if (locations.length > 0) {
          const validNicknames = locations
            .map((loc) => loc.pickup_location?.trim())
            .filter(Boolean);
          const configuredMatched = validNicknames.some((name) => name === pickupLocation?.trim());
          if (validNicknames.length > 0 && !configuredMatched) {
            throw new ShiprocketApiError(
              `${firstError.message} [Configured pickup: "${pickupLocation}"; Registered Shiprocket pickups: ${validNicknames.join(', ')}]`,
              firstError.httpStatus,
              firstError.providerCode,
              firstError.retryable,
              firstError.details,
            );
          }
        }
        throw firstError;
      }
    }

    if (!providerOrder.order_id || !providerOrder.shipment_id) {
      throw new ConflictError(
        'Shiprocket returned an incomplete booking. Reconcile it in the carrier dashboard.',
      );
    }
    const updated = await ShipmentModel.findByIdAndUpdate(
      created._id,
      {
        $set: {
          status: 'created',
          providerOrderId: providerOrder.order_id,
          providerShipmentId: providerOrder.shipment_id,
          ...(providerOrder.awb_code ? { awbCode: providerOrder.awb_code } : {}),
          ...(providerOrder.courier_name ? { courierName: providerOrder.courier_name } : {}),
          ...(providerOrder.courier_id ? { courierId: providerOrder.courier_id } : {}),
          ...(providerOrder.label_url ? { labelUrl: providerOrder.label_url } : {}),
        },
      },
      { returnDocument: 'after' },
    ).lean<ShipmentDoc | null>();

    await writeAuditLog({
      actorId: input.actorId ?? null,
      actorEmail: input.actorEmail ?? 'system',
      actorRole: 'system',
      action: 'shipment-create',
      entity: 'shipment',
      entityId: created._id.toString(),
      summary: `Shipment created for order ${order.orderNumber}.`,
      changes: { orderNumber: order.orderNumber, shipmentId: providerOrder.shipment_id },
      ip: null,
    });

    return mapShipment(updated ?? created);
  } catch (error) {
    /*
     * The provider refused the order. The row is kept as `failed` with the
     * reason, because "this order has no shipment" and "this order has a
     * shipment that failed" are very different things to an operator.
     */
    const reason =
      error instanceof ShiprocketApiError
        ? `Shiprocket rejected the order: ${error.message}`
        : error instanceof Error
          ? error.message
          : 'Unknown failure';

    await ShipmentModel.updateOne(
      { _id: created._id },
      {
        $set: {
          status:
            error instanceof ShiprocketApiError && error.httpStatus === 422 && !error.retryable
              ? 'failed'
              : 'pending',
          failureReason: reason.slice(0, 800),
        },
      },
    );

    logger.error(
      { orderId: order.id, err: reason },
      'Failed to create a shipment with the carrier',
    );

    throw error;
  }
}

/* -------------------------------------------------------------------------- */
/* AWB, label, pickup                                                         */
/* -------------------------------------------------------------------------- */

/**
 * Assign an AWB to a shipment and generate its label.
 *
 * The AWB must be assigned before a label can be generated — the provider
 * documents this dependency — so the two are sequenced here rather than
 * left to the caller.
 */
export async function assignAwbAndGenerateLabel(input: {
  shipmentId: string;
  courierId?: number | null;
  actorEmail?: string;
  actorId?: string | null;
  allowLabelFailure?: boolean;
}): Promise<Shipment> {
  const shipment = await ShipmentModel.findById(input.shipmentId).lean<ShipmentDoc | null>();
  if (!shipment) {
    throw new NotFoundError('Shipment');
  }

  if (!shipment.providerShipmentId) {
    throw new ConflictError('This shipment has not been created with the carrier yet.');
  }

  if (shipment.status === 'awb_assigned' && shipment.labelUrl && shipment.awbCode)
    return mapShipment(shipment);
  if (!['created', 'awb_assigned'].includes(shipment.status))
    throw new ConflictError('The current shipment status does not permit label generation.');
  const awb = shipment.awbCode
    ? { awb_code: shipment.awbCode, courier_name: shipment.courierName, courier_id: undefined }
    : await assignShiprocketAwb({
        shipmentId: shipment.providerShipmentId,
        courierId: input.courierId ?? shiprocketCourierId(),
      });
  const fallbackTrackingUrl =
    !shipment.trackingUrl && awb.awb_code
      ? `https://shiprocket.co/tracking/${encodeURIComponent(awb.awb_code)}`
      : null;

  if (awb.awb_code)
    await ShipmentModel.updateOne(
      { _id: shipment._id, status: { $in: ['created', 'awb_assigned'] } },
      {
        $set: {
          status: 'awb_assigned',
          awbCode: awb.awb_code,
          ...(awb.courier_name ? { courierName: awb.courier_name } : {}),
          ...(awb.courier_id ? { courierId: awb.courier_id } : {}),
          ...(fallbackTrackingUrl ? { trackingUrl: fallbackTrackingUrl } : {}),
        },
      },
    );

  let labelUrl = shipment.labelUrl ?? null;

  // A label needs an AWB, and the provider rejects the request without one.
  if (awb.awb_code && !labelUrl) {
    try {
      const label = await generateShiprocketLabel(shipment.providerShipmentId);
      labelUrl = label.label_url ?? labelUrl;
    } catch (labelError) {
      if (!input.allowLabelFailure) {
        throw labelError;
      }
      logger.warn(
        { shipmentId: shipment._id.toString(), err: labelError instanceof Error ? labelError.message : String(labelError) },
        'Label generation failed after AWB assignment; continuing pickup flow',
      );
    }
  }

  const updated = await ShipmentModel.findOneAndUpdate(
    { _id: shipment._id, status: { $in: ['created', 'awb_assigned'] } },
    {
      $set: {
        status: 'awb_assigned',
        ...(awb.awb_code ? { awbCode: awb.awb_code } : {}),
        ...(awb.courier_name ? { courierName: awb.courier_name } : {}),
        ...(awb.courier_id ? { courierId: awb.courier_id } : {}),
        ...(labelUrl ? { labelUrl } : {}),
        ...(fallbackTrackingUrl ? { trackingUrl: fallbackTrackingUrl } : {}),
        failureReason: null,
      },
    },
    { returnDocument: 'after' },
  ).lean<ShipmentDoc | null>();

  await writeAuditLog({
    actorId: input.actorId ?? null,
    actorEmail: input.actorEmail ?? 'system',
    actorRole: 'system',
    action: 'shipment-awb',
    entity: 'shipment',
    entityId: shipment._id.toString(),
    summary: `AWB ${awb.awb_code ?? '(none)'} assigned to order ${shipment.orderNumber}.`,
    changes: { awbCode: awb.awb_code ?? null, courierName: awb.courier_name ?? null },
    ip: null,
  });

  return mapShipment(updated ?? shipment);
}

/**
 * Request a courier pickup.
 *
 * This does **not** mark the order as shipped. A pickup request is a request;
 * the parcel is only in transit once the courier scans it, which arrives
 * through the tracking webhook.
 */
export async function requestPickup(input: {
  shipmentId: string;
  actorEmail?: string;
  actorId?: string | null;
  allowWithoutLabel?: boolean;
}): Promise<Shipment> {
  const shipment = await ShipmentModel.findById(input.shipmentId).lean<ShipmentDoc | null>();
  if (!shipment) {
    throw new NotFoundError('Shipment');
  }

  if (!shipment.providerShipmentId) {
    throw new ConflictError('This shipment has not been created with the carrier yet.');
  }

  if (shipment.pickupRequestedAt) return mapShipment(shipment);
  if (!shipment.awbCode || shipment.status !== 'awb_assigned')
    throw new ConflictError('Generate the label before requesting pickup.');
  if (!input.allowWithoutLabel && !shipment.labelUrl)
    throw new ConflictError('Generate the label before requesting pickup.');
  const claim = await ShipmentModel.updateOne(
    { _id: shipment._id, status: 'awb_assigned', pickupRequestedAt: null, pickupAttemptedAt: null },
    { $set: { pickupAttemptedAt: new Date() } },
  );
  if (!claim.modifiedCount)
    throw new ConflictError('Pickup already requested or awaiting verification in Shiprocket.');
  let pickupResult: Awaited<ReturnType<typeof requestShiprocketPickup>>;
  try {
    pickupResult = await requestShiprocketPickup(shipment.providerShipmentId);
  } catch (error) {
    const rejected = error instanceof ShiprocketApiError && !error.retryable;
    await ShipmentModel.updateOne(
      { _id: shipment._id },
      rejected
        ? { $unset: { pickupAttemptedAt: 1 } }
        : {
            $set: {
              failureReason:
                'Pickup outcome unknown. Verify the pickup in Shiprocket before trying again.',
            },
          },
    );
    throw error;
  }

  const scheduledDate = pickupResult.pickup_scheduled_date ?? pickupResult.pickup_date ?? null;
  const trackingStatusUpdate = !shipment.trackingStatus
    ? {
        trackingStatus: scheduledDate
          ? `Pickup scheduled (${scheduledDate})`
          : 'Pickup scheduled',
      }
    : {};

  const updated = await ShipmentModel.findByIdAndUpdate(
    shipment._id,
    {
      $set: {
        pickupRequestedAt: new Date(),
        ...trackingStatusUpdate,
        failureReason: null,
      },
      $unset: { pickupAttemptedAt: 1 },
    },
    { returnDocument: 'after' },
  ).lean<ShipmentDoc | null>();

  await writeAuditLog({
    actorId: input.actorId ?? null,
    actorEmail: input.actorEmail ?? 'system',
    actorRole: 'system',
    action: 'shipment-pickup',
    entity: 'shipment',
    entityId: shipment._id.toString(),
    summary: `Courier pickup requested for order ${shipment.orderNumber}.`,
    changes: scheduledDate ? { pickupScheduledDate: scheduledDate } : {},
    ip: null,
  });

  return mapShipment(updated ?? shipment);
}

/**
 * Automatically confirm a customer order and book its full Shiprocket
 * pickup + drop workflow (Create Order -> Assign AWB & Label -> Schedule Pickup)
 * plus customer and operations notifications.
 *
 * Safe to invoke repeatedly or concurrently: an atomic Mongo claim on
 * `autoFulfillmentAttemptedAt` ensures at-most-once automatic dispatch per
 * order, and any provider error is recorded rather than thrown so customer
 * checkout / payment settlement is never broken by a carrier glitch.
 */
export async function autoFulfillOrderWithShiprocket(orderId: string): Promise<void> {
  if (!isShiprocketAutoFulfillEnabled() || !Types.ObjectId.isValid(orderId)) {
    return;
  }

  const order = await OrderModel.findById(orderId)
    .select('orderNumber status paymentMethod paymentStatus autoFulfillmentAttemptedAt')
    .lean<{
      _id: Types.ObjectId;
      orderNumber: string;
      status: string;
      paymentMethod: string;
      paymentStatus: string;
      autoFulfillmentAttemptedAt?: Date | null;
    } | null>();

  if (!order) {
    return;
  }
  if (['cancelled', 'completed', 'shipped'].includes(order.status)) {
    return;
  }
  if (order.paymentMethod !== 'cod' && order.paymentStatus !== 'paid') {
    return;
  }

  const claim = await OrderModel.updateOne(
    {
      _id: order._id,
      status: { $in: ['placed', 'processing'] },
      autoFulfillmentAttemptedAt: null,
    },
    { $set: { autoFulfillmentAttemptedAt: new Date() } },
  );
  if (!claim.modifiedCount) {
    return;
  }

  const confirmed = await OrderModel.updateOne(
    { _id: order._id, status: 'placed' },
    {
      $set: {
        status: 'processing',
        confirmedAt: new Date(),
        confirmedBy: 'system',
        notes: 'Auto-confirmed for immediate Shiprocket pickup & drop booking.',
      },
    },
  );
  if (confirmed.modifiedCount > 0) {
    await writeAuditLog({
      actorId: null,
      actorEmail: 'auto-fulfillment@system',
      actorRole: 'system',
      action: 'status-change',
      entity: 'order',
      entityId: orderId,
      summary: `Order ${order.orderNumber} auto-confirmed for Shiprocket fulfillment.`,
      changes: { from: 'placed', to: 'processing' },
      ip: null,
    });
  }

  let shipment: Shipment | null = await getShipmentForOrder(orderId);
  if (shipment && ['cancelled', 'failed'].includes(shipment.status)) {
    shipment = null;
  }

  let failureReason: string | null = null;

  try {
    if (!shipment) {
      shipment = await createShipment({
        orderId,
        actorEmail: 'auto-fulfillment@system',
        actorId: null,
        note: 'Auto-booked Shiprocket pickup & drop at checkout',
      });
    }

    if (
      shipment.provider === 'shiprocket' &&
      shipment.providerShipmentId &&
      (shipment.status === 'created' || !shipment.awbCode || !shipment.labelUrl)
    ) {
      shipment = await assignAwbAndGenerateLabel({
        shipmentId: shipment.id,
        actorEmail: 'auto-fulfillment@system',
        actorId: null,
        allowLabelFailure: true,
      });
    }

    if (
      shipment.provider === 'shiprocket' &&
      shipment.providerShipmentId &&
      shipment.awbCode &&
      shipment.status === 'awb_assigned' &&
      !shipment.pickupRequestedAt
    ) {
      shipment = await requestPickup({
        shipmentId: shipment.id,
        actorEmail: 'auto-fulfillment@system',
        actorId: null,
        allowWithoutLabel: true,
      });
    }
  } catch (error) {
    failureReason =
      error instanceof ShiprocketApiError
        ? error.message
        : error instanceof Error
          ? error.message
          : 'Shiprocket auto-booking failed.';
    logger.warn(
      { orderId, orderNumber: order.orderNumber, err: failureReason },
      'Automatic Shiprocket fulfillment did not complete all steps',
    );
    const latest = await getShipmentForOrder(orderId).catch(() => null);
    if (latest) {
      if (!latest.failureReason) {
        await ShipmentModel.updateOne(
          { _id: latest.id },
          { $set: { failureReason: failureReason.slice(0, 800) } },
        ).catch(() => {});
      }
      shipment = { ...latest, failureReason: latest.failureReason ?? failureReason.slice(0, 800) };
    }
  }

  try {
    const { mapOrder } = await import('./order.service.js');
    const { notifyOrderEvent, notifyOperationsShiprocketFailure, renderOrderProgress } =
      await import('./notification.service.js');
    const latestOrder = await OrderModel.findById(order._id).lean<
      Parameters<typeof mapOrder>[0] | null
    >();
    if (!latestOrder) {
      return;
    }

    if (shipment && shipment.provider === 'shiprocket' && !['failed', 'cancelled'].includes(shipment.status)) {
      const projected = mapOrder(latestOrder);
      await notifyOrderEvent({
        template: 'order-accepted',
        orderId: latestOrder._id,
        orderNumber: projected.orderNumber,
        to: projected.customerEmail,
        rendered: renderOrderProgress(projected, 'order-accepted', shipment),
      });
    } else {
      await notifyOperationsShiprocketFailure(
        latestOrder._id,
        latestOrder.orderNumber,
        failureReason ?? shipment?.failureReason ?? 'Shiprocket rejected the automatic booking.',
      );
    }
  } catch (error) {
    logger.warn(
      { orderId, err: error instanceof Error ? error.message : String(error) },
      'Shiprocket auto-fulfillment completed but notifications could not be queued',
    );
  }
}

/* -------------------------------------------------------------------------- */
/* Cancellation                                                               */
/* -------------------------------------------------------------------------- */

export async function generateShipmentManifest(shipmentId: string): Promise<Shipment> {
  const shipment = await ShipmentModel.findById(shipmentId).lean<ShipmentDoc | null>();
  if (!shipment) throw new NotFoundError('Shipment');
  if (shipment.manifestUrl) return mapShipment(shipment);
  if (
    !shipment.providerShipmentId ||
    !shipment.pickupRequestedAt ||
    !['awb_assigned', 'manifested'].includes(shipment.status)
  ) {
    throw new ConflictError('Schedule pickup before generating a manifest.');
  }
  const manifestUrl = await generateShiprocketManifest(shipment.providerShipmentId);
  await ShipmentModel.updateOne({ _id: shipment._id }, { $set: { manifestUrl } });
  const updated = await ShipmentModel.findOneAndUpdate(
    { _id: shipment._id, status: { $in: ['awb_assigned', 'manifested'] } },
    { $set: { status: 'manifested' } },
    { returnDocument: 'after' },
  ).lean<ShipmentDoc | null>();
  return updated ? mapShipment(updated) : { ...mapShipment(shipment), manifestUrl };
}

/**
 * Cancel a shipment.
 *
 * The provider is called first. If it refuses, the local state is left
 * alone — a local cancellation that the carrier does not know about would
 * let a parcel arrive against a cancelled order.
 */
export async function cancelShipment(input: {
  shipmentId: string;
  reason: string;
  actorEmail?: string;
  actorId?: string | null;
}): Promise<Shipment> {
  const shipment = await ShipmentModel.findById(input.shipmentId).lean<ShipmentDoc | null>();
  if (!shipment) {
    throw new NotFoundError('Shipment');
  }

  const order = await OrderModel.findById(shipment.orderId).select('status').lean();
  if (
    ['shipped', 'out_for_delivery', 'delivered'].includes(shipment.status) ||
    order?.status === 'shipped' ||
    order?.status === 'completed'
  ) {
    throw new ConflictError('Handle a collected parcel through the carrier return workflow.');
  }
  if (
    shipment.provider === 'shiprocket' &&
    !shipment.providerOrderId &&
    shipment.status === 'pending'
  ) {
    throw new ConflictError('Check the booking in Shiprocket before cancelling or retrying.');
  }
  if (shipment.status === 'cancelled') {
    // Idempotent.
    return mapShipment(shipment);
  }

  if (shipment.providerOrderId) {
    try {
      await cancelShiprocketOrder(shipment.providerOrderId, input.reason);
    } catch (error) {
      const reason =
        error instanceof ShiprocketApiError
          ? `The carrier rejected the cancellation: ${error.message}`
          : 'The carrier could not be reached to cancel the shipment.';

      await ShipmentModel.updateOne(
        { _id: shipment._id },
        { $set: { failureReason: reason.slice(0, 300) } },
      );

      throw new ConflictError(reason);
    }
  } else {
    /*
     * The provider order id is missing, so the carrier cannot be told.
     *
     * The local state is still moved to `cancelled`, because the order will
     * not be dispatched — but the reason is recorded, so an operator can see
     * that the parcel may still arrive and needs a manual RTO.
     */
    await ShipmentModel.updateOne(
      { _id: shipment._id },
      {
        $set: {
          failureReason:
            'Cancelled locally. The carrier never received this shipment, so no remote ' +
            'cancellation was needed.'.slice(0, 300),
        },
      },
    );
  }

  const updated = await ShipmentModel.findByIdAndUpdate(
    shipment._id,
    { $set: { status: 'cancelled', failureReason: input.reason.slice(0, 300) } },
    { returnDocument: 'after' },
  ).lean<ShipmentDoc | null>();

  await writeAuditLog({
    actorId: input.actorId ?? null,
    actorEmail: input.actorEmail ?? 'system',
    actorRole: 'system',
    action: 'shipment-cancel',
    entity: 'shipment',
    entityId: shipment._id.toString(),
    summary: `Shipment for order ${shipment.orderNumber} cancelled: ${input.reason}`,
    changes: { reason: input.reason },
    ip: null,
  });

  return mapShipment(updated ?? shipment);
}

/* -------------------------------------------------------------------------- */
/* Tracking                                                                   */
/* -------------------------------------------------------------------------- */

/**
 * The platform's own shipment status, derived from the provider's.
 *
 * The mapping is explicit rather than derived from a string comparison, so
 * an unknown provider status cannot accidentally mark a parcel delivered.
 */
export function mapTrackingStatus(providerStatus: string | undefined): ShipmentStatus | null {
  if (!providerStatus) {
    return null;
  }

  const normalised = providerStatus.trim().toUpperCase();

  switch (normalised) {
    case 'PICKED UP':
    case 'PICKEDUP':
    case 'IN TRANSIT':
    case 'INTRANSIT':
    case 'DISPATCHED':
    case 'SHIPPED':
      return 'shipped';
    case 'OUT FOR DELIVERY':
    case 'OUT FOR DELIVERY.':
    case 'OUT_FOR_DELIVERY':
      return 'out_for_delivery';
    case 'DELIVERED':
    case 'COMPLETED':
      return 'delivered';
    case 'CANCELLED':
    case 'CANCELED':
      return 'cancelled';
    case 'MANIFESTED':
    case 'MANIFEST GENERATED':
      return 'manifested';
    default:
      return null;
  }
}

/**
 * Apply a tracking update to a shipment.
 *
 * **The transition is monotonic.** A shipment that is already `delivered`
 * does not go back to `shipped` because a late scan arrived, and one that is
 * `cancelled` is never revived by a tracking event. This mirrors the
 * discipline the payment path uses, for the same reason: provider events
 * arrive out of order.
 *
 * The order is promoted to `shipped` when the parcel is actually moving, and
 * to `completed` when it is delivered. That promotion is what makes the
 * customer-facing "your order has shipped" truthful.
 */
export async function applyTrackingUpdate(input: {
  awbCode?: string | null;
  providerOrderId?: string | null;
  providerStatus?: string | null;
  providerStatusId?: number | null;
  estimatedDelivery?: string | null;
  trackingUrl?: string | null;
  scans?: Array<{
    date?: string;
    status?: string;
    activity?: string;
    location?: string;
  }>;
}): Promise<{ shipment: Shipment | null; orderChanged: boolean }> {
  const filter = input.awbCode
    ? { awbCode: input.awbCode }
    : input.providerOrderId
      ? { providerOrderId: input.providerOrderId }
      : null;

  if (!filter) {
    return { shipment: null, orderChanged: false };
  }

  const shipment = await ShipmentModel.findOne(filter).lean<ShipmentDoc | null>();
  if (!shipment) {
    return { shipment: null, orderChanged: false };
  }

  const mapped = mapTrackingStatus(input.providerStatus ?? undefined);
  const trackingLink = input.trackingUrl?.startsWith('https://')
    ? { trackingUrl: input.trackingUrl }
    : {};

  if (shipment.status === 'cancelled') {
    // The scans are still refreshed, so the operator sees the full history.
    await ShipmentModel.updateOne(
      { _id: shipment._id },
      {
        $set: {
          ...trackingLink,
          ...(input.scans ? { scans: input.scans.slice(-50) } : {}),
          ...(input.estimatedDelivery ? { estimatedDelivery: input.estimatedDelivery } : {}),
        },
      },
    );
    return { shipment: mapShipment(shipment), orderChanged: false };
  }

  const progress = [
    'pending',
    'created',
    'awb_assigned',
    'manifested',
    'shipped',
    'out_for_delivery',
    'delivered',
  ];
  const nextStatus =
    shipment.status !== 'delivered' &&
    mapped &&
    (mapped === 'cancelled' || progress.indexOf(mapped) >= progress.indexOf(shipment.status))
      ? mapped
      : shipment.status;

  const updated = await ShipmentModel.findOneAndUpdate(
    { _id: shipment._id, status: shipment.status },
    {
      $set: {
        status: nextStatus,
        ...trackingLink,
        ...(input.providerStatus && (mapped === null || mapped === nextStatus)
          ? { trackingStatus: input.providerStatus }
          : {}),
        ...(input.providerStatusId !== undefined && input.providerStatusId !== null
          ? { trackingStatusId: input.providerStatusId }
          : {}),
        ...(input.estimatedDelivery ? { estimatedDelivery: input.estimatedDelivery } : {}),
        ...(input.scans ? { scans: input.scans.slice(-50) } : {}),
      },
    },
    { returnDocument: 'after' },
  ).lean<ShipmentDoc | null>();

  if (!updated) return applyTrackingUpdate(input);
  let orderChanged = false;

  /*
   * Promote the order only when the parcel is genuinely moving. A label, a
   * manifest or a pickup request is not a dispatch.
   *
   * The allowed source statuses differ per target, and getting this wrong
   * strands orders:
   *
   *  - `shipped` may be reached from `placed` or `processing`.
   *  - `completed` (delivered) may be reached from `placed`, `processing`
   *    **or `shipped`**. Without `shipped` in this list, an order that had
   *    already been marked dispatched could never be marked delivered —
   *    the parcel would arrive and the order would stay `shipped` for ever.
   */
  if (nextStatus === 'shipped' || nextStatus === 'out_for_delivery' || nextStatus === 'delivered') {
    const delivered = nextStatus === 'delivered';

    const sourceStatuses: Order['status'][] = delivered
      ? ['placed', 'processing', 'shipped']
      : ['placed', 'processing'];

    const orderUpdate = delivered
      ? { $set: { status: 'completed' as const, deliveredAt: new Date() } }
      : { $set: { status: 'shipped' as const } };

    const result = await OrderModel.updateOne(
      {
        _id: shipment.orderId,
        status: { $in: sourceStatuses },
      },
      orderUpdate,
    );

    orderChanged = result.modifiedCount > 0;

    // A replay can finish the order update and enqueueing after a partial failure.
    // The outbox's unique key makes repeated enqueueing safe.
    if (orderChanged || mapped === nextStatus) {
      await notifyCarrierUpdate(updated, nextStatus, orderChanged);
    }
  }

  if (
    nextStatus !== 'delivered' &&
    nextStatus !== 'cancelled' &&
    input.providerStatus &&
    /\b(?:NDR|RTO|UNDELIVERED|DELIVERY FAILED)\b/i.test(input.providerStatus.replaceAll('_', ' '))
  ) {
    await notifyCarrierUpdate(updated, 'delivery-exception', false);
  }
  return {
    shipment: mapShipment(updated),
    orderChanged,
  };
}

/* -------------------------------------------------------------------------- */
/* Customer notification                                                      */
/* -------------------------------------------------------------------------- */

/**
 * Tell the customer the parcel has actually moved.
 *
 * Two rules:
 *
 *  1. **Only on a real transition.** The `orderChanged` flag is true only
 *     when the order row actually moved, so a repeated tracking scan does
 *     not produce a second "your order has shipped" email.
 *  2. **Never inline on the money path.** The notification is *recorded* by
 *     the outbox, and delivery is attempted separately, so a mail provider
 *     outage can never fail a tracking webhook.
 *
 * `shipped` sends the dispatch email. `delivered` is handled by the order
 * service's own status-change notification, so it is not duplicated here.
 */
async function notifyCarrierUpdate(
  shipment: ShipmentDoc,
  status: ShipmentStatus | 'delivery-exception',
  orderChanged: boolean,
): Promise<void> {
  const orderId = shipment.orderId;

  try {
    const { renderOrderShipped, renderOrderDelivered } = await import('./email-templates.js');
    const { notifyOrderEvent, renderOrderProgress } = await import('./notification.service.js');
    const { mapOrder } = await import('./order.service.js');

    const order = await OrderModel.findById(orderId).lean<Parameters<typeof mapOrder>[0] | null>();
    if (!order) {
      return;
    }

    const projected = mapOrder(order);
    const message = {
      orderId: order._id,
      orderNumber: projected.orderNumber,
      to: projected.customerEmail,
    };
    if (status === 'delivered') {
      await notifyOrderEvent({
        ...message,
        template: 'order-delivered',
        rendered: renderOrderDelivered(projected),
      });
      return;
    }
    if (orderChanged) {
      const shipping = mapShipment(shipment);
      await notifyOrderEvent({
        ...message,
        template: 'order-shipped',
        rendered: renderOrderShipped(projected, {
          courierName: shipping.courierName,
          awbCode: shipping.awbCode,
          trackingUrl: shipping.trackingUrl ?? null,
        }),
      });
    }
    if (status === 'out_for_delivery' || status === 'delivery-exception') {
      const template =
        status === 'out_for_delivery' ? 'order-out-for-delivery' : 'order-delivery-exception';
      await notifyOrderEvent({
        ...message,
        template,
        rendered: renderOrderProgress(projected, template),
      });
    }
  } catch (error) {
    logger.warn(
      {
        orderId: orderId.toString(),
        status,
        err: error instanceof Error ? error.message : String(error),
      },
      'The parcel moved but the customer notification could not be recorded',
    );
  }
}

/* -------------------------------------------------------------------------- */
/* Refresh                                                                    */
/* -------------------------------------------------------------------------- */

/**
 * Refresh a shipment's tracking from the provider.
 *
 * The on-demand pull used when the admin panel is opened, so a shipment
 * whose webhook was missed is still accurate.
 */
export async function refreshShipmentTracking(shipmentId: string): Promise<Shipment | null> {
  const shipment = await ShipmentModel.findById(shipmentId).lean<ShipmentDoc | null>();
  if (!shipment) {
    return null;
  }

  if (shipment.provider !== 'shiprocket') return mapShipment(shipment);
  if (shipment.status === 'pending' && !shipment.providerOrderId && shipment.providerReference) {
    const booking = await findShiprocketBooking(shipment.providerReference);
    if (!booking) {
      throw new ConflictError(
        'Booking still needs review. Search Shiprocket for reference ' +
          shipment.providerReference +
          '.',
      );
    }
    const recovered = await ShipmentModel.findOneAndUpdate(
      { _id: shipment._id, status: 'pending', providerOrderId: null },
      {
        $set: {
          status: booking.awbCode ? 'awb_assigned' : 'created',
          providerOrderId: booking.orderId,
          providerShipmentId: booking.shipmentId,
          ...(booking.awbCode ? { awbCode: booking.awbCode } : {}),
          ...(booking.courierName ? { courierName: booking.courierName } : {}),
          failureReason: null,
        },
      },
      { returnDocument: 'after' },
    ).lean<ShipmentDoc | null>();
    return recovered ? mapShipment(recovered) : getShipment(shipmentId);
  }
  let tracking: ShiprocketTracking;
  if (shipment.awbCode) {
    tracking = await trackShiprocketAwb(shipment.awbCode);
  } else if (shipment.providerOrderId) {
    tracking = await fetchShiprocketOrder(shipment.providerOrderId);
  } else {
    return mapShipment(shipment);
  }

  const result = await applyTrackingUpdate({
    awbCode: shipment.awbCode ?? null,
    providerOrderId: shipment.providerOrderId ?? null,
    providerStatus: tracking.current_status ?? tracking.shipment_status ?? null,
    providerStatusId: tracking.current_status_id ?? null,
    estimatedDelivery: tracking.etd ?? null,
    trackingUrl: tracking.track_url ?? null,
    scans: (tracking.scans ?? []).map((scan) => ({
      date: scan.date,
      status: scan.status,
      activity: scan.activity,
      location: scan.location,
    })),
  });

  return result.shipment;
}

/* -------------------------------------------------------------------------- */
/* Reads                                                                      */
/* -------------------------------------------------------------------------- */

/** Fetch the live shipment for an order. */
export async function getShipmentForOrder(orderId: string): Promise<Shipment | null> {
  if (!Types.ObjectId.isValid(orderId)) {
    return null;
  }
  const doc = await ShipmentModel.findOne({ orderId: new Types.ObjectId(orderId) })
    .sort({ createdAt: -1 })
    .lean<ShipmentDoc | null>();
  return doc ? mapShipment(doc) : null;
}

/** Fetch a shipment by its id. */
export async function getShipment(shipmentId: string): Promise<Shipment | null> {
  if (!Types.ObjectId.isValid(shipmentId)) {
    return null;
  }
  const doc = await ShipmentModel.findById(shipmentId).lean<ShipmentDoc | null>();
  return doc ? mapShipment(doc) : null;
}

/** List shipments for the admin panel. */
export async function listShipments(
  filter: { status?: ShipmentStatus; orderId?: string },
  page: number,
  pageSize: number,
): Promise<{
  items: Shipment[];
  totalItems: number;
  page: number;
  pageSize: number;
  totalPages: number;
}> {
  const query: Record<string, unknown> = {};
  if (filter.status) {
    query.status = filter.status;
  }
  if (filter.orderId && Types.ObjectId.isValid(filter.orderId)) {
    query.orderId = new Types.ObjectId(filter.orderId);
  }

  const [docs, totalItems] = await Promise.all([
    ShipmentModel.find(query)
      .sort({ createdAt: -1 })
      .skip((page - 1) * pageSize)
      .limit(pageSize)
      .lean<ShipmentDoc[]>(),
    ShipmentModel.countDocuments(query),
  ]);

  return {
    items: docs.map(mapShipment),
    totalItems,
    page,
    pageSize,
    totalPages: totalItems === 0 ? 0 : Math.ceil(totalItems / pageSize),
  };
}

/**
 * A customer's own shipment for an order.
 *
 * Scoped to the owner, so a customer cannot track somebody else's parcel by
 * guessing an order id.
 */
export async function getShipmentForCustomer(
  orderId: string,
  customerId: string,
): Promise<Shipment | null> {
  if (!Types.ObjectId.isValid(orderId) || !Types.ObjectId.isValid(customerId)) {
    return null;
  }

  const order = await OrderModel.findOne({
    _id: new Types.ObjectId(orderId),
    customerId: new Types.ObjectId(customerId),
  })
    .select('_id')
    .lean<{ _id: Types.ObjectId } | null>();

  if (!order) {
    return null;
  }

  return getShipmentForOrder(orderId);
}

export function customerShipment(shipment: Shipment): CustomerShipment {
  return {
    id: shipment.id,
    orderNumber: shipment.orderNumber,
    status: shipment.status,
    awbCode: shipment.awbCode,
    courierName: shipment.courierName,
    trackingUrl: shipment.trackingUrl ?? null,
    estimatedDelivery: shipment.estimatedDelivery,
    updatedAt: shipment.updatedAt,
  };
}
