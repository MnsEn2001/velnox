import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CatalogService } from "./catalog/catalog.service.js";
import { openContext, type Context } from "./db-context.js";

const owner = randomUUID();
const approvedStore = randomUUID(), suspendedStore = randomUUID();
const first = randomUUID(), second = randomUUID(), draft = randomUUID(), blocked = randomUUID(), noVariant = randomUUID();
const marker = randomUUID();
let ctx: Context;
let catalog: CatalogService;

beforeAll(async () => {
  ctx = await openContext();
  catalog = new CatalogService(ctx.db);
  await ctx.db.transaction(async db => {
    await db.query("INSERT INTO users (id,email) VALUES ($1,$2)", [owner, marker + "@example.test"]);
    await db.query("INSERT INTO stores (id,owner_id,name,status) VALUES ($1,$3,'Approved store','approved'),($2,$3,'Suspended store','suspended')", [approvedStore, suspendedStore, owner]);
    for (const [id, store, status] of [
      [first, approvedStore, "published"], [second, approvedStore, "published"], [draft, approvedStore, "draft"],
      [blocked, suspendedStore, "published"], [noVariant, approvedStore, "published"],
    ]) {
      await db.query(
        "INSERT INTO products (id,store_id,title,status,description,category,image_url) VALUES ($1,$2,$3,$4,'Description','home',$5)",
        [id, store, marker + "% title", status, id === first ? "https://media.example.test/one.png" : null],
      );
      if (id !== noVariant) await db.query(`
        INSERT INTO variants (id, product_id, sku, price_satang, stock, reserved)
        VALUES ($1,$3,'reserved',100,1,1),($2,$3,'available',15900,7,2)
      `, [randomUUID(), randomUUID(), id]);
    }
  });
});

afterAll(async () => {
  if (!ctx) return;
  try {
    await ctx.db.transaction(async db => {
      const ids = [first, second, draft, blocked, noVariant];
      await db.query("DELETE FROM variants WHERE product_id = ANY($1::uuid[])", [ids]);
      await db.query("DELETE FROM products WHERE id = ANY($1::uuid[])", [ids]);
      await db.query("DELETE FROM stores WHERE id = ANY($1::uuid[])", [[approvedStore, suspendedStore]]);
      await db.query("DELETE FROM users WHERE id = $1", [owner]);
    });
  } finally { await ctx.db.onApplicationShutdown(); }
});

describe("public catalog on PostgreSQL", () => {
  it("returns published products from approved stores only and keeps literal search", async () => {
    const result = await catalog.list({ q: marker + "%", category: "home" });
    expect(result.items.map(x => x.id).sort()).toEqual([first, second].sort());
    expect(result.items).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: first, imageUrl: "https://media.example.test/one.png", priceSatang: 15900, available: true }),
    ]));
    expect(result.nextCursor).toBeNull();
    expect((await catalog.list({ q: marker + "_", category: "home" })).items).toEqual([]);
    expect((await catalog.list({ q: marker, category: "fashion" })).items).toEqual([]);
  });
  it("returns the next ordered page without duplicates", async () => {
    const a = await catalog.list({ q: marker, limit: "1" });
    expect(a.nextCursor).toBe(a.items[0]?.id);
    const b = await catalog.list({ q: marker, limit: "1", cursor: a.nextCursor });
    expect(b.items.map(x => x.id)).toEqual([first, second].sort().slice(1));
    expect(b.nextCursor).toBeNull();
  });
  it("only returns public details and never exposes stock counts", async () => {
    const one = await catalog.get(first);
    expect(one.variants).toEqual([
      { id: expect.any(String), sku: "reserved", priceSatang: 100, available: false },
      { id: expect.any(String), sku: "available", priceSatang: 15900, available: true },
    ]);
    for (const id of [draft, blocked, noVariant]) {
      await expect(catalog.get(id)).rejects.toMatchObject({ status: 404 });
    }
  });
  it("rejects malformed cursors, product IDs, and unbounded requests", async () => {
    await expect(catalog.list({ limit: "100" })).rejects.toMatchObject({ status: 400 });
    await expect(catalog.list({ cursor: "broken" })).rejects.toMatchObject({ status: 400 });
    await expect(catalog.list({ q: ["first", "second"] })).rejects.toMatchObject({ status: 400 });
    await expect(catalog.get("malformed")).rejects.toMatchObject({ status: 400 });
  });
});
