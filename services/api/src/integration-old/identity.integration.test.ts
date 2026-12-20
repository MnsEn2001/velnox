import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { can } from "@velnox/business-core";
import { AuthService } from "../auth/auth.service.js";
import { RbacService } from "../auth/rbac.service.js";
import { loadConfig, type AppConfig } from "../config.js";
import { DatabaseService } from "../database/database.service.js";
import { SellerService } from "../seller/seller.service.js";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
if (!testDatabaseUrl) {
  throw new Error("TEST_DATABASE_URL is required for integration tests");
}

const consent = { termsVersion: "2026-01", privacyVersion: "2026-01" };
const password = "Correct-Horse-Battery-9!";

const ctx = {} as {
  config: AppConfig;
  db: DatabaseService;
  auth: AuthService;
  rbac: RbacService;
  seller: SellerService;
};

async function registerUser(email: string, displayName: string): Promise<string> {
  await ctx.auth.register({ email, password, displayName, consents: consent });
  const result = await ctx.db.query<{ id: string }>("SELECT id FROM users WHERE email = $1", [email]);
  const userId = result.rows[0]?.id;
  if (!userId) throw new Error("test user was not created");
  return userId;
}

async function latestInvitationToken(storeId: string): Promise<string> {
  const result = await ctx.db.query<{ payload: { invitationToken?: unknown } }>(
    `SELECT payload FROM outbox
      WHERE aggregate_id = $1 AND type = 'seller.staff_invitation_created'
      ORDER BY created_at DESC LIMIT 1`,
    [storeId],
  );
  const token = result.rows[0]?.payload.invitationToken;
  if (typeof token !== "string") throw new Error("invitation token was not enqueued");
  return token;
}

describe("identity and seller integration", () => {
  beforeAll(() => {
    ctx.config = loadConfig({
      ...process.env,
      APP_ENV: "development",
      DATABASE_URL_POOLED: testDatabaseUrl,
      GATEWAY_SERVICE_TOKEN: "integration-gateway-token-0123456789",
      JWT_SECRET: "integration-jwt-secret-0123456789abcdefghijklmnop",
    });
    ctx.db = new DatabaseService(ctx.config);
    ctx.rbac = new RbacService(ctx.db);
    ctx.auth = new AuthService(ctx.config, ctx.db);
    ctx.seller = new SellerService(ctx.db, ctx.rbac);
  });

  afterAll(async () => {
    await ctx.db?.onApplicationShutdown();
  });

  it("gives a newly registered account the buyer platform role", async () => {
    const email = `buyer-${randomUUID()}@example.test`;
    const userId = await registerUser(email, "Buyer Test");

    const actor = await ctx.rbac.loadActor(userId, false);
    expect(actor.roles).toContain("buyer");
    expect(can(actor, "cart.manage.own")).toBe(true);
  });

  it("does not let invitation acceptance overwrite a store owner membership", async () => {
    const ownerEmail = `owner-${randomUUID()}@example.test`;
    const ownerId = await registerUser(ownerEmail, "Owner Test");

    const initialActor = await ctx.rbac.loadActor(ownerId, false);
    await ctx.seller.createStore(initialActor, { name: `Test Store ${randomUUID().slice(0, 8)}` });
    const ownerActor = await ctx.rbac.loadActor(ownerId, false);

    const storeResult = await ctx.db.query<{ id: string }>(
      "SELECT id FROM stores WHERE owner_id = $1 ORDER BY created_at DESC LIMIT 1",
      [ownerId],
    );
    const storeId = storeResult.rows[0]?.id;
    if (!storeId) throw new Error("test store was not created");

    await ctx.seller.inviteStaff(ownerActor, storeId, {
      email: ownerEmail,
      role: "seller_catalog_staff",
    });
    const token = await latestInvitationToken(storeId);

    await expect(ctx.seller.acceptInvitation(ownerActor, { token })).rejects.toMatchObject({
      code: "CONFLICT",
    });

    const membership = await ctx.db.query<{ role: string }>(
      `SELECT role FROM store_members
        WHERE store_id = $1 AND user_id = $2 AND revoked_at IS NULL`,
      [storeId, ownerId],
    );
    expect(membership.rows[0]?.role).toBe("seller_owner");
  });
});
