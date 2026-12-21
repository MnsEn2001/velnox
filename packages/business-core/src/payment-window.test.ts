import { describe, expect, it } from "vitest";
import { PAYMENT_RECONCILIATION_GRACE_S, planSandboxHostedSession } from "./payment-window.js";

const nowMs = 1_800_000_000_123;
const base = {
  paymentMode: "sandbox" as const, status: "unpaid_staging", currency: "THB",
  payableSatang: 51_400, nowMs, reservationExpiresAtMs: nowMs + 35 * 60 * 1000,
};

describe("Stripe-hosted Checkout admission in sandbox only", () => {
  it("cannot create a session for the existing 5-minute staging stock hold", () => {
    expect(planSandboxHostedSession({ ...base, reservationExpiresAtMs: nowMs + 5 * 60 * 1000 }))
      .toEqual({ state: "blocked", reason: "reservation_too_short" });
  });
  it("keeps reconciliation time and Stripe creation margin", () => {
    const eligible = planSandboxHostedSession(base);
    expect(eligible.state).toBe("eligible");
    if (eligible.state === "eligible") {
      expect(eligible.expiresAtSeconds * 1000 - nowMs).toBeGreaterThanOrEqual(30 * 60 * 1000);
      expect(eligible.expiresAtSeconds * 1000 + PAYMENT_RECONCILIATION_GRACE_S * 1000)
        .toBeLessThanOrEqual(base.reservationExpiresAtMs);
      expect(eligible.payableSatang).toBe(51_400);
      expect(eligible.currency).toBe("thb");
    }
  });
  it("blocks a hold that leaves no reconciliation time", () => {
    expect(planSandboxHostedSession({ ...base, reservationExpiresAtMs: nowMs + 31 * 60 * 1000 }).state)
      .toBe("blocked");
  });
  it("rejects zero, fractional satang, non-whole-baht, invalid and overflow amounts", () => {
    for (const payableSatang of [0, -100, 100.1, 51450, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
      expect(planSandboxHostedSession({ ...base, payableSatang })).toEqual({ state: "blocked", reason: "invalid_amount" });
    }
  });
  it("rejects a non-THB or terminal order and never enables live mode", () => {
    expect(planSandboxHostedSession({ ...base, currency: "USD" }).state).toBe("blocked");
    expect(planSandboxHostedSession({ ...base, status: "cancelled" }).state).toBe("blocked");
    expect(planSandboxHostedSession({ ...base, paymentMode: "live" }).state).toBe("blocked");
    expect(planSandboxHostedSession({ ...base, paymentMode: "disabled" }).state).toBe("blocked");
  });
  it("rejects an invalid or expired reservation clock", () => {
    expect(planSandboxHostedSession({ ...base, nowMs: NaN }).state).toBe("blocked");
    expect(planSandboxHostedSession({ ...base, reservationExpiresAtMs: nowMs }).state).toBe("blocked");
  });
});
