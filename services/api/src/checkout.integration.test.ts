import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor } from "@velnox/business-core";
import { BuyerAccountService } from "./buyer-account/buyer-account.service.js";
import { CartService } from "./cart/cart.service.js";
import { CheckoutService } from "./checkout/checkout.service.js";
import { loadConfig } from "./config.js";
import { openContext, type Context } from "./db-context.js";

let ctx: Context, cart: CartService, checkout: CheckoutService;
let first: Actor, second: Actor, outsider: Actor;
const buyerA = randomUUID(), buyerB = randomUUID(), moderator = randomUUID();
const storeA = randomUUID(), storeB = randomUUID();
const productA = randomUUID(), productB = randomUUID();
const variantA = randomUUID(), variantB = randomUUID();
const rates = [
  {offerId:"slow", carrierName:"QA Carrier",serviceName:"Ground",priceSatang:1525,postalPrefix:"10"},
  {offerId:"fast", carrierName:"QA Carrier 2",serviceName:"Express",priceSatang:3000,postalPrefix:"10"},
];
const quoteBody = {postalCode:"10110"};
const choice = {selections:[{storeId:storeA,offerId:"slow"},{storeId:storeB,offerId:"fast"}]};

beforeAll(async () => {
  ctx = await openContext();
  cart = new CartService(ctx.db,ctx.rbac);
  checkout = service();
  await ctx.db.query("INSERT INTO users(id,email) VALUES ($1,$4),($2,$5),($3,$6)",[
    buyerA,buyerB,moderator,...[buyerA,buyerB,moderator].map(id=>id+"@example.test"),
  ]);
  await ctx.db.query("INSERT INTO user_roles(user_id,role) VALUES ($1,'buyer'),($2,'buyer'),($3,'moderator')",[buyerA,buyerB,moderator]);
  await ctx.db.query("INSERT INTO stores(id,owner_id,name,status) VALUES ($1,$3,'Store A','approved'),($2,$3,'Store B','approved')",[storeA,storeB,moderator]);
  await ctx.db.query("INSERT INTO products(id,store_id,title,status) VALUES ($1,$3,'A','published'),($2,$4,'B','published')",[productA,productB,storeA,storeB]);
  await ctx.db.query("INSERT INTO variants(id,product_id,sku,price_satang,stock) VALUES ($1,$3,'A',10025,10),($2,$4,'B',20000,10)",[variantA,variantB,productA,productB]);
  first = await ctx.rbac.loadActor(buyerA,false);
  second = await ctx.rbac.loadActor(buyerB,false);
  outsider = await ctx.rbac.loadActor(moderator,true);
  await cart.put(first,variantA,{quantity:1});
  await cart.put(first,variantB,{quantity:1});
});

afterAll(async () => {if (ctx) await ctx.db.onApplicationShutdown();});

function service(env="staging", config: string | null = JSON.stringify(rates)) {
  const cfg = loadConfig({
    ...process.env, APP_ENV:env, DATABASE_URL_POOLED:process.env.TEST_DATABASE_URL,
    MFA_ENCRYPTION_KEY:"checkout-test-local-only-32-bytes-key",
    CHECKOUT_STAGING_SHIPPING_OFFERS: config ?? undefined,
  });
  return new CheckoutService(cfg,ctx.db,ctx.rbac);
}

describe("staging-only PostgreSQL checkout quote", () => {
  it("persists distinct buyer-chosen carriers per shop and rounds the combined quote once", async () => {
    const q = await checkout.create(first,quoteBody);
    expect(q).toMatchObject({status:"open",currency:"THB",subtotalSatang:30025});
    expect(q.shipments).toHaveLength(2);
    expect(q.shipments.flatMap(s=>s.offers).map(o=>o.offerId).sort()).toEqual(["fast","fast","slow","slow"]);
    const selected = await checkout.select(first,q.quoteId,choice);
    expect(selected).toMatchObject({status:"selected",shippingSatang:4525,beforeRoundingSatang:34550,
      platformRoundingDiscountSatang:50,payableSatang:34500,payableBaht:345});
    expect(await service().get(first,q.quoteId)).toEqual(selected);
    expect(await service().select(first,q.quoteId,{selections:[...choice.selections].reverse()})).toEqual(selected);
    expect((await ctx.db.query("SELECT sum(reserved)::int AS available FROM variants WHERE id IN ($1,$2)",[variantA,variantB])).rows[0])
      .toEqual({available:0});
  });

  it("is owner-only, rechecks the buyer grant, and denies non-buyer roles", async () => {
    const q = await checkout.create(first,quoteBody);
    await expect(checkout.get(second,q.quoteId)).rejects.toMatchObject({code:"NOT_FOUND"});
    await expect(checkout.select(second,q.quoteId,choice)).rejects.toMatchObject({code:"NOT_FOUND"});
    await expect(checkout.create(outsider,quoteBody)).rejects.toMatchObject({code:"FORBIDDEN"});
    await ctx.db.query("UPDATE user_roles SET revoked_at=now() WHERE user_id=$1 AND role='buyer'",[buyerA]);
    try {
      await expect(checkout.get(first,q.quoteId)).rejects.toMatchObject({code:"FORBIDDEN"});
    } finally {
      await ctx.db.query("UPDATE user_roles SET revoked_at=NULL WHERE user_id=$1 AND role='buyer'",[buyerA]);
    }
  });

  it("rejects fabricated price/offer fields and requires exact per-shipment coverage", async () => {
    const q = await checkout.create(first,quoteBody);
    await expect(checkout.create(first,{...quoteBody,shippingSatang:0})).rejects.toMatchObject({code:"VALIDATION_FAILED"});
    for (const selections of [
      [choice.selections[0]], [{storeId:storeA,offerId:"fake"},choice.selections[1]],
      [{...choice.selections[0], priceSatang:0},choice.selections[1]],
      [choice.selections[0],choice.selections[0]], [{storeId:randomUUID(),offerId:"fast"},choice.selections[1]],
    ]) {
      await expect(checkout.select(first,q.quoteId,{selections})).rejects.toMatchObject({code:"VALIDATION_FAILED"});
    }
    expect(await checkout.get(first,q.quoteId)).toMatchObject({status:"open"});
  });

  it("invalidates when quantity, price, publication, or availability changed", async () => {
    let q = await checkout.create(first,quoteBody);
    await cart.put(first,variantA,{quantity:2});
    await expect(checkout.select(first,q.quoteId,choice)).rejects.toMatchObject({code:"CONFLICT"});
    await cart.put(first,variantA,{quantity:1});
    q = await checkout.create(first,quoteBody);
    await ctx.db.query("UPDATE variants SET price_satang=10500 WHERE id=$1",[variantA]);
    await expect(checkout.select(first,q.quoteId,choice)).rejects.toMatchObject({code:"CONFLICT"});
    q = await checkout.create(first,quoteBody);
    await ctx.db.query("UPDATE variants SET reserved=stock WHERE id=$1",[variantA]);
    try {
      await expect(checkout.select(first,q.quoteId,choice)).rejects.toMatchObject({code:"CONFLICT"});
      await expect(checkout.create(first,quoteBody)).rejects.toMatchObject({code:"CONFLICT"});
    } finally {
      await ctx.db.query("UPDATE variants SET reserved=0 WHERE id=$1",[variantA]);
    }
    q = await checkout.create(first,quoteBody);
    await ctx.db.query("UPDATE stores SET status='suspended' WHERE id=$1",[storeA]);
    try {
      await expect(checkout.select(first,q.quoteId,choice)).rejects.toMatchObject({code:"CONFLICT"});
    } finally {
      await ctx.db.query("UPDATE stores SET status='approved' WHERE id=$1",[storeA]);
    }
  });

  it("expires persisted quotes and rejects changed tariff configuration", async () => {
    const q = await checkout.create(first,quoteBody);
    const changed = service("staging",JSON.stringify([{...rates[0],priceSatang:1234},rates[1]]));
    await expect(changed.select(first,q.quoteId,choice)).rejects.toMatchObject({code:"CONFLICT"});
    await ctx.db.query("UPDATE checkout_quotes SET created_at=now()-interval '3 minutes', expires_at=now()-interval '1 minute' WHERE id=$1",[q.quoteId]);
    await expect(checkout.get(first,q.quoteId)).rejects.toMatchObject({code:"CONFLICT"});
    await expect(checkout.select(first,q.quoteId,choice)).rejects.toMatchObject({code:"CONFLICT"});
  });

  it("quotes only owned saved addresses and invalidates edited or deleted destinations",async()=>{
    const books=new BuyerAccountService(ctx.db);
    const address={label:"บ้านทดสอบ",recipient:"ผู้รับทดสอบ",line:"99 TEST",district:"บางรัก",
      province:"กรุงเทพมหานคร",postalCode:"10500",isDefault:false};
    const saved=await books.upsertAddress(first,address);
    const addressId=String(saved.addresses[0]?.id);
    await expect(checkout.create(second,{addressId})).rejects.toMatchObject({code:"NOT_FOUND"});
    await expect(checkout.create(first,{addressId,postalCode:"11111"})).rejects.toMatchObject({code:"VALIDATION_FAILED"});
    const initial=await checkout.create(first,{addressId});
    expect(initial.destination).toEqual({kind:"saved",addressId,postalCode:"10500"});
    expect(JSON.stringify(initial)).not.toContain(address.line);
    await books.upsertAddress(first,{...address,label:"บ้านใหม่"},addressId);
    const selected=await checkout.select(first,initial.quoteId,choice);
    expect(selected.status).toBe("selected");
    await books.upsertAddress(first,{...address,line:"117 TEST"},addressId); // Same postcode, different destination.
    await expect(checkout.get(first,initial.quoteId)).rejects.toMatchObject({code:"CONFLICT"});
    await expect(checkout.select(first,initial.quoteId,choice)).rejects.toMatchObject({code:"CONFLICT"});
    await expect(ctx.db.transaction(async client=>{
      await checkout.actorOwnsCheckout(client,first,true);
      await checkout.revalidateSelectedForOrder(client,first.userId,initial.quoteId);
    })).rejects.toMatchObject({code:"CONFLICT"});
    const renewed=await checkout.create(first,{addressId});
    await books.removeAddress(first,addressId);
    await expect(checkout.get(first,renewed.quoteId)).rejects.toMatchObject({code:"CONFLICT"});
    await expect(checkout.create(first,{addressId})).rejects.toMatchObject({code:"NOT_FOUND"});
  });

  it("fails closed for unconfigured/production, empty cart, bad postal codes, and unsupported postcodes", async () => {
    await expect(service("production").create(first,quoteBody)).rejects.toMatchObject({code:"DEPENDENCY_UNAVAILABLE"});
    await expect(service("staging",null).create(first,quoteBody)).rejects.toMatchObject({code:"DEPENDENCY_UNAVAILABLE"});
    await expect(service("staging","[Broken").create(first,quoteBody)).rejects.toMatchObject({code:"DEPENDENCY_UNAVAILABLE"});
    await expect(checkout.create(first,{postalCode:"50000"})).rejects.toMatchObject({code:"CONFLICT"});
    await expect(checkout.create(first,{postalCode:"10-110"})).rejects.toMatchObject({code:"VALIDATION_FAILED"});
    await expect(checkout.create(second,quoteBody)).rejects.toMatchObject({code:"CONFLICT"});
  });
});
