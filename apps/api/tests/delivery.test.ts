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
});
