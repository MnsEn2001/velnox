import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/** TOTP (RFC 6238, SHA-1, 30 วินาที, 6 หลัก) แบบ minimal — ใช้ node:crypto เท่านั้น */
const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const DECODE_LOOKUP: Record<string, number> = Object.fromEntries([...BASE32_ALPHABET].map((c, i) => [c, i]));

export const TOTP_STEP_SECONDS = 30;
export const TOTP_DIGITS = 6;
export const TOTP_WINDOW = 1;

export function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = "";
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  return output;
}

export function base32Decode(input: string): Buffer {
  const clean = input.toUpperCase().replace(/=+$/, "").replace(/\s+/g, "");
  if (clean.length === 0) throw new Error("invalid base32 secret");
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const ch of clean) {
    const idx = DECODE_LOOKUP[ch];
    if (idx === undefined) throw new Error("invalid base32 secret");
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

/** secret 20 ไบต์ (160 บิต) ตามคำแนะนำ RFC 4226 */
export function generateTotpSecret(): string {
  return base32Encode(randomBytes(20));
}

export function hotpCode(secretBase32: string, counter: number, digits: number = TOTP_DIGITS): string {
  if (!Number.isSafeInteger(counter) || counter < 0) throw new Error("counter must be a non-negative integer");
  if (!Number.isInteger(digits) || digits < 6 || digits > 10) throw new Error("digits must be 6-10");
  const key = base32Decode(secretBase32);
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac("sha1", key).update(message).digest();
  const offset = (digest[digest.length - 1] ?? 0) & 0x0f;
  const binary =
    ((digest[offset] ?? 0) & 0x7f) * 0x1000000 +
    ((digest[offset + 1] ?? 0) << 16) +
    ((digest[offset + 2] ?? 0) << 8) +
    (digest[offset + 3] ?? 0);
  return String(binary % 10 ** digits).padStart(digits, "0");
}

export function totpStep(nowMs: number, stepSeconds: number = TOTP_STEP_SECONDS): number {
  return Math.floor(nowMs / 1000 / stepSeconds);
}

export type TotpVerifyResult =
  | { valid: true; step: number }
  | { valid: false; reason: "format" | "mismatch" | "replay" };

export function verifyTotp(input: {
  secret: string;
  code: string;
  nowMs: number;
  lastUsedStep?: number | null;
  window?: number;
  stepSeconds?: number;
}): TotpVerifyResult {
  const window = input.window ?? TOTP_WINDOW;
  const stepSeconds = input.stepSeconds ?? TOTP_STEP_SECONDS;
  const code = input.code.trim();
  if (!/^\d{6}$/.test(code)) return { valid: false, reason: "format" };

  const expected = Buffer.from(code, "utf8");
  const current = totpStep(input.nowMs, stepSeconds);
  let matchedStep: number | null = null;
  for (let delta = -window; delta <= window; delta++) {
    const step = current + delta;
    if (step < 0) continue;
    const candidate = Buffer.from(hotpCode(input.secret, step, TOTP_DIGITS), "utf8");
    if (candidate.length === expected.length && timingSafeEqual(candidate, expected)) {
      matchedStep = step;
      break;
    }
  }
  if (matchedStep === null) return { valid: false, reason: "mismatch" };
  // กัน replay ภายในหน้าต่างเวลาเดียวกันหรือย้อนหลัง
  if (typeof input.lastUsedStep === "number" && matchedStep <= input.lastUsedStep) {
    return { valid: false, reason: "replay" };
  }
  return { valid: true, step: matchedStep };
}

export function buildOtpAuthUri(input: { issuer: string; accountName: string; secret: string }): string {
  const label = `${encodeURIComponent(input.issuer)}:${encodeURIComponent(input.accountName)}`;
  const params = new URLSearchParams({
    secret: input.secret,
    issuer: input.issuer,
    algorithm: "SHA1",
    digits: String(TOTP_DIGITS),
    period: String(TOTP_STEP_SECONDS),
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}
