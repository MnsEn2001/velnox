import { VelnoxError } from "./errors.js";

/** Role ตาม docs/04-permissions.md — ห้ามเชื่อ role ที่มาจาก client */
export type Role =
  | "buyer"
  | "creator"
  | "seller_owner"
  | "seller_catalog_staff"
  | "seller_fulfillment_staff"
  | "support"
  | "moderator"
  | "finance_operator"
  | "finance_approver"
  | "admin_security"
  | "superadmin";

export type Permission =
  | "catalog.read.public"
  | "content.read.approved"
  | "account.manage.own"
  | "cart.manage.own"
  | "order.read.own"
  | "return.manage.own"
  | "creator.content.manage.own"
  | "creator.earnings.read.own"
  | "store.manage.own"
  | "catalog.manage.store"
  | "inventory.manage.store"
  | "order.read.store"
  | "order.manage.store"
  | "shipping.manage.store"
  | "staff.invite.store"
  | "support.case.open"
  | "order.read.masked"
  | "user.read.masked"
  | "ticket.manage"
  | "content.moderate"
  | "product.moderate"
  | "payout.propose"
  | "payout.approve"
  | "refund.propose"
  | "refund.approve"
  | "ledger.adjust"
  | "staff.role.manage"
  | "session.revoke"
  | "store.approve"
  | "audit.read";

/** สิทธิ์ของ seller staff ถูกจำกัดตาม scope ของร้านเท่านั้น */
export type StoreRole = "seller_owner" | "seller_catalog_staff" | "seller_fulfillment_staff";

export interface RoleGrant {
  role: Role;
  /** ต้องระบุเมื่อเป็น role ประเภท seller staff */
  storeId?: string;
}

export interface Actor {
  userId: string;
  grants: ReadonlyArray<RoleGrant>;
  /** ต้องเป็น true สำหรับ superadmin break-glass */
  mfaVerified?: boolean;
}

export interface ResourceRef {
  /** เจ้าของ resource เช่น buyerId หรือ creatorId */
  ownerId?: string;
  /** ร้านค้าที่ resource สังกัด — ใช้บังคับ tenant isolation */
  storeId?: string;
}

const SELLER_STAFF_PERMISSIONS: Record<StoreRole, ReadonlyArray<Permission>> = {
  seller_owner: [
    "store.manage.own",
    "catalog.manage.store",
    "inventory.manage.store",
    "order.read.store",
    "order.manage.store",
    "shipping.manage.store",
    "staff.invite.store",
  ],
  seller_catalog_staff: ["catalog.manage.store", "inventory.manage.store", "order.read.store"],
  seller_fulfillment_staff: ["order.read.store", "order.manage.store", "shipping.manage.store"],
};

/** สิทธิ์ระดับแพลตฟอร์ม (ไม่ผูกกับร้าน) */
const PLATFORM_PERMISSIONS: Record<Exclude<Role, StoreRole>, ReadonlyArray<Permission>> = {
  buyer: ["catalog.read.public", "content.read.approved", "account.manage.own", "cart.manage.own", "order.read.own", "return.manage.own"],
  creator: ["catalog.read.public", "content.read.approved", "account.manage.own", "creator.content.manage.own", "creator.earnings.read.own"],
  support: ["order.read.masked", "user.read.masked", "ticket.manage", "support.case.open", "catalog.read.public"],
  moderator: ["content.moderate", "product.moderate", "audit.read", "catalog.read.public"],
  finance_operator: ["payout.propose", "refund.propose", "order.read.masked", "audit.read"],
  finance_approver: ["payout.approve", "refund.approve", "order.read.masked", "audit.read"],
  admin_security: ["staff.role.manage", "session.revoke", "audit.read", "user.read.masked"],
  superadmin: ["staff.role.manage", "session.revoke", "audit.read", "user.read.masked", "store.approve", "payout.propose", "payout.approve", "refund.propose", "refund.approve"],
};

/** สิทธิ์ที่ "owns own" ต้องตรวจ ownerId ของ resource ให้ตรงกับผู้เรียก */
const OWNER_SCOPED: ReadonlySet<Permission> = new Set<Permission>([
  "account.manage.own",
  "cart.manage.own",
  "order.read.own",
  "return.manage.own",
  "creator.content.manage.own",
  "creator.earnings.read.own",
]);

const STORE_SCOPED: ReadonlySet<Permission> = new Set<Permission>([
  "store.manage.own",
  "catalog.manage.store",
  "inventory.manage.store",
  "order.read.store",
  "order.manage.store",
  "shipping.manage.store",
  "staff.invite.store",
]);

export function isStoreRole(role: Role): role is StoreRole {
  return role === "seller_owner" || role === "seller_catalog_staff" || role === "seller_fulfillment_staff";
}

/** รวมสิทธิ์ทั้งหมดที่ actor ได้รับ (deduplicated) — ไม่สนใจ scope */
export function effectivePermissions(actor: Actor): Permission[] {
  const set = new Set<Permission>();
  for (const grant of actor.grants) {
    if (grant.role === "superadmin") {
      // break-glass ต้องผ่าน MFA เสมอ ไม่มีข้อยกเว้น
      if (actor.mfaVerified !== true) continue;
      for (const p of PLATFORM_PERMISSIONS.superadmin) set.add(p);
      continue;
    }
    if (isStoreRole(grant.role)) {
      if (!grant.storeId) continue;
      for (const p of SELLER_STAFF_PERMISSIONS[grant.role]) set.add(p);
      continue;
    }
    for (const p of PLATFORM_PERMISSIONS[grant.role]) set.add(p);
  }
  return [...set];
}

/**
 * ตรวจสิทธิ์แบบ deny-by-default
 * - seller staff: ต้องมี grant ของ role นั้นผูกกับ resource.storeId ตรงกันเท่านั้น
 * - permission แบบ own: ต้องมี resource.ownerId ตรงกับ actor.userId
 */
export function can(actor: Actor, permission: Permission, resource: ResourceRef = {}): boolean {
  for (const grant of actor.grants) {
    if (OWNER_SCOPED.has(permission)) {
      if (!resource.ownerId || resource.ownerId !== actor.userId) continue;
      if (isStoreRole(grant.role)) continue;
      if (!PLATFORM_PERMISSIONS[grant.role].includes(permission)) continue;
      if (grant.role === "superadmin" && actor.mfaVerified !== true) continue;
      return true;
    }

    if (STORE_SCOPED.has(permission)) {
      if (!isStoreRole(grant.role)) continue;
      if (!grant.storeId || !resource.storeId || grant.storeId !== resource.storeId) continue;
      if (SELLER_STAFF_PERMISSIONS[grant.role].includes(permission)) return true;
      continue;
    }

    if (isStoreRole(grant.role)) continue;
    if (grant.role === "superadmin" && actor.mfaVerified !== true) continue;
    if (PLATFORM_PERMISSIONS[grant.role].includes(permission)) return true;
  }
  return false;
}

export function assertCan(actor: Actor, permission: Permission, resource: ResourceRef = {}): void {
  if (!can(actor, permission, resource)) {
    throw new VelnoxError("FORBIDDEN", `missing permission ${permission}`);
  }
}

/** แยกหน้าที่: ผู้อนุมัติต้องไม่ใช่ผู้สร้างรายการ และต้องมีสิทธิ์ approve จริง */
export function canApproveFinanceItem(
  actor: Actor,
  item: { createdBy: string; storeId?: string },
  approvePermission: "payout.approve" | "refund.approve",
): boolean {
  if (actor.userId === item.createdBy) return false;
  const superadminOk = actor.grants.some((g) => g.role === "superadmin") && actor.mfaVerified === true;
  if (superadminOk) return true;
  return can(actor, approvePermission, { storeId: item.storeId });
}

/** Superadmin ต้องมี MFA และระบุเหตุผลทุกครั้ง (break-glass) */
export function assertBreakGlass(actor: Actor, reason: string | undefined): void {
  const hasSuperadmin = actor.grants.some((g) => g.role === "superadmin");
  if (!hasSuperadmin) return;
  if (actor.mfaVerified !== true) {
    throw new VelnoxError("FORBIDDEN", "superadmin requires MFA");
  }
  if (!reason || reason.trim().length < 8) {
    throw new VelnoxError("VALIDATION_FAILED", "superadmin action requires a recorded reason");
  }
}
