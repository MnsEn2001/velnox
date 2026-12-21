import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { can } from "@velnox/business-core";
import { openContext, type Context } from "./db-context.js";
import { registerUser } from "./db-fixtures.js";

describe("registered buyer role", () => {
  let ctx: Context;

  beforeAll(async () => {
    ctx = await openContext();
  });

  afterAll(async () => {
    await ctx.db.onApplicationShutdown();
  });

  it("gives a newly registered account the buyer platform role", async () => {
    const userId = await registerUser(ctx, `buyer-${randomUUID()}@example.test`, "Buyer Test");
    const actor = await ctx.rbac.loadActor(userId, false);
    expect(actor.grants).toContainEqual({ role: "buyer" });
    expect(can(actor, "cart.manage.own", { ownerId: userId })).toBe(true);
    expect(can(actor, "cart.manage.own", { ownerId: randomUUID() })).toBe(false);
    expect(can(actor, "cart.manage.own")).toBe(false);
  });
});
