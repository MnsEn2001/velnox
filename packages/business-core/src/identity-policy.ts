import { VelnoxError } from "./errors.js";

/** ประเภท consent ที่อนุญาต (PDPA) — ห้ามรับค่าอื่นจาก client */
export const CONSENT_TYPES = ["terms", "privacy", "marketing"] as const;
export type ConsentType = (typeof CONSENT_TYPES)[number];

export function isConsentType(value: unknown): value is ConsentType {
  return typeof value === "string" && (CONSENT_TYPES as ReadonlyArray<string>).includes(value);
}

/** role ที่เชิญเข้าเป็นพนักงานร้านได้ (seller_owner ต้องโอนผ่าน admin เท่านั้น) */
export const INVITABLE_STORE_ROLES = ["seller_catalog_staff", "seller_fulfillment_staff"] as const;
export type InvitableStoreRole = (typeof INVITABLE_STORE_ROLES)[number];

export function isInvitableStoreRole(value: unknown): value is InvitableStoreRole {
  return typeof value === "string" && (INVITABLE_STORE_ROLES as ReadonlyArray<string>).includes(value);
}

/** version ของข้อความ legal/consent: สั้น ปลอดภัย ไม่มีช่องว่าง */
export function isValidConsentVersion(value: unknown): value is string {
  return typeof value === "string" && /^[0-9A-Za-z._-]{1,32}$/.test(value);
}

/** ตรวจ version ก่อนเขียน consent — error เป็น VALIDATION_FAILED */
export function assertValidConsent(consentType: unknown, version: unknown): { type: ConsentType; version: string } {
  if (!isConsentType(consentType)) {
    throw new VelnoxError("VALIDATION_FAILED", "unsupported consent type", [
      { field: "consentType", message: "must be one of terms, privacy, marketing" },
    ]);
  }
  if (!isValidConsentVersion(version)) {
    throw new VelnoxError("VALIDATION_FAILED", "invalid consent version", [
      { field: "version", message: "version must be 1-32 alphanumeric characters" },
    ]);
  }
  return { type: consentType, version };
}
