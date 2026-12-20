import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openContext, type Context } from "./db-context.js";
import { invitationToken, registerUser } from "./db-fixtures.js";

describe("store invitation owner guard", () => {
  let ctx: Context;

  beforeAll(async () => {
    ctx = await openContext();
  });

  afterAll(async () => {
    await ctx.db.onApplicationShutdown();
  });

  it("does not let invitation acceptance overwrite a store owner membership", async () => {
    const email = `owner-${randomUUID()}@example.test`;
    const userId = await registerUser(ctx, email, "Owner Test");
    const initial = await ctx.rbac.loadActor(userId, false);
    const store = await ctx.seller.createStore(initial, { name: `Test Store ${randomUUID().slice(0, 8)}` });
    const actor = await ctx.rbac.loadActor(userId, false);

    await ctx.seller.inviteStaff(actor, store.id, { email, role: "seller_catalog_staff" });
    const token = await invitationToken(ctx, store.id);
    await expect(ctx.seller.acceptInvitation(actor, { token })).rejects.toMatchObject({ code: "CONFLICT" });

    const membership = await ctx.db.query<{ role: string }>(
      "SELECT role FROM store_members WHERE store_id = $1 AND user_id = $2 AND revoked_at IS NULL",
      [store.id, userId],
    );
    expect(membership.rows[0]?.role).toBe("seller_owner");
  });
});
