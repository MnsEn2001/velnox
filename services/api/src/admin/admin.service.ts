import { Injectable } from "@nestjs/common";
import {
  assertBreakGlass,
  storeState,
  VelnoxError,
  type Actor,
  type StoreStatus,
} from "@velnox/business-core";
import { asQueryable, enqueueOutbox, writeAudit, type Queryable } from "../common/persistence.js";
import { RbacService } from "../auth/rbac.service.js";
import { DatabaseService } from "../database/database.service.js";
import { toStoreView, type StoreRow, type StoreView } from "../seller/seller.service.js";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type ReviewAction = "approve" | "reject" | "suspend" | "reinstate";

interface ReviewSpec {
  source: StoreStatus;
  target: StoreStatus;
  audit: string;
  event: string;
  reasonRequired: boolean;
}

const REVIEW_SPECS: Record<ReviewAction, ReviewSpec> = {
  approve: { source: "pending", target: "approved", audit: "admin.store_approved", event: "seller.store_approved", reasonRequired: false },
  reject: { source: "pending", target: "rejected", audit: "admin.store_rejected", event: "seller.store_rejected", reasonRequired: true },
  suspend: { source: "approved", target: "suspended", audit: "admin.store_suspended", event: "seller.store_suspended", reasonRequired: true },
  reinstate: { source: "suspended", target: "approved", audit: "admin.store_reinstated", event: "seller.store_approved", reasonRequired: false },
};

/** ฝั่ง admin: ตรวจร้าน (approve/reject/suspend/reinstate) — ต้องมี permission store.approve และ superadmin ต้องมี MFA + reason */
@Injectable()
export class AdminService {
  constructor(
    private readonly db: DatabaseService,
    private readonly rbac: RbacService,
  ) {}

  private async assertCurrentStoreReviewer(q: Queryable, actor: Actor) {
    this.rbac.assertPermission(actor, "store.approve");
    if (actor.mfaVerified !== true) throw new VelnoxError("FORBIDDEN", "MFA is required for store review");
    const { rows } = await q.query<{ role: string }>(
      "SELECT role FROM user_roles WHERE user_id = $1 AND role = 'superadmin' AND revoked_at IS NULL FOR SHARE",
      [actor.userId],
    );
    if (!rows[0]) throw new VelnoxError("FORBIDDEN", "current superadmin role required");
  }

  async pendingStores(actor: Actor, cursor?: unknown) {
    return this.db.transaction(async (client) => {
      const q = asQueryable(client);
      await this.assertCurrentStoreReviewer(q, actor);
      if (cursor !== undefined && (typeof cursor !== "string" || !UUID_RE.test(cursor))) {
        throw new VelnoxError("VALIDATION_FAILED", "invalid cursor");
      }
      const { rows } = await q.query<{ id: string; name: string; description: string | null; submitted_at: Date; review_version: string }>(
        `SELECT s.id, s.name, s.description, s.submitted_at, COALESCE(s.review_version, s.id) AS review_version
           FROM stores s
          WHERE s.status = 'pending' AND s.submitted_at IS NOT NULL AND s.owner_id <> $2
            AND ($1::uuid IS NULL OR (s.submitted_at, s.id) >
              (SELECT a.submitted_at, a.id FROM stores a WHERE a.id = $1::uuid))
          ORDER BY s.submitted_at, s.id
          LIMIT 51`,
        [cursor ?? null, actor.userId],
      );
      return {
        items: rows.slice(0, 50).map(row => ({
          id: row.id, name: row.name, description: row.description, status: "pending" as const,
          submittedAt: row.submitted_at.toISOString(), reviewVersion: row.review_version,
        })),
        nextCursor: rows.length > 50 ? rows[49]?.id ?? null : null,
      };
    });
  }

  async reviewStore(actor: Actor, storeIdInput: string, action: ReviewAction, input: unknown): Promise<StoreView> {
    if (!UUID_RE.test(storeIdInput)) throw new VelnoxError("NOT_FOUND", "store not found");
    const storeId = storeIdInput;
    const spec = REVIEW_SPECS[action];
    this.rbac.assertPermission(actor, "store.approve", { storeId });

    const body = (input ?? {}) as { reason?: unknown; reviewVersion?: unknown };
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
      await this.assertCurrentStoreReviewer(q, actor);
      const validatingSubmission = action === "approve" || action === "reject";
      const reviewVersion = body.reviewVersion;
      if (validatingSubmission && (typeof reviewVersion !== "string" || !UUID_RE.test(reviewVersion))) {
        throw new VelnoxError("VALIDATION_FAILED", "reviewVersion is required to decide a submitted store", [
          {field: "reviewVersion", message: "load the pending request before deciding it"},
        ]);
      }
      const { rows } = await q.query<StoreRow & { review_version: string }>(
        `SELECT s.id, s.owner_id, s.name, s.description, s.status, s.submitted_at, s.reviewed_at,
                s.decision_reason, s.suspended_at, s.closed_at, COALESCE(s.review_version, s.id) AS review_version
           FROM stores s WHERE s.id = $1 FOR UPDATE`,
        [storeId],
      );
      const store = rows[0];
      if (!store) throw new VelnoxError("NOT_FOUND", "store not found");
      if (store.owner_id === actor.userId) throw new VelnoxError("FORBIDDEN", "cannot review your own store");
      if (store.status !== spec.source) throw new VelnoxError("CONFLICT", "store status is no longer eligible for this action");
      if (validatingSubmission && reviewVersion !== store.review_version) {
        throw new VelnoxError("CONFLICT", "store was resubmitted; load the current request before deciding");
      }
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
