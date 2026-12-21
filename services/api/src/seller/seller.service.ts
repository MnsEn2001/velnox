import { randomUUID } from "node:crypto";
import { Injectable } from "@nestjs/common";
import {
  isInvitableStoreRole,
  storeCanSell,
  storeState,
  VelnoxError,
  type Actor,
  type StoreRole,
  type StoreStatus,
} from "@velnox/business-core";
import { asQueryable, enqueueOutbox, writeAudit } from "../common/persistence.js";
import { hashToken, newOpaqueToken } from "../auth/auth.service.js";
import { RbacService } from "../auth/rbac.service.js";
import { normalizeEmail, validateEmail } from "../auth/session-policy.js";
import { decideInvitation, INVITATION_TTL_DAYS } from "../auth/verification-policy.js";
import { DatabaseService } from "../database/database.service.js";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function assertUuidOrNotFound(value: string, label: string): string {
  if (!UUID_RE.test(value)) throw new VelnoxError("NOT_FOUND", `${label} not found`);
  return value;
}

function toIso(value: Date | string | null): string | null {
  return value === null ? null : new Date(value).toISOString();
}

const STORE_COLUMNS = `s.id, s.owner_id, s.name, s.description, s.status, s.submitted_at, s.reviewed_at,
  s.decision_reason, s.suspended_at, s.closed_at`;

export interface StoreRow {
  id: string;
  owner_id: string;
  name: string;
  description: string | null;
  status: StoreStatus;
  submitted_at: Date | null;
  reviewed_at: Date | null;
  decision_reason: string | null;
  suspended_at: Date | null;
  closed_at: Date | null;
}

export interface StoreView {
  id: string;
  ownerId: string;
  name: string;
  description: string | null;
  status: StoreStatus;
  canSell: boolean;
  submittedAt: string | null;
  reviewedAt: string | null;
  decisionReason: string | null;
  suspendedAt: string | null;
  closedAt: string | null;
}

export function toStoreView(row: StoreRow): StoreView {
  return {
    id: row.id,
    ownerId: row.owner_id,
    name: row.name,
    description: row.description,
    status: row.status,
    canSell: storeCanSell(row.status),
    submittedAt: toIso(row.submitted_at),
    reviewedAt: toIso(row.reviewed_at),
    decisionReason: row.decision_reason,
    suspendedAt: toIso(row.suspended_at),
    closedAt: toIso(row.closed_at),
  };
}

export interface InvitationView {
  id: string;
  email: string;
  role: string;
  expiresAt: string;
  acceptedAt: string | null;
  invalidatedAt: string | null;
}

interface InvitationRow {
  id: string;
  store_id: string;
  email: string;
  role: StoreRole;
  expires_at: Date;
  accepted_at: Date | null;
  accepted_by: string | null;
  invalidated_at: Date | null;
}

/** ร้านค้าฝั่ง seller: สร้าง/ส่งอนุมัติ/ปิดร้าน, เชิญและจัดการพนักงาน, รับคำเชิญ (ADR 0002) */
@Injectable()
export class SellerService {
  constructor(
    private readonly db: DatabaseService,
    private readonly rbac: RbacService,
  ) {}

  private now(): Date {
    return new Date();
  }

  private parseName(value: unknown): string {
    if (typeof value !== "string") {
      throw new VelnoxError("VALIDATION_FAILED", "store name is required", [
        { field: "name", message: "name must be 1-120 characters" },
      ]);
    }
    const name = value.trim();
    if (name.length < 1 || name.length > 120) {
      throw new VelnoxError("VALIDATION_FAILED", "invalid store name", [
        { field: "name", message: "name must be 1-120 characters" },
      ]);
    }
    return name;
  }

  private parseDescription(value: unknown): string | null {
    if (value === undefined || value === null) return null;
    if (typeof value !== "string" || value.trim().length > 2000) {
      throw new VelnoxError("VALIDATION_FAILED", "invalid store description", [
        { field: "description", message: "description must be a string up to 2000 characters" },
      ]);
    }
    const desc = value.trim();
    return desc.length === 0 ? null : desc;
  }

  async createStore(actor: Actor, input: unknown): Promise<StoreView> {
    const body = (input ?? {}) as { name?: unknown; description?: unknown };
    const name = this.parseName(body.name);
    const description = this.parseDescription(body.description);

    return this.db.transaction(async (client) => {
      const q = asQueryable(client);
      const { rows } = await q.query<StoreRow>(
        `INSERT INTO stores (id, owner_id, name, description, status)
         VALUES ($1, $2, $3, $4, 'draft')
         RETURNING id, owner_id, name, description, status, submitted_at, reviewed_at,
                   decision_reason, suspended_at, closed_at`,
        [randomUUID(), actor.userId, name, description],
      );
      const store = rows[0];
      if (!store) throw new VelnoxError("INVARIANT_VIOLATION", "failed to create store");
      await q.query(
        `INSERT INTO store_members (store_id, user_id, role, invited_by)
         VALUES ($1, $2, 'seller_owner', NULL)`,
        [store.id, actor.userId],
      );
      await writeAudit(q, {
        actorId: actor.userId,
        action: "seller.store_created",
        resourceType: "store",
        resourceId: store.id,
        storeId: store.id,
      });
      await enqueueOutbox(q, {
        type: "seller.store_created",
        aggregateId: store.id,
        payload: { storeId: store.id, ownerId: actor.userId },
      });
      return toStoreView(store);
    });
  }

  async listOwnStores(actor: Actor): Promise<{ items: StoreView[] }> {
    const { rows } = await this.db.query<StoreRow>(
      `SELECT ${STORE_COLUMNS}
         FROM stores s
         JOIN store_members sm ON sm.store_id = s.id
        WHERE sm.user_id = $1 AND sm.revoked_at IS NULL
        ORDER BY s.updated_at DESC`,
      [actor.userId],
    );
    return { items: rows.map(toStoreView) };
  }

  async getStore(actor: Actor, storeIdInput: string): Promise<{ store: StoreView; role: StoreRole }> {
    const storeId = assertUuidOrNotFound(storeIdInput, "store");
    const { rows } = await this.db.query<StoreRow & { member_role: StoreRole }>(
      `SELECT ${STORE_COLUMNS}, sm.role AS member_role
         FROM stores s
         JOIN store_members sm ON sm.store_id = s.id
        WHERE s.id = $1 AND sm.user_id = $2 AND sm.revoked_at IS NULL`,
      [storeId, actor.userId],
    );
    const row = rows[0];
    if (!row) throw new VelnoxError("NOT_FOUND", "store not found");
    return { store: toStoreView(row), role: row.member_role };
  }

  async updateStore(actor: Actor, storeIdInput: string, input: unknown): Promise<StoreView> {
    const storeId = assertUuidOrNotFound(storeIdInput, "store");
    this.rbac.assertPermission(actor, "store.manage.own", { storeId });
    const body = (input ?? {}) as { name?: unknown; description?: unknown };
    const name = this.parseName(body.name);
    const description = this.parseDescription(body.description);
    return this.db.transaction(async (client) => {
      const q = asQueryable(client);
      const { rows } = await q.query<StoreRow>(
        `UPDATE stores AS s SET name = $3, description = $4, updated_at = now()
           WHERE s.id = $1 AND s.owner_id = $2 AND s.status IN ('draft', 'rejected')
             AND EXISTS (SELECT 1 FROM store_members m WHERE m.store_id = s.id
                          AND m.user_id = $2 AND m.role = 'seller_owner' AND m.revoked_at IS NULL)
         RETURNING ${STORE_COLUMNS}`,
        [storeId, actor.userId, name, description],
      );
      if (!rows[0]) throw new VelnoxError("CONFLICT", "store is no longer editable");
      await writeAudit(q, {
        actorId: actor.userId, action: "seller.store_details_updated",
        resourceType: "store", resourceId: storeId, storeId,
      });
      return toStoreView(rows[0]);
    });
  }

  async submitStore(actor: Actor, storeIdInput: string): Promise<StoreView> {
    const storeId = assertUuidOrNotFound(storeIdInput, "store");
    this.rbac.assertPermission(actor, "store.manage.own", { storeId });

    return this.db.transaction(async (client) => {
      const q = asQueryable(client);
      const { rows } = await q.query<StoreRow>(
        `SELECT ${STORE_COLUMNS} FROM stores s WHERE s.id = $1 FOR UPDATE`,
        [storeId],
      );
      const store = rows[0];
      if (!store) throw new VelnoxError("NOT_FOUND", "store not found");
      const next = storeState.transition(store.status, "pending");
      const { rows: updated } = await q.query<StoreRow>(
        `UPDATE stores
            SET status = $2, submitted_at = now(), decision_reason = NULL, review_version = $3
          WHERE id = $1
          RETURNING id, owner_id, name, description, status, submitted_at, reviewed_at,
                    decision_reason, suspended_at, closed_at`,
        [storeId, next, randomUUID()],
      );
      const view = toStoreView(updated[0] as StoreRow);
      await writeAudit(q, {
        actorId: actor.userId,
        action: "seller.store_submitted",
        resourceType: "store",
        resourceId: storeId,
        storeId,
      });
      await enqueueOutbox(q, {
        type: "seller.store_submitted",
        aggregateId: storeId,
        payload: { storeId, ownerId: store.owner_id },
      });
      return view;
    });
  }

  async closeStore(actor: Actor, storeIdInput: string): Promise<StoreView> {
    const storeId = assertUuidOrNotFound(storeIdInput, "store");
    this.rbac.assertPermission(actor, "store.manage.own", { storeId });

    return this.db.transaction(async (client) => {
      const q = asQueryable(client);
      const { rows } = await q.query<StoreRow>(
        `SELECT ${STORE_COLUMNS} FROM stores s WHERE s.id = $1 FOR UPDATE`,
        [storeId],
      );
      const store = rows[0];
      if (!store) throw new VelnoxError("NOT_FOUND", "store not found");
      const next = storeState.transition(store.status, "closed");
      const { rows: updated } = await q.query<StoreRow>(
        `UPDATE stores SET status = $2, closed_at = now() WHERE id = $1
         RETURNING id, owner_id, name, description, status, submitted_at, reviewed_at,
                   decision_reason, suspended_at, closed_at`,
        [storeId, next],
      );
      const view = toStoreView(updated[0] as StoreRow);
      await writeAudit(q, {
        actorId: actor.userId,
        action: "seller.store_closed",
        resourceType: "store",
        resourceId: storeId,
        storeId,
      });
      await enqueueOutbox(q, {
        type: "seller.store_closed",
        aggregateId: storeId,
        payload: { storeId },
      });
      return view;
    });
  }

  // ---------- staff invitations ----------

  async inviteStaff(
    actor: Actor,
    storeIdInput: string,
    input: unknown,
  ): Promise<{ id: string; email: string; role: string; expiresAt: string }> {
    const storeId = assertUuidOrNotFound(storeIdInput, "store");
    this.rbac.assertPermission(actor, "staff.invite.store", { storeId });

    const body = (input ?? {}) as { email?: unknown; role?: unknown };
    const emailError = validateEmail(body.email);
    if (emailError) throw new VelnoxError("VALIDATION_FAILED", "invalid email", [emailError]);
    if (!isInvitableStoreRole(body.role)) {
      throw new VelnoxError("VALIDATION_FAILED", "role cannot be invited to a store", [
        { field: "role", message: "must be seller_catalog_staff or seller_fulfillment_staff" },
      ]);
    }
    const email = normalizeEmail(body.email as string);
    const role = body.role;
    const token = newOpaqueToken();
    const expiresAt = new Date(this.now().getTime() + INVITATION_TTL_DAYS * 24 * 60 * 60 * 1000);

    return this.db.transaction(async (client) => {
      const q = asQueryable(client);
      const store = await q.query<{ id: string; status: StoreStatus }>(
        "SELECT id, status FROM stores WHERE id = $1 FOR UPDATE",
        [storeId],
      );
      const row = store.rows[0];
      if (!row) throw new VelnoxError("NOT_FOUND", "store not found");
      if (row.status === "closed") throw new VelnoxError("CONFLICT", "store is closed");

      // คำเชิญเก่าที่ยังไม่ถูกรับสำหรับอีเมลนี้ถือเป็นโมฆะ
      await q.query(
        `UPDATE store_invitations SET invalidated_at = now()
          WHERE store_id = $1 AND email = $2 AND accepted_at IS NULL AND invalidated_at IS NULL`,
        [storeId, email],
      );
      const invitationId = randomUUID();
      await q.query(
        `INSERT INTO store_invitations (id, store_id, email, role, token_hash, invited_by, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [invitationId, storeId, email, role, hashToken(token), actor.userId, expiresAt.toISOString()],
      );
      await writeAudit(q, {
        actorId: actor.userId,
        action: "seller.staff_invitation_created",
        resourceType: "store_invitation",
        resourceId: invitationId,
        storeId,
        metadata: { role },
      });
      await enqueueOutbox(q, {
        type: "seller.staff_invitation_created",
        aggregateId: storeId,
        payload: {
          storeId,
          invitationId,
          recipient: email,
          role,
          invitationToken: token,
          expiresAt: expiresAt.toISOString(),
        },
      });
      // ไม่คืน plaintext token ให้ผู้เชิญ (ADR 0002 ข้อ 9)
      return { id: invitationId, email, role, expiresAt: expiresAt.toISOString() };
    });
  }

  async listInvitations(actor: Actor, storeIdInput: string): Promise<{ items: InvitationView[] }> {
    const storeId = assertUuidOrNotFound(storeIdInput, "store");
    this.rbac.assertPermission(actor, "staff.invite.store", { storeId });
    const { rows } = await this.db.query<InvitationRow>(
      `SELECT id, store_id, email, role, expires_at, accepted_at, accepted_by, invalidated_at
         FROM store_invitations
        WHERE store_id = $1
        ORDER BY created_at DESC
        LIMIT 100`,
      [storeId],
    );
    return {
      items: rows.map((row) => ({
        id: row.id,
        email: row.email,
        role: row.role,
        expiresAt: new Date(row.expires_at).toISOString(),
        acceptedAt: toIso(row.accepted_at),
        invalidatedAt: toIso(row.invalidated_at),
      })),
    };
  }

  async revokeInvitation(actor: Actor, storeIdInput: string, invitationIdInput: string): Promise<{ ok: true }> {
    const storeId = assertUuidOrNotFound(storeIdInput, "store");
    const invitationId = assertUuidOrNotFound(invitationIdInput, "invitation");
    this.rbac.assertPermission(actor, "staff.invite.store", { storeId });

    return this.db.transaction(async (client) => {
      const q = asQueryable(client);
      const result = await q.query<{ id: string }>(
        `UPDATE store_invitations SET invalidated_at = now()
          WHERE id = $1 AND store_id = $2 AND accepted_at IS NULL AND invalidated_at IS NULL
          RETURNING id`,
        [invitationId, storeId],
      );
      if ((result.rowCount ?? 0) === 0) throw new VelnoxError("NOT_FOUND", "invitation not found");
      await writeAudit(q, {
        actorId: actor.userId,
        action: "seller.staff_invitation_revoked",
        resourceType: "store_invitation",
        resourceId: invitationId,
        storeId,
      });
      return { ok: true as const };
    });
  }

  async acceptInvitation(
    actor: Actor,
    input: unknown,
  ): Promise<{ storeId: string; role: StoreRole }> {
    const body = (input ?? {}) as { token?: unknown };
    if (typeof body.token !== "string" || body.token.length < 20 || body.token.length > 256) {
      throw new VelnoxError("VALIDATION_FAILED", "invalid or expired invitation token");
    }
    const tokenHash = hashToken(body.token);

    return this.db.transaction(async (client) => {
      const q = asQueryable(client);
      const { rows } = await q.query<InvitationRow>(
        `SELECT id, store_id, email, role, expires_at, accepted_at, accepted_by, invalidated_at
           FROM store_invitations WHERE token_hash = $1 FOR UPDATE`,
        [tokenHash],
      );
      const invite = rows[0];
      const state = decideInvitation(
        invite
          ? {
              expiresAt: new Date(invite.expires_at),
              acceptedAt: invite.accepted_at,
              invalidatedAt: invite.invalidated_at,
            }
          : null,
        this.now(),
      );
      if (!invite || state !== "valid") {
        throw new VelnoxError("VALIDATION_FAILED", "invalid or expired invitation token");
      }

      const { rows: users } = await q.query<{ email: string | null; status: string }>(
        "SELECT email, status FROM users WHERE id = $1",
        [actor.userId],
      );
      const user = users[0];
      if (!user || !user.email || user.status !== "active") {
        throw new VelnoxError("FORBIDDEN", "account is not active");
      }
      if (normalizeEmail(user.email) !== normalizeEmail(invite.email)) {
        throw new VelnoxError("FORBIDDEN", "invitation is not valid for this account");
      }

      const { rows: stores } = await q.query<{ status: StoreStatus }>(
        "SELECT status FROM stores WHERE id = $1 FOR SHARE",
        [invite.store_id],
      );
      if (!stores[0] || stores[0].status === "closed") {
        throw new VelnoxError("CONFLICT", "store is closed");
      }

      // คำเชิญเปลี่ยนได้เฉพาะสมาชิกที่ไม่ใช่เจ้าของร้าน
      const { rows: existingMembers } = await q.query<{ role: string }>(
        "SELECT role FROM store_members WHERE store_id = $1 AND user_id = $2 FOR UPDATE",
        [invite.store_id, actor.userId],
      );
      if (existingMembers[0]?.role === "seller_owner") {
        throw new VelnoxError("CONFLICT", "store owner membership cannot be changed by invitation");
      }

      await q.query(
        `INSERT INTO store_members (store_id, user_id, role, invited_by)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (store_id, user_id) DO UPDATE
           SET role = EXCLUDED.role, invited_by = EXCLUDED.invited_by, revoked_at = NULL`,
        [invite.store_id, actor.userId, invite.role, actor.userId],
      );
      await q.query(
        "UPDATE store_invitations SET accepted_at = now(), accepted_by = $2 WHERE id = $1",
        [invite.id, actor.userId],
      );
      await writeAudit(q, {
        actorId: actor.userId,
        action: "seller.staff_invitation_accepted",
        resourceType: "store_invitation",
        resourceId: invite.id,
        storeId: invite.store_id,
        metadata: { role: invite.role },
      });
      await enqueueOutbox(q, {
        type: "seller.staff_invitation_accepted",
        aggregateId: invite.store_id,
        payload: { storeId: invite.store_id, userId: actor.userId, role: invite.role },
      });
      return { storeId: invite.store_id, role: invite.role };
    });
  }

  // ---------- staff management ----------

  async listStaff(
    actor: Actor,
    storeIdInput: string,
  ): Promise<{ items: Array<{ userId: string; role: StoreRole; joinedAt: string }> }> {
    const storeId = assertUuidOrNotFound(storeIdInput, "store");
    this.rbac.assertPermission(actor, "staff.invite.store", { storeId });
    const { rows } = await this.db.query<{ user_id: string; role: StoreRole; created_at: Date }>(
      `SELECT user_id, role, created_at
         FROM store_members
        WHERE store_id = $1 AND revoked_at IS NULL
        ORDER BY created_at ASC`,
      [storeId],
    );
    return {
      items: rows.map((row) => ({
        userId: row.user_id,
        role: row.role,
        joinedAt: new Date(row.created_at).toISOString(),
      })),
    };
  }

  async removeStaff(actor: Actor, storeIdInput: string, userIdInput: string): Promise<{ ok: true }> {
    const storeId = assertUuidOrNotFound(storeIdInput, "store");
    const userId = assertUuidOrNotFound(userIdInput, "user");
    this.rbac.assertPermission(actor, "staff.invite.store", { storeId });
    if (userId === actor.userId) {
      throw new VelnoxError("CONFLICT", "owner cannot remove themselves from the store");
    }

    return this.db.transaction(async (client) => {
      const q = asQueryable(client);
      const result = await q.query<{ user_id: string }>(
        `UPDATE store_members SET revoked_at = now()
          WHERE store_id = $1 AND user_id = $2 AND revoked_at IS NULL AND role <> 'seller_owner'
          RETURNING user_id`,
        [storeId, userId],
      );
      if ((result.rowCount ?? 0) === 0) throw new VelnoxError("NOT_FOUND", "staff member not found");
      await writeAudit(q, {
        actorId: actor.userId,
        action: "seller.staff_removed",
        resourceType: "store_member",
        resourceId: userId,
        storeId,
      });
      return { ok: true as const };
    });
  }
}
