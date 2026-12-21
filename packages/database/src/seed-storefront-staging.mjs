import { readFile } from "node:fs/promises";
import pg from "pg";

// No DSN/password is printed. A paid or production database is not a seed target.
const args = process.argv.slice(2);
const stagingHost = "ep-wild-salad-bifz67hi.c-5.ap-southeast-1.aws.neon.tech";
let endpoint;
try { endpoint = new URL(process.env.DATABASE_URL); } catch { /* handled below */ }
const validProtocol = endpoint && ["postgres:", "postgresql:"].includes(endpoint.protocol);
const staging = args.length === 1 && args[0] === "--verified-staging" &&
  endpoint?.hostname === stagingHost && endpoint.pathname === "/velnox" &&
  ["verify-full", "require"].includes(endpoint.searchParams.get("sslmode") ?? "");
const local = args.length === 1 && args[0] === "--local-test" &&
  ["127.0.0.1", "[::1]"].includes(endpoint?.hostname ?? "");
if (!validProtocol || (!staging && !local)) {
  console.error("Refusing to seed: use the exact verified Velnox staging host or a disposable loopback PostgreSQL.");
  process.exit(2);
}

const client = new pg.Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 8000 });
try {
  await client.connect();
  const sql = await readFile(new URL("../../../database/seeds/storefront-staging.sql", import.meta.url), "utf8");
  await client.query("BEGIN");
  try {
    await client.query(sql);
    const result = await client.query(`
      SELECT count(*)::integer AS count FROM products p
        JOIN stores s ON s.id = p.store_id
       WHERE s.id = '00000000-0000-4000-8000-000000005002'
         AND s.status = 'approved' AND p.status = 'published'
         AND EXISTS (SELECT 1 FROM variants v WHERE v.product_id = p.id AND v.sku LIKE 'DEMO-%')
    `);
    if (result.rows[0]?.count !== 6) throw new Error("Seed catalog count mismatch");
    await client.query("COMMIT");
    console.log("Verified 6 synthetic VelShop products; no real listings or accounts created.");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
} catch {
  console.error("Storefront demo seed failed; database changes were not accepted by the runner.");
  process.exitCode = 1;
} finally {
  await client.end().catch(() => undefined);
}
