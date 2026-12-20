import { describe, expect, it } from "vitest";
import {
  decideInvitation,
  decideOneTimeToken,
  formatRecoveryCode,
  normalizePhone,
  normalizeRecoveryCode,
  validatePhone,
  type OneTimeTokenRecord,
} from "./verification-policy.js";

const NOW = new Date("2026-03-01T00:00:00.000Z");
const FUTURE = new Date("2026-03-01T00:30:00.000Z");
const PAST = new Date("2026-02-28T23:30:00.000Z");

function token(overrides: Partial<OneTimeTokenRecord> = {}): OneTimeTokenRecord {
  return { expiresAt: FUTURE, consumedAt: null, invalidatedAt: null, attempts: 0, ...overrides };
}

describe("one-time token policy", () => {
  it("accepts a fresh unused token", () => {
    expect(decideOneTimeToken(token(), NOW)).toBe("valid");
  });

  it("rejects missing, consumed, invalidated, expired and locked tokens", () => {
    expect(decideOneTimeToken(null, NOW)).toBe("not_found");
    expect(decideOneTimeToken(token({ consumedAt: PAST }), NOW)).toBe("consumed");
    expect(decideOneTimeToken(token({ invalidatedAt: PAST }), NOW)).toBe("invalidated");
    expect(decideOneTimeToken(token({ expiresAt: PAST }), NOW)).toBe("expired");
    expect(decideOneTimeToken(token({ attempts: 5 }), NOW)).toBe("too_many_attempts");
    expect(decideOneTimeToken(token({ attempts: 4 }), NOW)).toBe("valid");
  });

  it("checks expiry before attempts only after terminal states", () => {
    // token ที่หมดอายุและมี attempts ครบ ยังถือว่า too_many_attempts (ไม่ให้เดาต่อ)
    expect(decideOneTimeToken(token({ expiresAt: PAST, attempts: 5 }), NOW)).toBe("too_many_attempts");
  });
});

describe("phone validation", () => {
  it("accepts E.164 and strips formatting characters", () => {
    expect(normalizePhone("+66 81-234-5678")).toBe("+66812345678");
    expect(validatePhone("+66812345678")).toBeNull();
    expect(validatePhone("+66 81 234 5678")).toBeNull();
  });

  it("rejects local numbers, missing plus and non-strings", () => {
    expect(validatePhone("0812345678")).not.toBeNull();
    expect(validatePhone("+0123456789")).not.toBeNull();
    expect(validatePhone("+12")).not.toBeNull();
    expect(validatePhone(undefined)).not.toBeNull();
  });
});

describe("store invitation policy", () => {
  const invite = (overrides: Partial<{ expiresAt: Date; acceptedAt: Date | null; invalidatedAt: Date | null }> = {}) => ({
    expiresAt: FUTURE,
    acceptedAt: null,
    invalidatedAt: null,
    ...overrides,
  });

  it("accepts a pending invitation before expiry", () => {
    expect(decideInvitation(invite(), NOW)).toBe("valid");
  });

  it("rejects unknown, accepted, invalidated and expired invitations", () => {
    expect(decideInvitation(null, NOW)).toBe("not_found");
    expect(decideInvitation(invite({ acceptedAt: PAST }), NOW)).toBe("accepted");
    expect(decideInvitation(invite({ invalidatedAt: PAST }), NOW)).toBe("invalidated");
    expect(decideInvitation(invite({ expiresAt: PAST }), NOW)).toBe("expired");
  });
});

describe("recovery codes", () => {
  it("formats three groups of four hex characters", () => {
    const code = formatRecoveryCode(Buffer.from("a1b2c3d4e5f60718293a4b5c6d7e8f90", "hex"));
    expect(code).toBe("a1b2-c3d4-e5f6");
    expect(normalizeRecoveryCode(" A1B2-c3D4 E5F6 ")).toBe("a1b2c3d4e5f6");
  });
});
