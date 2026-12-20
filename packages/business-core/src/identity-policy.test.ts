import { describe, expect, it } from "vitest";
import {
  assertValidConsent,
  CONSENT_TYPES,
  INVITABLE_STORE_ROLES,
  isConsentType,
  isInvitableStoreRole,
  isValidConsentVersion,
} from "./identity-policy.js";

describe("identity policy", () => {
  it("accepts only whitelisted consent types", () => {
    for (const type of CONSENT_TYPES) expect(isConsentType(type)).toBe(true);
    expect(isConsentType("marketing_v2")).toBe(false);
    expect(isConsentType("")).toBe(false);
    expect(isConsentType(undefined)).toBe(false);
  });

  it("validates consent versions", () => {
    expect(isValidConsentVersion("2026-01")).toBe(true);
    expect(isValidConsentVersion("v1.2_beta")).toBe(true);
    expect(isValidConsentVersion("with space")).toBe(false);
    expect(isValidConsentVersion("x".repeat(33))).toBe(false);
  });

  it("assertValidConsent throws VALIDATION_FAILED for bad input", () => {
    expect(assertValidConsent("privacy", "2026-01")).toEqual({ type: "privacy", version: "2026-01" });
    expect(() => assertValidConsent("other", "2026-01")).toThrow(/unsupported consent type/);
    expect(() => assertValidConsent("terms", "bad version")).toThrow(/invalid consent version/);
  });

  it("only allows inviting staff roles, never seller_owner", () => {
    for (const role of INVITABLE_STORE_ROLES) expect(isInvitableStoreRole(role)).toBe(true);
    expect(isInvitableStoreRole("seller_owner")).toBe(false);
    expect(isInvitableStoreRole("admin_security")).toBe(false);
  });
});
