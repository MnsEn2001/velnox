import { Injectable } from "@nestjs/common";
import { VelnoxError, type Actor } from "@velnox/business-core";
import type { PoolClient } from "pg";
import { RbacService } from "../auth/rbac.service.js";
import { DatabaseService } from "../database/database.service.js";

const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const MAX_CART_LINES = 100;
const MAX_SATANG = BigInt(Number.MAX_SAFE_INTEGER);
const PUBLIC_VARIANT_QUERY = `
 SELECT p.id AS product_id, p.title, s.id AS store_id, s.name AS store_name,
        v.sku, v.price_satang::text, v.stock - v.reserved AS free_stock
 FROM public.variants v
 JOIN public.products p ON p.id=v.product_id AND p.status='published'
 JOIN public.stores s ON s.id=p.store_id AND s.status='approved'
`;

type CartStatus = "available" | "stock_changed" | "not_public" | "invalid_price";
interface PublicVariant {
  product_id: string;
  title: string;
  store_id: string;
  store_name: string;
  sku: string;
  price_satang: string;
  free_stock: number;
}
interface CartLine {
  variant_id: string;
  quantity: number;
  product_id: string | null;
  title: string | null;
  store_id: string | null;
  store_name: string | null;
  sku: string | null;
  price_satang: string | null;
  free_stock: number | null;
}
function identifier(value: unknown): string {
  if (typeof value !== "string" || !UUID.test(value)) {
    throw new VelnoxError("VALIDATION_FAILED", "variantId must be a UUID");
  }
  return value;
}
function readQuantity(input: unknown): number {
  if (input === null || typeof input !== "object" || Array.isArray(input) ||
      Object.keys(input).length !== 1 || !Object.hasOwn(input, "quantity")) {
    throw new VelnoxError("VALIDATION_FAILED", "send only quantity");
  }
  const quantity = (input as Record<string, unknown>).quantity;
  if (typeof quantity !== "number" || !Number.isInteger(quantity) || quantity < 1 || quantity > 99) {
    throw new VelnoxError("VALIDATION_FAILED", "quantity must be an integer from 1 to 99");
  }
  return quantity;
}

@Injectable()
export class CartService {
  constructor(private readonly db: DatabaseService, private readonly rbac: RbacService) {}

  private ownCart(actor: Actor): string {
    this.rbac.assertPermission(actor, "cart.manage.own", { ownerId: actor.userId });
    return actor.userId;
  }

  private async assertActiveBuyer(client: PoolClient, buyerId: string, writing: boolean) {
    const active = await client.query(
      `SELECT 1 FROM public.users u
         JOIN public.user_roles r ON r.user_id=u.id AND r.role='buyer' AND r.revoked_at IS NULL
        WHERE u.id=$1::uuid AND u.status='active'
        ${writing ? "FOR UPDATE OF u FOR SHARE OF r" : ""}`,
      [buyerId],
    );
    if (!active.rowCount) throw new VelnoxError("FORBIDDEN", "an active buyer grant is required");
  }

  private async view(client: PoolClient, buyerId: string) {
    const {rows} = await client.query<CartLine>(
      `SELECT c.variant_id, c.quantity, a.*
         FROM public.shopper_cart_items c
         LEFT JOIN LATERAL (${PUBLIC_VARIANT_QUERY} WHERE v.id=c.variant_id) a ON true
        WHERE c.buyer_id=$1::uuid
        ORDER BY c.created_at, c.variant_id`,
      [buyerId],
    );

    let subtotal = 0n;
    let hasUnavailableItems = false;
    const items = rows.map(row => {
      const unit = row.price_satang === null ? null : BigInt(row.price_satang);
      const line = unit === null ? null : unit * BigInt(row.quantity);
      let status: CartStatus;
      if (unit === null || line === null || row.free_stock === null) status = "not_public";
      else if (unit < 0n || line > MAX_SATANG) status = "invalid_price";
      else if (row.free_stock < row.quantity) status = "stock_changed";
      else {
        status = "available";
        subtotal += line;
      }
      if (status !== "available") hasUnavailableItems = true;
      return {
        variantId: row.variant_id, quantity: row.quantity, status,
        productId: row.product_id, title: row.title, sku: row.sku,
        storeId: row.store_id, storeName: row.store_name,
        unitPriceSatang: unit !== null && unit >= 0n && unit <= MAX_SATANG ? Number(unit) : null,
        lineTotalSatang: status === "available" && line !== null ? Number(line) : null,
      };
    });

    return {
      currency: "THB" as const, items,
      subtotalSatang: subtotal <= MAX_SATANG ? Number(subtotal) : null,
      hasUnavailableItems,
    };
  }

  async get(actor: Actor) {
    const buyerId = this.ownCart(actor);
    return this.db.transaction(async client => {
      await this.assertActiveBuyer(client, buyerId, false);
      return this.view(client, buyerId);
    });
  }

  async put(actor: Actor, variant: unknown, input: unknown) {
    const buyerId = this.ownCart(actor);
    const variantId = identifier(variant);
    const quantity = readQuantity(input);
    return this.db.transaction(async client => {
      // Serializes mutations and the line-cap check for the same buyer. Stock
      // validation is not reservation; checkout must reprice and lock inventory.
      await this.assertActiveBuyer(client, buyerId, true);
      const {rows:[row]} = await client.query<PublicVariant>(
        PUBLIC_VARIANT_QUERY + " WHERE v.id=$1::uuid", [variantId],
      );
      if (!row) throw new VelnoxError("NOT_FOUND", "variant not available to buyers");
      if (row.free_stock < quantity) throw new VelnoxError("INSUFFICIENT_STOCK", "quantity exceeds available stock");
      if (BigInt(row.price_satang) * BigInt(quantity) > MAX_SATANG) {
        throw new VelnoxError("VALIDATION_FAILED", "quantity and current price exceed safe cart limits");
      }

      const check = await client.query<{ count: number; exists: boolean }>(
        `SELECT count(*)::int AS count, COALESCE(bool_or(variant_id=$2::uuid), false) AS exists
           FROM public.shopper_cart_items WHERE buyer_id=$1::uuid`,
        [buyerId, variantId],
      );
      const limits = check.rows[0];
      if (!limits) throw new VelnoxError("INVARIANT_VIOLATION", "could not verify cart limits");
      if (!limits.exists && limits.count >= MAX_CART_LINES) {
        throw new VelnoxError("CONFLICT", "cart has the maximum number of lines");
      }

      await client.query(
        `INSERT INTO public.shopper_cart_items(buyer_id,variant_id,quantity)
         VALUES($1::uuid,$2::uuid,$3)
         ON CONFLICT (buyer_id,variant_id) DO UPDATE SET quantity=EXCLUDED.quantity,updated_at=now()
         WHERE shopper_cart_items.quantity IS DISTINCT FROM EXCLUDED.quantity`,
        [buyerId, variantId, quantity],
      );
      const cart = await this.view(client, buyerId);
      if (cart.subtotalSatang === null) {
        throw new VelnoxError("CONFLICT", "cart subtotal exceeds safe limits");
      }
      return cart;
    });
  }

  async remove(actor: Actor, variant: unknown) {
    const buyerId = this.ownCart(actor);
    const variantId = identifier(variant);
    return this.db.transaction(async client => {
      await this.assertActiveBuyer(client, buyerId, true);
      await client.query(
        "DELETE FROM public.shopper_cart_items WHERE buyer_id=$1::uuid AND variant_id=$2::uuid",
        [buyerId, variantId],
      );
      return this.view(client, buyerId);
    });
  }
}
