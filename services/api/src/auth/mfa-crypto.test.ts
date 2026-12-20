import { describe, expect, it } from "vitest";
import { decryptMfaSecret, encryptMfaSecret, resolveMfaKey } from "./mfa-crypto.js";

const JWT_SECRET = "jwt-secret-for-tests-0123456789abcdef";
const MFA_KEY = "mfa-key-for-tests-0123456789abcdef";

describe("mfa crypto", () => {
  it("derives different keys from MFA_ENCRYPTION_KEY and JWT_SECRET", () => {
    const explicit = resolveMfaKey({ mfaEncryptionKey: MFA_KEY, jwtSecret: JWT_SECRET });
    const fallback = resolveMfaKey({ jwtSecret: JWT_SECRET });
    expect(explicit.length).toBe(32);
    expect(fallback.length).toBe(32);
    expect(explicit.equals(fallback)).toBe(false);
    // key เดิมได้ค่าเดิม (deterministic)
    expect(resolveMfaKey({ mfaEncryptionKey: MFA_KEY, jwtSecret: JWT_SECRET }).equals(explicit)).toBe(true);
  });

  it("falls back to JWT_SECRET when MFA_ENCRYPTION_KEY is too short", () => {
    const fallback = resolveMfaKey({ jwtSecret: JWT_SECRET });
    const shortExplicit = resolveMfaKey({ mfaEncryptionKey: "too-short", jwtSecret: JWT_SECRET });
    expect(shortExplicit.equals(fallback)).toBe(true);
  });

  it("roundtrips secret with AES-256-GCM and random IV", () => {
    const key = resolveMfaKey({ mfaEncryptionKey: MFA_KEY, jwtSecret: JWT_SECRET });
    const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
    const a = encryptMfaSecret(secret, key);
    const b = encryptMfaSecret(secret, key);
    expect(a.iv).not.toBe(b.iv);
    expect(a.ciphertext).not.toBe(b.ciphertext);
    expect(a.ciphertext).not.toContain(secret);
    expect(decryptMfaSecret(a, key)).toBe(secret);
    expect(decryptMfaSecret(b, key)).toBe(secret);
  });

  it("rejects tampered ciphertext, tag, or wrong key", () => {
    const key = resolveMfaKey({ mfaEncryptionKey: MFA_KEY, jwtSecret: JWT_SECRET });
    const otherKey = resolveMfaKey({ mfaEncryptionKey: "another-mfa-key-0123456789abcdef", jwtSecret: JWT_SECRET });
    const enc = encryptMfaSecret("secret-value", key);
    const flipped = Buffer.from(enc.ciphertext, "base64");
    flipped[0] = (flipped[0] ?? 0) ^ 0x01;
    expect(() => decryptMfaSecret({ ...enc, ciphertext: flipped.toString("base64") }, key)).toThrow(
      "failed to decrypt MFA secret",
    );
    expect(() => decryptMfaSecret({ ...enc, tag: Buffer.alloc(16).toString("base64") }, key)).toThrow(
      "failed to decrypt MFA secret",
    );
    expect(() => decryptMfaSecret(enc, otherKey)).toThrow("failed to decrypt MFA secret");
  });
});
