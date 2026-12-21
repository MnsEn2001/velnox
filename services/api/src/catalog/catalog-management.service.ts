import { randomUUID } from "node:crypto";
import { Injectable } from "@nestjs/common";
import { VelnoxError, type Actor } from "@velnox/business-core";
import { RbacService } from "../auth/rbac.service.js";
import { asQueryable, enqueueOutbox, writeAudit, type Queryable } from "../common/persistence.js";
import { DatabaseService } from "../database/database.service.js";

const UUID = /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const SLUG = /^[a-z0-9][a-z0-9-]{0,63}$/;
const SKU = /^[A-Z0-9][A-Z0-9._-]{0,63}$/;
const COLUMNS = "id, store_id, title, description, category, status";
const VARIANT_COLUMNS = "id, sku, price_satang::text, stock, reserved";
type ProductStatus = "draft" | "review" | "published" | "suspended";
interface ProductRow {
  id: string; store_id: string; title: string; description: string; category: string | null; status: ProductStatus;
}
interface VariantRow { id: string; sku: string; price_satang: string; stock: number; reserved: number }
function value(input: unknown, label: string, max: number, min = 0): string {
  const s = typeof input === "string" ? input.trim() : "";
  if (typeof input !== "string" || s.length < min || s.length > max || s.includes("\u0000"))
    throw new VelnoxError("VALIDATION_FAILED", `invalid ${label}`);
  return s;
}
function strictRecord(input: unknown, names: string[]): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input) || Object.keys(input).some(k => !names.includes(k)))
    throw new VelnoxError("VALIDATION_FAILED", "invalid request fields");
  return input as Record<string, unknown>;
}
function uuid(input: unknown, label: string) {
  if (typeof input !== "string" || !UUID.test(input)) throw new VelnoxError("VALIDATION_FAILED", `invalid ${label}`);
  return input;
}
function moneyStock(body: Record<string, unknown>) {
  const { priceSatang, stock } = body;
  if (typeof priceSatang !== "number" || !Number.isSafeInteger(priceSatang) || priceSatang <= 0 ||
      typeof stock !== "number" || !Number.isSafeInteger(stock) || stock < 0 || stock > 1_000_000)
    throw new VelnoxError("VALIDATION_FAILED", "priceSatang must be a positive integer; stock must be 0–1000000");
  return { priceSatang, stock };
}
function draftFields(body: Record<string, unknown>) {
  const { category } = body;
  if (typeof category !== "string" || !SLUG.test(category)) throw new VelnoxError("VALIDATION_FAILED", "invalid category");
  return { title: value(body.title, "title", 120, 1), description: value(body.description ?? "", "description", 5000), category };
}
function productView(row: ProductRow) {
  return { id: row.id, storeId: row.store_id, title: row.title, description: row.description, category: row.category, status: row.status };
}
function variantView(row: VariantRow) {
  return { id: row.id, sku: row.sku, priceSatang: Number(row.price_satang), stock: row.stock, reserved: row.reserved };
}

@Injectable()
export class CatalogManagementService {
  constructor(private readonly db: DatabaseService, private readonly rbac: RbacService) {}

  private async assertSeller(q: Queryable, actor: Actor, storeId: string, requireApproved: boolean) {
    this.rbac.assertPermission(actor, "catalog.manage.store", { storeId });
    const { rows } = await q.query<{ status: string }>(`
      SELECT st.status FROM stores st JOIN store_members m ON m.store_id = st.id
      WHERE st.id=$1 AND m.user_id=$2 AND m.revoked_at IS NULL AND m.role IN ('seller_owner','seller_catalog_staff')
      FOR SHARE OF st,m
    `, [storeId, actor.userId]);
    if (!rows[0]) throw new VelnoxError("FORBIDDEN", "current catalog management membership required");
    if (requireApproved && rows[0].status !== "approved") throw new VelnoxError("CONFLICT", "store is not approved");
  }

  private async assertModerator(q: Queryable, actor: Actor) {
    this.rbac.assertPermission(actor, "product.moderate");
    if (actor.mfaVerified !== true) throw new VelnoxError("FORBIDDEN", "MFA is required for catalog moderation");
    const { rows } = await q.query<{ role: string }>(
      "SELECT role FROM user_roles WHERE user_id=$1 AND role='moderator' AND revoked_at IS NULL FOR SHARE", [actor.userId],
    );
    if (!rows[0]) throw new VelnoxError("FORBIDDEN", "current moderator role required");
  }

  private async sellerProduct(q: Queryable, storeId: string, id: string, lock = false) {
    const { rows } = await q.query<ProductRow>(
      `SELECT ${COLUMNS} FROM products WHERE id=$1 AND store_id=$2 ${lock ? "FOR UPDATE" : ""}`, [id,storeId],
    );
    if (!rows[0]) throw new VelnoxError("NOT_FOUND", "product not found");
    return rows[0];
  }
  private requireDraft(row: ProductRow) {
    if (row.status !== "draft") throw new VelnoxError("CONFLICT", "product is not a draft");
  }
  private async details(q: Queryable, row: ProductRow) {
    const { rows } = await q.query<VariantRow>(`SELECT ${VARIANT_COLUMNS} FROM variants WHERE product_id=$1 ORDER BY id`, [row.id]);
    return { ...productView(row), variants: rows.map(variantView) };
  }

  async list(actor: Actor, store: string, cursor?: unknown) {
    const storeId=uuid(store,"storeId"), after=cursor === undefined ? null : uuid(cursor,"cursor");
    return this.db.transaction(async client => {
      const q=asQueryable(client);
      await this.assertSeller(q,actor,storeId,false);
      const { rows } = await q.query<ProductRow>(`SELECT ${COLUMNS} FROM products WHERE store_id=$1 AND ($2::uuid IS NULL OR id>$2::uuid) ORDER BY id LIMIT 51`, [storeId,after]);
      return { items: rows.slice(0,50).map(productView), nextCursor: rows.length > 50 ? rows[49]?.id ?? null : null };
    });
  }

  async get(actor: Actor, store: string, id: string) {
    const storeId=uuid(store,"storeId"), productId=uuid(id,"productId");
    return this.db.transaction(async client => {
      const q=asQueryable(client);
      await this.assertSeller(q,actor,storeId,false);
      return this.details(q,await this.sellerProduct(q,storeId,productId));
    });
  }

  async create(actor: Actor, store: string, input: unknown) {
    const storeId=uuid(store,"storeId");
    const body=strictRecord(input,["title","description","category","variants"]);
    const fields=draftFields(body);
    if (!Array.isArray(body.variants) || body.variants.length < 1 || body.variants.length > 20)
      throw new VelnoxError("VALIDATION_FAILED", "provide 1 to 20 variants");
    const variants=body.variants.map(input => {
      const v=strictRecord(input,["sku","priceSatang","stock"]);
      const sku=value(v.sku,"sku",64,1).toUpperCase();
      if (!SKU.test(sku)) throw new VelnoxError("VALIDATION_FAILED", "invalid SKU");
      return { sku,...moneyStock(v) };
    });
    if (new Set(variants.map(v=>v.sku)).size !== variants.length) throw new VelnoxError("VALIDATION_FAILED","duplicate SKU");
    return this.db.transaction(async client => {
      const q=asQueryable(client);
      await this.assertSeller(q,actor,storeId,true);
      const productId=randomUUID();
      const { rows }=await q.query<ProductRow>(
        `INSERT INTO products(id,store_id,title,description,category,status) VALUES($1,$2,$3,$4,$5,'draft') RETURNING ${COLUMNS}`,
        [productId,storeId,fields.title,fields.description,fields.category],
      );
      for(const v of variants) await q.query(
        "INSERT INTO variants(id,product_id,sku,price_satang,stock) VALUES($1,$2,$3,$4,$5)",[randomUUID(),productId,v.sku,v.priceSatang,v.stock],
      );
      await writeAudit(q,{actorId:actor.userId,action:"seller.product_created",resourceType:"product",resourceId:productId,storeId});
      return this.details(q,rows[0]!);
    });
  }

  async update(actor: Actor, store: string, id: string, input: unknown) {
    const storeId=uuid(store,"storeId"), productId=uuid(id,"productId");
    const body=strictRecord(input,["title","description","category"]);
    if (!Object.keys(body).length) throw new VelnoxError("VALIDATION_FAILED","no draft fields");
    return this.db.transaction(async client => {
      const q=asQueryable(client);
      await this.assertSeller(q,actor,storeId,true);
      const row=await this.sellerProduct(q,storeId,productId,true);
      this.requireDraft(row);
      const fields=draftFields({title:row.title,description:row.description,category:row.category,...body});
      const { rows }=await q.query<ProductRow>(
        `UPDATE products SET title=$3,description=$4,category=$5 WHERE id=$1 AND store_id=$2 RETURNING ${COLUMNS}`,
        [productId,storeId,fields.title,fields.description,fields.category],
      );
      await writeAudit(q,{actorId:actor.userId,action:"seller.product_edited",resourceType:"product",resourceId:productId,storeId});
      return this.details(q,rows[0]!);
    });
  }

  async updateVariant(actor: Actor, store: string, id: string, variant: string, input: unknown) {
    const storeId=uuid(store,"storeId"), productId=uuid(id,"productId"), variantId=uuid(variant,"variantId");
    const { priceSatang,stock }=moneyStock(strictRecord(input,["priceSatang","stock"]));
    return this.db.transaction(async client => {
      const q=asQueryable(client);
      await this.assertSeller(q,actor,storeId,true);
      const row=await this.sellerProduct(q,storeId,productId,true);
      this.requireDraft(row);
      const { rows } = await q.query<VariantRow>(`
        UPDATE variants SET price_satang=$3,stock=$4 WHERE id=$1 AND product_id=$2 AND reserved=0
        RETURNING ${VARIANT_COLUMNS}
      `,[variantId,productId,priceSatang,stock]);
      if (!rows[0]) throw new VelnoxError("CONFLICT","draft variant not found or has reservations");
      await writeAudit(q,{actorId:actor.userId,action:"seller.product_variant_edited",resourceType:"product",resourceId:productId,storeId});
      return variantView(rows[0]);
    });
  }

  async submit(actor: Actor, store: string, id: string) {
    const storeId=uuid(store,"storeId"), productId=uuid(id,"productId");
    return this.db.transaction(async client => {
      const q=asQueryable(client);
      await this.assertSeller(q,actor,storeId,true);
      const row=await this.sellerProduct(q,storeId,productId,true);
      this.requireDraft(row);
      const { rows: checks }=await q.query<{ invalid:boolean }>(`
        SELECT count(*)=0 OR bool_or(price_satang <= 0 OR price_satang > 9007199254740991 OR stock < reserved) AS invalid
        FROM variants WHERE product_id=$1
      `,[productId]);
      if (!row.category || checks[0]?.invalid !== false)
        throw new VelnoxError("CONFLICT","product needs a valid category and variants");
      const { rows }=await q.query<ProductRow>(`UPDATE products SET status='review' WHERE id=$1 AND store_id=$2 RETURNING ${COLUMNS}`,[productId,storeId]);
      await this.auditTransition(q,actor.userId,row,"review",null);
      return productView(rows[0]!);
    });
  }

  async queue(actor: Actor, cursor?: unknown) {
    const after=cursor === undefined ? null : uuid(cursor,"cursor");
    return this.db.transaction(async client => {
      const q=asQueryable(client);
      await this.assertModerator(q,actor);
      const { rows }=await q.query<ProductRow>(`
        SELECT p.id,p.store_id,p.title,p.description,p.category,p.status
        FROM products p JOIN stores s ON s.id=p.store_id AND s.status='approved'
        WHERE p.status='review' AND ($1::uuid IS NULL OR p.id>$1::uuid)
        ORDER BY p.id LIMIT 51
      `,[after]);
      return { items: rows.slice(0,50).map(productView), nextCursor: rows.length>50 ? rows[49]?.id ?? null : null };
    });
  }

  async moderationDetail(actor: Actor, id: string) {
    const productId=uuid(id,"productId");
    return this.db.transaction(async client => {
      const q=asQueryable(client);
      await this.assertModerator(q,actor);
      const { rows }=await q.query<ProductRow>(`
        SELECT p.id,p.store_id,p.title,p.description,p.category,p.status
        FROM products p JOIN stores s ON s.id=p.store_id AND s.status='approved'
        WHERE p.id=$1 AND p.status='review' FOR SHARE OF p,s
      `,[productId]);
      if (!rows[0]) throw new VelnoxError("NOT_FOUND","pending product not found");
      return this.details(q,rows[0]);
    });
  }

  async review(actor: Actor, id: string, input: unknown) {
    const productId=uuid(id,"productId");
    const { action, reason: inputReason }=strictRecord(input,["action","reason"]);
    if (action!=="approve" && action!=="reject") throw new VelnoxError("VALIDATION_FAILED","invalid review action");
    const reason=value(inputReason,"reason",500,8);
    return this.db.transaction(async client => {
      const q=asQueryable(client);
      await this.assertModerator(q,actor);
      const { rows: stores }=await q.query<{ store_id:string;status:string;owner_id:string }>(`
        SELECT p.store_id,s.status,s.owner_id FROM products p JOIN stores s ON s.id=p.store_id
        WHERE p.id=$1 FOR SHARE OF s
      `,[productId]);
      const store=stores[0];
      if (!store) throw new VelnoxError("NOT_FOUND","product not found");
      if (store.status!=="approved") throw new VelnoxError("CONFLICT","store is not approved");
      const { rows: members }=await q.query<{ role:string }>(
        "SELECT role FROM store_members WHERE store_id=$1 AND user_id=$2 AND revoked_at IS NULL FOR SHARE",
        [store.store_id,actor.userId],
      );
      if (store.owner_id===actor.userId || members[0]) throw new VelnoxError("FORBIDDEN","cannot moderate a store you belong to");
      const row=await this.sellerProduct(q,store.store_id,productId,true);
      if (row.status!=="review") throw new VelnoxError("CONFLICT","product is not pending moderation");
      const target=action==="approve" ? "published" : "draft";
      const { rows }=await q.query<ProductRow>(`UPDATE products SET status=$3 WHERE id=$1 AND store_id=$2 AND status='review' RETURNING ${COLUMNS}`,[productId,store.store_id,target]);
      if (!rows[0]) throw new VelnoxError("CONFLICT","product moderation was already resolved");
      await this.auditTransition(q,actor.userId,row,target,reason);
      return productView(rows[0]);
    });
  }

  private async auditTransition(q:Queryable,actorId:string,row:ProductRow,target:ProductStatus,reason:string|null) {
    const type=target==="review" ? "seller.product_submitted" : target==="published" ? "admin.product_approved" : "admin.product_rejected";
    await writeAudit(q,{actorId,action:type,resourceType:"product",resourceId:row.id,storeId:row.store_id,reason,metadata:{from:row.status,to:target}});
    await enqueueOutbox(q,{type,aggregateId:row.id,payload:{productId:row.id,storeId:row.store_id,status:target}});
  }
}
