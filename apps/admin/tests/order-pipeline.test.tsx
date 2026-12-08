import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Order, Shipment, ShippingConfiguration } from '@ajooba/contracts';
import { buildOrderPipelineState, buildShiprocketPipelineState } from '@/lib/order-lifecycle';
import { OrderStatusControl } from '@/features/orders/components/order-status-control';
import { ShipmentControl } from '@/features/orders/components/shipment-control';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));

const BASE_ORDER: Order = {
  id: '6b1184fd8f1de091535cbdd1',
  orderNumber: 'AJ-20261205-A33368',
  customerId: '6b1184fd8f1de091535cbdd2',
  customerName: 'Abdul Rehman',
  customerEmail: 'abbajumma48@gmail.com',
  customerPhone: '9876543210',
  items: [],
  subtotal: 1,
  discountAmount: 0,
  shippingFee: 241,
  taxAmount: 0,
  totalAmount: 242,
  currency: 'INR',
  couponCode: null,
  paymentMethod: 'razorpay',
  paymentStatus: 'paid',
  paymentRef: 'pay_test123',
  status: 'processing',
  shippingAddress: {
    fullName: 'Abdul Rehman',
    phone: '9876543210',
    line1: 'Rapid House',
    line2: '',
    city: 'Mumbai',
    state: 'Maharashtra',
    postalCode: '400012',
    country: 'India',
  },
  billingAddress: {
    fullName: 'Abdul Rehman',
    phone: '9876543210',
    line1: 'Rapid House',
    line2: '',
    city: 'Mumbai',
    state: 'Maharashtra',
    postalCode: '400012',
    country: 'India',
  },
  placedAt: '2026-12-05T07:45:00.000Z',
  deliveredAt: null,
  cancelledAt: null,
  createdAt: '2026-12-05T07:45:00.000Z',
  updatedAt: '2026-12-05T07:45:00.000Z',
};

const CONFIG: ShippingConfiguration = {
  configured: true,
  pickupLocation: 'Primary',
  webhooksEnabled: true,
  missing: [],
};

describe('order status pipeline state', () => {
  it('shows all four forward stages plus cancel option when placed and paid', () => {
    const view = buildOrderPipelineState('placed', { canConfirm: true, carrierManaged: false });
    expect(view.stages.map((s) => s.title)).toEqual(['Placed', 'Processing', 'Shipped', 'Delivered']);
    expect(view.stages[0]!.visualState).toBe('current');
    expect(view.stages[1]!.visualState).toBe('next');
    expect(view.stages[1]!.actionLabel).toBe('Confirm order');
    expect(view.stages[3]!.isFinal).toBe(true);
    expect(view.cancel.visible).toBe(true);
    expect(view.cancel.enabled).toBe(true);
  });

  it('defers shipping, delivery, and cancel when an active Shiprocket shipment exists', () => {
    const view = buildOrderPipelineState('processing', { canConfirm: true, carrierManaged: true });
    expect(view.stages[2]!.actionStatus).toBeNull();
    expect(view.stages[2]!.blockedReason).toContain('Shiprocket');
    expect(view.cancel.visible).toBe(true);
    expect(view.cancel.enabled).toBe(false);
    expect(view.cancel.blockedReason).toContain('Cancel Shiprocket shipment first');
  });

  it('marks final stage current when delivered and disables cancel', () => {
    const view = buildOrderPipelineState('completed', { canConfirm: true, carrierManaged: false });
    expect(view.stages.slice(0, 3).every((s) => s.visualState === 'done')).toBe(true);
    expect(view.stages[3]!.visualState).toBe('current');
    expect(view.cancel.visible).toBe(false);
  });

  it('renders stage-by-stage line with Cancel order at the end', () => {
    const html = renderToStaticMarkup(
      <OrderStatusControl
        orderId={BASE_ORDER.id}
        current="placed"
        orderNumber={BASE_ORDER.orderNumber}
        canConfirm={true}
        carrierManaged={false}
        paymentMethod="razorpay"
        paymentStatus="paid"
        totalAmount={242}
        shipmentSummary={{
          provider: 'shiprocket',
          status: 'out_for_delivery',
          trackingStatus: 'OUT_FOR_DELIVERY',
          courierName: 'Delhivery Surface',
          awbCode: 'SR123456',
          estimatedDelivery: '2026-12-09',
          trackingUrl: 'https://shiprocket.co/tracking/SR123456',
        }}
      />,
    );
    expect(html).toContain('Placed');
    expect(html).toContain('Processing');
    expect(html).toContain('Shipped');
    expect(html).toContain('Delivered');
    expect(html).toContain('Final step');
    expect(html).toContain('Confirm order');
    expect(html).toContain('Cancel order');
    expect(html).toContain('Delhivery Surface');
    expect(html).toContain('AWB SR123456');
    expect(html).toContain('Track parcel');
    expect(html).toContain('Requests Razorpay refund');
  });
});

describe('Shiprocket delivery pipeline', () => {
  it('progresses stages through AWB, pickup, manifest, transit, and final delivery', () => {
    const stages = buildShiprocketPipelineState({
      status: 'awb_assigned',
      awbCode: 'SR123456',
      labelUrl: 'https://shiprocket.co/label.pdf',
      manifestUrl: null,
      pickupRequestedAt: null,
      providerOrderId: '998877',
    });

    expect(stages.find((s) => s.id === 'booked')?.visualState).toBe('done');
    expect(stages.find((s) => s.id === 'awb')?.visualState).toBe('current');
    expect(stages.find((s) => s.id === 'pickup')?.visualState).toBe('next');
    expect(stages.find((s) => s.id === 'delivered')?.isFinal).toBe(true);
  });

  it('renders Shiprocket booking form when processing without shipment and stage actions when booked', () => {
    const bookingHtml = renderToStaticMarkup(
      <ShipmentControl order={BASE_ORDER} shipment={null} configuration={CONFIG} canWrite={true} />,
    );
    expect(bookingHtml).toContain('Book with Shiprocket');

    const shipment: Shipment = {
      id: '6b1184fd8f1de091535cbdd9',
      orderId: BASE_ORDER.id,
      orderNumber: BASE_ORDER.orderNumber,
      status: 'awb_assigned',
      provider: 'shiprocket',
      providerOrderId: '998877',
      providerShipmentId: '554433',
      awbCode: 'SR123456',
      courierName: 'Delhivery Surface',
      trackingStatus: 'AWB_ASSIGNED',
      trackingStatusId: null,
      estimatedDelivery: '2026-12-09',
      labelUrl: 'https://shiprocket.co/label.pdf',
      manifestUrl: null,
      trackingUrl: 'https://shiprocket.co/track/SR123456',
      pickupRequestedAt: null,
      failureReason: null,
      createdAt: '2026-12-05T08:00:00.000Z',
      updatedAt: '2026-12-05T08:00:00.000Z',
    };

    const stageHtml = renderToStaticMarkup(
      <ShipmentControl order={BASE_ORDER} shipment={shipment} configuration={CONFIG} canWrite={true} />,
    );
    expect(stageHtml).toContain('Delhivery Surface');
    expect(stageHtml).toContain('Request pickup');
    expect(stageHtml).toContain('Refresh tracking');
    expect(stageHtml).toContain('Cancel shipment');
    expect(stageHtml).toContain('Final step');
  });
});
