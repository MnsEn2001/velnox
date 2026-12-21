import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor } from "@velnox/business-core";
import { AdminService } from "./admin/admin.service.js";
import { openContext, type Context } from "./db-context.js";

describe("Company store review", () => {
  let ctx: Context;
  let admin: AdminService;
  let owner: Actor, reviewer: Actor, noMfa: Actor, revoked: Actor;
  const [ownerId, reviewerId, revokedId] = Array.from({length: 3}, () => randomUUID()) as [string, string, string];

  beforeAll(async () => {
    ctx = await openContext();
    admin = new AdminService(ctx.db, ctx.rbac);
    for (const id of [ownerId, reviewerId, revokedId]) {
      await ctx.db.query("INSERT INTO users(id,email) VALUES ($1,$2)", [id, id+"@example.test"]);
    }
    await ctx.db.query("INSERT INTO user_roles(user_id,role) VALUES ($1,'superadmin'),($2,'superadmin')", [reviewerId, revokedId]);
    owner = await ctx.rbac.loadActor(ownerId, false);
    reviewer = await ctx.rbac.loadActor(reviewerId, true);
    noMfa = await ctx.rbac.loadActor(reviewerId, false);
    revoked = await ctx.rbac.loadActor(revokedId, true);
    await ctx.db.query("UPDATE user_roles SET revoked_at=now() WHERE user_id=$1 AND role='superadmin'", [revokedId]);
  });

  afterAll(async () => {
    await ctx?.db.onApplicationShutdown();
  });

  it("denies regular, non-MFA and revoked reviewers before returning data", async () => {
    for (const actor of [owner, noMfa, revoked]) {
      await expect(admin.pendingStores(actor)).rejects.toMatchObject({code: "FORBIDDEN"});
    }
    await expect(admin.pendingStores(reviewer, ["bad"])).rejects.toMatchObject({code: "VALIDATION_FAILED"});
  });

  it("lists only pending requests without owner details, resists stale decisions and records the reason", async () => {
    const fixture = await ctx.seller.createStore(owner, {name:"QA pending store",description:"QA store description"});
    await expect(admin.reviewStore(reviewer, fixture.id, "approve", {reason:"Not submitted",reviewVersion:fixture.id})).rejects.toMatchObject({code:"CONFLICT"});
    const actingOwner = await ctx.rbac.loadActor(ownerId, false);
    const submitted = await ctx.seller.submitStore(actingOwner, fixture.id);
    expect(submitted.canSell).toBe(false);
    const self = await ctx.seller.createStore(reviewer, {name:"Reviewer owns this store"});
    const actingReviewer = await ctx.rbac.loadActor(reviewerId, true);
    await ctx.seller.submitStore(actingReviewer, self.id);
    await expect(admin.reviewStore(actingReviewer, self.id, "approve", {reason:"Attempt to approve own store",reviewVersion:self.id})).rejects.toMatchObject({code:"FORBIDDEN"});

    const queue = await admin.pendingStores(reviewer);
    const queued=queue.items.find(row=>row.id===fixture.id);
    expect(queued).toEqual({
      id:fixture.id,name:fixture.name,description:fixture.description,status:"pending",submittedAt:submitted.submittedAt,
      reviewVersion:expect.stringMatching(/^[0-9a-f-]{36}$/),
    });
    const reviewVersion=queued!.reviewVersion;
    expect(queue.items.some(row=>row.id===self.id)).toBe(false);
    await expect(admin.reviewStore(noMfa, fixture.id, "approve", {reason:"MFA is missing",reviewVersion})).rejects.toMatchObject({code:"FORBIDDEN"});
    await expect(admin.reviewStore(revoked, fixture.id, "approve", {reason:"Role revoked after load",reviewVersion})).rejects.toMatchObject({code:"FORBIDDEN"});
    await expect(admin.reviewStore(reviewer, fixture.id, "approve", {reason:"short",reviewVersion})).rejects.toMatchObject({code:"VALIDATION_FAILED"});
    await expect(admin.reviewStore(reviewer, fixture.id, "reinstate", {reason:"Pending is not suspended"})).rejects.toMatchObject({code:"CONFLICT"});
    await expect(admin.reviewStore(reviewer, fixture.id, "approve", {reason:"Missing queue version"})).rejects.toMatchObject({code:"VALIDATION_FAILED"});
    await admin.reviewStore(reviewer, fixture.id, "reject", {reason:"Please resubmit the store details",reviewVersion});
    await ctx.seller.submitStore(actingOwner, fixture.id);
    const resubmitted=(await admin.pendingStores(reviewer)).items.find(row=>row.id===fixture.id);
    expect(resubmitted?.reviewVersion).not.toBe(reviewVersion);
    await expect(admin.reviewStore(reviewer, fixture.id, "approve", {reason:"Attempt from stale browser",reviewVersion})).rejects.toMatchObject({code:"CONFLICT"});
    const reason = "Confirmed applicant and store details";
    const decisions = await Promise.allSettled([
      admin.reviewStore(reviewer, fixture.id, "approve", {reason,reviewVersion:resubmitted!.reviewVersion}),
      admin.reviewStore(reviewer, fixture.id, "approve", {reason,reviewVersion:resubmitted!.reviewVersion}),
    ]);
    expect(decisions.filter(item=>item.status==="fulfilled")).toEqual([{status:"fulfilled",value:expect.objectContaining({status:"approved",canSell:true,decisionReason:reason})}]);
    expect(decisions.filter(item=>item.status==="rejected")).toEqual([{status:"rejected",reason:expect.objectContaining({code:"CONFLICT"})}]);
    expect((await admin.pendingStores(reviewer)).items.some(row=>row.id===fixture.id)).toBe(false);
    const outbox = await ctx.db.query("SELECT 1 FROM outbox WHERE aggregate_id=$1 AND type='seller.store_approved'", [fixture.id]);
    expect(outbox.rowCount).toBe(1);
  });

  it("pages oldest requests first and can continue when the last row was just reviewed", async () => {
    const fixtures = Array.from({length:51}, () => randomUUID());
    await ctx.db.query(
      `INSERT INTO stores(id,owner_id,name,status,submitted_at)
       SELECT id,$2,'QA queue fixture','pending',TIMESTAMPTZ '2000-01-01 UTC' + ordinality * INTERVAL '1 second'
         FROM unnest($1::uuid[]) WITH ORDINALITY AS candidate(id,ordinality)`, [fixtures, ownerId],
    );
    try {
      const first=await admin.pendingStores(reviewer);
      expect(first.items.map(row=>row.id)).toEqual(fixtures.slice(0,50));
      expect(first.nextCursor).toBe(fixtures[49]);
      await admin.reviewStore(reviewer,fixtures[49]!,"reject",{reason:"QA reviews page anchor",reviewVersion:first.items[49]?.reviewVersion});
      const second=await admin.pendingStores(reviewer,first.nextCursor);
      expect(second.items[0]?.id).toBe(fixtures[50]);
      expect(second.items.some(row=>row.id===first.nextCursor)).toBe(false);
    } finally {
      await ctx.db.query("UPDATE stores SET status='closed' WHERE id=ANY($1::uuid[])",[fixtures]);
    }
  });
});
