import { describe, expect, it } from "vitest";
import {
  base32Decode,
  base32Encode,
  buildOtpAuthUri,
  generateTotpSecret,
  hotpCode,
  totpStep,
  verifyTotp,
} from "./totp.js";

// secret 20 ไบต์ "12345678901234567890" ตาม RFC 6238 test vectors
const RFC_SECRET = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";

describe("base32", () => {
  it("roundtrips and matches RFC 4648", () => {
    expect(base32Encode(Buffer.from("foo", "utf8"))).toBe("MZXW6");
    expect(base32Decode("MZXW6===").toString("utf8")).toBe("foo");
    const secret = generateTotpSecret();
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(base32Decode(secret).length).toBe(20);
  });

  it("rejects invalid characters", () => {
    expect(() => base32Decode("not base32!")).toThrow();
    expect(() => base32Decode("")).toThrow();
    expect(() => base32Decode("0189")).toThrow();
  });
});

describe("hotp/totp (RFC 6238)", () => {
  it("matches published test vectors", () => {
    expect(hotpCode(RFC_SECRET, Math.floor(59 / 30), 8)).toBe("94287082");
    expect(hotpCode(RFC_SECRET, Math.floor(1111111109 / 30), 8)).toBe("07081804");
    expect(totpStep(59000)).toBe(1);
  });
});

describe("verifyTotp", () => {
  const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
  const nowMs = 59_000;
  const code = hotpCode(secret, totpStep(nowMs));

  it("accepts a current code and returns its step", () => {
    expect(verifyTotp({ secret, code, nowMs })).toEqual({ valid: true, step: 1 });
  });

  it("accepts a code from the previous step inside the window", () => {
    const previous = hotpCode(secret, 0);
    expect(verifyTotp({ secret, code: previous, nowMs })).toEqual({ valid: true, step: 0 });
  });

  it("rejects wrong or malformed codes", () => {
    expect(verifyTotp({ secret, code: "000000", nowMs })).toEqual({ valid: false, reason: "mismatch" });
    expect(verifyTotp({ secret, code: "12345", nowMs })).toEqual({ valid: false, reason: "format" });
    expect(verifyTotp({ secret, code: "abcdef", nowMs })).toEqual({ valid: false, reason: "format" });
  });

  it("rejects replay of a code at or below lastUsedStep", () => {
    expect(verifyTotp({ secret, code, nowMs, lastUsedStep: 1 })).toEqual({ valid: false, reason: "replay" });
    expect(verifyTotp({ secret, code, nowMs, lastUsedStep: 0 })).toEqual({ valid: true, step: 1 });
  });
});

describe("otpauth URI", () => {
  it("encodes issuer, account and parameters", () => {
    const uri = buildOtpAuthUri({ issuer: "Velnox", accountName: "admin@example.com", secret: RFC_SECRET });
    expect(uri.startsWith("otpauth://totp/Velnox:admin%40example.com?")).toBe(true);
    expect(uri).toContain(`secret=${RFC_SECRET}`);
    expect(uri).toContain("digits=6");
    expect(uri).toContain("period=30");
  });
});
