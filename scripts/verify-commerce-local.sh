#!/usr/bin/env bash
# Build and exercise both checkout modes. No cloud endpoints or accounts used.
set -euo pipefail
umask 077
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
if [[ -z "${VELNOX_QA_PG_BIN:-}" || ! -x "$VELNOX_QA_PG_BIN/initdb" || ! -x "$VELNOX_QA_PG_BIN/pg_ctl" ]]; then
  echo "Set VELNOX_QA_PG_BIN to an installed PostgreSQL bin directory." >&2
  exit 2
fi
command -v node >/dev/null && command -v pnpm >/dev/null && command -v openssl >/dev/null
work=$(mktemp -d "${TMPDIR:-/tmp}/velnox-commerce-local.XXXXXX")
pg_started=0
pgbin="$VELNOX_QA_PG_BIN"
cleanup() {
  local status=$?
  trap - EXIT
  if ((pg_started)); then "$pgbin/pg_ctl" -D "$work/pg" -m fast -w stop >/dev/null 2>&1 || true; fi
  rm -rf -- "$work"
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

pick_port() {
  node --input-type=module - <<'JS'
  import {createServer} from "node:net";
  const s=createServer();s.listen(0,"127.0.0.1",()=>{ console.log(s.address().port);s.close(); });
JS
}

export NEXT_TELEMETRY_DISABLED=1
# Overridden explicitly; copying a shell with a real DSN never sends it to the harness.
unset DATABASE_URL DATABASE_URL_POOLED TEST_DATABASE_URL APP_ENV JWT_SECRET MFA_ENCRYPTION_KEY GATEWAY_SERVICE_TOKEN CHECKOUT_STAGING_ORDERS CHECKOUT_STAGING_SHIPPING_OFFERS STRIPE_SECRET_KEY
unset NEXT_PUBLIC_VELNOX_BUYER_ACCOUNT VELNOX_QA_BUYER_ACCOUNT NEXT_PUBLIC_VELNOX_BUYER_INQUIRIES
unset NEXT_PUBLIC_VELNOX_STAGING_ORDERS NEXT_PUBLIC_VELNOX_COMMERCE_API_ORIGIN NEXT_PUBLIC_VELNOX_DEMO
unset VELNOX_QA_BROWSER VELNOX_QA_STAGING_ORDER VELNOX_QA_CHECKOUT VELNOX_QA_CHECKOUT_OUT
export NEXT_PUBLIC_VELNOX_API_ORIGIN=https://public-checkout-qa.invalid
export VELNOX_QA_DISPOSABLE_DB=1
steps=4
if [[ "${VELNOX_QA_ROLE_BROWSER:-0}" == 1 ]]; then steps=5; fi
export VELNOX_QA_CHECKOUT_HTTPS_PORT
VELNOX_QA_CHECKOUT_HTTPS_PORT="$(pick_port)"
export VELNOX_QA_HTTPS_KEY="$work/server.key" VELNOX_QA_HTTPS_CERT="$work/server.crt"
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj '/CN=127.0.0.1' \
  -addext 'subjectAltName=IP:127.0.0.1' -keyout "$VELNOX_QA_HTTPS_KEY" -out "$VELNOX_QA_HTTPS_CERT" >/dev/null 2>&1

pgport="$(pick_port)"
"$pgbin/initdb" -D "$work/pg" -U velnox_qa -A trust --encoding=UTF8 --locale=C >"$work/initdb.log"
"$pgbin/pg_ctl" -D "$work/pg" -o "-h 127.0.0.1 -p $pgport -k ''" -l "$work/postgres.log" -w start >/dev/null
pg_started=1
VELNOX_QA_PGPORT="$pgport" node - <<'JS'
const {Client}=require('./services/api/node_modules/pg');
(async()=>{const c=new Client({host:'127.0.0.1',port:Number(process.env.VELNOX_QA_PGPORT),user:'velnox_qa',database:'postgres'});await c.connect();
try { for(const db of ['velnox_integration','velnox_quotes','velnox_orders',...(process.env.VELNOX_QA_ROLE_BROWSER==="1"?['velnox_roles']:[])])await c.query('CREATE DATABASE '+db); }
finally{await c.end();}})().catch(e=>{console.error(e.message);process.exitCode=1});
JS
base="postgresql://velnox_qa@127.0.0.1:$pgport"
echo "1/$steps: compile the API and validate its contract"
pnpm run typecheck
pnpm run openapi:check
pnpm --filter @velnox/api build
node --test apps/storefront-web/app/checkout/client.test.mjs apps/storefront-web/app/shop-inquiries.test.mjs apps/storefront-web/app/shop-workspace.test.mjs apps/storefront-web/app/catalog-state.test.mjs apps/storefront-web/app/product-link.test.mjs
pnpm --filter @velnox/api exec vitest run src/payments

echo "2/$steps: PostgreSQL integration (fresh independent database)"
DATABASE_URL="$base/velnox_integration" pnpm run migrate
TEST_DATABASE_URL="$base/velnox_integration" pnpm run test:integration

echo "3/$steps: checkout quote only, no orders may be created"
NEXT_PUBLIC_VELNOX_COMMERCE_API_ORIGIN="https://127.0.0.1:$VELNOX_QA_CHECKOUT_HTTPS_PORT" \
NEXT_PUBLIC_VELNOX_STAGING_ORDERS=0 pnpm --filter @velnox/storefront-web build
DATABASE_URL="$base/velnox_quotes" pnpm run migrate
TEST_DATABASE_URL="$base/velnox_quotes" VELNOX_QA_CHECKOUT_BROWSER=1 VELNOX_QA_ORDER_BROWSER=0 node --import tsx scripts/catalog-role-http-smoke.mjs

echo "4/$steps: explicit unpaid staging order, reserve once, cancel and restore stock"
export NEXT_PUBLIC_VELNOX_API_ORIGIN="https://localhost:$VELNOX_QA_CHECKOUT_HTTPS_PORT"
NEXT_PUBLIC_VELNOX_COMMERCE_API_ORIGIN="https://127.0.0.1:$VELNOX_QA_CHECKOUT_HTTPS_PORT" \
NEXT_PUBLIC_VELNOX_BUYER_ACCOUNT=1 NEXT_PUBLIC_VELNOX_BUYER_INQUIRIES="${VELNOX_QA_INQUIRY_BROWSER:-0}" NEXT_PUBLIC_VELNOX_STAGING_ORDERS=1 pnpm --filter @velnox/storefront-web build
export NEXT_PUBLIC_VELNOX_API_ORIGIN=https://public-checkout-qa.invalid
DATABASE_URL="$base/velnox_orders" pnpm run migrate
TEST_DATABASE_URL="$base/velnox_orders" VELNOX_QA_CHECKOUT_BROWSER=0 VELNOX_QA_ORDER_BROWSER=1 VELNOX_QA_BUYER_ACCOUNT=1 node --import tsx scripts/catalog-role-http-smoke.mjs
if [[ "${VELNOX_QA_ROLE_BROWSER:-0}" == 1 ]]; then
  echo "5/$steps: Seller submits and Company approves in the browser"
  export VELNOX_QA_HTTPS_PORT="$VELNOX_QA_CHECKOUT_HTTPS_PORT"
  for site in seller-web admin-web; do
    NEXT_PUBLIC_VELNOX_CENTER_MANAGEMENT=1 NEXT_PUBLIC_VELNOX_SELLER_MANAGEMENT=1 NEXT_PUBLIC_VELNOX_SELLER_ORDERS=1 NEXT_PUBLIC_VELNOX_SELLER_INQUIRIES="${VELNOX_QA_INQUIRY_BROWSER:-0}" \
    NEXT_PUBLIC_VELNOX_MANAGEMENT_API_ORIGIN="https://127.0.0.1:$VELNOX_QA_HTTPS_PORT" \
      pnpm --filter "@velnox/$site" build
  done
  DATABASE_URL="$base/velnox_roles" pnpm run migrate
  TEST_DATABASE_URL="$base/velnox_roles" VELNOX_QA_BROWSER=1 node --import tsx scripts/catalog-role-http-smoke.mjs
fi
node scripts/velshop-discovery-browser-qa.cjs
echo 'PASS: local fixtures only. Unpaid order tested; no Cloudflare deploy, carrier booking or Stripe charge.'
