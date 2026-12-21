import Stripe from "stripe";
import { validSandboxStripeAmount, VelnoxError } from "@velnox/business-core";

const ID = /^[a-zA-Z0-9]+$/;
const ACCOUNT = /^acct_[a-zA-Z0-9]+$/;
const SESSION = /^cs_test_[a-zA-Z0-9]+$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EVENTS = new Set([
  "checkout.session.completed", "checkout.session.expired",
  "checkout.session.async_payment_succeeded", "checkout.session.async_payment_failed",
]);

export interface SavedCheckout {
  orderId: string;
  idempotencyKey: string;
  payableSatang: number;
  currency: "thb";
  expiresAtSeconds: number;
}
export type ProviderObservation = "open" | "processing" | "paid" | "closed_unpaid" | "manual_review";
export interface ObservedCheckout {
  sessionId: string;
  paymentIntentId: string | null;
  observation: ProviderObservation;
}
function unavailable() {
  return new VelnoxError("DEPENDENCY_UNAVAILABLE","Stripe Sandbox could not be verified");
}
function validCheckout(order:SavedCheckout) {
  return UUID.test(order.orderId)&&UUID.test(order.idempotencyKey)&&
    order.currency==="thb"&&validSandboxStripeAmount(order.payableSatang)&&
    Number.isSafeInteger(order.expiresAtSeconds)&&order.expiresAtSeconds>0;
}
function hostedUrl(value:string|null) {
  if(!value) return null;
  try {
    const url=new URL(value);
    return url.origin==="https://checkout.stripe.com"&&!url.username&&!url.password ? url.href : null;
  } catch {return null;}
}
function configuredReturnUrl(value:string) {
  const url=new URL(value);
  if(url.protocol!=="https:"||url.username||url.password||url.search||url.hash) throw unavailable();
  return url.href;
}

export function classifyStripeCheckout(session:Stripe.Checkout.Session, order:SavedCheckout):ObservedCheckout {
  if(!validCheckout(order)||session.livemode!==false||session.object!=="checkout.session"||
    !SESSION.test(session.id)||session.mode!=="payment"||session.currency!==order.currency||
    session.amount_total!==order.payableSatang||session.expires_at!==order.expiresAtSeconds||
    session.client_reference_id!==order.orderId||session.metadata?.velnox_attempt!==order.idempotencyKey||
    session.metadata?.velnox_scope!=="staging_checkout") throw unavailable();

  const intent=typeof session.payment_intent==="object" ? session.payment_intent : null;
  const intentId=typeof session.payment_intent==="string" ? session.payment_intent : intent?.id??null;
  if(intentId!==null && (!intentId.startsWith("pi_")||!ID.test(intentId.slice(3)))) throw unavailable();
  if(intent && (intent.livemode!==false||intent.currency!==order.currency||intent.amount!==order.payableSatang)) throw unavailable();
  let observation:ProviderObservation="manual_review";
  if(session.status==="complete"&&session.payment_status==="paid"&&
    intent?.status==="succeeded"&&intent.amount_received===order.payableSatang) observation="paid";
  else if (session.status==="expired"&&session.payment_status==="unpaid"&&
    (session.payment_intent===null || (intent?.status==="canceled"&&intent.amount_received===0))) observation="closed_unpaid";
  else if (session.status==="open"&&session.payment_status==="unpaid") observation="open";
  else if (session.status==="complete"&&session.payment_status==="unpaid") observation="processing";
  return {sessionId:session.id,paymentIntentId:intentId,observation};
}

export class StripeSandboxCheckout {
  private readonly stripe:Stripe;
  private readonly successUrl:string;
  private readonly cancelUrl:string;
  private readonly webhookSecret:string;
  private readonly expectedAccount:string;

  constructor(opts:{ appEnv:string; enabled:boolean; key:string; webhookSecret:string; account:string; successUrl:string; cancelUrl:string }) {
    if(opts.appEnv!=="staging"||!opts.enabled||!/^rk_test_[a-zA-Z0-9]+$/.test(opts.key)||
      !ACCOUNT.test(opts.account)||!/^whsec_[a-zA-Z0-9]+$/.test(opts.webhookSecret)) throw unavailable();
    this.stripe=new Stripe(opts.key,{timeout:8000,maxNetworkRetries:0});
    this.expectedAccount=opts.account;
    this.webhookSecret=opts.webhookSecret;
    this.successUrl=configuredReturnUrl(opts.successUrl);
    this.cancelUrl=configuredReturnUrl(opts.cancelUrl);
    if(new URL(this.successUrl).origin!==new URL(this.cancelUrl).origin) throw unavailable();
  }
  async verifyAccount(forCreation=false) {
    try {
      // Retrieve the account bound to the credential, not an account selected by request input.
      const account=await this.stripe.accounts.retrieveCurrent();
      if(account.id!==this.expectedAccount||(forCreation&&account.charges_enabled!==true)) throw unavailable();
    } catch {throw unavailable();}
  }
  async create(saved:SavedCheckout) {
    if(!validCheckout(saved)||saved.expiresAtSeconds-Math.ceil(Date.now()/1000)<1800) throw unavailable();
    await this.verifyAccount(true);
    try {
      const session=await this.stripe.checkout.sessions.create({
        mode:"payment",
        client_reference_id:saved.orderId,
        integration_identifier:"velnox_sandbox_nqskmrva",
        metadata:{velnox_attempt:saved.idempotencyKey,velnox_scope:"staging_checkout"},
        expires_at:saved.expiresAtSeconds,
        success_url:this.successUrl,
        cancel_url:this.cancelUrl,
        // Prices are order snapshots. No address, promo, tax, or shipping recomputation here.
        line_items:[{quantity:1,price_data:{
          currency:saved.currency,unit_amount:saved.payableSatang,
          product_data:{name:"Velnox Sandbox order"},
        }}],
      },{idempotencyKey:saved.idempotencyKey});
      const observed=classifyStripeCheckout(session,saved);
      const url=hostedUrl(session.url);
      if(observed.observation!=="open"||!url) throw unavailable();
      return {...observed,url};
    } catch {throw unavailable();}
  }

  async retrieve(sessionId:string, saved:SavedCheckout) {
    if(!SESSION.test(sessionId)||!validCheckout(saved)) throw unavailable();
    await this.verifyAccount();
    try {
      const session=await this.stripe.checkout.sessions.retrieve(sessionId,{expand:["payment_intent"]});
      if (session.id!==sessionId) throw unavailable();
      return classifyStripeCheckout(session,saved);
    } catch {throw unavailable();}
  }

  async reopen(sessionId:string,saved:SavedCheckout) {
    if(!SESSION.test(sessionId)||!validCheckout(saved)) throw unavailable();
    await this.verifyAccount();
    try {
      const session=await this.stripe.checkout.sessions.retrieve(sessionId);
      if(session.id!==sessionId) throw unavailable();
      const seen=classifyStripeCheckout(session,saved);
      const url=hostedUrl(session.url);
      if(seen.observation!=="open"||!url) throw unavailable();
      return {...seen,url};
    } catch {throw unavailable();}
  }

  // A verified event is only a wake-up signal. Re-read the persisted session by ID
  // and reconcile in a DB transaction; never fulfill based on this payload alone.
  verifyWebhook(raw:Buffer, signature:string) {
    if(!Buffer.isBuffer(raw)||raw.length===0||raw.length>128*1024||typeof signature!=="string"||signature.length>2048) {
      throw new VelnoxError("VALIDATION_FAILED","invalid Stripe webhook");
    }
    let event:Stripe.Event;
    try {event=this.stripe.webhooks.constructEvent(raw,signature,this.webhookSecret,300);}
    catch {throw new VelnoxError("VALIDATION_FAILED","invalid Stripe webhook");}
    if(event.livemode!==false||(event.account!==undefined&&event.account!==this.expectedAccount)) {
      throw new VelnoxError("VALIDATION_FAILED","unexpected Stripe webhook context");
    }
    if(!EVENTS.has(event.type)) return null;
    const session=event.data?.object as Stripe.Checkout.Session;
    if(!session||event.object!=="event"||!/^evt_[a-zA-Z0-9]+$/.test(event.id)||
      session.object!=="checkout.session"||session.livemode!==false||!SESSION.test(session.id)||
      session.mode!=="payment"||session.metadata?.velnox_scope!=="staging_checkout"||
      !UUID.test(session.client_reference_id??"")||!UUID.test(session.metadata?.velnox_attempt??"")) {
      throw new VelnoxError("VALIDATION_FAILED","unexpected Stripe webhook payload");
    }
    return {eventId:event.id,sessionId:session.id,orderId:session.client_reference_id!,attemptKey:session.metadata!.velnox_attempt!};
  }
}
