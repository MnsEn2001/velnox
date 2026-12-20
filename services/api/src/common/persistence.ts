import { randomUUID } from "node:crypto";
import type { Queryable } from "../auth/auth.service.js";

export type { Queryable };

/** ใช้ client ใน transaction เป็น Queryable (pg.PoolClient มี signature เดียวกับ DatabaseService.query) */
export function asQueryable(client: unknown): Queryable {
  return client as Queryable;
}

export interface AuditEntry {
  actorId: string | null;
  action: string;
  resourceType: string;
  resourceId: string | null;
  storeId?: string | null;
  reason?: string | null;
  requestId?: string | null;
  /** ห้ามใส่ PII/secret — ใช้รหัสอ้างอิงหรือค่าที่ไม่ระบุตัวตนเท่านั้น */
  metadata?: Record<string, unknown>;
}

export async function writeAudit(q: Queryable, entry: AuditEntry): Promise<void> {
  await q.query(
    `INSERT INTO audit_log (id, actor_id, action, resource_type, resource_id, store_id, reason, request_id, metadata)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)`,
    [
      randomUUID(),
      entry.actorId,
      entry.action,
      entry.resourceType,
      entry.resourceId,
      entry.storeId ?? null,
      entry.reason ?? null,
      entry.requestId ?? null,
      JSON.stringify(entry.metadata ?? {}),
    ],
  );
}

export interface OutboxEntry {
  type: string;
  payload: Record<string, unknown>;
  aggregateId?: string | null;
}

/** เขียน outbox event ใน transaction เดียวกับ business change (transactional outbox) */
export async function enqueueOutbox(q: Queryable, entry: OutboxEntry): Promise<void> {
  await q.query(
    `INSERT INTO outbox (id, event_id, type, payload, aggregate_id)
     VALUES ($1, $2, $3, $4::jsonb, $5)`,
    [randomUUID(), randomUUID(), entry.type, JSON.stringify(entry.payload), entry.aggregateId ?? null],
  );
}
