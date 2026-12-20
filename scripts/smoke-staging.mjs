#!/usr/bin/env node
// Smoke test staging: ตรวจ /v1/health ผ่าน gateway จริงเท่านั้น (ไม่ mock)
// ใช้: STAGING_BASE_URL=https://api.staging.velnox.com pnpm run smoke:staging
const baseUrl = process.env.STAGING_BASE_URL;
if (!baseUrl) {
  console.error("STAGING_BASE_URL is required");
  process.exit(2);
}

const targets = [
  { path: "/v1/health", expect: 200 },
  { path: "/v1/health/ready", expect: 200 },
];

let failed = false;
for (const target of targets) {
  const url = new URL(target.path, baseUrl).toString();
  try {
    const res = await fetch(url, { headers: { "user-agent": "velnox-smoke/0.1" } });
    const body = await res.json().catch(() => null);
    const ok = res.status === target.expect && body && body.status === "ok";
    console.log(JSON.stringify({ url, status: res.status, ok, requestId: res.headers.get("x-request-id") }));
    if (!ok) failed = true;
  } catch (err) {
    failed = true;
    console.error(JSON.stringify({ url, error: err instanceof Error ? err.message : String(err) }));
  }
}
process.exit(failed ? 1 : 0);
