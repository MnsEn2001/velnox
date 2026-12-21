import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor } from "@velnox/business-core";
import { CartService } from "./cart/cart.service.js";
import { openContext, type Context } from "./db-context.js";

let ctx: Context, cart: CartService;
let first: Actor, second: Actor, outsider: Actor;
const buyerOne = randomUUID(), buyerTwo = randomUUID(), seller = randomUUID();
const storeA = randomUUID(), storeB = randomUUID(), storeC = randomUUID();
const productA = randomUUID(), productB = randomUUID(), productC = randomUUID(), hiddenProduct = randomUUID();
const variantA = randomUUID(), variantB = randomUUID(), variantC = randomUUID(), hiddenVariant = randomUUID();

beforeAll(async () => {
  ctx = await openContext();
  cart = new CartService(ctx.db, ctx.rbac);
  await ctx.db.query(
    "INSERT INTO users(id,email) VALUES ($1,$4),($2,$5),($3,$6)",
    [buyerOne, buyerTwo, seller, ...[buyerOne,buyerTwo,seller].map(id=>id+"@example.test")],
  );
  await ctx.db.query("INSERT INTO user_roles(user_id,role) VALUES ($1,'buyer'),($2,'buyer'),($3,'moderator')",[buyerOne,buyerTwo,seller]);
  await ctx.db.query(
    "INSERT INTO stores(id,owner_id,name,status) VALUES($1,$4,'First Store','approved'),($2,$4,'Second Store','approved'),($3,$4,'Unapproved Store','pending')",
    [storeA,storeB,storeC,seller],
  );
  await ctx.db.query(
    "INSERT INTO products(id,store_id,title,status) VALUES($1,$5,'Coffee','published'),($2,$6,'Mug','published'),($3,$7,'Not Public Shop','published'),($4,$5,'Private Draft','draft')",
    [productA,productB,productC,hiddenProduct,storeA,storeB,storeC],
  );
  await ctx.db.query(
    "INSERT INTO variants(id,product_id,sku,price_satang,stock,reserved) VALUES($1,$5,'COFFEE',15000,5,1),($2,$6,'MUG',10000,8,0),($3,$7,'UNAPPROVED',25000,5,0),($4,$8,'PRIVATE',50000,5,0)",
    [variantA,variantB,variantC,hiddenVariant,productA,productB,productC,hiddenProduct],
  );
  first = await ctx.rbac.loadActor(buyerOne, false);
  second = await ctx.rbac.loadActor(buyerTwo, false);
  outsider = await ctx.rbac.loadActor(seller, true);
});
afterAll(async () => { if (ctx) await ctx.db.onApplicationShutdown(); });

describe("persistent buyer cart", () => {
  it("stores selected quantities by owner, groups by server store id, and is idempotent across service instances", async () => {
    await cart.put(first, variantA, {quantity: 2});
    await cart.put(first, variantA, {quantity: 2});
    const result = await cart.put(first, variantB, {quantity: 1});
    expect(result).toMatchObject({currency:"THB",subtotalSatang:40000,hasUnavailableItems:false,items:[
      {variantId:variantA,storeId:storeA,quantity:2,lineTotalSatang:30000,status:"available"},
      {variantId:variantB,storeId:storeB,quantity:1,lineTotalSatang:10000,status:"available"},
    ]});
    const restarted = new CartService(ctx.db,ctx.rbac);
    expect(await restarted.get(first)).toEqual(result);
    expect(await restarted.get(second)).toMatchObject({items:[],subtotalSatang:0});
    await cart.put(second,variantA,{quantity:1});
    await cart.remove(second,variantA);
    expect(await restarted.get(first)).toEqual(result);
  });

  it("denies non-buyers and forged owner/price/store data", async () => {
    await expect(cart.get(outsider)).rejects.toMatchObject({code:"FORBIDDEN"});
    await expect(cart.put(outsider,variantA,{quantity:1})).rejects.toMatchObject({code:"FORBIDDEN"});
    for(const field of ["buyerId","priceSatang","storeId","status"]) {
      await expect(cart.put(first,variantA,{quantity:1,[field]:0})).rejects.toMatchObject({code:"VALIDATION_FAILED"});
    }
    await expect(cart.put(first,"invalid",{quantity:1})).rejects.toMatchObject({code:"VALIDATION_FAILED"});
    for(const quantity of [0,100,1.5,"1"]) {
      await expect(cart.put(first,variantA,{quantity})).rejects.toMatchObject({code:"VALIDATION_FAILED"});
    }
    await ctx.db.query("UPDATE user_roles SET revoked_at=now() WHERE user_id=$1 AND role='buyer'",[buyerTwo]);
    try {
      // actor still has a stale role in its local object
      await expect(cart.get(second)).rejects.toMatchObject({code:"FORBIDDEN"});
      await expect(cart.put(second,variantA,{quantity:1})).rejects.toMatchObject({code:"FORBIDDEN"});
    } finally {
      await ctx.db.query("UPDATE user_roles SET revoked_at=NULL WHERE user_id=$1 AND role='buyer'",[buyerTwo]);
    }
  });

  it("hides draft products, rejects pending-store variants, and never reserves stock", async () => {
    const before = await ctx.db.query("SELECT reserved FROM variants WHERE id=$1",[variantA]);
    await expect(cart.put(first,variantC,{quantity:1})).rejects.toMatchObject({code:"NOT_FOUND"});
    await expect(cart.put(first,hiddenVariant,{quantity:1})).rejects.toMatchObject({code:"NOT_FOUND"});
    await expect(cart.put(first,variantA,{quantity:5})).rejects.toMatchObject({code:"INSUFFICIENT_STOCK"});
    await cart.put(second,variantA,{quantity:4});
    expect((await ctx.db.query("SELECT reserved FROM variants WHERE id=$1",[variantA])).rows).toEqual(before.rows);
    await cart.remove(second,variantA);
  });

  it("reflects changing server prices and stock; does not reveal unpublished product information", async () => {
    await cart.put(first,variantA,{quantity:2});
    await ctx.db.query("UPDATE variants SET price_satang=18000 WHERE id=$1",[variantA]);
    expect((await cart.get(first)).items.find(item=>item.variantId===variantA)).toMatchObject({unitPriceSatang:18000,lineTotalSatang:36000});
    await ctx.db.query("UPDATE variants SET stock=2 WHERE id=$1",[variantA]);
    const reduced = await cart.get(first);
    expect(reduced.hasUnavailableItems).toBe(true);
    expect(reduced.items.find(item=>item.variantId===variantA)).toMatchObject({status:"stock_changed",lineTotalSatang:null});
    await ctx.db.query("UPDATE products SET status='suspended' WHERE id=$1",[productA]);
    const hidden = await cart.get(first);
    expect(hidden.items.find(item=>item.variantId===variantA)).toMatchObject({
      status:"not_public", title:null, sku:null, productId:null, storeId:null, unitPriceSatang:null,
    });
    await cart.remove(first,variantA);
    await cart.remove(first,variantA);
    expect((await cart.get(first)).items.some(item=>item.variantId===variantA)).toBe(false);
  });

  it("serializes the line cap under concurrent new items, but still permits existing changes", async () => {
    const bulk = await ctx.db.query<{id:string}>(
      `INSERT INTO variants(id,product_id,sku,price_satang,stock)
       SELECT gen_random_uuid(),$1,'CAP-'||i,1000,4 FROM generate_series(1,101) i
       RETURNING id`,[productB],
    );
    for (const {id} of bulk.rows.slice(0,99)) {
      await ctx.db.query("INSERT INTO shopper_cart_items(buyer_id,variant_id,quantity) VALUES($1,$2,1)",[buyerTwo,id]);
    }
    const results = await Promise.allSettled(bulk.rows.slice(99).map(({id})=>cart.put(second,id,{quantity:1})));
    expect(results.filter(x=>x.status==="fulfilled")).toHaveLength(1);
    expect(results.find(x=>x.status==="rejected")).toMatchObject({reason:{code:"CONFLICT"}});
    const updated = await cart.put(second,bulk.rows[0]!.id,{quantity:2});
    expect(updated.items).toHaveLength(100);
    expect(updated.items.find(item=>item.variantId===bulk.rows[0]!.id)).toMatchObject({quantity:2});
  });
});
