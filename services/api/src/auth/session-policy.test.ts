import { describe, expect, it } from "vitest";
import {
  decideRefresh,
  normalizeEmail,
  validateConsent,
  validateEmail,
  validatePassword,
  type SessionRecord,
} from "./session-policy.js";

const NOW = new Date("2026-03-01T00:00:00.000Z");
const FUTURE = new Date("2026-04-01T00:00:00.000Z");
const PAST = new Date("2026-02-01T00:00:00.000Z");

function session(overrides: Partial<SessionRecord> = {}): SessionRecord {
  return { id: "s1", familyId: "f1", userId: "u1", status: "active", expiresAt: FUTURE, ...overrides };
}

describe("refresh token rotation policy", () => {
  it("rotates an active, unexpired session", () => {
    expect(decideRefresh(session(), NOW)).toEqual({ action: "rotate" });
  });

  it("treats rotated or revoked token as reuse and returns the family to revoke", () => {
    expect(decideRefresh(session({ status: "rotated" }), NOW)).toEqual({ action: "reuse_detected", revokeFamilyId: "f1" });
    expect(decideRefresh(session({ status: "revoked" }), NOW)).toEqual({ action: "reuse_detected", revokeFamilyId: "f1" });
  });

  it("rejects unknown or expired sessions", () => {
    expect(decideRefresh(null, NOW)).toEqual({ action: "invalid" });
    expect(decideRefresh(session({ expiresAt: PAST }), NOW)).toEqual({ action: "invalid" });
  });
});

describe("auth validation", () => {
  it("normalizes and validates email", () => {
    expect(normalizeEmail("  User@Example.COM ")).toBe("user@example.com");
    expect(validateEmail("user@example.com")).toBeNull();
    expect(validateEmail("not-an-email")).not.toBeNull();
    expect(validateEmail(123)).not.toBeNull();
  });

  it("enforces password length bounds", () => {
    expect(validatePassword("short")).not.toBeNull();
    expect(validatePassword("long-enough-1")).toBeNull();
    expect(validatePassword("x".repeat(129))).not.toBeNull();
  });

  it("requires both consent versions", () => {
    expect(validateConsent({ termsVersion: "2026-01", privacyVersion: "2026-01" })).toBeNull();
    expect(validateConsent({ termsVersion: "2026-01" })).not.toBeNull();
    expect(validateConsent(undefined)).not.toBeNull();
  });
});
