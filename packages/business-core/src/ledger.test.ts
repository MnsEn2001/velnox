import { describe, expect, it } from "vitest";
import { assertBalancedJournal, buildOrderSettlementJournal, reverseJournalLines } from "./ledger.js";

const accounts = {
  pspClearing: "acc-psp-clearing",
  platformRevenue: "acc-platform-revenue",
  creatorPayable: "acc-creator-payable",
  sellerPayable: "acc-seller-payable",
};

describe("double-entry ledger", () => {
  it("builds a balanced settlement journal for 100000 satang", () => {
    const lines = buildOrderSettlementJournal({
      currency: "THB",
      totalSatang: 100000,
      platformRevenueSatang: 5000,
      creatorPayableSatang: 10000,
      sellerPayableSatang: 85000,
      accounts,
    });
    expect(lines).toHaveLength(4);
    expect(lines[0]).toMatchObject({ direction: "debit", amountSatang: 100000 });
    expect(() => assertBalancedJournal(lines)).not.toThrow();
  });

  it("rejects unbalanced or non-positive journals", () => {
    expect(() =>
      assertBalancedJournal([
        { accountId: "a", direction: "debit", amountSatang: 100, currency: "THB" },
        { accountId: "b", direction: "credit", amountSatang: 99, currency: "THB" },
      ]),
    ).toThrow();
    expect(() =>
      assertBalancedJournal([{ accountId: "a", direction: "debit", amountSatang: 100, currency: "THB" }]),
    ).toThrow();
    expect(() =>
      assertBalancedJournal([
        { accountId: "a", direction: "debit", amountSatang: 0, currency: "THB" },
        { accountId: "b", direction: "credit", amountSatang: 0, currency: "THB" },
      ]),
    ).toThrow();
  });

  it("rejects settlement whose shares do not equal total", () => {
    expect(() =>
      buildOrderSettlementJournal({
        currency: "THB",
        totalSatang: 100000,
        platformRevenueSatang: 5000,
        creatorPayableSatang: 10000,
        sellerPayableSatang: 80000,
        accounts,
      }),
    ).toThrow();
  });

  it("reverses with a new balanced journal instead of editing history", () => {
    const lines = buildOrderSettlementJournal({
      currency: "THB",
      totalSatang: 500,
      platformRevenueSatang: 25,
      creatorPayableSatang: 50,
      sellerPayableSatang: 425,
      accounts,
    });
    const reversed = reverseJournalLines(lines);
    expect(reversed[0]).toMatchObject({ direction: "credit", amountSatang: 500 });
    expect(() => assertBalancedJournal(reversed)).not.toThrow();
  });
});
