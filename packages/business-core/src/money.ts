import { VelnoxError } from "./errors.js";

/** จำนวนเงินในหน่วย satang (integer เท่านั้น) 1 THB = 100 satang */
export type Satang = number;

export function assertSatang(value: number, { allowNegative = false } = {}): Satang {
  if (!Number.isSafeInteger(value)) {
    throw new VelnoxError("VALIDATION_FAILED", `satang must be a safe integer: ${value}`);
  }
  if (!allowNegative && value < 0) {
    throw new VelnoxError("VALIDATION_FAILED", `satang must not be negative: ${value}`);
  }
  return value;
}

export function assertBps(bps: number): number {
  if (!Number.isSafeInteger(bps) || bps < 0 || bps > 10_000) {
    throw new VelnoxError("VALIDATION_FAILED", `bps must be an integer in 0..10000: ${bps}`);
  }
  return bps;
}

export function sumSatang(values: ReadonlyArray<Satang>): Satang {
  let total = 0;
  for (const v of values) total += assertSatang(v);
  return assertSatang(total);
}

/** คำนวณสัดส่วน bps แบบ deterministic (half-up) ด้วย BigInt เพื่อเลี่ยง floating point */
export function applyBps(amount: Satang, bps: number): Satang {
  assertSatang(amount);
  assertBps(bps);
  const result = (BigInt(amount) * BigInt(bps) + 5000n) / 10000n;
  return assertSatang(Number(result));
}

/**
 * กระจายเงินตามน้ำหนักด้วยวิธี largest remainder ให้ผลรวมเท่ากับ amount เสมอ
 * ใช้สำหรับ allocation ส่วนลด/ค่าจัดส่งลงรายการสินค้า
 */
export function allocate(amount: Satang, weights: ReadonlyArray<number>): Satang[] {
  assertSatang(amount);
  if (weights.length === 0) {
    if (amount !== 0) throw new VelnoxError("VALIDATION_FAILED", "cannot allocate non-zero amount to empty weights");
    return [];
  }
  const cleanWeights = weights.map((w) => {
    if (!Number.isSafeInteger(w) || w < 0) {
      throw new VelnoxError("VALIDATION_FAILED", `weight must be a non-negative integer: ${w}`);
    }
    return w;
  });
  const totalWeight = cleanWeights.reduce((a, b) => a + b, 0);
  if (totalWeight === 0) {
    throw new VelnoxError("VALIDATION_FAILED", "total weight must be positive");
  }

  const shares: bigint[] = [];
  const remainders: Array<{ index: number; remainder: bigint }> = [];
  let allocated = 0n;
  const total = BigInt(amount);
  const weightTotal = BigInt(totalWeight);

  cleanWeights.forEach((w, index) => {
    const numerator = total * BigInt(w);
    const share = numerator / weightTotal;
    shares.push(share);
    allocated += share;
    remainders.push({ index, remainder: numerator % weightTotal });
  });

  let leftover = total - allocated;
  remainders.sort((a, b) => (a.remainder === b.remainder ? a.index - b.index : a.remainder > b.remainder ? -1 : 1));
  for (const { index } of remainders) {
    if (leftover <= 0n) break;
    shares[index] = (shares[index] ?? 0n) + 1n;
    leftover -= 1n;
  }

  return shares.map((s) => assertSatang(Number(s)));
}

export interface SplitRates {
  /** ค่าคอมมิชชันแพลตฟอร์ม (basis points ของยอดรวม) */
  platformBps: number;
  /** ส่วนแบ่งครีเอเตอร์ (basis points ของยอดรวม) */
  creatorBps: number;
}

export interface SplitResult {
  platformSatang: Satang;
  creatorSatang: Satang;
  sellerSatang: Satang;
}

/**
 * แบ่งยอดชำระ: แพลตฟอร์ม + ครีเอเตอร์ คำนวณจาก bps แล้วส่วนที่เหลือเป็นของผู้ขาย
 * รับประกันผลรวมเท่ากับ totalSatang และไม่มีใครติดลบ
 */
export function computeSplit(totalSatang: Satang, rates: SplitRates): SplitResult {
  assertSatang(totalSatang);
  assertBps(rates.platformBps);
  assertBps(rates.creatorBps);
  if (rates.platformBps + rates.creatorBps > 10_000) {
    throw new VelnoxError("VALIDATION_FAILED", "platformBps + creatorBps must not exceed 10000");
  }
  const platformSatang = applyBps(totalSatang, rates.platformBps);
  const creatorSatang = applyBps(totalSatang, rates.creatorBps);
  const sellerSatang = totalSatang - platformSatang - creatorSatang;
  if (sellerSatang < 0) {
    throw new VelnoxError("INVARIANT_VIOLATION", "split produced negative seller share");
  }
  return { platformSatang, creatorSatang, sellerSatang };
}

/** จัดรูปแบบเงิน THB จาก satang สำหรับแสดงผล (ไม่ใช้สำหรับคำนวณ) */
export function formatTHB(satang: Satang): string {
  assertSatang(satang, { allowNegative: true });
  const negative = satang < 0;
  const abs = Math.abs(satang);
  const whole = Math.floor(abs / 100);
  const fraction = abs % 100;
  const grouped = String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${negative ? "-" : ""}฿${grouped}.${String(fraction).padStart(2, "0")}`;
}

/** Single final rounding rule for a confirmed THB quote; all inputs and the
 * adjustment remain exact integer satang internally. A settlement ledger must
 * account for the adjustment as a platform-funded discount, not reduce carrier pay.
 */
export function finalizeWholeBaht(input: {
  merchandiseSatang: Satang;
  shippingSatang: Satang;
  taxSatang: Satang;
  feeSatang: Satang;
  discountSatang: Satang;
}): Readonly<{ beforeRoundingSatang: Satang; platformRoundingDiscountSatang: Satang; payableSatang: Satang; payableBaht: number }> {
  const subtotal = sumSatang([input.merchandiseSatang, input.shippingSatang, input.taxSatang, input.feeSatang]);
  const afterDiscount = assertSatang(subtotal - assertSatang(input.discountSatang));
  const platformRoundingDiscountSatang = afterDiscount % 100;
  const payableSatang = afterDiscount - platformRoundingDiscountSatang;
  return Object.freeze({
    beforeRoundingSatang: afterDiscount,
    platformRoundingDiscountSatang,
    payableSatang,
    payableBaht: payableSatang / 100,
  });
}
