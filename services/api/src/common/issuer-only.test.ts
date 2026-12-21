import { describe, expect, it } from "vitest";
import { loadConfig } from "../config.js";
import { permitsIssuerAuthRequest } from "./http.js";

const testEnv = {
  APP_ENV: "staging",
  DATABASE_URL_POOLED: "postgresql://example.invalid/fixture",
  GATEWAY_SERVICE_TOKEN: "a".repeat(32),
  JWT_SECRET: "b".repeat(32),
  MFA_ENCRYPTION_KEY: "c".repeat(32),
  AUTH_ISSUER_ONLY: "1",
  AUTH_ISSUER_RATE_LIMIT: "1",
};

describe("private staging issuer", () => {
  it("preserves normal API configuration unless the mode is explicitly enabled", () => {
    expect(loadConfig({ ...testEnv, AUTH_ISSUER_ONLY: undefined }).authIssuerOnly).toBe(false);
    expect(loadConfig(testEnv).authIssuerOnly).toBe(true);
  });

  it("fails closed without mandatory controls or if any commerce config is enabled", () => {
    for (const change of [
      { APP_ENV: "production" },
      { AUTH_ISSUER_RATE_LIMIT: "0" },
      { MFA_ENCRYPTION_KEY: undefined },
      { CHECKOUT_STAGING_ORDERS: "1" },
      { CHECKOUT_STAGING_SHIPPING_OFFERS: "[]" },
      { STRIPE_SECRET_KEY: "fixture-not-a-real-secret" },
    ]) expect(() => loadConfig({ ...testEnv, ...change })).toThrow(/Issuer-only/);
    expect(() => loadConfig({ ...testEnv, AUTH_ISSUER_ONLY: "true" })).toThrow(/must be 0 or 1/);
  });

  it("allows exactly the private Buyer Edge auth POST routes", () => {
    for (const name of ["register", "login", "mfa/verify", "refresh", "logout"]) {
      expect(permitsIssuerAuthRequest("POST", "/v1/auth/" + name)).toBe(true);
    }
    for (const [method, url] of [
      ["GET", "/v1/auth/login"],
      ["POST", "/v1/auth/login?x=1"],
      ["POST", "/v1/auth/login/"],
      ["POST", "/v1/auth/mfa/enroll"],
      ["POST", "/v1/auth/reset-password"],
      ["GET", "/v1/catalog/products"],
      ["POST", "/v1/admin/catalog/review"],
    ] as const) expect(permitsIssuerAuthRequest(method, url)).toBe(false);
  });
});
