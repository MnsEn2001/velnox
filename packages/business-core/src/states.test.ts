import { describe, expect, it } from "vitest";
import {
  applyShipmentEvent,
  assertRefundWithinPaid,
  orderState,
  payoutState,
  refundState,
  returnState,
  shipmentState,
  storeCanSell,
  storeState,
} from "./states.js";

describe("state machines", () => {
  it("enforces order lifecycle transitions", () => {
    expect(orderState.transition("pending_payment", "paid")).toBe("paid");
    expect(orderState.can("pending_payment", "shipped")).toBe(false);
    expect(() => orderState.transition("delivered", "cancelled")).toThrow();
    expect(orderState.next("completed")).toEqual([]);
  });

  it("enforces payment, refund and payout transitions", () => {
    expect(refundState.can("requested", "approved")).toBe(true);
    expect(refundState.can("requested", "succeeded")).toBe(false);
    expect(payoutState.transition("pending", "approved")).toBe("approved");
    expect(payoutState.transition("approved", "submitted")).toBe("submitted");
    expect(payoutState.transition("paid", "reversed")).toBe("reversed");
    expect(payoutState.can("failed", "paid")).toBe(false);
  });

  it("handles return states including escalation", () => {
    expect(returnState.can("opened", "escalated")).toBe(true);
    expect(returnState.can("received", "refunded")).toBe(true);
    expect(returnState.can("closed", "refunded")).toBe(false);
  });

  it("never regresses delivered status from stale tracking events", () => {
    const delivered = { status: "delivered" as const, lastEventAt: "2026-02-02T10:00:00.000Z" };
    const stale = applyShipmentEvent(delivered, { status: "in_transit", occurredAt: "2026-02-01T10:00:00.000Z" });
    expect(stale.accepted).toBe(false);
    expect(stale.status).toBe("delivered");

    const newerTransit = applyShipmentEvent(delivered, { status: "in_transit", occurredAt: "2026-02-03T10:00:00.000Z" });
    expect(newerTransit.accepted).toBe(false);
    expect(newerTransit.status).toBe("delivered");
  });

  it("applies valid newer events and rejects invalid jumps", () => {
    const created = applyShipmentEvent(null, { status: "label_created", occurredAt: "2026-02-01T00:00:00.000Z" });
    expect(created.accepted).toBe(true);
    const jump = applyShipmentEvent(created, { status: "out_for_delivery", occurredAt: "2026-02-01T05:00:00.000Z" });
    expect(jump.accepted).toBe(false);
    expect(shipmentState.can("label_created", "in_transit")).toBe(true);
    const moving = applyShipmentEvent(created, { status: "in_transit", occurredAt: "2026-02-01T05:00:00.000Z" });
    expect(moving.status).toBe("in_transit");
  });

  it("caps refunds within paid amount", () => {
    expect(() => assertRefundWithinPaid(40000, 100000, 60000)).not.toThrow();
    expect(() => assertRefundWithinPaid(40000, 100000, 60001)).toThrow();
    expect(() => assertRefundWithinPaid(0, 100000, 0)).toThrow();
  });
});

describe("store lifecycle", () => {
  it("allows draft -> pending -> approved and rejects invalid jumps", () => {
    expect(storeState.transition("draft", "pending")).toBe("pending");
    expect(storeState.transition("pending", "approved")).toBe("approved");
    expect(storeState.can("draft", "approved")).toBe(false);
    expect(storeState.can("pending", "suspended")).toBe(false);
    expect(() => storeState.transition("draft", "approved")).toThrow();
  });

  it("lets rejected stores resubmit and keeps closed terminal", () => {
    expect(storeState.can("rejected", "pending")).toBe(true);
    expect(storeState.can("suspended", "approved")).toBe(true);
    expect(storeState.can("closed", "pending")).toBe(false);
    expect(storeState.next("closed")).toEqual([]);
  });

  it("only approved stores can sell (suspended/rejected/closed cannot)", () => {
    expect(storeCanSell("approved")).toBe(true);
    for (const status of ["draft", "pending", "rejected", "suspended", "closed"] as const) {
      expect(storeCanSell(status)).toBe(false);
    }
  });
});
