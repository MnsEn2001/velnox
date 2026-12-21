#!/usr/bin/env bash
# Bundles the native Worker and runs it on workerd with an isolated loopback PostgreSQL.
set -euo pipefail
umask 077
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
pgbin="${VELNOX_QA_PG_BIN:?Set VELNOX_QA_PG_BIN to PostgreSQL bin directory}"
test -x "$pgbin/initdb" && test -x "$pgbin/pg_ctl"
work="$(mktemp -d)"
active=0
cleanup() {
  local status=$?
  trap - EXIT
  if ((active)); then "$pgbin/pg_ctl" -D "$work/pg" -m fast -w stop >/dev/null 2>&1 || true; fi
  rm -rf -- "$work"
  exit "$status"
}
trap cleanup EXIT
unset DATABASE_URL DATABASE_URL_POOLED TEST_DATABASE_URL JWT_SECRET MFA_ENCRYPTION_KEY GATEWAY_SERVICE_TOKEN CLOUDFLARE_API_TOKEN CLOUDFLARE_API_KEY
unset HTTP_PROXY HTTPS_PROXY ALL_PROXY http_proxy https_proxy all_proxy
export WRANGLER_LOG_PATH="$work/wrangler.log" WRANGLER_SEND_METRICS=false
node --experimental-strip-types --test apps/buyer-edge/src/private-media.test.mjs
pnpm --dir services/gateway exec wrangler deploy --config ../../apps/buyer-edge/wrangler.toml --dry-run --outdir "$work/bundle"
port="$(node -e 'const s=require("node:net").createServer();s.listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})')"
"$pgbin/initdb" -D "$work/pg" -U velnox_qa -A trust --encoding=UTF8 --locale=C >/dev/null
"$pgbin/pg_ctl" -D "$work/pg" -l "$work/postgres.log" -o "-h 127.0.0.1 -p $port -k ''" -w start >/dev/null
active=1
VELNOX_LOCAL_PG_PORT="$port" node - <<'JS'
const {Client}=require("./services/api/node_modules/pg");
(async()=>{const c=new Client({host:"127.0.0.1",port:Number(process.env.VELNOX_LOCAL_PG_PORT),user:"velnox_qa",database:"postgres"});await c.connect();try{await c.query("CREATE DATABASE velnox_buyer_edge_staging");}finally{await c.end();}})().catch(()=>{console.error("could not create local QA database");process.exitCode=1;});
JS
dsn="postgresql://velnox_qa@127.0.0.1:$port/velnox_buyer_edge_staging"
DATABASE_URL="$dsn" pnpm run migrate
pnpm --filter @velnox/api build
if [[ "${VELNOX_QA_BROWSER_PHOTOS:-0}" == 1 ]]; then
  NEXT_TELEMETRY_DISABLED=1 NEXT_PUBLIC_VELNOX_BUYER_ACCOUNT=1 NEXT_PUBLIC_VELNOX_BUYER_PRIVATE_PHOTOS=1 \
    NEXT_PUBLIC_VELNOX_STAGING_ORDERS=0 NEXT_PUBLIC_VELNOX_API_ORIGIN=https://catalog.test \
    NEXT_PUBLIC_VELNOX_COMMERCE_API_ORIGIN=https://buyer-edge.test pnpm --filter @velnox/storefront-web build
fi
VELNOX_QA_DISPOSABLE_DB=1 TEST_DATABASE_URL="$dsn" VELNOX_QA_BUYER_EDGE_BUNDLE="$work/bundle/worker.js" TSX_TSCONFIG_PATH=services/api/tsconfig.json node --import tsx scripts/check-buyer-edge-runtime.mjs
