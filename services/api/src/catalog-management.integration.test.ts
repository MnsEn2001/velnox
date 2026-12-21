import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor } from "@velnox/business-core";
import { CatalogManagementService } from "./catalog/catalog-management.service.js";
import { CatalogService } from "./catalog/catalog.service.js";
import { openContext, type Context } from "./db-context.js";

const [owner,bystander,moderator,otherStore,store] = Array.from({length:5},()=>randomUUID()) as [string,string,string,string,string];
const label = "Каталог ขายทดสอบ " + randomUUID();
const form = {title:label,description:"draft",category:"home",variants:[{sku:"ONE",priceSatang:17000,stock:2}]};
let ctx:Context, catalog:CatalogManagementService, pub:CatalogService, seller:Actor, outsider:Actor, mod:Actor;
beforeAll(async()=>{
  ctx=await openContext();
  catalog=new CatalogManagementService(ctx.db,ctx.rbac);
  pub=new CatalogService(ctx.db);
  for(const id of [owner,bystander,moderator]) await ctx.db.query("INSERT INTO users (id,email) VALUES ($1,$2)",[id,id+"@example.test"]);
  await ctx.db.query("INSERT INTO stores(id,owner_id,name,status) VALUES($1,$3,'Catalog Shop','approved'),($2,$4,'Other Shop','approved')",[store,otherStore,owner,bystander]);
  await ctx.db.query("INSERT INTO store_members(store_id,user_id,role) VALUES($1,$3,'seller_owner'),($2,$4,'seller_owner')",[store,otherStore,owner,bystander]);
  await ctx.db.query("INSERT INTO user_roles(user_id,role) VALUES ($1,'moderator')",[moderator]);
  seller=await ctx.rbac.loadActor(owner,false); outsider=await ctx.rbac.loadActor(bystander,false); mod=await ctx.rbac.loadActor(moderator,true);
});
// Test databases are disposable; audit_log is append-only by design.
afterAll(async()=>{ if(ctx) await ctx.db.onApplicationShutdown(); });

describe("seller draft and company moderation",()=>{
  it("creates a private draft, protects access, and validates price and variants",async()=>{
    const p=await catalog.create(seller,store,form);
    expect(p.status).toBe("draft");
    await expect(pub.get(p.id)).rejects.toMatchObject({status:404});
    await expect(catalog.list(outsider,store)).rejects.toMatchObject({code:"FORBIDDEN"});
    await expect(catalog.get(outsider,otherStore,p.id)).rejects.toMatchObject({code:"NOT_FOUND"});
    await expect(catalog.update(outsider,otherStore,p.id,{title:"block me"})).rejects.toMatchObject({code:"NOT_FOUND"});
    await expect(catalog.create(seller,store,{...form,status:"published"})).rejects.toMatchObject({code:"VALIDATION_FAILED"});
    await expect(catalog.updateVariant(seller,store,p.id,p.variants[0]!.id,{priceSatang:1.5,stock:1})).rejects.toMatchObject({code:"VALIDATION_FAILED"});
    await expect(catalog.updateVariant(seller,store,p.id,p.variants[0]!.id,{priceSatang:20000,stock:0})).resolves.toMatchObject({priceSatang:20000,stock:0});
  });
  it("enforces MFA and serializes review, with one approval audit and an outbox event",async()=>{
    const p=await catalog.create(seller,store,form);
    await catalog.submit(seller,store,p.id);
    await expect(catalog.update(seller,store,p.id,{title:"late edit"})).rejects.toMatchObject({code:"CONFLICT"});
    await expect(catalog.queue({...mod,mfaVerified:false})).rejects.toMatchObject({code:"FORBIDDEN"});
    await expect(catalog.moderationDetail(mod,p.id)).resolves.toMatchObject({variants:[{priceSatang:17000}]});
    const review={action:"approve",reason:"Confirmed listing policy"};
    const outcomes=await Promise.allSettled([catalog.review(mod,p.id,review),catalog.review(mod,p.id,review)]);
    expect(outcomes.filter(x=>x.status==="fulfilled")).toHaveLength(1);
    expect(outcomes.filter(x=>x.status==="rejected")).toHaveLength(1);
    expect(await pub.get(p.id)).toMatchObject({id:p.id,priceSatang:17000});
    const event=await ctx.db.query<{audit:number,events:number}>(`
      SELECT (SELECT count(*)::int FROM audit_log WHERE resource_id=$1::text AND action='admin.product_approved') audit,
             (SELECT count(*)::int FROM outbox WHERE aggregate_id=$1::text::uuid AND type='admin.product_approved') events
    `,[p.id]);
    expect(event.rows[0]).toEqual({audit:1,events:1});
  });
  it("can reject to private draft, then resubmit; a reviewer cannot review their own store",async()=>{
    const p=await catalog.create(seller,store,form);
    await catalog.submit(seller,store,p.id);
    await ctx.db.query("INSERT INTO store_members(store_id,user_id,role) VALUES($1,$2,'seller_catalog_staff')",[store,moderator]);
    const reject={action:"reject",reason:"Missing product information"};
    try { await expect(catalog.review(mod,p.id,reject)).rejects.toMatchObject({code:"FORBIDDEN"}); }
    finally { await ctx.db.query("DELETE FROM store_members WHERE store_id=$1 AND user_id=$2",[store,moderator]); }
    await expect(catalog.review(mod,p.id,reject)).resolves.toMatchObject({status:"draft"});
    await expect(pub.get(p.id)).rejects.toMatchObject({status:404});
    await expect(catalog.update(seller,store,p.id,{title:"Revised text"})).resolves.toMatchObject({title:"Revised text"});
    await expect(catalog.submit(seller,store,p.id)).resolves.toMatchObject({status:"review"});
  });
  it("rejects writes from a stale cached seller grant and from a non-approved store",async()=>{
    await ctx.db.query("UPDATE store_members SET revoked_at=now() WHERE store_id=$1 AND user_id=$2",[store,owner]);
    try { await expect(catalog.create(seller,store,form)).rejects.toMatchObject({code:"FORBIDDEN"}); }
    finally { await ctx.db.query("UPDATE store_members SET revoked_at=NULL WHERE store_id=$1 AND user_id=$2",[store,owner]); }
    await ctx.db.query("UPDATE stores SET status='suspended' WHERE id=$1",[store]);
    try { await expect(catalog.create(seller,store,form)).rejects.toMatchObject({code:"CONFLICT"}); }
    finally { await ctx.db.query("UPDATE stores SET status='approved' WHERE id=$1",[store]); }
  });
});
