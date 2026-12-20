import { describe, expect, it } from "vitest";
import { signAccessToken, verifyAccessToken } from "./jwt.js";

const SECRET = "test-secret-that-is-long-enough-for-hs256-0001";
const NOW = new Date("2026-03-01T00:00:00.000Z");

describe("access token (HS256)", () => {
  it("signs and verifies a valid token", () => {
    const { token, expiresAt } = signAccessToken(
      { sub: "user-1", sid: "session-1", env: "staging", ttlSeconds: 900 },
      SECRET,
      NOW,
    );
    expect(expiresAt.getTime()).toBe(NOW.getTime() + 900_000);
    const claims = verifyAccessToken(token, SECRET, new Date(NOW.getTime() + 60_000));
    expect(claims?.sub).toBe("user-1");
    expect(claims?.sid).toBe("session-1");
    expect(claims?.iss).toBe("velnox-api");
    expect(claims?.aud).toBe("velnox");
  });

  it("rejects expired tokens", () => {
    const { token } = signAccessToken({ sub: "u", sid: "s", env: "staging", ttlSeconds: 60 }, SECRET, NOW);
    expect(verifyAccessToken(token, SECRET, new Date(NOW.getTime() + 61_000))).toBeNull();
  });

  it("rejects wrong secret and tampered payload", () => {
    const { token } = signAccessToken({ sub: "u", sid: "s", env: "staging", ttlSeconds: 900 }, SECRET, NOW);
    expect(verifyAccessToken(token, SECRET + "x", NOW)).toBeNull();
    const [header, , signature] = token.split(".");
    const forgedBody = Buffer.from(JSON.stringify({ sub: "admin", sid: "s", iss: "velnox-api", aud: "velnox", iat: 1, exp: 9999999999 }))
      .toString("base64")
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
    expect(verifyAccessToken(`${header}.${forgedBody}.${signature}`, SECRET, NOW)).toBeNull();
  });

  it("carries mfa claim and defaults missing mfa to false", () => {
    const { token } = signAccessToken(
      { sub: "u", sid: "s", env: "staging", ttlSeconds: 900, mfa: true },
      SECRET,
      NOW,
    );
    expect(verifyAccessToken(token, SECRET, NOW)?.mfa).toBe(true);
    const legacy = signAccessToken({ sub: "u", sid: "s", env: "staging", ttlSeconds: 900 }, SECRET, NOW);
    expect(verifyAccessToken(legacy.token, SECRET, NOW)?.mfa).toBe(false);
  });

  it("rejects alg-none style tokens and malformed input", () => {
    const header = Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url");
    const body = Buffer.from(JSON.stringify({ sub: "u", sid: "s", iss: "velnox-api", aud: "velnox", iat: 1, exp: 9999999999 })).toString("base64url");
    expect(verifyAccessToken(`${header}.${body}.`, SECRET, NOW)).toBeNull();
    expect(verifyAccessToken("not-a-token", SECRET, NOW)).toBeNull();
  });
});
