export interface AppConfig {
  appEnv: "development" | "staging" | "production";
  port: number;
  /** pooled Neon URL สำหรับ runtime queries */
  databaseUrl: string;
  /** service credential ที่ gateway แนบมา — origin ปฏิเสธ request ที่ไม่มี */
  gatewayServiceToken: string;
  /** secret สำหรับเซ็น access token (HS256) — ห้าม hardcode */
  jwtSecret: string;
  /** key เข้ารหัส secret TOTP; ถ้าไม่ตั้งจะ derive จาก JWT_SECRET (production ต้องตั้ง) */
  mfaEncryptionKey?: string;
  accessTokenTtlSeconds: number;
  refreshTokenTtlSeconds: number;
}

export class ConfigError extends Error {}

export function loadConfig(env: NodeJS.ProcessEnv): AppConfig {
  const appEnv = env.APP_ENV ?? "development";
  if (appEnv !== "development" && appEnv !== "staging" && appEnv !== "production") {
    throw new ConfigError(`APP_ENV must be development, staging or production (got ${appEnv})`);
  }
  const databaseUrl = env.DATABASE_URL_POOLED ?? env.DATABASE_URL;
  if (!databaseUrl) throw new ConfigError("DATABASE_URL_POOLED (or DATABASE_URL) is required");
  const gatewayServiceToken = env.GATEWAY_SERVICE_TOKEN;
  if (!gatewayServiceToken || gatewayServiceToken.length < 16) {
    throw new ConfigError("GATEWAY_SERVICE_TOKEN is required (min 16 chars)");
  }
  const jwtSecret = env.JWT_SECRET;
  if (!jwtSecret || jwtSecret.length < 32) {
    throw new ConfigError("JWT_SECRET is required (min 32 chars)");
  }
  const mfaEncryptionKey = env.MFA_ENCRYPTION_KEY;
  if (mfaEncryptionKey !== undefined && mfaEncryptionKey.length < 32) {
    throw new ConfigError("MFA_ENCRYPTION_KEY must be at least 32 chars when set");
  }
  if (appEnv === "production" && (!mfaEncryptionKey || mfaEncryptionKey.length < 32)) {
    throw new ConfigError("MFA_ENCRYPTION_KEY is required in production");
  }
  const port = Number(env.PORT ?? 8080);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) throw new ConfigError("PORT is invalid");

  return {
    appEnv,
    port,
    databaseUrl,
    gatewayServiceToken,
    jwtSecret,
    mfaEncryptionKey,
    accessTokenTtlSeconds: 15 * 60,
    refreshTokenTtlSeconds: 30 * 24 * 60 * 60,
  };
}

export const APP_CONFIG = Symbol("APP_CONFIG");
