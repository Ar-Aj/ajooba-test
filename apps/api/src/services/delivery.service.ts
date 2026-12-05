import { ApiErrorCode, type Cart, type DeliveryOptions } from '@ajooba/contracts';
import { AppError, ConflictError } from '../core/errors.js';
import { env } from '../config/env.js';
import { getStoreSettings } from './store-settings.service.js';
import {
  checkServiceability,
  isShiprocketConfigured,
  shiprocketCourierId,
  type ShiprocketServiceableCourier,
} from './shiprocket.service.js';
import { SHIPPING_PACKAGE } from './shipping.service.js';

function courierRate(courier: ShiprocketServiceableCourier | undefined): number | null {
  const raw = courier?.rate ?? courier?.freight_charge;
  return typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 ? Math.round(raw) : null;
}

function courierEtaDays(courier: ShiprocketServiceableCourier | undefined): number | null {
  const value = Number(courier?.estimated_delivery_days ?? courier?.delivery_days);
  return Number.isInteger(value) && value > 0 ? value : null;
}

function pickCourier(
  couriers: readonly ShiprocketServiceableCourier[],
  pinnedId: number | null,
): ShiprocketServiceableCourier | undefined {
  if (couriers.length === 0) return undefined;
  if (pinnedId) {
    const pinned = couriers.find(
      (courier) => (courier.courier_company_id ?? courier.courier_id) === pinnedId,
    );
    if (pinned) return pinned;
  }
  const recommended = couriers.find((courier) => courier.recommended);
  if (recommended) return recommended;

  let best: ShiprocketServiceableCourier | undefined;
  let bestRate = Number.POSITIVE_INFINITY;
  for (const courier of couriers) {
    const rate = courierRate(courier);
    if (rate !== null && rate < bestRate) {
      bestRate = rate;
      best = courier;
    }
  }
  return best ?? couriers[0];
}

/** Customer coverage, ETA, and live shipping fee from Shiprocket (with store-settings fallback). */
export async function deliveryOptions(
  postalCode: string,
  cart: Cart,
  method?: 'razorpay' | 'cod',
): Promise<DeliveryOptions> {
  if (!cart.items.length || cart.items.some((item) => !item.isAvailable)) {
    throw new ConflictError('Review your cart before checking delivery.');
  }

  const settings = await getStoreSettings();
  const discountedSubtotal = Math.max(0, cart.subtotal - cart.discountAmount);
  const freeShipping =
    typeof settings.freeShippingThreshold === 'number' &&
    settings.freeShippingThreshold > 0 &&
    discountedSubtotal >= settings.freeShippingThreshold;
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
      declaredValue: discountedSubtotal || cart.totalAmount,
    });

  try {
    const [prepaid, cod] = await Promise.all([
      method !== 'cod' ? lookup(false) : [],
      allowCod && method !== 'razorpay' ? lookup(true) : [],
    ]);
    const pinnedId = shiprocketCourierId();
    const prepaidCourier = pickCourier(prepaid, pinnedId);
    const codCourier = pickCourier(cod, pinnedId);
    const rawPrepaidRate = courierRate(prepaidCourier);
    const rawCodRate = courierRate(codCourier);
    const prepaidShippingFee =
      prepaid.length > 0 && (freeShipping || rawPrepaidRate !== null)
        ? freeShipping
          ? 0
          : rawPrepaidRate!
        : undefined;
    const codShippingFee =
      cod.length > 0 && (freeShipping || rawCodRate !== null)
        ? freeShipping
          ? 0
          : rawCodRate!
        : undefined;

    const primaryCourier =
      method === 'cod' ? codCourier : method === 'razorpay' ? prepaidCourier : prepaidCourier ?? codCourier;
    const primaryEta = courierEtaDays(primaryCourier);
    const days = [...prepaid, ...cod]
      .map((courier) => courierEtaDays(courier))
      .filter((value): value is number => value !== null);
    const shippingFee =
      method === 'cod'
        ? (codShippingFee ?? cart.shippingFee)
        : method === 'razorpay'
          ? (prepaidShippingFee ?? cart.shippingFee)
          : (prepaidShippingFee ?? codShippingFee ?? cart.shippingFee);

    return {
      checked: true,
      prepaid: prepaid.length > 0,
      cod: cod.length > 0,
      estimatedDays: primaryEta ?? (days.length ? Math.max(...days) : null),
      shippingFee,
      ...(prepaidShippingFee !== undefined ? { prepaidShippingFee } : {}),
      ...(codShippingFee !== undefined ? { codShippingFee } : {}),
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
