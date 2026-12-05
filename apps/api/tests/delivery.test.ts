import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Cart } from '@ajooba/contracts';
import type * as envModule from '../src/config/env.js';
import type * as shiprocketModule from '../src/services/shiprocket.service.js';
import { deliveryOptions } from '../src/services/delivery.service.js';
import { checkServiceability } from '../src/services/shiprocket.service.js';

vi.mock('../src/config/env.js', async (importOriginal) => {
  const actual = await importOriginal<typeof envModule>();
  return { ...actual, env: { ...actual.env, SHIPROCKET_PICKUP_PIN: '400001' } };
});

vi.mock('../src/services/store-settings.service.js', () => ({
  getStoreSettings: vi.fn(async () => ({ isCodEnabled: true })),
}));

vi.mock('../src/services/shiprocket.service.js', async (importOriginal) => {
  const actual = await importOriginal<typeof shiprocketModule>();
  return { ...actual, isShiprocketConfigured: () => true, checkServiceability: vi.fn() };
});

const cart: Cart = {
  id: 'cart',
  items: [
    {
      variantId: 'sku',
      sku: 'shoe-42',
      productId: 'shoe',
      slug: 'shoe',
      title: 'Shoe',
      colour: 'Black',
      size: 42,
      imageUrl: null,
      unitPrice: 500,
      mrp: 550,
      quantity: 2,
      lineTotal: 1000,
      isAvailable: true,
      availableStock: 5,
    },
  ],
  coupon: null,
  itemCount: 2,
  subtotal: 1000,
  discountAmount: 0,
  shippingFee: 99,
  taxAmount: 0,
  totalAmount: 1099,
  currency: 'INR',
  updatedAt: '2026-11-30T00:00:00Z',
};

afterEach(() => vi.mocked(checkServiceability).mockReset());

describe('checkout delivery', () => {
  it('uses the cart to quote prepaid and COD independently', async () => {
    vi.mocked(checkServiceability).mockImplementation(async ({ cod }) =>
      cod ? [] : [{ courier_name: 'Courier', delivery_days: 4 }],
    );
    await expect(deliveryOptions('560001', cart)).resolves.toEqual({
      checked: true,
      prepaid: true,
      cod: false,
      estimatedDays: 4,
      shippingFee: 99,
    });
    expect(checkServiceability).toHaveBeenCalledWith(
      expect.objectContaining({
        pickupPostcode: '400001',
        deliveryPostcode: '560001',
        weight: 1.6,
        cod: false,
      }),
    );
    expect(checkServiceability).toHaveBeenCalledWith(expect.objectContaining({ cod: true }));
  });

  it('reports an upstream failure separately from unsupported delivery', async () => {
    vi.mocked(checkServiceability).mockResolvedValueOnce([]);
    await expect(deliveryOptions('560001', cart, 'razorpay')).resolves.toMatchObject({
      checked: true,
      prepaid: false,
      cod: false,
    });
    vi.mocked(checkServiceability).mockRejectedValueOnce(new Error('upstream unavailable'));
    await expect(deliveryOptions('560001', cart, 'razorpay')).rejects.toMatchObject({
      statusCode: 503,
    });
  });

  it('uses live Shiprocket prepaid and COD courier rates instead of flat store shipping', async () => {
    vi.mocked(checkServiceability).mockImplementation(async ({ cod }) =>
      cod
        ? [
            {
              courier_company_id: 43,
              courier_name: 'Delhivery Surface',
              rate: 259.72,
              estimated_delivery_days: 5,
            },
            {
              courier_company_id: 10,
              courier_name: 'Delhivery Air',
              rate: 331.72,
              estimated_delivery_days: 4,
              recommended: true,
            },
          ]
        : [
            {
              courier_company_id: 43,
              courier_name: 'Delhivery Surface',
              rate: 207.72,
              estimated_delivery_days: 5,
            },
            {
              courier_company_id: 10,
              courier_name: 'Delhivery Air',
              rate: 279.72,
              estimated_delivery_days: 4,
              recommended: true,
            },
          ],
    );

    await expect(deliveryOptions('285223', cart)).resolves.toEqual({
      checked: true,
      prepaid: true,
      cod: true,
      estimatedDays: 4,
      shippingFee: 280,
      prepaidShippingFee: 280,
      codShippingFee: 332,
    });

    await expect(deliveryOptions('285223', cart, 'cod')).resolves.toEqual({
      checked: true,
      prepaid: false,
      cod: true,
      estimatedDays: 4,
      shippingFee: 332,
      codShippingFee: 332,
    });
  });

  it('falls back to the lowest available Shiprocket rate when no courier is marked recommended', async () => {
    vi.mocked(checkServiceability).mockImplementation(async ({ cod }) =>
      cod
        ? []
        : [
            { courier_name: 'Blue Dart Air', rate: 519.48, estimated_delivery_days: 3 },
            { courier_name: 'Amazon Surface', rate: 263.72, estimated_delivery_days: 7 },
          ],
    );

    await expect(deliveryOptions('171001', cart, 'razorpay')).resolves.toEqual({
      checked: true,
      prepaid: true,
      cod: false,
      estimatedDays: 7,
      shippingFee: 264,
      prepaidShippingFee: 264,
    });
  });
});
