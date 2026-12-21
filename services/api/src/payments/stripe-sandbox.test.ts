import { randomUUID } from "node:crypto";
import Stripe from "stripe";
import { describe, expect, it } from "vitest";
import { StripeSandboxCheckout, classifyStripeCheckout, type SavedCheckout } from "./stripe-sandbox.js";

const config={
  appEnv:"staging",enabled:true,
  // SDK signing helpers only; random disposable inputs, no Stripe network in these tests.
  key:["rk","test",randomUUID().replaceAll("-","")].join("_"),
  webhookSecret:["whsec",randomUUID().replaceAll("-","")].join("_"),
  account:"acct_SandboxFixture",
  successUrl:"https://checkout.fixture.invalid/result",
  cancelUrl:"https://checkout.fixture.invalid/cancel",
};
const order:SavedCheckout={orderId:randomUUID(),idempotencyKey:randomUUID(),payableSatang:51400,currency:"thb",expiresAtSeconds:2000000000};
const sdk=new Stripe(config.key);
const createSession=(extra:Partial<Stripe.Checkout.Session>={})=>({
  id:"cs_test_Fixture",object:"checkout.session",mode:"payment",livemode:false,status:"open",
  amount_total:order.payableSatang,currency:"thb",payment_status:"unpaid",payment_intent:null,
  expires_at:order.expiresAtSeconds,client_reference_id:order.orderId,
  metadata:{velnox_attempt:order.idempotencyKey,velnox_scope:"staging_checkout"},
  ...extra,
}) as Stripe.Checkout.Session;
const intent=(extra:Partial<Stripe.PaymentIntent>={})=>({
  id:"pi_Fixture",status:"succeeded",amount:order.payableSatang,amount_received:order.payableSatang,
  currency:"thb",livemode:false,...extra,
}) as Stripe.PaymentIntent;
function event(fields:Record<string,unknown>={}) {
  return JSON.stringify({object:"event",id:"evt_Fixture",livemode:false,type:"checkout.session.completed",
    data:{object:createSession()},...fields});
}
function sign(payload:string,timestamp?:number) {
  return sdk.webhooks.generateTestHeaderString({payload,secret:config.webhookSecret,timestamp});
}

describe("Stripe Sandbox payment boundary",()=>{
  it("allows only configured staging with a restricted test key and trusted origin",()=>{
    expect(()=>new StripeSandboxCheckout(config)).not.toThrow();
    for(const change of [
      {appEnv:"production"},{enabled:false},{key:config.key.replace("_test_","_live_")},
      {key:config.key.replace("rk_","sk_")},{cancelUrl:"https://other.invalid/cancel"},
      {successUrl:"http://checkout.fixture.invalid/result"},
    ]) expect(()=>new StripeSandboxCheckout({...config,...change})).toThrow();
  });
  it("requires matching sandbox ID, mode, server amount, currency, expiration and order",()=>{
    expect(classifyStripeCheckout(createSession(),order).observation).toBe("open");
    for(const change of [
      {livemode:true},{amount_total:51401},{currency:"usd"},{expires_at:1},{client_reference_id:randomUUID()},
      {id:"cs_live_Fixture"},{metadata:{velnox_attempt:randomUUID(),velnox_scope:"staging_checkout"}},
    ]) expect(()=>classifyStripeCheckout(createSession(change),order)).toThrow();
  });
  it("checks both paid session and expanded successful intent with exact amount",()=>{
    const paid={status:"complete",payment_status:"paid"} as const;
    expect(classifyStripeCheckout(createSession({...paid,payment_intent:intent()}),order).observation).toBe("paid");
    for(const payment_intent of [null,"pi_Fixture",intent({status:"processing"}),intent({amount_received:1})]) {
      expect(classifyStripeCheckout(createSession({...paid,payment_intent}),order).observation).toBe("manual_review");
    }
    expect(()=>classifyStripeCheckout(createSession({...paid,payment_intent:intent({amount:1})}),order)).toThrow();
  });
  it("never treats async complete/unpaid, ambiguous timeouts or non-canceled intents as release proof",()=>{
    expect(classifyStripeCheckout(createSession({status:"complete"}),order).observation).toBe("processing");
    expect(classifyStripeCheckout(createSession({status:"expired",payment_intent:"pi_Fixture"}),order).observation).toBe("manual_review");
    expect(classifyStripeCheckout(createSession({status:"expired",payment_intent:intent({status:"processing"})}),order).observation).toBe("manual_review");
    expect(classifyStripeCheckout(createSession({status:"expired",payment_intent:intent({status:"canceled",amount_received:0})}),order).observation).toBe("closed_unpaid");
    expect(classifyStripeCheckout(createSession({status:"expired"}),order).observation).toBe("closed_unpaid");
  });
  it("uses SDK verification of raw bytes and rejects tampered or stale webhooks",()=>{
    const adapter=new StripeSandboxCheckout(config);
    const payload=event(), raw=Buffer.from(payload);
    expect(adapter.verifyWebhook(raw,sign(payload))).toEqual({
      eventId:"evt_Fixture",sessionId:"cs_test_Fixture",orderId:order.orderId,attemptKey:order.idempotencyKey,
    });
    expect(()=>adapter.verifyWebhook(Buffer.from(payload+" "),sign(payload))).toThrow();
    expect(()=>adapter.verifyWebhook(raw,sign(payload,Math.floor(Date.now()/1000)-360))).toThrow();
  });
  it("rejects signed live/wrong-account events and ignores unrelated signed event types",()=>{
    const adapter=new StripeSandboxCheckout(config);
    for(const change of [{livemode:true},{account:"acct_Wrong"},{data:null}]){
      const payload=event(change);
      expect(()=>adapter.verifyWebhook(Buffer.from(payload),sign(payload))).toThrow();
    }
    const unrelated=event({type:"customer.created"});
    expect(adapter.verifyWebhook(Buffer.from(unrelated),sign(unrelated))).toBeNull();
  });
});
