import { Injectable } from "@nestjs/common";
import {
  assertBreakGlass,
  storeState,
  VelnoxError,
  type Actor,
  type StoreStatus,
} from "@velnox/business-core";
import { asQueryable, enqueueOutbox, writeAudit } from "../common/persistence.js";
import { RbacService } from "../auth/rbac.service.js";
import { DatabaseService } from "../database/database.service.js";
import { toStoreView, type StoreRow, type StoreView } from "../seller/seller.service.js";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type ReviewAction = "approve" | "reject" | "suspend" | "reinstate";

interface ReviewSpec {
  target: StoreStatus;
  audit: string;
  event: string;
  reasonRequired: boolean;
}

const REVIEW_SPECS: Record<ReviewAction, ReviewSpec> = {
  approve: { target: "approved", audit: "admin.store_approved", event: "seller.store_approved", reasonRequired: false },
  reject: { target: "rejected", audit: "admin.store_rejected", event: "seller.store_rejected", reasonRequired: true },
  suspend: { target: "suspended", audit: "admin.store_suspended", event: "seller.store_suspended", reasonRequired: true },
  reinstate: { target: "approved", audit: "admin.store_reinstated", event: "seller.store_approved", reasonRequired: false },
};

/** ฝั่ง admin: ตรวจร้าน (approve/reject/suspend/reinstate) — ต้องมี permission store.approve และ superadmin ต้องมี MFA + reason */
@Injectable()
export class AdminService {
  constructor(
    private readonly db: DatabaseService,
    private readonly rbac: RbacService,
  ) {}

  async reviewStore(actor: Actor, storeIdInput: string, action: ReviewAction, input: unknown): Promise<StoreView> {
    if (!UUID_RE.test(storeIdInput)) throw new VelnoxError("NOT_FOUND", "store not found");
    const storeId = storeIdInput;
    const spec = REVIEW_SPECS[action];
    this.rbac.assertPermission(actor, "store.approve", { storeId });

    const body = (input ?? {}) as { reason?: unknown };
    const rawReason = typeof body.reason === "string" ? body.reason.trim() : "";
    if (rawReason.length > 500) {
      throw new VelnoxError("VALIDATION_FAILED", "reason is too long", [
        { field: "reason", message: "reason must be at most 500 characters" },
      ]);
    }
    if (spec.reasonRequired && rawReason.length < 4) {
      throw new VelnoxError("VALIDATION_FAILED", `reason is required to ${action} a store`, [
        { field: "reason", message: "reason must be at least 4 characters" },
      ]);
    }
    const reason = rawReason.length > 0 ? rawReason : null;
    // superadmin ต้องผ่าน MFA และมี recorded reason (ADR 0002); actor อื่นผ่านเงื่อนไขในตัวฟังก์ชัน
    assertBreakGlass(actor, reason ?? undefined);

    return this.db.transaction(async (client) => {
      const q = asQueryable(client);
      const { rows } = await q.query<StoreRow>(
        `SELECT s.id, s.owner_id, s.name, s.description, s.status, s.submitted_at, s.reviewed_at,
                s.decision_reason, s.suspended_at, s.closed_at
           FROM stores s WHERE s.id = $1 FOR UPDATE`,
        [storeId],
      );
      const store = rows[0];
      if (!store) throw new VelnoxError("NOT_FOUND", "store not found");
      const next = storeState.transition(store.status, spec.target);

      const { rows: updated } = await q.query<StoreRow>(
        `UPDATE stores
            SET status = $2,
                reviewed_at = CASE WHEN $2 IN ('approved','rejected') THEN now() ELSE reviewed_at END,
                reviewed_by = CASE WHEN $2 IN ('approved','rejected') THEN $3 ELSE reviewed_by END,
                decision_reason = $4,
                suspended_at = CASE WHEN $2 = 'suspended' THEN now() ELSE suspended_at END
          WHERE id = $1
          RETURNING id, owner_id, name, description, status, submitted_at, reviewed_at,
                    decision_reason, suspended_at, closed_at`,
        [storeId, next, actor.userId, reason],
      );
      const view = toStoreView(updated[0] as StoreRow);
      await writeAudit(q, {
        actorId: actor.userId,
        action: spec.audit,
        resourceType: "store",
        resourceId: storeId,
        storeId,
        reason,
        metadata: { from: store.status, to: next },
      });
      await enqueueOutbox(q, {
        type: spec.event,
        aggregateId: storeId,
        payload: { storeId, ownerId: store.owner_id, status: next, reason },
      });
      return view;
    });
  }
}
