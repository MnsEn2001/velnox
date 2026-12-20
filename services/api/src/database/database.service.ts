import { Inject, Injectable, type OnApplicationShutdown } from "@nestjs/common";
import pg from "pg";
import { APP_CONFIG, type AppConfig } from "../config.js";

@Injectable()
export class DatabaseService implements OnApplicationShutdown {
  readonly pool: pg.Pool;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.pool = new pg.Pool({
      connectionString: config.databaseUrl,
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
      // ห้าม cache ผลลัพธ์การเงิน/สต็อก: Hyperdrive caching ปิดสำหรับ transaction-sensitive reads
      application_name: "velnox-api",
    });
    this.pool.on("error", (err) => {
      console.error(JSON.stringify({ level: "error", event: "pg_pool_error", message: err.message }));
    });
  }

  async query<T extends pg.QueryResultRow>(text: string, params: ReadonlyArray<unknown> = []): Promise<pg.QueryResult<T>> {
    return this.pool.query<T>(text, params as unknown[]);
  }

  /** รันงานใน transaction เดียว; rollback อัตโนมัติเมื่อ error */
  async transaction<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const result = await fn(client);
      await client.query("COMMIT");
      return result;
    } catch (err) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }

  async ping(): Promise<boolean> {
    try {
      await this.pool.query("SELECT 1");
      return true;
    } catch {
      return false;
    }
  }

  async onApplicationShutdown(): Promise<void> {
    await this.pool.end();
  }
}
