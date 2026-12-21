#!/usr/bin/env bash
# Static Pages artifacts only, no upload or production changes.
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
unset NEXT_PUBLIC_VELNOX_MANAGEMENT_API_ORIGIN NEXT_PUBLIC_VELNOX_COMMERCE_API_ORIGIN
unset NEXT_PUBLIC_VELNOX_BUYER_ACCOUNT NEXT_PUBLIC_VELNOX_STAGING_ORDERS NEXT_PUBLIC_VELNOX_DEMO
export NEXT_TELEMETRY_DISABLED=1
export NEXT_PUBLIC_VELNOX_API_ORIGIN=https://velnox-pages-catalog-staging.velnox-staging.workers.dev
pnpm --filter @velnox/storefront-web --filter @velnox/seller-web --filter @velnox/admin-web --workspace-concurrency=1 -r run build
for app in storefront-web seller-web admin-web; do
  install -m 644 infrastructure/cloudflare/pages/_headers "apps/$app/out/_headers"
  test -s "apps/$app/out/index.html"
  if find "apps/$app/out" -name '_worker.js' -o -name '_worker.bundle' | grep -q .; then
    echo "Server code found in Pages output" >&2; exit 2
  fi
done
