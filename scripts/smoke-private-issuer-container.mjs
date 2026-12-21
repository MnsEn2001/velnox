// Container acceptance: all interfaces are synthetic and on one disposable network.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import pg from "pg";

let check = "guard";
try {
  assert.equal(process.env.VELNOX_QA_PRIVATE_ISSUER, "1");
  assert.notEqual(process.getuid(), 0);
  const origin = new URL(process.env.QA_ISSUER_ORIGIN || "");
  const dbUrl = new URL(process.env.DATABASE_URL || "");
  assert.match(origin.origin, /^http:\/\/velnox-issuer-qa-[a-f0-9]{12}-api:8080$/);
  assert.match(dbUrl.hostname, /^velnox-issuer-qa-[a-f0-9]{12}-db$/);
  assert.equal(dbUrl.pathname, "/velnox_issuer_qa");
  const service = process.env.QA_GATEWAY_TOKEN;
  assert.match(service || "", /^[a-f0-9]{64}$/);
  async function request(method, route, body, authenticated = true) {
    return fetch(new URL(route, origin), {
      method, redirect: "manual", signal: AbortSignal.timeout(10000),
      headers: { ...(body === undefined ? {} : { "content-type": "application/json" }),
        ...(authenticated ? { "x-velnox-gateway-token": service } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }
  const post = (route, body, authenticated = true) => request("POST", route, body, authenticated);

  check = "ready from a separate container";
  let ready = false;
  for (let i = 0; i < 45; i++) {
    try {
      const r = await request("GET", "/v1/health/ready", undefined, false);
      ready = r.ok && (await r.json()).db === "up";
    } catch {}
    if (ready) break;
    await sleep(500);
  }
  assert(ready);

  check = "service credential and route boundaries";
  assert.equal((await post("/v1/auth/login", {}, false)).status, 401);
  assert.equal((await request("GET", "/v1/catalog/products")).status, 404);
  assert.equal((await post("/v1/auth/email/verify/request", {})).status, 404);
  assert.equal((await post("/v1/auth/login?unexpected=1", {})).status, 404);

  check = "registration and native password hash";
  const email = `issuer-qa-${randomUUID()}@example.invalid`;
  const password = "DisposableQA!"+randomUUID();
  const registered = await post("/v1/auth/register", {
    email, password, displayName: "Issuer container QA",
    consents: { termsVersion: "issuer-container-qa", privacyVersion: "issuer-container-qa" },
  });
  assert.equal(registered.status, 202);
  assert.deepEqual(await registered.json(), { accepted: true });
  assert.equal(registered.headers.get("cache-control"), "private, no-store");
  const db = new pg.Client({ connectionString: dbUrl.toString() });
  await db.connect();
  try {
    const result = await db.query("SELECT password_hash FROM public.users WHERE email=$1", [email]);
    assert.equal(result.rowCount, 1);
    assert.match(result.rows[0].password_hash, /^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
  } finally { await db.end(); }

  check = "session login, logout and revocation";
  const login = await post("/v1/auth/login", { email, password });
  assert.equal(login.status, 200);
  assert.equal(login.headers.get("cache-control"), "private, no-store");
  const { accessToken, refreshToken } = await login.json();
  assert.equal(typeof accessToken, "string");
  assert.equal(typeof refreshToken, "string");
  assert.equal((await post("/v1/auth/logout", { refreshToken })).status, 200);
  assert.equal((await post("/v1/auth/refresh", { refreshToken })).status, 401);
  console.log("PASS private issuer container: service authentication, auth-only routes, unchanged Argon2id, signup, login and revoked refresh");
} catch {
  // Do not print test payloads, response bodies, password hashes or tokens.
  console.error("Private issuer acceptance failed at: " + check);
  process.exitCode = 1;
}
