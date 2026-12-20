import { VelnoxError } from "./errors.js";
import { assertSatang, type Satang } from "./money.js";

export type AccountType = "asset" | "liability" | "revenue" | "expense" | "equity";
export type Direction = "debit" | "credit";

export interface JournalLine {
  accountId: string;
  direction: Direction;
  amountSatang: Satang;
  currency: string;
}

export interface JournalDraft {
  currency: string;
  lines: ReadonlyArray<JournalLine>;
  referenceType: string;
  referenceId: string;
}

export function currencyNormalBalance(type: AccountType): Direction {
  // asset/expense: debit เพิ่ม, liability/revenue/equity: credit เพิ่ม
  return type === "asset" || type === "expense" ? "debit" : "credit";
}

/** ตรวจ invariant: debit = credit ต่อสกุลเงิน, จำนวนเงินมากกว่า 0, อย่างน้อย 2 บรรทัด */
export function assertBalancedJournal(lines: ReadonlyArray<JournalLine>): void {
  if (lines.length < 2) {
    throw new VelnoxError("UNBALANCED_JOURNAL", "journal must contain at least two lines");
  }
  const totals = new Map<string, { debit: bigint; credit: bigint }>();
  for (const line of lines) {
    if (!line.accountId) throw new VelnoxError("VALIDATION_FAILED", "accountId is required");
    if (line.direction !== "debit" && line.direction !== "credit") {
      throw new VelnoxError("VALIDATION_FAILED", "direction must be debit or credit");
    }
    if (!Number.isSafeInteger(line.amountSatang) || line.amountSatang <= 0) {
      throw new VelnoxError("VALIDATION_FAILED", "journal line amount must be a positive integer satang amount");
    }
    if (!/^[A-Z]{3}$/.test(line.currency)) {
      throw new VelnoxError("VALIDATION_FAILED", "currency must be a 3-letter ISO code");
    }
    const bucket = totals.get(line.currency) ?? { debit: 0n, credit: 0n };
    if (line.direction === "debit") bucket.debit += BigInt(line.amountSatang);
    else bucket.credit += BigInt(line.amountSatang);
    totals.set(line.currency, bucket);
  }
  for (const [currency, bucket] of totals) {
    if (bucket.debit !== bucket.credit) {
      throw new VelnoxError(
        "UNBALANCED_JOURNAL",
        `journal unbalanced for ${currency}: debit=${bucket.debit} credit=${bucket.credit}`,
      );
    }
  }
}

export interface OrderSettlementInput {
  currency: string;
  totalSatang: Satang;
  platformRevenueSatang: Satang;
  creatorPayableSatang: Satang;
  sellerPayableSatang: Satang;
  /** account ids ที่ตั้งไว้ล่วงหน้าใน chart of accounts */
  accounts: {
    pspClearing: string;
    platformRevenue: string;
    creatorPayable: string;
    sellerPayable: string;
  };
}

/**
 * สร้าง journal เมื่อชำระเงินสำเร็จ:
 * debit PSP clearing (asset) = total
 * credit platform revenue + creator payable + seller payable
 */
export function buildOrderSettlementJournal(input: OrderSettlementInput): JournalLine[] {
  assertSatang(input.totalSatang);
  assertSatang(input.platformRevenueSatang);
  assertSatang(input.creatorPayableSatang);
  assertSatang(input.sellerPayableSatang);
  const shares = input.platformRevenueSatang + input.creatorPayableSatang + input.sellerPayableSatang;
  if (shares !== input.totalSatang) {
    throw new VelnoxError("UNBALANCED_JOURNAL", `split total ${shares} does not equal order total ${input.totalSatang}`);
  }
  const c = input.currency;
  const lines: JournalLine[] = [
    { accountId: input.accounts.pspClearing, direction: "debit", amountSatang: input.totalSatang, currency: c },
  ];
  const credits: Array<[string, Satang]> = [
    [input.accounts.platformRevenue, input.platformRevenueSatang],
    [input.accounts.creatorPayable, input.creatorPayableSatang],
    [input.accounts.sellerPayable, input.sellerPayableSatang],
  ];
  for (const [accountId, amount] of credits) {
    if (amount > 0) lines.push({ accountId, direction: "credit", amountSatang: amount, currency: c });
  }
  assertBalancedJournal(lines);
  return lines;
}

/** ห้ามแก้ journal เดิม: การแก้ไขทำโดยสร้าง journal กลับรายการ (reversal) เท่านั้น */
export function reverseJournalLines(original: ReadonlyArray<JournalLine>): JournalLine[] {
  const reversed = original.map((line) => ({
    accountId: line.accountId,
    direction: (line.direction === "debit" ? "credit" : "debit") as Direction,
    amountSatang: line.amountSatang,
    currency: line.currency,
  }));
  assertBalancedJournal(reversed);
  return reversed;
}
