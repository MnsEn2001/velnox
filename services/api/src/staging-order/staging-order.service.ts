import { Inject, Injectable, Logger, type OnApplicationShutdown, type OnModuleInit } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { allocate, planSandboxHostedSession, validSandboxStripeAmount, VelnoxError, type Actor } from "@velnox/business-core";
import type {PoolClient} from "pg";
import {CheckoutService} from "../checkout/checkout.service.js";
import {exactly, UUID} from "../checkout/checkout-offers.js";
import {APP_CONFIG,type AppConfig} from "../config.js";
import type { ObservedCheckout, SavedCheckout } from "../payments/stripe-sandbox.js";
import {DatabaseService} from "../database/database.service.js";

type Status = "unpaid_staging" | "cancelled" | "expired" | "paid_staging";
interface OrderGroup {
  id: string;
  quote_id: string;
  status: Status;
  reservation_expires_at: Date;
  expired: boolean;
  snapshot: Record<string,unknown>;
}
interface PaymentFence {
  provider_idempotency_key:string;
  provider_session_id:string|null;
  provider_intent_id:string|null;
  payable_satang:string;
  currency:"thb";
  checkout_expires_at:Date;
  state:"creating"|"open"|"processing"|"paid"|"closed_unpaid";
}
interface ReservationLine {variant_id:string; quantity:number}
type ReviewReason = "session_unconfirmed" | "expired_session_unresolved" | "processing_past_expiry";
const FIELDS = "id,quote_id,status,reservation_expires_at,reservation_expires_at <= clock_timestamp() AS expired,snapshot";
const identifier = (input:unknown, name:string) => {
  if (typeof input !== "string" || !UUID.test(input)) {
    throw new VelnoxError("VALIDATION_FAILED",name+" must be a UUID");
  }
  return input.toLowerCase();
};
function orderView(order: OrderGroup) {
  return {
    ...order.snapshot,
    orderId:order.id, quoteId:order.quote_id, status:order.status,
    reservationExpiresAt:order.reservation_expires_at.toISOString(),
  };
}

@Injectable()
export class StagingOrderService implements OnModuleInit, OnApplicationShutdown {
  private timer?: ReturnType<typeof setInterval>;
  private pending?: Promise<void>;
  private readonly logger = new Logger(StagingOrderService.name);
  constructor(
    @Inject(APP_CONFIG) private readonly cfg:AppConfig,
    private readonly db:DatabaseService,
    private readonly checkout:CheckoutService,
  ) {}
  onModuleInit() {
    // Continue releasing staging holds even if new orders have been disabled.
    // An auth-only replica must not run any commerce maintenance.
    if (this.cfg.appEnv !== "staging" || this.cfg.authIssuerOnly) return;
    const sweep = () => {
      if (this.pending) return;
      this.pending = this.releaseExpired().then(()=>undefined)
        .catch(() => this.logger.error("Could not release expired staging reservations"))
        .finally(() => { this.pending = undefined; });
    };
    this.timer = setInterval(sweep, 15_000);
    this.timer.unref();
  }
  async onApplicationShutdown() {
    if (this.timer) clearInterval(this.timer);
    await this.pending;
  }
  private assertStaging(creating: boolean) {
    if (this.cfg.appEnv !== "staging" || (creating && !this.cfg.checkoutStagingOrders)) {
      throw new VelnoxError("DEPENDENCY_UNAVAILABLE","staging orders are not enabled");
    }
  }
  private async authorize(client:PoolClient, actor:Actor) {
    // Order reads and cancellation stay available with carrier config disabled.
    await this.checkout.actorOwnsCheckout(client,actor,true,false);
  }

  private async release(client:PoolClient, group:OrderGroup, status:"cancelled"|"expired") {
    if (group.status !== "unpaid_staging") return group;
    // The group is locked by every caller, including prepareSandboxPayment.
    // Neither a local timeout nor a back button proves the provider cannot take payment.
    const {rowCount:blocked} = await client.query(
      "SELECT 1 FROM public.staging_payment_attempts WHERE order_group_id=$1 AND state <> 'closed_unpaid'",
      [group.id],
    );
    if (blocked) {
      return group;
    }
    const {rows} = await client.query<ReservationLine>(
      `SELECT v.id AS variant_id,i.quantity
        FROM public.orders o JOIN public.order_items i ON i.order_id=o.id
        JOIN public.variants v ON v.id=i.variant_id
        WHERE o.staging_group_id=$1::uuid
        ORDER BY v.id FOR UPDATE OF v`,[group.id],
    );
    if (!rows.length) throw new VelnoxError("INVARIANT_VIOLATION","staging reservation has no items");
    for (const line of rows) {
      const result = await client.query("UPDATE public.variants SET reserved=reserved-$2 WHERE id=$1::uuid AND reserved>=$2",[line.variant_id,line.quantity]);
      if (!result.rowCount) throw new VelnoxError("INVARIANT_VIOLATION","could not release staging reservation");
    }
    await client.query("UPDATE public.orders SET status=$2 WHERE staging_group_id=$1::uuid",[group.id,status]);
    const {rows:[saved]} = await client.query<OrderGroup>(
      `UPDATE public.staging_order_groups SET status=$2,released_at=clock_timestamp()
       WHERE id=$1::uuid AND status='unpaid_staging' RETURNING ${FIELDS}`,[group.id,status],
    );
    if (!saved) throw new VelnoxError("INVARIANT_VIOLATION","reservation release could not be recorded");
    return saved;
  }

  async releaseExpired(limit=20) {
    this.assertStaging(false);
    let count = 0;
    for (let i=0;i<limit;i++) {
      const didRelease = await this.db.transaction(async client => {
        const {rows:[group]} = await client.query<OrderGroup>(
          `SELECT ${FIELDS} FROM public.staging_order_groups
           WHERE status='unpaid_staging' AND reservation_expires_at <= clock_timestamp()
             AND NOT EXISTS (SELECT 1 FROM public.staging_payment_attempts p
               WHERE p.order_group_id=staging_order_groups.id AND p.state <> 'closed_unpaid')
           ORDER BY reservation_expires_at,id LIMIT 1 FOR UPDATE SKIP LOCKED`,
        );
        if (!group) return false;
        return (await this.release(client,group,"expired")).status === "expired";
      });
      if (!didRelease) break;
      count++;
    }
    return count;
  }

  async create(actor:Actor, body:unknown) {
    this.assertStaging(true);
    const req = exactly(body,["quoteId","idempotencyKey"]);
    const id = identifier(req.quoteId,"quoteId");
    const key = identifier(req.idempotencyKey,"idempotencyKey");
    return this.db.transaction(async client => {
      await this.authorize(client,actor);
      const {rows:[replay]} = await client.query<OrderGroup>(
        `SELECT ${FIELDS} FROM public.staging_order_groups WHERE buyer_id=$1::uuid AND idempotency_key=$2::uuid FOR UPDATE`,
        [actor.userId,key],
      );
      if (replay) {
        if (replay.quote_id !== id) throw new VelnoxError("IDEMPOTENCY_MISMATCH","idempotency key already used for a different quote");
        return orderView(replay.expired ? await this.release(client,replay,"expired") : replay);
      }
      const {rows:[prior]} = await client.query<OrderGroup>(
        `SELECT ${FIELDS} FROM public.staging_order_groups
          WHERE buyer_id=$1::uuid AND (quote_id=$2::uuid OR status='unpaid_staging')
          ORDER BY (quote_id=$2::uuid) DESC LIMIT 1 FOR UPDATE`,[actor.userId,id],
      );
      if (prior?.quote_id === id) throw new VelnoxError("CONFLICT","quote already used for a staging order");
      if (prior) throw new VelnoxError("CONFLICT","cancel the existing staging order before reserving again");

      const {lines,chosen,subtotal,shippingSatang,final,destination} = await this.checkout.revalidateSelectedForOrder(client,actor.userId,id);
      const groups=chosen.map(({storeId,offer}) => ({
        storeId,offer,lines:lines.filter(l=>l.storeId===storeId),
      })).map(group=>({...group,amount:group.offer.priceSatang+group.lines.reduce((sum,l)=>sum+l.unitPriceSatang*l.quantity,0)}));
      const discounts = final.platformRoundingDiscountSatang === 0 ? groups.map(()=>0) :
        allocate(final.platformRoundingDiscountSatang,groups.map(g=>g.amount));
      const suborders = groups.map((group,i) => ({
        id:randomUUID(),storeId:group.storeId,offer:group.offer,
        totalSatang:group.amount-discounts[i]!,roundingDiscountSatang:discounts[i]!,
      }));
      const snapshot={currency:"THB",subtotalSatang:subtotal,shippingSatang,...final,suborders,destination};
      if (suborders.reduce((sum,o)=>sum+o.totalSatang,0) !== final.payableSatang) {
        throw new VelnoxError("INVARIANT_VIOLATION","staging order suborder totals must sum to the payable total");
      }
      const {rows:[order]} = await client.query<OrderGroup>(
        `INSERT INTO public.staging_order_groups(buyer_id,quote_id,idempotency_key,snapshot,reservation_expires_at)
         SELECT $1::uuid,$2::uuid,$3::uuid,$4::jsonb,clock_timestamp()+interval '5 minutes'
         FROM public.checkout_quotes WHERE id=$2::uuid AND buyer_id=$1::uuid AND expires_at > clock_timestamp()
         RETURNING ${FIELDS}`,
        [actor.userId,id,key,JSON.stringify(snapshot)],
      );
      if (!order) throw new VelnoxError("QUOTE_EXPIRED","request a fresh quote");
      for (const sub of suborders) {
        await client.query(
          "INSERT INTO public.orders(id,buyer_id,store_id,status,total_satang,staging_group_id) VALUES ($1,$2,$3,'unpaid_staging',$4,$5)",
          [sub.id,actor.userId,sub.storeId,sub.totalSatang,order.id],
        );
      }
      for (const line of lines) {
        const sub = suborders.find(o=>o.storeId===line.storeId);
        if (!sub) throw new VelnoxError("INVARIANT_VIOLATION","staging order missing store allocation");
        const reserved=await client.query("UPDATE public.variants SET reserved=reserved+$2 WHERE id=$1::uuid AND stock-reserved >= $2",[line.variantId,line.quantity]);
        if (!reserved.rowCount) throw new VelnoxError("INSUFFICIENT_STOCK","stock no longer available");
        const savedLine = await client.query(
          `INSERT INTO public.order_items(id,order_id,variant_id,quantity,unit_satang,snapshot)
           SELECT gen_random_uuid(),$1,v.id,$3,$4,jsonb_build_object(
             'variantId',v.id,'storeId',p.store_id,'title',p.title,'sku',v.sku
           )
             FROM public.variants v JOIN public.products p ON p.id=v.product_id
            WHERE v.id=$2 AND p.store_id=$5`,
          [sub.id,line.variantId,line.quantity,line.unitPriceSatang,line.storeId],
        );
        if (!savedLine.rowCount) throw new VelnoxError("INVARIANT_VIOLATION","staging item store does not match the parcel");
      }
      return orderView(order);
    });
  }

  // Internal only: no controller, no Stripe call. Future caller must verify
  // its context is connected to the sandbox before supplying paymentMode.
  async prepareSandboxPayment(actor:Actor,idInput:unknown,paymentMode:"disabled"|"sandbox"|"live") {
    this.assertStaging(true);
    if (paymentMode !== "sandbox") {
      throw new VelnoxError("DEPENDENCY_UNAVAILABLE","sandbox payments are not enabled");
    }
    const id=identifier(idInput,"orderId");
    return this.db.transaction(async client => {
      await this.authorize(client,actor);
      const order=await this.owned(client,actor.userId,id);
      if (order.status !== "unpaid_staging" || order.expired) {
        throw new VelnoxError("CONFLICT","payment requires an active unpaid staging order");
      }
      const {rows:[saved]}=await client.query<PaymentFence>(
        "SELECT * FROM public.staging_payment_attempts WHERE order_group_id=$1",[id],
      );
      const result=(row:PaymentFence)=>({
        orderId:id,idempotencyKey:row.provider_idempotency_key,
        payableSatang:Number(row.payable_satang),currency:row.currency,
        expiresAtSeconds:Math.floor(row.checkout_expires_at.getTime()/1000),
        state:row.state,sessionId:row.provider_session_id,
      });
      if (saved) return {...result(saved), created:false};
      const {rows:[clock]}=await client.query<{now_ms:string}>(
        "SELECT floor(extract(epoch FROM clock_timestamp())*1000)::bigint AS now_ms",
      );
      if (!clock) throw new VelnoxError("INVARIANT_VIOLATION","database clock unavailable");
      const nowMs=Number(clock.now_ms);
      if (nowMs >= order.reservation_expires_at.getTime()) {
        throw new VelnoxError("CONFLICT","payment requires an active unpaid staging order");
      }
      // Extend only the order explicitly prepared for payment, not every cart/order.
      const reservationExpiresAtMs=Math.max(order.reservation_expires_at.getTime(), nowMs+34*60_000);
      const plan=planSandboxHostedSession({
        paymentMode,status:order.status,currency:String(order.snapshot.currency),
        payableSatang:typeof order.snapshot.payableSatang === "number" ? order.snapshot.payableSatang : NaN,
        nowMs,reservationExpiresAtMs,
      });
      if (plan.state !== "eligible" || !validSandboxStripeAmount(plan.payableSatang)) {
        throw new VelnoxError("CONFLICT","order is not eligible for a sandbox payment");
      }
      await client.query(
        "UPDATE public.staging_order_groups SET reservation_expires_at=to_timestamp($2::double precision/1000) WHERE id=$1",
        [id,reservationExpiresAtMs],
      );
      const {rows:[attempt]}=await client.query<PaymentFence>(
        `INSERT INTO public.staging_payment_attempts
          (order_group_id,provider_idempotency_key,payable_satang,currency,checkout_expires_at)
         VALUES ($1,$2,$3,$4,to_timestamp($5)) RETURNING *`,
        [id,randomUUID(),plan.payableSatang,plan.currency,plan.expiresAtSeconds],
      );
      if (!attempt) throw new VelnoxError("INVARIANT_VIOLATION","could not persist a payment attempt");
      return {...result(attempt),created:true};
    });
  }

  // Internal only. Bind before returning a hosted URL to any caller.
  async bindSandboxSession(actor:Actor, order:SavedCheckout, seen:ObservedCheckout) {
    this.assertStaging(true);
    if (seen.observation!=="open" || !/^cs_test_[A-Za-z0-9]+$/.test(seen.sessionId)) {
      throw new VelnoxError("CONFLICT","Stripe Checkout is not open");
    }
    await this.db.transaction(async client => {
      await this.authorize(client,actor);
      const group=await this.owned(client,actor.userId,order.orderId);
      if(group.status!=="unpaid_staging"||group.expired) throw new VelnoxError("CONFLICT","order no longer awaiting payment");
      const result=await client.query(
        `UPDATE public.staging_payment_attempts SET state='open',provider_session_id=$3
           WHERE order_group_id=$1 AND provider_idempotency_key=$2
             AND (state='creating' OR (state='open' AND provider_session_id=$3))
             AND payable_satang=$4 AND currency=$5 AND checkout_expires_at=to_timestamp($6)`,
        [order.orderId,order.idempotencyKey,seen.sessionId,order.payableSatang,order.currency,order.expiresAtSeconds],
      );
      if(!result.rowCount) throw new VelnoxError("CONFLICT","could not bind Stripe Checkout");
    });
  }

  async getBoundSandboxCheckout(orderId:string,attemptKey:string,sessionId:string):Promise<SavedCheckout> {
    this.assertStaging(false);
    const {rows:[row]}=await this.db.query<PaymentFence>(
      "SELECT * FROM public.staging_payment_attempts WHERE order_group_id=$1 AND provider_idempotency_key=$2 AND provider_session_id=$3",
      [orderId,attemptKey,sessionId],
    );
    if(!row) throw new VelnoxError("NOT_FOUND","bound Stripe Checkout not found");
    return {orderId,idempotencyKey:attemptKey,payableSatang:Number(row.payable_satang),
      currency:row.currency,expiresAtSeconds:Math.floor(row.checkout_expires_at.getTime()/1000)};
  }

  /** Internal read-only staging report. Flags a case for human review, never releases stock. */
  async listSandboxPaymentReview(actor:Actor, limit=20) {
    this.assertStaging(false);
    if (this.cfg.authIssuerOnly || actor.mfaVerified!==true ||
      !actor.grants.some(g=>g.role==="superadmin"&&g.storeId===undefined)) {
      throw new VelnoxError("FORBIDDEN","sandbox payment review requires platform administrator MFA");
    }
    if (!Number.isInteger(limit) || limit<1 || limit>50) {
      throw new VelnoxError("VALIDATION_FAILED","payment review limit must be 1 through 50");
    }
    const {rows}=await this.db.query<{
      orderId:string;reason:ReviewReason;reviewSince:Date;
    }>(
      `WITH review_clock AS (SELECT statement_timestamp() AS now)
        SELECT p.order_group_id AS "orderId",
          CASE p.state WHEN 'creating' THEN 'session_unconfirmed'
            WHEN 'open' THEN 'expired_session_unresolved'
            ELSE 'processing_past_expiry' END AS reason,
          CASE p.state WHEN 'creating' THEN p.created_at + interval '1 minute'
            ELSE p.checkout_expires_at END AS "reviewSince"
        FROM public.staging_payment_attempts p
        JOIN public.staging_order_groups o ON o.id=p.order_group_id
        CROSS JOIN review_clock c
        WHERE o.status='unpaid_staging' AND (
          (p.state='creating' AND p.provider_session_id IS NULL
           AND p.created_at + interval '1 minute' <= c.now)
          OR (p.state IN ('open','processing') AND p.checkout_expires_at <= c.now)
        )
        ORDER BY "reviewSince",p.order_group_id LIMIT $1`,[limit],
    );
    return rows.map(row=>({...row,reviewSince:row.reviewSince.toISOString()}));
  }

  // Caller supplies ONLY a bound, freshly retrieved observation from StripeSandboxCheckout.
  // Lock the group first, same order as expiry/cancellation/preparation.
  async reconcileSandboxPayment(order:SavedCheckout,seen:ObservedCheckout,eventId:string) {
    this.assertStaging(false);
    return this.db.transaction(async client => {
      const {rows:[group]}=await client.query<OrderGroup>(
        `SELECT ${FIELDS} FROM public.staging_order_groups WHERE id=$1 FOR UPDATE`,[order.orderId],
      );
      const {rows:[attempt]}=await client.query<PaymentFence>(
        "SELECT * FROM public.staging_payment_attempts WHERE order_group_id=$1 AND provider_idempotency_key=$2 AND provider_session_id=$3 FOR UPDATE",
        [order.orderId,order.idempotencyKey,seen.sessionId],
      );
      if(!group||!attempt||Number(attempt.payable_satang)!==order.payableSatang||
         attempt.currency!==order.currency||attempt.checkout_expires_at.getTime()/1000!==order.expiresAtSeconds||
         (attempt.provider_intent_id&&seen.paymentIntentId!==attempt.provider_intent_id)) {
        throw new VelnoxError("INVARIANT_VIOLATION","Stripe Checkout binding does not match");
      }
      if(seen.observation==="manual_review") throw new VelnoxError("CONFLICT","Stripe payment must be reviewed");
      const inserted=await client.query(
        "INSERT INTO public.staging_stripe_events(event_id,order_group_id) VALUES ($1,$2) ON CONFLICT DO NOTHING",
        [eventId,group.id],
      );
      if(!inserted.rowCount) {
        const {rows:[existing]}=await client.query<{order_group_id:string}>(
          "SELECT order_group_id FROM public.staging_stripe_events WHERE event_id=$1",[eventId],
        );
        if(existing?.order_group_id!==group.id) throw new VelnoxError("CONFLICT","Stripe event belongs to another order");
        return "duplicate" as const;
      }
      if (attempt.state==="paid"||attempt.state==="closed_unpaid") {
        if ((attempt.state==="paid"&&seen.observation==="closed_unpaid")||
            (attempt.state==="closed_unpaid"&&seen.observation==="paid")) {
          throw new VelnoxError("CONFLICT","conflicting terminal Stripe result requires review");
        }
        return "already_terminal" as const;
      }
      if(group.status!=="unpaid_staging") throw new VelnoxError("CONFLICT","Stripe order is not awaiting payment");
      if(attempt.state==="processing"&&seen.observation==="open") return "stale" as const;
      if(seen.observation==="paid"&&!seen.paymentIntentId) throw new VelnoxError("CONFLICT","Stripe payment has no verified intent");

      await client.query(
        "UPDATE public.staging_payment_attempts SET state=$2,provider_intent_id=coalesce($3,provider_intent_id) WHERE order_group_id=$1",
        [group.id,seen.observation,seen.paymentIntentId],
      );
      if(seen.observation==="closed_unpaid") {
        await this.release(client,group,"expired");
      } else if(seen.observation==="paid") {
        const {rows}=await client.query<ReservationLine>(
          `SELECT v.id AS variant_id,i.quantity FROM public.orders o
           JOIN public.order_items i ON i.order_id=o.id JOIN public.variants v ON v.id=i.variant_id
           WHERE o.staging_group_id=$1 ORDER BY v.id FOR UPDATE OF v`,[group.id],
        );
        if(!rows.length) throw new VelnoxError("INVARIANT_VIOLATION","payment reservation has no items");
        for(const line of rows) {
          const result=await client.query(
            "UPDATE public.variants SET reserved=reserved-$2,stock=stock-$2 WHERE id=$1 AND reserved>=$2 AND stock>=$2",
            [line.variant_id,line.quantity],
          );
          if(!result.rowCount) throw new VelnoxError("INVARIANT_VIOLATION","payment reservation could not be consumed");
        }
        await client.query("UPDATE public.orders SET status='paid_staging' WHERE staging_group_id=$1",[group.id]);
        await client.query(
          "UPDATE public.staging_order_groups SET status='paid_staging',released_at=clock_timestamp() WHERE id=$1",[group.id],
        );
      }
      return seen.observation;
    });
  }

  private async owned(client:PoolClient,buyerId:string,id:string) {
    const {rows:[order]} = await client.query<OrderGroup>(
      `SELECT ${FIELDS} FROM public.staging_order_groups WHERE id=$1::uuid AND buyer_id=$2::uuid FOR UPDATE`,[id,buyerId],
    );
    if (!order) throw new VelnoxError("NOT_FOUND","staging order not found");
    return order;
  }

  async list(actor:Actor) {
    this.assertStaging(false);
    return this.db.transaction(async client => {
      await this.authorize(client,actor);
      const {rows} = await client.query<{
        orderId:string;
        status:Status;
        createdAt:Date;
        payableSatang:unknown;
      }>(`SELECT id AS "orderId",status,created_at AS "createdAt",
           snapshot->'payableSatang' AS "payableSatang"
        FROM public.staging_order_groups
        WHERE buyer_id=$1::uuid
        ORDER BY created_at DESC,id DESC LIMIT 25`, [actor.userId]);
      return {items:rows.map(row=>{
        if(typeof row.payableSatang!=="number"||!Number.isSafeInteger(row.payableSatang)||row.payableSatang<0){
          throw new VelnoxError("INVARIANT_VIOLATION","invalid staging order amount");
        }
        // Never return the snapshot, addresses, carrier IDs or payment references.
        // Read-only: pending or expired holds remain the sweeper's responsibility.
        return {orderId:row.orderId,status:row.status,createdAt:row.createdAt.toISOString(),payableSatang:row.payableSatang};
      })};
    });
  }

  async get(actor:Actor, idInput:unknown) {
    this.assertStaging(false);
    const id=identifier(idInput,"orderId");
    return this.db.transaction(async client => {
      await this.authorize(client,actor);
      const order=await this.owned(client,actor.userId,id);
      return orderView(order.expired ? await this.release(client,order,"expired") : order);
    });
  }

  async cancel(actor:Actor,idInput:unknown) {
    this.assertStaging(false);
    const id=identifier(idInput,"orderId");
    return this.db.transaction(async client => {
      await this.authorize(client,actor);
      const order=await this.owned(client,actor.userId,id);
      const saved=await this.release(client,order,order.expired ? "expired" : "cancelled");
      if (saved.status === "unpaid_staging") {
        throw new VelnoxError("CONFLICT","payment outcome must be verified before cancelling");
      }
      return orderView(saved);
    });
  }
}
