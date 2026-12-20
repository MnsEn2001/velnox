import { describe, expect, it } from "vitest";
import {
  CLIENT_REQUEST_ID_PATTERN,
  buildUpstreamUrl,
  corsHeadersFor,
  exceedsSizeLimit,
  isAllowedOrigin,
  parseAllowedOrigins,
  resolveRequestId,
  sanitizeClientHeaders,
} from "./security.js";

const ALLOWED = new Set(["accept", "authorization", "content-type", "cookie", "idempotency-key", "x-request-id", "user-agent"]);

describe("gateway security helpers", () => {
  it("strips spoofed internal headers and keeps allowlisted ones", () => {
    const incoming = new Headers({
      Authorization: "Bearer user-token",
      "content-type": "application/json",
      "x-velnox-gateway-token": "forged",
      "x-velnox-internal-actor": "superadmin",
      "x-forwarded-for": "1.2.3.4",
      "x-real-ip": "1.2.3.4",
      "cf-connecting-ip": "203.0.113.9",
      "x-unlisted-header": "drop-me",
    });
    const url = new URL("https://api.velnox.com/v1/orders?limit=10");
    const out = sanitizeClientHeaders(incoming, url, ALLOWED);
    expect(out.get("x-velnox-gateway-token")).toBeNull();
    expect(out.get("x-velnox-internal-actor")).toBeNull();
    expect(out.get("x-real-ip")).toBeNull();
    expect(out.get("x-unlisted-header")).toBeNull();
    expect(out.get("authorization")).toBe("Bearer user-token");
    expect(out.get("x-forwarded-for")).toBe("203.0.113.9");
    expect(out.get("x-forwarded-proto")).toBe("https");
    expect(out.get("x-forwarded-host")).toBe("api.velnox.com");
  });

  it("only allows exact origins and never wildcard with credentials", () => {
    const allowed = parseAllowedOrigins("https://velnox.com, https://seller.velnox.com, *, not-a-url");
    expect(allowed).toEqual(["https://velnox.com", "https://seller.velnox.com"]);
    expect(isAllowedOrigin("https://velnox.com", allowed)).toBe(true);
    expect(isAllowedOrigin("https://evil.velnox.com", allowed)).toBe(false);
    expect(isAllowedOrigin("https://velnox.com.evil.com", allowed)).toBe(false);
    const headers = corsHeadersFor("https://evil.velnox.com", allowed);
    expect(headers["access-control-allow-origin"]).toBeUndefined();
    const ok = corsHeadersFor("https://velnox.com", allowed);
    expect(ok["access-control-allow-origin"]).toBe("https://velnox.com");
    expect(ok["access-control-allow-credentials"]).toBe("true");
  });

  it("accepts safe request ids and replaces unsafe ones", () => {
    expect(resolveRequestId("req_12345678")).toBe("req_12345678");
    const generated = resolveRequestId("bad id with spaces\n");
    expect(CLIENT_REQUEST_ID_PATTERN.test(generated)).toBe(true);
    expect(generated).not.toBe("bad id with spaces\n");
  });

  it("keeps upstream url inside configured origin", () => {
    const target = buildUpstreamUrl("https://origin.internal:8080", new URL("https://api.velnox.com/v1/products?cursor=a"));
    expect(target.toString()).toBe("https://origin.internal:8080/v1/products?cursor=a");
    expect(() => buildUpstreamUrl("https://origin.internal", new URL("http://api.velnox.com/../evil"))).not.toThrow();
    expect(() => buildUpstreamUrl("not a url", new URL("https://api.velnox.com/v1"))).toThrow();
  });

  it("enforces body size limit except media uploads", () => {
    const big = new Headers({ "content-length": String(3 * 1024 * 1024) });
    expect(exceedsSizeLimit(big, "/v1/orders")).toBe(true);
    expect(exceedsSizeLimit(big, "/v1/media/upload")).toBe(false);
    expect(exceedsSizeLimit(new Headers(), "/v1/orders")).toBe(false);
  });
});
