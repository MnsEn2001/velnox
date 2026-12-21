#!/usr/bin/env bash
# Optional repeatable operator path, not an automatic deployment.
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
if [[ "${1:-}" != "--confirm-staging" || "$#" != 1 ]]; then
  echo "Use --confirm-staging to deploy the three isolated Pages staging projects." >&2
  exit 2
fi
: "${CLOUDFLARE_ACCOUNT_ID:?Select the Velnox staging account}"
: "${CLOUDFLARE_API_TOKEN:?Load a Pages Write account token from the CI or local secret store}"
bash scripts/build-pages-staging.sh
cd services/gateway
pnpm exec wrangler pages deploy ../../apps/storefront-web/out --project-name velnox-shop-staging --branch staging
pnpm exec wrangler pages deploy ../../apps/seller-web/out --project-name velnox-seller-staging --branch staging
pnpm exec wrangler pages deploy ../../apps/admin-web/out --project-name velnox-center-staging --branch staging
