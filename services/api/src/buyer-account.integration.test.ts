import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor } from "@velnox/business-core";
import { openContext, type Context } from "./db-context.js";
import { BuyerAccountService } from "./buyer-account/buyer-account.service.js";

let ctx:Context, service:BuyerAccountService, buyer:Actor, other:Actor, noBuyer:Actor;
const address={label:"บ้าน",recipient:"ผู้รับทดสอบ",line:"99 ซอยทดสอบ",district:"บางรัก",
  province:"กรุงเทพมหานคร",postalCode:"10500",isDefault:false};
beforeAll(async()=>{
  ctx=await openContext();service=new BuyerAccountService(ctx.db);
  const actor=async (role:"buyer"|"moderator")=>{
    const id=randomUUID();
    await ctx.db.query("INSERT INTO public.users(id,email) VALUES($1,$2)",[id,id+"@example.invalid"]);
    await ctx.db.query("INSERT INTO public.user_roles(user_id,role) VALUES($1,$2)",[id,role]);
    return ctx.rbac.loadActor(id,false);
  };
  [buyer,other,noBuyer]=await Promise.all([actor("buyer"),actor("buyer"),actor("moderator")]);
});
afterAll(async()=>{if(ctx)await ctx.db.onApplicationShutdown();});

describe("buyer profile and address book on PostgreSQL",()=>{
  it("stores buyer preferences without exposing private identity fields or accepting arbitrary styles",async()=>{
    const requested={displayName:"ผู้ซื้อทดสอบ",avatarStyle:"leaf",coverStyle:"sky"};
    const saved=await service.updateProfile(buyer,requested);
    expect(saved.profile).toMatchObject(requested);
    expect(saved.profile).not.toHaveProperty("passwordHash");
    expect(await service.get(buyer)).toEqual(saved);
    await expect(service.updateProfile(buyer,{...requested,coverStyle:"https://other.invalid"})).rejects.toMatchObject({code:"VALIDATION_FAILED"});
    await expect(service.get(noBuyer)).rejects.toMatchObject({code:"FORBIDDEN"});
  });
  it("blocks cross-buyer updates/deletes and does not leak other addresses",async()=>{
    const saved=await service.upsertAddress(buyer,address);
    const id=String(saved.addresses[0]?.id);
    expect(saved.addresses[0]?.isDefault).toBe(true);
    expect((await service.get(other)).addresses).toEqual([]);
    await expect(service.upsertAddress(other,address,id)).rejects.toMatchObject({code:"NOT_FOUND"});
    await expect(service.removeAddress(other,id)).rejects.toMatchObject({code:"NOT_FOUND"});
    await expect(service.upsertAddress(buyer,{...address,buyerId:other.userId})).rejects.toMatchObject({code:"VALIDATION_FAILED"});
  });
  it("serializes inserts, enforces the cap and replaces the single default after deletion",async()=>{
    const writes=await Promise.allSettled(Array.from({length:14},(_,n)=>service.upsertAddress(other,{...address,label:"Address "+n,isDefault:true})));
    expect(writes.filter(w=>w.status==="fulfilled")).toHaveLength(10);
    const book=(await service.get(other)).addresses;
    expect(book).toHaveLength(10);
    const defaults=book.filter(a=>a.isDefault);
    expect(defaults).toHaveLength(1);
    const deleted=await service.removeAddress(other,String(defaults[0]?.id));
    expect(deleted.addresses).toHaveLength(9);
    expect(deleted.addresses.filter(a=>a.isDefault)).toHaveLength(1);
  });
});
