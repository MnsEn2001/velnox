#!/usr/bin/env bash
set -euo pipefail
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
for entry in "shop VelShop" "seller VelSeller" "center VelCenter"; do
  read -r app title <<<"$entry"
  host="https://velnox-$app-staging.pages.dev"
  curl --fail --silent --show-error --max-time 20 -D "$work/$app.headers" "$host/" -o "$work/$app.html"
  grep -q "$title" "$work/$app.html"
  grep -iq '^x-robots-tag:.*noindex' "$work/$app.headers"
  # Verify at least the first framework chunk agrees with the static index.
  chunk="$(grep -oE '/_next/static/chunks/[^"]+\.js' "$work/$app.html" | awk 'NR==1 {print}')"
  test -n "$chunk"
  curl --fail --silent --show-error --max-time 20 "$host$chunk" -o "$work/$app.js"
  test -s "$work/$app.js"
  echo "PASS Pages $app: index, JS and noindex"
done
backend=https://velnox-pages-catalog-staging.velnox-staging.workers.dev
shop=https://velnox-shop-staging.pages.dev
curl --fail --silent --show-error --max-time 20 -D "$work/api.headers" -H "Origin: $shop" \
  "$backend/v1/catalog/products?limit=2" -o "$work/api.json"
grep -iq "^access-control-allow-origin: $shop" "$work/api.headers"
node -e 'const x=JSON.parse(require("node:fs").readFileSync(process.argv[1]));if(x.items?.length!==2 || !x.items.every(p=>Number.isSafeInteger(p.priceSatang)))process.exit(1)' "$work/api.json"
denied="$(curl --silent --show-error --max-time 20 -o /dev/null -w '%{http_code}' -H 'Origin: https://unrelated.example.invalid' "$backend/v1/catalog/products")"
test "$denied" = 403
auth="$(curl --silent --show-error --max-time 20 -o /dev/null -w '%{http_code}' -H "Origin: $shop" "$backend/v1/buyer/account")"
test "$auth" = 404
echo 'PASS Worker catalog from Pages Origin; unknown origins and account route denied'
