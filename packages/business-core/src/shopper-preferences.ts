export type InterestEventType = "product_viewed" | "cart_added" | "order_paid";
export interface InterestEvent {
  readonly id: string;
  readonly categoryId: string;
  readonly kind: InterestEventType;
  readonly source: "client" | "server";
  readonly recordedAtMs: number;
}
export interface PersonalizationPreference {
  readonly enabled: boolean;
  /** Server-managed epoch. Rotate upon opt-out, reset, or re-enable. */
  readonly sinceMs: number;
}
const DAY = 86_400_000;
const SCORES: Record<InterestEventType, number> = { product_viewed: 1, cart_added: 3, order_paid: 7 };
const CATEGORY_ID = /^[a-zA-Z0-9_:-]{1,80}$/;
export const INTEREST_MAX_AGE_MS = 30 * DAY;

/** Per-user input already restricted by server session. No cookies, free text,
 * device identifiers, location, sensitive traits or financial details are scored here.
 * A caller must separately enforce collection consent, epoch changes and retention.
 */
export function rankShopperInterests(
  preference: PersonalizationPreference,
  events: readonly InterestEvent[],
  nowMs: number,
): ReadonlyArray<{ categoryId: string; score: number }> {
  if (!preference.enabled || !Number.isSafeInteger(nowMs) || !Number.isSafeInteger(preference.sinceMs) || preference.sinceMs > nowMs) return [];
  const earliest = Math.max(preference.sinceMs, nowMs - INTEREST_MAX_AGE_MS);
  const usedIds = new Set<string>();
  const capped = new Map<string, number>();
  const totals = new Map<string, number>();
  const ordered = events.filter(e => Number.isSafeInteger(e.recordedAtMs) && e.recordedAtMs >= earliest && e.recordedAtMs <= nowMs)
    .sort((a, b) => b.recordedAtMs - a.recordedAtMs).slice(0, 1000);
  for (const e of ordered) {
    if (!CATEGORY_ID.test(e.categoryId) || !e.id || usedIds.has(e.id) ||
        !Object.hasOwn(SCORES, e.kind) || (e.kind === "order_paid" && e.source !== "server")) continue;
    usedIds.add(e.id);
    const day = Math.floor(e.recordedAtMs / DAY);
    const key = JSON.stringify([e.categoryId, e.kind, day]);
    const prior = capped.get(key) ?? 0;
    if (prior >= (e.kind === "product_viewed" ? 3 : 2)) continue;
    capped.set(key, prior + 1);
    const age = nowMs - e.recordedAtMs;
    const weight = age < 7 * DAY ? 2 : 1;
    totals.set(e.categoryId, (totals.get(e.categoryId) ?? 0) + SCORES[e.kind] * weight);
  }
  return [...totals].map(([categoryId, score]) => ({ categoryId, score })).sort((a, b) =>
    b.score - a.score || (a.categoryId < b.categoryId ? -1 : a.categoryId > b.categoryId ? 1 : 0),
  );
}
