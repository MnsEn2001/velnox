import { VelnoxError } from "./errors.js";

export const EVENT_TYPES = [
  "order.created",
  "inventory.reserved",
  "inventory.released",
  "payment.succeeded",
  "payment.failed",
  "shipment.updated",
  "order.delivered",
  "return.opened",
  "refund.succeeded",
  "commission.approved",
  "payout.paid",
  "video.ready",
  "moderation.decided",
] as const;

export type EventType = (typeof EVENT_TYPES)[number];

export interface EventEnvelope<TPayload extends Record<string, unknown> = Record<string, unknown>> {
  event_id: string;
  type: EventType;
  schema_version: number;
  aggregate_id: string;
  aggregate_version?: number;
  occurred_at: string;
  correlation_id: string;
  payload: TPayload;
}

const FORBIDDEN_PAYLOAD_KEYS = [
  "password",
  "passwordhash",
  "pan",
  "cvv",
  "secret",
  "token",
  "accesstoken",
  "refreshtoken",
  "email",
  "phone",
  "nationalid",
  "kycdocument",
];

/** ตรวจว่า payload ไม่มี key ที่เป็น secret/PII โดยตรง (ตรวจแบบ recursive) */
export function assertNoSensitivePayloadKeys(value: unknown, path = "payload"): void {
  if (Array.isArray(value)) {
    value.forEach((item, i) => assertNoSensitivePayloadKeys(item, `${path}[${i}]`));
    return;
  }
  if (value && typeof value === "object") {
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      const normalized = key.toLowerCase().replace(/[_-]/g, "");
      if (FORBIDDEN_PAYLOAD_KEYS.some((forbidden) => normalized.includes(forbidden))) {
        throw new VelnoxError("VALIDATION_FAILED", `event payload contains sensitive key: ${path}.${key}`);
      }
      assertNoSensitivePayloadKeys(nested, `${path}.${key}`);
    }
  }
}

export function createEventEnvelope<TPayload extends Record<string, unknown>>(input: {
  id: string;
  type: EventType;
  schemaVersion: number;
  aggregateId: string;
  aggregateVersion?: number;
  occurredAt: Date;
  correlationId: string;
  payload: TPayload;
}): EventEnvelope<TPayload> {
  if (!EVENT_TYPES.includes(input.type)) {
    throw new VelnoxError("VALIDATION_FAILED", `unknown event type: ${input.type}`);
  }
  if (!Number.isSafeInteger(input.schemaVersion) || input.schemaVersion < 1) {
    throw new VelnoxError("VALIDATION_FAILED", "schemaVersion must be a positive integer");
  }
  assertNoSensitivePayloadKeys(input.payload);
  return {
    event_id: input.id,
    type: input.type,
    schema_version: input.schemaVersion,
    aggregate_id: input.aggregateId,
    ...(input.aggregateVersion !== undefined ? { aggregate_version: input.aggregateVersion } : {}),
    occurred_at: input.occurredAt.toISOString(),
    correlation_id: input.correlationId,
    payload: input.payload,
  };
}

/** key สำหรับ inbox dedupe: unique(event_id, consumer) */
export function inboxKey(eventId: string, consumer: string): string {
  return `${consumer}:${eventId}`;
}
