/** นโยบาย refresh token rotation และการตรวจจับ reuse — pure logic ทดสอบได้ */
export type SessionStatus = "active" | "rotated" | "revoked";

export interface SessionRecord {
  id: string;
  familyId: string;
  status: SessionStatus;
  expiresAt: Date;
  userId: string;
  /** token family นี้ผ่าน MFA challenge แล้วหรือไม่ (คงค่าตอน refresh) */
  mfaVerified?: boolean;
}

export type RefreshDecision =
  | { action: "rotate" }
  | { action: "reuse_detected"; revokeFamilyId: string }
  | { action: "invalid" };

export function decideRefresh(record: SessionRecord | null, now: Date): RefreshDecision {
  if (!record) return { action: "invalid" };
  if (record.status === "rotated" || record.status === "revoked") {
    return { action: "reuse_detected", revokeFamilyId: record.familyId };
  }
  if (record.expiresAt.getTime() <= now.getTime()) return { action: "invalid" };
  return { action: "rotate" };
}

export const MIN_PASSWORD_LENGTH = 10;
export const MAX_PASSWORD_LENGTH = 128;

export interface FieldError {
  field: string;
  message: string;
}

export function normalizeEmail(input: string): string {
  return input.trim().toLowerCase();
}

export function validateEmail(input: unknown): FieldError | null {
  if (typeof input !== "string" || input.length > 320) return { field: "email", message: "invalid email" };
  const email = normalizeEmail(input);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { field: "email", message: "invalid email" };
  return null;
}

export function validatePassword(input: unknown): FieldError | null {
  if (typeof input !== "string") return { field: "password", message: "password is required" };
  if (input.length < MIN_PASSWORD_LENGTH) return { field: "password", message: "password too short" };
  if (input.length > MAX_PASSWORD_LENGTH) return { field: "password", message: "password too long" };
  return null;
}

export function validateConsent(input: unknown): FieldError | null {
  if (!input || typeof input !== "object") return { field: "consents", message: "consents are required" };
  const c = input as { termsVersion?: unknown; privacyVersion?: unknown };
  const ok = (v: unknown) => typeof v === "string" && /^[0-9A-Za-z._-]{1,32}$/.test(v);
  if (!ok(c.termsVersion) || !ok(c.privacyVersion)) {
    return { field: "consents", message: "termsVersion and privacyVersion are required" };
  }
  return null;
}
