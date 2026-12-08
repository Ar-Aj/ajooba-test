import { createHmac } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, bearer, success, useApi } from './helpers/api.js';
import {
  TEST_ADDRESS,
  createAdmin,
  createCustomer,
  createProductWithVariant,
  setStoreSettings,
} from './helpers/factories.js';
import { OrderModel } from '../src/models/order.model.js';
import { ShipmentModel } from '../src/models/shipment.model.js';
import { VariantModel } from '../src/models/variant.model.js';
import { clearShiprocketToken } from '../src/services/shiprocket.service.js';
import { assignAwbAndGenerateLabel } from '../src/services/shipping.service.js';

useApi();

const KEY_SECRET = 'test-key-secret-value-that-is-long-enough';
const SAVED_ENV: Record<string, string | undefined> = {};

function patchEnv(values: Record<string, string | undefined>): void {
  for (const [key, value] of Object.entries(values)) {
    if (!(key in SAVED_ENV)) SAVED_ENV[key] = process.env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
  clearShiprocketToken();
  for (const [key, value] of Object.entries(SAVED_ENV)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

async function createPaidOrder() {
  patchEnv({
    RAZORPAY_KEY_ID: 'rzp_test_key',
    RAZORPAY_KEY_SECRET: KEY_SECRET,
    RAZORPAY_MODE: 'test',
  });
  await setStoreSettings({ shippingFee: 0, freeShippingThreshold: 0 });

  const customer = await createCustomer();
  const cLogin = await api().post('/v1/auth/login').send({
    email: customer.email,
    password: customer.password,
  });
  const token = success<{ tokens: { accessToken: string } }>(cLogin.body).tokens.accessToken;

  const { variant } = await createProductWithVariant({ sellingPrice: 1200, mrp: 1500 }, { stock: 5 });
  await api().post('/v1/cart/items').set(bearer(token)).send({ variantId: variant.id, quantity: 1 });

  const key = `cancel-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  const orderRes = await api()
    .post('/v1/checkout/orders')
    .set(bearer(token))
    .set('Idempotency-Key', key)
    .send({ shippingAddress: TEST_ADDRESS, paymentMethod: 'razorpay', idempotencyKey: key });
  const order = success<{ id: string; orderNumber: string; totalAmount: number }>(orderRes.body);

  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string | URL) => {
      if (String(url).includes('/v1/orders')) {
        return new Response(
          JSON.stringify({
            id: 'order_rzp_1',
            entity: 'order',
            amount: order.totalAmount * 100,
            currency: 'INR',
            receipt: order.orderNumber,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (String(url).includes('/v1/payments/pay_rzp_1')) {
        return new Response(
          JSON.stringify({
            id: 'pay_rzp_1',
            entity: 'payment',
            order_id: 'order_rzp_1',
            amount: order.totalAmount * 100,
            currency: 'INR',
            status: 'captured',
            captured: true,
            method: 'upi',
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      throw new Error('Unexpected fetch: ' + String(url));
    }),
  );

  const intentRes = await api().post(`/v1/payments/${order.id}/intent`).set(bearer(token)).send({});
  expect(intentRes.status).toBe(200);
  const signature = createHmac('sha256', KEY_SECRET)
    .update('order_rzp_1|pay_rzp_1')
    .digest('hex');
  const verifyRes = await api()
    .post(`/v1/payments/${order.id}/verify`)
    .set(bearer(token))
    .send({
      razorpay_order_id: 'order_rzp_1',
      razorpay_payment_id: 'pay_rzp_1',
      razorpay_signature: signature,
    });
  expect(verifyRes.status).toBe(200);
  expect(success<{ verified: boolean }>(verifyRes.body).verified).toBe(true);

  const admin = await createAdmin({ role: 'admin' });
  const aLogin = await api().post('/v1/admin/auth/login').send({
    email: admin.email,
    password: admin.password,
  });
  const adminToken = success<{ tokens: { accessToken: string } }>(aLogin.body).tokens.accessToken;

  return { order, variantId: variant.id, adminToken };
}

describe('cancel order Razorpay refund gate and AWB fallback tracking', () => {
  it('blocks cancellation when Razorpay refuses the refund', async () => {
    const { order, variantId, adminToken } = await createPaidOrder();

    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({ error: { description: 'Insufficient merchant balance' } }),
          { status: 400, headers: { 'content-type': 'application/json' } },
        ),
      ),
    );

    const cancelRes = await api()
      .patch(`/v1/admin/orders/${order.id}/status`)
      .set(bearer(adminToken))
      .send({ status: 'cancelled', note: 'Customer changed mind', refundAmount: order.totalAmount });

    expect(cancelRes.status).toBe(409);

    const refreshed = await OrderModel.findById(order.id).lean();
    expect(refreshed?.status).toBe('placed');
    expect(refreshed?.paymentStatus).toBe('paid');

    const stock = await VariantModel.findById(variantId).lean();
    expect(stock?.stock).toBe(4);
  });

  it('issues custom partial refund via Razorpay before cancelling and restores stock', async () => {
    const { order, variantId, adminToken } = await createPaidOrder();

    let refundedPaise = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string | URL, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body ?? '{}')) as { amount?: number };
        refundedPaise = body.amount ?? 0;
        return new Response(
          JSON.stringify({ id: 'rfnd_upi_999', payment_id: 'pay_rzp_1', amount: refundedPaise, status: 'processed' }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }),
    );

    const cancelRes = await api()
      .patch(`/v1/admin/orders/${order.id}/status`)
      .set(bearer(adminToken))
      .send({ status: 'cancelled', note: 'Partial shipping deduction', refundAmount: 900 });

    expect(cancelRes.status).toBe(200);
    expect(refundedPaise).toBe(90000);

    const refreshed = await OrderModel.findById(order.id).lean();
    expect(refreshed?.status).toBe('cancelled');
    expect(refreshed?.paymentStatus).toBe('partially_refunded');

    const stock = await VariantModel.findById(variantId).lean();
    expect(stock?.stock).toBe(5);
  });

  it('sets fallback Shiprocket trackingUrl immediately upon AWB assignment', async () => {
    patchEnv({
      SHIPROCKET_API_EMAIL: 'ship@example.test',
      SHIPROCKET_API_PASSWORD: 'secret',
      SHIPROCKET_PICKUP_LOCATION: 'Primary',
    });

    const customer = await createCustomer();
    const order = await OrderModel.create({
      orderNumber: `AJ-TRK-${Date.now()}`,
      customerId: customer.id,
      customerName: 'A Buyer',
      customerEmail: customer.email,
      customerPhone: '9876543210',
      items: [],
      subtotal: 1000,
      shippingFee: 0,
      taxAmount: 0,
      discountAmount: 0,
      totalAmount: 1000,
      currency: 'INR',
      status: 'processing',
      paymentMethod: 'cod',
      paymentStatus: 'pending',
      shippingAddress: TEST_ADDRESS,
      billingAddress: TEST_ADDRESS,
    });

    const shipment = await ShipmentModel.create({
      orderId: order._id,
      orderNumber: order.orderNumber,
      provider: 'shiprocket',
      status: 'created',
      providerOrderId: '111222',
      providerShipmentId: '333444',
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL) => {
        const target = String(url);
        if (target.includes('/auth/login')) {
          return new Response(JSON.stringify({ token: 'sr-jwt-token' }), { status: 200 });
        }
        if (target.includes('/courier/assign/awb')) {
          return new Response(
            JSON.stringify({ response: { data: { awb_code: 'SR987654', courier_name: 'Bluedart', courier_id: 42 } } }),
            { status: 200 },
          );
        }
        if (target.includes('/courier/generate/label')) {
          return new Response(JSON.stringify({ label_url: 'https://shiprocket.co/label/sr987654.pdf' }), {
            status: 200,
          });
        }
        throw new Error('Unexpected fetch: ' + target);
      }),
    );

    const updated = await assignAwbAndGenerateLabel({ shipmentId: shipment._id.toString() });
    expect(updated.awbCode).toBe('SR987654');
    expect(updated.trackingUrl).toBe('https://shiprocket.co/tracking/SR987654');
  });
});
