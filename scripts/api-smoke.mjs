import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { createHandler } from "../services/gateway/src/index.ts";

const database = process.env.TEST_DATABASE_URL;
if (!database || !["127.0.0.1", "localhost"].includes(new URL(database).hostname)) {
  throw new Error("Smoke expects a disposable loopback PostgreSQL");
}
const token = randomUUID();
const server = spawn(process.execPath, ["services/api/dist/services/api/src/main.js"], {
  stdio: ["ignore", "ignore", "inherit"],
  env: { ...process.env, APP_ENV: "development", DATABASE_URL_POOLED: database, PORT: "18080", GATEWAY_SERVICE_TOKEN: token, JWT_SECRET: randomUUID().repeat(2) },
});
const origin = "http://127.0.0.1:18080";
const corsOrigin = "http://127.0.0.1:18888";
try {
  let result;
  for (let i = 0; i < 40; i++) {
    try {
      result = await fetch(origin + "/v1/health/ready");
      break;
    } catch { await sleep(200); }
  }
  assert.equal(result?.status, 200);
  assert.equal((await result.json()).db, "up");
  assert.equal((await fetch(origin + "/v1/seller/stores")).status, 401);
  const gateway = createHandler({ APP_ENV: "development", ORIGIN_URL: origin, GATEWAY_SERVICE_TOKEN: token, ALLOWED_ORIGINS: corsOrigin });
  const browserStatus = await gateway(new Request("http://127.0.0.1/v1/health/ready", { headers: { origin: corsOrigin } }));
  assert.equal(browserStatus.status, 200);
  assert.equal(browserStatus.headers.get("access-control-allow-origin"), corsOrigin);
  assert.deepEqual(await browserStatus.json().then(({ status, db }) => ({ status, db })), { status: "ok", db: "up" });
  console.log("API readiness, protected route, gateway readiness and exact CORS verified");
  if (process.env.VELNOX_LOCAL_WEB_SMOKE === "1") {
    const proxy = createServer(async (req, res) => {
      try {
        const incoming = new Request("http://127.0.0.1" + req.url, { headers: req.headers });
        const response = await gateway(incoming);
        res.writeHead(response.status, Object.fromEntries(response.headers));
        res.end(Buffer.from(await response.arrayBuffer()));
      } catch { res.writeHead(500).end(); }
    });
    await new Promise(resolve => proxy.listen(18787, "127.0.0.1", resolve));
    console.log("Local browser smoke gateway ready");
    await sleep(60000);
    proxy.close();
  }
} finally {
  server.kill("SIGTERM");
}
