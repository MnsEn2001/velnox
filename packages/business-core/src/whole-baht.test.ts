import { describe, expect, it } from "vitest";
import { finalizeWholeBaht } from "./money.js";

const quote = { merchandiseSatang: 45940, shippingSatang: 3899, taxSatang: 0, feeSatang: 0, discountSatang: 1 };
describe("confirmed checkout amount in whole baht", () => {
  it("rounds down once after all items, fees and discounts; never increases payment", () => {
    const result = finalizeWholeBaht(quote);
    expect(result).toEqual({beforeRoundingSatang: 49838, platformRoundingDiscountSatang: 38, payableSatang: 49800, payableBaht: 498});
    const order = { payableSatang: result.payableSatang };
    expect(order.payableSatang).toBe(result.payableBaht * 100);
    expect(result.beforeRoundingSatang - result.platformRoundingDiscountSatang).toBe(order.payableSatang);
  });
  it("does not adjust whole baht, and handles zero payable", () => {
    expect(finalizeWholeBaht({...quote, merchandiseSatang: 10000, shippingSatang: 2000, discountSatang: 0}).platformRoundingDiscountSatang).toBe(0);
    expect(finalizeWholeBaht({...quote, discountSatang: 49839}).payableBaht).toBe(0);
  });
  it("does not round per line and rejects fractional, negative, excessive/unsafe inputs", () => {
    const a = {merchandiseSatang:50,shippingSatang:50,taxSatang:0,feeSatang:0,discountSatang:0};
    expect(finalizeWholeBaht(a).payableBaht).toBe(1);
    for (const input of [{feeSatang:0.5},{taxSatang:-1},{discountSatang:101},{merchandiseSatang:Number.MAX_SAFE_INTEGER}]) {
      expect(() => finalizeWholeBaht({...a,...input})).toThrow();
    }
  });
});
