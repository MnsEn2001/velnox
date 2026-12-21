#!/usr/bin/env bash
# Build a named Velnox Pages surface, in catalog-only mode.
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
case "${1:-}" in
  shop) app=storefront-web ;;
  seller) app=seller-web ;;
  center) app=admin-web ;;
  *) echo 'usage: bash scripts/build-pages-canonical.sh {shop|seller|center}' >&2; exit 2 ;;
esac
catalog="${VELNOX_PAGES_CATALOG_ORIGIN:?Set the verified next-staging public catalog Worker origin}"
if [[ "$catalog" != "https://velnox-api.ma0979354966-js91934.workers.dev" ]]; then
  echo 'Only the canonical catalog-only API origin is allowed' >&2
  exit 2
fi
# Define even the disabled values. Unset would let Next.js load them again from dotenv.
export NEXT_PUBLIC_VELNOX_MANAGEMENT_API_ORIGIN="" NEXT_PUBLIC_VELNOX_COMMERCE_API_ORIGIN=""
export NEXT_PUBLIC_VELNOX_CENTER_MANAGEMENT=0 NEXT_PUBLIC_VELNOX_SELLER_MANAGEMENT=0 NEXT_PUBLIC_VELNOX_SELLER_INQUIRIES=0 NEXT_PUBLIC_VELNOX_SELLER_ORDERS=0
export NEXT_PUBLIC_VELNOX_BUYER_PRIVATE_PHOTOS=0 NEXT_PUBLIC_VELNOX_BUYER_ACCOUNT=0 NEXT_PUBLIC_VELNOX_BUYER_INQUIRIES=0 NEXT_PUBLIC_VELNOX_STAGING_ORDERS=0 NEXT_PUBLIC_VELNOX_DEMO=0
export NEXT_TELEMETRY_DISABLED=1 NEXT_PUBLIC_VELNOX_API_ORIGIN="$catalog"
pnpm --filter "@velnox/$app" run build
out="apps/$app/out"
test -s "$out/index.html"
# Image fixtures remain in source for local verification/R2, not in public Pages output.
if [[ "$app" == storefront-web ]]; then
  rm -rf -- "$out/demo"
fi
if find "$out" \( -name '_worker.js' -o -name '_worker.bundle' \) -print -quit | grep -q .; then
  echo 'Unexpected executable server code in static Pages output' >&2; exit 2
fi
install -m 644 infrastructure/cloudflare/pages/_headers "$out/_headers"
