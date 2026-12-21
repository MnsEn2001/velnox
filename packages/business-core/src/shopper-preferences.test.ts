import { expect, it } from "vitest";
import { rankShopperInterests, INTEREST_MAX_AGE_MS, type InterestEvent } from "./shopper-preferences.js";
const now = INTEREST_MAX_AGE_MS * 2;
const allow = { enabled: true, sinceMs: 0 };
const view = { id: "1", categoryId: "outdoor", kind: "product_viewed", source: "client", recordedAtMs: now - 50 } as const;
const paid = { ...view, id: "2", categoryId: "kitchen", kind: "order_paid", source: "server" } as const;
it("prioritizes a confirmed paid order and ignores duplicates and claimed client payments", () => {
  const forged: InterestEvent = { ...paid, source: "client", id: "3", categoryId: "outdoor" };
  expect(rankShopperInterests(allow, [view, view, paid, forged], now)).toEqual([
    { categoryId: "kitchen", score: 14 }, { categoryId: "outdoor", score: 2 },
  ]);
});
it("ignores all events on opt-out or when older than reset time", () => {
  expect(rankShopperInterests({ enabled: false, sinceMs: 0 }, [paid], now)).toEqual([]);
  expect(rankShopperInterests({ enabled: true, sinceMs: now }, [paid], now)).toEqual([]);
});
it("discards stale and future events and caps repeated views", () => {
  const repeated = Array.from({ length: 50 }, (_, i) => ({ ...view, id: "view-" + i }));
  expect(rankShopperInterests(allow, [...repeated, { ...paid, recordedAtMs: now + 1 },
    { ...paid, recordedAtMs: now - INTEREST_MAX_AGE_MS - 1 }], now)).toEqual([{ categoryId: "outdoor", score: 6 }]);
});
