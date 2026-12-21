import { randomUUID } from "node:crypto";
import { afterAll,beforeAll,describe,expect,it } from "vitest";
import type {Actor} from "@velnox/business-core";
import {loadConfig} from "./config.js";
import {CheckoutService} from "./checkout/checkout.service.js";
import {CartService} from "./cart/cart.service.js";
import {SellerStagingOrderService} from "./staging-order/seller-staging-order.service.js";
import {StagingOrderService} from "./staging-order/staging-order.service.js";
import {openContext,type Context} from "./db-context.js";

let ctx:Context, one:Actor,two:Actor,seller:Actor,sellerOne:Actor,sellerTwo:Actor, sellerOrders:SellerStagingOrderService, checkout:CheckoutService,orders:StagingOrderService,cart:CartService;
const a=randomUUID(),b=randomUUID(),owner=randomUUID(),store=randomUUID(),store2=randomUUID(),product=randomUUID(),product2=randomUUID(),variant=randomUUID(),variant2=randomUUID();
const rates=JSON.stringify([
  {offerId:"ground",carrierName:"QA Carrier",serviceName:"Ground",priceSatang:1525,postalPrefix:"10"},
  {offerId:"express",carrierName:"QA Carrier 2",serviceName:"Express",priceSatang:2510,postalPrefix:"10"},
]);

function make(env="staging", orders="1", config:string|null=rates) {
  const cfg=loadConfig({...process.env,APP_ENV:env,DATABASE_URL_POOLED:process.env.TEST_DATABASE_URL,
    MFA_ENCRYPTION_KEY:"order-staging-qa-32-character-key-large",
    CHECKOUT_STAGING_SHIPPING_OFFERS:config ?? undefined,CHECKOUT_STAGING_ORDERS:orders});
  const checkout=new CheckoutService(cfg,ctx.db,ctx.rbac);
  return {checkout,orders:new StagingOrderService(cfg,ctx.db,checkout),sellerOrders:new SellerStagingOrderService(cfg,ctx.db,ctx.rbac)};
}

beforeAll(async()=>{
  ctx=await openContext();
  ({checkout,orders,sellerOrders}=make());
  cart=new CartService(ctx.db,ctx.rbac);
  await ctx.db.query("INSERT INTO users(id,email) VALUES($1,$4),($2,$5),($3,$6)",[a,b,owner,...[a,b,owner].map(id=>id+"@example.test")]);
  await ctx.db.query("INSERT INTO user_roles(user_id,role) VALUES($1,'buyer'),($2,'buyer'),($3,'moderator')",[a,b,owner]);
  await ctx.db.query("INSERT INTO stores(id,owner_id,name,status) VALUES($1,$3,'Order QA','approved'),($2,$3,'Second store','approved')",[store,store2,owner]);
  await ctx.db.query("INSERT INTO products(id,store_id,title,status) VALUES ($1,$3,'Test Product','published'),($2,$4,'Second Product','published')",[product,product2,store,store2]);
  await ctx.db.query("INSERT INTO variants(id,product_id,sku,price_satang,stock) VALUES ($1,$3,'ONE',10025,1),($2,$4,'TWO',50000,3)",[variant,variant2,product,product2]);
  await ctx.db.query("INSERT INTO store_members(store_id,user_id,role) VALUES($1,$3,'seller_owner'),($2,$4,'seller_fulfillment_staff')",[store,store2,owner,b]);
  sellerOne=await ctx.rbac.loadActor(owner,true);
  sellerTwo=await ctx.rbac.loadActor(b,false);
  one=await ctx.rbac.loadActor(a,false);
  two=await ctx.rbac.loadActor(b,false);
  seller=await ctx.rbac.loadActor(owner,true);
  await cart.put(one,variant,{quantity:1});
  await cart.put(two,variant,{quantity:1});
});
afterAll(async()=>{if(ctx) await ctx.db.onApplicationShutdown();});

async function quote(actor:Actor,multi=false) {
  const q=await checkout.create(actor,{postalCode:"10110"});
  await checkout.select(actor,q.quoteId,{selections:multi?[
    {storeId:store,offerId:"ground"},{storeId:store2,offerId:"express"}
  ]:[{storeId:store,offerId:"ground"}]});
  return q.quoteId;
}

async function stock(id=variant) {
  return (await ctx.db.query("SELECT stock,reserved FROM variants WHERE id=$1",[id])).rows[0];
}

describe("staging-only persisted unpaid order",()=>{
  it("is atomic under competition for the final unit; retries do not duplicate reserve or order",async()=>{
    const left={quoteId:await quote(one),idempotencyKey:randomUUID()};
    const right={quoteId:await quote(two),idempotencyKey:randomUUID()};
    const res=await Promise.allSettled([orders.create(one,left),orders.create(two,right)]);
    expect(res.filter(r=>r.status==="fulfilled")).toHaveLength(1);
    expect(res.filter(r=>r.status==="rejected")).toHaveLength(1);
    const [idx]=res.flatMap((r,i)=>r.status==="fulfilled"?[i]:[]);
    const winner=idx===0?one:two, other=idx===0?two:one, input=idx===0?left:right;
    const result=res[idx!]!;
    if (result.status!=="fulfilled") throw new Error("unexpected test outcome");
    const order=result.value;
    expect(order).toMatchObject({status:"unpaid_staging",payableSatang:11500});
    const buyerOrders=await orders.list(winner);
    expect(buyerOrders.items).toEqual([{orderId:order.orderId,status:"unpaid_staging",payableSatang:11500,createdAt:expect.any(String)}]);
    expect(await orders.list(other)).toEqual({items:[]});
    await expect(orders.list(seller)).rejects.toMatchObject({code:"FORBIDDEN"});
    await expect(make("production").orders.list(winner)).rejects.toMatchObject({code:"DEPENDENCY_UNAVAILABLE"});
    expect(await make("staging","0",null).orders.list(winner)).toEqual(buyerOrders);
    const fresh=make();
    expect(await fresh.orders.create(winner,input)).toEqual(order);
    await expect(orders.create(winner,{...input,quoteId:randomUUID()})).rejects.toMatchObject({code:"IDEMPOTENCY_MISMATCH"});
    await expect(orders.create(winner,{...input,idempotencyKey:randomUUID()})).rejects.toMatchObject({code:"CONFLICT"});
    await expect(orders.get(other,order.orderId)).rejects.toMatchObject({code:"NOT_FOUND"});
    await expect(orders.cancel(other,order.orderId)).rejects.toMatchObject({code:"NOT_FOUND"});
    expect(await stock()).toEqual({stock:1,reserved:1});
    const rows=(await ctx.db.query("SELECT count(*)::int AS count FROM orders WHERE staging_group_id=$1",[order.orderId])).rows;
    expect(rows[0]).toEqual({count:1});
    expect(await orders.cancel(winner,order.orderId)).toMatchObject({status:"cancelled"});
    expect(await orders.cancel(winner,order.orderId)).toMatchObject({status:"cancelled"});
    expect(await orders.create(winner,input)).toMatchObject({status:"cancelled"});
    expect(await stock()).toEqual({stock:1,reserved:0});
  });

  it("creates one suborder per chosen store, with exact combined totals and expiration release",async()=>{
    await cart.put(one,variant2,{quantity:1});
    const id=await quote(one,true);
    const order=await orders.create(one,{quoteId:id,idempotencyKey:randomUUID()});
    expect(order).toMatchObject({status:"unpaid_staging",payableSatang:64000,platformRoundingDiscountSatang:60});
    expect(await stock()).toEqual({stock:1,reserved:1});
    expect(await stock(variant2)).toEqual({stock:3,reserved:1});
    const rows=(await ctx.db.query("SELECT sum(total_satang)::int AS total,count(*)::int AS count FROM orders WHERE staging_group_id=$1",[order.orderId])).rows;
    expect(rows[0]).toEqual({total:64000,count:2});
    const left=(await sellerOrders.list(sellerOne,store)).items;
    const right=(await sellerOrders.list(sellerTwo,store2)).items;
    const leftParcel=left.find(x=>x.status==="unpaid_staging");
    const rightParcel=right[0];
    expect(leftParcel).toEqual({
      id:expect.any(String),createdAt:expect.any(String),currency:"THB",status:"unpaid_staging",
      totalSatang:expect.any(Number),shippingSatang:1525,roundingDiscountSatang:expect.any(Number),
      carrierName:"QA Carrier",serviceName:"Ground",
      lines:[{variantId:variant,title:"Test Product",sku:"ONE",quantity:1,unitPriceSatang:10025}],
    });
    expect(rightParcel).toEqual({
      id:expect.any(String),createdAt:expect.any(String),currency:"THB",status:"unpaid_staging",
      totalSatang:expect.any(Number),shippingSatang:2510,roundingDiscountSatang:expect.any(Number),
      carrierName:"QA Carrier 2",serviceName:"Express",
      lines:[{variantId:variant2,title:"Second Product",sku:"TWO",quantity:1,unitPriceSatang:50000}],
    });
    expect(leftParcel!.id).not.toBe(order.orderId);
    expect(leftParcel!.id).not.toBe(rightParcel!.id);
    expect(leftParcel!.totalSatang + rightParcel!.totalSatang).toBe(64000);
    expect(leftParcel!.roundingDiscountSatang + rightParcel!.roundingDiscountSatang).toBe(60);
    expect(left.some(x=>x.status==="cancelled")).toBe(true);
    expect(await make("staging","0",null).sellerOrders.list(sellerOne,store)).toEqual({items:left});
    await expect(make("production").sellerOrders.list(sellerOne,store)).rejects.toMatchObject({code:"DEPENDENCY_UNAVAILABLE"});
    await expect(sellerOrders.list(sellerOne,"bad-id")).rejects.toMatchObject({code:"VALIDATION_FAILED"});
    await expect(sellerOrders.list(one,store)).rejects.toMatchObject({code:"FORBIDDEN"});
    await expect(sellerOrders.list(sellerOne,store2)).rejects.toMatchObject({code:"FORBIDDEN"});
    await expect(sellerOrders.list(sellerTwo,store)).rejects.toMatchObject({code:"FORBIDDEN"});
    await ctx.db.query("UPDATE store_members SET revoked_at=now() WHERE store_id=$1 AND user_id=$2",[store2,b]);
    await expect(sellerOrders.list(sellerTwo,store2)).rejects.toMatchObject({code:"FORBIDDEN"});
    await ctx.db.query("UPDATE products SET title='Renamed public title' WHERE id=$1",[product]);
    await ctx.db.query("UPDATE variants SET sku='RENAMED' WHERE id=$1",[variant]);
    expect((await sellerOrders.list(sellerOne,store)).items.find(x=>x.id===leftParcel!.id)?.lines).toEqual(leftParcel!.lines);
    await ctx.db.query("UPDATE products SET title='Test Product' WHERE id=$1",[product]);
    await ctx.db.query("UPDATE variants SET sku='ONE' WHERE id=$1",[variant]);
    await ctx.db.query("UPDATE staging_order_groups SET created_at=now()-interval '10 minutes', reservation_expires_at=now()-interval '1 minute' WHERE id=$1",[order.orderId]);
    expect((await orders.list(one)).items.find(x=>x.orderId===order.orderId)).toMatchObject({orderId:order.orderId,status:"unpaid_staging"});
    expect(await stock()).toEqual({stock:1,reserved:1});
    const sweeps = await Promise.all([orders.releaseExpired(),orders.releaseExpired()]);
    expect(sweeps.reduce((a,b)=>a+b,0)).toBe(1);
    expect(await orders.get(one,order.orderId)).toMatchObject({status:"expired"});
    expect((await sellerOrders.list(sellerOne,store)).items.find(x=>x.id===leftParcel!.id)?.status).toBe("expired");
    expect(await stock()).toEqual({stock:1,reserved:0});
    expect(await stock(variant2)).toEqual({stock:3,reserved:0});
    await cart.remove(one,variant2);
  });

  it("persists exactly one sandbox attempt and fences stock until reconciled",async()=>{
    const request={quoteId:await quote(one),idempotencyKey:randomUUID()};
    const order=await orders.create(one,request);
    await expect(orders.prepareSandboxPayment(two,order.orderId,"sandbox")).rejects.toMatchObject({code:"NOT_FOUND"});
    await expect(orders.prepareSandboxPayment(one,order.orderId,"live")).rejects.toMatchObject({code:"DEPENDENCY_UNAVAILABLE"});
    await expect(make("production").orders.prepareSandboxPayment(one,order.orderId,"sandbox")).rejects.toMatchObject({code:"DEPENDENCY_UNAVAILABLE"});
    await expect(make("staging","0").orders.prepareSandboxPayment(one,order.orderId,"sandbox")).rejects.toMatchObject({code:"DEPENDENCY_UNAVAILABLE"});
    expect(await orders.get(one,order.orderId)).toEqual(order);
    const attempts=await Promise.all([
      orders.prepareSandboxPayment(one,order.orderId,"sandbox"),
      make().orders.prepareSandboxPayment(one,order.orderId,"sandbox"),
    ]);
    expect(attempts.filter(p=>p.created)).toHaveLength(1);
    expect(new Set(attempts.map(p=>p.idempotencyKey)).size).toBe(1);
    expect(attempts[0]).toMatchObject({state:"creating",payableSatang:11500,currency:"thb"});
    const extended=await orders.get(one,order.orderId);
    expect(Date.parse(extended.reservationExpiresAt)/1000-attempts[0]!.expiresAtSeconds).toBeGreaterThanOrEqual(120);
    await expect(orders.cancel(one,order.orderId)).rejects.toMatchObject({code:"CONFLICT"});
    await ctx.db.query("UPDATE staging_order_groups SET created_at=now()-interval '40 minutes', reservation_expires_at=now()-interval '1 minute' WHERE id=$1",[order.orderId]);
    for(const state of ["creating","open","processing","paid"]) {
      // Direct SQL is a test fixture, NOT an implementation of provider reconciliation.
      await ctx.db.query("UPDATE staging_payment_attempts SET state=$2 WHERE order_group_id=$1",[order.orderId,state]);
      expect(await orders.releaseExpired()).toBe(0);
      expect(await orders.get(one,order.orderId)).toMatchObject({status:"unpaid_staging"});
      expect(await orders.create(one,request)).toMatchObject({status:"unpaid_staging"});
      await expect(orders.cancel(one,order.orderId)).rejects.toMatchObject({code:"CONFLICT"});
      expect(await stock()).toEqual({stock:1,reserved:1});
    }
    await ctx.db.query("UPDATE staging_payment_attempts SET state='closed_unpaid' WHERE order_group_id=$1",[order.orderId]);
    expect((await Promise.all([orders.releaseExpired(),orders.releaseExpired()])).sort()).toEqual([0,1]);
    expect(await orders.get(one,order.orderId)).toMatchObject({status:"expired"});
    expect(await stock()).toEqual({stock:1,reserved:0});
    await expect(orders.prepareSandboxPayment(one,order.orderId,"sandbox")).rejects.toMatchObject({code:"CONFLICT"});
  });

  it("never leaves a payment attempt on an order released by a racing buyer cancellation",async()=>{
    const order=await orders.create(one,{quoteId:await quote(one),idempotencyKey:randomUUID()});
    const [prep,cancel]=await Promise.allSettled([
      orders.prepareSandboxPayment(one,order.orderId,"sandbox"),orders.cancel(one,order.orderId),
    ]);
    const prepared=prep.status==="fulfilled";
    expect(cancel.status==="fulfilled").toBe(!prepared);
    expect((await ctx.db.query("SELECT 1 FROM staging_payment_attempts WHERE order_group_id=$1",[order.orderId])).rowCount).toBe(prepared ? 1 : 0);
    expect(await stock()).toEqual({stock:1,reserved:prepared ? 1 : 0});
    if(prepared) {
      await ctx.db.query("UPDATE staging_payment_attempts SET state='closed_unpaid' WHERE order_group_id=$1",[order.orderId]);
      await orders.cancel(one,order.orderId);
    }
  });

  it("binds Stripe session once and consumes reservation exactly once for concurrent verified paid events",async()=>{
    await cart.remove(two,variant);
    await cart.put(two,variant2,{quantity:1});
    const q=await checkout.create(two,{postalCode:"10110"});
    await checkout.select(two,q.quoteId,{selections:[{storeId:store2,offerId:"ground"}]});
    const group=await orders.create(two,{quoteId:q.quoteId,idempotencyKey:randomUUID()});
    const prep=await orders.prepareSandboxPayment(two,group.orderId,"sandbox");
    const stripeId="cs_test_"+randomUUID().replaceAll("-","");
    const seen={sessionId:stripeId,paymentIntentId:null,observation:"open"} as const;
    await expect(orders.getBoundSandboxCheckout(prep.orderId,prep.idempotencyKey,stripeId)).rejects.toMatchObject({code:"NOT_FOUND"});
    await expect(orders.bindSandboxSession(one,prep,seen)).rejects.toMatchObject({code:"NOT_FOUND"});
    await orders.bindSandboxSession(two,prep,seen);
    await orders.bindSandboxSession(two,prep,seen);
    await expect(orders.bindSandboxSession(two,prep,{...seen,sessionId:"cs_test_Different"})).rejects.toMatchObject({code:"CONFLICT"});
    const bound=await orders.getBoundSandboxCheckout(prep.orderId,prep.idempotencyKey,stripeId);
    expect(bound).toMatchObject({payableSatang:51500,currency:"thb"});
    const eventId="evt_"+randomUUID().replaceAll("-","");
    const paid={sessionId:stripeId,paymentIntentId:"pi_"+randomUUID().replaceAll("-",""),observation:"paid"} as const;
    await expect(orders.reconcileSandboxPayment({...bound,payableSatang:bound.payableSatang+100},paid,eventId)).rejects.toMatchObject({code:"INVARIANT_VIOLATION"});
    const results=await Promise.all([
      orders.reconcileSandboxPayment(bound,paid,eventId),orders.reconcileSandboxPayment(bound,paid,eventId),
    ]);
    expect(results.sort()).toEqual(["duplicate","paid"]);
    expect(await orders.reconcileSandboxPayment(bound,{...paid,observation:"open"},eventId+"stale")).toBe("already_terminal");
    expect(await orders.get(two,group.orderId)).toMatchObject({status:"paid_staging"});
    expect(await stock(variant2)).toEqual({stock:2,reserved:0});
    await expect(orders.reconcileSandboxPayment(bound,{...paid,observation:"closed_unpaid"},eventId+"conflict")).rejects.toMatchObject({code:"CONFLICT"});
    expect(await stock(variant2)).toEqual({stock:2,reserved:0});
  });

  it("keeps processing funds protected and releases only a verified terminal unpaid result",async()=>{
    const group=await orders.create(one,{quoteId:await quote(one),idempotencyKey:randomUUID()});
    const prep=await orders.prepareSandboxPayment(one,group.orderId,"sandbox");
    const stripeId="cs_test_"+randomUUID().replaceAll("-","");
    const seen={sessionId:stripeId,paymentIntentId:null,observation:"open"} as const;
    await orders.bindSandboxSession(one,prep,seen);
    const eventId="evt_"+randomUUID().replaceAll("-","");
    expect(await orders.reconcileSandboxPayment(prep,{...seen,observation:"processing"},eventId)).toBe("processing");
    expect(await orders.reconcileSandboxPayment(prep,seen,eventId+"stale")).toBe("stale");
    await expect(orders.cancel(one,group.orderId)).rejects.toMatchObject({code:"CONFLICT"});
    expect(await stock()).toEqual({stock:1,reserved:1});
    expect(await orders.reconcileSandboxPayment(prep,{...seen,observation:"closed_unpaid"},eventId+"end")).toBe("closed_unpaid");
    expect(await orders.get(one,group.orderId)).toMatchObject({status:"expired"});
    expect(await stock()).toEqual({stock:1,reserved:0});
  });

  it("lists stalled sandbox attempts for platform MFA review without changing inventory or sharing payment identifiers",async()=>{
    const staffId=randomUUID();
    await ctx.db.query("INSERT INTO users(id,email) VALUES($1,$2)",[staffId,staffId+"@example.test"]);
    await ctx.db.query("INSERT INTO user_roles(user_id,role) VALUES($1,'superadmin')",[staffId]);
    const reviewer=await ctx.rbac.loadActor(staffId,true);
    await expect(orders.listSandboxPaymentReview(seller)).rejects.toMatchObject({code:"FORBIDDEN"});
    await expect(orders.listSandboxPaymentReview(await ctx.rbac.loadActor(staffId,false))).rejects.toMatchObject({code:"FORBIDDEN"});
    await expect(make("production").orders.listSandboxPaymentReview(reviewer)).rejects.toMatchObject({code:"DEPENDENCY_UNAVAILABLE"});
    await expect(orders.listSandboxPaymentReview(reviewer,51)).rejects.toMatchObject({code:"VALIDATION_FAILED"});

    const group=await orders.create(one,{quoteId:await quote(one),idempotencyKey:randomUUID()});
    const attempt=await orders.prepareSandboxPayment(one,group.orderId,"sandbox");
    expect(await orders.listSandboxPaymentReview(reviewer)).toEqual([]);
    await ctx.db.query("UPDATE staging_payment_attempts SET created_at=now()-interval '2 minutes' WHERE order_group_id=$1",[group.orderId]);
    expect(await make("staging","0").orders.listSandboxPaymentReview(reviewer,1)).toEqual([{
      orderId:group.orderId,reason:"session_unconfirmed",reviewSince:expect.any(String),
    }]);
    expect(await stock()).toEqual({stock:1,reserved:1});
    const sessionId="cs_test_"+randomUUID().replaceAll("-","");
    const open={sessionId,paymentIntentId:null,observation:"open"} as const;
    await orders.bindSandboxSession(one,attempt,open);
    expect(await orders.listSandboxPaymentReview(reviewer)).toEqual([]);
    await ctx.db.query("UPDATE staging_payment_attempts SET checkout_expires_at=date_trunc('second',now())-interval '1 minute' WHERE order_group_id=$1",[group.orderId]);
    const bound=await orders.getBoundSandboxCheckout(group.orderId,attempt.idempotencyKey,sessionId);
    expect(await orders.listSandboxPaymentReview(reviewer)).toEqual([{
      orderId:group.orderId,reason:"expired_session_unresolved",reviewSince:expect.any(String),
    }]);
    const event="evt_"+randomUUID().replaceAll("-","");
    await orders.reconcileSandboxPayment(bound,{...open,observation:"processing"},event);
    expect(await orders.listSandboxPaymentReview(reviewer)).toEqual([{
      orderId:group.orderId,reason:"processing_past_expiry",reviewSince:expect.any(String),
    }]);
    expect(await orders.releaseExpired()).toBe(0);
    expect(await stock()).toEqual({stock:1,reserved:1});
    await orders.reconcileSandboxPayment(bound,{...open,observation:"closed_unpaid"},event+"closed");
    expect(await orders.listSandboxPaymentReview(reviewer)).toEqual([]);
    expect(await stock()).toEqual({stock:1,reserved:0});
  });

  it("fails closed on unselected/changed quote, disabled staging, production and unauthorized owner",async()=>{
    const q = await checkout.create(one,{postalCode:"10110"});
    const data={quoteId:q.quoteId,idempotencyKey:randomUUID()};
    await expect(orders.create(one,data)).rejects.toMatchObject({code:"CONFLICT"});
    await expect(orders.create(seller,data)).rejects.toMatchObject({code:"FORBIDDEN"});
    await expect(make("staging","0").orders.create(one,data)).rejects.toMatchObject({code:"DEPENDENCY_UNAVAILABLE"});
    await expect(make("production").orders.create(one,data)).rejects.toMatchObject({code:"DEPENDENCY_UNAVAILABLE"});
    await expect(make("staging","1",null).orders.create(one,data)).rejects.toMatchObject({code:"CONFLICT"});
    const id=await quote(one);
    await ctx.db.query("UPDATE variants SET price_satang=12025 WHERE id=$1",[variant]);
    await expect(orders.create(one,{...data,quoteId:id})).rejects.toMatchObject({code:"CONFLICT"});
    expect(await stock()).toEqual({stock:1,reserved:0});
  });
});
