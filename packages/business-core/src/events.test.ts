import { describe, expect, it } from "vitest";
import { assertNoSensitivePayloadKeys, createEventEnvelope, inboxKey } from "./events.js";
import { assertSameIdempotentRequest, canonicalJson, requireIdempotencyKey, requestFingerprint } from "./idempotency.js";
import { VelnoxError } from "./errors.js";

describe("event envelopes", () => {
  it("creates envelope with UTC occurred_at and stable fields", () => {
    const env = createEventEnvelope({
      id: "evt-1",
      type: "payment.succeeded",
      schemaVersion: 1,
      aggregateId: "pay-1",
      aggregateVersion: 3,
      occurredAt: new Date("2026-01-02T03:04:05.000Z"),
      correlationId: "req-1",
      payload: { amountSatang: 100000 },
    });
    expect(env.occurred_at).toBe("2026-01-02T03:04:05.000Z");
    expect(env.aggregate_version).toBe(3);
    expect(inboxKey(env.event_id, "ledger")).toBe("ledger:evt-1");
  });

  it("blocks secrets and direct PII in payloads", () => {
    expect(() => assertNoSensitivePayloadKeys({ nested: { access_token: "x" } })).toThrow(VelnoxError);
    expect(() => assertNoSensitivePayloadKeys({ email: "a@b.c" })).toThrow(VelnoxError);
    expect(() => assertNoSensitivePayloadKeys({ amountSatang: 100, items: [{ sku: "A" }] })).not.toThrow();
  });
});

describe("idempotency helpers", () => {
  it("produces stable canonical json regardless of key order", async () => {
    expect(canonicalJson({ b: 1, a: { d: 2, c: 3 } })).toBe('{"a":{"c":3,"d":2},"b":1}');
    const f1 = await requestFingerprint({ a: 1, b: [1, 2] });
    const f2 = await requestFingerprint({ b: [1, 2], a: 1 });
    expect(f1).toBe(f2);
    expect(f1).toMatch(/^[0-9a-f]{64}$/);
  });

  it("rejects reuse of a key with a different body", () => {
    expect(() => assertSameIdempotentRequest({ key: "k", fingerprint: "aaa" }, "aaa")).not.toThrow();
    expect(() => assertSameIdempotentRequest({ key: "k", fingerprint: "aaa" }, "bbb")).toThrow(VelnoxError);
    expect(() => requireIdempotencyKey(undefined)).toThrow();
    expect(() => requireIdempotencyKey("short")).toThrow();
    expect(requireIdempotencyKey(" valid-key-123 ")).toBe("valid-key-123");
  });
});
