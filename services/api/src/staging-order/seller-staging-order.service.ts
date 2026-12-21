import { Inject, Injectable } from "@nestjs/common";
import { VelnoxError, type Actor } from "@velnox/business-core";
import { RbacService } from "../auth/rbac.service.js";
import { UUID } from "../checkout/checkout-offers.js";
import { APP_CONFIG, type AppConfig } from "../config.js";
import { DatabaseService } from "../database/database.service.js";

interface Line {
  variantId: string;
  title: string;
  sku: string;
  quantity: number;
  unitPriceSatang: string;
}
interface SellerOrder {
  id: string;
  status: "unpaid_staging" | "cancelled" | "expired" | "paid_staging";
  created_at: Date;
  total_satang: string;
  currency: "THB";
  shipping_satang: string | null;
  rounding_discount_satang: string | null;
  carrier_name: string | null;
  service_name: string | null;
  lines: Line[];
}

function money(value: string | null): number {
  if (typeof value !== "string" || !/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) {
    throw new VelnoxError("INVARIANT_VIOLATION", "staging order amount is unavailable");
  }
  return Number(value);
}

@Injectable()
export class SellerStagingOrderService {
  constructor(
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
    private readonly db: DatabaseService,
    private readonly rbac: RbacService,
  ) {}

  async list(actor: Actor, storeIdInput: string) {
    if (this.cfg.appEnv !== "staging" || this.cfg.authIssuerOnly) {
      throw new VelnoxError("DEPENDENCY_UNAVAILABLE", "seller staging order reads are not enabled");
    }
    if (typeof storeIdInput !== "string" || !UUID.test(storeIdInput)) {
      throw new VelnoxError("VALIDATION_FAILED", "storeId must be a UUID");
    }
    const storeId = storeIdInput.toLowerCase();
    this.rbac.assertPermission(actor, "order.read.store", { storeId });

    return this.db.transaction(async client => {
      // Recheck and lock the current membership rather than relying on a prior guard read
      // across a revocation. Never grant a platform-wide account access to seller orders.
      const member = await client.query(
        `SELECT 1 FROM public.store_members
          WHERE store_id=$1 AND user_id=$2 AND revoked_at IS NULL
            AND role IN ('seller_owner','seller_catalog_staff','seller_fulfillment_staff')
          FOR SHARE`, [storeId, actor.userId],
      );
      if (!member.rowCount) throw new VelnoxError("FORBIDDEN", "active store order access is required");

      const { rows } = await client.query<SellerOrder>(
        `WITH recent AS (
           SELECT id,store_id,status,created_at,total_satang,currency,staging_group_id
             FROM public.orders
            WHERE store_id=$1 AND staging_group_id IS NOT NULL
            ORDER BY created_at DESC,id DESC LIMIT 25
         )
         SELECT o.id,o.status,o.created_at,o.total_satang,o.currency,
                sub.value->'offer'->>'priceSatang' AS shipping_satang,
                sub.value->>'roundingDiscountSatang' AS rounding_discount_satang,
                sub.value->'offer'->>'carrierName' AS carrier_name,
                sub.value->'offer'->>'serviceName' AS service_name,
                COALESCE(lines.items,'[]'::jsonb) AS lines
           FROM recent o JOIN public.staging_order_groups g ON g.id=o.staging_group_id
           LEFT JOIN LATERAL (
             SELECT element.value
               FROM jsonb_array_elements(g.snapshot->'suborders') element
              WHERE element.value->>'id'=o.id::text AND element.value->>'storeId'=o.store_id::text
              LIMIT 1
           ) sub ON true
           LEFT JOIN LATERAL (
             SELECT jsonb_agg(jsonb_build_object(
               'variantId',i.variant_id,'title',COALESCE(i.snapshot->>'title',p.title),
               'sku',COALESCE(i.snapshot->>'sku',v.sku),'quantity',i.quantity,
               'unitPriceSatang',i.unit_satang::text
             ) ORDER BY i.id) AS items
               FROM public.order_items i
               JOIN public.variants v ON v.id=i.variant_id
               JOIN public.products p ON p.id=v.product_id AND p.store_id=o.store_id
              WHERE i.order_id=o.id
           ) lines ON true
          ORDER BY o.created_at DESC,o.id DESC`, [storeId],
      );
      return { items: rows.map(row => {
        if (!row.carrier_name || !row.service_name || row.lines.length === 0) {
          throw new VelnoxError("INVARIANT_VIOLATION", "staging order parcel or lines are unavailable");
        }
        const totalSatang = money(row.total_satang);
        const shippingSatang = money(row.shipping_satang);
        const roundingDiscountSatang = money(row.rounding_discount_satang);
        const lines = row.lines.map(line => ({
          variantId: line.variantId, title: line.title, sku: line.sku,
          quantity: line.quantity, unitPriceSatang: money(line.unitPriceSatang),
        }));
        const allocated = lines.reduce((sum,line) => sum + line.unitPriceSatang * line.quantity, shippingSatang);
        if (!Number.isSafeInteger(allocated) || totalSatang !== allocated - roundingDiscountSatang) {
          throw new VelnoxError("INVARIANT_VIOLATION", "staging parcel total does not match its items");
        }
        return {
          id: row.id, status: row.status, createdAt: row.created_at.toISOString(), currency: row.currency,
          totalSatang, shippingSatang, roundingDiscountSatang,
          carrierName: row.carrier_name, serviceName: row.service_name, lines,
        };
      }) };
    });
  }
}
