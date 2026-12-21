import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { DatabaseService } from "../database/database.service.js";

const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const CATEGORY = /^[a-z0-9][a-z0-9-]{0,63}$/;
interface SummaryRow {
  id: string;
  title: string;
  description: string;
  category: string | null;
  image_url: string | null;
  store_id: string;
  store_name: string;
  price_satang: string;
  available: boolean;
}
interface VariantRow {
  id: string;
  sku: string;
  price_satang: string;
  available: boolean;
}

export function parseCatalogQuery(query: Record<string, unknown>) {
  const { limit, q, cursor, category } = query;
  let pageSize = 20;
  if (limit !== undefined) {
    if (typeof limit !== "string" || !/^[1-9][0-9]?$/.test(limit) || Number(limit) > 50) {
      throw new BadRequestException("limit must be 1–50");
    }
    pageSize = Number(limit);
  }
  if (q !== undefined && (typeof q !== "string" || q.length > 100 || q.includes("\u0000"))) {
    throw new BadRequestException("q must be a text value of at most 100 characters");
  }
  if (cursor !== undefined && (typeof cursor !== "string" || !UUID.test(cursor))) {
    throw new BadRequestException("cursor must be a UUID");
  }
  if (category !== undefined && (typeof category !== "string" || !CATEGORY.test(category))) {
    throw new BadRequestException("category must be a category slug");
  }
  return { pageSize, q: typeof q === "string" ? q.trim() : "", cursor: cursor ?? null, category: category ?? null };
}

function satang(value: string): number {
  const amount = Number(value);
  if (!Number.isSafeInteger(amount) || amount < 0) throw new Error("catalog price out of safe range");
  return amount;
}

function safeImageUrl(value: string | null) {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}

function summary(row: SummaryRow) {
  return {
    id: row.id, title: row.title, description: row.description, category: row.category,
    imageUrl: safeImageUrl(row.image_url), storeId: row.store_id, storeName: row.store_name,
    priceSatang: satang(row.price_satang), available: row.available,
  };
}

const PUBLIC_PRODUCTS = `
  SELECT p.id, p.title, p.description, p.category, p.image_url,
         p.store_id, s.name AS store_name,
         coalesce(min(v.price_satang) FILTER (WHERE v.stock > v.reserved), min(v.price_satang))::text AS price_satang,
         bool_or(v.stock > v.reserved) AS available
    FROM products p
    JOIN stores s ON s.id = p.store_id AND s.status = 'approved'
    JOIN variants v ON v.product_id = p.id
   WHERE p.status = 'published'
`;
const GROUP = " GROUP BY p.id, s.id";

@Injectable()
export class CatalogService {
  constructor(private readonly db: DatabaseService) {}

  async list(query: Record<string, unknown>) {
    const f = parseCatalogQuery(query);
    const result = await this.db.query<SummaryRow>(PUBLIC_PRODUCTS + `
       AND ($1::uuid IS NULL OR p.id > $1::uuid)
       AND ($2::text = '' OR strpos(lower(p.title), lower($2::text)) > 0)
       AND ($3::text IS NULL OR p.category = $3::text)
       ${GROUP}
       ORDER BY p.id
       LIMIT $4
    `, [f.cursor, f.q, f.category, f.pageSize + 1]);
    const page = result.rows.slice(0, f.pageSize);
    return { items: page.map(summary), nextCursor: result.rows.length > f.pageSize ? page.at(-1)?.id ?? null : null };
  }

  async get(productId: string) {
    if (!UUID.test(productId)) throw new BadRequestException("productId must be a UUID");
    // Read summary and variants in a single statement: the same public visibility snapshot covers both.
    const result = await this.db.query<SummaryRow & { variants: VariantRow[] }>(`
      SELECT listed.*,
             (SELECT json_agg(json_build_object('id', v.id, 'sku', v.sku,
                      'price_satang', v.price_satang::text, 'available', v.stock > v.reserved)
                      ORDER BY v.price_satang, v.id)
                FROM variants v WHERE v.product_id = listed.id) AS variants
        FROM (${PUBLIC_PRODUCTS} AND p.id = $1::uuid ${GROUP}) listed
    `, [productId]);
    const row = result.rows[0];
    if (!row) throw new NotFoundException("product not found");
    return {
      ...summary(row),
      variants: row.variants.map(v => ({ id: v.id, sku: v.sku, priceSatang: satang(v.price_satang), available: v.available })),
    };
  }
}
