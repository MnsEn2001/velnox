#!/usr/bin/env bash
# Local CI verification only; never deploys, pays, seeds, or migrates a cloud database.
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
pnpm install --frozen-lockfile
pnpm run typecheck
pnpm run test
pnpm run openapi:check
node --test apps/catalog-edge/src/worker.test.mjs
if [[ "${VELNOX_VERIFY_LOCAL_DB:-0}" == "1" ]]; then
  export TEST_DATABASE_URL="${TEST_DATABASE_URL:?Use a disposable loopback PostgreSQL database}"
  node -e 'const u=new URL(process.env.TEST_DATABASE_URL); if(!["127.0.0.1","localhost","[::1]"].includes(u.hostname) || !["postgresql:","postgres:"].includes(u.protocol))process.exit(1)'
  pnpm run test:integration
  if [[ "${VELNOX_VERIFY_ROLE_HTTP:-0}" == "1" ]]; then
    pnpm --filter @velnox/api build
    VELNOX_QA_DISPOSABLE_DB=1 node --import tsx scripts/catalog-role-http-smoke.mjs
  fi
fi
if command -v flutter >/dev/null; then
  (cd apps/mobile && flutter pub get && flutter analyze && flutter test)
else
  echo "Flutter checks not run: Flutter SDK not installed" >&2
fi
