import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor } from "@velnox/business-core";
import { AuditService } from "./admin/audit.service.js";
import { openContext, type Context } from "./db-context.js";

describe("Center moderation history", () => {
  let ctx: Context;
  let service: AuditService;
  let moderator: Actor;
  let beforeMfa: Actor;
  let buyer: Actor;
  const target = randomUUID();
  const ids = Array.from({length:26}, () => randomUUID());

  beforeAll(async () => {
    ctx = await openContext();
    service = new AuditService(ctx.db,ctx.rbac);
    const modId = randomUUID(), buyerId = randomUUID();
    await ctx.db.query("INSERT INTO users(id,email) VALUES ($1,$2),($3,$4)",
      [modId,modId+"@example.test",buyerId,buyerId+"@example.test"]);
    await ctx.db.query("INSERT INTO user_roles(user_id,role) VALUES ($1,'moderator'),($2,'buyer')", [modId,buyerId]);
    moderator = await ctx.rbac.loadActor(modId,true);
    beforeMfa = await ctx.rbac.loadActor(modId,false);
    buyer = await ctx.rbac.loadActor(buyerId,true);
    await ctx.db.query(
      `INSERT INTO audit_log(id,actor_id,action,resource_type,resource_id,reason,metadata,created_at)
       SELECT id,$2,'admin.product_approved','product',$3,'private@example.test','{"private":true}',
              TIMESTAMPTZ '2001-01-01 UTC' + ordinal * INTERVAL '1 second'
         FROM unnest($1::uuid[]) WITH ORDINALITY AS entries(id,ordinal)`, [ids,modId,target]);
    await ctx.db.query(
      "INSERT INTO audit_log(id,action,resource_type,resource_id) VALUES ($1,'account.secret_event','product',$2)",
      [randomUUID(),target]);
  });

  afterAll(async () => { await ctx?.db.onApplicationShutdown(); });

  it("denies a buyer and a moderator without confirmed MFA", async () => {
    for (const actor of [buyer,beforeMfa]) await expect(service.moderationHistory(actor,{})).rejects.toMatchObject({code:"FORBIDDEN"});
  });

  it("returns persisted moderation rows only, omitting private actor and payload columns", async () => {
    const first = await service.moderationHistory(moderator,{reference:target,entity:"product"});
    expect(first.items.map(row=>row.id)).toEqual([...ids].reverse().slice(0,25));
    expect(first.items[0]).toEqual({id:ids[25],action:"admin.product_approved",entity:"product",reference:target,createdAt:"2001-01-01T00:00:26.000Z"});
    expect(first.nextCursor).toBe(ids[1]);
    const second = await service.moderationHistory(moderator,{reference:target,entity:"product",cursor:first.nextCursor});
    expect(second.items.map(row=>row.id)).toEqual([ids[0]]);
    expect(second.nextCursor).toBe(null);
  });

  it("validates query inputs and keeps an anchor scoped to its selected filters", async () => {
    await expect(service.moderationHistory(moderator,{action:"account.secret_event"})).rejects.toMatchObject({code:"VALIDATION_FAILED"});
    await expect(service.moderationHistory(moderator,{cursor:["invalid"]})).rejects.toMatchObject({code:"VALIDATION_FAILED"});
    await expect(service.moderationHistory(moderator,{reference:"name@example.test"})).rejects.toMatchObject({code:"VALIDATION_FAILED"});
    expect(await service.moderationHistory(moderator,{entity:"store",cursor:ids[1]})).toEqual({items:[],nextCursor:null});
  });
});
