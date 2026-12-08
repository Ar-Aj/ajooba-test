import { createHmac } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, bearer, success, useApi } from './helpers/api.js';
import {
  TEST_ADDRESS,
  createCustomer,
  createProductWithVariant,
  setStoreSettings,
} from './helpers/factories.js';
import { EmailLogModel } from '../src/models/email-log.model.js';
import { OrderModel } from '../src/models/order.model.js';
import { ShipmentModel } from '../src/models/shipment.model.js';
import { clearShiprocketToken } from '../src/services/shiprocket.service.js';

useApi();

const KEY_SECRET = 'auto-shiprocket-razorpay-key-secret-value';
const SAVED_ENV: Record<string, string | undefined> = {};

function patchEnv(values: Record<string, string | undefined>): void {
  for (const [key, value] of Object.entries(values)) {
    if (!(key in SAVED_ENV)) SAVED_ENV[key] = process.env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  clearShiprocketToken();
}

afterEach(() => {
  vi.unstubAllGlobals();
  clearShiprocketToken();
  for (const [key, value] of Object.entries(SAVED_ENV)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  for (const key of Object.keys(SAVED_ENV)) {
    delete SAVED_ENV[key];
  }
});

describe('automatic Shiprocket pickup and drop booking on customer orders', () => {
  it('auto-accepts COD orders, sets pickup + drop, assigns AWB/label, schedules pickup, and queues notifications', async () => {
    const emailPayloads: Array<{ to_email?: string; subject?: string; message?: string }> = [];
    const shiprocketBodies: Array<{ url: string; body: Record<string, unknown> | null }> = [];

    patchEnv({
      SHIPROCKET_API_EMAIL: 'ship@example.test',
      SHIPROCKET_API_PASSWORD: 'secret-password',
      SHIPROCKET_PICKUP_LOCATION: 'Bhuleshwar Warehouse',
      EMAILJS_SERVICE_ID: 'srv_auto',
      EMAILJS_TEMPLATE_ID: 'tpl_auto',
      EMAILJS_PUBLIC_KEY: 'pub_auto',
      EMAILJS_PRIVATE_KEY: 'priv_auto',
      EMAIL_ALLOWLIST: 'buyer-cod@example.test,ops@ajoobafootwear.in',
      ORDER_OPERATIONS_EMAIL: 'ops@ajoobafootwear.in',
      SHIPROCKET_AUTO_FULFILL: undefined,
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL, init?: RequestInit) => {
        const url = String(input);
        const body =
          typeof init?.body === 'string'
            ? (JSON.parse(init.body) as Record<string, unknown>)
            : null;

        if (url.includes('apiv2.shiprocket.in')) {
          shiprocketBodies.push({ url, body });
          if (url.includes('/auth/login')) {
            return new Response(JSON.stringify({ success: true, data: { token: 'sr-tok' } }), {
              status: 200,
              headers: { 'content-type': 'application/json' },
            });
          }
          if (url.includes('/orders/create/adhoc')) {
            return new Response(
              JSON.stringify({
                order_id: 998877,
                shipment_id: 554433,
                status: 'NEW',
                status_code: 1,
              }),
              { status: 200, headers: { 'content-type': 'application/json' } },
            );
          }
          if (url.includes('/courier/assign/awb')) {
            return new Response(
              JSON.stringify({
                awb_assign_status: 1,
                response: {
                  data: {
                    courier_company_id: 43,
                    awb_code: 'AWBAUTO1234',
                    courier_name: 'Delhivery Surface',
                  },
                },
              }),
              { status: 200, headers: { 'content-type': 'application/json' } },
            );
          }
          if (url.includes('/courier/generate/label')) {
            return new Response(
              JSON.stringify({
                label_created: 1,
                label_url: 'https://labels.example.test/auto-1234.pdf',
              }),
              { status: 200, headers: { 'content-type': 'application/json' } },
            );
          }
          if (url.includes('/courier/generate/pickup')) {
            return new Response(
              JSON.stringify({
                pickup_status: 1,
                response: {
                  data: {
                    pickup_scheduled_date: '2026-12-09',
                    status: 'Scheduled Pickup',
                  },
                },
              }),
              { status: 200, headers: { 'content-type': 'application/json' } },
            );
          }
        }

        if (url.includes('api.emailjs.com')) {
          emailPayloads.push(
            (body?.template_params ?? {}) as { to_email?: string; subject?: string; message?: string },
          );
          return new Response('OK', { status: 200 });
        }

        throw new Error(`Unexpected outbound fetch: ${url}`);
      }),
    );

    await setStoreSettings({ shippingFee: 0, freeShippingThreshold: 0, taxRateBps: 0 });
    const customer = await createCustomer({ email: 'buyer-cod@example.test' });
    const login = await api().post('/v1/auth/login').send({
      email: customer.email,
      password: customer.password,
    });
    const token = success<{ tokens: { accessToken: string } }>(login.body).tokens.accessToken;

    const { variant } = await createProductWithVariant({ sellingPrice: 1499, mrp: 1999 }, { stock: 4 });
    await api().post('/v1/cart/items').set(bearer(token)).send({ variantId: variant.id, quantity: 1 });

    const key = `auto-cod-${Date.now().toString(36)}`;
    const checkout = await api()
      .post('/v1/checkout/orders')
      .set(bearer(token))
      .set('Idempotency-Key', key)
      .send({ shippingAddress: TEST_ADDRESS, paymentMethod: 'cod', idempotencyKey: key });

    expect(checkout.status).toBe(201);
    const createdOrder = success<{ id: string; orderNumber: string }>(checkout.body);

    const orderDoc = await OrderModel.findById(createdOrder.id).lean<{
      status: string;
      confirmedBy?: string;
      autoFulfillmentAttemptedAt?: Date;
    }>();
    expect(orderDoc?.status).toBe('processing');
    expect(orderDoc?.confirmedBy).toBe('system');
    expect(orderDoc?.autoFulfillmentAttemptedAt).toBeTruthy();

    const shipment = await ShipmentModel.findOne({ orderId: createdOrder.id }).lean<{
      status: string;
      providerOrderId: string;
      providerShipmentId: string;
      awbCode: string;
      courierName: string;
      labelUrl: string;
      trackingUrl: string;
      trackingStatus: string;
      pickupRequestedAt: Date | null;
    }>();
    expect(shipment?.status).toBe('awb_assigned');
    expect(shipment?.providerOrderId).toBe('998877');
    expect(shipment?.providerShipmentId).toBe('554433');
    expect(shipment?.awbCode).toBe('AWBAUTO1234');
    expect(shipment?.courierName).toBe('Delhivery Surface');
    expect(shipment?.labelUrl).toBe('https://labels.example.test/auto-1234.pdf');
    expect(shipment?.trackingUrl).toBe('https://shiprocket.co/tracking/AWBAUTO1234');
    expect(shipment?.trackingStatus).toBe('Pickup scheduled (2026-12-09)');
    expect(shipment?.pickupRequestedAt).not.toBeNull();

    const adhocCall = shiprocketBodies.find((c) => c.url.includes('/orders/create/adhoc'));
    expect(adhocCall?.body?.pickup_location).toBe('Bhuleshwar Warehouse');
    expect(adhocCall?.body?.billing_pincode).toBe(TEST_ADDRESS.postalCode);
    expect(adhocCall?.body?.shipping_is_billing).toBe(true);
    expect(adhocCall?.body?.payment_method).toBe('COD');

    const pickupCall = shiprocketBodies.find((c) => c.url.includes('/courier/generate/pickup'));
    expect(pickupCall?.body).toEqual({ shipment_id: ['554433'] });

    const customerAcceptedEmail = await EmailLogModel.findOne({
      orderId: createdOrder.id,
      template: 'order-accepted',
    }).lean<{ subject: string }>();
    expect(customerAcceptedEmail?.subject).toContain('Pickup scheduled');

    const opsAcceptedEmail = await EmailLogModel.findOne({
      orderId: createdOrder.id,
      template: 'operations-order-accepted',
    }).lean<{ subject: string }>();
    expect(opsAcceptedEmail?.subject).toContain('Shiprocket pickup & drop booked');

    // No duplicate booking attempts on re-check
    expect(shiprocketBodies.filter((c) => c.url.includes('/orders/create/adhoc'))).toHaveLength(1);
    expect(emailPayloads).toHaveLength(0); // queued cleanly for EmailJS worker rate limit
  });

  it('waits until Razorpay payment capture before auto-booking Shiprocket once', async () => {
    const shiprocketCalls: string[] = [];

    patchEnv({
      RAZORPAY_KEY_ID: 'rzp_test_auto',
      RAZORPAY_KEY_SECRET: KEY_SECRET,
      RAZORPAY_MODE: 'test',
      SHIPROCKET_API_EMAIL: 'ship@example.test',
      SHIPROCKET_API_PASSWORD: 'secret-password',
      SHIPROCKET_PICKUP_LOCATION: 'Primary Warehouse',
      SHIPROCKET_AUTO_FULFILL: undefined,
    });

    await setStoreSettings({ shippingFee: 0, freeShippingThreshold: 0, taxRateBps: 0 });
    const customer = await createCustomer();
    const login = await api().post('/v1/auth/login').send({
      email: customer.email,
      password: customer.password,
    });
    const token = success<{ tokens: { accessToken: string } }>(login.body).tokens.accessToken;
    const { variant } = await createProductWithVariant(
      { sellingPrice: 1200, mrp: 1500 },
      { sellingPrice: 1200, mrp: 1500, stock: 4 },
    );
    await api().post('/v1/cart/items').set(bearer(token)).send({ variantId: variant.id, quantity: 1 });

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL) => {
        const url = String(input);
        if (url.includes('apiv2.shiprocket.in')) {
          shiprocketCalls.push(url);
          if (url.includes('/auth/login')) {
            return new Response(JSON.stringify({ success: true, data: { token: 'sr-tok' } }), {
              status: 200,
              headers: { 'content-type': 'application/json' },
            });
          }
          if (url.includes('/orders/create/adhoc')) {
            return new Response(
              JSON.stringify({ order_id: 777111, shipment_id: 888222, status: 'NEW', status_code: 1 }),
              { status: 200, headers: { 'content-type': 'application/json' } },
            );
          }
          if (url.includes('/courier/assign/awb')) {
            return new Response(
              JSON.stringify({
                awb_assign_status: 1,
                response: { data: { awb_code: 'AWBPAY999', courier_name: 'Bluedart' } },
              }),
              { status: 200, headers: { 'content-type': 'application/json' } },
            );
          }
          if (url.includes('/courier/generate/label')) {
            return new Response(
              JSON.stringify({ label_created: 1, label_url: 'https://labels.example.test/pay.pdf' }),
              { status: 200, headers: { 'content-type': 'application/json' } },
            );
          }
          if (url.includes('/courier/generate/pickup')) {
            return new Response(
              JSON.stringify({ pickup_status: 1, data: { pickup_scheduled_date: '2026-12-09' } }),
              { status: 200, headers: { 'content-type': 'application/json' } },
            );
          }
        }
        if (url.includes('/v1/orders')) {
          return new Response(
            JSON.stringify({ id: 'order_rzp_auto', entity: 'order', amount: 120000, currency: 'INR' }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (url.includes('/v1/payments/pay_rzp_auto')) {
          return new Response(
            JSON.stringify({
              id: 'pay_rzp_auto',
              entity: 'payment',
              order_id: 'order_rzp_auto',
              amount: 120000,
              currency: 'INR',
              status: 'captured',
              captured: true,
              method: 'upi',
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        throw new Error(`Unexpected outbound fetch: ${url}`);
      }),
    );

    const key = `auto-rzp-${Date.now().toString(36)}`;
    const checkout = await api()
      .post('/v1/checkout/orders')
      .set(bearer(token))
      .set('Idempotency-Key', key)
      .send({ shippingAddress: TEST_ADDRESS, paymentMethod: 'razorpay', idempotencyKey: key });

    expect(checkout.status).toBe(201);
    const order = success<{ id: string }>(checkout.body);

    // Unpaid Razorpay checkout must NEVER create a Shiprocket shipment before payment
    expect(shiprocketCalls).toHaveLength(0);

    const intentRes = await api().post(`/v1/payments/${order.id}/intent`).set(bearer(token)).send({});
    expect(intentRes.status).toBe(200);
    const sig = createHmac('sha256', KEY_SECRET)
      .update('order_rzp_auto|pay_rzp_auto')
      .digest('hex');

    const verify = await api()
      .post(`/v1/payments/${order.id}/verify`)
      .set(bearer(token))
      .send({
        razorpay_order_id: 'order_rzp_auto',
        razorpay_payment_id: 'pay_rzp_auto',
        razorpay_signature: sig,
      });

    expect(verify.status).toBe(200);
    expect(success<{ verified: boolean }>(verify.body).verified).toBe(true);

    const shipment = await ShipmentModel.findOne({ orderId: order.id }).lean<{
      awbCode: string;
      pickupRequestedAt: Date | null;
    }>();
    expect(shipment?.awbCode).toBe('AWBPAY999');
    expect(shipment?.pickupRequestedAt).not.toBeNull();
    expect(shiprocketCalls.filter((u) => u.includes('/orders/create/adhoc'))).toHaveLength(1);
  });

  it('never fails customer checkout when Shiprocket rejects booking, and alerts admin', async () => {
    patchEnv({
      SHIPROCKET_API_EMAIL: 'ship@example.test',
      SHIPROCKET_API_PASSWORD: 'secret-password',
      SHIPROCKET_PICKUP_LOCATION: 'Bhuleshwar Warehouse',
      EMAILJS_SERVICE_ID: 'srv_auto',
      EMAILJS_TEMPLATE_ID: 'tpl_auto',
      EMAILJS_PUBLIC_KEY: 'pub_auto',
      EMAILJS_PRIVATE_KEY: 'priv_auto',
      EMAIL_ALLOWLIST: 'buyer-fail@example.test,ops@ajoobafootwear.in',
      ORDER_OPERATIONS_EMAIL: 'ops@ajoobafootwear.in',
      SHIPROCKET_AUTO_FULFILL: undefined,
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL) => {
        const url = String(input);
        if (url.includes('/auth/login')) {
          return new Response(JSON.stringify({ success: true, data: { token: 'sr-tok' } }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        if (url.includes('/orders/create/adhoc')) {
          return new Response(
            JSON.stringify({ success: false, message: 'Destination pincode unserviceable' }),
            { status: 422, headers: { 'content-type': 'application/json' } },
          );
        }
        throw new Error(`Unexpected fetch: ${url}`);
      }),
    );

    await setStoreSettings({ shippingFee: 0, freeShippingThreshold: 0, taxRateBps: 0 });
    const customer = await createCustomer({ email: 'buyer-fail@example.test' });
    const login = await api().post('/v1/auth/login').send({
      email: customer.email,
      password: customer.password,
    });
    const token = success<{ tokens: { accessToken: string } }>(login.body).tokens.accessToken;
    const { variant } = await createProductWithVariant({ sellingPrice: 999, mrp: 1299 }, { stock: 2 });
    await api().post('/v1/cart/items').set(bearer(token)).send({ variantId: variant.id, quantity: 1 });

    const key = `auto-fail-${Date.now().toString(36)}`;
    const checkout = await api()
      .post('/v1/checkout/orders')
      .set(bearer(token))
      .set('Idempotency-Key', key)
      .send({ shippingAddress: TEST_ADDRESS, paymentMethod: 'cod', idempotencyKey: key });

    // Checkout STILL succeeds for customer!
    expect(checkout.status).toBe(201);
    const created = success<{ id: string }>(checkout.body);

    const shipment = await ShipmentModel.findOne({ orderId: created.id }).lean<{
      status: string;
      failureReason: string;
    }>();
    expect(shipment?.status).toBe('failed');
    expect(shipment?.failureReason).toContain('Destination pincode unserviceable');

    // No false pickup email sent to customer; operations alert IS queued for admin
    expect(
      await EmailLogModel.countDocuments({ orderId: created.id, template: 'order-accepted' }),
    ).toBe(0);
    const alert = await EmailLogModel.findOne({
      orderId: created.id,
      template: 'operations-shiprocket-failed',
    }).lean<{ subject: string }>();
    expect(alert?.subject).toContain('Action needed');
  });
});
