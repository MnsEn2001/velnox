import { VelnoxError } from "./errors.js";

function buildTransitions<T extends string>(map: Record<T, ReadonlyArray<T>>) {
  return {
    can(from: T, to: T): boolean {
      return map[from].includes(to);
    },
    transition(from: T, to: T): T {
      if (!map[from].includes(to)) {
        throw new VelnoxError("INVALID_TRANSITION", `transition ${String(from)} -> ${String(to)} is not allowed`);
      }
      return to;
    },
    next(from: T): ReadonlyArray<T> {
      return map[from];
    },
  };
}

export type OrderStatus =
  | "pending_payment"
  | "paid"
  | "processing"
  | "shipped"
  | "delivered"
  | "completed"
  | "cancelled";

const ORDER_TRANSITIONS: Record<OrderStatus, ReadonlyArray<OrderStatus>> = {
  pending_payment: ["paid", "cancelled"],
  paid: ["processing", "cancelled"],
  processing: ["shipped", "cancelled"],
  shipped: ["delivered"],
  delivered: ["completed"],
  completed: [],
  cancelled: [],
};

export const orderState = buildTransitions<OrderStatus>(ORDER_TRANSITIONS);

export type PaymentStatus = "created" | "pending" | "succeeded" | "failed" | "expired";

const PAYMENT_TRANSITIONS: Record<PaymentStatus, ReadonlyArray<PaymentStatus>> = {
  created: ["pending", "failed", "expired"],
  pending: ["succeeded", "failed", "expired"],
  succeeded: [],
  failed: [],
  expired: [],
};

export const paymentState = buildTransitions<PaymentStatus>(PAYMENT_TRANSITIONS);

export type RefundStatus = "requested" | "approved" | "submitted" | "succeeded" | "failed";

const REFUND_TRANSITIONS: Record<RefundStatus, ReadonlyArray<RefundStatus>> = {
  requested: ["approved", "failed"],
  approved: ["submitted"],
  submitted: ["succeeded", "failed"],
  succeeded: [],
  failed: [],
};

export const refundState = buildTransitions<RefundStatus>(REFUND_TRANSITIONS);

export type PayoutStatus = "pending" | "approved" | "submitted" | "paid" | "failed" | "reversed";

const PAYOUT_TRANSITIONS: Record<PayoutStatus, ReadonlyArray<PayoutStatus>> = {
  pending: ["approved", "failed"],
  approved: ["submitted", "failed"],
  submitted: ["paid", "failed"],
  paid: ["reversed"],
  failed: [],
  reversed: [],
};

export const payoutState = buildTransitions<PayoutStatus>(PAYOUT_TRANSITIONS);

export type ReturnStatus =
  | "opened"
  | "seller_reviewing"
  | "approved"
  | "rejected"
  | "in_transit"
  | "received"
  | "refunded"
  | "closed"
  | "escalated"
  | "cancelled";

const RETURN_TRANSITIONS: Record<ReturnStatus, ReadonlyArray<ReturnStatus>> = {
  opened: ["seller_reviewing", "escalated", "cancelled"],
  seller_reviewing: ["approved", "rejected", "escalated"],
  approved: ["in_transit", "cancelled"],
  rejected: ["escalated", "closed"],
  in_transit: ["received", "escalated"],
  received: ["refunded", "rejected", "escalated"],
  refunded: ["closed"],
  closed: [],
  escalated: ["seller_reviewing", "approved", "rejected", "closed"],
  cancelled: [],
};

export const returnState = buildTransitions<ReturnStatus>(RETURN_TRANSITIONS);

export type ShipmentStatus =
  | "pending"
  | "label_created"
  | "in_transit"
  | "out_for_delivery"
  | "delivered"
  | "failed"
  | "returned";

const SHIPMENT_TRANSITIONS: Record<ShipmentStatus, ReadonlyArray<ShipmentStatus>> = {
  pending: ["label_created", "failed"],
  label_created: ["in_transit", "failed"],
  in_transit: ["out_for_delivery", "delivered", "failed"],
  out_for_delivery: ["delivered", "failed"],
  delivered: [],
  failed: ["in_transit", "returned"],
  returned: [],
};

export const shipmentState = buildTransitions<ShipmentStatus>(SHIPMENT_TRANSITIONS);

export interface ShipmentEvent {
  status: ShipmentStatus;
  occurredAt: string;
}

/**
 * กฎ tracking: event ที่เก่ากว่า event ล่าสุดต้องไม่ย้อนสถานะ
 * และ delivered เป็น terminal (ไม่ถดถอย เว้นแต่มี return workflow แยก)
 */
export function applyShipmentEvent(
  current: { status: ShipmentStatus; lastEventAt: string } | null,
  event: ShipmentEvent,
): { accepted: boolean; status: ShipmentStatus; lastEventAt: string } {
  const occurredMs = Date.parse(event.occurredAt);
  if (Number.isNaN(occurredMs)) {
    throw new VelnoxError("VALIDATION_FAILED", "occurredAt must be an ISO-8601 timestamp");
  }
  if (!current) {
    return { accepted: true, status: event.status, lastEventAt: event.occurredAt };
  }
  const currentMs = Date.parse(current.lastEventAt);
  const stale = occurredMs < currentMs;
  // delivered/returned เป็น terminal: ห้ามสถานะถดถอย
  const terminal = current.status === "delivered" || current.status === "returned";
  if (stale || (terminal && event.status !== current.status)) {
    return { accepted: false, status: current.status, lastEventAt: current.lastEventAt };
  }
  if (event.status === current.status) {
    return { accepted: false, status: current.status, lastEventAt: current.lastEventAt };
  }
  if (!shipmentState.can(current.status, event.status)) {
    return { accepted: false, status: current.status, lastEventAt: current.lastEventAt };
  }
  return { accepted: true, status: event.status, lastEventAt: event.occurredAt };
}

/** ตรวจว่า refund ไม่เกินยอดที่จ่ายจริง (satang) */
export function assertRefundWithinPaid(refundTotalSatang: number, paidSatang: number, newRefundSatang: number): void {
  if (!Number.isSafeInteger(newRefundSatang) || newRefundSatang <= 0) {
    throw new VelnoxError("VALIDATION_FAILED", "refund amount must be a positive integer amount in satang");
  }
  if (refundTotalSatang + newRefundSatang > paidSatang) {
    throw new VelnoxError("INVARIANT_VIOLATION", "refund total exceeds paid amount");
  }
}

export type StoreStatus = "draft" | "pending" | "approved" | "rejected" | "suspended" | "closed";

const STORE_TRANSITIONS: Record<StoreStatus, ReadonlyArray<StoreStatus>> = {
  draft: ["pending", "closed"],
  pending: ["approved", "rejected", "closed"],
  approved: ["suspended", "closed"],
  // rejected resubmit ได้; closed เป็น terminal
  rejected: ["pending", "closed"],
  suspended: ["approved", "closed"],
  closed: [],
};

export const storeState = buildTransitions<StoreStatus>(STORE_TRANSITIONS);

/** ร้านที่ขายได้ต้องผ่านการอนุมัติแล้วเท่านั้น (approved); suspended/closed/rejected/draft/pending ขายไม่ได้ */
export function storeCanSell(status: StoreStatus): boolean {
  return status === "approved";
}
