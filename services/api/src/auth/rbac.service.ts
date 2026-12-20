import { Injectable } from "@nestjs/common";
import {
  assertCan,
  isStoreRole,
  type Actor,
  type Permission,
  type ResourceRef,
  type Role,
  type RoleGrant,
  type StoreRole,
} from "@velnox/business-core";
import { DatabaseService } from "../database/database.service.js";

const PLATFORM_ROLES: ReadonlyArray<string> = [
  "buyer",
  "creator",
  "support",
  "moderator",
  "finance_operator",
  "finance_approver",
  "admin_security",
  "superadmin",
];

function isPlatformRole(value: string): value is Role {
  return PLATFORM_ROLES.includes(value);
}

/**
 * โหลด role/grants จาก DB ทุก request (ADR 0002 ข้อ 10) — ห้ามเชื่อ role ที่ client ส่งมา
 * platform roles มาจาก user_roles, store roles มาจาก store_members ที่ยังไม่ถูกเพิกถอน
 */
@Injectable()
export class RbacService {
  constructor(private readonly db: DatabaseService) {}

  async loadActor(userId: string, mfaVerified: boolean): Promise<Actor> {
    const [roleRows, memberRows] = await Promise.all([
      this.db.query<{ role: string }>("SELECT role FROM user_roles WHERE user_id = $1 AND revoked_at IS NULL", [userId]),
      this.db.query<{ role: string; store_id: string }>(
        `SELECT sm.role, sm.store_id
           FROM store_members sm
           JOIN stores st ON st.id = sm.store_id
          WHERE sm.user_id = $1 AND sm.revoked_at IS NULL`,
        [userId],
      ),
    ]);

    const grants: RoleGrant[] = [];
    for (const row of roleRows.rows) {
      if (isPlatformRole(row.role)) grants.push({ role: row.role });
    }
    for (const row of memberRows.rows) {
      if (isStoreRole(row.role as StoreRole)) {
        grants.push({ role: row.role as StoreRole, storeId: row.store_id });
      }
    }
    return { userId, grants, mfaVerified };
  }

  assertPermission(actor: Actor, permission: Permission, resource: ResourceRef = {}): void {
    assertCan(actor, permission, resource);
  }
}
