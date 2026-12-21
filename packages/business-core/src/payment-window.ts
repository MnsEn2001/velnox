// Local admission policy only. No external API call, charge, settlement or state mutation.
// Stripe-hosted Checkout expires_at: at least 30 minutes from creation, at most 24 hours.
const HOSTED_MIN_S = 30 * 60;
const HOSTED_MAX_S = 24 * 60 * 60;
const CREATION_MARGIN_S = 30;
export const PAYMENT_RECONCILIATION_GRACE_S = 120;

// Deliberate test-stage bounds, not a claim about every Stripe account's limits.
export function validSandboxStripeAmount(satang:number):boolean {
  return Number.isSafeInteger(satang) && satang>=1000 && satang<=99_999_999 && satang%100===0;
}

export type HostedWindow =
  | { state: "blocked"; reason: "sandbox_disabled" | "order_not_unpaid" | "invalid_amount" | "invalid_clock" | "reservation_too_short" }
  | { state: "eligible"; expiresAtSeconds: number; payableSatang: number; currency: "thb" };

/**
 * Use only with a committed, owner-verified order and immutable payable snapshot.
 * An eligible window is not permission to start Stripe: use a separate, verified
 * sandbox adapter and reconcile provider state before stock release.
 */
export function planSandboxHostedSession(input: {
  paymentMode: "disabled" | "sandbox" | "live";
  status: string;
  currency: string;
  payableSatang: number;
  nowMs: number;
  reservationExpiresAtMs: number;
}): HostedWindow {
  if (input.paymentMode !== "sandbox") return { state: "blocked", reason: "sandbox_disabled" };
  if (input.status !== "unpaid_staging") return { state: "blocked", reason: "order_not_unpaid" };
  if (input.currency !== "THB" || !Number.isSafeInteger(input.payableSatang) ||
      input.payableSatang <= 0 || input.payableSatang % 100 !== 0) {
    return { state: "blocked", reason: "invalid_amount" };
  }
  if (!Number.isSafeInteger(input.nowMs) || !Number.isSafeInteger(input.reservationExpiresAtMs) ||
      input.nowMs <= 0 || input.reservationExpiresAtMs <= input.nowMs) {
    return { state: "blocked", reason: "invalid_clock" };
  }
  const nowS = Math.ceil(input.nowMs / 1000);
  const minimum = nowS + HOSTED_MIN_S + CREATION_MARGIN_S;
  const cap = Math.floor(input.nowMs / 1000) + HOSTED_MAX_S;
  const stockLimit = Math.floor(input.reservationExpiresAtMs / 1000) - PAYMENT_RECONCILIATION_GRACE_S;
  if (Math.min(cap, stockLimit) < minimum) return { state: "blocked", reason: "reservation_too_short" };
  // Prefer the shortest valid session; keep reconciliation time before releasing stock.
  return { state: "eligible", expiresAtSeconds: minimum, payableSatang: input.payableSatang, currency: "thb" };
}
