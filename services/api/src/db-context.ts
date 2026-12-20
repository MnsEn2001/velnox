import { AuthService } from "./auth/auth.service.js";
import { RbacService } from "./auth/rbac.service.js";
import { loadConfig } from "./config.js";
import { DatabaseService } from "./database/database.service.js";
import { SellerService } from "./seller/seller.service.js";

export async function openContext() {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error("TEST_DATABASE_URL is required");
  const config = loadConfig({
    ...process.env,
    APP_ENV: "development",
    DATABASE_URL_POOLED: url,
  });
  const db = new DatabaseService(config);
  const rbac = new RbacService(db);
  return {
    db,
    rbac,
    auth: new AuthService(config, db),
    seller: new SellerService(db, rbac),
  };
}

export type Context = Awaited<ReturnType<typeof openContext>>;
