import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/** JWT HS256 แบบ minimal ใช้ node:crypto เท่านั้น ไม่พึ่ง dependency ภายนอก */
export interface AccessTokenClaims {
  iss: "velnox-api";
  aud: "velnox";
  sub: string;
  sid: string;
  env: string;
  iat: number;
  exp: number;
  jti: string;
  /** true เมื่อ session ผ่าน MFA challenge แล้ว (ใช้กับ superadmin break-glass) */
  mfa: boolean;
}

function base64url(input: Buffer | string): string {
  const buf = typeof input === "string" ? Buffer.from(input, "utf8") : input;
  return buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64url(input: string): Buffer {
  return Buffer.from(input.replace(/-/g, "+").replace(/_/g, "/"), "base64");
}

function sign(input: string, secret: string): string {
  return base64url(createHmac("sha256", secret).update(input).digest());
}

export function signAccessToken(
  claims: Omit<AccessTokenClaims, "iss" | "aud" | "iat" | "exp" | "jti" | "mfa"> & { ttlSeconds: number; mfa?: boolean },
  secret: string,
  now: Date = new Date(),
): { token: string; expiresAt: Date } {
  const iat = Math.floor(now.getTime() / 1000);
  const exp = iat + claims.ttlSeconds;
  const payload: AccessTokenClaims = {
    iss: "velnox-api",
    aud: "velnox",
    sub: claims.sub,
    sid: claims.sid,
    env: claims.env,
    iat,
    exp,
    jti: base64url(randomBytes(12)),
    mfa: claims.mfa === true,
  };
  const header = base64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = base64url(JSON.stringify(payload));
  const signature = sign(`${header}.${body}`, secret);
  return { token: `${header}.${body}.${signature}`, expiresAt: new Date(exp * 1000) };
}

export function verifyAccessToken(token: string, secret: string, now: Date = new Date()): AccessTokenClaims | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [header, body, signature] = parts as [string, string, string];
  const expected = sign(`${header}.${body}`, secret);
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;

  let parsedHeader: { alg?: string; typ?: string };
  let claims: AccessTokenClaims;
  try {
    parsedHeader = JSON.parse(fromBase64url(header).toString("utf8"));
    claims = JSON.parse(fromBase64url(body).toString("utf8"));
  } catch {
    return null;
  }
  if (parsedHeader.alg !== "HS256" || parsedHeader.typ !== "JWT") return null;
  if (claims.iss !== "velnox-api" || claims.aud !== "velnox") return null;
  const nowSeconds = Math.floor(now.getTime() / 1000);
  if (typeof claims.exp !== "number" || claims.exp <= nowSeconds) return null;
  if (typeof claims.iat !== "number" || claims.iat > nowSeconds + 60) return null;
  if (typeof claims.sub !== "string" || typeof claims.sid !== "string") return null;
  if (claims.mfa !== undefined && typeof claims.mfa !== "boolean") return null;
  return { ...claims, mfa: claims.mfa === true };
}
