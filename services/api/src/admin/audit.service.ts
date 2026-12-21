import { Injectable } from "@nestjs/common";
import { VelnoxError, type Actor } from "@velnox/business-core";
import { RbacService } from "../auth/rbac.service.js";
import { DatabaseService } from "../database/database.service.js";

const actions = [
  "admin.store_approved", "admin.store_rejected", "admin.store_suspended", "admin.store_reinstated",
  "admin.product_approved", "admin.product_rejected",
] as const;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const pageSize = 25;
interface Filters { action?: unknown; entity?: unknown; reference?: unknown; cursor?: unknown }
interface AuditRow { id: string; action: string; resource_type: string; resource_id: string; created_at: Date }

function read(value: unknown, choices: readonly string[]): string | null {
  if (value === undefined) return null;
  if (typeof value !== "string" || !choices.includes(value))
    throw new VelnoxError("VALIDATION_FAILED", "invalid audit filter");
  return value;
}
function readUuid(value: unknown): string | null {
  if (value === undefined) return null;
  if (typeof value !== "string" || !uuid.test(value))
    throw new VelnoxError("VALIDATION_FAILED", "invalid audit reference");
  return value.toLowerCase();
}

@Injectable()
export class AuditService {
  constructor(private readonly db: DatabaseService, private readonly rbac: RbacService) {}

  async moderationHistory(actor: Actor, filters: Filters) {
    this.rbac.assertPermission(actor, "audit.read");
    if (actor.mfaVerified !== true) throw new VelnoxError("FORBIDDEN", "MFA is required for audit history");
    const action = read(filters.action, actions);
    const entity = read(filters.entity, ["store", "product"]);
    const reference = readUuid(filters.reference);
    const cursor = readUuid(filters.cursor);
    // The append-only anchor cannot change order. Restrict it to the same projection and filters.
    // Never read actor details, reasons or raw metadata in this view.
    const { rows } = await this.db.query<AuditRow>(
      `SELECT id, action, resource_type, resource_id, created_at
         FROM audit_log
        WHERE action = ANY($1::text[]) AND resource_type IN ('store','product') AND resource_id IS NOT NULL
          AND ($2::text IS NULL OR action = $2) AND ($3::text IS NULL OR resource_type = $3)
          AND ($4::text IS NULL OR resource_id = $4)
          AND ($5::uuid IS NULL OR (created_at, id) <
            (SELECT created_at, id FROM audit_log
              WHERE id = $5 AND action = ANY($1::text[]) AND resource_type IN ('store','product')
                AND resource_id IS NOT NULL AND ($2::text IS NULL OR action = $2)
                AND ($3::text IS NULL OR resource_type = $3) AND ($4::text IS NULL OR resource_id = $4)))
        ORDER BY created_at DESC, id DESC
        LIMIT $6`, [actions, action, entity, reference, cursor, pageSize + 1],
    );
    return {
      items: rows.slice(0, pageSize).map(row => ({
        id: row.id, action: row.action, entity: row.resource_type,
        reference: uuid.test(row.resource_id) ? row.resource_id : null, createdAt: row.created_at.toISOString(),
      })),
      nextCursor: rows.length > pageSize ? rows[pageSize - 1]?.id ?? null : null,
    };
  }
}
