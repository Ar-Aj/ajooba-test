import { ApiErrorCode, type Cart, type DeliveryOptions } from '@ajooba/contracts';
import { AppError, ConflictError } from '../core/errors.js';
import { env } from '../config/env.js';
import { getStoreSettings } from './store-settings.service.js';
import { checkServiceability, isShiprocketConfigured } from './shiprocket.service.js';
import { SHIPPING_PACKAGE } from './shipping.service.js';

/** Customer fees come from store pricing. Carrier quotes determine coverage and ETA. */
export async function deliveryOptions(
  postalCode: string,
  cart: Cart,
  method?: 'razorpay' | 'cod',
): Promise<DeliveryOptions> {
  if (!cart.items.length || cart.items.some((item) => !item.isAvailable)) {
    throw new ConflictError('Review your cart before checking delivery.');
  }

  const settings = await getStoreSettings();
  const allowCod = settings.isCodEnabled && cart.totalAmount <= 10_000;
  const pickupPostcode = env.SHIPROCKET_PICKUP_PIN;
  if (!pickupPostcode || !isShiprocketConfigured()) {
    return {
      checked: false,
      prepaid: true,
      cod: allowCod,
      estimatedDays: null,
      shippingFee: cart.shippingFee,
    };
  }

  const quantity = cart.items.reduce((total, item) => total + item.quantity, 0);
  const parcel = {
    ...SHIPPING_PACKAGE,
    height: SHIPPING_PACKAGE.height * quantity,
    weight: SHIPPING_PACKAGE.weight * quantity,
  };
  const lookup = (cod: boolean) =>
    checkServiceability({
      pickupPostcode,
      deliveryPostcode: postalCode,
      ...parcel,
      cod,
      declaredValue: cart.totalAmount,
    });

  try {
    const [prepaid, cod] = await Promise.all([
      method !== 'cod' ? lookup(false) : [],
      allowCod && method !== 'razorpay' ? lookup(true) : [],
    ]);
    const days = [...prepaid, ...cod]
      .map((courier) => Number(courier.estimated_delivery_days ?? courier.delivery_days))
      .filter((value) => Number.isInteger(value) && value > 0);
    return {
      checked: true,
      prepaid: prepaid.length > 0,
      cod: cod.length > 0,
      estimatedDays: days.length ? Math.max(...days) : null,
      shippingFee: cart.shippingFee,
    };
  } catch (cause) {
    throw new AppError(
      ApiErrorCode.SERVICE_UNAVAILABLE,
      'Delivery checks are temporarily unavailable. Please try again.',
      503,
      { cause, expose: true },
    );
  }
}
