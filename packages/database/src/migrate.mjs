#!/usr/bin/env node
// Velnox migration runner: forward-only, checksum-protected, uses direct (non-pooled) Neon URL
// ใช้งาน: DATABASE_URL=postgres://... pnpm --filter @velnox/database run migrate
//          เพิ่ม --status เพื่อดูรายการที่ applied/pending โดยไม่แก้ไขฐานข้อมูล
import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "..", "..", "..");
const baseSql = path.join(repoRoot, "database", "001_core.sql");
const migrationsDir = path.join(repoRoot, "database", "migrations");
const LOCK_KEY = 732519044; // arbitrary constant advisory lock key

async function listMigrationFiles() {
  const entries = await readdir(migrationsDir, { withFileTypes: true });
  return entries
    .filter((e) => e.isFile() && e.name.endsWith(".sql"))
    .map((e) => e.name)
    .sort();
}

async function loadFiles() {
  const files = [{ name: "001_core.sql", file: baseSql }];
  for (const name of await listMigrationFiles()) {
    files.push({ name: `migrations/${name}`, file: path.join(migrationsDir, name) });
  }
  const loaded = [];
  for (const f of files) {
    const sql = await readFile(f.file, "utf8");
    const checksum = createHash("sha256").update(sql).digest("hex");
    loaded.push({ name: f.name, sql, checksum });
  }
  return loaded;
}

function assertDirectDatabaseUrl(url) {
  if (!url) {
    console.error("DATABASE_URL is required (direct Neon connection string, not pooled)");
    process.exit(2);
  }
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    console.error("DATABASE_URL is not a valid URL");
    process.exit(2);
  }
  if (parsed.hostname.includes("-pooler")) {
    console.error("Refusing to migrate through pooled URL; use the direct Neon endpoint");
    process.exit(2);
  }
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const statusOnly = args.has("--status");
  const dryRun = args.has("--dry-run");
  const files = await loadFiles();

  if (statusOnly && !process.env.DATABASE_URL) {
    // แสดงรายการไฟล์โดยไม่เชื่อมต่อฐานข้อมูล
    for (const f of files) console.log(`file ${f.name} sha256=${f.checksum}`);
    return;
  }

  assertDirectDatabaseUrl(process.env.DATABASE_URL);

  const { default: pg } = await import("pg");
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();

  try {
    await client.query(
      `CREATE TABLE IF NOT EXISTS schema_migrations (
         name text PRIMARY KEY,
         checksum text NOT NULL,
         applied_at timestamptz NOT NULL DEFAULT now()
       )`,
    );

    if (statusOnly) {
      const { rows } = await client.query("SELECT name, checksum, applied_at FROM schema_migrations ORDER BY name");
      const applied = new Map(rows.map((r) => [r.name, r]));
      for (const f of files) {
        const a = applied.get(f.name);
        const state = !a ? "pending" : a.checksum === f.checksum ? "applied" : "checksum-mismatch";
        console.log(`${state}\t${f.name}`);
      }
      const unknown = rows.filter((r) => !files.some((f) => f.name === r.name));
      for (const r of unknown) console.log(`unknown\t${r.name}`);
      return;
    }

    if (dryRun) {
      for (const f of files) console.log(`would-apply ${f.name} sha256=${f.checksum}`);
      return;
    }

    // กัน migration overlap เมื่อมีหลาย runner
    await client.query("SELECT pg_advisory_lock($1)", [LOCK_KEY]);
    try {
      const { rows } = await client.query("SELECT name, checksum FROM schema_migrations");
      const applied = new Map(rows.map((r) => [r.name, r.checksum]));

      for (const f of files) {
        const previous = applied.get(f.name);
        if (previous === f.checksum) continue;
        if (previous && previous !== f.checksum) {
          throw new Error(`checksum mismatch for already-applied migration ${f.name}; never edit applied migrations`);
        }
        await client.query("BEGIN");
        try {
          await client.query(f.sql);
          await client.query("INSERT INTO schema_migrations (name, checksum) VALUES ($1, $2)", [f.name, f.checksum]);
          await client.query("COMMIT");
          console.log(`applied ${f.name}`);
        } catch (err) {
          await client.query("ROLLBACK");
          throw err;
        }
      }
      console.log("migrations up to date");
    } finally {
      await client.query("SELECT pg_advisory_unlock($1)", [LOCK_KEY]);
    }
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
