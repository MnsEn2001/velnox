import type { FieldError } from "./session-policy.js";

/** อายุโทเคน/รหัสยืนยันตัวตน — ค่าเหล่านี้เป็นนโยบาย ไม่ใช่ config ของ environment */
export const EMAIL_VERIFICATION_TTL_MINUTES = 30;
export const PHONE_CODE_TTL_MINUTES = 10;
export const PASSWORD_RESET_TTL_MINUTES = 30;
export const MFA_CHALLENGE_TTL_SECONDS = 300;
export const INVITATION_TTL_DAYS = 7;
export const MAX_VERIFICATION_ATTEMPTS = 5;

export type OneTimeTokenState = "valid" | "not_found" | "consumed" | "invalidated" | "expired" | "too_many_attempts";

export interface OneTimeTokenRecord {
  expiresAt: Date;
  consumedAt: Date | null;
  invalidatedAt: Date | null;
  attempts: number;
}

/** ตัดสินสถานะโทเคน/รหัสใช้ครั้งเดียวจาก DB record — pure logic ทดสอบได้ */
export function decideOneTimeToken(
  record: OneTimeTokenRecord | null,
  now: Date,
  maxAttempts: number = MAX_VERIFICATION_ATTEMPTS,
): OneTimeTokenState {
  if (!record) return "not_found";
  if (record.consumedAt) return "consumed";
  if (record.invalidatedAt) return "invalidated";
  if (!Number.isFinite(record.attempts) || record.attempts >= maxAttempts) return "too_many_attempts";
  if (record.expiresAt.getTime() <= now.getTime()) return "expired";
  return "valid";
}

export function normalizePhone(input: string): string {
  return input.replace(/[\s\-()]/g, "");
}

/** รองรับเฉพาะ E.164 (เช่น +66xxxxxxxxx) — เก็บเป็นตัวเลขล้วนพร้อมเครื่องหมายบวก */
export function validatePhone(input: unknown): FieldError | null {
  if (typeof input !== "string") return { field: "phone", message: "phone is required" };
  const phone = normalizePhone(input);
  if (!/^\+[1-9]\d{7,14}$/.test(phone)) return { field: "phone", message: "phone must be in E.164 format" };
  return null;
}

export interface InvitationRecord {
  expiresAt: Date;
  acceptedAt: Date | null;
  invalidatedAt: Date | null;
}

export type InvitationDecision = "valid" | "not_found" | "accepted" | "invalidated" | "expired";

export function decideInvitation(record: InvitationRecord | null, now: Date): InvitationDecision {
  if (!record) return "not_found";
  if (record.acceptedAt) return "accepted";
  if (record.invalidatedAt) return "invalidated";
  if (record.expiresAt.getTime() <= now.getTime()) return "expired";
  return "valid";
}

/** สร้างรายการ recovery code แบบอ่านง่าย แต่สุ่มจาก CSPRNG — คืนเป็น plaintext ให้แสดงครั้งเดียว */
export function formatRecoveryCode(randomBytes: Buffer): string {
  const raw = randomBytes.toString("hex").toLowerCase();
  const groups = raw.match(/.{1,4}/g) ?? [];
  return groups.slice(0, 3).join("-");
}

export function normalizeRecoveryCode(input: string): string {
  return input.trim().toLowerCase().replace(/[\s-]/g, "");
}
