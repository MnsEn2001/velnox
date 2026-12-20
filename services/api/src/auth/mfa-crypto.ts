import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

/** เข้ารหัส secret TOTP ด้วย AES-256-GCM — key แยกจาก JWT_SECRET ผ่าน HKDF */
const KEY_BYTES = 32;
const IV_BYTES = 12;
const ALGORITHM = "aes-256-gcm";
const AAD = Buffer.from("velnox:user_mfa:v1", "utf8");
const FALLBACK_SALT = "velnox:mfa:fallback-salt";
const FALLBACK_INFO = "aes-256-gcm:secret";
const EXPLICIT_SALT = "velnox:mfa:key";
const EXPLICIT_INFO = "aes-256-gcm:secret";

export interface EncryptedSecret {
  ciphertext: string;
  iv: string;
  tag: string;
}

function hkdf(material: Buffer, salt: string, info: string): Buffer {
  return Buffer.from(hkdfSync("sha256", material, Buffer.from(salt, "utf8"), Buffer.from(info, "utf8"), KEY_BYTES));
}

/**
 * ใช้ MFA_ENCRYPTION_KEY ถ้ามี (อย่างน้อย 32 ตัวอักษร) ไม่เช่นนั้น derive จาก JWT_SECRET ผ่าน HKDF
 * (production บังคับให้ตั้ง MFA_ENCRYPTION_KEY ที่ config layer)
 */
export function resolveMfaKey(config: { mfaEncryptionKey?: string; jwtSecret: string }): Buffer {
  if (config.mfaEncryptionKey && config.mfaEncryptionKey.length >= 32) {
    return hkdf(Buffer.from(config.mfaEncryptionKey, "utf8"), EXPLICIT_SALT, EXPLICIT_INFO);
  }
  if (!config.jwtSecret || config.jwtSecret.length < 32) {
    throw new Error("MFA key material is missing");
  }
  return hkdf(Buffer.from(config.jwtSecret, "utf8"), FALLBACK_SALT, FALLBACK_INFO);
}

export function encryptMfaSecret(secret: string, key: Buffer): EncryptedSecret {
  if (key.length !== KEY_BYTES) throw new Error("MFA key must be 32 bytes");
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  cipher.setAAD(AAD);
  const ciphertext = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    ciphertext: ciphertext.toString("base64"),
    iv: iv.toString("base64"),
    tag: tag.toString("base64"),
  };
}

export function decryptMfaSecret(encrypted: EncryptedSecret, key: Buffer): string {
  if (key.length !== KEY_BYTES) throw new Error("MFA key must be 32 bytes");
  try {
    const decipher = createDecipheriv(ALGORITHM, key, Buffer.from(encrypted.iv, "base64"));
    decipher.setAAD(AAD);
    decipher.setAuthTag(Buffer.from(encrypted.tag, "base64"));
    const plain = Buffer.concat([decipher.update(Buffer.from(encrypted.ciphertext, "base64")), decipher.final()]);
    return plain.toString("utf8");
  } catch {
    // ไม่เปิดเผยรายละเอียดว่าล้มเหลวเพราะ tag หรือรูปแบบ
    throw new Error("failed to decrypt MFA secret");
  }
}
