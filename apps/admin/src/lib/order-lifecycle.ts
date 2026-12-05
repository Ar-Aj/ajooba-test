import type { OrderStatus, Shipment, ShipmentStatus } from '@ajooba/contracts';

/**
 * The order lifecycle, as the panel draws it.
 *
 * ```
 * placed ──▶ processing ──▶ shipped ──▶ completed
 *    │            │            │
 *    └── cancelled └── cancelled └── cancelled
 * ```
 *
 * ## Why this table is duplicated here
 *
 * The authority on which moves are legal is `apps/api/src/services/order.service.ts`
 * — it validates every transition and answers 409 for an illegal one. This copy
 * exists so the panel can *offer* only the legal next steps instead of showing
 * five buttons and letting three of them fail.
 */
export const ORDER_TRANSITIONS: Readonly<Record<OrderStatus, readonly OrderStatus[]>> =
  Object.freeze({
    placed: ['processing', 'cancelled'],
    processing: ['shipped', 'cancelled'],
    shipped: ['completed', 'cancelled'],
    completed: [],
    cancelled: [],
  });

/** A sentence an operator can act on, per destination status. */
export const TRANSITION_COPY: Readonly<
  Record<
    OrderStatus,
    { readonly label: string; readonly intent: string; readonly destructive: boolean }
  >
> = Object.freeze({
  placed: {
    label: 'Reopen as placed',
    intent: 'The order returns to the queue awaiting action.',
    destructive: false,
  },
  processing: {
    label: 'Confirm order',
    intent: 'Accept this order and make it available for packing and shipment booking.',
    destructive: false,
  },
  shipped: {
    label: 'Mark shipped',
    intent: 'The order leaves the workshop. The customer is told it is on its way.',
    destructive: false,
  },
  completed: {
    label: 'Mark delivered',
    intent: 'The order is finished. This is terminal and cannot be undone.',
    destructive: false,
  },
  cancelled: {
    label: 'Cancel order',
    intent:
      'Cancel this order and return its stock to the catalogue. This is terminal and cannot be undone.',
    destructive: true,
  },
});

/** True when the customer must be told something happened. */
export function transitionNotifies(next: OrderStatus): boolean {
  return next !== 'placed';
}

export interface OrderStageSpec {
  readonly status: Exclude<OrderStatus, 'cancelled'>;
  readonly stepNumber: number;
  readonly title: string;
  readonly description: string;
  readonly isFinal?: boolean;
}

export const ORDER_PIPELINE_STAGES: readonly OrderStageSpec[] = Object.freeze([
  {
    status: 'placed',
    stepNumber: 1,
    title: 'Placed',
    description: 'Order recorded & stock held',
  },
  {
    status: 'processing',
    stepNumber: 2,
    title: 'Processing',
    description: 'Confirmed for packing',
  },
  {
    status: 'shipped',
    stepNumber: 3,
    title: 'Shipped',
    description: 'Dispatched with courier',
  },
  {
    status: 'completed',
    stepNumber: 4,
    title: 'Delivered',
    description: 'Order fulfilled',
    isFinal: true,
  },
]);

export type PipelineStepVisualState = 'done' | 'current' | 'next' | 'upcoming' | 'halted';

export interface OrderPipelineStageView extends OrderStageSpec {
  readonly visualState: PipelineStepVisualState;
  readonly actionStatus: OrderStatus | null;
  readonly actionLabel: string | null;
  readonly blockedReason: string | null;
}

export interface OrderPipelineView {
  readonly stages: readonly OrderPipelineStageView[];
  readonly isCancelled: boolean;
  readonly isCompleted: boolean;
  readonly cancel: {
    readonly visible: boolean;
    readonly enabled: boolean;
    readonly blockedReason: string | null;
  };
}

/**
 * Derive the full horizontal order pipeline state from the current status
 * while keeping transition legality aligned with the API.
 */
export function buildOrderPipelineState(
  current: OrderStatus,
  options: { canConfirm: boolean; carrierManaged: boolean },
): OrderPipelineView {
  const isCancelled = current === 'cancelled';
  const isCompleted = current === 'completed';
  const currentIndex = ORDER_PIPELINE_STAGES.findIndex((stage) => stage.status === current);
  const nextForwardStatus =
    !isCancelled && currentIndex >= 0 && currentIndex + 1 < ORDER_PIPELINE_STAGES.length
      ? ORDER_PIPELINE_STAGES[currentIndex + 1]!.status
      : null;

  const stages: OrderPipelineStageView[] = ORDER_PIPELINE_STAGES.map((stage, index) => {
    let visualState: PipelineStepVisualState;
    if (isCancelled) {
      visualState = 'halted';
    } else if (isCompleted) {
      visualState = stage.status === 'completed' ? 'current' : 'done';
    } else if (stage.status === current) {
      visualState = 'current';
    } else if (index < currentIndex) {
      visualState = 'done';
    } else if (stage.status === nextForwardStatus) {
      visualState = 'next';
    } else {
      visualState = 'upcoming';
    }

    let actionStatus: OrderStatus | null = null;
    let actionLabel: string | null = null;
    let blockedReason: string | null = null;

    if (!isCancelled && stage.status === nextForwardStatus && ORDER_TRANSITIONS[current].includes(stage.status)) {
      if (stage.status === 'processing' && !options.canConfirm) {
        blockedReason = 'Confirm payment before accepting';
      } else if (options.carrierManaged && (stage.status === 'shipped' || stage.status === 'completed')) {
        blockedReason = 'Updated by Shiprocket below';
      } else {
        actionStatus = stage.status;
        actionLabel = TRANSITION_COPY[stage.status].label;
      }
    } else if (
      !isCancelled &&
      !isCompleted &&
      options.carrierManaged &&
      (stage.status === 'shipped' || stage.status === 'completed') &&
      index > currentIndex
    ) {
      blockedReason = 'Synced from Shiprocket';
    }

    return {
      ...stage,
      visualState,
      actionStatus,
      actionLabel,
      blockedReason,
    };
  });

  const canTryCancel = ORDER_TRANSITIONS[current].includes('cancelled');
  const cancelBlockedReason =
    canTryCancel && options.carrierManaged ? 'Cancel Shiprocket shipment first' : null;

  return {
    stages,
    isCancelled,
    isCompleted,
    cancel: {
      visible: canTryCancel,
      enabled: canTryCancel && !options.carrierManaged,
      blockedReason: cancelBlockedReason,
    },
  };
}

export type ShiprocketStageId =
  | 'booked'
  | 'awb'
  | 'pickup'
  | 'manifest'
  | 'shipped'
  | 'out_for_delivery'
  | 'delivered';

export interface ShiprocketStageView {
  readonly id: ShiprocketStageId;
  readonly stepNumber: number;
  readonly title: string;
  readonly visualState: PipelineStepVisualState;
  readonly isFinal?: boolean;
  readonly note: string | null;
}

const SHIPMENT_PROGRESS_ORDER: readonly ShipmentStatus[] = [
  'pending',
  'created',
  'awb_assigned',
  'manifested',
  'shipped',
  'out_for_delivery',
  'delivered',
];

function shipmentRank(status: ShipmentStatus): number {
  const index = SHIPMENT_PROGRESS_ORDER.indexOf(status);
  return index >= 0 ? index : -1;
}

/**
 * Derive the stage-by-stage line for an active or historical Shiprocket shipment.
 */
export function buildShiprocketPipelineState(
  shipment: Pick<
    Shipment,
    'status' | 'awbCode' | 'labelUrl' | 'manifestUrl' | 'pickupRequestedAt' | 'providerOrderId'
  > | null,
): readonly ShiprocketStageView[] {
  if (!shipment) {
    return [
      { id: 'booked', stepNumber: 1, title: 'Booked', visualState: 'upcoming', note: null },
      { id: 'awb', stepNumber: 2, title: 'AWB & Label', visualState: 'upcoming', note: null },
      { id: 'pickup', stepNumber: 3, title: 'Pickup', visualState: 'upcoming', note: null },
      { id: 'manifest', stepNumber: 4, title: 'Manifest', visualState: 'upcoming', note: null },
      { id: 'shipped', stepNumber: 5, title: 'Shipped', visualState: 'upcoming', note: null },
      {
        id: 'out_for_delivery',
        stepNumber: 6,
        title: 'Out for delivery',
        visualState: 'upcoming',
        note: null,
      },
      {
        id: 'delivered',
        stepNumber: 7,
        title: 'Delivered',
        visualState: 'upcoming',
        isFinal: true,
        note: null,
      },
    ];
  }

  const halted = shipment.status === 'cancelled' || shipment.status === 'failed';
  const rank = shipmentRank(shipment.status);
  const bookedDone = rank >= shipmentRank('created');
  const awbDone = Boolean(shipment.awbCode) && rank >= shipmentRank('awb_assigned');
  const pickupDone = Boolean(shipment.pickupRequestedAt) || rank >= shipmentRank('shipped');
  const manifestDone =
    Boolean(shipment.manifestUrl) || shipment.status === 'manifested' || rank >= shipmentRank('shipped');
  const shippedDone = rank >= shipmentRank('shipped');
  const outDone = rank >= shipmentRank('out_for_delivery');
  const deliveredDone = shipment.status === 'delivered';

  // Determine the single active stage when not halted.
  let currentId: ShiprocketStageId = 'booked';
  if (deliveredDone) currentId = 'delivered';
  else if (outDone) currentId = 'out_for_delivery';
  else if (shippedDone) currentId = 'shipped';
  else if (manifestDone) currentId = 'manifest';
  else if (pickupDone) currentId = 'pickup';
  else if (awbDone) currentId = 'awb';
  else currentId = 'booked';

  const specs: Array<{
    id: ShiprocketStageId;
    stepNumber: number;
    title: string;
    done: boolean;
    isFinal?: boolean;
    note: string | null;
  }> = [
    {
      id: 'booked',
      stepNumber: 1,
      title: 'Booked',
      done: bookedDone,
      note: shipment.providerOrderId ? `Order #${shipment.providerOrderId}` : 'Pending confirmation',
    },
    {
      id: 'awb',
      stepNumber: 2,
      title: 'AWB & Label',
      done: awbDone,
      note: shipment.awbCode ? `AWB ${shipment.awbCode}` : null,
    },
    {
      id: 'pickup',
      stepNumber: 3,
      title: 'Pickup',
      done: pickupDone,
      note: shipment.pickupRequestedAt ? 'Requested' : null,
    },
    {
      id: 'manifest',
      stepNumber: 4,
      title: 'Manifest',
      done: manifestDone,
      note: shipment.manifestUrl ? 'Ready' : null,
    },
    {
      id: 'shipped',
      stepNumber: 5,
      title: 'Shipped',
      done: shippedDone,
      note: null,
    },
    {
      id: 'out_for_delivery',
      stepNumber: 6,
      title: 'Out for delivery',
      done: outDone,
      note: null,
    },
    {
      id: 'delivered',
      stepNumber: 7,
      title: 'Delivered',
      done: deliveredDone,
      isFinal: true,
      note: deliveredDone ? 'Completed' : null,
    },
  ];

  let assignedNext = false;
  return specs.map((spec) => {
    let visualState: PipelineStepVisualState;
    if (halted) {
      visualState = spec.done ? 'done' : 'halted';
    } else if (spec.id === currentId) {
      visualState = 'current';
    } else if (spec.done) {
      visualState = 'done';
    } else if (!assignedNext) {
      assignedNext = true;
      visualState = 'next';
    } else {
      visualState = 'upcoming';
    }

    return {
      id: spec.id,
      stepNumber: spec.stepNumber,
      title: spec.title,
      visualState,
      isFinal: spec.isFinal,
      note: spec.note,
    };
  });
}
