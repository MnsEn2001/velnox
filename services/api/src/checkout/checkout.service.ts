import { Inject, Injectable } from "@nestjs/common";
import { VelnoxError, finalizeWholeBaht, type Actor } from "@velnox/business-core";
import type {PoolClient} from "pg";
import {RbacService} from "../auth/rbac.service.js";
import {APP_CONFIG, type AppConfig} from "../config.js";
import {DatabaseService} from "../database/database.service.js";
import {exactly, UUID, quoteId, requestedSelections, shippingOffers, type Selection, type Shipment} from "./checkout-offers.js";

export interface CheckoutLine {
  variantId: string;
  storeId: string;
  quantity: number;
  unitPriceSatang: number;
  cartUpdatedAt: string;
}
interface Selected extends ReturnType<typeof finalizeWholeBaht> {
  selections: Selection[];
  shippingSatang: number;
}
interface Quote {
  id: string;
  postal_code: string;
  address_id: string | null;
  address_revision: string | null;
  lines: CheckoutLine[];
  shipments: Shipment[];
  subtotal_satang: string;
  expires_at: Date;
  expired: boolean;
  selection: Selected | null;
}
interface CartRow {
  variant_id: string;
  store_id: string;
  quantity: number;
  price_satang: string;
  updated_at: string;
  is_available: boolean;
}
const MAX_SATANG = BigInt(Number.MAX_SAFE_INTEGER);
const QUOTE_FIELDS = "id, postal_code, address_id, address_revision, lines, shipments, subtotal_satang, expires_at, expires_at <= clock_timestamp() AS expired, selection";
const quoteConflict = () => new VelnoxError("CONFLICT", "checkout changed; request a fresh quote");

function destinationView(quote:Quote) {
  return quote.address_id ? {kind:"saved" as const,addressId:quote.address_id,postalCode:quote.postal_code}
    : {kind:"postal" as const,postalCode:quote.postal_code};
}
function cartView(quote: Quote) {
  return {
    quoteId: quote.id, expiresAt: quote.expires_at.toISOString(), currency: "THB" as const,
    status: quote.selection ? "selected" as const : "open" as const,
    subtotalSatang: Number(quote.subtotal_satang), shipments: quote.shipments,
    destination: destinationView(quote),
    ...(quote.selection ?? {}),
  };
}
function canonicalSnapshot(lines: CheckoutLine[]) {
  return JSON.stringify(lines.map(l => [l.variantId,l.storeId,l.quantity,l.unitPriceSatang,l.cartUpdatedAt]));
}
function canonicalShipments(shipments: Shipment[]) {
  return JSON.stringify(shipments.map(ship => [ship.storeId,
    ship.offers.map(offer => [offer.offerId, offer.carrierName, offer.serviceName, offer.priceSatang]),
  ]));
}

@Injectable()
export class CheckoutService {
  constructor(
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
    private readonly db: DatabaseService,
    private readonly rbac: RbacService,
  ) {}

  async actorOwnsCheckout(client: PoolClient, actor: Actor, write: boolean, requireQuoteConfig = true) {
    this.rbac.assertPermission(actor,"cart.manage.own",{ownerId: actor.userId});
    const active = await client.query(
      `SELECT 1 FROM public.users u
         JOIN public.user_roles r ON r.user_id=u.id AND r.role='buyer' AND r.revoked_at IS NULL
        WHERE u.id=$1::uuid AND u.status='active'
        ${write ? "FOR UPDATE OF u FOR SHARE OF r" : ""}`, [actor.userId],
    );
    if (!active.rowCount) throw new VelnoxError("FORBIDDEN", "an active buyer grant is required");
    if (requireQuoteConfig && (this.cfg.appEnv !== "staging" || !this.cfg.checkoutStagingShippingOffers)) {
      throw new VelnoxError("DEPENDENCY_UNAVAILABLE", "shipping quotes are not enabled");
    }
  }

  private async cart(client: PoolClient, buyerId: string, reserve = false) {
    if (reserve) {
      // Acquire store/product shared locks before ordered inventory row locks;
      // seller edits also take store and product locks before updating stock.
      await client.query(`SELECT s.id
        FROM public.shopper_cart_items c
        JOIN public.variants v ON v.id=c.variant_id
        JOIN public.products p ON p.id=v.product_id
        JOIN public.stores s ON s.id=p.store_id
        WHERE c.buyer_id=$1::uuid
        ORDER BY s.id,p.id FOR SHARE OF s,p`, [buyerId]);
    }
    const { rows } = await client.query<CartRow>(
      `SELECT v.id AS variant_id, s.id AS store_id, c.quantity,
              v.price_satang::text, (extract(epoch FROM c.updated_at)*1000000)::bigint::text AS updated_at,
              p.status='published' AND s.status='approved' AND v.stock-v.reserved>=c.quantity AS is_available
         FROM public.shopper_cart_items c
         JOIN public.variants v ON v.id=c.variant_id
         JOIN public.products p ON p.id=v.product_id
         JOIN public.stores s ON s.id=p.store_id
        WHERE c.buyer_id=$1::uuid
        ORDER BY c.variant_id
        ${reserve ? "FOR UPDATE OF v FOR SHARE OF c" : "FOR SHARE OF c,v,p,s"}`, [buyerId],
    );
    if (!rows.length || rows.length > 100 || rows.some(r => !r.is_available)) throw quoteConflict();
    let subtotal = 0n;
    const lines: CheckoutLine[] = rows.map(r => {
      const unit = BigInt(r.price_satang);
      if (unit < 0n || unit > MAX_SATANG) throw quoteConflict();
      subtotal += unit * BigInt(r.quantity);
      return {variantId: r.variant_id, storeId: r.store_id, quantity: r.quantity,
        unitPriceSatang: Number(unit), cartUpdatedAt: r.updated_at};
    });
    if (subtotal > MAX_SATANG) throw quoteConflict();
    return {lines, subtotal: Number(subtotal)};
  }

  private async ownAddress(client:PoolClient,buyerId:string,addressId:string) {
    const {rows:[row]}=await client.query<{id:string,revision:string,postal_code:string}>(
      "SELECT id,revision,postal_code FROM public.buyer_addresses WHERE buyer_id=$1 AND id=$2 FOR SHARE",
      [buyerId,addressId],
    );
    return row;
  }

  private async byId(client: PoolClient, buyerId: string, id: string, lock: boolean) {
    const {rows:[row]} = await client.query<Quote>(
      `SELECT ${QUOTE_FIELDS} FROM public.checkout_quotes
        WHERE buyer_id=$1::uuid AND id=$2::uuid ${lock ? "FOR UPDATE" : ""}`, [buyerId,id],
    );
    if (!row) throw new VelnoxError("NOT_FOUND", "quote not found");
    if (row.expired) throw quoteConflict();
    if(row.address_id) {
      const current=await this.ownAddress(client,buyerId,row.address_id);
      if(!current||current.revision!==row.address_revision||current.postal_code!==row.postal_code)throw quoteConflict();
    }
    return row;
  }

  async create(actor: Actor, body: unknown) {
    const saved = body!==null&&typeof body==="object"&&Object.hasOwn(body,"addressId");
    const input=exactly(body,saved?["addressId"]:["postalCode"]);
    const {addressId,postalCode:manual}=input;
    if(saved?(typeof addressId!=="string"||!UUID.test(addressId)):(typeof manual!=="string"||!/^[0-9]{5}$/.test(manual))){
      throw new VelnoxError("VALIDATION_FAILED","send one valid postalCode or owned addressId");
    }
    return this.db.transaction(async client => {
      await this.actorOwnsCheckout(client, actor, true);
      const address=saved?await this.ownAddress(client,actor.userId,String(addressId)):null;
      if(saved&&!address)throw new VelnoxError("NOT_FOUND","address not found");
      const postalCode=address?.postal_code??String(manual);
      const available = shippingOffers(this.cfg.appEnv, this.cfg.checkoutStagingShippingOffers, postalCode);
      const {lines,subtotal} = await this.cart(client, actor.userId);
      const shipments = Array.from(new Set(lines.map(l => l.storeId))).sort()
        .map(storeId => ({storeId,offers:available}));
      const existing = await client.query(
        "SELECT id FROM public.checkout_quotes WHERE buyer_id=$1::uuid AND created_at > clock_timestamp()-interval '15 minutes' LIMIT 20",
        [actor.userId],
      );
      if ((existing.rowCount ?? 0) >= 20) throw new VelnoxError("RATE_LIMITED", "too many recent quotes");
      const {rows:[created]} = await client.query<Quote>(
        `INSERT INTO public.checkout_quotes(buyer_id,postal_code,lines,shipments,subtotal_satang,expires_at,address_id,address_revision)
         VALUES ($1::uuid,$2,$3::jsonb,$4::jsonb,$5,clock_timestamp()+interval '15 minutes',$6,$7)
         RETURNING ${QUOTE_FIELDS}`,
        [actor.userId,postalCode,JSON.stringify(lines),JSON.stringify(shipments),subtotal,address?.id??null,address?.revision??null],
      );
      if (!created) throw new VelnoxError("INVARIANT_VIOLATION", "quote could not be persisted");
      return cartView(created);
    });
  }

  async get(actor: Actor, idInput: unknown) {
    const id = quoteId(idInput);
    return this.db.transaction(async client => {
      await this.actorOwnsCheckout(client, actor, false);
      return cartView(await this.byId(client, actor.userId, id, false));
    });
  }

  async revalidateSelectedForOrder(client: PoolClient, buyerId: string, id: string) {
    // Caller already owns the active buyer lock. Keep the cart, publication and
    // inventory locks within the same transaction that writes the order.
    const quote = await this.byId(client, buyerId, id, true);
    if (!quote.selection) throw new VelnoxError("CONFLICT", "select all shipping offers first");
    const {lines,subtotal} = await this.cart(client, buyerId, true);
    if (canonicalSnapshot(lines) !== canonicalSnapshot(quote.lines) || subtotal !== Number(quote.subtotal_satang)) throw quoteConflict();
    const available = shippingOffers(this.cfg.appEnv, this.cfg.checkoutStagingShippingOffers, quote.postal_code);
    const shipments = Array.from(new Set(lines.map(l => l.storeId))).sort().map(storeId => ({storeId,offers:available}));
    if (canonicalShipments(shipments) !== canonicalShipments(quote.shipments)) throw quoteConflict();
    const selections = requestedSelections({selections:quote.selection.selections});
    if (selections.length !== shipments.length) throw quoteConflict();
    const chosen = shipments.map(shipment => {
      const offer = shipment.offers.find(o => selections.find(s => s.storeId === shipment.storeId)?.offerId === o.offerId);
      if (!offer) throw quoteConflict();
      return {storeId:shipment.storeId,offer};
    });
    const shippingSatang = chosen.reduce((total, s) => total+s.offer.priceSatang, 0);
    if (BigInt(subtotal)+BigInt(shippingSatang)>MAX_SATANG) throw quoteConflict();
    const final = finalizeWholeBaht({merchandiseSatang:subtotal, shippingSatang,taxSatang:0,feeSatang:0,discountSatang:0});
    if (quote.selection.shippingSatang !== shippingSatang || quote.selection.payableSatang !== final.payableSatang) throw quoteConflict();
    return {lines,chosen,subtotal,shippingSatang,final,destination:destinationView(quote)};
  }

  async select(actor: Actor, idInput: unknown, body: unknown) {
    const id = quoteId(idInput);
    const selections = requestedSelections(body);
    return this.db.transaction(async client => {
      await this.actorOwnsCheckout(client, actor, true);
      const quote = await this.byId(client, actor.userId, id, true);
      const used = await client.query("SELECT 1 FROM public.staging_order_groups WHERE buyer_id=$1::uuid AND quote_id=$2::uuid",[actor.userId,id]);
      if (used.rowCount) throw new VelnoxError("CONFLICT", "this quote has already been placed as a staging order");
      const {lines,subtotal} = await this.cart(client, actor.userId);
      if (canonicalSnapshot(lines) !== canonicalSnapshot(quote.lines) || subtotal !== Number(quote.subtotal_satang)) throw quoteConflict();
      const available = shippingOffers(this.cfg.appEnv, this.cfg.checkoutStagingShippingOffers, quote.postal_code);
      const shipments = Array.from(new Set(lines.map(l => l.storeId))).sort().map(storeId => ({storeId,offers:available}));
      if (canonicalShipments(shipments) !== canonicalShipments(quote.shipments)) throw quoteConflict();
      if (selections.length !== shipments.length) throw new VelnoxError("VALIDATION_FAILED", "select one offer per shipment");
      let shippingSatang = 0;
      for (const {storeId,offerId} of selections) {
        const offer = shipments.find(ship => ship.storeId === storeId)?.offers.find(o => o.offerId === offerId);
        if (!offer) throw new VelnoxError("VALIDATION_FAILED", "offer is not eligible for the shipment");
        shippingSatang += offer.priceSatang;
      }
      if (BigInt(subtotal) + BigInt(shippingSatang) > MAX_SATANG) throw quoteConflict();
      const selected = {selections, shippingSatang,
        ...finalizeWholeBaht({merchandiseSatang: subtotal, shippingSatang, taxSatang:0, feeSatang:0, discountSatang:0})};
      const {rows:[saved]} = await client.query<Quote>(
        `UPDATE public.checkout_quotes SET selection=$3::jsonb
          WHERE buyer_id=$1::uuid AND id=$2::uuid AND expires_at > clock_timestamp()
          RETURNING ${QUOTE_FIELDS}`, [actor.userId,id,JSON.stringify(selected)],
      );
      if (!saved) throw quoteConflict();
      return cartView(saved);
    });
  }
}
