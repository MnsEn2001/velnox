import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { can } from "@velnox/business-core";
import { AuthService } from "./auth/auth.service.js";
import { RbacService } from "./auth/rbac.service.js";
import { loadConfig, type AppConfig } from "./config.js";
import { DatabaseService } from "./database/database.service.js";
import { SellerService } from "./seller/seller.service.js";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
if (!testDatabaseUrl) {
  throw new Error("TEST_DATABASE_URL is required for integration tests");
}

const consent = { termsVersion: "2026-01", privacyVersion: "2026-01" };
const ephemeralPassword = (): string => `${randomUUID()}${randomUUID()}`;

const ctx = {} as {
  config: AppConfig;
  db: DatabaseService;
  auth: AuthService;
  rbac: RbacService;
  seller: SellerService;
};

async function registerUser(email: string, displayName: string): Promise<string> {
  await ctx.auth.register({ email, password: ephemeralPassword(), displayName, consents: consent });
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
    });
    ctx.db = new DatabaseService(ctx.config);
    ctx.rbac = new RbacService(ctx.db);
    ctx.auth = new AuthService(ctx.config, ctx.db);
    ctx.seller = new SellerService(ctx.db, ctx.rbac);
  });

  afterAll(async () => {
    await ctx.db?.onApplicationShutdown();
  });
});
