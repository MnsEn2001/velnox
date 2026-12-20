import { describe, expect, it } from "vitest";
import { assertBreakGlass, can, canApproveFinanceItem, effectivePermissions, type Actor } from "./permissions.js";

const buyer: Actor = { userId: "u-buyer", grants: [{ role: "buyer" }] };
const catalogStaff: Actor = { userId: "u-staff", grants: [{ role: "seller_catalog_staff", storeId: "s-1" }] };
const owner: Actor = { userId: "u-owner", grants: [{ role: "seller_owner", storeId: "s-1" }] };
const support: Actor = { userId: "u-support", grants: [{ role: "support" }] };
const moderator: Actor = { userId: "u-mod", grants: [{ role: "moderator" }] };
const financeOp: Actor = { userId: "u-fin-op", grants: [{ role: "finance_operator" }] };
const financeApprover: Actor = { userId: "u-fin-ap", grants: [{ role: "finance_approver" }] };
const superadminNoMfa: Actor = { userId: "u-super", grants: [{ role: "superadmin" }] };

describe("rbac deny by default", () => {
  it("denies unknown permission and missing grant", () => {
    expect(can(buyer, "order.read.own", { ownerId: "u-buyer" })).toBe(true);
    expect(can(buyer, "order.read.own", { ownerId: "u-other" })).toBe(false);
    expect(can(buyer, "store.manage.own", { storeId: "s-1" })).toBe(false);
    expect(effectivePermissions({ userId: "x", grants: [] })).toEqual([]);
  });

  it("keeps seller staff inside their own store (cross-tenant denial)", () => {
    expect(can(catalogStaff, "catalog.manage.store", { storeId: "s-1" })).toBe(true);
    expect(can(catalogStaff, "catalog.manage.store", { storeId: "s-2" })).toBe(false);
    expect(can(catalogStaff, "catalog.manage.store")).toBe(false);
    expect(can(owner, "store.manage.own", { storeId: "s-1" })).toBe(true);
    expect(can(owner, "store.manage.own", { storeId: "s-2" })).toBe(false);
  });

  it("never gives payout rights to catalog staff, support or moderator", () => {
    for (const actor of [catalogStaff, support, moderator, buyer]) {
      expect(can(actor, "payout.propose")).toBe(false);
      expect(can(actor, "payout.approve")).toBe(false);
      expect(can(actor, "ledger.adjust")).toBe(false);
    }
  });

  it("separates finance operator and approver duties", () => {
    expect(can(financeOp, "payout.propose")).toBe(true);
    expect(can(financeOp, "payout.approve")).toBe(false);
    expect(can(financeApprover, "payout.approve")).toBe(true);
    expect(can(financeApprover, "payout.propose")).toBe(false);
    expect(canApproveFinanceItem(financeApprover, { createdBy: "u-fin-op" }, "payout.approve")).toBe(true);
    expect(canApproveFinanceItem(financeApprover, { createdBy: "u-fin-ap" }, "payout.approve")).toBe(false);
  });

  it("requires MFA and reason for superadmin break-glass", () => {
    expect(effectivePermissions(superadminNoMfa)).toEqual([]);
    expect(can(superadminNoMfa, "store.approve")).toBe(false);
    const withMfa: Actor = { ...superadminNoMfa, mfaVerified: true };
    expect(can(withMfa, "store.approve")).toBe(true);
    expect(() => assertBreakGlass(superadminNoMfa, "incident-123")).toThrow();
    expect(() => assertBreakGlass(withMfa, "short")).toThrow();
    expect(() => assertBreakGlass(withMfa, "incident-1234 review")).not.toThrow();
  });
});
