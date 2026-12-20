import { randomUUID } from "node:crypto";
import type { Context } from "./db-context.js";

const consent = { termsVersion: "2026-01", privacyVersion: "2026-01" };

export async function registerUser(ctx: Context, email: string, displayName: string): Promise<string> {
  await ctx.auth.register({
    email,
    password: `${randomUUID()}${randomUUID()}`,
    displayName,
    consents: consent,
  });
  const result = await ctx.db.query<{ id: string }>("SELECT id FROM users WHERE email = $1", [email]);
  const userId = result.rows[0]?.id;
  if (!userId) throw new Error("test user was not created");
  return userId;
}

export async function invitationToken(ctx: Context, storeId: string): Promise<string> {
  const result = await ctx.db.query<{ payload: { invitationToken?: unknown } }>(
    "SELECT payload FROM outbox WHERE aggregate_id = $1 AND type = 'seller.staff_invitation_created' ORDER BY created_at DESC LIMIT 1",
    [storeId],
  );
  const token = result.rows[0]?.payload.invitationToken;
  if (typeof token !== "string") throw new Error("invitation token was not enqueued");
  return token;
}
