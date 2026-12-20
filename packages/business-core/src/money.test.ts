import { describe, expect, it } from "vitest";
import { allocate, applyBps, computeSplit, formatTHB, sumSatang } from "./money.js";

describe("money satang", () => {
  it("rejects non-integer and negative amounts", () => {
    expect(() => applyBps(-1, 100)).toThrow();
    expect(() => applyBps(10.5, 100)).toThrow();
    expect(() => applyBps(1000, 10001)).toThrow();
  });

  it("rounds bps half-up deterministically", () => {
    expect(applyBps(100000, 500)).toBe(5000);
    expect(applyBps(1, 5000)).toBe(1); // 0.5 -> 1
    expect(applyBps(1, 4999)).toBe(0);
  });

  it("allocates with largest remainder and keeps exact total", () => {
    const parts = allocate(100, [1, 1, 1]);
    expect(parts).toEqual([34, 33, 33]);
    expect(sumSatang(parts)).toBe(100);
    expect(allocate(0, [5, 0])).toEqual([0, 0]);
    expect(() => allocate(10, [0, 0])).toThrow();
    expect(() => allocate(10, [])).toThrow();
  });

  it("computes the documented example split", () => {
    const split = computeSplit(100000, { platformBps: 500, creatorBps: 1000 });
    expect(split).toEqual({ platformSatang: 5000, creatorSatang: 10000, sellerSatang: 85000 });
    expect(split.platformSatang + split.creatorSatang + split.sellerSatang).toBe(100000);
    expect(() => computeSplit(1000, { platformBps: 6000, creatorBps: 5000 })).toThrow();
  });

  it("formats THB from satang", () => {
    expect(formatTHB(123456)).toBe("฿1,234.56");
    expect(formatTHB(-5)).toBe("-฿0.05");
    expect(formatTHB(0)).toBe("฿0.00");
  });
});
