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
  checkoutStagingShippingOffers?: string;
  checkoutStagingOrders?: boolean;
  stagingInquiries?: boolean;
  authIssuerRateLimits?: {password:number;session:number;logout:number};
  authIssuerOnly?: boolean;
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

  const toggle=env.AUTH_ISSUER_RATE_LIMIT;
  if(toggle!==undefined&&toggle!=="0"&&toggle!=="1")
    throw new ConfigError("AUTH_ISSUER_RATE_LIMIT must be 0 or 1");
  function budget(key:string, fallback:number) {
    const raw=env[key];
    if(raw===undefined)return fallback;
    if(!/^[1-9][0-9]{0,3}$/.test(raw)||Number(raw)>1200)
      throw new ConfigError(key+" must be an integer from 1 through 1200");
    return Number(raw);
  }
  const authIssuerRateLimits=toggle==="1"?{
    password:budget("AUTH_ISSUER_PASSWORD_LIMIT",30),
    session:budget("AUTH_ISSUER_SESSION_LIMIT",120),
    logout:budget("AUTH_ISSUER_LOGOUT_LIMIT",120),
  }:undefined;
  const only=env.AUTH_ISSUER_ONLY;
  if(only!==undefined&&only!=="0"&&only!=="1")
    throw new ConfigError("AUTH_ISSUER_ONLY must be 0 or 1");
  const authIssuerOnly=only==="1";
  if(authIssuerOnly&&(appEnv!=="staging"||!authIssuerRateLimits||!mfaEncryptionKey||
      env.CHECKOUT_STAGING_ORDERS==="1"||env.CHECKOUT_STAGING_SHIPPING_OFFERS||env.STRIPE_SECRET_KEY))
    throw new ConfigError("Issuer-only requires staging, dedicated MFA and rate limits, without commerce credentials or settings");
  return {
    appEnv,
    port,
    databaseUrl,
    gatewayServiceToken,
    jwtSecret,
    mfaEncryptionKey,
    checkoutStagingShippingOffers: env.CHECKOUT_STAGING_SHIPPING_OFFERS,
    checkoutStagingOrders: env.CHECKOUT_STAGING_ORDERS === "1",
    stagingInquiries: appEnv === "staging" && env.INQUIRIES_STAGING === "1",
    authIssuerRateLimits,
    authIssuerOnly,
    accessTokenTtlSeconds: 15 * 60,
    refreshTokenTtlSeconds: 30 * 24 * 60 * 60,
  };
}

export const APP_CONFIG = Symbol("APP_CONFIG");
